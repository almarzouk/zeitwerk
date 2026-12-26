"use client";

import { Suspense, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { FileDown, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader, Section, StatusBadge } from "@/components/app/page";
import { DataTable } from "@/components/app/data-table";
import { MonthPicker, RangePicker } from "@/components/app/pickers";
import { EmptyState, Q } from "@/components/app/states";
import { Gauge } from "@/components/instrument/gauge";
import { useUrlState } from "@/components/viz";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { isDay } from "@/lib/clock";
import { downloadCsv } from "@/lib/csv";
import { addDays, currentYM, fmtDate, hm, hoursDec, money, num, shiftMonth, signedHm, todayISO } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

type Range = { from: string; to: string };

function Tools({ onCsv }: { onCsv?: () => void }) {
  const { t } = useI18n();
  return (
    <div className="no-print flex gap-2">
      {onCsv && (
        <Button variant="outline" size="sm" onClick={onCsv}>
          <FileDown /> {t("rep.csv")}
        </Button>
      )}
      <Button variant="outline" size="sm" onClick={() => window.print()}>
        <Printer /> {t("rep.print")}
      </Button>
    </div>
  );
}

const days = (n: number, locale: "de" | "en") => num(n, locale, n % 1 ? 1 : 0);

function Attendance({ r }: { r: Range }) {
  const { t, locale } = useI18n();
  const q = useApi<Schemas["AttendanceRow"][]>("/reports/attendance", r);
  return (
    <Q q={q} empty={<EmptyState title={t("state.empty")} />}>
      {(rows) => (
        <Section
          title={t("rep.attendance")}
          pad={false}
          actions={
            <Tools
              onCsv={() =>
                downloadCsv(
                  `soll-ist_${r.from}_${r.to}.csv`,
                  ["Personalnr", "Name", "Team", "Soll (Std)", "Ist (Std)", "Differenz (Std)", "Anwesenheitstage", "Urlaub", "Krank", "Nacht (Std)", "Sonntag (Std)", "Feiertag (Std)", "Verstöße"],
                  rows.map((x) => [
                    x.personnelNo,
                    x.name,
                    x.teamName,
                    hoursDec(x.targetMinutes),
                    hoursDec(x.actualMinutes),
                    hoursDec(x.deltaMinutes),
                    x.presenceDays,
                    x.vacationDays,
                    x.sickDays,
                    hoursDec(x.nightMinutes),
                    hoursDec(x.sundayMinutes),
                    hoursDec(x.holidayMinutes),
                    x.violations,
                  ]),
                )
              }
            />
          }
        >
          <div className="p-3">
            <DataTable
              rows={rows}
              rowKey={(x) => x.employeeId}
              caption={t("rep.attendance")}
              dense
              href={(x) => `/mitarbeiter/${x.employeeId}?tab=times`}
              columns={[
                { key: "n", header: t("common.employee"), cell: (x) => <span className="font-medium">{x.name}</span> },
                { key: "tm", header: t("common.team"), cell: (x) => x.teamName || "–", mobile: false },
                { key: "s", header: t("common.target"), align: "right", cell: (x) => <span className="tabular">{hm(x.targetMinutes)}</span> },
                { key: "i", header: t("common.actual"), align: "right", cell: (x) => <span className="tabular">{hm(x.actualMinutes)}</span> },
                {
                  key: "d",
                  header: t("times.delta"),
                  align: "right",
                  cell: (x) => <span className={cn("tabular font-medium", x.deltaMinutes < 0 ? "text-muted-foreground" : "text-primary")}>{signedHm(x.deltaMinutes)}</span>,
                },
                { key: "p", header: t("rep.workdays"), align: "right", cell: (x) => <span className="tabular">{x.presenceDays}</span>, mobile: false },
                { key: "u", header: t("rep.vacation"), align: "right", cell: (x) => <span className="tabular">{days(x.vacationDays, locale)}</span>, mobile: false },
                { key: "k", header: t("rep.sick"), align: "right", cell: (x) => <span className="tabular">{days(x.sickDays, locale)}</span>, mobile: false },
                {
                  key: "v",
                  header: t("month.violations"),
                  align: "right",
                  cell: (x) => <span className={cn("tabular", x.violations > 0 && "rounded bg-lamp px-1.5 py-0.5 font-bold text-lamp-ink")}>{x.violations}</span>,
                },
              ]}
            />
          </div>
        </Section>
      )}
    </Q>
  );
}

function AbsenceRates({ r }: { r: Range }) {
  const { t, locale } = useI18n();
  const q = useApi<Schemas["AbsenceRateRow"][]>("/reports/absence-rates", r);
  return (
    <Q q={q} empty={<EmptyState title={t("state.empty")} />}>
      {(rows) => {
        const max = Math.max(5, ...rows.map((x) => x.sickRate));
        return (
          <Section
            title={t("rep.byTeam")}
            actions={
              <Tools
                onCsv={() =>
                  downloadCsv(
                    `fehlzeiten_${r.from}_${r.to}.csv`,
                    ["Team", "Mitarbeiter", "Anwesenheitstage", "Urlaub", "Krank", "Sonstige", "Krankenquote %"],
                    rows.map((x) => [x.teamName, x.employees, x.presenceDays, x.vacationDays, x.sickDays, x.otherDays, num(x.sickRate, "de", 1)]),
                  )
                }
              />
            }
          >
            <ul className="space-y-4">
              {rows.map((x) => (
                <li key={x.teamName}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="font-medium">
                      {x.teamName}{" "}
                      <span className="text-xs font-normal text-muted-foreground">
                        · {x.employees} {t("dash.employees")}
                      </span>
                    </span>
                    <span className="tabular font-semibold">{num(x.sickRate, locale, 1)} %</span>
                  </div>
                  <Gauge className="mt-1.5" value={x.sickRate} max={max} />
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("rep.vacation")} {days(x.vacationDays, locale)} · {t("rep.sick")} {days(x.sickDays, locale)} · {t("rep.other")} {days(x.otherDays, locale)} ·{" "}
                    {t("rep.workdays")} {x.presenceDays}
                  </p>
                </li>
              ))}
            </ul>
          </Section>
        );
      }}
    </Q>
  );
}

function ProjectHours({ r }: { r: Range }) {
  const { t, locale } = useI18n();
  const q = useApi<Schemas["ReportProjectHoursRow"][]>("/reports/project-hours", r);
  return (
    <Q q={q} empty={<EmptyState title={t("proj.none")} />}>
      {(rows) => (
        <Section
          title={t("rep.projectHours")}
          pad={false}
          actions={
            <Tools
              onCsv={() =>
                downloadCsv(
                  `projektstunden_${r.from}_${r.to}.csv`,
                  ["Code", "Projekt", "Kunde", "Stunden", "abrechenbar (Std)", "Betrag EUR"],
                  rows.map((x) => [x.code, x.name, x.customerName, hoursDec(x.minutes), hoursDec(x.billableMinutes), num((x.billableMinutes / 60) * (x.hourlyRateCents / 100), "de", 2)]),
                )
              }
            />
          }
        >
          <div className="p-3">
            <DataTable
              rows={rows}
              rowKey={(x) => x.id}
              caption={t("rep.projectHours")}
              href={(x) => `/projekte/${x.id}`}
              columns={[
                {
                  key: "n",
                  header: t("proj.project"),
                  cell: (x) => (
                    <span>
                      <span className="font-medium">{x.name}</span> <span className="text-xs text-muted-foreground">{x.code}</span>
                    </span>
                  ),
                },
                { key: "c", header: t("proj.customer"), cell: (x) => x.customerName || "–" },
                { key: "h", header: t("common.hours"), align: "right", cell: (x) => <span className="tabular">{hm(x.minutes)}</span> },
                {
                  key: "b",
                  header: t("proj.budget"),
                  mobile: false,
                  cell: (x) =>
                    x.budgetMinutes ? (
                      <span className="flex items-center gap-2">
                        <Gauge className="w-24" value={x.minutes} max={x.budgetMinutes} />
                        <span className="tabular text-xs text-muted-foreground">{Math.round((x.minutes / x.budgetMinutes) * 100)} %</span>
                      </span>
                    ) : (
                      "–"
                    ),
                },
                {
                  key: "v",
                  header: t("rep.amount"),
                  align: "right",
                  cell: (x) => <span className="tabular font-medium">{x.billable ? money(Math.round((x.billableMinutes / 60) * x.hourlyRateCents), locale) : "–"}</span>,
                },
              ]}
            />
          </div>
        </Section>
      )}
    </Q>
  );
}

function Violations({ r }: { r: Range }) {
  const { t, locale } = useI18n();
  const q = useApi<Schemas["ViolationReport"]>("/reports/violations", r);
  return (
    <Q q={q} isEmpty={(d) => d.counts.length === 0} empty={<EmptyState title={t("viol.empty")} />}>
      {(d) => (
        <div className="grid gap-5 lg:grid-cols-[22rem_1fr]">
          <Section title={t("rep.byRule")}>
            <ul className="space-y-3">
              {d.counts.map((c) => (
                <li key={c.rule} className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-2">
                    <StatusBadge status={c.severity} label={t(`sev.${c.severity}` as Key)} />
                    {t(`rule.${c.rule}` as Key)}
                  </span>
                  <span className="tabular shrink-0 font-semibold">
                    {c.count}
                    {c.openCount > 0 && (
                      <span className="ml-1 text-xs font-semibold">
                        ({c.openCount} {t("rep.open")})
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </Section>
          <Section
            title={t("viol.title")}
            pad={false}
            actions={
              <Tools
                onCsv={() =>
                  downloadCsv(
                    `arbzg_${r.from}_${r.to}.csv`,
                    ["Datum", "Personalnr", "Name", "Regel", "Schwere", "Geprüft"],
                    d.items.map((x) => [x.workDate, x.personnelNo, `${x.firstName} ${x.lastName}`, t(`rule.${x.rule}` as Key), x.severity, x.acknowledgedAt ? "ja" : "nein"]),
                  )
                }
              />
            }
          >
            <div className="p-3">
              <DataTable
                rows={d.items.slice(0, 200)}
                rowKey={(x) => x.id}
                caption={t("viol.title")}
                dense
                columns={[
                  { key: "d", header: t("common.date"), cell: (x) => fmtDate(x.workDate, locale) },
                  {
                    key: "n",
                    header: t("common.employee"),
                    cell: (x) => (
                      <span className="font-medium">
                        {x.firstName} {x.lastName}
                      </span>
                    ),
                  },
                  { key: "r", header: t("viol.rule"), cell: (x) => t(`rule.${x.rule}` as Key) },
                  {
                    key: "a",
                    header: t("common.status"),
                    cell: (x) => (x.acknowledgedAt ? <StatusBadge status="done" label={t("rep.checked")} /> : <StatusBadge status="pending" label={t("rep.open")} />),
                  },
                ]}
              />
            </div>
          </Section>
        </div>
      )}
    </Q>
  );
}

function MinWage() {
  const { t, locale } = useI18n();
  const [ym, setYm] = useState(() => shiftMonth(currentYM().year, currentYM().month, -1));
  const q = useApi<Schemas["MinimumWageRow"][]>("/reports/minimum-wage", ym);
  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <MonthPicker year={ym.year} month={ym.month} onChange={setYm} />
        <p className="max-w-xl text-sm text-muted-foreground">{t("rep.minWageHint")}</p>
      </div>
      <Q q={q} empty={<EmptyState title={t("rep.minWageEmpty")} />}>
        {(rows) => (
          <div className="space-y-4">
            <div className="flex justify-end">
              <Tools
                onCsv={() =>
                  downloadCsv(
                    `milog_${ym.year}-${String(ym.month).padStart(2, "0")}.csv`,
                    ["Personalnr", "Name", "Datum", "Beginn", "Ende", "Dauer (Std)"],
                    rows.flatMap((x) => x.days.map((d) => [x.personnelNo, x.name, d.day, d.start, d.end, hoursDec(d.minutes)])),
                  )
                }
              />
            </div>
            {rows.map((x) => (
              <Section key={x.employeeId} title={`${x.name} · ${x.personnelNo}`} actions={<span className="tabular text-sm font-semibold">{hm(x.totalMinutes)}</span>} pad={false}>
                <table className="w-full text-sm">
                  <caption className="sr-only">{x.name}</caption>
                  <thead>
                    <tr className="border-b border-foreground text-[0.8125rem] text-muted-foreground">
                      <th scope="col" className="px-4 py-2 text-left font-semibold">
                        {t("common.date")}
                      </th>
                      <th scope="col" className="px-4 py-2 text-left font-semibold">
                        {t("plan.startsAt")}
                      </th>
                      <th scope="col" className="px-4 py-2 text-left font-semibold">
                        {t("plan.endsAt")}
                      </th>
                      <th scope="col" className="px-4 py-2 text-right font-semibold">
                        {t("rep.duration")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {x.days.map((d) => (
                      <tr key={d.day} className="border-b last:border-0">
                        <td className="px-4 py-1.5">{fmtDate(d.day, locale)}</td>
                        <td className="tabular px-4 py-1.5">{d.start}</td>
                        <td className="tabular px-4 py-1.5">{d.end}</td>
                        <td className="tabular px-4 py-1.5 text-right">{hm(d.minutes)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Section>
            ))}
          </div>
        )}
      </Q>
    </div>
  );
}

function Reports() {
  const { t } = useI18n();
  const { is } = useSession();
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const tab = params.get("tab") ?? "attendance";
  const thisMonth = `${todayISO().slice(0, 8)}01`;
  const [von, setVon] = useUrlState<string>("von", `${addDays(thisMonth, -1).slice(0, 8)}01`);
  const [bis, setBis] = useUrlState<string>("bis", addDays(thisMonth, -1));
  const range: Range = isDay(von) && isDay(bis) && von <= bis ? { from: von, to: bis } : { from: `${addDays(thisMonth, -1).slice(0, 8)}01`, to: addDays(thisMonth, -1) };
  const setRange = (r: Range) => {
    setVon(r.from);
    setBis(r.to);
  };
  const show = (v: string) => {
    const q = new URLSearchParams(window.location.search);
    q.set("tab", v);
    router.replace(`${path}?${q}`, { scroll: false });
  };
  const tabs: [string, Key][] = [
    ["attendance", "rep.attendance"],
    ["absences", "rep.absenceRates"],
    ["projects", "rep.projectHours"],
    ["violations", "rep.violations"],
  ];
  if (is("hr")) tabs.push(["minwage", "rep.minWage"]);
  return (
    <>
      <PageHeader title={t("rep.title")} subtitle={t("rep.subtitle")} actions={tab !== "minwage" && <RangePicker from={range.from} to={range.to} onChange={setRange} />} />
      <Tabs value={tab} onValueChange={show}>
        <div className="no-print -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <TabsList className="mb-4">
            {tabs.map(([k, l]) => (
              <TabsTrigger key={k} value={k}>
                {t(l)}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value="attendance">
          <Attendance r={range} />
        </TabsContent>
        <TabsContent value="absences">
          <AbsenceRates r={range} />
        </TabsContent>
        <TabsContent value="projects">
          <ProjectHours r={range} />
        </TabsContent>
        <TabsContent value="violations">
          <Violations r={range} />
        </TabsContent>
        {is("hr") && (
          <TabsContent value="minwage">
            <MinWage />
          </TabsContent>
        )}
      </Tabs>
    </>
  );
}

export default function ReportsPage() {
  return (
    <Suspense>
      <Reports />
    </Suspense>
  );
}
