import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, CircleAlert, MonitorSmartphone } from "lucide-react";
import { ActionButton } from "@/components/client/action-button";
import { ApiForm } from "@/components/client/api-form";
import { LanguageSwitcher, SignOutButton } from "@/components/client/widgets";
import { ButtonLink } from "@/components/ui/button";
import { DescriptionList, PageHeader, Panel, PanelHeader, StatusBadge } from "@/components/ui/display";
import { getI18n } from "@/lib/i18n/server";
import { fmt } from "@/lib/i18n/config";
import { formatDate, formatDateTime } from "@/lib/i18n/format";
import { formatIraqiPhone } from "@/lib/phone";
import { requireCustomerPage } from "@/modules/auth/guards";
import { listCustomerSessions } from "@/modules/auth/auth.service";

export const metadata: Metadata = { title: "Profile" };

function deviceName(userAgent: string | null, fallback: string): string {
  if (!userAgent) return fallback;
  const os = /iPhone|iPad/.test(userAgent) ? "iOS" : /Android/.test(userAgent) ? "Android" : /Windows/.test(userAgent) ? "Windows" : /Mac OS/.test(userAgent) ? "macOS" : /Linux/.test(userAgent) ? "Linux" : null;
  const browser = /Edg\//.test(userAgent) ? "Edge" : /Chrome\//.test(userAgent) ? "Chrome" : /Safari\//.test(userAgent) ? "Safari" : /Firefox\//.test(userAgent) ? "Firefox" : null;
  return [browser, os].filter(Boolean).join(" — ") || fallback;
}

export default async function ProfilePage() {
  const { t, locale } = await getI18n();
  const { user, profile, session } = await requireCustomerPage();
  const sessions = await listCustomerSessions(user.id);
  const verified = (ok: boolean, label: string) => (
    <span className={`inline-flex items-center gap-1.5 ${ok ? "text-positive" : "text-caution"}`}>
      {ok ? <CheckCircle2 aria-hidden className="h-4 w-4" /> : <CircleAlert aria-hidden className="h-4 w-4" />}
      {ok ? label : t.profile.notVerified}
    </span>
  );

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title={t.profile.title} />

      <Panel>
        <PanelHeader title={t.profile.personal} />
        <DescriptionList
          items={[
            { label: t.auth.fullName, value: profile.fullName },
            { label: t.auth.nameAr, value: <span lang="ar">{profile.nameAr}</span> },
            { label: t.auth.nameEn, value: <span dir="ltr" lang="en">{profile.nameEn}</span> },
            { label: t.profile.customerNumber, value: <span dir="ltr" className="num">{profile.customerNumber}</span> },
            { label: t.auth.phone, value: <span className="flex flex-wrap items-center justify-end gap-3"><span dir="ltr" className="num">{formatIraqiPhone(user.phone)}</span>{verified(!!user.phoneVerifiedAt, t.profile.phoneVerified)}</span> },
            { label: t.auth.email, value: <span className="flex flex-wrap items-center justify-end gap-3"><span dir="ltr">{user.email}</span>{verified(!!user.emailVerifiedAt, t.profile.emailVerified)}</span> },
            ...(profile.dateOfBirth ? [{ label: t.onboarding.dateOfBirth, value: formatDate(profile.dateOfBirth, locale) }] : []),
            ...(profile.city ? [{ label: t.onboarding.city, value: profile.city }] : []),
          ]}
        />
      </Panel>

      <Panel>
        <PanelHeader
          title={t.profile.identity}
          action={profile.kycStatus !== "APPROVED" && profile.kycStatus !== "PENDING" && profile.kycStatus !== "UNDER_REVIEW" ? <ButtonLink href="/onboarding" size="sm">{t.dashboard.kycBannerAction}</ButtonLink> : undefined}
        />
        <div className="flex items-center justify-between px-5 py-4">
          <span className="text-sm text-mist-300">{t.onboarding.statusTitle}</span>
          <StatusBadge status={profile.kycStatus} label={t.status.kyc[profile.kycStatus]} />
        </div>
      </Panel>

      <Panel>
        <PanelHeader title={t.profile.language} description={t.profile.languageHint} />
        <div className="px-5 py-4">
          <LanguageSwitcher className="border border-white/10" />
        </div>
      </Panel>

      <Panel>
        <PanelHeader title={t.profile.changePassword} />
        <div className="p-5">
          <ApiForm
            endpoint="/api/v1/auth/password"
            submitLabel={t.profile.changePassword}
            successMessage={t.profile.passwordChanged}
            columns={2}
            fields={[
              { name: "currentPassword", label: t.profile.currentPassword, type: "password", required: true, dir: "ltr", wide: true },
              { name: "newPassword", label: t.profile.newPassword, type: "password", required: true, dir: "ltr", hint: t.auth.passwordHint },
              { name: "confirmPassword", label: t.auth.confirmPassword, type: "password", required: true, dir: "ltr" },
            ]}
          />
        </div>
      </Panel>

      <Panel>
        <PanelHeader title={t.profile.sessions} />
        <ul className="divide-y divide-white/[0.05]">
          {sessions.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
              <span className="flex items-center gap-3">
                <MonitorSmartphone aria-hidden className="h-5 w-5 text-mist-400" />
                <span>
                  <span className="block text-sm text-white">
                    {deviceName(s.userAgent, t.profile.unknownDevice)}
                    {s.id === session.id && <span className="ms-2 text-xs text-gold-200">{t.profile.thisDevice}</span>}
                  </span>
                  <span className="block text-xs text-mist-500">{fmt(t.profile.lastActive, { time: formatDateTime(s.lastSeenAt, locale) })}</span>
                </span>
              </span>
              {s.id !== session.id && <ActionButton endpoint={`/api/v1/auth/sessions/${s.id}`} method="DELETE" label={t.profile.signOutDevice} variant="ghost" />}
            </li>
          ))}
        </ul>
      </Panel>

      <Panel>
        <PanelHeader title={t.profile.legal} />
        <div className="flex flex-wrap gap-4 px-5 py-4 text-sm">
          <Link href="/terms" className="text-gold-200 hover:text-gold">{t.nav.terms}</Link>
          <Link href="/privacy" className="text-gold-200 hover:text-gold">{t.nav.privacy}</Link>
          <Link href="/fees" className="text-gold-200 hover:text-gold">{t.nav.fees}</Link>
        </div>
      </Panel>

      <SignOutButton className="border border-white/10" />
    </div>
  );
}
