import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/client/action-button";
import { DataTable, Notice, PageHeader, Panel, StatusBadge, Tabs } from "@/components/ui/display";
import { prisma } from "@/database/client";
import { getI18n } from "@/lib/i18n/server";
import { formatDateTime } from "@/lib/i18n/format";
import { requireAdminPage } from "@/modules/auth/guards";

export const metadata: Metadata = { title: "Cards" };

export default async function AdminCardsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { t, locale } = await getI18n();
  const auth = await requireAdminPage("cards.read");
  const sp = await searchParams;
  const tab = sp.tab === "cards" ? "cards" : sp.tab === "failed" ? "failed" : "requests";
  const canManage = auth.permissions.has("cards.manage");
  const c = t.admin.cards;
  const include = { user: { select: { id: true, profile: { select: { fullName: true, customerNumber: true } } } } } as const;
  const [requests, cards] = await Promise.all([
    tab === "cards" ? Promise.resolve([]) : prisma.cardRequest.findMany({ where: tab === "failed" ? { status: { in: ["FAILED", "REJECTED"] } } : {}, orderBy: { createdAt: "desc" }, take: 100, include }),
    tab === "cards" ? prisma.card.findMany({ orderBy: { createdAt: "desc" }, take: 100, include }) : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader title={t.admin.nav.cards} lead={c.noPan} />
      <Tabs
        label={t.admin.nav.cards}
        items={[
          { href: "/admin/cards", label: c.requests, active: tab === "requests" },
          { href: "/admin/cards?tab=cards", label: c.allCards, active: tab === "cards" },
          { href: "/admin/cards?tab=failed", label: c.failed, active: tab === "failed" },
        ]}
      />
      {tab !== "cards" ? (
        <Panel>
          <DataTable
            rows={requests}
            rowKey={(r) => r.id}
            empty={t.admin.noResults}
            columns={[
              { key: "ref", header: t.common.reference, cell: (r) => <span dir="ltr" className="num text-white">{r.reference}</span> },
              { key: "customer", header: t.common.customer, cell: (r) => <Link href={`/admin/customers/${r.user.id}`} className="hover:text-gold">{r.user.profile?.fullName}</Link> },
              { key: "type", header: t.common.type, cell: (r) => `${t.networks[r.network]} ${t.cardForms[r.form]} ${t.productTypes[r.productType]} — ${r.currency}${r.type === "REPLACEMENT" ? " ↺" : ""}` },
              { key: "status", header: t.common.status, cell: (r) => <StatusBadge status={r.status} label={t.status.cardRequest[r.status]} /> },
              { key: "provider", header: c.providerReference, cell: (r) => <span dir="ltr" className="num text-xs text-mist-400">{r.providerReference ?? r.failureReason ?? t.common.none}</span> },
              { key: "date", header: t.common.created, cell: (r) => formatDateTime(r.createdAt, locale) },
              {
                key: "actions",
                header: t.common.actions,
                cell: (r) =>
                  canManage && r.status === "REQUESTED" ? (
                    <div className="flex gap-2">
                      <ActionButton endpoint={`/api/v1/admin/card-requests/${r.id}`} body={{ action: "approve" }} label={c.approveSubmit} variant="primary" confirm={{ title: c.approveSubmit }} />
                      <ActionButton endpoint={`/api/v1/admin/card-requests/${r.id}`} body={{ action: "reject" }} label={c.reject} variant="danger" reason={{ field: "reason", label: t.common.reason, required: true }} />
                    </div>
                  ) : null,
              },
            ]}
          />
        </Panel>
      ) : (
        <Panel>
          <DataTable
            rows={cards}
            rowKey={(card) => card.id}
            empty={t.admin.noResults}
            columns={[
              { key: "card", header: t.transactions.card, cell: (card) => <span>{t.networks[card.network]} {t.cardForms[card.form]} <span dir="ltr" className="num text-mist-400">•••• {card.last4 ?? "----"}</span></span> },
              { key: "customer", header: t.common.customer, cell: (card) => <Link href={`/admin/customers/${card.user.id}`} className="hover:text-gold">{card.user.profile?.fullName}</Link> },
              { key: "status", header: t.common.status, cell: (card) => <StatusBadge status={card.status} label={t.status.card[card.status]} /> },
              { key: "delivery", header: t.cards.delivery, cell: (card) => (card.form === "PHYSICAL" ? t.status.delivery[card.deliveryStatus] : t.common.none) },
              {
                key: "actions",
                header: t.common.actions,
                cell: (card) =>
                  canManage && card.providerCardToken ? (
                    <div className="flex gap-2">
                      {card.status === "ACTIVE" && <ActionButton endpoint={`/api/v1/admin/cards/${card.id}`} body={{ action: "freeze" }} label={c.freeze} reason={{ field: "reason", label: t.common.reason, required: true }} />}
                      {card.status === "FROZEN" && <ActionButton endpoint={`/api/v1/admin/cards/${card.id}`} body={{ action: "unfreeze" }} label={c.unfreeze} reason={{ field: "reason", label: t.common.reason, required: true }} />}
                      {!["BLOCKED", "CANCELLED", "EXPIRED"].includes(card.status) && <ActionButton endpoint={`/api/v1/admin/cards/${card.id}`} body={{ action: "block" }} label={c.block} variant="danger" reason={{ field: "reason", label: t.common.reason, required: true }} />}
                    </div>
                  ) : null,
              },
            ]}
          />
        </Panel>
      )}
      {!canManage && <Notice tone="neutral">{t.errors.FORBIDDEN}</Notice>}
    </div>
  );
}
