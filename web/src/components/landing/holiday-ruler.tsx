"use client";

import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Choice, cx, useNow, useWidth } from "@/components/viz";
import { NativeSelect } from "@/components/app/form";
import { isoOf } from "@/lib/clock";
import { addDays, day as asDay, fmtDate, TZ } from "@/lib/format";
import { holidaysOf } from "@/lib/holidays";
import { useI18n } from "@/lib/i18n";
import { STATES } from "@/lib/states";

const LENGTHS = ["9", "16", "23"] as const;

/** A year of ticks. Slide a leave over it and read how many days of the entitlement it takes. */
export function HolidayRuler() {
  const { t, locale } = useI18n();
  const now = useNow(3_600_000);
  const [state, setState] = useState("BY");
  const [length, setLength] = useState<(typeof LENGTHS)[number]>("16");
  const [ref, width] = useWidth<HTMLDivElement>(700);
  const [at, setAt] = useState<number | null>(null);
  const held = useRef(false);
  const today = isoOf(now ?? Date.UTC(2027, 0, 5));
  const year = Number(today.slice(0, 4)) + (today.slice(5) >= "10-01" ? 1 : 0);
  const n = Number(length);

  const { days, cost, best } = useMemo(() => {
    const off = holidaysOf(state, year);
    const list: { iso: string; wd: number; name?: string }[] = [];
    for (let d = `${year}-01-01`; d <= `${year}-12-31`; d = addDays(d, 1)) list.push({ iso: d, wd: asDay(d).getUTCDay(), name: off.get(d) });
    const spent = (i: number) => list.slice(i, i + n).filter((d) => d.wd !== 0 && d.wd !== 6 && !d.name).length;
    let top = 0;
    // only leaves that begin on a Saturday are fair to compare
    for (let i = 0; i + n <= list.length; i++) if (list[i].wd === 6 && (list[top].wd !== 6 || spent(i) < spent(top))) top = i;
    return { days: list, cost: spent, best: top };
  }, [state, year, n]);

  const from = Math.min(days.length - n, Math.max(0, at ?? Math.min(days.length - n, best + 63)));
  const need = cost(from);
  const range = days.slice(from, from + n);
  const x = (i: number) => (i / days.length) * width;
  const loc = locale === "en" ? "en-GB" : "de-DE";
  const grab = (e: PointerEvent) => {
    const b = e.currentTarget.getBoundingClientRect();
    setAt(Math.round(((e.clientX - b.left) / b.width) * days.length - n / 2));
  };
  const key = (e: KeyboardEvent) => {
    const to = { ArrowRight: from + 1, ArrowUp: from + 1, ArrowLeft: from - 1, ArrowDown: from - 1, PageUp: from + 7, PageDown: from - 7, Home: 0, End: days.length }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setAt(Math.min(days.length - n, Math.max(0, to)));
  };
  const span = `${fmtDate(range[0].iso, locale, { year: undefined })} – ${fmtDate(range[n - 1].iso, locale)}`;
  const text = t("hr.read", { n: need });
  return (
    <div className="hr">
      <div className="hr-tools">
        <NativeSelect value={state} onChange={(e) => setState(e.target.value)} aria-label={t("hr.state")} className="w-60">
          {STATES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </NativeSelect>
        <Choice label={t("hr.length")} value={length} onChange={(v) => { setAt(from); setLength(v); }} options={LENGTHS.map((v) => ({ value: v, label: t("dash.days", { n: v }) }))} />
        <button type="button" className="hr-best" onClick={() => setAt(best)} disabled={from === best}>
          {t("hr.best")}
        </button>
      </div>
      <p className="hr-read" aria-live="polite">
        <b>{need}</b>
        <span>
          {text}
          <small>{span}</small>
        </span>
      </p>
      <div
        ref={ref}
        className="hr-year"
        role="slider"
        tabIndex={0}
        aria-label={t("hr.pick")}
        aria-valuemin={0}
        aria-valuemax={days.length - n}
        aria-valuenow={from}
        aria-valuetext={`${span}: ${need} ${text}`}
        onKeyDown={key}
        onPointerDown={(e) => {
          held.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          grab(e);
        }}
        onPointerMove={(e) => held.current && grab(e)}
        onPointerUp={() => (held.current = false)}
        onPointerCancel={() => (held.current = false)}
      >
        <svg width={width} height="86" aria-hidden focusable="false">
          <rect x={x(from)} width={x(n)} y="0" height="62" className="hr-window" />
          {days.map((d, i) => {
            const weekend = d.wd === 0 || d.wd === 6;
            return <line key={d.iso} x1={x(i + 0.5)} x2={x(i + 0.5)} y1={62} y2={d.name ? 10 : weekend ? 46 : 36} className={d.name ? "hr-holiday" : weekend ? "hr-weekend" : "hr-day"} strokeWidth={Math.max(0.7, (width / days.length) * (d.name ? 1 : 0.5))} />;
          })}
          {days.map((d, i) => (d.iso.endsWith("-01") && (width > 560 || Number(d.iso.slice(5, 7)) % 2 === 1) ? (
            <text key={d.iso} x={x(i)} y="80" className="vz-tick">
              {asDay(d.iso).toLocaleDateString(loc, { month: "short", timeZone: TZ })}
            </text>
          ) : null))}
          <path d={`M${x(from + n / 2) - 7} 0h14l-7 11Z`} className="hr-hand" />
        </svg>
      </div>
      <ol className="hr-days" aria-hidden>
        {range.map((d) => (
          <li key={d.iso} title={d.name} className={cx(d.name ? "hr-free" : d.wd === 0 || d.wd === 6 ? "hr-sat" : "hr-leave")}>
            <span>{asDay(d.iso).toLocaleDateString(loc, { weekday: "narrow", timeZone: TZ })}</span>
          </li>
        ))}
      </ol>
      <p className="hr-names">{range.filter((d) => d.name).map((d) => `${d.name} (${fmtDate(d.iso, locale, { year: undefined })})`).join(", ") || t("hr.none")}</p>
    </div>
  );
}
