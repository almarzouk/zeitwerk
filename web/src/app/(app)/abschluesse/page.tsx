"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, Lock, LockOpen } from "lucide-react";
import { PageHeader, Section, StatusBadge } from "@/components/app/page";
import { DataTable } from "@/components/app/data-table";
import { ActionButton } from "@/components/app/form";
import { MonthPicker } from "@/components/app/pickers";
import { EmptyState, Q } from "@/components/app/states";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { currentYM, hm, monthName, shiftMonth, signedHm } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

const ORDER = ["open", "confirmed", "approved", "locked"];

export default function ClosingsPage() {
  const { t, locale } = useI18n();
  const { is } = useSession();
  const [ym, setYm] = useState(() => shiftMonth(currentYM().year, currentYM().month, -1));
  const q = useApi<Schemas["ListClosingsRow"][]>("/closings", ym);
  const hr = is("hr");
  const inv = ["/closings", "/payroll", "/dashboard", "/time"];
  return (
    <>
      <PageHeader
        title={t("close.title")}
        subtitle={t("close.subtitle", { month: monthName(ym.year, ym.month, locale) })}
        actions={
          <>
            <MonthPicker year={ym.year} month={ym.month} onChange={setYm} />
            {hr && (
              <ActionButton
                label={t("close.lockAll")}
                size="default"
                icon={<Lock />}
                path="/closings/lock-all"
                body={ym}
                description={t("close.lockAllHint")}
                invalidate={inv}
                success={t("close.lockAllDone")}
                testId="lock-all"
              />
            )}
          </>
        }
      />
      <Q q={q} empty={<EmptyState title={t("state.empty")} />}>
        {(rows) => {
          const counts = Object.fromEntries(ORDER.map((s) => [s, rows.filter((r) => r.status === s).length]));
          const locked = counts.locked ?? 0;
          return (
            <div className="space-y-5">
              <Section>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm font-medium">{t("close.progress", { done: locked, total: rows.length })}</p>
                  <div className="flex flex-wrap gap-2 text-xs">
                    {ORDER.map((s) => (
                      <span key={s} className="inline-flex items-center gap-1.5">
                        <StatusBadge status={s} /> <span className="tabular font-semibold">{counts[s]}</span>
                      </span>
                    ))}
                  </div>
                </div>
                <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-muted">
                  {ORDER.map((s) => (
                    <div
                      key={s}
                      className={cn(s === "locked" ? "bg-primary" : s === "approved" ? "bg-success" : s === "confirmed" ? "bg-info" : "bg-transparent")}
                      style={{ width: `${rows.length ? ((counts[s] ?? 0) / rows.length) * 100 : 0}%` }}
                    />
                  ))}
                </div>
              </Section>
              <DataTable
                rows={rows}
                rowKey={(r) => r.employeeId}
                caption={t("close.title")}
                columns={[
                  {
                    key: "n",
                    header: t("common.employee"),
                    cell: (r) => (
                      <Link href={`/mitarbeiter/${r.employeeId}?tab=times&year=${ym.year}&month=${ym.month}`} className="font-medium hover:text-primary hover:underline">
                        {r.lastName}, {r.firstName}
                      </Link>
                    ),
                  },
                  { key: "team", header: t("common.team"), cell: (r) => r.teamName || "–", mobile: false },
                  { key: "act", header: t("common.actual"), align: "right", cell: (r) => <span className="tabular">{hm(r.actualMinutes)}</span> },
                  { key: "tgt", header: t("common.target"), align: "right", cell: (r) => <span className="tabular text-muted-foreground">{hm(r.targetMinutes)}</span> },
                  {
                    key: "d",
                    header: t("times.delta"),
                    align: "right",
                    cell: (r) => {
                      const d = r.actualMinutes - r.targetMinutes;
                      return <span className={cn("tabular font-medium", d < 0 ? "text-warning" : "text-success")}>{signedHm(d)}</span>;
                    },
                  },
                  { key: "s", header: t("common.status"), cell: (r) => <StatusBadge status={r.status} /> },
                  {
                    key: "x",
                    header: <span className="sr-only">{t("common.actions")}</span>,
                    align: "right",
                    cell: (r) =>
                      !r.closingId ? null : r.status === "confirmed" || r.status === "open" ? (
                        <ActionButton label={t("close.approve")} variant="outline" icon={<Check />} path={`/closings/${r.closingId}/approve`} invalidate={inv} success={t("close.approved")} />
                      ) : r.status === "approved" && hr ? (
                        <ActionButton label={t("close.lock")} variant="outline" icon={<Lock />} path={`/closings/${r.closingId}/lock`} invalidate={inv} success={t("close.locked")} />
                      ) : r.status === "locked" && hr ? (
                        <ActionButton label={t("close.reopen")} variant="ghost" icon={<LockOpen />} path={`/closings/${r.closingId}/reopen`} invalidate={inv} success={t("close.reopened")} />
                      ) : null,
                  },
                ]}
              />
            </div>
          );
        }}
      </Q>
    </>
  );
}
