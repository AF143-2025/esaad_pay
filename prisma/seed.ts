/**
 * DEVELOPMENT SEED — fictional data only, SANDBOX MODE — NO REAL MONEY.
 *
 * Creates fictional administrators (one per role) and fictional customers, then drives them through
 * the REAL workflows (registration, KYC review by a seeded compliance officer, sandbox deposits
 * settled by signed webhooks, card requests/issuance, transfers, withdrawals, tickets) so every
 * balance is backed by proper ledger postings.
 *
 * Refuses to run in production. Phone numbers use the unassigned +964 700 range; e-mails use the
 * reserved .test domain.
 */
import { writeFileSync } from "node:fs";
import sharp from "sharp";
import { prisma } from "@/database/client";
import { bootstrapReferenceData } from "@/database/bootstrap";
import { encryptString } from "@/lib/crypto";
import { getEnv } from "@/lib/env";
import { parseAmountToMinor } from "@/lib/money";
import { hashPassword } from "@/lib/security/password";
import { generateTotpSecret, totpAuthUri } from "@/lib/security/totp";
import { ROLE_KEYS, type RoleKey } from "@/modules/admin/rbac";
import { registerCustomer } from "@/modules/auth/auth.service";
import { submitKyc, startKycReview, decideKyc } from "@/modules/kyc/kyc.service";
import { createDeposit } from "@/modules/wallet/deposit.service";
import { createTransfer } from "@/modules/wallet/transfer.service";
import { createWithdrawal } from "@/modules/wallet/withdrawal.service";
import { approveCardRequest, requestCard, updateCardControls } from "@/modules/cards/card.service";
import { runSandboxSimulation } from "@/providers/sandbox/simulator";
import { storeEncryptedFile } from "@/services/storage/file-storage";
import { adminReply, createGuestTicket, createTicket } from "@/modules/support/support.service";
import { createApprovalRequest } from "@/modules/approvals/approval.service";
import type { PermissionKey } from "@/modules/admin/rbac";

const ctx = { ip: "seed", userAgent: "esaad-pay-seed", requestId: "seed" };
const PASSWORD = process.env.SEED_PASSWORD || "Sandbox!2026pass";

const ADMINS: Array<{ email: string; name: string; role: RoleKey }> = [
  { email: "super@esaadpay.test", name: "Layla Super Admin (Sandbox)", role: "SUPER_ADMIN" },
  { email: "ops@esaadpay.test", name: "Karim Operations (Sandbox)", role: "OPERATIONS_MANAGER" },
  { email: "support@esaadpay.test", name: "Noor Support (Sandbox)", role: "CUSTOMER_SUPPORT" },
  { email: "compliance@esaadpay.test", name: "Hassan Compliance (Sandbox)", role: "COMPLIANCE_OFFICER" },
  { email: "compliance2@esaadpay.test", name: "Mariam Compliance (Sandbox)", role: "COMPLIANCE_OFFICER" },
  { email: "finance@esaadpay.test", name: "Yousif Finance (Sandbox)", role: "FINANCE_OFFICER" },
  { email: "finance2@esaadpay.test", name: "Rana Finance (Sandbox)", role: "FINANCE_OFFICER" },
  { email: "auditor@esaadpay.test", name: "Ali Auditor (Sandbox)", role: "READ_ONLY_AUDITOR" },
];

function ibanFor(bankCode: string, account: string): string {
  const bban = `${bankCode}${account}`;
  const numeric = `${bban}IQ00`.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let remainder = 0;
  for (const d of numeric) remainder = (remainder * 10 + Number(d)) % 97;
  return `IQ${String(98 - remainder).padStart(2, "0")}${bban}`;
}

async function sampleDocument(label: string): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400">
  <rect width="640" height="400" rx="24" fill="#151922"/><rect x="16" y="16" width="608" height="368" rx="18" fill="none" stroke="#D6B15E" stroke-width="2" stroke-dasharray="8 8"/>
  <text x="320" y="170" font-family="sans-serif" font-size="34" font-weight="700" fill="#D6B15E" text-anchor="middle">SAMPLE DOCUMENT</text>
  <text x="320" y="215" font-family="sans-serif" font-size="20" fill="#C5CAD3" text-anchor="middle">${label}</text>
  <text x="320" y="260" font-family="sans-serif" font-size="16" fill="#7E8696" text-anchor="middle">Fictional sandbox data — not a real identity document</text></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function seedAdmins() {
  const passwordHash = await hashPassword(PASSWORD);
  const credentials: Array<{ email: string; role: string; totpSecret: string; otpauth: string }> = [];
  const ids: Record<string, string> = {};
  for (const a of ADMINS) {
    const role = await prisma.role.findUniqueOrThrow({ where: { key: a.role } });
    const secret = generateTotpSecret();
    const admin = await prisma.adminUser.create({ data: { email: a.email, name: a.name, roleId: role.id, passwordHash } });
    // MFA secret is encrypted with AES-256-GCM, bound to the admin id.
    await prisma.adminUser.update({ where: { id: admin.id }, data: { mfaSecretEnc: encryptString(secret, `admin-mfa:${admin.id}`), mfaEnabledAt: new Date() } });
    ids[a.email] = admin.id;
    credentials.push({ email: a.email, role: a.role, totpSecret: secret, otpauth: totpAuthUri(secret, a.email) });
  }
  writeFileSync(".seed-credentials.local.json", JSON.stringify({ warning: "DEVELOPMENT ONLY — fictional sandbox accounts", password: PASSWORD, admins: credentials }, null, 2));
  return ids;
}

async function adminActor(id: string) {
  const admin = await prisma.adminUser.findUniqueOrThrow({ where: { id }, include: { role: { include: { permissions: { include: { permission: true } } } } } });
  return { id: admin.id, email: admin.email, permissions: new Set(admin.role.permissions.map((rp) => rp.permission.key as PermissionKey)) };
}

async function registerVerified(data: { fullName: string; nameAr: string; nameEn: string; phone: string; email: string; locale: "ar" | "en" }, verified = true) {
  const { user } = await registerCustomer(
    { ...data, password: PASSWORD, confirmPassword: PASSWORD, acceptTerms: true, acceptPrivacy: true },
    ctx,
  );
  if (verified) {
    await prisma.user.update({ where: { id: user.id }, data: { phoneVerifiedAt: new Date(), emailVerifiedAt: new Date(), status: "ACTIVE" } });
  }
  return user;
}

async function submitSampleKyc(userId: string, documentNumber: string, dob: string, city: string) {
  const front = await storeEncryptedFile({ ownerUserId: userId, purpose: "KYC_DOCUMENT", data: await sampleDocument("National ID — front"), originalName: "id-front.png" });
  const back = await storeEncryptedFile({ ownerUserId: userId, purpose: "KYC_DOCUMENT", data: await sampleDocument("National ID — back"), originalName: "id-back.png" });
  return submitKyc(
    userId,
    {
      dateOfBirth: dob,
      nationality: "IQ",
      country: "IQ",
      city,
      addressLine: `${city} — fictional sandbox address`,
      documentType: "NATIONAL_ID",
      documentNumber,
      issuingCountry: "IQ",
      expiryDate: "2031-06-30",
      frontFileId: front.id,
      backFileId: back.id,
      selfieFileId: null,
    },
    ctx,
  );
}

async function approveKyc(applicationId: string, reviewerId: string) {
  const reviewer = await adminActor(reviewerId);
  await startKycReview({ adminId: reviewer.id, adminEmail: reviewer.email, applicationId, context: ctx });
  await decideKyc({ adminId: reviewer.id, adminEmail: reviewer.email, permissions: reviewer.permissions, applicationId, decision: "APPROVE", reason: "Seed: documents reviewed (fictional sandbox data)", context: ctx });
}

async function main() {
  const env = getEnv();
  if (env.NODE_ENV === "production" || env.PAYMENT_PROVIDER_MODE !== "sandbox") {
    throw new Error("Refusing to seed: the development seed only runs in sandbox mode outside production.");
  }
  if ((await prisma.user.count()) > 0 || (await prisma.adminUser.count()) > 0) {
    console.log("Database already contains data — run `npm run db:reset` for a fresh sandbox.");
    return;
  }
  console.log("Seeding fictional sandbox data…");
  await bootstrapReferenceData();
  const admins = await seedAdmins();
  const ops = await adminActor(admins["ops@esaadpay.test"]);
  const superAdmin = await adminActor(admins["super@esaadpay.test"]);

  const ahmed = await registerVerified({ fullName: "Ahmed Ali Hussein", nameAr: "أحمد علي حسين", nameEn: "Ahmed Ali Hussein", phone: "+9647000000101", email: "ahmed@esaadpay.test", locale: "ar" });
  const sara = await registerVerified({ fullName: "Sara Mohammed Jasim", nameAr: "سارة محمد جاسم", nameEn: "Sara Mohammed Jasim", phone: "+9647000000102", email: "sara@esaadpay.test", locale: "en" });
  const omar = await registerVerified({ fullName: "Omar Hassan Kadhim", nameAr: "عمر حسن كاظم", nameEn: "Omar Hassan Kadhim", phone: "+9647000000103", email: "omar@esaadpay.test", locale: "ar" });
  await registerVerified({ fullName: "Zainab Kareem Abbas", nameAr: "زينب كريم عباس", nameEn: "Zainab Kareem Abbas", phone: "+9647000000104", email: "zainab@esaadpay.test", locale: "ar" }, false);

  const ahmedKyc = await submitSampleKyc(ahmed.id, "SBX10000101", "1992-03-14", "Baghdad");
  await approveKyc(ahmedKyc.id, admins["compliance@esaadpay.test"]);
  const saraKyc = await submitSampleKyc(sara.id, "SBX10000102", "1995-11-02", "Erbil");
  await approveKyc(saraKyc.id, admins["compliance@esaadpay.test"]);
  await submitSampleKyc(omar.id, "SBX10000103", "1989-07-21", "Basra"); // stays PENDING for the review queue

  // Sandbox deposits, settled by signed provider webhooks via the simulator.
  for (const [userId, currency, amount] of [
    [ahmed.id, "IQD", "9500000"],
    [ahmed.id, "USD", "1500"],
    [sara.id, "IQD", "750000"],
  ] as const) {
    const deposit = await createDeposit({ userId, currency, amountMinor: parseAmountToMinor(amount, currency), method: "BANK_TRANSFER", idempotencyKey: `seed-deposit-${userId}-${currency}` });
    await runSandboxSimulation({ action: "deposit_settle", depositId: deposit.id, outcome: "COMPLETED" }, ops, ctx);
  }
  // One deposit left pending so the simulator has something to settle.
  await createDeposit({ userId: sara.id, currency: "USD", amountMinor: parseAmountToMinor("300", "USD"), method: "BANK_TRANSFER", idempotencyKey: "seed-pending-deposit" });

  await createTransfer({ senderUserId: ahmed.id, recipientPhone: "+9647000000102", currency: "IQD", amountMinor: parseAmountToMinor("150000", "IQD"), note: "Lunch — thanks!", idempotencyKey: "seed-transfer-1" });

  // Virtual Visa card: request → operations approval → sandbox issuer issues it → purchases.
  const virtual = await requestCard({ userId: ahmed.id, form: "VIRTUAL", network: "VISA", productType: "DEBIT", currency: "USD", idempotencyKey: "seed-card-virtual", context: ctx });
  await approveCardRequest({ adminId: ops.id, adminEmail: ops.email, requestId: virtual.id, note: "Seed approval", context: ctx });
  await runSandboxSimulation({ action: "card_issue", cardRequestId: virtual.id, outcome: "ISSUED" }, ops, ctx);
  await runSandboxSimulation({ action: "card_purchase", cardId: virtual.cardId, amount: "42.90", merchantName: "Sandbox Online Store", channel: "ONLINE", merchantCountry: "AE", settle: true }, ops, ctx);
  // The first attempt above is declined (international payments are off by default); the customer enables them.
  await updateCardControls(ahmed.id, virtual.cardId, { internationalPaymentsEnabled: true }, ctx);
  await runSandboxSimulation({ action: "card_purchase", cardId: virtual.cardId, amount: "42.90", merchantName: "Sandbox Online Store", channel: "ONLINE", merchantCountry: "AE", settle: true }, ops, ctx);
  await runSandboxSimulation({ action: "card_purchase", cardId: virtual.cardId, amount: "18.25", merchantName: "Sandbox Coffee Baghdad", channel: "POS", merchantCountry: "IQ", settle: true }, ops, ctx);

  // Physical Mastercard waiting for operations review.
  await requestCard({
    userId: ahmed.id,
    form: "PHYSICAL",
    network: "MASTERCARD",
    productType: "PREPAID",
    currency: "IQD",
    deliveryAddress: { governorate: "Baghdad", city: "Baghdad", district: "Al-Mansour", street: "Sandbox Street 14", landmark: "Near the fictional sandbox tower", contactPhone: "+9647000000101" },
    idempotencyKey: "seed-card-physical",
    context: ctx,
  });

  // Withdrawal in progress at the partner (settle it from the sandbox console).
  await createWithdrawal({ userId: ahmed.id, currency: "IQD", amountMinor: parseAmountToMinor("250000", "IQD"), bankName: "Sandbox Partner Bank", accountHolder: "Ahmed Ali Hussein", iban: ibanFor("SBOX", "850123456789012"), idempotencyKey: "seed-withdrawal-1" });

  // Support: a customer ticket answered by support, and a public contact message.
  const ticket = await createTicket(ahmed.id, { category: "CARDS", priority: "NORMAL", subject: "When will my physical card arrive?", message: "I requested a physical Mastercard. How long does delivery take to Al-Mansour?", attachmentIds: [] });
  await adminReply({ id: admins["support@esaadpay.test"], email: "support@esaadpay.test" }, ticket.id, { message: "Thank you! Physical cards are produced by the issuing partner after approval. We'll notify you at each delivery step.", internal: false }, ctx);
  await createGuestTicket({ name: "Fictional Visitor", email: "visitor@esaadpay.test", subject: "Partnership inquiry", message: "Hello, we are a fictional merchant interested in accepting ESAAD PAY in the future." }, ctx);

  // Maker-checker example: finance proposes refunding the virtual card fee; a second officer must approve.
  const feeTx = await prisma.paymentTransaction.findFirst({ where: { userId: ahmed.id, category: "FEE" } });
  if (feeTx) {
    await createApprovalRequest(await adminActor(admins["finance@esaadpay.test"]), { type: "REFUND", paymentTransactionId: feeTx.id, amount: "5.00", reason: "Goodwill refund for launch promotion (sandbox example)", externalReference: "SBX-PROMO-001" }, ctx);
  }
  void superAdmin;

  console.log("\n✔ Sandbox seed complete — SANDBOX MODE, NO REAL MONEY");
  console.log(`  Password for every fictional account: ${PASSWORD}`);
  console.log("  Customers: ahmed@esaadpay.test (approved, funded) · sara@esaadpay.test (approved) · omar@esaadpay.test (KYC pending) · zainab@esaadpay.test (unverified)");
  console.log(`  Admins (TOTP MFA): ${ROLE_KEYS.length} roles — see .seed-credentials.local.json · current code: npm run totp -- super@esaadpay.test`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
