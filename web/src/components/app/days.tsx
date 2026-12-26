"use client";

import Link from "next/link";
import { PencilLine } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { DayLane } from "@/components/instrument/day-bands";
import { useNow } from "@/components/viz";
import type { Schemas } from "@/lib/api/client";
import { fmtDay, fmtTime, hm, signedHm, todayISO } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Day = Schemas["DaySummary"];

/** DayRows lists day summaries with their entries; used by "Meine Zeiten" and the month view. */
export function DayRows({ days, correctionLinks = true }: { days: Day[]; correctionLinks?: boolean }) {
  const { t, locale } = useI18n();
  const today = todayISO();
  const now = useNow(60_000);
  return (
    <div>
      <div className="hidden grid-cols-[8rem_1fr_4.5rem_4.5rem_4.5rem_5rem] gap-4 px-3 pb-2 text-[0.8125rem] font-semibold text-muted-foreground md:grid">
        <span>{t("times.day")}</span>
        <span>{t("times.entries")}</span>
        <span className="text-right">{t("common.break")}</span>
        <span className="text-right">{t("common.actual")}</span>
        <span className="text-right">{t("common.target")}</span>
        <span className="text-right">{t("times.delta")}</span>
      </div>
      <div className="scale-x hidden md:block" aria-hidden />
      <ul>
        {days.map((d, i) => {
          const weekend = d.weekday >= 6;
          const off = d.targetMinutes === 0 && d.entries.length === 0 && !d.absenceCode;
          const viol = d.findings.filter((f) => f.severity === "violation");
          return (
            <li
              key={d.day}
              className={cn(
                "day-row grid gap-1.5 px-3 py-2.5 md:grid-cols-[8rem_1fr_4.5rem_4.5rem_4.5rem_5rem] md:items-center md:gap-4",
                weekend && "bg-card",
                d.day === today && "bg-accent",
              )}
            >
              <div className="flex items-center justify-between md:block">
                <span className={cn("text-sm font-medium", d.day === today && "font-bold text-primary")}>{fmtDay(d.day, locale)}</span>
                <span className="tabular text-sm font-semibold md:hidden">
                  {hm(d.actualMinutes)}{" "}
                  {d.day <= today && (d.targetMinutes > 0 || d.actualMinutes > 0) && (
                    <span className={cn("ml-1 text-xs", d.deltaMinutes < 0 ? "text-muted-foreground" : "text-primary")}>{signedHm(d.deltaMinutes)}</span>
                  )}
                </span>
              </div>
              <div className="min-w-0">
              {d.entries.length > 0 && now !== null && <DayLane d={d} before={days[i - 1]?.day < d.day ? days[i - 1] : days[i + 1]} now={now} />}
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                {d.holiday && <Badge variant="secondary">{d.holiday}</Badge>}
                {d.absenceCode && (
                  <Badge variant="default">
                    {d.absenceCode}
                    {d.absenceDays > 0 && d.absenceDays < 1 ? " ½" : ""}
                  </Badge>
                )}
                {d.entries.map((e) => (
                  <span key={e.id} className="tabular text-[0.8125rem]">
                    {fmtTime(e.startedAt, locale)}–{e.endedAt ? fmtTime(e.endedAt, locale) : "…"}
                  </span>
                ))}
                {off && <span className="text-xs text-muted-foreground">{t("times.noWork")}</span>}
                {viol.map((f, k) => (
                  <span key={k} className="rounded-md bg-lamp px-2 py-0.5 text-xs font-semibold text-lamp-ink">
                    {t(`rule.${f.rule}` as Key)}
                  </span>
                ))}
                {correctionLinks && d.day <= today && d.hasContract && (
                  <Link
                    href={`/korrekturen?neu=1&tag=${d.day}`}
                    className="ml-auto grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-primary"
                    aria-label={`${t("times.requestCorrection")} ${fmtDay(d.day, locale)}`}
                  >
                    <PencilLine className="size-3.5" aria-hidden />
                  </Link>
                )}
              </div>
              </div>
              <span className="tabular hidden text-right text-sm text-muted-foreground md:block">{d.breakMinutes ? hm(d.breakMinutes) : "–"}</span>
              <span className="tabular hidden text-right text-sm font-medium md:block">{d.actualMinutes ? hm(d.actualMinutes) : "–"}</span>
              <span className="tabular hidden text-right text-sm text-muted-foreground md:block">{d.targetMinutes ? hm(d.targetMinutes) : "–"}</span>
              <span
                className={cn(
                  "tabular hidden text-right text-sm font-medium md:block",
                  d.deltaMinutes > 0 ? "text-primary" : "text-muted-foreground",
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
