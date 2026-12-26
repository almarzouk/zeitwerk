"use client";

import Link from "next/link";
import { Check, Lock, LockOpen } from "lucide-react";
import { PageHeader, Section, StatusBadge } from "@/components/app/page";
import { DataTable } from "@/components/app/data-table";
import { ActionButton } from "@/components/app/form";
import { MonthPicker } from "@/components/app/pickers";
import { EmptyState, Q } from "@/components/app/states";
import { Choice, useUrlState } from "@/components/viz";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { currentYM, hm, monthName, shiftMonth, signedHm } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

const ORDER = ["open", "confirmed", "approved", "locked"] as const;

export default function ClosingsPage() {
  const { t, locale } = useI18n();
  const { is } = useSession();
  const last = shiftMonth(currentYM().year, currentYM().month, -1);
  const [year, setYear] = useUrlState<string>("jahr", String(last.year));
  const [month, setMonth] = useUrlState<string>("monat", String(last.month));
  const [status, setStatus] = useUrlState("status", "", ["", ...ORDER] as const);
  const ym = Number(year) >= 2000 && Number(year) < 2100 && Number(month) >= 1 && Number(month) <= 12 ? { year: Number(year), month: Number(month) } : last;
  const setYm = (v: { year: number; month: number }) => {
    setYear(String(v.year));
    setMonth(String(v.month));
  };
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
              <Section title={t("close.progress", { done: locked, total: rows.length })}>
                <div className="cl-people" aria-hidden>
                  {[...ORDER].reverse().flatMap((s) => rows.filter((r) => r.status === s).map((r) => <i key={r.employeeId} className={cn(`cl-${s}`, status && status !== s && "cl-off")} title={`${r.firstName} ${r.lastName}`} />))}
                </div>
                <Choice
                  label={t("common.status")}
                  value={status}
                  onChange={setStatus}
                  options={(["", ...ORDER] as const).map((s) => ({ value: s, label: s ? t(`status.${s}` as Key) : t("close.all"), count: s ? counts[s] : rows.length }))}
                />
              </Section>
              <DataTable
                rows={rows.filter((r) => !status || r.status === status)}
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
                      return <span className={cn("tabular font-medium", d < 0 ? "text-muted-foreground" : "text-primary")}>{signedHm(d)}</span>;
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
