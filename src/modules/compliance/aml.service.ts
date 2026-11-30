import type { AmlRule, Prisma, RiskLevel } from "@prisma/client";
import type { Db, Tx } from "@/database/client";
import { generateReference } from "@/lib/ids";
import { getSetting } from "@/modules/settings/settings.service";

/**
 * Transaction monitoring rules (configurable thresholds in system setting "aml").
 * Rules only RAISE ALERTS for human review by compliance officers. The system never makes a legal
 * determination, never blocks a customer automatically on an alert, and never files reports.
 */
interface AlertDraft {
  rule: AmlRule;
  severity: RiskLevel;
  details: Record<string, unknown>;
  dedupeKey: string;
}

export async function evaluateTransactionRules(tx: Tx, paymentTransactionId: string): Promise<number> {
  const pt = await tx.paymentTransaction.findUnique({
    where: { id: paymentTransactionId },
    include: { user: { select: { createdAt: true } } },
  });
  if (!pt || !["PENDING", "PROCESSING", "COMPLETED"].includes(pt.status)) return 0;
  const aml = await getSetting("aml", tx);
  const threshold = aml.largeTransactionMinor[pt.currency];
  const activeStatuses = { in: ["PENDING", "PROCESSING", "COMPLETED"] as Array<"PENDING" | "PROCESSING" | "COMPLETED"> };
  const drafts: AlertDraft[] = [];

  if (pt.amountMinor >= threshold) {
    drafts.push({
      rule: "LARGE_TRANSACTION",
      severity: "MEDIUM",
      details: { amountMinor: pt.amountMinor.toString(), thresholdMinor: threshold.toString(), currency: pt.currency, category: pt.category },
      dedupeKey: `LARGE:${pt.id}`,
    });
  }

  if (pt.direction === "OUT") {
    const windowMs = aml.velocityWindowMinutes * 60_000;
    const count = await tx.paymentTransaction.count({
      where: { userId: pt.userId, direction: "OUT", status: activeStatuses, createdAt: { gte: new Date(Date.now() - windowMs) } },
    });
    if (count >= aml.velocityCount) {
      drafts.push({
        rule: "HIGH_VELOCITY",
        severity: "MEDIUM",
        details: { count, windowMinutes: aml.velocityWindowMinutes },
        dedupeKey: `VELOCITY:${pt.userId}:${Math.floor(Date.now() / windowMs)}`,
      });
    }
  }

  const lower = (threshold * 80n) / 100n;
  if (pt.amountMinor >= lower && pt.amountMinor < threshold) {
    const windowMs = aml.structuringWindowHours * 3_600_000;
    const near = await tx.paymentTransaction.count({
      where: {
        userId: pt.userId,
        currency: pt.currency,
        status: activeStatuses,
        amountMinor: { gte: lower, lt: threshold },
        createdAt: { gte: new Date(Date.now() - windowMs) },
      },
    });
    if (near >= aml.structuringCount) {
      drafts.push({
        rule: "STRUCTURING",
        severity: "HIGH",
        details: { transactionsNearThreshold: near, windowHours: aml.structuringWindowHours, currency: pt.currency },
        dedupeKey: `STRUCTURING:${pt.userId}:${Math.floor(Date.now() / windowMs)}`,
      });
    }
  }

  const accountAgeDays = (Date.now() - pt.user.createdAt.getTime()) / 86_400_000;
  if (accountAgeDays < aml.newAccountDays && pt.amountMinor >= threshold / 2n) {
    drafts.push({
      rule: "NEW_ACCOUNT_HIGH_VALUE",
      severity: "MEDIUM",
      details: { accountAgeDays: Math.floor(accountAgeDays), amountMinor: pt.amountMinor.toString(), currency: pt.currency },
      dedupeKey: `NEW_ACCOUNT:${pt.id}`,
    });
  }

  if (drafts.length === 0) return 0;
  const created = await tx.amlAlert.createMany({
    data: drafts.map((d) => ({
      reference: generateReference("AML"),
      userId: pt.userId,
      paymentTransactionId: pt.id,
      rule: d.rule,
      severity: d.severity,
      details: d.details as Prisma.InputJsonValue,
      dedupeKey: d.dedupeKey,
    })),
    skipDuplicates: true,
  });
  if (created.count > 0) await refreshCustomerRisk(tx, pt.userId);
  return created.count;
}

export async function raiseAlert(
  db: Db,
  input: { userId: string; rule: AmlRule; severity: RiskLevel; details: Record<string, unknown>; dedupeKey: string; paymentTransactionId?: string },
): Promise<void> {
  await db.amlAlert.createMany({
    data: [
      {
        reference: generateReference("AML"),
        userId: input.userId,
        paymentTransactionId: input.paymentTransactionId ?? null,
        rule: input.rule,
        severity: input.severity,
        details: input.details as Prisma.InputJsonValue,
        dedupeKey: input.dedupeKey,
      },
    ],
    skipDuplicates: true,
  });
  await refreshCustomerRisk(db, input.userId);
}

/** Recomputes the customer risk indicator from open alerts unless a compliance officer has overridden it. */
export async function refreshCustomerRisk(db: Db, userId: string): Promise<void> {
  const profile = await db.customerProfile.findUnique({ where: { userId }, select: { riskOverrideReason: true, isPep: true } });
  if (!profile || profile.riskOverrideReason) return;
  const open = await db.amlAlert.findMany({ where: { userId, status: { in: ["OPEN", "ESCALATED"] } }, select: { rule: true, severity: true } });
  const high = open.some((a) => a.severity === "HIGH");
  const level: RiskLevel = high || open.length >= 3 || profile.isPep ? "HIGH" : open.length > 0 ? "MEDIUM" : "LOW";
  const factors = [...new Set(open.map((a) => a.rule as string))];
  if (profile.isPep) factors.push("PEP");
  await db.customerProfile.update({ where: { userId }, data: { riskLevel: level, riskFactors: factors } });
}
