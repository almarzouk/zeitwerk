"use client";

import Link from "next/link";
import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { cx, Live, useCountUp, useNow, useWidth } from "@/components/viz";
import type { ApiError } from "@/lib/api/client";
import { minuteOf } from "@/lib/clock";
import { hoursDec, num } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

/** The greeting that fits the time of day. People are called by their first name, offices by their whole one. */
export function useGreeting(): string {
  const { t } = useI18n();
  const { me, role } = useSession();
  const now = useNow(60_000);
  const hour = now === null ? 12 : minuteOf(now) / 60;
  const name = role === "payroll" ? me.user.displayName.replace(/ \(.*\)$/, "") : me.user.displayName.split(" ")[0];
  return t(hour < 11 ? "today.greeting.morning" : hour < 18 ? "today.greeting.day" : "today.greeting.evening", { name });
}

/** How old the figures are. A press loads them again. */
export function Freshness({ queries }: { queries: { dataUpdatedAt: number; isFetching: boolean; refetch: () => unknown }[] }) {
  const { t } = useI18n();
  const updatedAt = Math.max(...queries.map((q) => q.dataUpdatedAt));
  const busy = queries.some((q) => q.isFetching);
  return (
    <Live
      updatedAt={updatedAt}
      busy={busy}
      onRefresh={() => queries.forEach((q) => void q.refetch())}
      refresh={t("viz.refresh")}
      ago={(s) => (!updatedAt ? t(busy ? "state.loading" : "viz.refresh") : s < 10 ? t("viz.justNow") : s < 90 ? t("viz.secondsAgo", { n: s }) : t("viz.minutesAgo", { n: Math.round(s / 60) }))}
    />
  );
}

/** Loads everything again that failed. */
export const reload = (queries: { isError: boolean; refetch: () => unknown }[]) => queries.forEach((q) => q.isError && void q.refetch());

/** The inside of a panel: quiet bars while its data loads, one line with a way out when it fails. */
export function Loaded<T>({ q, children }: { q: UseQueryResult<T, ApiError>; children: (data: T) => ReactNode }) {
  const { t } = useI18n();
  if (q.data !== undefined) return <>{children(q.data)}</>;
  if (q.isError)
    return (
      <p role="alert" className="text-sm">
        {t("state.panelError")}{" "}
        <button type="button" className="font-semibold text-primary underline underline-offset-4" onClick={() => void q.refetch()}>
          {t("state.retry")}
        </button>
      </p>
    );
  return (
    <div className="ld-wait" aria-busy="true">
      <i /><i /><i /><i />
    </div>
  );
}

/** One tick for each unit of a whole; the counted ones stand tall. */
export function Ticks({ on, of, lamp }: { on: number; of: number; lamp?: boolean }) {
  const n = Math.min(48, Math.max(1, Math.round(of)));
  const lit = of > 48 ? Math.round((on / of) * 48) : on;
  return (
    <span className={cx("rd-ticks", lamp && "rd-lamp")} aria-hidden>
      {Array.from({ length: n }, (_, i) => (
        <i key={i} className={i < lit ? "on" : undefined} />
      ))}
    </span>
  );
}

/** A key figure on the scale. With `href` it leads to the list behind it. */
/** One figure of the row under the instrument. Null means unknown and shows a dash, never a zero. */
export function Reading({ label, value, format = String, unit, hint, href, ticks, children }: { label: string; value: number | null; format?: (v: number) => string; unit?: string; hint?: ReactNode; href?: string; ticks?: ReactNode; children?: ReactNode }) {
  const shown = useCountUp(value ?? 0);
  const body = (
    <>
      <span className="rd-label">{label}</span>
      <span className="rd-value">
        {value === null ? "–" : format(shown)}
        {value !== null && unit && <small>{unit}</small>}
      </span>
      {value !== null && ticks}
      {value !== null && hint && <span className="rd-hint">{hint}</span>}
      {children}
    </>
  );
  return href ? (
    <Link href={href} className="rd">
      {body}
    </Link>
  ) : (
    <div className="rd">{body}</div>
  );
}

export interface Balance {
  id: string;
  name: string;
  team: string;
  minutes: number;
}

/** Everybody's time account on one ruler. A pointer splits the crowd and reads out who lies beyond it. */
export function BalanceScale({ people, onPick }: { people: Balance[]; onPick?: (id: string) => void }) {
  const { t, locale } = useI18n();
  const [ref, width] = useWidth<HTMLDivElement>(640);
  const [mark, setMark] = useState(20);
  const [tip, setTip] = useState<{ x: number; y: number; p: Balance } | null>(null);
  const held = useRef(false);
  const plot = useMemo(() => {
    const hours = people.map((p) => p.minutes / 60);
    const lo = Math.floor(Math.min(-10, ...hours) / 10) * 10;
    const hi = Math.ceil(Math.max(20, ...hours) / 10) * 10;
    const inner = width - 24;
    const x = (h: number) => 12 + ((h - lo) / (hi - lo)) * inner;
    const size = width < 480 ? 11 : 13;
    const columns = new Map<number, number>();
    const dots = [...people]
      .sort((a, b) => a.minutes - b.minutes)
      .map((p) => {
        const col = Math.round(x(p.minutes / 60) / (size + 2));
        const k = columns.get(col) ?? 0;
        columns.set(col, k + 1);
        return { p, x: col * (size + 2), k };
      });
    const tall = Math.max(4, ...columns.values());
    return { lo, hi, x, size, dots, height: tall * (size + 2) + 10, inner };
  }, [people, width]);
  const beyond = people.filter((p) => (mark >= 0 ? p.minutes / 60 >= mark : p.minutes / 60 <= mark));
  const sum = beyond.reduce((s, p) => s + p.minutes, 0);
  const read = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const h = plot.lo + ((e.clientX - box.left - 12) / plot.inner) * (plot.hi - plot.lo);
    setMark(Math.round(Math.min(plot.hi, Math.max(plot.lo, h))));
  };
  const key = (e: KeyboardEvent) => {
    const to = { ArrowRight: mark + 1, ArrowUp: mark + 1, ArrowLeft: mark - 1, ArrowDown: mark - 1, PageUp: mark + 10, PageDown: mark - 10, Home: plot.lo, End: plot.hi }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setMark(Math.min(plot.hi, Math.max(plot.lo, to)));
  };
  const steps = Array.from({ length: plot.hi - plot.lo + 1 }, (_, i) => plot.lo + i);
  const labelEvery = (plot.hi - plot.lo) / 10 > width / 64 ? 20 : 10;
  const text = t(mark >= 0 ? "scale.above" : "scale.below", { n: beyond.length, h: `${mark > 0 ? "+" : ""}${num(mark, locale)}`, sum: hoursDec(Math.abs(sum), locale, 0) });
  return (
    <div className="bs" ref={ref}>
      <p className="bs-read">
        <b>{beyond.length}</b> {text}
      </p>
      <div className="bs-plot" style={{ height: plot.height }} onPointerLeave={() => setTip(null)} aria-hidden>
        {plot.dots.map(({ p, x, k }) => {
          const on = mark >= 0 ? p.minutes / 60 >= mark : p.minutes / 60 <= mark;
          return (
            <i
              key={p.id}
              className={cx("bs-dot", on && "on")}
              style={{ left: x - plot.size / 2, bottom: 4 + k * (plot.size + 2), width: plot.size, height: plot.size }}
              onPointerEnter={() => setTip({ x, y: plot.height - 4 - (k + 1) * (plot.size + 2), p })}
              onClick={() => onPick?.(p.id)}
            />
          );
        })}
        <i className="bs-hand" style={{ left: plot.x(mark) }} />
        {tip && (
          <div className={cx("vz-tip", "bs-tip")} style={{ left: Math.min(width - 90, Math.max(90, tip.x)), top: tip.y - 8 }}>
            <b>{tip.p.name}</b>
            <p>{tip.p.team}</p>
            <b>
              {tip.p.minutes > 0 ? "+" : ""}
              {hoursDec(tip.p.minutes, locale)} {t("unit.hours")}
            </b>
          </div>
        )}
      </div>
      <div
        className="bs-ruler"
        role="slider"
        tabIndex={0}
        aria-label={t("scale.pointer")}
        aria-valuemin={plot.lo}
        aria-valuemax={plot.hi}
        aria-valuenow={mark}
        aria-valuetext={`${beyond.length} ${text}`}
        onKeyDown={key}
        onPointerDown={(e) => {
          held.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          read(e);
        }}
        onPointerMove={(e) => held.current && read(e)}
        onPointerUp={() => (held.current = false)}
        onPointerCancel={() => (held.current = false)}
      >
        <svg width={width} height="44" aria-hidden focusable="false">
          {steps.map((h) => (
            <line key={h} x1={plot.x(h)} x2={plot.x(h)} y1="1" y2={h % 10 === 0 ? 14 : h % 5 === 0 ? 10 : 6} className={h % 10 === 0 ? "bs-major" : "bs-minor"} />
          ))}
          <line x1={plot.x(plot.lo)} x2={plot.x(plot.hi)} y1="1" y2="1" className="bs-major" />
          {steps
            .filter((h) => h % labelEvery === 0 && Math.abs(plot.x(h) - plot.x(mark)) > 40)
            .map((h) => (
              <text key={h} x={plot.x(h)} y="28" textAnchor="middle" className={cx("vz-tick", h === 0 && "bs-zero")}>
                {h > 0 ? `+${h}` : num(h, locale)}
              </text>
            ))}
          <g className="bs-grip" transform={`translate(${Math.min(width - 24, Math.max(24, plot.x(mark))) - 24} 0)`}>
            <path d={`M${plot.x(mark) - Math.min(width - 24, Math.max(24, plot.x(mark))) + 24} 2l7 11h-14Z`} />
            <rect y="11" width="48" height="25" rx="7" />
            <text x="24" y="28" textAnchor="middle">
              {mark > 0 ? `+${mark}` : num(mark, locale)}
            </text>
          </g>
        </svg>
      </div>
    </div>
  );
}
