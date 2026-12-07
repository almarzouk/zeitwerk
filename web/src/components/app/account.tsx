"use client";

import { Scale, Timer, TrendingDown, TrendingUp } from "lucide-react";
import { Section, Stat } from "@/components/app/page";
import { DataTable } from "@/components/app/data-table";
import type { Schemas } from "@/lib/api/client";
import { fmtDate, hm, monthName, signedHm } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** AccountView shows a time account: balance, caps, a month bar chart and manual bookings. */
export function AccountView({ a }: { a: Schemas["AccountDetail"] }) {
  const { t, locale } = useI18n();
  const months = a.months.slice().sort((x, y) => x.month.localeCompare(y.month)).slice(-12);
  const manual = a.bookings.filter((b) => b.kind !== "daily");
  const max = Math.max(60, ...months.map((m) => Math.abs(m.deltaMinutes + m.manualMinutes)));
  const tone = a.balanceMinutes > a.overtimeCapMinutes * 0.8 || a.balanceMinutes < -a.undertimeCapMinutes * 0.8 ? "warning" : a.balanceMinutes >= 0 ? "success" : "default";
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label={t("acc.balance")} value={signedHm(a.balanceMinutes)} hint={a.calculatedUntil ? t("acc.until", { date: fmtDate(a.calculatedUntil, locale) }) : undefined} tone={tone} icon={Scale} />
        <Stat label={t("acc.capOver")} value={`+${hm(a.overtimeCapMinutes)}`} icon={TrendingUp} />
        <Stat label={t("acc.capUnder")} value={`−${hm(a.undertimeCapMinutes)}`} icon={TrendingDown} />
      </div>
      <Section title={t("acc.months")}>
        {months.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("state.empty")}</p>
        ) : (
          <div className="flex h-56 items-stretch gap-1.5 sm:gap-3" role="list" aria-label={t("acc.months")}>
            {months.map((m) => {
              const v = m.deltaMinutes + m.manualMinutes;
              const h = `${(Math.abs(v) / max) * 50}%`;
              const [y, mo] = m.month.split("-").map(Number);
              const label = monthName(y, mo, locale);
              return (
                <div key={m.month} role="listitem" className="group flex min-w-0 flex-1 flex-col items-center" aria-label={`${label}: ${signedHm(v)}`}>
                  <span className="tabular mb-1 hidden text-[10px] text-muted-foreground sm:block">{signedHm(v)}</span>
                  <div className="relative w-full flex-1">
                    <div className="absolute inset-x-0 top-1/2 border-t border-dashed" />
                    <div
                      className={cn("absolute inset-x-1 rounded-md transition group-hover:opacity-80", v >= 0 ? "bottom-1/2 bg-primary" : "top-1/2 bg-warning")}
                      style={{ height: h }}
                    />
                  </div>
                  <span className="mt-1 text-[10px] capitalize text-muted-foreground">{label.slice(0, 3)}</span>
                </div>
              );
            })}
          </div>
        )}
      </Section>
      <Section title={t("acc.bookings")}>
        {manual.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("acc.noBookings")}</p>
        ) : (
        <DataTable
          rows={manual}
          rowKey={(b) => b.id}
          caption={t("acc.bookings")}
          columns={[
            { key: "day", header: t("common.date"), cell: (b) => fmtDate(b.day, locale) },
            { key: "kind", header: t("common.type"), cell: (b) => t(`acc.kind.${b.kind}` as Key) },
            {
              key: "min",
              header: t("common.hours"),
              align: "right",
              cell: (b) => (
                <span className={cn("tabular font-medium", b.minutes < 0 ? "text-warning" : "text-success")}>
                  <Timer className="mr-1 inline size-3.5 opacity-60" aria-hidden />
                  {signedHm(b.minutes)}
                </span>
              ),
            },
            { key: "note", header: t("common.note"), cell: (b) => <span className="text-muted-foreground">{b.note || "–"}</span> },
          ]}
        />
        )}
      </Section>
    </div>
  );
}
