"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { keepPreviousData } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { LoadingState, ErrorState } from "@/components/app/states";
import { usePresence } from "@/components/app/presence";
import { PageHeader } from "@/components/app/page";
import { WeekPicture, type Lens, type Pick } from "@/components/instrument/week-picture";
import { buildWeek, crowd, startPoint } from "@/components/instrument/week";
import { Choice, countTicks, Panel, RankBars, Split, Trend, useNow, useUrlState, type Series } from "@/components/viz";
import type { Schemas } from "@/lib/api/client";
import { useApi } from "@/lib/api/hooks";
import { clock, dayStart, isDay, isoOf, minuteOf } from "@/lib/clock";
import { addDays, currentYM, fmtDate, fmtDay, fmtLongDay, hoursDec, isoWeek, monthName, num, shiftMonth, todayISO, weekStart } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { BalanceScale, Freshness, Loaded, Reading, reload, Ticks, useGreeting } from "./parts";
import { PersonDay } from "./person-day";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const FRESH = { refetchInterval: 60_000, placeholderData: keepPreviousData };
const RANGES = ["30", "90", "180"] as const;
const LENSES = ["all", "worked", "planned", "short", "rules", "absent"] as const;
const MEASURES = ["stunden", "fehltage", "verstoesse"] as const;
const STATES = [
  { key: "open", color: "var(--tick)" },
  { key: "confirmed", color: "var(--viz-5)" },
  { key: "approved", color: "var(--viz-2)" },
  { key: "locked", color: "var(--viz-1)" },
] as const;

type Daily = Schemas["DailyRow"];

/** Days as they are for a month, whole weeks for longer spans. */
function buckets(rows: Daily[], weekly: boolean) {
  const out: { day: string; rows: Daily[] }[] = [];
  for (const r of rows) {
    const day = weekly ? weekStart(r.day) : r.day;
    const last = out[out.length - 1];
    if (last?.day === day) last.rows.push(r);
    else out.push({ day, rows: [r] });
  }
  return out;
}

export function ManagerDashboard() {
  const { t, locale } = useI18n();
  const { is, role } = useSession();
  const hello = useGreeting();
  const router = useRouter();
  const hr = is("hr");
  const today = todayISO();
  const now = useNow(30_000);

  const [teamParam, setTeam] = useUrlState<string>("team", "");
  const team = UUID.test(teamParam) ? teamParam : "";
  const [range, setRange] = useUrlState("zeitraum", "90", RANGES);
  const [monday, setMonday] = useUrlState<string>("woche", weekStart(today));
  const [lens, setLens] = useUrlState<Lens>("blick", "all", LENSES);
  const [measure, setMeasure] = useUrlState("wert", "stunden", MEASURES);
  const [pick, setPick] = useState<Pick | null>(null);
  const [goTo, setGoTo] = useState<number | null>(null);

  const from = weekStart(isDay(monday) ? monday : today);
  const rangeFrom = range === "30" ? addDays(today, -29) : weekStart(addDays(today, -Number(range) + 1));
  const lastMonth = shiftMonth(currentYM().year, currentYM().month, -1);

  const teams = useApi<Schemas["ListTeamsRow"][]>("/teams");
  const board = useApi<Schemas["Dashboard"]>("/dashboard", undefined, FRESH);
  const week = useApi<Schemas["WeekReport"]>("/reports/week", { from, teamId: team }, FRESH);
  const marks = useApi<Schemas["ViolationReport"]>("/reports/violations", { from, to: addDays(from, 6) }, FRESH);
  const daily = useApi<Schemas["DailyRow"][]>("/reports/daily", { from: rangeFrom, to: today, teamId: team }, FRESH);
  const found = useApi<Schemas["ViolationReport"]>("/reports/violations", { from: rangeFrom, to: today }, FRESH);
  const accounts = useApi<Schemas["ListAccountsRow"][]>("/accounts", undefined, FRESH);
  const closings = useApi<Schemas["ListClosingsRow"][]>("/closings", lastMonth, FRESH);
  const rates = useApi<Schemas["AbsenceRateRow"][]>("/reports/absence-rates", { from: rangeFrom, to: today }, FRESH);
  const presence = usePresence();
  // the dashboard counts everybody in charge, so a single team is counted from its own list
  const away = useApi<Schemas["ListAbsencesRow"][]>(team ? "/absences" : null, { from: today, to: today, status: "approved", teamId: team }, FRESH);

  const model = useMemo(() => (week.data ? buildWeek(week.data, marks.data?.items) : null), [week.data, marks.data]);
  const own = teams.data?.filter((x) => hr || board.data === undefined || model?.rows.some((r) => r.teamId === x.id) || x.id === team) ?? [];
  const teamName = teams.data?.find((x) => x.id === team)?.name;
  const inTeam = <T extends { teamName: string }>(rows: T[] | undefined) => (teamName ? rows?.filter((r) => r.teamName === teamName) : rows) ?? [];

  const queries = [board, week, marks, daily, found, accounts, closings, rates, ...(team ? [away] : [])];

  // ---- the week
  const thisWeek = from === weekStart(today);
  const short = model?.rows.reduce((s, r) => s + r.rests.filter((x) => x.short).length, 0) ?? 0;
  const minutes = model?.rows.reduce((s, r) => s + r.minutes, 0) ?? 0;
  const start = model && now !== null ? startPoint(model, now) : null;
  const note = !model || !start || now === null ? undefined : !thisWeek ? t(from < today ? "dash.weekPast" : "dash.weekAhead") : start.live ? t("dash.weekNow") : t("dash.weekRest", { why: model.holidays[today] ?? t("dash.dayOff"), day: fmtLongDay(isoOf(start.at), locale).replace(/ \d{4}$/, "").replace(". ", ".\u00a0"), time: clock(minuteOf(start.at)) });

  // ---- key figures
  const c = board.data?.counts;
  const crew = inTeam(presence.data);
  const inNow = crew.filter((x) => x.entryId).length;
  const plannedNow = model && thisWeek && now !== null ? crowdNow(model, now) : 0;
  const todo: { key: Key; n: number; href: string }[] = c
    ? [
        { key: "dash.pendingAbsences", n: c.pendingAbsences, href: "/genehmigungen?tab=absences" },
        { key: "dash.pendingCorrections", n: c.pendingCorrections, href: "/genehmigungen?tab=corrections" },
        { key: "dash.pendingSwaps", n: c.pendingSwaps, href: "/genehmigungen?tab=swaps" },
      ]
    : [];
  const waiting = todo.reduce((s, x) => s + x.n, 0);
  const headcount = teamName ? crew.length : (c?.employees ?? 0);
  const absentToday = teamName ? new Set((away.data ?? []).map((a) => a.employeeId)).size : (c?.absentToday ?? 0);
  const unchecked = teamName ? inTeam(found.data?.items).filter((v) => !v.acknowledgedAt && v.workDate >= addDays(today, -30)).length : (c?.openViolations ?? 0);
  const counted = [board, accounts, presence, ...(team ? [away, found, teams] : [])].every((q) => !q.isPending);
  const people = inTeam(accounts.data).map((a) => ({ id: a.employeeId, name: `${a.firstName} ${a.lastName}`, team: a.teamName, minutes: a.balanceMinutes }));
  const saved = people.reduce((s, p) => s + p.minutes, 0);

  // ---- series
  const weekly = range !== "30";
  const series = buckets(daily.data ?? [], weekly);
  const add = (f: (d: Daily) => number) => series.map((b) => b.rows.reduce((s, d) => s + f(d), 0));
  const lines: Record<(typeof MEASURES)[number], { series: Series[]; kind: "bar" | "stacked"; format: (v: number) => string; total: string }> = {
    stunden: {
      kind: "bar",
      format: (v) => `${num(v, locale)} ${t("unit.hours")}`,
      total: "",
      series: [
        { key: "ist", label: t("dash.actual"), color: "var(--viz-1)", values: add((d) => d.actualMinutes / 60) },
        { key: "soll", label: t("dash.target"), color: "var(--foreground)", mark: true, values: add((d) => d.targetMinutes / 60) },
      ],
    },
    fehltage: {
      kind: "stacked",
      format: (v) => `${num(v, locale, v % 1 ? 1 : 0)} ${t("unit.days")}`,
      total: t("dash.together"),
      series: [
        { key: "urlaub", label: t("dash.vacation"), color: "var(--viz-2)", values: add((d) => d.vacationDays) },
        { key: "krank", label: t("dash.sick"), color: "var(--viz-3)", values: add((d) => d.sickDays) },
        { key: "sonst", label: t("dash.other"), color: "var(--viz-4)", values: add((d) => d.otherDays) },
      ],
    },
    verstoesse: { kind: "bar", format: (v) => num(v, locale), total: "", series: [{ key: "v", label: t("dash.findings"), color: "var(--foreground)", values: add((d) => d.violations) }] },
  };
  const shown = lines[measure];
  const totals = shown.series.map((s) => s.values.reduce<number>((a, b) => a + (b ?? 0), 0));
  const headline =
    measure === "stunden"
      ? `${num(totals[0], locale)} ${t("unit.hours")}`
      : shown.format(totals.reduce((a, b) => a + b, 0));
  const sub = measure === "stunden" ? t("dash.vsTarget", { h: `${totals[0] >= totals[1] ? "+" : ""}${num(totals[0] - totals[1], locale)}` }) : `${fmtDate(rangeFrom, locale)} – ${fmtDate(today, locale)}`;
  const label = (day: string) => fmtDate(day, locale, { year: undefined, day: "numeric", month: "numeric" });
  const long = (day: string) => (weekly ? t("dash.weekOf", { n: isoWeek(day), d: fmtDate(day, locale) }) : fmtLongDay(day, locale));

  const rules = new Map<string, { n: number; open: number }>();
  for (const v of inTeam(found.data?.items)) {
    if (v.severity !== "violation") continue;
    const x = rules.get(v.rule) ?? { n: 0, open: 0 };
    rules.set(v.rule, { n: x.n + 1, open: x.open + (v.acknowledgedAt ? 0 : 1) });
  }
  const months = inTeam(closings.data);
  const showWeek = (day: string) => {
    setMonday(weekStart(day));
    setGoTo(weekly ? null : dayStart(day) + 10 * 3600_000);
    document.getElementById("woche")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const teamQuery = teamName ? `team=${encodeURIComponent(teamName)}` : "";

  return (
    <>
      <PageHeader title={hello} subtitle={fmtLongDay(today, locale)} actions={<Freshness queries={queries} />} />

      <div className="mb-5 flex flex-wrap items-end gap-x-8 gap-y-3">
        <Choice label={t("dash.range")} value={range} onChange={setRange} options={RANGES.map((v) => ({ value: v, label: t("dash.days", { n: v }) }))} />
        {own.length > 1 && <Choice label={t("common.team")} value={team} onChange={setTeam} options={[{ value: "", label: t("dash.allTeams") }, ...own.map((x) => ({ value: x.id, label: x.name }))]} />}
      </div>

      <div id="woche" className="scroll-mt-24">
        {model && now !== null ? (
          <WeekPicture
            week={model}
            now={now}
            title={t(from > today ? "dash.weekTitleAhead" : "dash.weekTitle", { n: isoWeek(from), h: hoursDec(minutes, locale, 0) }) + (short ? t("dash.weekTitleShort", { s: short }) : "")}
            note={note}
            onTeam={own.length > 1 ? setTeam : undefined}
            onPick={setPick}
            lens={lens}
            onLens={setLens}
            busy={week.isPlaceholderData}
            goTo={goTo}
            tools={
              <span className="flex items-center gap-1">
                <button type="button" className="wk-button" onClick={() => setMonday(addDays(from, -7))} aria-label={t("dash.weekBefore")}>
                  <ChevronLeft className="size-4 fill-none" aria-hidden />
                </button>
                {!thisWeek && (
                  <button type="button" className="wk-button" onClick={() => setMonday(weekStart(today))}>
                    {t("dash.thisWeek")}
                  </button>
                )}
                <button type="button" className="wk-button" onClick={() => setMonday(addDays(from, 7))} aria-label={t("dash.weekAfter")}>
                  <ChevronRight className="size-4 fill-none" aria-hidden />
                </button>
              </span>
            }
          />
        ) : week.isError ? (
          <ErrorState error={week.error} onRetry={() => reload(queries)} />
        ) : (
          <div className="rounded-3xl bg-card p-6">
            <LoadingState rows={8} />
          </div>
        )}
      </div>

      {!counted ? (
        <div className="rd-row ld-wait my-7" aria-busy="true">
          <i /><i /><i /><i /><i />
        </div>
      ) : (
        <div className="rd-row my-7">
          <Reading label={t("dash.stamped")} value={presence.data && model ? inNow : null} href="/anwesenheit" ticks={<Ticks on={inNow} of={crew.length || 1} />} hint={plannedNow ? t("dash.plannedNow", { n: plannedNow }) : model?.holidays[today] && thisWeek ? model.holidays[today] : t("dash.ofPeople", { n: crew.length })} />
          <Reading label={t("dash.absentToday")} value={(teamName ? away.data : c) ? absentToday : null} href="/kalender" ticks={<Ticks on={absentToday} of={headcount || 1} />} hint={t("dash.ofPeople", { n: headcount })} />
          <Reading label={t("dash.waiting")} value={c ? waiting : null} href={[...todo].sort((a, b) => b.n - a.n)[0]?.href} ticks={<Ticks on={waiting} of={Math.max(24, waiting)} />} hint={c && `${teamName ? `${t("dash.allTeams")}: ` : ""}${t("dash.waitingHint", { a: c.pendingAbsences, c: c.pendingCorrections, s: c.pendingSwaps })}`} />
          <Reading label={t("dash.openViolations")} value={(teamName ? found.data : c) ? unchecked : null} href={`/arbeitszeitgesetz${teamQuery && `?${teamQuery}`}`} ticks={<Ticks on={unchecked} of={Math.max(24, unchecked)} lamp />} hint={t("dash.last30")} />
          <Reading label={t("dash.saved")} value={accounts.data ? Math.round(saved / 60) : null} format={(v) => `${v > 0 ? "+" : ""}${num(v, locale)}`} unit={t("unit.hours")} href="/zeitkonten" hint={t("dash.savedHint", { n: people.length })} />
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Panel
          title={t(`dash.measure.${measure}` as Key)}
          note={t("dash.clickWeek")}
          aside={<Choice label={t("dash.measure")} value={measure} onChange={setMeasure} options={MEASURES.map((v) => ({ value: v, label: t(`dash.choice.${v}` as Key) }))} />}
          table={{ head: [weekly ? t("dash.week") : t("common.date"), ...shown.series.map((s) => s.label)], rows: series.map((b, i) => [long(b.day), ...shown.series.map((s) => shown.format(s.values[i] ?? 0))]) }}
        >
          <Loaded q={daily}>
            {() => (
              <>
                <p className="mb-3 flex flex-wrap items-baseline gap-x-3">
                  <b className="tabular text-3xl font-extrabold tracking-tight">{headline}</b>
                  <span className="text-sm text-muted-foreground">{sub}</span>
                </p>
                <Trend
                  label={t(`dash.measure.${measure}` as Key)}
                  x={series.map((b) => label(b.day))}
                  xLong={series.map((b) => long(b.day))}
                  series={shown.series}
                  kind={shown.kind}
                  format={shown.format}
                  axisFormat={(v) => num(v, locale)}
                  ticks={measure === "verstoesse" ? countTicks : undefined}
                  totalLabel={shown.total || undefined}
                  onPick={(i) => showWeek(series[i].day)}
                  busy={daily.isPlaceholderData}
                  height={330}
                />
              </>
            )}
          </Loaded>
        </Panel>

        <Panel title={t("dash.rules")} note={t("dash.rulesHint")} table={{ head: [t("viol.rule"), t("common.total"), t("dash.unchecked")], rows: [...rules].map(([k, v]) => [t(`rule.${k}` as Key), v.n, v.open]) }}>
          <Loaded q={found}>
            {() =>
              rules.size === 0 ? (
                <p className="text-sm text-muted-foreground">{t("viol.empty")}</p>
              ) : (
                <RankBars
                  format={(v) => num(v, locale)}
                  parts={[...rules].sort((a, b) => b[1].n - a[1].n).map(([k, v]) => ({ key: k, label: t(`rule.${k}` as Key), note: v.open ? t("dash.uncheckedN", { n: v.open }) : t("dash.allChecked"), value: v.n }))}
                  onPick={(k) => router.push(`/arbeitszeitgesetz?regel=${k}&von=${rangeFrom}&bis=${today}&alle=1${teamQuery && `&${teamQuery}`}`)}
                />
              )
            }
          </Loaded>
        </Panel>

        <Panel title={t("dash.accounts")} note={t("dash.accountsHint")} table={{ head: [t("common.employee"), t("common.team"), t("common.balance")], rows: [...people].sort((a, b) => b.minutes - a.minutes).map((p) => [p.name, p.team, `${hoursDec(p.minutes, locale)} ${t("unit.hours")}`]) }}>
          <Loaded q={accounts}>{() => <BalanceScale people={people} onPick={(id) => router.push(`/mitarbeiter/${id}?tab=account`)} />}</Loaded>
        </Panel>

        <Panel title={t("dash.closing", { month: monthName(lastMonth.year, lastMonth.month, locale) })} note={t("dash.closingHint")}>
          <Loaded q={closings}>
            {() => (
              <Split
                label={t("dash.closingShort")}
                format={(v) => num(v, locale)}
                parts={STATES.map((s) => ({ key: s.key, label: t(`status.${s.key}` as Key), value: months.filter((m) => m.status === s.key).length, color: s.color }))}
                onPick={(k) => router.push(`/abschluesse?jahr=${lastMonth.year}&monat=${lastMonth.month}&status=${k}`)}
              />
            )}
          </Loaded>
        </Panel>

        <Panel title={t("dash.sickRate")} note={t("dash.sickRateHint")} table={{ head: [t("common.team"), t("dash.sick"), t("dash.vacation"), "%"], rows: (rates.data ?? []).map((r) => [r.teamName, r.sickDays, r.vacationDays, num(r.sickRate, locale, 1)]) }}>
          <Loaded q={rates}>
            {(rows) => (
              <RankBars
                format={(v) => `${num(v, locale, 1)} %`}
                max={Math.max(10, ...rows.map((r) => r.sickRate))}
                picked={teamName}
                parts={[...rows].sort((a, b) => b.sickRate - a.sickRate).map((r) => ({ key: r.teamName, label: r.teamName, note: t("dash.sickDays", { n: num(r.sickDays, locale, r.sickDays % 1 ? 1 : 0) }), value: r.sickRate, color: "var(--viz-3)" }))}
                onPick={() => router.push(`/berichte?tab=absences&von=${rangeFrom}&bis=${today}`)}
              />
            )}
          </Loaded>
        </Panel>

        <Panel title={t("dash.todo")} note={teamName ? t("dash.allTeams") : undefined}>
          <ul className="-mx-2.5 -mt-1">
            {[...todo, ...(c ? [{ key: "dash.openViolations" as Key, n: c.openViolations, href: "/arbeitszeitgesetz" }] : [])].map((x) => (
              <li key={x.key}>
                <Link href={x.href} className="flex min-h-11 items-center gap-3 rounded-lg px-2.5 text-[0.9375rem] hover:bg-accent">
                  <span className="flex-1">{t(x.key)}</span>
                  <b className="tabular text-lg font-extrabold">{x.n}</b>
                  <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
            {role !== "team_lead" &&
              board.data?.payroll.slice(0, 2).map((p) => (
                <li key={p.id}>
                  <Link href={`/lohnexport/${p.id}`} className="flex min-h-11 items-center gap-3 rounded-lg px-2.5 text-[0.9375rem] hover:bg-accent">
                    <span className="flex-1">{t("dash.exportOf", { month: monthName(p.year, p.month, locale) })}</span>
                    <span className="tabular text-sm text-muted-foreground">{fmtDay(p.createdAt.slice(0, 10), locale)}</span>
                    <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              ))}
          </ul>
        </Panel>
      </div>

      {model && <PersonDay pick={pick} edges={model.edges} onClose={() => setPick(null)} />}
    </>
  );
}

function crowdNow(model: NonNullable<ReturnType<typeof buildWeek>>, now: number) {
  if (now < model.edges[0] || now >= model.edges[7]) return 0;
  const c = crowd(model.rows, now, now + 900_000);
  return c.planned[0] ?? 0;
}
