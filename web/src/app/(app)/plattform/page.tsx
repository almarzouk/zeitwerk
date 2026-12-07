"use client";

import Link from "next/link";
import { ArrowRight, Building2, Clock, UserCheck, Users } from "lucide-react";
import { PageHeader, Section, Stat } from "@/components/app/page";
import { Q } from "@/components/app/states";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { fmtDay } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { PlanBadge, PLANS } from "./plan";

const nf = new Intl.NumberFormat("de-DE");

export default function PlatformPage() {
  const { t, locale } = useI18n();
  const stats = useApi<Schemas["PlatformStats"]>("/platform/stats");
  const tenants = useApi<Schemas["PlatformTenant"][]>("/platform/tenants");
  return (
    <>
      <PageHeader title={t("plat.title")} subtitle={t("plat.subtitle")} />
      <Q q={stats}>
        {(s) => {
          const max = Math.max(1, ...s.perDay.map((d) => d.entries));
          const totalPlans = Math.max(1, s.tenants);
          return (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat
                  label={t("plat.tenants")}
                  value={nf.format(s.tenants)}
                  hint={s.suspended ? `${s.suspended} ${t("plat.suspended")}` : undefined}
                  icon={Building2}
                  tone="primary"
                  href="/plattform/betriebe"
                />
                <Stat label={t("plat.employees")} value={nf.format(s.activeEmployees)} icon={Users} />
                <Stat label={t("plat.users")} value={nf.format(s.users)} hint={t("plat.active7d", { n: s.activeUsers7d })} icon={UserCheck} tone="success" />
                <Stat
                  label={t("plat.entries30d")}
                  value={nf.format(s.entries30d)}
                  hint={t("plat.absences30d", { n: s.absences30d, m: s.exports30d })}
                  icon={Clock}
                  tone="warning"
                />
              </div>

              <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
                <Section title={t("plat.perDay")}>
                  <div className="flex h-48 items-end gap-1.5" role="img" aria-label={t("plat.perDay")}>
                    {s.perDay.map((d) => (
                      <div key={d.day} className="group flex h-full flex-1 flex-col justify-end" title={`${fmtDay(d.day, locale)}: ${d.entries}`}>
                        <div className="rounded-t-md bg-primary/80 transition-colors group-hover:bg-primary" style={{ height: `${Math.max(2, (d.entries / max) * 100)}%` }} />
                      </div>
                    ))}
                  </div>
                  <div className="mt-2 flex justify-between text-xs text-muted-foreground">
                    <span>{s.perDay[0] ? fmtDay(s.perDay[0].day, locale) : ""}</span>
                    <span>{s.perDay.length ? fmtDay(s.perDay[s.perDay.length - 1].day, locale) : ""}</span>
                  </div>
                </Section>

                <div className="space-y-6">
                  <Section title={t("plat.plans")}>
                    <ul className="space-y-3">
                      {PLANS.map((p) => {
                        const n = s.plans[p] ?? 0;
                        return (
                          <li key={p} className="space-y-1.5">
                            <div className="flex items-center justify-between text-sm">
                              <PlanBadge plan={p} />
                              <span className="tabular font-medium">{n}</span>
                            </div>
                            <div className="h-2 overflow-hidden rounded-full bg-muted">
                              <div className="h-full rounded-full bg-primary" style={{ width: `${(n / totalPlans) * 100}%` }} />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </Section>
                  <Section title={t("plat.system")}>
                    <dl className="grid grid-cols-2 gap-y-2 text-sm">
                      <dt className="text-muted-foreground">{t("plat.version")}</dt>
                      <dd className="tabular text-right font-medium">{s.version}</dd>
                      <dt className="text-muted-foreground">{t("plat.database")}</dt>
                      <dd className="text-right font-medium">{s.database}</dd>
                    </dl>
                  </Section>
                </div>
              </div>
            </div>
          );
        }}
      </Q>

      <div className="mt-6">
        <Section
          title={t("plat.topTenants")}
          actions={
            <Link href="/plattform/betriebe" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
              {t("nav.platformTenants")} <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          }
        >
          <Q q={tenants}>
            {(rows) => {
              const top = [...rows].sort((a, b) => b.entries30d - a.entries30d).slice(0, 5);
              const max = Math.max(1, ...top.map((r) => r.entries30d));
              return (
                <ul className="space-y-3">
                  {top.map((r) => (
                    <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 sm:grid-cols-[14rem_minmax(0,1fr)_5rem]">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{r.name}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {r.city} · {t(`plat.plan.${r.plan}` as Key)}
                        </p>
                      </div>
                      <div className="order-3 col-span-2 h-2 overflow-hidden rounded-full bg-muted sm:order-none sm:col-span-1">
                        <div className="h-full rounded-full bg-primary" style={{ width: `${(r.entries30d / max) * 100}%` }} />
                      </div>
                      <span className="tabular text-right text-sm font-medium">{nf.format(r.entries30d)}</span>
                    </li>
                  ))}
                </ul>
              );
            }}
          </Q>
        </Section>
      </div>
    </>
  );
}
