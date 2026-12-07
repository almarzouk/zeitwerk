"use client";

import { CrudPage } from "@/components/app/crud";
import type { Schemas } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export default function DepartmentsPage() {
  const { t } = useI18n();
  const { is } = useSession();
  return (
    <CrudPage<Schemas["ListDepartmentsRow"]>
      title={t("dep.title")}
      subtitle={t("dep.subtitle")}
      newLabel={t("dep.new")}
      path="/departments"
      saved={t("dep.saved")}
      canEdit={is("admin")}
      deletable={(r) => r.employeeCount === 0}
      columns={[
        { key: "name", header: t("common.name"), cell: (r) => <span className="font-medium">{r.name}</span> },
        { key: "cc", header: t("dep.costCenter"), cell: (r) => <span className="tabular">{r.costCenter || "–"}</span> },
        { key: "emp", header: t("dash.employees"), align: "right", cell: (r) => <span className="tabular">{r.employeeCount}</span> },
      ]}
      fields={[
        { name: "name", label: t("common.name"), required: true },
        { name: "costCenter", label: t("dep.costCenter") },
      ]}
      empty={{ name: "", costCenter: "" }}
      toForm={(r) => ({ name: r.name, costCenter: r.costCenter })}
    />
  );
}
