"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { numeralUnder } from "@/components/instrument/dial";
import { cx } from "@/components/viz";
import { clock } from "@/lib/clock";
import { hm } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";

const DAY = 1440;
const C = 300;
const R = 192;
const spot = (minute: number, r: number) => {
  const a = (minute / DAY) * 2 * Math.PI - Math.PI / 2;
  return [Number((C + r * Math.cos(a)).toFixed(2)), Number((C + r * Math.sin(a)).toFixed(2))] as const;
};
const arc = (from: number, to: number, r: number) => {
  const span = Math.min(DAY - 0.5, to - from);
  const [x1, y1] = spot(from, r);
  const [x2, y2] = spot(from + span, r);
  return `M${x1} ${y1}A${r} ${r} 0 ${span > 720 ? 1 : 0} 1 ${x2} ${y2}`;
};

/** The rules of the Arbeitszeitgesetz for one shift: § 4 breaks, § 3 length of the day, § 5 rest. */
export function judge(start: number, end: number, next: number) {
  const present = end - start;
  const need = present <= 360 ? 0 : present <= 570 ? 30 : 45;
  const work = present - need;
  return { need, work, rest: next - end, tooLong: work > 600, long: work > 480, short: next - end < 660 };
}

type Handle = "start" | "end" | "next";

/** One shift and the beginning of the next one on a 24 hour dial. All three hands can be dragged. */
export function LegalDial({ initial = { start: 810, end: 1320, next: 1800 } }: { initial?: Record<Handle, number> }) {
  const { t } = useI18n();
  const [v, setV] = useState(initial);
  const box = useRef<HTMLDivElement>(null);
  const held = useRef<Handle | null>(null);
  const j = judge(v.start, v.end, v.next);

  const put = (h: Handle, to: number) => {
    const lo = { start: v.next - DAY, end: v.start + 60, next: v.end + 30 }[h];
    const hi = { start: v.end - 60, end: v.next - 30, next: v.start + DAY }[h];
    let n = { ...v, [h]: Math.min(hi, Math.max(lo, to)) };
    // keep the first shift within one day so that the numbers stay small
    if (n.start < 0) n = { start: n.start + DAY, end: n.end + DAY, next: n.next + DAY };
    if (n.start >= DAY) n = { start: n.start - DAY, end: n.end - DAY, next: n.next - DAY };
    setV(n);
  };
  const drag = (h: Handle, e: PointerEvent) => {
    const b = box.current!.getBoundingClientRect();
    const a = Math.atan2(e.clientY - b.top - b.height / 2, e.clientX - b.left - b.width / 2) / (2 * Math.PI) + 0.25;
    const raw = Math.round((((a + 1) % 1) * DAY) / 15) * 15;
    // the same clock time closest to where the hand stands
    put(h, raw + Math.round((v[h] - raw) / DAY) * DAY);
  };
  const key = (h: Handle, e: KeyboardEvent) => {
    const step = { ArrowRight: 15, ArrowUp: 15, ArrowLeft: -15, ArrowDown: -15, PageUp: 60, PageDown: -60 }[e.key];
    if (!step) return;
    e.preventDefault();
    put(h, v[h] + step);
  };
  const covered = Object.values(v).map((m) => numeralUnder(((m % DAY) + DAY) % DAY));
  const breakAt = v.start + Math.min(330, Math.round((v.end - v.start) / 2));
  const handles: [Handle, Key][] = [
    ["start", "ld.start"],
    ["end", "ld.end"],
    ["next", "ld.next"],
  ];
  const rules: { key: Key; law: string; text: string; bad: boolean }[] = [
    { key: "ld.break", law: "§ 4", text: j.need ? t("ld.breakNeed", { n: j.need }) : t("ld.breakNone"), bad: false },
    { key: "ld.day", law: "§ 3", text: t(j.tooLong ? "ld.dayBad" : j.long ? "ld.dayLong" : "ld.dayOk", { h: hm(j.work) }), bad: j.tooLong },
    { key: "ld.rest", law: "§ 5", text: t(j.short ? "ld.restBad" : "ld.restOk", { h: hm(j.rest) }), bad: j.short },
  ];
  return (
    <div className="ld">
      <div className="ld-dial" ref={box}>
        <svg viewBox="0 0 600 600" aria-hidden focusable="false">
          <circle cx={C} cy={C} r="164" className="dial-face" />
          {Array.from({ length: 96 }, (_, i) => {
            const [x1, y1] = spot(i * 15, 159);
            const [x2, y2] = spot(i * 15, i % 12 === 0 ? 142 : i % 4 === 0 ? 148 : 153);
            return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} className={i % 12 === 0 ? "dial-major" : "dial-minor"} />;
          })}
          {[0, 3, 6, 9, 12, 15, 18, 21].filter((h) => !covered.includes(h)).map((h) => {
            const [x, y] = spot(h * 60, 124);
            return (
              <text key={h} x={x} y={y} dy="0.35em" textAnchor="middle" className="dial-hour">
                {h}
              </text>
            );
          })}
          <circle cx={C} cy={C} r={R} className="ld-track" />
          <path d={arc(v.end, j.short ? v.next : v.end + 660, R)} className={j.short ? "ld-short" : "ld-rest"} />
          <path d={arc(v.start, v.end, R)} className={cx("ld-work", j.tooLong && "ld-over")} />
          {j.need > 0 && <path d={arc(breakAt - j.need / 2, breakAt + j.need / 2, R)} className="ld-break" />}
          {j.tooLong && <path d={arc(v.start + 600 + j.need, v.end, R)} className="ld-excess" />}
          {handles.map(([h]) => (
            <path key={h} d={`M${C - 5} ${C - 88}L${C - 2} ${C - R - 22}h4L${C + 5} ${C - 88}Z`} transform={`rotate(${(v[h] / DAY) * 360} ${C} ${C})`} className="ld-hand" />
          ))}
          <circle cx={C} cy={C} r="88" className="ld-hub" />
        </svg>
        <div className="ld-middle">
          <b>{hm(j.work)}</b>
          <span>{t("ld.work")}</span>
        </div>
        {handles.map(([h, label]) => {
          const [x, y] = spot(v[h], 246);
          return (
            <button
              key={h}
              type="button"
              role="slider"
              aria-label={t(label)}
              aria-valuemin={0}
              aria-valuemax={DAY - 15}
              aria-valuenow={((v[h] % DAY) + DAY) % DAY}
              aria-valuetext={t("week.clock", { t: clock(((v[h] % DAY) + DAY) % DAY) })}
              className="ld-grip"
              style={{ left: `${(x / 600) * 100}%`, top: `${(y / 600) * 100}%` }}
              onKeyDown={(e) => key(h, e)}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                held.current = h;
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => held.current === h && drag(h, e)}
              onPointerUp={() => (held.current = null)}
              onPointerCancel={() => (held.current = null)}
            >
              <span>{t(label)}</span>
              <b>{clock(((v[h] % DAY) + DAY) % DAY)}</b>
            </button>
          );
        })}
      </div>
      <ul className="ld-rules" aria-live="polite">
        {rules.map((r) => (
          <li key={r.key} className={cx(r.bad && "ld-bad")}>
            <span>
              <i aria-hidden /> {t(r.key)} <small>{r.law}</small>
            </span>
            <b>{r.text}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}
