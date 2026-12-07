"use client";

import { useState } from "react";
import { PageHeader, Stat } from "@/components/app/page";
import { WeekPicker } from "@/components/app/pickers";
import { DayRows } from "@/components/app/days";
import { Q } from "@/components/app/states";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { addDays, hm, signedHm, todayISO, weekStart } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { Clock, Coffee, Scale, TrendingUp } from "lucide-react";

export default function TimesPage() {
  const { t } = useI18n();
  const [start, setStart] = useState(() => weekStart(todayISO()));
  const q = useApi<Schemas["DaySummary"][]>("/time/days", { from: start, to: addDays(start, 6) });
  return (
    <>
      <PageHeader title={t("times.title")} subtitle={t("times.subtitle")} actions={<WeekPicker start={start} onChange={setStart} />} />
      <Q q={q}>
        {(days) => {
          const sum = (f: (d: Schemas["DaySummary"]) => number) => days.reduce((s, d) => s + f(d), 0);
          const viol = sum((d) => d.findings.filter((f) => f.severity === "violation").length);
          return (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat label={t("common.actual")} value={hm(sum((d) => d.actualMinutes))} hint={`${t("common.target")} ${hm(sum((d) => d.targetMinutes))}`} icon={Clock} tone="primary" />
                <Stat label={t("times.delta")} value={signedHm(sum((d) => (d.day <= todayISO() ? d.deltaMinutes : 0)))} icon={TrendingUp} tone={sum((d) => (d.day <= todayISO() ? d.deltaMinutes : 0)) >= 0 ? "success" : "warning"} />
                <Stat label={t("today.breaks")} value={hm(sum((d) => d.breakMinutes))} icon={Coffee} />
                <Stat label={t("month.violations")} value={viol} icon={Scale} tone={viol ? "danger" : "default"} />
              </div>
              <DayRows days={days} />
            </div>
          );
        }}
      </Q>
    </>
  );
}
