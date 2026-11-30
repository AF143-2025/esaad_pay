import { apiRoute, jsonData } from "@/lib/http/api";
import { prisma } from "@/database/client";
import { requireAdmin } from "@/modules/auth/session.service";
import { checkLedgerIntegrity } from "@/modules/ledger/ledger.service";

/** GET /api/v1/admin/ledger — integrity report, system accounts and recent postings. */
export const GET = apiRoute(async (req) => {
  await requireAdmin(req, "ledger.read");
  const [integrity, systemAccounts, recent] = await Promise.all([
    checkLedgerIntegrity(),
    prisma.ledgerAccount.findMany({ where: { purpose: { not: "CUSTOMER_WALLET" } }, orderBy: [{ currency: "asc" }, { code: "asc" }] }),
    prisma.ledgerTransaction.findMany({ orderBy: { postedAt: "desc" }, take: 25, include: { entries: { include: { ledgerAccount: { select: { code: true } } } } } }),
  ]);
  return jsonData({ integrity, systemAccounts, recent });
});
