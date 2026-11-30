import type { KycStatus } from "@prisma/client";
import { prisma, withTransaction, type Tx } from "@/database/client";
import { AppError } from "@/lib/errors";
import { blindIndex, encryptString } from "@/lib/crypto";
import { generateReference } from "@/lib/ids";
import { logger } from "@/lib/logger";
import { parseDateOnly, toDateOnlyString } from "@/lib/time";
import type { KycSubmitInput } from "@/lib/validation";
import { getPaymentProvider } from "@/providers/registry";
import { recordAudit, type RequestContext } from "@/modules/audit/audit.service";
import { notifyUser } from "@/modules/notifications/notification.service";
import { raiseAlert } from "@/modules/compliance/aml.service";
import type { PermissionKey } from "@/modules/admin/rbac";

/**
 * KYC workflow: NOT_SUBMITTED → PENDING → UNDER_REVIEW → APPROVED | REJECTED | ADDITIONAL_INFO_REQUIRED.
 * There is NO automatic approval path. Provider checks are advisory inputs shown to the reviewer;
 * only an authorized compliance reviewer can approve, and every decision is audited.
 */
const RESUBMITTABLE: KycStatus[] = ["NOT_SUBMITTED", "REJECTED", "ADDITIONAL_INFO_REQUIRED"];

export async function getKycOverview(userId: string) {
  const [profile, latest] = await Promise.all([
    prisma.customerProfile.findUniqueOrThrow({ where: { userId } }),
    prisma.kycApplication.findFirst({
      where: { userId },
      orderBy: { submittedAt: "desc" },
      include: { documents: { select: { type: true, documentNumberLast4: true, issuingCountry: true, expiryDate: true } } },
    }),
  ]);
  return {
    status: profile.kycStatus,
    canSubmit: RESUBMITTABLE.includes(profile.kycStatus),
    profile: {
      dateOfBirth: profile.dateOfBirth ? toDateOnlyString(profile.dateOfBirth) : null,
      nationality: profile.nationality,
      country: profile.country,
      city: profile.city,
      addressLine: profile.addressLine,
    },
    latest: latest
      ? {
          reference: latest.reference,
          status: latest.status,
          submittedAt: latest.submittedAt,
          decidedAt: latest.decidedAt,
          customerMessage: latest.customerMessage,
          decisionReason: latest.status === "REJECTED" ? latest.decisionReason : null,
          documents: latest.documents,
        }
      : null,
  };
}

export async function submitKyc(userId: string, input: KycSubmitInput, context: RequestContext) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { profile: true } });
  if (!user.phoneVerifiedAt || !user.emailVerifiedAt) throw new AppError("VERIFICATION_REQUIRED", "Verify your phone number and e-mail first");
  if (!user.profile || !RESUBMITTABLE.includes(user.profile.kycStatus)) {
    throw new AppError("INVALID_STATE", "Your verification is already in progress or approved");
  }
  const fileIds = [input.frontFileId, input.backFileId, input.selfieFileId].filter((v): v is string => !!v);
  const files = await prisma.storedFile.findMany({ where: { id: { in: fileIds }, ownerUserId: userId, purpose: "KYC_DOCUMENT", deletedAt: null } });
  if (files.length !== new Set(fileIds).size) throw new AppError("VALIDATION_ERROR", "Uploaded documents were not found", { fieldErrors: { frontFileId: ["upload_missing"] } });

  const numberHash = blindIndex(`${input.documentType}:${input.issuingCountry}:${input.documentNumber}`);
  const duplicate = await prisma.identityDocument.findFirst({ where: { documentNumberHash: numberHash, userId: { not: userId } }, select: { userId: true } });

  const application = await withTransaction(async (tx) => {
    await tx.customerProfile.update({
      where: { userId },
      data: {
        dateOfBirth: parseDateOnly(input.dateOfBirth),
        nationality: input.nationality,
        country: input.country,
        city: input.city,
        addressLine: input.addressLine,
        kycStatus: "PENDING",
      },
    });
    const app = await tx.kycApplication.create({ data: { reference: generateReference("KYC"), userId, status: "PENDING" } });
    await tx.identityDocument.create({
      data: {
        userId,
        kycApplicationId: app.id,
        type: input.documentType,
        documentNumberEnc: encryptString(input.documentNumber, `kyc-doc:${userId}`),
        documentNumberHash: numberHash,
        documentNumberLast4: input.documentNumber.slice(-4),
        issuingCountry: input.issuingCountry,
        expiryDate: parseDateOnly(input.expiryDate),
        frontFileId: input.frontFileId,
        backFileId: input.backFileId ?? null,
        selfieFileId: input.selfieFileId ?? null,
      },
    });
    if (duplicate) {
      await raiseAlert(tx, {
        userId,
        rule: "DUPLICATE_IDENTITY",
        severity: "HIGH",
        details: { otherCustomerId: duplicate.userId, applicationId: app.id },
        dedupeKey: `DUPLICATE_IDENTITY:${userId}:${duplicate.userId}`,
      });
    }
    await notifyUser(tx, { userId, template: "kyc.submitted", params: { reference: app.reference } });
    await recordAudit(tx, { actorType: "CUSTOMER", actorId: userId, action: "kyc.submitted", entityType: "KycApplication", entityId: app.id, metadata: { documentType: input.documentType }, context });
    return app;
  });

  // Advisory automated check with the provider. A failure here never blocks manual review.
  try {
    const provider = getPaymentProvider();
    if (provider.capabilities.kyc) {
      const result = await provider.kyc.submitVerification({
        customer: { customerId: userId, customerNumber: user.profile.customerNumber, providerCustomerId: user.profile.providerCustomerId },
        applicationReference: application.reference,
        documentType: input.documentType,
        issuingCountry: input.issuingCountry,
        documentNumberLast4: input.documentNumber.slice(-4),
        fileIds,
        idempotencyKey: application.id,
      });
      await prisma.$transaction([
        prisma.kycApplication.update({ where: { id: application.id }, data: { providerReference: result.providerReference } }),
        prisma.providerReference.create({ data: { provider: provider.name, entityType: "KYC", entityId: application.id, externalId: result.providerReference, status: "PENDING" } }),
      ]);
    }
  } catch (error) {
    logger.warn("KYC provider submission failed; manual review continues", { applicationId: application.id, error });
  }
  return application;
}

/** Advisory provider result. Never changes the application status. */
export async function recordKycProviderCheck(tx: Tx, data: { providerReference: string; result: "CLEAR" | "CONSIDER" }) {
  const app = await tx.kycApplication.findFirst({ where: { providerReference: data.providerReference } });
  if (!app) throw new AppError("NOT_FOUND", "No KYC application matches this provider reference");
  await tx.kycApplication.update({ where: { id: app.id }, data: { providerCheckStatus: data.result } });
  return { kycApplicationId: app.id, advisory: true };
}

// ───────────────────────── Admin review ─────────────────────────

export async function listKycApplications(filters: { status?: KycStatus; page: number; pageSize?: number }) {
  const pageSize = filters.pageSize ?? 20;
  const where = filters.status ? { status: filters.status } : { status: { in: ["PENDING", "UNDER_REVIEW", "ADDITIONAL_INFO_REQUIRED"] as KycStatus[] } };
  const [items, total] = await prisma.$transaction([
    prisma.kycApplication.findMany({
      where,
      orderBy: { submittedAt: "asc" },
      skip: (filters.page - 1) * pageSize,
      take: pageSize,
      include: { user: { select: { email: true, phone: true, profile: { select: { fullName: true, customerNumber: true, riskLevel: true } } } }, reviewer: { select: { name: true } } },
    }),
    prisma.kycApplication.count({ where }),
  ]);
  return { items, total, page: filters.page, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function getKycApplicationDetail(id: string) {
  const app = await prisma.kycApplication.findUnique({
    where: { id },
    include: {
      user: { include: { profile: true } },
      reviewer: { select: { id: true, name: true, email: true } },
      documents: { select: { id: true, type: true, documentNumberLast4: true, issuingCountry: true, expiryDate: true, frontFileId: true, backFileId: true, selfieFileId: true, documentNumberHash: true } },
    },
  });
  if (!app) throw new AppError("NOT_FOUND", "KYC application not found");
  const [history, previous, duplicates] = await Promise.all([
    prisma.auditLog.findMany({ where: { entityType: "KycApplication", entityId: id }, orderBy: { id: "asc" } }),
    prisma.kycApplication.findMany({ where: { userId: app.userId, id: { not: id } }, orderBy: { submittedAt: "desc" }, select: { id: true, reference: true, status: true, submittedAt: true, decisionReason: true } }),
    prisma.identityDocument.count({ where: { documentNumberHash: { in: app.documents.map((d) => d.documentNumberHash) }, userId: { not: app.userId } } }),
  ]);
  return { app, history, previous, duplicateIdentityMatches: duplicates };
}

export async function startKycReview(input: { adminId: string; adminEmail: string; applicationId: string; context: RequestContext }) {
  return withTransaction(async (tx) => {
    const app = await tx.kycApplication.findUnique({ where: { id: input.applicationId } });
    if (!app) throw new AppError("NOT_FOUND", "KYC application not found");
    const claimed = await tx.kycApplication.updateMany({
      where: { id: app.id, status: "PENDING" },
      data: { status: "UNDER_REVIEW", reviewerId: input.adminId, reviewStartedAt: new Date() },
    });
    if (claimed.count === 0) throw new AppError("INVALID_STATE", "Only pending applications can be taken for review");
    await tx.customerProfile.update({ where: { userId: app.userId }, data: { kycStatus: "UNDER_REVIEW" } });
    await recordAudit(tx, { actorType: "ADMIN", actorId: input.adminId, actorLabel: input.adminEmail, action: "kyc.review_started", entityType: "KycApplication", entityId: app.id, context: input.context });
    return tx.kycApplication.findUniqueOrThrow({ where: { id: app.id } });
  });
}

export async function decideKyc(input: {
  adminId: string;
  adminEmail: string;
  permissions: Set<PermissionKey>;
  applicationId: string;
  decision: "APPROVE" | "REJECT" | "REQUEST_INFO";
  reason?: string;
  customerMessage?: string;
  context: RequestContext;
}) {
  const result = await withTransaction(async (tx) => {
    const app = await tx.kycApplication.findUnique({ where: { id: input.applicationId }, include: { user: { include: { profile: true } } } });
    if (!app) throw new AppError("NOT_FOUND", "KYC application not found");
    if (app.status !== "UNDER_REVIEW") throw new AppError("INVALID_STATE", "Start the review before making a decision");
    const profile = app.user.profile!;
    if (input.decision === "APPROVE" && profile.riskLevel === "HIGH" && !input.permissions.has("compliance.manage")) {
      throw new AppError("FORBIDDEN", "High-risk customers must be approved by a compliance officer");
    }
    if (input.decision !== "APPROVE" && !input.reason && !input.customerMessage) {
      throw new AppError("VALIDATION_ERROR", "A reason is required", { fieldErrors: { reason: ["required"] } });
    }
    const status: KycStatus = input.decision === "APPROVE" ? "APPROVED" : input.decision === "REJECT" ? "REJECTED" : "ADDITIONAL_INFO_REQUIRED";
    const now = new Date();
    await tx.kycApplication.update({
      where: { id: app.id },
      data: { status, decidedAt: now, reviewerId: input.adminId, decisionReason: input.reason ?? null, customerMessage: input.customerMessage ?? null, riskLevel: profile.riskLevel },
    });
    await tx.customerProfile.update({ where: { userId: app.userId }, data: { kycStatus: status, ...(status === "APPROVED" ? { kycTier: 1 } : {}) } });
    if (status === "APPROVED" && app.user.status === "PENDING_VERIFICATION") await tx.user.update({ where: { id: app.userId }, data: { status: "ACTIVE" } });
    if (status === "APPROVED") await notifyUser(tx, { userId: app.userId, template: "kyc.approved" });
    else if (status === "REJECTED") await notifyUser(tx, { userId: app.userId, template: "kyc.rejected", params: { reason: input.customerMessage ?? input.reason ?? "" } });
    else await notifyUser(tx, { userId: app.userId, template: "kyc.info_required", params: { message: input.customerMessage ?? input.reason ?? "" } });
    await recordAudit(tx, {
      actorType: "ADMIN",
      actorId: input.adminId,
      actorLabel: input.adminEmail,
      action: status === "APPROVED" ? "kyc.approved" : status === "REJECTED" ? "kyc.rejected" : "kyc.info_requested",
      entityType: "KycApplication",
      entityId: app.id,
      metadata: { reason: input.reason, customerMessage: input.customerMessage, riskLevel: profile.riskLevel, providerCheck: app.providerCheckStatus },
      context: input.context,
    });
    return { app, profile, status };
  });

  // After approval, register the customer with the partner (sandbox returns a sandbox id).
  if (result.status === "APPROVED" && !result.profile.providerCustomerId) {
    try {
      const provider = getPaymentProvider();
      if (provider.capabilities.onboarding) {
        const { providerCustomerId } = await provider.onboarding.registerCustomer({
          customer: { customerId: result.app.userId, customerNumber: result.profile.customerNumber },
          fullName: result.profile.fullName,
          nameEn: result.profile.nameEn,
          phone: result.app.user.phone,
          email: result.app.user.email,
          dateOfBirth: result.profile.dateOfBirth ? toDateOnlyString(result.profile.dateOfBirth) : "",
          nationality: result.profile.nationality ?? "",
          idempotencyKey: `onboard:${result.app.userId}`,
        });
        await prisma.customerProfile.update({ where: { userId: result.app.userId }, data: { providerCustomerId } });
      }
    } catch (error) {
      logger.warn("Provider onboarding failed after KYC approval", { userId: result.app.userId, error });
    }
  }
  return prisma.kycApplication.findUniqueOrThrow({ where: { id: input.applicationId } });
}
