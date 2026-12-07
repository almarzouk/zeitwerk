"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, CalendarDays, Coffee, LogIn, LogOut, MapPin, Play, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader, Section, Stat, StatusBadge } from "@/components/app/page";
import { EmptyState, Q } from "@/components/app/states";
import { useApi, useMutate } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { fmtLongDay, fmtTime, hm, signedHm, todayISO } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

type Today = Schemas["TodayStatus"];

function useNow(ms = 15_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

function ClockCard({ data }: { data: Today }) {
  const { t, locale } = useI18n();
  const { demo } = useSession();
  const now = useNow(1000);
  const drift = Math.max(0, Math.floor((now - new Date(data.serverTime).getTime()) / 60000));
  const worked = data.today.workedMinutes + (data.status === "working" ? drift : 0);
  const target = data.today.targetMinutes;
  const pct = target > 0 ? Math.min(100, Math.round((worked / target) * 100)) : 0;
  const openBreak = data.openEntry?.breaks.find((b) => !b.endedAt);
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

  // ring geometry
  const r = 54;
  const c = 2 * Math.PI * r;
  return (
    <section className="relative overflow-hidden rounded-3xl bg-sidebar p-6 text-white shadow-[var(--shadow-pop)] sm:p-8">
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-primary/30 blur-3xl" />
      <div className="relative flex flex-col items-center gap-6 sm:flex-row sm:items-center sm:gap-10">
        <div className="relative size-40 shrink-0">
          <svg viewBox="0 0 128 128" className="size-40 -rotate-90" aria-hidden>
            <circle cx="64" cy="64" r={r} fill="none" stroke="rgb(255 255 255 / 0.08)" strokeWidth="10" />
            <circle
              cx="64"
              cy="64"
              r={r}
              fill="none"
              stroke="var(--amber)"
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={c}
              strokeDashoffset={c - (c * pct) / 100}
              className="transition-[stroke-dashoffset] duration-700"
            />
          </svg>
          <div className="absolute inset-0 grid place-items-center text-center">
            <div>
              <p className="tabular text-4xl font-semibold tracking-tight" aria-live="polite">
                {hm(worked)}
              </p>
              <p className="text-xs text-white/60">
                {t("common.target")} {hm(target)}
              </p>
            </div>
          </div>
        </div>
        <div className="flex w-full flex-1 flex-col items-center gap-4 sm:items-start">
          <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
            <span
              className={cn(
                "inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-medium",
                data.status === "working" && "bg-success/20 text-[#7ee2ad]",
                data.status === "on_break" && "bg-amber/20 text-amber",
                data.status === "absent" && "bg-white/10 text-white/80",
              )}
              data-testid="clock-status"
            >
              <span
                className={cn(
                  "size-2 rounded-full",
                  data.status === "working" ? "animate-pulse bg-[#7ee2ad]" : data.status === "on_break" ? "bg-amber" : "bg-white/50",
                )}
              />
              {t(`status.${data.status}` as Key)}
            </span>
            {data.openEntry && (
              <span className="text-sm text-white/70">
                {openBreak
                  ? t("presence.onBreak", { time: fmtTime(openBreak.startedAt, locale) })
                  : t("today.since", { time: fmtTime(data.openEntry.startedAt, locale) })}
              </span>
            )}
          </div>
          <div className="grid w-full gap-2 sm:flex sm:flex-wrap">
            {data.status === "absent" && (
              <Button size="lg" className="h-14 rounded-2xl bg-amber px-8 text-base font-semibold text-[#1a1400] hover:bg-amber/90" disabled={busy} onClick={() => clockIn.mutate({})}>
                <LogIn className="size-5" /> {t("today.clockIn")}
              </Button>
            )}
            {data.status === "working" && (
              <>
                <Button size="lg" className="h-14 rounded-2xl bg-white px-8 text-base font-semibold text-sidebar hover:bg-white/90" disabled={busy} onClick={() => clockOut.mutate({})}>
                  <LogOut className="size-5" /> {t("today.clockOut")}
                </Button>
                <Button size="lg" variant="outline" className="h-14 rounded-2xl border-white/20 bg-white/5 px-6 text-base text-white hover:bg-white/10" disabled={busy} onClick={() => breakStart.mutate({})}>
                  <Coffee className="size-5" /> {t("today.breakStart")}
                </Button>
              </>
            )}
            {data.status === "on_break" && (
              <Button size="lg" className="h-14 rounded-2xl bg-amber px-8 text-base font-semibold text-[#1a1400] hover:bg-amber/90" disabled={busy} onClick={() => breakEnd.mutate({})}>
                <Play className="size-5" /> {t("today.breakEnd")}
              </Button>
            )}
          </div>
          {demo && <p className="text-xs text-white/50">{t("common.readOnlyDemo")}</p>}
        </div>
      </div>
    </section>
  );
}

function WeekStrip({ week }: { week: Today["week"] }) {
  const { t, locale } = useI18n();
  const today = todayISO();
  const max = Math.max(480, ...week.map((d) => Math.max(d.actualMinutes, d.targetMinutes)));
  return (
    <ol className="grid grid-cols-7 gap-2">
      {week.map((d) => {
        const isToday = d.day === today;
        const wd = new Date(`${d.day}T12:00:00Z`).toLocaleDateString(locale === "en" ? "en-GB" : "de-DE", { weekday: "short", timeZone: "UTC" });
        return (
          <li key={d.day} className="flex flex-col items-center gap-1.5">
            <div className="relative flex h-28 w-full max-w-10 items-end overflow-hidden rounded-lg bg-muted">
              {d.targetMinutes > 0 && (
                <div className="absolute inset-x-0 border-t-2 border-dashed border-muted-foreground/40" style={{ bottom: `${(d.targetMinutes / max) * 100}%` }} />
              )}
              <div
                className={cn("w-full rounded-lg", d.absenceCode ? "bg-info/40" : isToday ? "bg-primary" : "bg-primary/55")}
                style={{ height: `${(Math.max(d.actualMinutes, d.creditMinutes) / max) * 100}%` }}
                title={`${hm(d.actualMinutes)} / ${hm(d.targetMinutes)}`}
              />
            </div>
            <span className={cn("text-xs", isToday ? "font-semibold text-primary" : "text-muted-foreground")}>{wd}</span>
            <span className="tabular text-[11px] text-muted-foreground">{d.actualMinutes || d.creditMinutes ? hm(Math.max(d.actualMinutes, d.creditMinutes)) : "–"}</span>
          </li>
        );
      })}
      <li className="sr-only">{t("today.week")}</li>
    </ol>
  );
}

function greeting(t: (k: Key, v?: Record<string, string>) => string, name: string) {
  const h = Number(new Intl.DateTimeFormat("de-DE", { hour: "numeric", hour12: false, timeZone: "Europe/Berlin" }).format(new Date()));
  const first = name.split(" ")[0];
  if (h < 11) return t("today.greeting.morning", { name: first });
  if (h < 18) return t("today.greeting.day", { name: first });
  return t("today.greeting.evening", { name: first });
}

export default function TodayPage() {
  const { t, locale } = useI18n();
  const { me, employeeId } = useSession();
  const q = useApi<Today>(employeeId ? "/time/today" : null, undefined, { refetchInterval: 60_000 });
  if (!employeeId) return <EmptyState title={t("today.noEmployee")} icon={AlertTriangle} />;
  return (
    <>
      <PageHeader title={greeting(t, me.user.displayName)} subtitle={fmtLongDay(todayISO(), locale)} />
      <Q q={q}>
        {(d) => {
          const weekActual = d.week.reduce((s, x) => s + x.actualMinutes + x.creditMinutes, 0);
          const weekTarget = d.week.reduce((s, x) => s + x.targetMinutes, 0);
          return (
            <div className="space-y-6">
              {d.today.holiday && (
                <p className="rounded-xl bg-info-soft px-4 py-2 text-sm text-info">{t("today.holiday", { name: d.today.holiday })}</p>
              )}
              <ClockCard data={d} />
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat label={t("today.breaks")} value={hm(d.today.breakMinutes)} icon={Coffee} />
                <Stat label={t("today.week")} value={hm(weekActual)} hint={`${t("common.target")} ${hm(weekTarget)}`} icon={CalendarDays} tone="primary" />
                <Stat
                  label={t("today.balance")}
                  value={signedHm(d.balanceMinutes)}
                  icon={TrendingUp}
                  tone={d.balanceMinutes >= 0 ? "success" : "warning"}
                  href="/zeitkonto"
                />
                <Stat
                  label={t("today.nextShift")}
                  value={d.nextShift ? fmtTime(d.nextShift.startsAt, locale) : "–"}
                  hint={
                    d.nextShift
                      ? `${new Date(d.nextShift.startsAt).toLocaleDateString(locale === "en" ? "en-GB" : "de-DE", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" })} · ${d.nextShift.templateName || d.nextShift.locationName}`
                      : t("today.noShift")
                  }
                  icon={MapPin}
                  href="/dienstplan"
                />
              </div>
              <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
                <Section title={t("today.week")}>
                  <WeekStrip week={d.week} />
                </Section>
                <Section
                  title={t("today.entries")}
                  actions={
                    <Link href="/korrekturen?neu=1" className="text-xs font-medium text-primary hover:underline">
                      {t("times.requestCorrection")}
                    </Link>
                  }
                >
                  {d.today.entries.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t("today.noEntries")}</p>
                  ) : (
                    <ul className="space-y-3">
                      {d.today.entries.map((e) => (
                        <li key={e.id} className="flex items-start justify-between gap-3 text-sm">
                          <div>
                            <p className="tabular font-medium">
                              {fmtTime(e.startedAt, locale)} – {e.endedAt ? fmtTime(e.endedAt, locale) : t("times.running")}
                            </p>
                            {e.breaks.length > 0 && (
                              <p className="text-xs text-muted-foreground">
                                {t("common.break")}:{" "}
                                {e.breaks.map((b) => `${fmtTime(b.startedAt, locale)}–${b.endedAt ? fmtTime(b.endedAt, locale) : "…"}`).join(", ")}
                              </p>
                            )}
                          </div>
                          <span className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">{t(`source.${e.source}` as Key)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {d.today.findings.length > 0 && (
                    <div className="mt-4 space-y-2 border-t pt-4">
                      <p className="text-xs font-semibold text-muted-foreground">{t("today.findings")}</p>
                      {d.today.findings.map((f, i) => (
                        <div key={i} className="flex items-center gap-2 text-sm">
                          <StatusBadge status={f.severity} label={t(`severity.${f.severity}` as Key)} />
                          {t(`rule.${f.rule}` as Key)}
                        </div>
                      ))}
                    </div>
                  )}
                </Section>
              </div>
            </div>
          );
        }}
      </Q>
    </>
  );
}
