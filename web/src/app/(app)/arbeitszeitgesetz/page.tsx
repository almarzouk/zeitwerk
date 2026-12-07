"use client";

import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { PageHeader, StatusBadge } from "@/components/app/page";
import { DataTable } from "@/components/app/data-table";
import { ActionButton } from "@/components/app/form";
import { RangePicker } from "@/components/app/pickers";
import { EmptyState, Q } from "@/components/app/states";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { addDays, fmtDate, fmtDateTime, todayISO } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";

export default function ViolationsPage() {
  const { t, locale } = useI18n();
  const [range, setRange] = useState({ from: addDays(todayISO(), -30), to: todayISO() });
  const [openOnly, setOpenOnly] = useState(true);
  const q = useApi<Schemas["ListViolationsRow"][]>("/violations", { ...range, openOnly });
  return (
    <>
      <PageHeader
        title={t("viol.title")}
        subtitle={t("viol.subtitle")}
        actions={
          <div className="flex flex-wrap items-end gap-3">
            <RangePicker from={range.from} to={range.to} onChange={setRange} />
            <label className="flex h-10 items-center gap-2 rounded-xl border bg-card px-3 text-sm">
              <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} className="size-4 accent-[var(--primary)]" />
              {t("viol.openOnly")}
            </label>
          </div>
        }
      />
      <Q q={q} empty={<EmptyState title={t("viol.empty")} />}>
        {(rows) => (
          <DataTable
            rows={rows}
            rowKey={(r) => r.id}
            caption={t("viol.title")}
            columns={[
              { key: "emp", header: t("common.employee"), cell: (r) => <span className="font-medium">{r.firstName} {r.lastName}</span> },
              { key: "day", header: t("common.date"), cell: (r) => fmtDate(r.workDate, locale) },
              { key: "rule", header: t("viol.rule"), cell: (r) => t(`rule.${r.rule}` as Key) },
              { key: "sev", header: t("viol.severity"), cell: (r) => <StatusBadge status={r.severity} label={t(`sev.${r.severity}` as Key)} /> },
              { key: "team", header: t("common.team"), cell: (r) => r.teamName || "–", mobile: false },
              {
                key: "ack",
                header: t("common.status"),
                cell: (r) =>
                  r.acknowledgedAt ? (
                    <span className="inline-flex items-start gap-1.5 text-sm text-success" title={r.ackNote}>
                      <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
                      <span>
                        {fmtDateTime(r.acknowledgedAt, locale)}
                        {r.ackNote && <span className="block text-xs text-muted-foreground">{r.ackNote}</span>}
                      </span>
                    </span>
                  ) : (
                    <ActionButton
                      label={t("viol.ack")}
                      variant="outline"
                      path={`/violations/${r.id}/acknowledge`}
                      withNote
                      noteLabel={t("viol.ackNote")}
                      invalidate={["/violations", "/dashboard"]}
                      success={t("viol.acked")}
                    />
                  ),
              },
            ]}
          />
        )}
      </Q>
    </>
  );
}
