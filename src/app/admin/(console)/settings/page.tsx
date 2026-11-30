import type { Metadata } from "next";
import { Circle } from "lucide-react";
import { ExchangeRateProposalForm } from "@/components/admin/proposal-forms";
import { ActionButton } from "@/components/client/action-button";
import { ApiForm } from "@/components/client/api-form";
import { DataTable, DescriptionList, Money, Notice, PageHeader, Panel, PanelHeader, StatusBadge, Tabs } from "@/components/ui/display";
import { prisma } from "@/database/client";
import { getI18n } from "@/lib/i18n/server";
import { formatDateTime } from "@/lib/i18n/format";
import type { CurrencyCode } from "@/lib/money";
import { ROLE_KEYS } from "@/modules/admin/rbac";
import { listAdmins } from "@/modules/admin/admin-user.service";
import { requireAdminPage } from "@/modules/auth/guards";
import { DEFAULT_SETTINGS, getSetting, SETTING_KEYS } from "@/modules/settings/settings.service";
import { getProviderStatus } from "@/providers/registry";

export const metadata: Metadata = { title: "Settings" };
type Tab = "provider" | "business" | "rates" | "admins" | "webhooks";
const CURRENCIES: CurrencyCode[] = ["IQD", "USD"];

export default async function AdminSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { t, locale } = await getI18n();
  const auth = await requireAdminPage("settings.read");
  const sp = await searchParams;
  const s = t.admin.settings;
  const can = (p: Parameters<typeof auth.permissions.has>[0]) => auth.permissions.has(p);
  const tabs: Tab[] = ["provider", "business", "rates", ...(can("admins.manage") ? (["admins"] as const) : []), ...(can("webhooks.manage") ? (["webhooks"] as const) : [])];
  const tab: Tab = tabs.find((x) => x === sp.tab) ?? "provider";

  return (
    <div className="space-y-6">
      <PageHeader title={s.title} />
      <Tabs label={s.title} items={tabs.map((x) => ({ href: `/admin/settings?tab=${x}`, label: s.tabs[x], active: x === tab }))} />
      {tab === "provider" && <ProviderTab />}
      {tab === "business" && <BusinessTab canPropose={can("settings.propose")} />}
      {tab === "rates" && <RatesTab canPropose={can("rates.propose")} />}
      {tab === "admins" && <AdminsTab currentAdminId={auth.admin.id} />}
      {tab === "webhooks" && <WebhooksTab />}
    </div>
  );

  async function ProviderTab() {
    const status = getProviderStatus();
    const caps = status.capabilities;
    const capKeys = ["onboarding", "kyc", "wallets", "deposits", "withdrawals", "transfers", "cards", "refunds"] as const;
    return (
      <div className="grid gap-6 xl:grid-cols-2">
        <div className="space-y-6">
          {status.sandbox && <Notice tone="gold" title={t.common.sandboxBanner}>{t.common.sandboxExplainer}</Notice>}
          <Panel>
            <PanelHeader title={s.provider} />
            <DescriptionList
              items={[
                { label: s.mode, value: <StatusBadge tone={status.sandbox ? "gold" : "info"} label={status.mode} /> },
                { label: t.admin.ledger.provider, value: <span dir="ltr">{status.name}</span> },
                { label: s.productionFlag, value: status.productionEnabledFlag ? s.on : s.off },
                { label: t.common.currency, value: caps.currencies.join(", ") || t.common.none },
                { label: t.cards.network, value: caps.cardNetworks.map((n) => t.networks[n]).join(", ") || t.common.none },
              ]}
            />
          </Panel>
          <Panel>
            <PanelHeader title={s.capabilities} />
            <ul className="grid gap-px bg-white/[0.04] sm:grid-cols-2">
              {capKeys.map((k) => (
                <li key={k} className="flex items-center justify-between bg-ink-800 px-5 py-3 text-sm">
                  <span>{s.capabilityNames[k]}</span>
                  <StatusBadge tone={caps[k] ? "positive" : "neutral"} label={caps[k] ? s.on : s.off} />
                </li>
              ))}
            </ul>
          </Panel>
        </div>
        <Panel>
          <PanelHeader title={s.goLive} description={s.goLiveNote} />
          <ol className="space-y-3 p-5">
            {s.goLiveItems.map((item, i) => (
              <li key={item} className="flex items-start gap-3 text-sm">
                <Circle aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-mist-500" />
                <span className="text-mist-200"><span className="num text-mist-500">{i + 1}.</span> {item}</span>
              </li>
            ))}
          </ol>
        </Panel>
      </div>
    );
  }

  async function BusinessTab({ canPropose }: { canPropose: boolean }) {
    const [rows, fees, limits] = await Promise.all([prisma.systemSetting.findMany(), getSetting("fees"), getSetting("limits")]);
    const raw = (key: (typeof SETTING_KEYS)[number]) => rows.find((r) => r.key === key)?.value ?? DEFAULT_SETTINGS[key];
    const feeKeys = ["transfer", "withdrawal", "deposit", "cardVirtual", "cardPhysical", "cardReplacement"] as const;
    const limitKeys = ["minTransactionMinor", "perTransactionMaxMinor", "dailyOutgoingMaxMinor", "monthlyOutgoingMaxMinor", "depositPerTransactionMaxMinor", "maxBalanceMinor"] as const;
    const feeRows = feeKeys.flatMap((k) => CURRENCIES.map((c) => ({ id: `${k}-${c}`, k, c, rule: fees[k][c] })));
    return (
      <div className="space-y-6">
        <Notice tone="caution">{s.sampleValues} {s.proposeHint}</Notice>
        <Panel>
          <PanelHeader title={s.fees} />
          <DataTable
            rows={feeRows}
            rowKey={(r) => r.id}
            empty={t.admin.noResults}
            columns={[
              { key: "name", header: t.common.type, cell: (r) => s.feeNames[r.k] },
              { key: "cur", header: t.common.currency, cell: (r) => r.c },
              { key: "fixed", header: s.feeColumns.fixed, align: "end", cell: (r) => <Money minor={r.rule.fixedMinor} currency={r.c} locale={locale} /> },
              { key: "bps", header: s.feeColumns.percent, align: "end", cell: (r) => <span dir="ltr" className="num">{(r.rule.bps / 100).toFixed(2)}%</span> },
              { key: "min", header: s.feeColumns.min, align: "end", cell: (r) => <Money minor={r.rule.minMinor} currency={r.c} locale={locale} /> },
              { key: "max", header: s.feeColumns.max, align: "end", cell: (r) => (r.rule.maxMinor === null ? <span className="text-mist-500">{s.noMax}</span> : <Money minor={r.rule.maxMinor} currency={r.c} locale={locale} />) },
            ]}
          />
        </Panel>
        <Panel>
          <PanelHeader title={s.limits} />
          <DataTable
            rows={[...limitKeys]}
            rowKey={(k) => k}
            empty={t.admin.noResults}
            columns={[
              { key: "name", header: t.common.type, cell: (k) => s.limitNames[k] },
              ...CURRENCIES.map((c) => ({ key: c, header: c, align: "end" as const, cell: (k: (typeof limitKeys)[number]) => <Money minor={limits[c][k]} currency={c} locale={locale} /> })),
            ]}
          />
        </Panel>
        <div className="grid gap-6 xl:grid-cols-2">
          {SETTING_KEYS.map((key) => (
            <Panel key={key}>
              <PanelHeader title={s[key]} description={key === "fees" || key === "limits" || key === "aml" || key === "cards" ? s.minorUnitsHint : undefined} />
              <details className="group">
                <summary className="cursor-pointer px-5 py-3 text-sm text-gold-200">{s.current}</summary>
                <pre dir="ltr" className="max-h-72 overflow-auto px-5 pb-4 text-start text-xs leading-relaxed text-mist-300">{JSON.stringify(raw(key), null, 2)}</pre>
              </details>
              {canPropose && (
                <details className="border-t border-white/[0.06]">
                  <summary className="cursor-pointer px-5 py-3 text-sm text-gold-200">{t.admin.approvals.proposeSettings}</summary>
                  <div className="px-5 pb-5">
                    <ApiForm
                      endpoint="/api/v1/admin/approvals"
                      extra={{ type: "SETTINGS_CHANGE", key }}
                      submitLabel={t.admin.approvals.proposeSettings}
                      successMessage={t.admin.approvals.submitted}
                      resetOnSuccess={false}
                      fields={[
                        { name: "value", label: s.editJson, type: "textarea", json: true, required: true, dir: "ltr", defaultValue: JSON.stringify(raw(key), null, 2) },
                        { name: "reason", label: t.common.reason, type: "textarea", required: true, hint: t.admin.approvals.reasonHint },
                      ]}
                    />
                  </div>
                </details>
              )}
            </Panel>
          ))}
        </div>
      </div>
    );
  }

  async function RatesTab({ canPropose }: { canPropose: boolean }) {
    const rates = await prisma.exchangeRate.findMany({ orderBy: { effectiveAt: "desc" }, take: 30 });
    const people = await prisma.adminUser.findMany({ where: { id: { in: [...new Set(rates.flatMap((r) => [r.createdById, r.approvedById]))] } }, select: { id: true, name: true } });
    const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? t.common.none;
    return (
      <div className="space-y-6">
        <Panel>
          <PanelHeader title={s.exchangeRates} description={t.admin.approvals.rateHint} />
          {rates.length === 0 ? (
            <p className="px-5 pb-5 text-sm text-mist-400">{s.noRates}</p>
          ) : (
            <DataTable
              rows={rates}
              rowKey={(r) => r.id}
              empty={s.noRates}
              columns={[
                { key: "pair", header: s.pair, cell: (r) => <span dir="ltr" className="num">{r.baseCurrency}/{r.quoteCurrency}</span> },
                { key: "rate", header: t.admin.approvals.rate, align: "end", cell: (r) => <span dir="ltr" className="num text-white">{r.rate.toString()}</span> },
                { key: "source", header: t.admin.approvals.source, cell: (r) => r.source },
                { key: "eff", header: t.admin.approvals.effectiveAt, cell: (r) => formatDateTime(r.effectiveAt, locale) },
                { key: "by", header: `${t.admin.approvals.maker} / ${t.admin.approvals.checker}`, cell: (r) => `${nameOf(r.createdById)} / ${nameOf(r.approvedById)}` },
              ]}
            />
          )}
        </Panel>
        {canPropose && (
          <Panel>
            <PanelHeader title={t.admin.approvals.newRate} description={s.proposeHint} />
            <div className="p-5">
              <ExchangeRateProposalForm t={t} />
            </div>
          </Panel>
        )}
      </div>
    );
  }

  async function AdminsTab({ currentAdminId }: { currentAdminId: string }) {
    const admins = await listAdmins();
    const roleOptions = ROLE_KEYS.map((k) => ({ value: k, label: t.admin.roles[k] ?? k }));
    return (
      <div className="space-y-6">
        <Panel>
          <PanelHeader title={s.admins} />
          <ul className="divide-y divide-white/[0.05]">
            {admins.map((a) => {
              const self = a.id === currentAdminId;
              return (
                <li key={a.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-white">
                        {a.name} {self && <span className="text-xs text-gold-200">({s.you})</span>}
                      </p>
                      <p dir="ltr" className="truncate text-start text-xs text-mist-400">{a.email}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <StatusBadge tone="gold" label={t.admin.roles[a.role.key] ?? a.role.name} />
                      <StatusBadge status={a.status} label={t.status.admin[a.status]} />
                      <StatusBadge tone={a.mfaEnabledAt ? "positive" : "caution"} label={`${s.mfa}: ${a.mfaEnabledAt ? s.enrolled : s.notEnrolled}`} />
                      <span className="text-mist-500">{s.lastLogin}: {a.lastLoginAt ? formatDateTime(a.lastLoginAt, locale) : t.common.none}</span>
                    </div>
                  </div>
                  {!self && (
                    <div className="mt-3 flex flex-wrap items-start gap-2">
                      {a.status === "ACTIVE" ? (
                        <ActionButton endpoint={`/api/v1/admin/admin-users/${a.id}`} method="PATCH" body={{ status: "DISABLED" }} label={s.disable} variant="danger" confirm={{ title: s.disable, body: a.email }} successMessage={s.adminUpdated} />
                      ) : (
                        <ActionButton endpoint={`/api/v1/admin/admin-users/${a.id}`} method="PATCH" body={{ status: "ACTIVE" }} label={s.enable} successMessage={s.adminUpdated} />
                      )}
                      <details className="min-w-[16rem] flex-1 rounded-xl border border-white/[0.06]">
                        <summary className="cursor-pointer px-4 py-2 text-sm text-gold-200">{s.changeRole}</summary>
                        <div className="px-4 pb-4">
                          <ApiForm endpoint={`/api/v1/admin/admin-users/${a.id}`} method="PATCH" submitLabel={s.changeRole} successMessage={s.adminUpdated} resetOnSuccess={false} variant="secondary" fields={[{ name: "roleKey", label: t.admin.role, type: "select", required: true, defaultValue: a.role.key, options: roleOptions }]} />
                        </div>
                      </details>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Panel>
        <Panel>
          <PanelHeader title={s.createAdmin} />
          <div className="p-5">
            <ApiForm
              endpoint="/api/v1/admin/admin-users"
              submitLabel={s.createAdmin}
              successMessage={s.adminCreated}
              columns={2}
              fields={[
                { name: "name", label: s.name, required: true },
                { name: "email", label: t.admin.email, type: "email", required: true, dir: "ltr" },
                { name: "roleKey", label: t.admin.role, type: "select", required: true, defaultValue: "CUSTOMER_SUPPORT", options: roleOptions },
                { name: "password", label: s.password, type: "password", required: true, dir: "ltr", hint: s.passwordHint },
              ]}
            />
          </div>
        </Panel>
      </div>
    );
  }

  async function WebhooksTab() {
    const events = await prisma.webhookEvent.findMany({ orderBy: { receivedAt: "desc" }, take: 50 });
    return (
      <Panel>
        <PanelHeader title={s.webhooks} />
        <DataTable
          rows={events}
          rowKey={(e) => e.id}
          empty={t.admin.noResults}
          columns={[
            { key: "type", header: s.event, cell: (e) => <span className="flex flex-col"><span dir="ltr" className="text-start text-white">{e.eventType}</span><span dir="ltr" className="num text-start text-xs text-mist-500">{e.provider} {e.eventId}</span></span> },
            { key: "status", header: t.common.status, cell: (e) => <StatusBadge status={e.status} label={t.status.webhook[e.status]} /> },
            { key: "attempts", header: s.attempts, align: "end", cell: (e) => <span className="num">{e.attempts}</span> },
            { key: "received", header: s.received, cell: (e) => formatDateTime(e.receivedAt, locale) },
            { key: "error", header: s.lastError, cell: (e) => <span className="text-xs text-negative">{e.lastError ?? ""}</span> },
            { key: "actions", header: t.common.actions, cell: (e) => (e.status === "FAILED" ? <ActionButton endpoint={`/api/v1/admin/webhooks/${e.id}`} label={s.retry} successMessage={s.retried} /> : null) },
          ]}
        />
      </Panel>
    );
  }
}
