"use client";

import { CrudPage } from "@/components/app/crud";
import { StatusBadge } from "@/components/app/page";
import type { Schemas } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { STATES, stateName } from "@/lib/states";

export default function LocationsPage() {
  const { t } = useI18n();
  const { is } = useSession();
  return (
    <CrudPage<Schemas["ListLocationsRow"]>
      title={t("loc.title")}
      subtitle={t("loc.subtitle")}
      newLabel={t("loc.new")}
      path="/locations"
      saved={t("loc.saved")}
      canEdit={is("admin")}
      columns={[
        { key: "name", header: t("common.name"), cell: (r) => <span className="font-medium">{r.name}</span> },
        { key: "addr", header: t("org.street"), cell: (r) => `${r.street}, ${r.zip} ${r.city}` },
        { key: "state", header: t("org.state"), cell: (r) => stateName(r.stateCode) },
        { key: "cal", header: t("loc.holidayCalendar"), cell: (r) => r.calendarName || "–", mobile: false },
        { key: "emp", header: t("dash.employees"), align: "right", cell: (r) => <span className="tabular">{r.employeeCount}</span> },
        { key: "active", header: t("common.status"), cell: (r) => <StatusBadge status={r.active ? "approved" : "withdrawn"} label={r.active ? t("common.active") : t("common.inactive")} /> },
      ]}
      fields={[
        { name: "name", label: t("common.name"), required: true, wide: true },
        { name: "street", label: t("org.street"), required: true, wide: true },
        { name: "zip", label: t("org.zip"), required: true },
        { name: "city", label: t("org.city"), required: true },
        { name: "stateCode", label: t("org.state"), type: "select", required: true, options: STATES },
        { name: "active", label: t("common.active"), type: "checkbox" },
      ]}
      empty={{ name: "", street: "", zip: "", city: "", stateCode: "NW", active: true }}
      toForm={(r) => ({ name: r.name, street: r.street, zip: r.zip, city: r.city, stateCode: r.stateCode, active: r.active })}
      transform={(v) => ({ ...v, active: !!v.active })}
    />
  );
}
