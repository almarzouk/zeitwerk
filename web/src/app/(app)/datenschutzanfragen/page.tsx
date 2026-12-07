"use client";

import { Check, Download, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader, StatusBadge } from "@/components/app/page";
import { DataTable } from "@/components/app/data-table";
import { ActionButton } from "@/components/app/form";
import { EmptyState, Q } from "@/components/app/states";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { fmtDateTime } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export default function DataRequestsPage() {
  const { t, locale } = useI18n();
  const { is } = useSession();
  const q = useApi<Schemas["ListDataRequestsRow"][]>("/data-requests");
  return (
    <>
      <PageHeader title={t("dsr.title")} subtitle={t("dsr.subtitle")} />
      <Q q={q} empty={<EmptyState title={t("dsr.empty")} />}>
        {(rows) => (
          <DataTable
            rows={rows}
            rowKey={(r) => r.id}
            caption={t("dsr.title")}
            columns={[
              { key: "n", header: t("common.employee"), cell: (r) => <span className="font-medium">{r.firstName} {r.lastName}</span> },
              { key: "k", header: t("common.type"), cell: (r) => t(`dsr.kind.${r.kind}` as Key) },
              { key: "d", header: t("dsr.requestedAt"), cell: (r) => fmtDateTime(r.createdAt, locale) },
              { key: "note", header: t("common.note"), cell: (r) => <span className="text-muted-foreground">{r.note || "–"}</span>, mobile: false },
              { key: "s", header: t("common.status"), cell: (r) => <StatusBadge status={r.status} /> },
              {
                key: "x",
                header: <span className="sr-only">{t("common.actions")}</span>,
                align: "right",
                cell: (r) =>
                  r.status === "open" && is("hr") ? (
                    <div className="flex justify-end gap-1">
                      {r.kind === "export" && (
                        <Button asChild size="sm" variant="ghost">
                          <a href={`/api/v1/employees/${r.employeeId}/data-export`} download>
                            <Download /> {t("emp.dataExport")}
                          </a>
                        </Button>
                      )}
                      <ActionButton label={t("common.reject")} variant="ghost" icon={<X />} path={`/data-requests/${r.id}/decide`} body={{ status: "rejected" }} withNote invalidate={["/data-requests"]} success={t("dsr.completed")} />
                      <ActionButton
                        label={t("dsr.complete")}
                        variant="outline"
                        icon={<Check />}
                        path={`/data-requests/${r.id}/decide`}
                        body={{ status: "done" }}
                        withNote
                        description={r.kind === "erasure" ? t("dsr.erasureHint") : undefined}
                        invalidate={["/data-requests"]}
                        success={t("dsr.completed")}
                      />
                    </div>
                  ) : null,
              },
            ]}
          />
        )}
      </Q>
    </>
  );
}
