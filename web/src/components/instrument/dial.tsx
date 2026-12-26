"use client";

import { memo, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { cx } from "@/components/viz";

/** A dial for 24 hours: midnight on top, noon at the bottom, one hand. */

const C = 200;
const FACE = 118;
const RING = 127;
const REACH = 56;
const HUB = 63;

const spot = (minute: number, r: number) => {
  const a = (minute / 1440) * 2 * Math.PI - Math.PI / 2;
  return [Number((C + r * Math.cos(a)).toFixed(2)), Number((C + r * Math.sin(a)).toFixed(2))] as const;
};

export interface Arc {
  from: number;
  to: number;
  /** Where it really ends when the dial cuts it off at midnight. */
  until?: number;
  kind: "worked" | "planned" | "break" | "rest" | "short";
}

function arcPath(from: number, to: number, r: number) {
  const span = Math.min(1439.5, to - from);
  const [x1, y1] = spot(from, r);
  const [x2, y2] = spot(from + span, r);
  return `M${x1} ${y1}A${r} ${r} 0 ${span > 720 ? 1 : 0} 1 ${x2} ${y2}`;
}

const NUMERALS = [0, 3, 6, 9, 12, 15, 18, 21];

/** The numeral a hand lies on. It is left out, so that the hand does not strike it through. */
export function numeralUnder(minute: number): number | null {
  const h = Math.round(minute / 180) * 3;
  return Math.abs(minute - h * 60) < 27 ? h % 24 : null;
}

const Face = memo(function Face({ covered }: { covered: number | null }) {
  return (
    <>
      <circle cx={C} cy={C} r={FACE} className="dial-face" />
      {Array.from({ length: 96 }, (_, i) => {
        const hour = i % 4 === 0;
        const [x1, y1] = spot(i * 15, FACE - 4);
        const [x2, y2] = spot(i * 15, FACE - (i % 12 === 0 ? 15 : hour ? 11 : 7));
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} className={i % 12 === 0 ? "dial-major" : "dial-minor"} />;
      })}
      {NUMERALS.filter((h) => h !== covered).map((h) => {
        const [x, y] = spot(h * 60, FACE - 28);
        return (
          <text key={h} x={x} y={y} dy="0.35em" textAnchor="middle" className="dial-hour">
            {h}
          </text>
        );
      })}
    </>
  );
});

/** One tick for each quarter of an hour, as long as there are people on duty. */
const Crowd = memo(function Crowd({ worked, planned, max }: { worked: number[]; planned: number[]; max: number }) {
  return (
    <g>
      {worked.map((w, i) => {
        const p = planned[i] ?? 0;
        const at = i * 15 + 7.5;
        const [x0, y0] = spot(at, RING);
        const [bx, by] = spot(at, RING + 5);
        const mid = RING + (w ? 3 + (w / max) * (REACH - 3) : 0);
        const end = mid + (p ? 3 + (p / max) * (REACH - 3) : 0);
        const [x1, y1] = spot(at, mid);
        const [x2, y2] = spot(at, end);
        return (
          <g key={i}>
            {!w && !p && <line x1={x0} y1={y0} x2={bx} y2={by} className="dial-idle" />}
            {w > 0 && <line x1={x0} y1={y0} x2={x1} y2={y1} className="dial-worked" />}
            {p > 0 && <line x1={w ? x1 : x0} y1={w ? y1 : y0} x2={x2} y2={y2} className="dial-planned" />}
          </g>
        );
      })}
    </g>
  );
});

interface DialProps {
  /** Minutes since midnight the hand points at. */
  minute: number;
  onMinute?: (minute: number) => void;
  label: string;
  /** Read out instead of the bare number. */
  valueText?: string;
  crowd?: { worked: number[]; planned: number[]; max: number };
  arcs?: Arc[];
  /** A small mark for the current time while the hand is somewhere else. */
  now?: number | null;
  tone?: "field" | "paper";
  className?: string;
  children?: ReactNode;
}

export function Dial({ minute, onMinute, label, valueText, crowd, arcs, now, tone = "field", className, children }: DialProps) {
  const svg = useRef<SVGSVGElement>(null);
  const held = useRef(false);
  const read = (e: PointerEvent) => {
    const box = svg.current?.getBoundingClientRect();
    if (!box || !onMinute) return;
    const a = Math.atan2(e.clientY - box.top - box.height / 2, e.clientX - box.left - box.width / 2) + Math.PI / 2;
    const m = Math.round((((a / (2 * Math.PI)) * 1440 + 1440) % 1440) / 5) * 5;
    onMinute(m % 1440);
  };
  const grab = {
    onPointerDown: (e: PointerEvent) => {
      if (!onMinute || e.button !== 0) return;
      held.current = true;
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      read(e);
    },
    onPointerMove: (e: PointerEvent) => held.current && read(e),
    onPointerUp: () => (held.current = false),
    onPointerCancel: () => (held.current = false),
  };
  const key = (e: KeyboardEvent) => {
    const to = { ArrowRight: minute + 15, ArrowUp: minute + 15, ArrowLeft: minute - 15, ArrowDown: minute - 15, PageUp: minute + 60, PageDown: minute - 60, Home: 0, End: 1425 }[e.key];
    if (to === undefined || !onMinute) return;
    e.preventDefault();
    onMinute((to + 1440) % 1440);
  };
  const turn = `rotate(${(minute / 1440) * 360} ${C} ${C})`;
  const role = onMinute
    ? ({ role: "slider", tabIndex: 0, "aria-valuemin": 0, "aria-valuemax": 1439, "aria-valuenow": Math.round(minute), "aria-valuetext": valueText, onKeyDown: key } as const)
    : ({ role: "img" } as const);
  return (
    <div className={cx("dial", `dial-${tone}`, onMinute && "dial-live", className)} aria-label={onMinute ? label : valueText ? `${label}: ${valueText}` : label} {...role}>
      <svg ref={svg} viewBox={crowd ? "0 0 400 400" : "32 32 336 336"} aria-hidden focusable="false">
        <circle cx={C} cy={C} r={196} className="dial-catch" {...grab} />
        <Face covered={numeralUnder(minute)} />
        {crowd && <Crowd {...crowd} />}
        {arcs && (
          <g>
            <circle cx={C} cy={C} r={RING + 20} className="dial-track" />
            {arcs.map((a, i) => (a.to > a.from ? <path key={i} d={arcPath(a.from, a.to, RING + 20)} className={`dial-arc dial-arc-${a.kind}`} /> : null))}
          </g>
        )}
        {now !== null && now !== undefined && (
          <path d={`M${C - 7} ${crowd ? 2 : 34}h14l-7 13Z`} className="dial-now" transform={`rotate(${(now / 1440) * 360} ${C} ${C})`} />
        )}
        <g transform={turn} className="dial-hand">
          <circle cx={C} cy={C} r={HUB} className="dial-hub" />
          <path d={`M${C - 5} ${C - HUB}L${C - 1.8} ${crowd ? 8 : 34}H${C + 1.8}L${C + 5} ${C - HUB}Z`} />
          {onMinute && <rect x={C - 24} y={-2} width="48" height="78" rx="20" className="dial-grip" {...grab} />}
        </g>
      </svg>
      <div className={cx("dial-middle", !crowd && "dial-middle-near")}>{children}</div>
    </div>
  );
}
