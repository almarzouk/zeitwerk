"use client";

import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { cx } from "@/components/viz";

const C = 200;
const at = (turn: number, r: number) => {
  const a = turn * 2 * Math.PI - Math.PI / 2;
  return [Number((C + r * Math.cos(a)).toFixed(2)), Number((C + r * Math.sin(a)).toFixed(2))] as const;
};

export interface MonthMark {
  value: number;
  /** exported: hours are known; locked: ready, no export yet; open: nothing yet */
  state: "exported" | "locked" | "open";
}

const PER = 14;

/** A year on a dial: twelve fields, the ticks of a field grow with its value. The hand stands on one month. */
export function YearDial({ months, names, month, onMonth, label, valueText, children }: { months: MonthMark[]; names: string[]; month: number; onMonth: (month: number) => void; label: string; valueText: string; children?: ReactNode }) {
  const svg = useRef<SVGSVGElement>(null);
  const held = useRef(false);
  const max = Math.max(1, ...months.map((m) => m.value));
  const read = (e: PointerEvent) => {
    const box = svg.current!.getBoundingClientRect();
    const a = Math.atan2(e.clientY - box.top - box.height / 2, e.clientX - box.left - box.width / 2) / (2 * Math.PI) + 0.25;
    const m = Math.floor(((a + 1) % 1) * 12) + 1;
    if (m !== month) onMonth(m);
  };
  const grab = {
    onPointerDown: (e: PointerEvent) => {
      if (e.button !== 0) return;
      held.current = true;
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      read(e);
    },
    onPointerMove: (e: PointerEvent) => held.current && read(e),
    onPointerUp: () => (held.current = false),
    onPointerCancel: () => (held.current = false),
  };
  const key = (e: KeyboardEvent) => {
    const to = { ArrowRight: month + 1, ArrowUp: month + 1, ArrowLeft: month - 1, ArrowDown: month - 1, Home: 1, End: 12 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    onMonth(((to + 11) % 12) + 1);
  };
  const [fx, fy] = at((month - 0.5) / 12, 91);
  return (
    <div className="dial dial-field dial-live" role="slider" tabIndex={0} aria-label={label} aria-valuemin={1} aria-valuemax={12} aria-valuenow={month} aria-valuetext={valueText} onKeyDown={key}>
      <svg ref={svg} viewBox="0 0 400 400" aria-hidden focusable="false">
        <circle cx={C} cy={C} r="196" className="dial-catch" {...grab} />
        <circle cx={C} cy={C} r="118" className="dial-face" />
        {months.map((m, i) => (
          <g key={i} className={cx("yd-month", i + 1 === month && "yd-on")}>
            {Array.from({ length: PER }, (_, k) => {
              const turn = (i + (k + 1.5) / (PER + 2)) / 12;
              const long = m.state === "exported" ? 4 + (m.value / max) * 56 : m.state === "locked" ? 14 : 5;
              const [x1, y1] = at(turn, 127);
              const [x2, y2] = at(turn, 127 + long);
              return <line key={k} x1={x1} y1={y1} x2={x2} y2={y2} className={m.state === "exported" ? "yd-full" : m.state === "locked" ? "yd-locked" : "dial-idle"} />;
            })}
            {(() => {
              const [x1, y1] = at(i / 12, 114);
              const [x2, y2] = at(i / 12, 103);
              const [tx, ty] = at((i + 0.5) / 12, 90);
              return (
                <>
                  <line x1={x1} y1={y1} x2={x2} y2={y2} className="dial-major" />
                  {i + 1 !== month && (
                    <text x={tx} y={ty} dy="0.35em" textAnchor="middle" className="dial-hour yd-name">
                      {names[i]}
                    </text>
                  )}
                </>
              );
            })()}
          </g>
        ))}
        <g className="dial-hand yd-hand" style={{ rotate: `${((month - 0.5) / 12) * 360}deg` }}>
          <circle cx={C} cy={C} r="66" className="dial-hub" />
          <path d={`M${C - 5} ${C - 66}L${C - 1.8} 8H${C + 1.8}L${C + 5} ${C - 66}Z`} />
          <rect x={C - 24} y="-2" width="48" height="78" rx="20" className="dial-grip" {...grab} />
        </g>
        <g className="yd-flag">
          <rect x={fx - 23} y={fy - 13} width="46" height="26" rx="7" />
          <text x={fx} y={fy} dy="0.35em" textAnchor="middle" className="dial-hour yd-name">
            {names[month - 1]}
          </text>
        </g>
      </svg>
      <div className="dial-middle">{children}</div>
    </div>
  );
}

/** One tick for each seat of a plan. Without a limit the ring stays open. */
export function SeatDial({ on, of, children }: { on: number; of: number | null; children?: ReactNode }) {
  const n = of ?? Math.max(60, Math.ceil(on / 20) * 20 + 20);
  const slots = Math.max(n, of !== null ? on : 0);
  const end = Math.min(on, slots) / slots;
  return (
    <span className="dial dial-field sd" aria-hidden>
      <svg viewBox="40 40 320 320" focusable="false">
        <circle cx={C} cy={C} r="104" className="dial-face" />
        {Array.from({ length: slots }, (_, i) => {
          const lit = i < on;
          const [x1, y1] = at((i + 0.5) / slots, 114);
          const [x2, y2] = at((i + 0.5) / slots, lit ? 152 : of === null ? 117 : 126);
          return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={Math.min(9, (2 * Math.PI * 114) / slots / 1.9)} className={cx("sd-tick", lit && "sd-on", of !== null && i >= of && "sd-over")} />;
        })}
        <g className="dial-hand yd-hand" style={{ rotate: `${end * 360}deg` }}>
          <path d={`M${C - 5} ${C - 74}L${C - 1.8} 48H${C + 1.8}L${C + 5} ${C - 74}Z`} />
          <circle cx={C} cy={C} r="74" className="dial-hub" />
        </g>
      </svg>
      <span className="dial-middle dial-middle-near">{children}</span>
    </span>
  );
}
