"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertTriangle, ArrowRight, CalendarOff, CheckCircle2, FileSpreadsheet, Lock, PencilLine, Plane, Repeat2, UserCheck, Users } from "lucide-react";
import { PageHeader, Section, Stat } from "@/components/app/page";
import { EmptyState, Q } from "@/components/app/states";
import { PresenceCard, usePresence } from "@/components/app/presence";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { fmtDateTime, fmtLongDay, monthName, todayISO } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { useSession } from "@/lib/session";

function Presence() {
  const { t } = useI18n();
  const q = usePresence();
  const [now] = useState(() => Date.now());
  return (
    <Section
      title={t("dash.presenceNow")}
      actions={
        <Link href="/anwesenheit" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
          {t("common.more")} <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      }
    >
      <Q q={q} isEmpty={(r) => !r.some((x) => x.entryId)} empty={<p className="text-sm text-muted-foreground">{t("presence.empty")}</p>}>
        {(all) => (
          <ul className="grid gap-2 md:grid-cols-2">
            {all.filter((x) => x.entryId).slice(0, 6).map((p) => (
              <PresenceCard key={p.entryId ?? p.employeeId} p={p} now={now} />
            ))}
          </ul>
        )}
      </Q>
    </Section>
  );
}

export default function DashboardPage() {
  const { t, locale } = useI18n();
  const { me, is } = useSession();
  const q = useApi<Schemas["Dashboard"]>("/dashboard");
  const manager = is("team_lead", "hr", "admin");
  return (
    <>
      <PageHeader title={t("dash.hello", { name: me.user.displayName.split(" ")[0] })} subtitle={`${fmtLongDay(todayISO(), locale)} · ${me.tenant.name}`} />
      <Q q={q}>
        {(d) => {
          const c = d.counts;
          const todo: [Key, number, string, typeof PencilLine][] = c
            ? [
                ["dash.pendingAbsences", c.pendingAbsences, "/genehmigungen?tab=absences", Plane],
                ["dash.pendingCorrections", c.pendingCorrections, "/genehmigungen?tab=corrections", PencilLine],
                ["dash.pendingSwaps", c.pendingSwaps, "/genehmigungen?tab=swaps", Repeat2],
                ["dash.openViolations", c.openViolations, "/arbeitszeitgesetz", AlertTriangle],
              ]
            : [];
          const open = todo.filter(([, n]) => n > 0);
          return (
            <div className="space-y-6">
              {c && (
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <Stat label={t("dash.present")} value={String(c.present)} icon={UserCheck} tone="success" href="/anwesenheit" />
                  <Stat label={t("dash.absentToday")} value={String(c.absentToday)} icon={CalendarOff} tone="warning" href="/kalender" />
                  <Stat label={t("dash.employees")} value={String(c.employees)} icon={Users} href="/mitarbeiter" />
                  <Stat
                    label={t("dash.openViolations")}
                    value={String(c.openViolations)}
                    icon={AlertTriangle}
                    tone={c.openViolations ? "danger" : "default"}
                    href="/arbeitszeitgesetz"
                  />
                </div>
              )}
              <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
                {c && (
                  <Section title={t("dash.todo")}>
                    {open.length === 0 ? (
                      <p className="flex items-center gap-2 text-sm text-success">
                        <CheckCircle2 className="size-4" aria-hidden /> {t("dash.nothingTodo")}
                      </p>
                    ) : (
                      <ul className="-mx-2 space-y-1">
                        {open.map(([k, n, href, Icon]) => (
                          <li key={k}>
                            <Link href={href} className="flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-accent">
                              <span className="grid size-9 place-items-center rounded-xl bg-warning-soft text-warning">
                                <Icon className="size-4" aria-hidden />
                              </span>
                              <span className="flex-1 text-sm font-medium">{t(k)}</span>
                              <span className="tabular rounded-full bg-primary px-2.5 py-0.5 text-xs font-semibold text-primary-foreground">{n}</span>
                              <ArrowRight className="size-4 text-muted-foreground" aria-hidden />
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Section>
                )}
                {manager && <Presence />}
              </div>
              {(d.payroll.length > 0 || d.periods.length > 0) && (
                <div className="grid gap-6 lg:grid-cols-2">
                  <Section title={t("dash.payroll")}>
                    {d.payroll.length === 0 ? (
                      <EmptyState title={t("pay.empty")} />
                    ) : (
                      <ul className="divide-y">
                        {d.payroll.slice(0, 5).map((p) => (
                          <li key={p.id}>
                            <Link href={`/lohnexport/${p.id}`} className="flex items-center gap-3 py-2.5 hover:text-primary">
                              <FileSpreadsheet className="size-4 text-muted-foreground" aria-hidden />
                              <span className="flex-1 text-sm font-medium capitalize">{monthName(p.year, p.month, locale)}</span>
                              <span className="text-xs text-muted-foreground">{fmtDateTime(p.createdAt, locale)}</span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Section>
                  <Section title={t("dash.periods")}>
                    <ul className="divide-y">
                      {d.periods.slice(0, 5).map((p) => (
                        <li key={`${p.year}-${p.month}`} className="flex items-center gap-3 py-2.5">
                          <Lock className="size-4 text-primary" aria-hidden />
                          <span className="flex-1 text-sm font-medium capitalize">{monthName(p.year, p.month, locale)}</span>
                          <span className="text-xs text-muted-foreground">{t("pay.lockedEmployees", { n: p.lockedCount })}</span>
                        </li>
                      ))}
                    </ul>
                  </Section>
                </div>
              )}
            </div>
          );
        }}
      </Q>
    </>
  );
}
