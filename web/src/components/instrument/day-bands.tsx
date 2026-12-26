"use client";

import { cx } from "@/components/viz";
import type { Schemas } from "@/lib/api/client";
import { clock, dayStart, minuteOf } from "@/lib/clock";
import { day as asDay, hm, TZ } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { Arc } from "./dial";

type Day = Schemas["DaySummary"];
export interface Shift {
  startsAt: string;
  endsAt: string;
  templateName: string;
}

const REST = 11 * 60;
const DAY = 1440;

/** Work, breaks, shift and the eleven hours of rest that belong to one day, in minutes since its midnight. */
export function arcsOf(d: Day, now: number, shift?: Shift, before?: Day): Arc[] {
  const zero = dayStart(d.day);
  const at = (s: string | null | undefined) => (Date.parse(s ?? "") - zero) / 60_000;
  const out: Arc[] = [];
  const add = (from: number, to: number, kind: Arc["kind"]) => {
    const a = Math.max(0, from);
    const z = Math.min(DAY, to);
    if (z > a) out.push({ from: a, to: z, until: to, kind });
  };
  const first = d.entries.length ? Math.min(...d.entries.map((e) => at(e.startedAt))) : null;
  const rest = (end: number) => {
    const free = end + REST;
    if (first !== null && first > end && first < free) add(end, first, "short");
    else if (first === null || first >= free || first <= end) add(end, free, "rest");
  };
  if (before?.lastEnd && !before.open) rest(at(before.lastEnd));
  if (shift && !d.entries.length) add(at(shift.startsAt), at(shift.endsAt), "planned");
  for (const e of d.entries) add(at(e.startedAt), e.endedAt ? at(e.endedAt) : (now - zero) / 60_000, "worked");
  if (d.lastEnd && !d.open) add(at(d.lastEnd), at(d.lastEnd) + REST, "rest");
  for (const e of d.entries) for (const b of e.breaks) add(at(b.startedAt), b.endedAt ? at(b.endedAt) : (now - zero) / 60_000, "break");
  return out;
}

/** Seven days, one under the other, each a line from midnight to midnight. */
export function DayBands({ days, shifts, now, picked, onPick, tone = "field" }: { days: Day[]; shifts?: Map<string, Shift>; now: number; picked: string; onPick: (day: string) => void; tone?: "field" | "paper" }) {
  const { t, locale } = useI18n();
  return (
    <div className={cx("db", `db-${tone}`)}>
      <div className="db-axis" aria-hidden>
        {[0, 6, 12, 18, 24].map((h) => (
          <span key={h} style={{ left: `${(h / 24) * 100}%` }}>
            {h}
          </span>
        ))}
      </div>
      {days.map((d, i) => {
        const shift = shifts?.get(d.day);
        const name = asDay(d.day).toLocaleDateString(locale === "en" ? "en-GB" : "de-DE", { timeZone: TZ, weekday: "short", day: "numeric", month: "numeric" });
        const sum = d.actualMinutes || d.creditMinutes ? hm(Math.max(d.actualMinutes, d.creditMinutes)) : "";
        const what = d.holiday || (d.absenceCode ? t("week.absentOne") : !d.entries.length && shift ? `${clock(minuteOf(Date.parse(shift.startsAt)))} – ${clock(minuteOf(Date.parse(shift.endsAt)))}` : !d.entries.length ? t("week.free") : "");
        const zero = dayStart(d.day);
        return (
          <button key={d.day} type="button" className="db-row" aria-pressed={picked === d.day} onClick={() => onPick(d.day)}>
            <b>{name}</b>
            <span className="db-line">
              {arcsOf(d, now, shift, days[i - 1]).map((a, k) => (
                <i key={k} className={`db-${a.kind}`} style={{ left: `${(a.from / DAY) * 100}%`, width: `${((a.to - a.from) / DAY) * 100}%` }} />
              ))}
              {what && <span className={cx("db-what", !d.entries.length && shift && "db-what-shift")}>{what}</span>}
              {now >= zero && now < zero + DAY * 60_000 && <i className="db-now" style={{ left: `${(minuteOf(now) / DAY) * 100}%` }} />}
            </span>
            <em>{sum || "–"}</em>
          </button>
        );
      })}
    </div>
  );
}

/** One day as a line from midnight to midnight, for lists. The times stand next to it as text. */
export function DayLane({ d, before, now }: { d: Day; before?: Day; now: number }) {
  return (
    <span className="db-line db-paper" aria-hidden>
      {arcsOf(d, now, undefined, before).map((a, k) => (
        <i key={k} className={`db-${a.kind}`} style={{ left: `${(a.from / DAY) * 100}%`, width: `${((a.to - a.from) / DAY) * 100}%` }} />
      ))}
    </span>
  );
}

/** A small ring of 24 hours around the initials: how long somebody has been here. */
export function DayRing({ from, now, paused, children }: { from: number; now: number; paused: boolean; children: React.ReactNode }) {
  const at = (ms: number) => (minuteOf(ms) / DAY) * 100;
  const start = at(from);
  const length = Math.max(1, Math.min(100, ((now - from) / 60_000 / DAY) * 100));
  return (
    <span className="dr">
      <svg viewBox="0 0 64 64" aria-hidden>
        <circle className="dr-track" cx="32" cy="32" r="29" pathLength={100} />
        <circle className={cx("dr-work", paused && "dr-paused")} cx="32" cy="32" r="27" pathLength={100} strokeDasharray={`${length} 100`} transform={`rotate(${start * 3.6 - 90} 32 32)`} />
        <path className="dr-hand" d="M31 0h2v12h-2z" transform={`rotate(${at(now) * 3.6} 32 32)`} />
      </svg>
      <b aria-hidden>{children}</b>
    </span>
  );
}
