"use client";

import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { cx, useWidth } from "@/components/viz";
import { clock, isoOf, minuteOf } from "@/lib/clock";
import { day as asDay, hm, TZ, type Locale } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { Dial } from "./dial";
import { crowd, dayCrowd, startPoint, stateAt, type Block, type Row, type WeekModel } from "./week";

const HOUR = 3_600_000;
const QUARTER = HOUR / 4;
export type Lens = "all" | "worked" | "planned" | "short" | "rules" | "absent";

const loc = (l: Locale) => (l === "en" ? "en-GB" : "de-DE");
const dayName = (iso: string, l: Locale, weekday: "short" | "long" = "short") => asDay(iso).toLocaleDateString(loc(l), { timeZone: TZ, weekday });
const dayDate = (iso: string, l: Locale) => asDay(iso).toLocaleDateString(loc(l), { timeZone: TZ, day: "numeric", month: "numeric" });
const longDay = (iso: string, l: Locale) => asDay(iso).toLocaleDateString(loc(l), { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });

export interface Pick {
  row: Row;
  block: Block | null;
}

interface RowsProps {
  rows: Row[];
  view: readonly [number, number];
  width: number;
  detailed: boolean;
  lens: Lens;
  hot: string | null;
}

/** The bars. They only change with the data or the view, not while the hand moves. */
const Bars = memo(function Bars({ row, view, width, detailed, lens }: Omit<RowsProps, "rows" | "hot"> & { row: Row }) {
  const [a, z] = view;
  const span = z - a;
  const box = (from: number, to: number): CSSProperties => ({ left: `${((Math.max(a, from) - a) / span) * 100}%`, width: `${((Math.min(z, to) - Math.max(a, from)) / span) * 100}%` });
  const px = (from: number, to: number) => ((Math.min(z, to) - Math.max(a, from)) / span) * width;
  const shown = (s: { from: number; to: number }) => s.to > a && s.from < z;
  const off = (on: boolean) => lens !== "all" && !on && "wk-off";
  return (
    <>
      {row.absences.filter(shown).map((s) => (
        <i key={`a${s.from}`} className={cx("wk-absent", off(lens === "absent"))} style={box(s.from, s.to)} />
      ))}
      {row.rests.filter(shown).map((s) =>
        s.short ? (
          <i key={`r${s.from}`} data-rest={s.from} className={cx("wk-short", off(lens === "short"))} style={box(s.from, s.to)}>
            {detailed && px(s.from, s.to) > 34 && hm(s.minutes)}
          </i>
        ) : detailed && s.minutes < 24 * 60 ? (
          <i key={`r${s.from}`} className={cx("wk-rest", off(false))} style={box(s.from, s.to)}>
            {px(s.from, s.to) > 46 && <span>{hm(s.minutes)}</span>}
          </i>
        ) : null,
      )}
      {row.blocks.filter(shown).map((b) => {
        const w = px(b.from, b.to);
        return (
          <i
            key={b.from}
            data-block={b.from}
            className={cx("wk-block", b.kind === "worked" ? "wk-worked" : "wk-planned", b.rules.length > 0 && "wk-flag", b.open && "wk-open", off(lens === "rules" ? b.rules.length > 0 : lens === b.kind))}
            style={box(b.from, b.to)}
          >
            {b.breaks.map((s) => (
              <em key={s.from} style={{ left: `${((s.from - Math.max(a, b.from)) / (Math.min(z, b.to) - Math.max(a, b.from))) * 100}%`, width: `${((s.to - s.from) / (Math.min(z, b.to) - Math.max(a, b.from))) * 100}%` }} />
            ))}
            {detailed && w > 33 && <span>{w > 96 ? `${clock(minuteOf(b.from))} – ${clock(minuteOf(b.to))}` : clock(minuteOf(b.from))}</span>}
          </i>
        );
      })}
    </>
  );
});

export interface WeekPictureProps {
  week: WeekModel;
  /** The current time; the hand follows it until somebody moves the hand. */
  now: number;
  title: ReactNode;
  note?: ReactNode;
  tools?: ReactNode;
  onTeam?: (id: string) => void;
  onPick?: (p: Pick) => void;
  lens?: Lens;
  onLens?: (l: Lens) => void;
  busy?: boolean;
  /** Moves the hand from outside, for example from a chart below. */
  goTo?: number | null;
  /** Start running at once, unless the visitor prefers less motion. */
  autoPlay?: boolean;
  heading?: "h2" | "h3";
}

export function WeekPicture({ week, now, title, note, tools, onTeam, onPick, lens = "all", onLens, busy, goTo, autoPlay, heading: H = "h2" }: WeekPictureProps) {
  const { t, locale } = useI18n();
  const [ref, width] = useWidth<HTMLDivElement>(800);
  const { edges, rows, days } = week;
  const start = useMemo(() => startPoint(week, now), [week, now]);
  const [hand, setHand] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [hot, setHot] = useState<string | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; row: Row; block: Block | null; rest: number | null } | null>(null);
  const [asTable, setAsTable] = useState(false);
  const [everyAlarm, setEveryAlarm] = useState(false);
  const weekKey = edges[0];
  const [seen, setSeen] = useState({ weekKey, goTo });
  if (seen.weekKey !== weekKey || seen.goTo !== goTo) {
    setSeen({ weekKey, goTo });
    setHand(goTo && goTo >= edges[0] && goTo < edges[7] ? goTo : null);
    setHot(null);
  }

  const at = Math.min(edges[7] - 1, Math.max(edges[0], hand ?? start.at));
  const dayIndex = Math.max(0, days.indexOf(isoOf(at)));
  const single = width < 560;
  const view = useMemo(() => (single ? ([edges[dayIndex], edges[dayIndex + 1]] as const) : ([edges[0], edges[7]] as const)), [single, edges, dayIndex]);

  // ---- running through the week
  const atRef = useRef(at);
  useEffect(() => {
    atRef.current = at;
  });
  useEffect(() => {
    if (!autoPlay || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setTimeout(() => setPlaying(true), 900);
    return () => window.clearTimeout(id);
  }, [autoPlay]);
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let last = performance.now();
    let pos = atRef.current >= edges[7] - HOUR ? edges[0] : atRef.current;
    const step = (time: number) => {
      pos += (time - last) * ((7 * 24 * HOUR) / 26_000);
      last = time;
      if (pos >= edges[7]) {
        setHand(edges[7] - QUARTER);
        setPlaying(false);
        return;
      }
      setHand(pos);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing, edges]);
  const move = (to: number) => {
    setPlaying(false);
    setHand(Math.min(edges[7] - 1, Math.max(edges[0], to)));
  };

  // ---- what the picture shows
  const max = useMemo(() => {
    const c = crowd(rows, edges[0], edges[7]);
    return Math.max(1, ...c.worked.map((w, i) => w + c.planned[i]));
  }, [rows, edges]);
  const today = useMemo(() => dayCrowd(rows, edges[dayIndex], edges[dayIndex + 1]), [rows, edges, dayIndex]);
  const line = useMemo(() => crowd(rows, view[0], view[1]), [rows, view]);
  const states = useMemo(() => rows.map((r) => stateAt(r, at)), [rows, at]);
  const count = (s: string) => states.filter((x) => x === s).length;
  const totals = useMemo(
    () => ({
      worked: rows.reduce((s, r) => s + r.blocks.filter((b) => b.kind === "worked").length, 0),
      planned: rows.reduce((s, r) => s + r.blocks.filter((b) => b.kind === "planned").length, 0),
      short: rows.reduce((s, r) => s + r.rests.filter((x) => x.short).length, 0),
      rules: rows.reduce((s, r) => s + r.blocks.filter((b) => b.rules.length > 0).length, 0),
      absent: rows.filter((r) => r.absences.length > 0).length,
    }),
    [rows],
  );
  const alarms = useMemo(
    () =>
      rows
        .flatMap((row) => [
          ...row.rests.filter((r) => r.short).map((r) => ({ row, at: (r.from + r.to) / 2, text: t("week.restOf", { h: hm(r.minutes) }), block: row.blocks.find((b) => b.from === r.to) ?? null })),
          ...row.blocks.filter((b) => b.rules.length > 0).map((b) => ({ row, at: (b.from + b.to) / 2, text: t(`rule.${b.rules[0]}` as Key), block: b })),
        ])
        .sort((a, b) => a.at - b.at),
    [rows, t],
  );
  const detailed = rows.length <= 14;
  const groups = useMemo(() => {
    const out: { id: string; name: string; rows: { row: Row; i: number }[] }[] = [];
    rows.forEach((row, i) => {
      const last = out[out.length - 1];
      if (last && last.id === row.teamId) last.rows.push({ row, i });
      else out.push({ id: row.teamId, name: row.team || t("week.noTeam"), rows: [{ row, i }] });
    });
    return out;
  }, [rows, t]);

  const ahead = at > now;
  const onPlan = count("planned");
  const duty = count("work") + (ahead ? onPlan : 0);
  const dutyLabel = ahead ? t("week.byPlan") : t("week.duty");
  const minute = minuteOf(at);
  const iso = days[dayIndex];
  const spoken = `${longDay(iso, locale)}, ${t("week.clock", { t: clock(minute) })}: ${t("week.onDuty", { n: duty })}`;
  const pct = ((at - view[0]) / (view[1] - view[0])) * 100;
  const nowIn = now >= edges[0] && now < edges[7];

  // ---- pointer work on the ribbon
  const track = useRef<HTMLDivElement>(null);
  const held = useRef(false);
  const timeAt = (e: PointerEvent) => {
    const box = track.current!.getBoundingClientRect();
    return view[0] + Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * (view[1] - view[0]);
  };
  const snap = (v: number) => Math.round(v / (QUARTER / 3)) * (QUARTER / 3);
  const key = (e: KeyboardEvent) => {
    const to = { ArrowRight: at + QUARTER, ArrowUp: at + QUARTER, ArrowLeft: at - QUARTER, ArrowDown: at - QUARTER, PageUp: at + 24 * HOUR, PageDown: at - 24 * HOUR, Home: edges[0], End: edges[7] - QUARTER }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    move(to);
  };
  const find = (e: PointerEvent | React.MouseEvent) => {
    const el = e.target as HTMLElement;
    const lane = el.closest<HTMLElement>("[data-row]");
    if (!lane) return null;
    const row = rows[Number(lane.dataset.row)];
    const from = el.closest<HTMLElement>("[data-block]")?.dataset.block;
    const rest = el.closest<HTMLElement>("[data-rest]")?.dataset.rest;
    return row ? { row, block: from ? (row.blocks.find((b) => b.from === Number(from)) ?? null) : null, rest: rest ? Number(rest) : null } : null;
  };
  const hover = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    const hit = find(e);
    if (!hit) return setTip(null);
    const box = track.current!.getBoundingClientRect();
    setTip({ ...hit, x: e.clientX - box.left, y: e.clientY - box.top });
  };
  const click = (e: React.MouseEvent) => {
    const hit = find(e);
    if (!hit) return;
    const block = hit.block ?? (hit.rest ? (hit.row.blocks.find((b) => b.from >= hit.rest!) ?? null) : null);
    if (onPick && (hit.block || hit.rest)) onPick({ row: hit.row, block });
    setHot(hit.row.id);
    move(snap(timeAt(e as unknown as PointerEvent)));
  };

  const lenses: { id: Lens; label: string; n: number }[] = [
    { id: "worked", label: t("week.worked"), n: totals.worked },
    { id: "planned", label: t("week.planned"), n: totals.planned },
    { id: "short", label: t("week.short"), n: totals.short },
    { id: "rules", label: t("week.rules"), n: totals.rules },
    { id: "absent", label: t("week.absent"), n: totals.absent },
  ];
  const n = line.worked.length;
  const shape = (pick: (i: number) => number) => {
    let d = "M0 100";
    for (let i = 0; i < n; i++) {
      const y = 100 - (pick(i) / max) * 96;
      d += `L${i} ${y}L${i + 1} ${y}`;
    }
    return `${d}L${n} 100Z`;
  };
  const tipState = tip && (tip.rest !== null ? "short" : tip.block ? "block" : stateAt(tip.row, view[0] + (tip.x / width) * (view[1] - view[0])));

  return (
    <section className={cx("wk", busy && "wk-busy")} aria-label={typeof title === "string" ? title : t("week.title")}>
      <header className="wk-head">
        <div>
          <H>{title}</H>
          {note && <p>{note}</p>}
        </div>
        <div className="wk-tools">
          {tools}
          <button type="button" className="wk-button wk-play" onClick={() => setPlaying(!playing)} aria-pressed={playing}>
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
              {playing ? <path d="M3 1.5h3v11H3zM8 1.5h3v11H8z" /> : <path d="M2.5 1.2v11.6L12 7z" />}
            </svg>
            {playing ? t("week.pause") : t("week.play")}
          </button>
          <button type="button" className="wk-button" aria-pressed={asTable} onClick={() => setAsTable(!asTable)}>
            {asTable ? t("week.picture") : t("viz.table")}
          </button>
        </div>
      </header>

      {asTable ? (
        <WeekTable week={week} />
      ) : (
        <div className="wk-body">
          <div className="wk-side">
            <Dial minute={minute} onMinute={(m) => move(edges[dayIndex] + m * 60_000)} label={t("week.dial")} valueText={spoken} crowd={{ ...today, max }} now={nowIn && !(hand === null && start.live) && isoOf(now) === iso ? minuteOf(now) : null}>
              <b className="dial-count">{duty}</b>
              <span>{dutyLabel}</span>
            </Dial>
            <div className="wk-read">
              <p className="wk-when">
                <b>{clock(minute)}</b> {longDay(iso, locale)}
                {week.holidays[iso] && <span>{week.holidays[iso]}</span>}
              </p>
              <ul className="wk-counts">
                <li><i className="wk-lamp wk-lamp-work" /> <b>{duty}</b> {dutyLabel}</li>
                <li><i className="wk-lamp wk-lamp-break" /> <b>{count("break")}</b> {t("week.inBreak")}</li>
                <li><i className="wk-lamp wk-lamp-rest" /> <b>{count("rest") + count("short")}</b> {t("week.resting")}</li>
                <li><i className="wk-lamp wk-lamp-absent" /> <b>{count("absent")}</b> {t("week.absentNow")}</li>
                {!ahead && onPlan > 0 && <li className="col-span-2"><i className="wk-lamp" /> <b>{onPlan}</b> {t("week.notIn")}</li>}
              </ul>
              {alarms.length > 0 && (
                <div className={cx("wk-alarms", everyAlarm && "wk-alarms-all")}>
                  <p>{t("week.alarms", { n: alarms.length })}</p>
                  <ul>
                    {alarms.slice(0, everyAlarm ? undefined : 4).map((a, i) => (
                      <li key={i}>
                        <button
                          type="button"
                          onClick={() => {
                            move(a.at);
                            setHot(a.row.id);
                          }}
                        >
                          <b>{a.row.name}</b>
                          <span>
                            {dayName(isoOf(a.at), locale)} · {a.text}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {alarms.length > 4 && (
                    <button type="button" className="wk-more" aria-expanded={everyAlarm} onClick={() => setEveryAlarm(!everyAlarm)}>
                      {everyAlarm ? t("week.alarmsFew") : t("week.alarmsAll", { n: alarms.length })}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className={cx("wk-main", detailed ? "wk-detailed" : "wk-dense")}>
            <div className="wk-days" role="group" aria-label={t("week.days")}>
              {days.map((d, i) => (
                <button key={d} type="button" aria-pressed={i === dayIndex} onClick={() => move(edges[i] + (at - edges[dayIndex]))} className={cx(week.holidays[d] && "wk-holiday")} title={week.holidays[d]}>
                  <b>{dayName(d, locale)}</b> {dayDate(d, locale)}
                </button>
              ))}
            </div>
            <div
              className="wk-scrub"
              role="slider"
              tabIndex={0}
              aria-label={t("week.hand")}
              aria-valuemin={0}
              aria-valuemax={7 * 96}
              aria-valuenow={Math.round((at - edges[0]) / QUARTER)}
              aria-valuetext={spoken}
              onKeyDown={key}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                held.current = true;
                e.currentTarget.setPointerCapture(e.pointerId);
                move(snap(timeAt(e)));
              }}
              onPointerMove={(e) => held.current && move(snap(timeAt(e)))}
              onPointerUp={() => (held.current = false)}
              onPointerCancel={() => (held.current = false)}
            >
              <span className={cx("wk-ruler", single && "wk-ruler-day")} aria-hidden />
              <svg viewBox={`0 0 ${n} 100`} preserveAspectRatio="none" aria-hidden focusable="false">
                <path d={shape((i) => line.worked[i] + line.planned[i])} className="wk-crowd-planned" />
                <path d={shape((i) => line.worked[i])} className="wk-crowd-worked" />
              </svg>
              {nowIn && now >= view[0] && now < view[1] && <i className="wk-now" style={{ left: `${((now - view[0]) / (view[1] - view[0])) * 100}%` }} aria-hidden />}
              <span className={cx("wk-flag-time", pct > 90 && "wk-flag-end", pct < 8 && "wk-flag-start")} style={{ left: `${pct}%` }} aria-hidden>
                {!single && dayName(iso, locale)} {clock(minute)}
              </span>
            </div>

            <div className="wk-rows">
              <div className="wk-names">
                {groups.map((g) => (
                  <div key={g.id || g.name} className="wk-team" style={{ "--n": g.rows.length } as CSSProperties}>
                    {!detailed ? (
                      onTeam && g.id ? (
                        <button type="button" onClick={() => onTeam(g.id)}>
                          <b>{g.name}</b>
                          <span>{t("week.people", { n: g.rows.length })}</span>
                        </button>
                      ) : (
                        <p>
                          <b>{g.name}</b>
                          <span>{t("week.people", { n: g.rows.length })}</span>
                        </p>
                      )
                    ) : (
                      g.rows.map(({ row, i }) => (
                        <div key={row.id} className={cx("wk-name", hot === row.id && "wk-hot")}>
                          <i className={`wk-lamp wk-lamp-${states[i]}`} />
                          {onPick ? (
                            <button type="button" onClick={() => onPick({ row, block: row.blocks.find((b) => b.from >= edges[dayIndex] && b.from < edges[dayIndex + 1]) ?? null })}>
                              {row.name}
                            </button>
                          ) : (
                            <span>{row.name}</span>
                          )}
                          <em>{hm(row.minutes)}</em>
                        </div>
                      ))
                    )}
                  </div>
                ))}
              </div>
              <div className="wk-track" ref={ref}>
                <div className={cx("wk-lanes", single && "wk-lanes-day")} ref={track} onPointerMove={hover} onPointerLeave={() => setTip(null)} onClick={click} aria-hidden>
                  {groups.map((g) => (
                    <div key={g.id || g.name} className="wk-team">
                      {g.rows.map(({ row, i }) => (
                        <div key={row.id} data-row={i} className={cx("wk-lane", (hot === row.id || tip?.row.id === row.id) && "wk-hot")}>
                          <Bars row={row} view={view} width={width} detailed={detailed} lens={lens} />
                        </div>
                      ))}
                    </div>
                  ))}
                  <i className="wk-hand" style={{ left: `${pct}%` }} />
                  {tip && (
                    <div className={cx("wk-tip", tip.x > width * 0.6 && "wk-tip-left")} style={{ left: tip.x, top: tip.y }}>
                      <b>{tip.row.name}</b>
                      <span>{tip.row.team}</span>
                      {tipState === "block" && tip.block && (
                        <>
                          <p>
                            {clock(minuteOf(tip.block.from))} – {tip.block.open ? t("week.running") : clock(minuteOf(tip.block.to))}
                          </p>
                          <span>{tip.block.kind === "planned" ? `${t("week.plannedOne")}${tip.block.label ? ` · ${tip.block.label}` : ""}` : t("week.breakSum", { h: hm(tip.block.pause) })}</span>
                          {tip.block.rules.map((r) => (
                            <strong key={r}>{t(`rule.${r}` as Key)}</strong>
                          ))}
                        </>
                      )}
                      {tipState === "short" && <strong>{t("week.restShort", { h: hm(tip.row.rests.find((r) => r.from === tip.rest || (r.short && tip.rest === null))?.minutes ?? 0) })}</strong>}
                      {tipState === "absent" && <p>{t("week.absentOne")}</p>}
                      {tipState === "rest" && <p>{t("week.free")}</p>}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="wk-lenses" role="group" aria-label={t("week.show")}>
              {lenses.map((l) => (
                <button key={l.id} type="button" aria-pressed={lens === l.id} disabled={!onLens || (l.n === 0 && lens !== l.id)} onClick={() => onLens?.(lens === l.id ? "all" : l.id)}>
                  <i className={`wk-key wk-key-${l.id}`} aria-hidden />
                  {l.label} <b>{l.n}</b>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function WeekTable({ week }: { week: WeekModel }) {
  const { t, locale } = useI18n();
  return (
    <div className="wk-table" tabIndex={0} role="region" aria-label={t("week.title")}>
      <table>
        <thead>
          <tr>
            <th scope="col">{t("week.person")}</th>
            {week.days.map((d) => (
              <th key={d} scope="col">
                {dayName(d, locale)} {dayDate(d, locale)}
              </th>
            ))}
            <th scope="col">{t("week.sum")}</th>
            <th scope="col">{t("week.leastRest")}</th>
          </tr>
        </thead>
        <tbody>
          {week.rows.map((r) => {
            const least = Math.min(...r.rests.map((x) => x.minutes));
            return (
              <tr key={r.id}>
                <th scope="row">
                  {r.name}
                  <span>{r.team}</span>
                </th>
                {week.days.map((d, i) => {
                  const own = r.blocks.filter((b) => b.from >= week.edges[i] && b.from < week.edges[i + 1]);
                  const away = r.absences.some((a) => a.from <= week.edges[i] && a.to >= week.edges[i + 1]);
                  return (
                    <td key={d}>
                      {own.length ? own.map((b) => `${clock(minuteOf(b.from))}–${b.open ? "…" : clock(minuteOf(b.to))}`).join(", ") : away ? t("week.absentOne") : "–"}
                    </td>
                  );
                })}
                <td>{hm(r.minutes)}</td>
                <td className={least < week.minRest ? "wk-least" : undefined}>{Number.isFinite(least) ? hm(least) : "–"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
