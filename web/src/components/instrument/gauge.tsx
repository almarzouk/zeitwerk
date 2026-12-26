import { cn } from "@/lib/utils";
import { minuteOf } from "@/lib/clock";

/** A straight scale with a filled part. Past the full mark it turns red. */
export function Gauge({ value, max, label, className }: { value: number; max: number; label?: string; className?: string }) {
  const share = max > 0 ? value / max : 0;
  return (
    <span className={cn("ga", className)} {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      <i className={share > 1 ? "ga-over" : undefined} style={{ width: `${Math.min(1, share) * 100}%` }} />
    </span>
  );
}

/** Where a shift sits between midnight and midnight. Shifts past midnight continue on the left. */
export function ShiftLine({ from, to, color, open }: { from: string; to: string; color?: string; open?: boolean }) {
  const a = (minuteOf(Date.parse(from)) / 1440) * 100;
  const length = ((Date.parse(to) - Date.parse(from)) / 86_400_000) * 100;
  const style = (left: number, width: number) => ({ left: `${left}%`, width: `${width}%`, "--c": color || "var(--primary)" }) as React.CSSProperties;
  return (
    <span className="sl" aria-hidden>
      <i className={open ? "sl-open" : undefined} style={style(a, Math.min(length, 100 - a))} />
      {a + length > 100 && <i className={open ? "sl-open" : undefined} style={style(0, a + length - 100)} />}
    </span>
  );
}
