"use client";

import { CheckCircle2, Circle } from "lucide-react";
import type { Schemas } from "@/lib/api/client";
import { fmtDateTime, hoursDec, num } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function MonthTimeline({ closing }: { closing: Schemas["MonthClosing"] }) {
  const { t, locale } = useI18n();
  const steps: { key: Key; at: string | null | undefined; done: boolean }[] = [
    { key: "month.step.open", at: null, done: true },
    { key: "month.step.confirmed", at: closing.confirmedAt, done: Boolean(closing.confirmedAt) },
    { key: "month.step.approved", at: closing.approvedAt, done: Boolean(closing.approvedAt) },
    { key: "month.step.locked", at: closing.lockedAt, done: Boolean(closing.lockedAt) },
  ];
  return (
    <ol className="space-y-3">
      {steps.map((s) => (
        <li key={s.key} className="flex items-start gap-3">
          {s.done ? <CheckCircle2 className="mt-0.5 size-5 text-primary" aria-hidden /> : <Circle className="mt-0.5 size-5 text-muted-foreground/50" aria-hidden />}
          <div>
            <p className={cn("text-sm", s.done ? "font-medium" : "text-muted-foreground")}>{t(s.key)}</p>
            {s.at && <p className="text-xs text-muted-foreground">{fmtDateTime(s.at, locale)}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function MonthTotals({ v }: { v: Schemas["MonthView"] }) {
  const { t, locale } = useI18n();
  const x = v.totals;
  const rows: [Key, string][] = [
    ["month.presenceDays", String(x.presenceDays)],
    ["month.vacationDays", num(x.vacationDays, locale, 1)],
    ["month.sickDays", num(x.sickDays, locale, 1)],
    ["month.nightHours", hoursDec(x.nightMinutes, locale)],
    ["month.sundayHours", hoursDec(x.sundayMinutes, locale)],
    ["month.holidayHours", hoursDec(x.holidayMinutes, locale)],
  ];
  return (
    <dl className="space-y-2">
      {rows.map(([k, val]) => (
        <div key={k} className="flex justify-between gap-4">
          <dt className="text-sm text-muted-foreground">{t(k)}</dt>
          <dd className="tabular text-sm font-bold">{val}</dd>
        </div>
      ))}
    </dl>
  );
}

