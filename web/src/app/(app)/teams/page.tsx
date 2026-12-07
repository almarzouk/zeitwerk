"use client";

import { CrudPage } from "@/components/app/crud";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export default function TeamsPage() {
  const { t } = useI18n();
  const { is } = useSession();
  const deps = useApi<Schemas["ListDepartmentsRow"][]>("/departments");
  const locs = useApi<Schemas["ListLocationsRow"][]>("/locations");
  const emps = useApi<Schemas["ListEmployeesRowList"]>(is("hr", "admin") ? "/employees" : null, { pageSize: 200 });
  return (
    <CrudPage<Schemas["ListTeamsRow"]>
      title={t("team.title")}
      subtitle={t("team.subtitle")}
      newLabel={t("team.new")}
      path="/teams"
      saved={t("team.saved")}
      canEdit={is("hr", "admin")}
      deletable={(r) => r.memberCount === 0}
      columns={[
        { key: "name", header: t("common.name"), cell: (r) => <span className="font-medium">{r.name}</span> },
        { key: "lead", header: t("team.lead"), cell: (r) => r.leadName || "–" },
        { key: "dep", header: t("emp.department"), cell: (r) => r.departmentName || "–" },
        { key: "loc", header: t("common.location"), cell: (r) => r.locationName || "–" },
        { key: "n", header: t("team.members"), align: "right", cell: (r) => <span className="tabular">{r.memberCount}</span> },
      ]}
      fields={[
        { name: "name", label: t("common.name"), required: true, wide: true },
        { name: "leadEmployeeId", label: t("team.lead"), type: "select", wide: true, options: (emps.data?.items ?? []).map((e) => ({ value: e.id, label: `${e.lastName}, ${e.firstName}` })) },
        { name: "departmentId", label: t("emp.department"), type: "select", options: (deps.data ?? []).map((d) => ({ value: d.id, label: d.name })) },
        { name: "locationId", label: t("common.location"), type: "select", options: (locs.data ?? []).map((l) => ({ value: l.id, label: l.name })) },
      ]}
      empty={{ name: "", leadEmployeeId: "", departmentId: "", locationId: "" }}
      toForm={(r) => ({ name: r.name, leadEmployeeId: r.leadEmployeeId ?? "", departmentId: r.departmentId ?? "", locationId: r.locationId ?? "" })}
      transform={(v) => ({ name: v.name, leadEmployeeId: v.leadEmployeeId || null, departmentId: v.departmentId || null, locationId: v.locationId || null })}
    />
  );
}
