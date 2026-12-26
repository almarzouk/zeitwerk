'use client';

import { cx } from './core';

export interface Part {
  key: string;
  label: string;
  value: number;
  color?: string;
  /** Second line under the label. */
  note?: string;
}

/** Ranked horizontal bars. Every row is a button when `onPick` is given. */
export function RankBars({ parts, format, picked, onPick, max }: { parts: Part[]; format: (v: number) => string; picked?: string | null; onPick?: (key: string) => void; max?: number }) {
  const top = max ?? Math.max(1, ...parts.map((p) => Math.abs(p.value)));
  return (
    <ul className="vz-rank">
      {parts.map((p) => {
        const row = (
          <>
            <span className="vz-rank-name">
              {p.label}
              {p.note && <small>{p.note}</small>}
            </span>
            <b>{format(p.value)}</b>
            <span className="vz-rank-track" aria-hidden>
              <i style={{ width: `${Math.max(p.value ? 1.5 : 0, (Math.abs(p.value) / top) * 100)}%`, background: p.color ?? 'var(--viz-1)' }} />
            </span>
          </>
        );
        return (
          <li key={p.key} className={cx(picked && picked !== p.key && 'vz-off')}>
            {onPick ? (
              <button type="button" aria-pressed={picked === undefined ? undefined : picked === p.key} onClick={() => onPick(p.key)}>
                {row}
              </button>
            ) : (
              <div>{row}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** One whole split into parts, with a legend that doubles as a filter. */
export function Split({ parts, format, picked, onPick, label, legend = true }: { parts: Part[]; format: (v: number) => string; picked?: string | null; onPick?: (key: string) => void; label: string; legend?: boolean }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  const shown = parts.filter((p) => p.value > 0);
  return (
    <div className="vz-split">
      <div role="img" aria-label={`${label}: ${shown.map((p) => `${p.label} ${format(p.value)}`).join(', ')}`} className="vz-split-bar">
        {shown.map((p, i) => (
          <i key={p.key} style={{ flexGrow: p.value / total, background: p.color ?? `var(--viz-${(i % 6) + 1})` }} className={cx(picked && picked !== p.key && 'vz-off')} />
        ))}
      </div>
      {legend && (
        <ul>
          {parts.map((p, i) => {
            const body = (
              <>
                <i style={{ background: p.color ?? `var(--viz-${(i % 6) + 1})` }} aria-hidden />
                <span>{p.label}</span>
                <b>{format(p.value)}</b>
                <small>{Math.round((p.value / total) * 100)} %</small>
              </>
            );
            return (
              <li key={p.key} className={cx(picked && picked !== p.key && 'vz-off')}>
                {onPick ? (
                  <button type="button" aria-pressed={picked === p.key} onClick={() => onPick(p.key)}>
                    {body}
                  </button>
                ) : (
                  <div>{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
