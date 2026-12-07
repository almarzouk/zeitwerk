"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, Circle, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader, Section, Stat, StatusBadge } from "@/components/app/page";
import { MonthPicker } from "@/components/app/pickers";
import { DayRows } from "@/components/app/days";
import { ActionButton } from "@/components/app/form";
import { Q } from "@/components/app/states";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { currentYM, fmtDateTime, hm, hoursDec, monthName, num, shiftMonth, signedHm } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { MonthTimeline, MonthTotals } from "@/components/app/month";

export default function MonthPage() {
  const { t, locale } = useI18n();
  const { employeeId } = useSession();
  const [ym, setYm] = useState(() => shiftMonth(currentYM().year, currentYM().month, -1));
  const q = useApi<Schemas["MonthView"]>(employeeId ? "/time/month" : null, ym);
  return (
    <>
      <PageHeader
        title={t("month.title")}
        subtitle={t("month.subtitle", { month: monthName(ym.year, ym.month, locale) })}
        actions={
          <>
            <MonthPicker year={ym.year} month={ym.month} onChange={setYm} />
            <Button variant="outline" onClick={() => window.print()} className="no-print">
              <Printer /> {t("month.print")}
            </Button>
          </>
        }
      />
      <Q q={q}>
        {(v) => (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label={t("common.actual")} value={hm(v.totals.actualMinutes)} tone="primary" />
              <Stat label={t("common.target")} value={hm(v.totals.targetMinutes)} />
              <Stat label={t("times.delta")} value={signedHm(v.totals.deltaMinutes)} tone={v.totals.deltaMinutes >= 0 ? "success" : "warning"} />
              <Stat label={t("month.violations")} value={v.totals.violations} tone={v.totals.violations ? "danger" : "default"} />
            </div>
            <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
              <DayRows days={v.days} />
              <div className="space-y-6">
                <Section title={t("common.status")} actions={<StatusBadge status={v.closing.status} />}>
                  <MonthTimeline closing={v.closing} />
                  {v.blockers.length > 0 && (
                    <div className="mt-5 rounded-xl bg-warning-soft p-3">
                      <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-warning">
                        <AlertTriangle className="size-3.5" aria-hidden /> {t("month.blockers")}
                      </p>
                      <ul className="list-disc space-y-1 pl-5 text-xs">
                        {(v.blockers as string[]).map((b, i) => (
                          <li key={i}>{b}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {v.closing.status === "open" && (
                    <div className="no-print mt-5 border-t pt-4">
                      <p className="mb-3 text-xs text-muted-foreground">{t("month.confirmHint")}</p>
                      <ActionButton
                        label={t("month.confirm")}
                        path="/time/month/confirm"
                        body={{ year: v.year, month: v.month }}
                        description={t("month.confirmHint")}
                        invalidate={["/time", "/closings", "/dashboard"]}
                        success={t("month.step.confirmed")}
                        disabled={!v.canConfirm}
                        size="default"
                        testId="confirm-month"
                      />
                    </div>
                  )}
                </Section>
                <Section title={t("common.total")}>
                  <MonthTotals v={v} />
                </Section>
              </div>
            </div>
          </div>
        )}
      </Q>
    </>
  );
}
