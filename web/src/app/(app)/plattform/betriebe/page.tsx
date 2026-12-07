"use client";

import { AlertTriangle } from "lucide-react";
import { CrudPage } from "@/components/app/crud";
import { StatusBadge } from "@/components/app/page";
import type { Schemas } from "@/lib/api/client";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { PlanBadge, PLANS } from "../plan";

type Row = Schemas["PlatformTenant"];

export default function PlatformTenantsPage() {
  const { t, locale } = useI18n();
  return (
    <CrudPage<Row>
      title={t("plat.tenantsTitle")}
      subtitle={t("plat.tenantsSubtitle")}
      newLabel={t("plat.tenantsTitle")}
      path="/platform/tenants"
      saved={t("plat.saved")}
      canEdit
      canCreate={false}
      columns={[
        {
          key: "name",
          header: t("common.name"),
          cell: (r) => (
            <div className="min-w-0">
              <p className="font-medium">{r.name}</p>
              <p className="text-xs text-muted-foreground">
                {r.industry} · {r.city}
              </p>
            </div>
          ),
        },
        { key: "plan", header: t("plat.plan"), cell: (r) => <PlanBadge plan={r.plan} /> },
        {
          key: "seats",
          header: t("plat.seats"),
          align: "right",
          cell: (r) => (
            <span className={r.overLimit ? "inline-flex items-center gap-1 font-medium text-destructive" : "tabular"}>
              {r.overLimit && <AlertTriangle className="size-3.5" aria-hidden />}
              <span className="tabular">
                {r.activeEmployees} / {r.seatLimit || "∞"}
              </span>
              {r.overLimit && <span className="sr-only">{t("plat.overLimit")}</span>}
            </span>
          ),
        },
        { key: "users", header: t("plat.users"), align: "right", mobile: false, cell: (r) => <span className="tabular">{r.users}</span> },
        { key: "entries", header: t("plat.entries30d"), align: "right", mobile: false, cell: (r) => <span className="tabular">{r.entries30d}</span> },
        { key: "last", header: t("plat.lastActivity"), mobile: false, cell: (r) => fmtDateTime(r.lastActivityAt, locale) },
        {
          key: "status",
          header: t("plat.status"),
          cell: (r) =>
            r.suspendedAt ? (
              <span title={r.suspendedReason}>
                <StatusBadge status="rejected" label={`${t("plat.statusSuspended")} ${t("plat.since", { d: fmtDate(r.suspendedAt, locale) })}`} />
              </span>
            ) : (
              <StatusBadge status="approved" label={t("plat.statusActive")} />
            ),
        },
      ]}
      fields={[
        { name: "plan", label: t("plat.plan"), type: "select", required: true, wide: true, options: PLANS.map((p) => ({ value: p, label: t(`plat.plan.${p}` as Key) })) },
        { name: "suspended", label: t("plat.suspend"), type: "checkbox", wide: true },
        { name: "reason", label: t("plat.reason"), type: "textarea", wide: true, required: true, hint: t("plat.reasonHint"), when: (v) => !!v.suspended },
      ]}
      empty={{ plan: "business", suspended: false, reason: "" }}
      toForm={(r) => ({ plan: r.plan, suspended: !!r.suspendedAt, reason: r.suspendedReason })}
      transform={(v) => ({ plan: v.plan, suspended: !!v.suspended, reason: v.suspended ? v.reason : "" })}
    />
  );
}
