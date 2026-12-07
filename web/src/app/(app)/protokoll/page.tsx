"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { PageHeader, Pager } from "@/components/app/page";
import { EmptyState, Q } from "@/components/app/states";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { fmtDateTime } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

type Row = Schemas["ListAuditRow"];

export default function AuditPage() {
  const { t, locale } = useI18n();
  const [page, setPage] = useState(1);
  const [entity, setEntity] = useState("");
  const [action, setAction] = useState("");
  const pageSize = 50;
  const q = useApi<Row[]>("/audit", { entity: entity.trim() || undefined, action: action.trim() || undefined, page, pageSize });
  return (
    <>
      <PageHeader title={t("audit.title")} subtitle={t("audit.subtitle")} />
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input className="w-52 pl-9" placeholder={t("audit.action")} value={action} onChange={(e) => (setAction(e.target.value), setPage(1))} aria-label={t("audit.action")} />
        </div>
        <Input className="w-52" placeholder={t("audit.entity")} value={entity} onChange={(e) => (setEntity(e.target.value), setPage(1))} aria-label={t("audit.entity")} />
      </div>
      <Q q={q} empty={<EmptyState title={t("state.empty")} />}>
        {(rows) => (
          <>
            <ol className="relative space-y-0 overflow-hidden rounded-2xl border bg-card shadow-[var(--shadow-card)]">
              {rows.map((r) => (
                <li key={r.id} className="grid gap-1 border-b px-4 py-3 last:border-0 md:grid-cols-[11rem_14rem_1fr] md:items-center md:gap-4">
                  <span className="tabular text-xs text-muted-foreground">{fmtDateTime(r.createdAt, locale)}</span>
                  <span className="text-sm font-medium">{r.actorName || t("audit.system")}</span>
                  <span className="min-w-0 text-sm">
                    <code className="rounded bg-muted px-1.5 py-0.5 text-xs">{r.action}</code>{" "}
                    <span className="text-muted-foreground">
                      {r.entity}
                      {r.entityId ? ` · ${r.entityId.slice(0, 8)}` : ""}
                    </span>
                    {r.detail != null && Object.keys(r.detail as object).length > 0 ? (
                      <span className="mt-1 block truncate font-mono text-[11px] text-muted-foreground" title={JSON.stringify(r.detail)}>
                        {JSON.stringify(r.detail)}
                      </span>
                    ) : null}
                  </span>
                </li>
              ))}
            </ol>
            <Pager page={page} pageSize={pageSize} total={rows.length < pageSize ? (page - 1) * pageSize + rows.length : page * pageSize + 1} onPage={setPage} />
          </>
        )}
      </Q>
    </>
  );
}
