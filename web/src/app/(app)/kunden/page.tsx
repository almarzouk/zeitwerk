"use client";

import { CrudPage } from "@/components/app/crud";
import { StatusBadge } from "@/components/app/page";
import type { Schemas } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n";

export default function CustomersPage() {
  const { t } = useI18n();
  return (
    <CrudPage<Schemas["ListCustomersRow"]>
      title={t("cust.title")}
      subtitle={t("cust.subtitle")}
      newLabel={t("cust.new")}
      path="/customers"
      saved={t("cust.saved")}
      columns={[
        { key: "name", header: t("common.name"), cell: (r) => <span className="font-medium">{r.name}</span> },
        { key: "contact", header: t("cust.contact"), cell: (r) => r.contact || "–" },
        { key: "email", header: t("common.email"), cell: (r) => r.email || "–", mobile: false },
        { key: "city", header: t("org.city"), cell: (r) => r.city || "–" },
        { key: "p", header: t("proj.projects"), align: "right", cell: (r) => <span className="tabular">{r.projectCount}</span> },
        { key: "a", header: t("common.status"), cell: (r) => <StatusBadge status={r.active ? "approved" : "withdrawn"} label={r.active ? t("common.active") : t("common.inactive")} /> },
      ]}
      fields={[
        { name: "name", label: t("common.name"), required: true, wide: true },
        { name: "contact", label: t("cust.contact") },
        { name: "email", label: t("common.email"), type: "email" },
        { name: "city", label: t("org.city") },
        { name: "active", label: t("common.active"), type: "checkbox" },
      ]}
      empty={{ name: "", contact: "", email: "", city: "", active: true }}
      toForm={(r) => ({ name: r.name, contact: r.contact, email: r.email, city: r.city, active: r.active })}
      transform={(v) => ({ ...v, active: !!v.active })}
    />
  );
}
