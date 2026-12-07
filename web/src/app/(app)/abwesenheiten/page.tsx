"use client";

import { useState } from "react";
import { Plus, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader, StatusBadge } from "@/components/app/page";
import { DataTable } from "@/components/app/data-table";
import { ActionButton } from "@/components/app/form";
import { AbsenceDialog } from "@/components/app/absence-dialog";
import { EmptyState, Q } from "@/components/app/states";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { addDays, fmtDate, num, todayISO } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

type Row = Schemas["ListAbsencesRow"];

export default function AbsencesPage() {
  const { t, locale } = useI18n();
  const { employeeId } = useSession();
  const [open, setOpen] = useState(false);
  const today = todayISO();
  const q = useApi<Row[]>(employeeId ? "/absences" : null, { employeeId, from: addDays(today, -365), to: addDays(today, 365) });
  const table = (rows: Row[]) => (
    <DataTable
      rows={rows}
      rowKey={(r) => r.id}
      caption={t("abs.title")}
      columns={[
        {
          key: "type",
          header: t("abs.type"),
          cell: (r) => (
            <span className="inline-flex items-center gap-2">
              <span className="size-2.5 rounded-full" style={{ background: r.color }} aria-hidden />
              {r.typeName}
            </span>
          ),
        },
        {
          key: "period",
          header: t("common.date"),
          cell: (r) => (r.startDate === r.endDate ? fmtDate(r.startDate, locale) : `${fmtDate(r.startDate, locale)} – ${fmtDate(r.endDate, locale)}`),
        },
        { key: "days", header: t("abs.days"), align: "right", cell: (r) => num(r.days, locale, r.days % 1 ? 1 : 0) },
        { key: "status", header: t("common.status"), cell: (r) => <StatusBadge status={r.status} /> },
        { key: "note", header: t("common.note"), cell: (r) => <span className="text-muted-foreground">{r.note || "–"}</span>, mobile: false },
        {
          key: "act",
          header: <span className="sr-only">{t("common.actions")}</span>,
          align: "right",
          cell: (r) =>
            (r.status === "pending" || r.status === "approved") && r.endDate >= today ? (
              <ActionButton
                label={t("abs.cancel")}
                variant="outline"
                icon={<XCircle />}
                path={`/absences/${r.id}/cancel`}
                withNote
                invalidate={["/absences", "/entitlements"]}
                success={t("abs.cancelled")}
              />
            ) : null,
        },
      ]}
    />
  );
  return (
    <>
      <PageHeader
        title={t("abs.title")}
        subtitle={t("abs.subtitle")}
        actions={
          <Button onClick={() => setOpen(true)} data-testid="new-absence">
            <Plus /> {t("abs.new")}
          </Button>
        }
      />
      <Q q={q} empty={<EmptyState title={t("abs.empty")} />}>
        {(rows) => {
          const upcoming = rows.filter((r) => r.endDate >= today).sort((a, b) => a.startDate.localeCompare(b.startDate));
          const past = rows.filter((r) => r.endDate < today).sort((a, b) => b.startDate.localeCompare(a.startDate));
          return (
            <div className="space-y-8">
              <section>
                <h2 className="mb-3 text-sm font-semibold text-muted-foreground">{t("abs.upcoming")}</h2>
                {upcoming.length ? table(upcoming) : <EmptyState title={t("abs.empty")} />}
              </section>
              {past.length > 0 && (
                <section>
                  <h2 className="mb-3 text-sm font-semibold text-muted-foreground">{t("abs.past")}</h2>
                  {table(past)}
                </section>
              )}
            </div>
          );
        }}
      </Q>
      <AbsenceDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
