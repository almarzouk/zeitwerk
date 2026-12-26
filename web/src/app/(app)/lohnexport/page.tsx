"use client";

import { Suspense, useState } from "react";
import { useRouter } from "next/navigation";
import { FileSpreadsheet, Lock, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader, Section } from "@/components/app/page";
import { DataTable } from "@/components/app/data-table";
import { FormDialog } from "@/components/app/form";
import { EmptyState, LoadingState, Q } from "@/components/app/states";
import { PayrollYear } from "@/components/dashboard/payroll";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { fmtDateTime, monthName } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export default function PayrollPage() {
  const { t, locale } = useI18n();
  const { is } = useSession();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const q = useApi<Schemas["ListPayrollExportsRow"][]>("/payroll/exports");
  const periods = useApi<Schemas["LockedPeriodsRow"][]>("/payroll/periods");
  const key = (p: { year: number; month: number }) => `${p.year}-${p.month}`;
  return (
    <>
      <PageHeader
        title={t("pay.title")}
        subtitle={t("pay.subtitle")}
        actions={
          is("hr") && (
            <Button onClick={() => setOpen(true)} disabled={!periods.data?.length} data-testid="new-export">
              <Plus /> {t("pay.create")}
            </Button>
          )
        }
      />
      <Suspense fallback={<LoadingState rows={8} />}>
        <PayrollYear />
      </Suspense>
      <div className="mt-7 grid gap-x-8 gap-y-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <Q q={q} empty={<EmptyState title={t("pay.empty")} />}>
          {(rows) => (
            <DataTable
              rows={rows}
              rowKey={(r) => r.id}
              caption={t("pay.title")}
              href={(r) => `/lohnexport/${r.id}`}
              columns={[
                {
                  key: "m",
                  header: t("pay.period"),
                  cell: (r) => (
                    <span className="inline-flex items-center gap-2 font-medium capitalize">
                      <FileSpreadsheet className="size-4 text-primary" aria-hidden />
                      {monthName(r.year, r.month, locale)}
                    </span>
                  ),
                },
                { key: "e", header: t("pay.employees"), align: "right", cell: (r) => <span className="tabular">{r.employeeCount}</span> },
                { key: "l", header: t("pay.lines"), align: "right", cell: (r) => <span className="tabular">{r.lineCount}</span> },
                { key: "d", header: t("pay.downloads"), align: "right", cell: (r) => <span className="tabular">{r.downloadedCount}</span>, mobile: false },
                { key: "c", header: t("pay.createdAt"), cell: (r) => fmtDateTime(r.createdAt, locale) },
                { key: "h", header: t("pay.checksum"), cell: (r) => <code className="text-xs text-muted-foreground">{r.sha256.slice(0, 12)}…</code>, mobile: false },
              ]}
            />
          )}
        </Q>
        <Section title={t("dash.periods")}>
          <Q q={periods} empty={<p className="text-sm text-muted-foreground">{t("pay.noPeriods")}</p>}>
            {(rows) => (
              <ul className="space-y-2">
                {rows.map((p) => (
                  <li key={key(p)} className="flex items-center gap-2 text-sm">
                    <Lock className="size-4 text-primary" aria-hidden />
                    <span className="flex-1 font-medium capitalize">{monthName(p.year, p.month, locale)}</span>
                    <span className="text-xs text-muted-foreground">{t("pay.lockedEmployees", { n: p.lockedCount })}</span>
                  </li>
                ))}
              </ul>
            )}
          </Q>
        </Section>
      </div>
      <FormDialog<Schemas["InsertPayrollExportRow"]>
        open={open}
        onOpenChange={setOpen}
        title={t("pay.create")}
        description={t("pay.createHint")}
        path="/payroll/exports"
        initial={{ period: periods.data?.[0] ? key(periods.data[0]) : "" }}
        fields={[
          {
            name: "period",
            label: t("pay.period"),
            type: "select",
            required: true,
            wide: true,
            options: (periods.data ?? []).map((p) => ({ value: key(p), label: `${monthName(p.year, p.month, locale)} · ${t("pay.lockedEmployees", { n: p.lockedCount })}` })),
          },
        ]}
        transform={(v) => {
          const [year, month] = String(v.period).split("-").map(Number);
          return { year, month };
        }}
        invalidate={["/payroll", "/dashboard"]}
        success={t("pay.created")}
        submitLabel={t("pay.create")}
        onDone={(x) => router.push(`/lohnexport/${x.id}`)}
      />
    </>
  );
}
