"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { clock } from "@/lib/clock";
import { hm } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";

const SPAN = 48 * 60; // Saturday noon to Monday noon
const LONG = 8 * 60;
const overlap = (a: number, b: number, c: number, d: number) => Math.max(0, Math.min(b, d) - Math.max(a, c));
const pct = (m: number) => `${(m / SPAN) * 100}%`;

/** Eight hours of work, moved through a weekend: what counts as night, what counts as Sunday. */
export function NightShift() {
  const { t } = useI18n();
  const [from, setFrom] = useState(9 * 60);
  const held = useRef<number | null>(null);
  const to = from + LONG;
  // 0 is Saturday 12:00; night runs from 23:00 to 06:00
  const night = overlap(from, to, 660, 1080) + overlap(from, to, 2100, 2520);
  const sunday = overlap(from, to, 720, 2160);
  const put = (m: number) => setFrom(Math.min(SPAN - LONG, Math.max(0, Math.round(m / 15) * 15)));
  const minutes = (e: PointerEvent) => {
    const b = e.currentTarget.getBoundingClientRect();
    return ((e.clientX - b.left) / b.width) * SPAN;
  };
  const key = (e: KeyboardEvent) => {
    const step = { ArrowRight: 15, ArrowUp: 15, ArrowLeft: -15, ArrowDown: -15, PageUp: 60, PageDown: -60 }[e.key];
    if (!step) return;
    e.preventDefault();
    put(from + step);
  };
  const say = (m: number) => `${t(m < 720 ? "ns.sat" : m < 2160 ? "ns.sun" : "ns.mon")} ${clock((m + 720) % 1440)}`;
  const rows: [Key, number, string][] = [
    ["ns.base", LONG, "var(--viz-1)"],
    ["ns.night", night, "var(--viz-5)"],
    ["ns.sunday", sunday, "var(--viz-4)"],
  ];
  return (
    <div className="ns">
      <div
        className="ns-track"
        role="slider"
        tabIndex={0}
        aria-label={t("ns.pick")}
        aria-valuemin={0}
        aria-valuemax={SPAN - LONG}
        aria-valuenow={from}
        aria-valuetext={`${say(from)} – ${say(to)}`}
        onKeyDown={key}
        onPointerDown={(e) => {
          const m = minutes(e);
          held.current = m >= from && m <= to ? m - from : LONG / 2;
          e.currentTarget.setPointerCapture(e.pointerId);
          put(m - held.current);
        }}
        onPointerMove={(e) => held.current !== null && put(minutes(e) - held.current)}
        onPointerUp={() => (held.current = null)}
        onPointerCancel={() => (held.current = null)}
      >
        <i className="ns-sunday" style={{ left: pct(720), width: pct(1440) }} />
        <i className="ns-night" style={{ left: pct(660), width: pct(420) }} />
        <i className="ns-night" style={{ left: pct(2100), width: pct(420) }} />
        <span className="ns-label" style={{ left: 0 }}>{t("ns.sat")}</span>
        <span className="ns-label" style={{ left: pct(720) }}>{t("ns.sun")}</span>
        <span className="ns-label" style={{ left: pct(2160) }}>{t("ns.mon")}</span>
        <span className="ns-shift" style={{ left: pct(from), width: pct(LONG) }} />
      </div>
      <p className="ns-when">
        <b>{say(from)}</b> – <b>{say(to)}</b>
      </p>
      <dl className="ns-rows">
        {rows.map(([k, m, color]) => (
          <div key={k}>
            <dt>{t(k)}</dt>
            <dd>{hm(m)}</dd>
            <span aria-hidden>
              <i style={{ width: `${(m / LONG) * 100}%`, background: color }} />
            </span>
          </div>
        ))}
      </dl>
    </div>
  );
}
