"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/app/page";
import { DataTable } from "@/components/app/data-table";
import { FormDialog } from "@/components/app/form";
import { EmptyState, Q } from "@/components/app/states";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { currentYM, num } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

type Row = Schemas["EntitlementView"];

export default function EntitlementsPage() {
  const { t, locale } = useI18n();
  const { is } = useSession();
  const [year, setYear] = useState(currentYM().year);
  const [edit, setEdit] = useState<Row | null>(null);
  const q = useApi<Row[]>("/entitlements", { year });
  const n = (x: number) => num(x, locale, x % 1 ? 1 : 0);
  return (
    <>
      <PageHeader
        title={t("ent.title")}
        subtitle={t("ent.subtitle", { year })}
        actions={
          <div className="flex gap-1 rounded-xl border bg-card p-1">
            {[year - 1, year, year + 1].map((y) => (
              <Button key={y} size="sm" variant={y === year ? "default" : "ghost"} onClick={() => setYear(y)}>
                {y}
              </Button>
            ))}
          </div>
        }
      />
      <Q q={q} empty={<EmptyState title={t("state.empty")} />}>
        {(rows) => (
          <DataTable
            rows={rows}
            rowKey={(r) => r.employeeId}
            caption={t("ent.title")}
            columns={[
              { key: "n", header: t("common.employee"), cell: (r) => <span className="font-medium">{r.name}</span> },
              { key: "p", header: t("common.personnelNo"), cell: (r) => <span className="tabular text-muted-foreground">{r.personnelNo}</span>, mobile: false },
              { key: "e", header: t("vac.entitlement"), align: "right", cell: (r) => <span className="tabular">{n(r.balance.entitlement)}</span> },
              { key: "c", header: t("ent.carry"), align: "right", cell: (r) => <span className="tabular">{n(r.balance.carriedOver)}</span> },
              { key: "t", header: t("vac.taken"), align: "right", cell: (r) => <span className="tabular">{n(r.balance.taken)}</span> },
              { key: "pl", header: t("vac.planned"), align: "right", cell: (r) => <span className="tabular">{n(r.balance.planned + r.balance.pending)}</span> },
              {
                key: "r",
                header: t("vac.remaining"),
                align: "right",
                cell: (r) => <span className={cn("tabular font-semibold", r.balance.remaining < 0 ? "text-destructive" : "text-primary")}>{n(r.balance.remaining)}</span>,
              },
              ...(is("hr")
                ? [
                    {
                      key: "x",
                      header: <span className="sr-only">{t("common.actions")}</span>,
                      align: "right" as const,
                      cell: (r: Row) => (
                        <Button size="sm" variant="ghost" onClick={() => setEdit(r)} aria-label={`${t("ent.set")}: ${r.name}`}>
                          <Pencil />
                        </Button>
                      ),
                    },
                  ]
                : []),
            ]}
          />
        )}
      </Q>
      <FormDialog
        key={edit?.employeeId}
        open={edit !== null}
        onOpenChange={(o) => !o && setEdit(null)}
        title={`${t("ent.set")} ${year}`}
        description={edit?.name}
        method="PUT"
        path={edit ? `/entitlements/${edit.employeeId}?year=${year}` : "/entitlements"}
        initial={edit ? { daysTotal: edit.balance.entitlement, daysCarriedOver: edit.balance.carriedOver, carryOverExpires: `${year}-03-31` } : {}}
        fields={[
          { name: "daysTotal", label: t("vac.entitlement"), type: "number", required: true, min: 0, max: 60, step: 0.5 },
          { name: "daysCarriedOver", label: t("ent.carry"), type: "number", min: 0, max: 60, step: 0.5 },
          { name: "carryOverExpires", label: t("ent.expires"), type: "date", wide: true },
        ]}
        transform={(v) => ({ daysTotal: Number(v.daysTotal), daysCarriedOver: Number(v.daysCarriedOver ?? 0), carryOverExpires: v.carryOverExpires || null })}
        invalidate={["/entitlements"]}
        success={t("ent.saved")}
      />
    </>
  );
}
