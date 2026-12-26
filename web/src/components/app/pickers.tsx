"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addDays, fmtDate, isoWeek, monthName, shiftMonth } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

export function MonthPicker({
  year,
  month,
  onChange,
}: {
  year: number;
  month: number;
  onChange: (v: { year: number; month: number }) => void;
}) {
  const { t, locale } = useI18n();
  return (
    <div className="inline-flex h-10 items-center gap-0.5 rounded-lg border border-input bg-background px-0.5">
      <Button variant="ghost" size="sm" onClick={() => onChange(shiftMonth(year, month, -1))} aria-label={t("common.prev")}>
        <ChevronLeft />
      </Button>
      <span className="min-w-36 text-center text-sm font-semibold capitalize" aria-live="polite">
        {monthName(year, month, locale)}
      </span>
      <Button variant="ghost" size="sm" onClick={() => onChange(shiftMonth(year, month, 1))} aria-label={t("common.next")}>
        <ChevronRight />
      </Button>
    </div>
  );
}

export function WeekPicker({ start, onChange }: { start: string; onChange: (s: string) => void }) {
  const { t, locale } = useI18n();
  return (
    <div className="inline-flex h-10 items-center gap-0.5 rounded-lg border border-input bg-background px-0.5">
      <Button variant="ghost" size="sm" onClick={() => onChange(addDays(start, -7))} aria-label={t("common.prev")}>
        <ChevronLeft />
      </Button>
      <span className="min-w-44 text-center text-sm font-semibold" aria-live="polite">
        {t("plan.week", { n: isoWeek(start) })} · {fmtDate(start, locale, { year: undefined })}–{fmtDate(addDays(start, 6), locale, { year: undefined })}
      </span>
      <Button variant="ghost" size="sm" onClick={() => onChange(addDays(start, 7))} aria-label={t("common.next")}>
        <ChevronRight />
      </Button>
    </div>
  );
}

export function RangePicker({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (v: { from: string; to: string }) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex items-end gap-2">
      <div className="space-y-1">
        <Label htmlFor="range-from" className="text-xs text-muted-foreground">
          {t("common.from")}
        </Label>
        <Input id="range-from" type="date" value={from} max={to} onChange={(e) => e.target.value && onChange({ from: e.target.value, to })} className="w-40" />
      </div>
      <div className="space-y-1">
        <Label htmlFor="range-to" className="text-xs text-muted-foreground">
          {t("common.to")}
        </Label>
        <Input id="range-to" type="date" value={to} min={from} onChange={(e) => e.target.value && onChange({ from, to: e.target.value })} className="w-40" />
      </div>
    </div>
  );
}
