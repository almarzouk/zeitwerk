// Formatting in German conventions and Berlin time, whatever the browser's zone.

export const TZ = "Europe/Berlin";
export type Locale = "de" | "en";

const loc = (l: Locale) => (l === "en" ? "en-GB" : "de-DE");

/** minutes as h:mm, e.g. 456 -> "7:36" */
export function hm(minutes: number | null | undefined): string {
  const m = Math.round(Math.abs(minutes ?? 0));
  const s = `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
  return (minutes ?? 0) < 0 ? `−${s}` : s;
}

/** signed minutes, e.g. +1:16 / −0:30 */
export function signedHm(minutes: number | null | undefined): string {
  const v = minutes ?? 0;
  if (v === 0) return "±0:00";
  return v > 0 ? `+${hm(v)}` : hm(v);
}

/** decimal hours with German comma, e.g. 7,6 */
export function hoursDec(minutes: number, l: Locale = "de", digits = 1): string {
  return (minutes / 60).toLocaleString(loc(l), { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function num(n: number, l: Locale = "de", digits = 0): string {
  return (Object.is(n, -0) || Math.abs(n) < 1e-9 ? 0 : n).toLocaleString(loc(l), { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function money(cents: number, l: Locale = "de"): string {
  return (cents / 100).toLocaleString(loc(l), { style: "currency", currency: "EUR" });
}

/** parse a YYYY-MM-DD date as a calendar day (noon UTC avoids zone shifts) */
export function day(d: string): Date {
  return new Date(`${d.slice(0, 10)}T12:00:00Z`);
}

export function fmtDate(d: string | null | undefined, l: Locale = "de", opts?: Intl.DateTimeFormatOptions): string {
  if (!d) return "–";
  const date = d.length <= 10 ? day(d) : new Date(d);
  return date.toLocaleDateString(loc(l), { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric", ...opts });
}

export function fmtDay(d: string, l: Locale = "de"): string {
  return day(d).toLocaleDateString(loc(l), { timeZone: TZ, weekday: "short", day: "2-digit", month: "2-digit" });
}

export function fmtLongDay(d: string, l: Locale = "de"): string {
  return day(d).toLocaleDateString(loc(l), { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

export function fmtTime(ts: string | null | undefined, l: Locale = "de"): string {
  if (!ts) return "–";
  return new Date(ts).toLocaleTimeString(loc(l), { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
}

export function fmtDateTime(ts: string | null | undefined, l: Locale = "de"): string {
  if (!ts) return "–";
  return new Date(ts).toLocaleString(loc(l), {
    timeZone: TZ,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function monthName(year: number, month: number, l: Locale = "de"): string {
  return new Date(Date.UTC(year, month - 1, 15)).toLocaleDateString(loc(l), { month: "long", year: "numeric", timeZone: "UTC" });
}

/** today's date in Berlin as YYYY-MM-DD */
export function todayISO(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export function addDays(iso: string, n: number): string {
  const d = day(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Monday of the ISO week that contains iso */
export function weekStart(iso: string): string {
  const wd = (day(iso).getUTCDay() + 6) % 7;
  return addDays(iso, -wd);
}

export function isoWeek(iso: string): number {
  const d = day(iso);
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t.getTime() - y0.getTime()) / 86400000 + 1) / 7);
}

export function currentYM(): { year: number; month: number } {
  const t = todayISO();
  return { year: Number(t.slice(0, 4)), month: Number(t.slice(5, 7)) };
}

export function shiftMonth(year: number, month: number, delta: number) {
  const m = year * 12 + (month - 1) + delta;
  return { year: Math.floor(m / 12), month: (m % 12) + 1 };
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}
