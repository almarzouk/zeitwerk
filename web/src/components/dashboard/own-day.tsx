"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { keepPreviousData, type UseQueryResult } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Coffee, LogIn, LogOut, PencilLine, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader, StatusBadge } from "@/components/app/page";
import { EmptyState, ErrorState, LoadingState, Q } from "@/components/app/states";
import { Dial } from "@/components/instrument/dial";
import { arcsOf, DayBands, type Shift } from "@/components/instrument/day-bands";
import { Choice, countTicks, Panel, Split, Trend, useNow, useUrlState } from "@/components/viz";
import type { ApiError, Schemas } from "@/lib/api/client";
import { useApi, useMutate } from "@/lib/api/hooks";
import { clock, dayStart, isDay, isoOf, minuteOf } from "@/lib/clock";
import { addDays, currentYM, fmtDate, fmtLongDay, fmtTime, hm, hoursDec, isoWeek, monthName, num, signedHm, todayISO, weekStart } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { Freshness, Loaded, Reading, reload, Ticks, useGreeting } from "./parts";

type Today = Schemas["TodayStatus"];
type Day = Schemas["DaySummary"];
const FRESH = { refetchInterval: 60_000, placeholderData: keepPreviousData };
const RANGES = ["30", "60"] as const;

function StampButtons({ data }: { data: Today }) {
  const { t, locale } = useI18n();
  const { demo } = useSession();
  const inv = ["/time/today", "/time", "/dashboard", "/accounts", "/team"];
  const opts = (path: string, msg: Key) => ({
    path,
    invalidate: inv,
    success: (r: Schemas["StampResult"]) => t(msg, { time: fmtTime(r.at, locale) }),
  });
  const clockIn = useMutate<object, Schemas["StampResult"]>(opts("/time/clock-in", "today.stamped.in"));
  const clockOut = useMutate<object, Schemas["StampResult"]>(opts("/time/clock-out", "today.stamped.out"));
  const breakStart = useMutate<object, Schemas["StampResult"]>(opts("/time/break-start", "today.stamped.break_start"));
  const breakEnd = useMutate<object, Schemas["StampResult"]>(opts("/time/break-end", "today.stamped.break_end"));
  const busy = clockIn.isPending || clockOut.isPending || breakStart.isPending || breakEnd.isPending;
  const strong = "h-14 px-8 text-lg font-bold bg-white text-[#1f2bd8] hover:bg-[#0c0f3a] hover:text-white";
  const quiet = "h-14 px-6 text-base bg-field-deep text-white hover:bg-white hover:text-[#0c0f3a]";
  const openBreak = data.openEntry?.breaks.find((b) => !b.endedAt);
  return (
    <div className="od-stamp">
      <p className="od-status">
        <span data-testid="clock-status">
          <i className={`od-lamp od-${data.status}`} aria-hidden />
          {t(`status.${data.status}` as Key)}
        </span>
        {data.openEntry && <span className="od-since">{openBreak ? t("presence.onBreak", { time: fmtTime(openBreak.startedAt, locale) }) : t("today.since", { time: fmtTime(data.openEntry.startedAt, locale) })}</span>}
      </p>
      <div className="grid w-full gap-2 sm:flex sm:flex-wrap">
        {data.status === "absent" && (
          <Button className={strong} disabled={busy} onClick={() => clockIn.mutate({})}>
            <LogIn className="size-5" /> {t("today.clockIn")}
          </Button>
        )}
        {data.status === "working" && (
          <>
            <Button className={strong} disabled={busy} onClick={() => clockOut.mutate({})}>
              <LogOut className="size-5" /> {t("today.clockOut")}
            </Button>
            <Button className={quiet} disabled={busy} onClick={() => breakStart.mutate({})}>
              <Coffee className="size-5" /> {t("today.breakStart")}
            </Button>
          </>
        )}
        {data.status === "on_break" && (
          <Button className={strong} disabled={busy} onClick={() => breakEnd.mutate({})}>
            <Play className="size-5" /> {t("today.breakEnd")}
          </Button>
        )}
      </div>
      {demo && <p className="text-sm text-field-soft">{t("common.readOnlyDemo")}</p>}
    </div>
  );
}

/** What the hand says at one minute of one day. */
function readAt(d: Day, minute: number, now: number, arcs: ReturnType<typeof arcsOf>) {
  const zero = dayStart(d.day);
  const at = (s: string | null | undefined) => (s ? (Date.parse(s) - zero) / 60_000 : (now - zero) / 60_000);
  let worked = 0;
  for (const e of d.entries) {
    worked += Math.max(0, Math.min(minute, at(e.endedAt)) - at(e.startedAt));
    for (const b of e.breaks) worked -= Math.max(0, Math.min(minute, at(b.endedAt)) - at(b.startedAt));
  }
  const inside = (kind: string) => arcs.find((a) => a.kind === kind && minute >= a.from && minute < a.to);
  const rest = inside("short") ?? inside("rest");
  const state = inside("break") ? "break" : inside("worked") ? "work" : inside("planned") ? "planned" : inside("short") ? "short" : rest ? "rest" : "free";
  return { worked: Math.max(0, Math.round(worked)), state, until: rest?.until ?? rest?.to ?? 0 } as const;
}

export function OwnDay() {
  const { t, locale } = useI18n();
  const { employeeId } = useSession();
  const hello = useGreeting();
  const router = useRouter();
  const now = useNow(15_000);
  const today = todayISO();
  const [monday, setMonday] = useUrlState<string>("woche", weekStart(today));
  const [tag, setTag] = useUrlState<string>("tag", "");
  const [range, setRange] = useUrlState("zeitraum", "30", RANGES);
  const [hand, setHand] = useState<number | null>(null);
  const start = weekStart(isDay(monday) ? monday : today);
  const thisWeek = start === weekStart(today);
  const from = range === "30" ? addDays(today, -29) : weekStart(addDays(today, -55));

  const own = employeeId ? undefined : null;
  const q = useApi<Today>(own === null ? null : "/time/today", undefined, { refetchInterval: 60_000 });
  const week = useApi<Day[]>(own === null ? null : "/time/days", { from: addDays(start, -1), to: addDays(start, 6) }, FRESH);
  const past = useApi<Day[]>(own === null ? null : "/time/days", { from, to: today }, FRESH);
  const shifts = useApi<Schemas["ListMyShiftsRow"][]>(own === null ? null : "/my/shifts", { from: start, to: addDays(start, 6) }, FRESH);
  const account = useApi<Schemas["AccountDetail"]>(own === null ? null : `/accounts/${employeeId}`, undefined, FRESH);
  const vacation = useApi<Schemas["EntitlementView"][]>(own === null ? null : "/entitlements", { year: currentYM().year, employeeId }, FRESH);

  const plan = useMemo(() => new Map<string, Shift>((shifts.data ?? []).map((s) => [isoOf(Date.parse(s.startsAt)), s])), [shifts.data]);
  if (!employeeId) return <EmptyState title={t("today.noEmployee")} />;
  const queries = [q, week, past, shifts, account, vacation];

  return (
    <>
      <PageHeader
        title={hello}
        subtitle={fmtLongDay(today, locale)}
        actions={<Freshness queries={queries} />}
      />
      <Q q={q}>
        {(d) => {
          if (now === null) return null;
          const all = (week.data ?? (thisWeek ? d.week : [])).map((x) => (x.day === today ? d.today : x));
          // the week before stays in sight until the new one has arrived
          const days = all.slice(-7);
          if (!days.length) return week.isError ? <ErrorState error={week.error} onRetry={() => reload(queries)} /> : <LoadingState rows={8} />;
          const lastWorked = [...days].reverse().find((x) => x.entries.length > 0 && x.day <= today);
          const live = thisWeek && d.today.entries.length > 0;
          const shiftToday = thisWeek && plan.has(today);
          const picked = days.find((x) => x.day === tag) ?? (live || shiftToday ? days.find((x) => x.day === today) : lastWorked) ?? days.find((x) => x.day === today) ?? days[0];
          const i = all.indexOf(picked);
          const arcs = arcsOf(picked, now, plan.get(picked.day), all[i - 1]);
          const isToday = picked.day === today;
          const end = picked.lastEnd ? (Date.parse(picked.lastEnd) - dayStart(picked.day)) / 60_000 : null;
          const minute = Math.min(1439, hand ?? (isToday ? minuteOf(now) : (end ?? arcs.find((a) => a.kind === "planned")?.from ?? 720)));
          const say = readAt(picked, minute, now, arcs);
          const lastEnd = picked.lastEnd ? Date.parse(picked.lastEnd) : null;
          const pick = (iso: string) => {
            setTag(iso);
            setHand(null);
          };
          const walk = (iso: string) => {
            setMonday(iso);
            setTag("");
            setHand(null);
          };
          const sum = days.reduce((s, x) => s + x.actualMinutes, 0);
          const target = days.reduce((s, x) => s + x.targetMinutes, 0);
          const note = !tag && !live && thisWeek && !isToday ? t("own.free", { why: d.today.holiday || t("own.dayOff"), day: fmtLongDay(picked.day, locale).replace(/ \d{4}$/, "").replace(". ", ".\u00a0") }) : t("own.note");
          const facts: [string, string][] = [];
          if (isToday && d.openEntry) {
            const begin = Date.parse(d.openEntry.startedAt);
            const paused = d.openEntry.breaks.reduce((s, b) => s + ((b.endedAt ? Date.parse(b.endedAt) : now) - Date.parse(b.startedAt)), 0);
            const since = Math.max(begin, ...d.openEntry.breaks.filter((b) => b.endedAt).map((b) => Date.parse(b.endedAt!)));
            if (d.status === "working") facts.push([t("own.breakBy"), clock(minuteOf(since + 6 * 3_600_000))]);
            facts.push([t("own.latest"), clock(minuteOf(begin + paused + 10 * 3_600_000))], [t("own.nextIfNow"), clock(minuteOf(now + 11 * 3_600_000))]);
          } else if (lastEnd) {
            facts.push([t("day.from"), fmtTime(picked.firstStart!, locale)], [t("day.to"), fmtTime(picked.lastEnd!, locale)], [t("own.restUntil"), `${fmtDate(isoOf(lastEnd + 11 * 3_600_000), locale, { year: undefined })} ${clock(minuteOf(lastEnd + 11 * 3_600_000))}`]);
          }
          const v = vacation.data?.[0]?.balance;
          const total = v ? v.entitlement + v.carriedOver - v.expired : 0;
          const shift = d.nextShift;
          return (
            <>
              <section className="od">
                <div className="od-dial">
                  <Dial minute={minute} onMinute={setHand} label={t("week.dial")} valueText={`${clock(minute)}: ${hm(say.worked)} ${t("own.worked")}`} arcs={arcs} now={isToday && hand !== null ? minuteOf(now) : null}>
                    <b className="dial-count">{hm(say.worked)}</b>
                    <span>{t("own.worked")}</span>
                  </Dial>
                  <p className="od-say">
                    <b>{clock(minute)}</b>
                    <span className={`od-say-${say.state}`}>
                      {t(`own.state.${say.state}` as Key, { h: hm(Math.max(0, Math.round(say.until - minute))) })}
                    </span>
                  </p>
                  <div className="od-facts">
                    <h2>{fmtLongDay(picked.day, locale)}</h2>
                    {picked.holiday && <p>{t("today.holiday", { name: picked.holiday })}</p>}
                    {facts.length > 0 && (
                      <dl>
                        {facts.map(([k, x]) => (
                          <div key={k}>
                            <dt>{k}</dt>
                            <dd>{x}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    {picked.findings.map((f, k) => (
                      <p key={k} className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                        <StatusBadge status={f.severity} label={t(`severity.${f.severity}` as Key)} /> {t(`rule.${f.rule}` as Key)}
                      </p>
                    ))}
                    {picked.day <= today && picked.hasContract && (
                      <Link href={`/korrekturen?neu=1&tag=${picked.day}`} className="od-link">
                        <PencilLine className="size-4" aria-hidden /> {t("times.requestCorrection")}
                      </Link>
                    )}
                  </div>
                </div>
                <div className="od-side">
                  <StampButtons data={d} />
                  <div className="od-week">
                    <header>
                      <div>
                        <h2>{thisWeek ? t("today.week") : t("dash.weekOf", { n: isoWeek(start), d: fmtDate(start, locale) })}</h2>
                        <p>{note}</p>
                      </div>
                      <span className="flex gap-1">
                        <button type="button" className="wk-button" onClick={() => walk(addDays(start, -7))} aria-label={t("dash.weekBefore")}>
                          <ChevronLeft className="size-4 fill-none" aria-hidden />
                        </button>
                        <button type="button" className="wk-button" onClick={() => walk(addDays(start, 7))} aria-label={t("dash.weekAfter")}>
                          <ChevronRight className="size-4 fill-none" aria-hidden />
                        </button>
                      </span>
                    </header>
                    <DayBands days={days} shifts={plan} now={now} picked={picked.day} onPick={pick} />
                  </div>
                </div>
              </section>

              <div className="rd-row my-7">
                <Reading label={t("own.weekHours")} value={sum} format={(x) => hm(Math.round(x))} unit={t("unit.hours")} href="/zeiten" ticks={<Ticks on={Math.round(sum / 60)} of={Math.max(1, Math.round(Math.max(target, sum) / 60))} />} hint={`${t("common.target")} ${hm(target)}`} />
                <Reading label={t("today.balance")} value={d.balanceMinutes} format={(x) => signedHm(Math.round(x))} unit={t("unit.hours")} href="/zeitkonto" hint={account.data?.overtimeCapMinutes ? t("own.cap", { h: hm(account.data.overtimeCapMinutes) }) : undefined} ticks={Boolean(account.data?.overtimeCapMinutes) && account.data && <Ticks on={Math.round((Math.max(0, d.balanceMinutes) / account.data.overtimeCapMinutes) * 40)} of={40} />} />
                {v && <Reading label={t("own.vacation")} value={v.remaining} format={(x) => num(x, locale, v.remaining % 1 ? 1 : 0)} unit={t("unit.days")} href="/urlaub" ticks={<Ticks on={v.remaining} of={total} />} hint={t("own.vacationHint", { n: num(total, locale) })} />}
                <Link href="/dienstplan" className="rd">
                  <span className="rd-label">{t("today.nextShift")}</span>
                  <span className="rd-value">{shift ? fmtTime(shift.startsAt, locale) : "–"}</span>
                  <span className="rd-hint">{shift ? `${fmtLongDay(isoOf(Date.parse(shift.startsAt)), locale).replace(/ \d{4}$/, "").replace(". ", ".\u00a0")}, ${shift.templateName || shift.locationName}` : t("today.noShift")}</span>
                </Link>
              </div>
            </>
          );
        }}
      </Q>

      <OwnCharts past={past} range={range} setRange={setRange} account={account} balance={vacation.data?.[0]?.balance} onDay={(iso) => { setMonday(weekStart(iso)); setTag(iso); setHand(null); window.scrollTo({ top: 0, behavior: "smooth" }); }} onVacation={() => router.push("/urlaub")} onAccount={() => router.push("/zeitkonto")} />
    </>
  );
}

function OwnCharts({ past, range, setRange, account, balance, onDay, onVacation, onAccount }: { past: UseQueryResult<Day[], ApiError>; range: "30" | "60"; setRange: (r: "30" | "60") => void; account: UseQueryResult<Schemas["AccountDetail"], ApiError>; balance?: Schemas["Balance"]; onDay: (iso: string) => void; onVacation: () => void; onAccount: () => void }) {
  const { t, locale } = useI18n();
  const weekly = range === "60";
  const groups: { day: string; days: Day[] }[] = [];
  for (const d of past.data ?? []) {
    const key = weekly ? weekStart(d.day) : d.day;
    const last = groups[groups.length - 1];
    if (last?.day === key) last.days.push(d);
    else groups.push({ day: key, days: [d] });
  }
  const sum = (f: (d: Day) => number) => groups.map((g) => g.days.reduce((s, d) => s + f(d), 0) / 60);
  const actual = sum((d) => d.actualMinutes);
  const target = sum((d) => d.targetMinutes);
  const hours = (v: number) => `${num(v, locale, 1)} ${t("unit.hours")}`;
  const long = (iso: string) => (weekly ? t("dash.weekOf", { n: isoWeek(iso), d: fmtDate(iso, locale) }) : fmtLongDay(iso, locale));

  const months = (account.data?.months ?? []).slice().sort((a, b) => a.month.localeCompare(b.month)).slice(-12);
  let run = (account.data?.balanceMinutes ?? 0) - months.reduce((s, m) => s + m.deltaMinutes + m.manualMinutes, 0);
  const level = months.map((m) => (run += m.deltaMinutes + m.manualMinutes) / 60);
  const month = (m: string) => monthName(Number(m.slice(0, 4)), Number(m.slice(5, 7)), locale);

  return (
    <div className="mt-7 grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Panel
        className="lg:col-span-2"
        title={t("own.hours")}
        note={t("own.hoursHint")}
        aside={<Choice label={t("dash.range")} value={range} onChange={setRange} options={RANGES.map((v) => ({ value: v, label: t("dash.days", { n: v }) }))} />}
        table={{ head: [t("common.date"), t("dash.actual"), t("dash.target")], rows: groups.map((g, i) => [long(g.day), hours(actual[i]), hours(target[i])]) }}
      >
        <Loaded q={past}>
          {() => (
            <Trend
              label={t("own.hours")}
              kind="bar"
              busy={past.isPlaceholderData}
              x={groups.map((g) => fmtDate(g.day, locale, { year: undefined, day: "numeric", month: "numeric" }))}
              xLong={groups.map((g) => long(g.day))}
              series={[
                { key: "ist", label: t("dash.actual"), color: "var(--viz-1)", values: actual },
                { key: "soll", label: t("dash.target"), color: "var(--foreground)", mark: true, values: target },
              ]}
              format={hours}
              axisFormat={(v) => num(v, locale)}
              ticks={countTicks}
              onPick={(i) => onDay([...groups[i].days].reverse().find((d) => d.entries.length)?.day ?? groups[i].day)}
            />
          )}
        </Loaded>
      </Panel>
      <Panel title={t("own.account")} note={t("own.accountHint")} table={{ head: [t("common.month"), t("common.balance")], rows: months.map((m, i) => [month(m.month), hours(level[i])]) }}>
        <Loaded q={account}>
          {() => (
            <Trend
              label={t("own.account")}
              kind="area"
              x={months.map((m) => month(m.month).slice(0, 3))}
              xLong={months.map((m) => month(m.month))}
              series={[{ key: "konto", label: t("common.balance"), color: "var(--viz-2)", values: level }]}
              format={(v) => `${v > 0 ? "+" : ""}${hoursDec(v * 60, locale)} ${t("unit.hours")}`}
              axisFormat={(v) => num(v, locale)}
              onPick={onAccount}
              height={230}
            />
          )}
        </Loaded>
      </Panel>
      {balance && (
        <Panel title={t("own.leave", { year: balance.year })} note={t("own.leaveHint")}>
          <Split
            label={t("own.leave", { year: balance.year })}
            format={(v) => num(v, locale, v % 1 ? 1 : 0)}
            parts={[
              { key: "rest", label: t("vac.remaining"), value: balance.remaining, color: "var(--viz-1)" },
              { key: "genommen", label: t("vac.taken"), value: balance.taken, color: "var(--viz-2)" },
              { key: "geplant", label: t("vac.planned"), value: balance.planned, color: "var(--viz-5)" },
              { key: "offen", label: t("vac.pending"), value: balance.pending, color: "var(--viz-3)" },
            ]}
            onPick={onVacation}
          />
        </Panel>
      )}
    </div>
  );
}
