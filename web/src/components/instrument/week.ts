import type { Schemas } from "@/lib/api/client";
import { addDays } from "@/lib/format";
import { dayStart, isoOf } from "@/lib/clock";

export type WeekReport = Schemas["WeekReport"];

export interface Span {
  from: number;
  to: number;
}
export interface Block extends Span {
  kind: "worked" | "planned";
  open: boolean;
  draft: boolean;
  label: string;
  planId: string | null;
  breaks: Span[];
  /** Minutes of all breaks. A planned shift knows this sum only, not the hours. */
  pause: number;
  /** Working-time rules this day broke, apart from the rest before it. */
  rules: string[];
}
export interface Rest extends Span {
  minutes: number;
  short: boolean;
}
export interface Row {
  id: string;
  name: string;
  job: string;
  team: string;
  teamId: string;
  minutes: number;
  blocks: Block[];
  rests: Rest[];
  absences: (Span & { code: string })[];
}
export interface WeekModel {
  days: string[];
  /** Beginning of each day and the end of the last one. */
  edges: number[];
  rows: Row[];
  holidays: Record<string, string>;
  minRest: number;
}

const ms = (s: string) => Date.parse(s);

/** Turns the report into plain numbers and hangs the findings on the right blocks. */
export function buildWeek(w: WeekReport, findings: { employeeId: string; workDate: string; rule: string; severity: string }[] = []): WeekModel {
  const days = Array.from({ length: 7 }, (_, i) => addDays(w.from, i));
  const edges = [...days, addDays(w.from, 7)].map(dayStart);
  const rules = new Map<string, string[]>();
  for (const f of findings) {
    if (f.severity !== "violation" || f.rule === "rest_11h") continue;
    const key = `${f.employeeId} ${f.workDate}`;
    rules.set(key, [...(rules.get(key) ?? []), f.rule]);
  }
  const rows = w.people.map((p): Row => {
    const seen = new Set<string>();
    return {
      id: p.employeeId,
      name: p.name,
      job: p.jobTitle,
      team: p.teamName,
      teamId: p.teamId ?? "",
      minutes: p.totalMinutes,
      blocks: p.blocks.map((b) => {
        const from = ms(b.startsAt);
        const key = `${p.employeeId} ${isoOf(from)}`;
        const own = seen.has(key) ? [] : (rules.get(key) ?? []);
        seen.add(key);
        return { from, to: ms(b.endsAt), kind: b.kind === "worked" ? "worked" : "planned", open: b.open, draft: b.draft, label: b.label, planId: b.planId, breaks: b.breaks.map((x) => ({ from: ms(x.startsAt), to: ms(x.endsAt) })), pause: b.breakMinutes, rules: own };
      }),
      rests: p.rests.map((r) => ({ from: ms(r.startsAt), to: ms(r.endsAt), minutes: r.minutes, short: r.short })),
      absences: p.absences.map((a) => ({ from: Math.max(edges[0], dayStart(a.from)), to: Math.min(edges[7], dayStart(addDays(a.to, 1))), code: a.typeCode })),
    };
  });
  rows.sort((a, b) => a.team.localeCompare(b.team, "de") || first(a) - first(b));
  return { days, edges, rows, holidays: w.holidays, minRest: w.minRestMinutes };
}

const first = (r: Row) => r.blocks[0]?.from ?? Number.MAX_SAFE_INTEGER;

const within = (s: Span, t: number) => t >= s.from && t < s.to;

export type State = "work" | "planned" | "break" | "short" | "absent" | "rest";

export function stateAt(r: Row, t: number): State {
  const b = r.blocks.find((x) => within(x, t));
  if (b) return b.kind === "planned" ? "planned" : b.breaks.some((x) => within(x, t)) ? "break" : "work";
  if (r.rests.some((x) => x.short && within(x, t))) return "short";
  if (r.absences.some((x) => within(x, t))) return "absent";
  return "rest";
}

/** People on duty for each quarter of an hour between two moments, without those on a break. */
export function crowd(rows: Row[], from: number, to: number) {
  const n = Math.round((to - from) / 900_000);
  const worked = new Array<number>(n).fill(0);
  const planned = new Array<number>(n).fill(0);
  for (const r of rows)
    for (const b of r.blocks) {
      const list = b.kind === "worked" ? worked : planned;
      const a = Math.max(0, Math.round((b.from - from) / 900_000));
      const z = Math.min(n, Math.round((b.to - from) / 900_000));
      for (let i = a; i < z; i++) list[i]++;
      for (const x of b.breaks) {
        const end = Math.min(z, Math.round((x.to - from) / 900_000));
        for (let i = Math.max(a, Math.round((x.from - from) / 900_000)); i < end; i++) list[i]--;
      }
    }
  return { worked, planned };
}

/** Same as crowd, folded onto 96 quarters even on the two days a year that have 23 or 25 hours. */
export function dayCrowd(rows: Row[], from: number, to: number) {
  const c = crowd(rows, from, to);
  const fit = (list: number[]) => Array.from({ length: 96 }, (_, i) => list[Math.min(list.length - 1, i)] ?? 0);
  return { worked: fit(c.worked), planned: fit(c.planned) };
}

/** Where the hand starts: now while somebody is at work, otherwise the busiest moment of the last working day. */
export function startPoint(week: WeekModel, now: number): { at: number; live: boolean } {
  const { edges, rows } = week;
  if (rows.some((r) => r.blocks.some((b) => b.kind === "worked" && within(b, now)))) return { at: now, live: true };
  const busy = (i: number, stamped: boolean) => {
    const c = crowd(rows, edges[i], Math.min(edges[i + 1], stamped ? Math.max(edges[i], now) : edges[i + 1]));
    const all = stamped ? c.worked : c.worked.map((w, k) => w + c.planned[k]);
    const top = Math.max(0, ...all);
    if (!top) return null;
    const a = all.indexOf(top);
    let z = a;
    while (all[z + 1] === top) z++;
    return edges[i] + Math.round((a + z + 1) / 2) * 900_000;
  };
  for (let i = 6; i >= 0; i--) {
    const at = busy(i, true);
    if (at !== null) return { at, live: false };
  }
  for (let i = 0; i < 7; i++) {
    const at = busy(i, false);
    if (at !== null) return { at, live: false };
  }
  return { at: now >= edges[0] && now < edges[7] ? now : edges[0] + 12 * 3_600_000, live: false };
}
