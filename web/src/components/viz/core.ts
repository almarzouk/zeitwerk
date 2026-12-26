import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

/** Round tick values that enclose [min, max] and always contain zero. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  const lo = Math.min(0, min);
  const hi = Math.max(0, max);
  const span = hi - lo || 1;
  const raw = span / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * power >= raw) ?? 10) * power;
  const out: number[] = [];
  for (let i = Math.floor(lo / step + 1e-9); i <= Math.ceil(hi / step - 1e-9); i++) out.push(Number((i * step).toPrecision(12)));
  return out.length > 1 ? out : [0, step];
}

/** Whole numbers only, for counts of people, orders and the like. */
export function countTicks(min: number, max: number, count = 4): number[] {
  const ticks = niceTicks(min, max, count).filter(Number.isInteger);
  return ticks.length > 1 ? ticks : [0, Math.max(1, Math.ceil(max))];
}

export function useWidth<T extends HTMLElement>(fallback = 640) {
  const [width, setWidth] = useState(fallback);
  const ref = useCallback((el: T | null) => {
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.round(entry.contentRect.width);
      if (next > 0) setWidth(next);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Counts from the value shown before to the new one. Shows the final value at once when motion is off. */
export function useCountUp(value: number, ms = 650): number {
  const [shown, setShown] = useState(value);
  const from = useRef(0);
  useEffect(() => {
    let frame = 0;
    const start = performance.now();
    const origin = from.current;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const step = (now: number) => {
      const p = still ? 1 : Math.min(1, Math.max(0, (now - start) / ms));
      const next = p === 1 ? value : origin + (value - origin) * (1 - (1 - p) ** 3);
      setShown(Number.isInteger(value) ? Math.round(next) : next);
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      from.current = value;
    };
  }, [value, ms]);
  return shown;
}

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());
function subscribe(fn: () => void) {
  listeners.add(fn);
  window.addEventListener('popstate', fn);
  return () => {
    listeners.delete(fn);
    window.removeEventListener('popstate', fn);
  };
}

/** A filter that lives in the address, so a view can be bookmarked and shared. `options` limits what is accepted. */
export function useUrlState<T extends string>(key: string, initial: T, options?: readonly T[]) {
  const raw = useSyncExternalStore(
    subscribe,
    () => new URLSearchParams(window.location.search).get(key),
    () => null,
  );
  const value = raw !== null && (!options || options.includes(raw as T)) ? (raw as T) : initial;
  const set = useCallback(
    (next: T) => {
      const url = new URL(window.location.href);
      if (next === initial) url.searchParams.delete(key);
      else url.searchParams.set(key, next);
      window.history.replaceState(window.history.state, '', url);
      notify();
    },
    [key, initial],
  );
  return [value, set] as const;
}

/** Current time that moves on, for "now" lines and "updated … ago". Null while rendering on the server. */
export function useNow(everyMs = 15000): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, everyMs);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [everyMs]);
  return now;
}

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');
