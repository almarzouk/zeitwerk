"use client";

import Link from "next/link";
import { AlertTriangle, PencilLine } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { Schemas } from "@/lib/api/client";
import { fmtDay, fmtTime, hm, signedHm, todayISO } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Day = Schemas["DaySummary"];

/** DayRows lists day summaries with their entries; used by "Meine Zeiten" and the month view. */
export function DayRows({ days, correctionLinks = true }: { days: Day[]; correctionLinks?: boolean }) {
  const { t, locale } = useI18n();
  const today = todayISO();
  return (
    <div className="overflow-hidden rounded-2xl border bg-card shadow-[var(--shadow-card)]">
      <div className="hidden grid-cols-[9rem_1fr_6rem_6rem_6rem_6rem] gap-3 border-b bg-muted/50 px-4 py-2.5 text-xs font-semibold text-muted-foreground md:grid">
        <span>{t("times.day")}</span>
        <span>{t("times.entries")}</span>
        <span className="text-right">{t("common.break")}</span>
        <span className="text-right">{t("common.actual")}</span>
        <span className="text-right">{t("common.target")}</span>
        <span className="text-right">{t("times.delta")}</span>
      </div>
      <ul>
        {days.map((d) => {
          const weekend = d.weekday >= 6;
          const off = d.targetMinutes === 0 && d.entries.length === 0 && !d.absenceCode;
          const viol = d.findings.filter((f) => f.severity === "violation");
          return (
            <li
              key={d.day}
              className={cn(
                "grid gap-1 border-b px-4 py-3 last:border-0 md:grid-cols-[9rem_1fr_6rem_6rem_6rem_6rem] md:items-center md:gap-3",
                weekend && "bg-muted/30",
                d.day === today && "bg-primary-soft/50",
              )}
            >
              <div className="flex items-center justify-between md:block">
                <span className={cn("text-sm font-medium", d.day === today && "text-primary")}>{fmtDay(d.day, locale)}</span>
                <span className="tabular text-sm font-semibold md:hidden">
                  {hm(d.actualMinutes)}{" "}
                  {d.day <= today && (d.targetMinutes > 0 || d.actualMinutes > 0) && (
                    <span className={cn("ml-1 text-xs", d.deltaMinutes < 0 ? "text-warning" : "text-success")}>{signedHm(d.deltaMinutes)}</span>
                  )}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-sm">
                {d.holiday && <Badge variant="secondary">{d.holiday}</Badge>}
                {d.absenceCode && (
                  <Badge variant="default">
                    {d.absenceCode}
                    {d.absenceDays > 0 && d.absenceDays < 1 ? " ½" : ""}
                  </Badge>
                )}
                {d.entries.map((e) => (
                  <span key={e.id} className="tabular rounded-md bg-muted px-2 py-0.5 text-xs">
                    {fmtTime(e.startedAt, locale)}–{e.endedAt ? fmtTime(e.endedAt, locale) : "…"}
                  </span>
                ))}
                {off && <span className="text-xs text-muted-foreground">{t("times.noWork")}</span>}
                {viol.map((f, i) => (
                  <span key={i} className="inline-flex items-center gap-1 rounded-md bg-destructive-soft px-2 py-0.5 text-xs text-destructive" title={t(`rule.${f.rule}` as Key)}>
                    <AlertTriangle className="size-3" aria-hidden />
                    {t(`rule.${f.rule}` as Key)}
                  </span>
                ))}
                {correctionLinks && d.day <= today && d.hasContract && (
                  <Link
                    href={`/korrekturen?neu=1&tag=${d.day}`}
                    className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary md:ml-1"
                    aria-label={`${t("times.requestCorrection")} ${fmtDay(d.day, locale)}`}
                  >
                    <PencilLine className="size-3.5" aria-hidden />
                  </Link>
                )}
              </div>
              <span className="tabular hidden text-right text-sm text-muted-foreground md:block">{d.breakMinutes ? hm(d.breakMinutes) : "–"}</span>
              <span className="tabular hidden text-right text-sm font-medium md:block">{d.actualMinutes ? hm(d.actualMinutes) : "–"}</span>
              <span className="tabular hidden text-right text-sm text-muted-foreground md:block">{d.targetMinutes ? hm(d.targetMinutes) : "–"}</span>
              <span
                className={cn(
                  "tabular hidden text-right text-sm font-medium md:block",
                  d.deltaMinutes < 0 ? "text-warning" : d.deltaMinutes > 0 ? "text-success" : "text-muted-foreground",
                )}
              >
                {(d.targetMinutes || d.actualMinutes) && d.day <= today ? signedHm(d.deltaMinutes) : "–"}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
