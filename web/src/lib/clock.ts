// Berlin wall-clock arithmetic for pictures of days and weeks.
import { TZ } from "./format";

const parts = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** True for a real calendar day such as 2026-12-24. Guards what comes in through the address bar. */
export function isDay(s: string): boolean {
  const d = new Date(`${s}T12:00:00Z`);
  return /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
}

/** What a clock in Berlin shows at that moment, read as if it were UTC. */
function wall(ms: number): number {
  const p: Record<string, number> = {};
  for (const x of parts.formatToParts(ms)) if (x.type !== "literal") p[x.type] = Number(x.value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

/** The moment at which the calendar day begins in Berlin. */
export function dayStart(iso: string): number {
  const utc = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  let guess = utc;
  for (let i = 0; i < 2; i++) guess = utc - (wall(guess) - guess);
  return guess;
}

export function isoOf(ms: number): string {
  return new Date(wall(ms)).toISOString().slice(0, 10);
}

/** Minutes since midnight in Berlin. */
export function minuteOf(ms: number): number {
  const d = new Date(wall(ms));
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

/** 615 -> "10:15" */
export function clock(minute: number): string {
  const m = ((Math.round(minute) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
