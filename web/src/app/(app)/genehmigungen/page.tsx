"use client";

import { Suspense } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Check, X } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Avatar, PageHeader } from "@/components/app/page";
import { ActionButton } from "@/components/app/form";
import { EmptyState, Q } from "@/components/app/states";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { addDays, fmtDate, fmtDateTime, fmtLongDay, fmtTime, hm, num } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";

function Decide({ base, invalidate }: { base: string; invalidate: string[] }) {
  const { t } = useI18n();
  return (
    <div className="flex shrink-0 gap-2">
      <ActionButton label={t("common.reject")} variant="outline" icon={<X />} path={`${base}/reject`} withNote noteLabel={t("appr.note")} invalidate={invalidate} success={t("appr.rejected")} />
      <ActionButton label={t("common.approve")} icon={<Check />} path={`${base}/approve`} withNote noteLabel={t("appr.note")} invalidate={invalidate} success={t("appr.approved")} testId="approve" />
    </div>
  );
}

const inv = ["/absences", "/corrections", "/swaps", "/dashboard", "/time", "/entitlements"];

function Card({ name, children, actions }: { name: string; children: React.ReactNode; actions: React.ReactNode }) {
  return (
    <li className="flex flex-col gap-3 rounded-xl bg-card p-4 sm:flex-row sm:items-center sm:gap-4 sm:px-5">
      <Avatar name={name} />
      <div className="min-w-0 flex-1">
        <p className="font-bold tracking-tight">{name}</p>
        {children}
      </div>
      {actions}
    </li>
  );
}

/** The asked days one by one, weekends lighter, so that the length is visible at a glance. */
function DayStrip({ from, to, color }: { from: string; to: string; color: string }) {
  const { locale } = useI18n();
  const days: string[] = [];
  for (let d = from; d <= to && days.length < 32; d = addDays(d, 1)) days.push(d);
  if (days.length > 31) return null;
  return (
    <span className="ds" aria-hidden>
      {days.map((d) => {
        const wd = new Date(`${d}T12:00:00Z`).getUTCDay();
        return (
          <i key={d} className={wd === 0 || wd === 6 ? "ds-free" : undefined} style={{ "--c": color } as React.CSSProperties}>
            {new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "de-DE", { weekday: "narrow", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`))}
          </i>
        );
      })}
    </span>
  );
}

function Absences() {
  const { t, locale } = useI18n();
  const q = useApi<Schemas["ListAbsencesRow"][]>("/absences", { status: "pending" });
  return (
    <Q q={q} empty={<EmptyState title={t("appr.empty")} />}>
      {(rows) => (
        <ul className="space-y-3">
          {rows.map((a) => (
            <Card key={a.id} name={`${a.firstName} ${a.lastName}`} actions={<Decide base={`/absences/${a.id}`} invalidate={inv} />}>
              <p className="mt-0.5 flex flex-wrap items-center gap-2 text-sm">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full" style={{ background: a.color }} aria-hidden />
                  {a.typeName}
                </span>
                <span className="text-muted-foreground">·</span>
                <span className="tabular">
                  {fmtDate(a.startDate, locale)} – {fmtDate(a.endDate, locale)}
                </span>
                <span className="text-muted-foreground">({num(a.days, locale, a.days % 1 ? 1 : 0)} {t("common.days")})</span>
              </p>
              <DayStrip from={a.startDate} to={a.endDate} color={a.color} />
              {a.note && <p className="mt-1.5 text-sm text-muted-foreground">„{a.note}“</p>}
              <p className="mt-1 text-xs text-muted-foreground">{fmtDateTime(a.createdAt, locale)}</p>
            </Card>
          ))}
        </ul>
      )}
    </Q>
  );
}

function Corrections() {
  const { t, locale } = useI18n();
  const q = useApi<Schemas["ListCorrectionsRow"][]>("/corrections", { status: "pending" });
  return (
    <Q q={q} empty={<EmptyState title={t("appr.empty")} />}>
      {(rows) => (
        <ul className="space-y-3">
          {rows.map((c) => (
            <Card key={c.id} name={`${c.firstName} ${c.lastName}`} actions={<Decide base={`/corrections/${c.id}`} invalidate={inv} />}>
              <p className="mt-0.5 text-sm">
                <span className="font-medium">{t(`corr.kind.${c.kind}` as Key)}</span> · {fmtLongDay(c.workDate, locale)}
              </p>
              {c.startedAt && (
                <p className="tabular text-sm">
                  {fmtTime(c.startedAt, locale)}–{c.endedAt ? fmtTime(c.endedAt, locale) : "…"}
                  {c.breakMinutes > 0 && <span className="text-muted-foreground"> · {t("common.break")} {hm(c.breakMinutes)}</span>}
                </p>
              )}
              <p className="mt-1 text-sm text-muted-foreground">„{c.reason}“</p>
            </Card>
          ))}
        </ul>
      )}
    </Q>
  );
}

function Swaps() {
  const { t, locale } = useI18n();
  const q = useApi<Schemas["ListSwapsRow"][]>("/swaps");
  return (
    <Q q={q} isEmpty={(r) => !r.some((s) => s.status === "pending_lead")} empty={<EmptyState title={t("appr.empty")} />}>
      {(rows) => (
        <ul className="space-y-3">
          {rows
            .filter((s) => s.status === "pending_lead")
            .map((s) => (
              <Card key={s.id} name={s.fromName} actions={<Decide base={`/swaps/${s.id}`} invalidate={inv} />}>
                <p className="mt-0.5 flex items-center gap-1.5 text-sm">
                  <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden /> {s.toName}
                </p>
                <p className="tabular text-sm">
                  {fmtLongDay(new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date(s.startsAt)), locale)},{" "}
                  {fmtTime(s.startsAt, locale)}–{fmtTime(s.endsAt, locale)}
                </p>
                {s.message && <p className="mt-1 text-sm text-muted-foreground">„{s.message}“</p>}
              </Card>
            ))}
        </ul>
      )}
    </Q>
  );
}

function Approvals() {
  const { t } = useI18n();
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const tab = params.get("tab") ?? "absences";
  return (
    <>
      <PageHeader title={t("appr.title")} subtitle={t("appr.subtitle")} />
      <Tabs value={tab} onValueChange={(v) => router.replace(`${path}?tab=${v}`, { scroll: false })}>
        <TabsList className="mb-4">
          <TabsTrigger value="absences">{t("appr.absences")}</TabsTrigger>
          <TabsTrigger value="corrections">{t("appr.corrections")}</TabsTrigger>
          <TabsTrigger value="swaps">{t("appr.swaps")}</TabsTrigger>
        </TabsList>
        <TabsContent value="absences">
          <Absences />
        </TabsContent>
        <TabsContent value="corrections">
          <Corrections />
        </TabsContent>
        <TabsContent value="swaps">
          <Swaps />
        </TabsContent>
      </Tabs>
    </>
  );
}

export default function ApprovalsPage() {
  return (
    <Suspense>
      <Approvals />
    </Suspense>
  );
}
