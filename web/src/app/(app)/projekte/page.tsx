"use client";

import { CrudPage } from "@/components/app/crud";
import { StatusBadge } from "@/components/app/page";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { hm, money } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { ForbiddenState } from "@/components/app/states";
import { useSession } from "@/lib/session";
import { projectFields, projectToForm, projectTransform } from "@/components/app/project-form";

type Row = Schemas["ListProjectsRow"];

export default function ProjectsPage() {
  const { t, locale } = useI18n();
  const { is } = useSession();
  const manager = is("team_lead", "hr");
  const customers = useApi<Schemas["ListCustomersRow"][]>(manager ? "/customers" : null);
  if (!manager) return <ForbiddenState />;
  return (
    <CrudPage<Row>
      title={t("proj.listTitle")}
      subtitle={t("proj.listSubtitle")}
      newLabel={t("proj.new")}
      path="/projects"
      saved={t("proj.saved")}
      rowHref={(r) => `/projekte/${r.id}`}
      columns={[
        {
          key: "n",
          header: t("proj.project"),
          cell: (r) => (
            <span>
              <span className="font-medium">{r.name}</span> <span className="text-xs text-muted-foreground">{r.code}</span>
            </span>
          ),
        },
        { key: "c", header: t("proj.customer"), cell: (r) => r.customerName || "–" },
        {
          key: "b",
          header: t("proj.used"),
          cell: (r) =>
            r.budgetMinutes ? (
              <span className="flex items-center gap-2">
                <span className="h-1.5 w-24 overflow-hidden rounded-full bg-muted">
                  <span className={cn("block h-full", r.bookedMinutes > r.budgetMinutes ? "bg-destructive" : "bg-primary")} style={{ width: `${Math.min(100, (r.bookedMinutes / r.budgetMinutes) * 100)}%` }} />
                </span>
                <span className="tabular text-xs text-muted-foreground">
                  {hm(r.bookedMinutes)} / {hm(r.budgetMinutes)}
                </span>
              </span>
            ) : (
              <span className="tabular text-xs">{hm(r.bookedMinutes)}</span>
            ),
        },
        { key: "r", header: t("proj.rate"), align: "right", cell: (r) => <span className="tabular">{r.billable ? money(r.hourlyRateCents, locale) : "–"}</span>, mobile: false },
        { key: "a", header: t("common.status"), cell: (r) => <StatusBadge status={r.active ? "approved" : "withdrawn"} label={r.active ? t("common.active") : t("common.inactive")} /> },
      ]}
      fields={projectFields(t, customers.data ?? [])}
      empty={{ name: "", code: "", customerId: "", budgetHours: 100, hourlyRate: 95, startsOn: "", endsOn: "", billable: true, active: true }}
      toForm={projectToForm}
      transform={projectTransform}
    />
  );
}
