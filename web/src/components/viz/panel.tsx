'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { cx, useNow } from './core';
import { useI18n } from '@/lib/i18n';

export interface Option<T extends string> {
  value: T;
  label: string;
  count?: number;
}

/** A row of choices, one of which is on. */
export function Choice<T extends string>({ label, options, value, onChange }: { label: string; options: readonly Option<T>[]; value: T; onChange: (value: T) => void }) {
  return (
    <div className="vz-choice" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
          {o.count !== undefined && <small>{o.count}</small>}
        </button>
      ))}
    </div>
  );
}

interface PanelProps {
  title: string;
  /** What the reader should take from it, or what is counted. */
  note?: ReactNode;
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
  /** The same data as a table. Every chart gets one. */
  table?: { head: string[]; rows: (string | number)[][] };
}

export function Panel({ title, note, aside, className, children, table }: PanelProps) {
  const { t } = useI18n();
  const id = useId();
  const [asTable, setAsTable] = useState(false);
  return (
    <section className={cx('vz-panel', className)} aria-labelledby={id}>
      <header>
        <div>
          <h2 id={id}>{title}</h2>
          {note && <p>{note}</p>}
        </div>
        <div className="vz-panel-side">
          {aside}
          {table && (
            <button type="button" className="vz-swap" aria-pressed={asTable} onClick={() => setAsTable(!asTable)}>
              {asTable ? t('viz.chart') : t('viz.table')}
            </button>
          )}
        </div>
      </header>
      {table && asTable ? (
        <div className="vz-table" tabIndex={0} role="region" aria-labelledby={id}>
          <table>
            <thead>
              <tr>
                {table.head.map((h) => (
                  <th key={h} scope="col">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td key={j}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        children
      )}
    </section>
  );
}

/** States how fresh the figures are and fetches them again on demand. */
export function Live({ updatedAt, busy, onRefresh, ago, refresh }: { updatedAt: number; busy: boolean; onRefresh: () => void; ago: (seconds: number) => string; refresh: string }) {
  const now = useNow(5000);
  const seconds = now === null || !updatedAt ? 0 : Math.max(0, Math.round((now - updatedAt) / 1000));
  return (
    <button type="button" className={cx('vz-live', busy && 'vz-on')} onClick={onRefresh} title={refresh}>
      <i aria-hidden />
      <span>{ago(seconds)}</span>
      <span className="vz-sr">{refresh}</span>
    </button>
  );
}

/** Side sheet for the records behind a figure. On phones it comes up from the bottom. */
export function Sheet({ open, onClose, title, note, close, children, footer }: { open: boolean; onClose: () => void; title: string; note?: ReactNode; close: string; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog ref={ref} className="vz-sheet" aria-labelledby={id} onClose={onClose} onClick={(e) => e.target === e.currentTarget && onClose()}>
      {open && (
        <div>
          <header>
            <div>
              <h2 id={id}>{title}</h2>
              {note && <p>{note}</p>}
            </div>
            <button type="button" onClick={onClose} aria-label={close}>
              <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden>
                <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>
          </header>
          <div className="vz-sheet-body">{children}</div>
          {footer && <footer>{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}
