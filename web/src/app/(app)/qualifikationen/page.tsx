"use client";

import { CrudPage } from "@/components/app/crud";
import type { Schemas } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export default function QualificationsPage() {
  const { t } = useI18n();
  const { is } = useSession();
  return (
    <CrudPage<Schemas["ListQualificationsRow"]>
      title={t("qual.title")}
      subtitle={t("qual.subtitle")}
      newLabel={t("qual.new")}
      path="/qualifications"
      saved={t("qual.saved")}
      canEdit={is("hr", "admin")}
      deletable={(r) => r.holderCount === 0}
      columns={[
        { key: "name", header: t("common.name"), cell: (r) => <span className="font-medium">{r.name}</span> },
        { key: "d", header: t("common.description"), cell: (r) => <span className="text-muted-foreground">{r.description || "–"}</span> },
        { key: "n", header: t("qual.holders"), align: "right", cell: (r) => <span className="tabular">{r.holderCount}</span> },
      ]}
      fields={[
        { name: "name", label: t("common.name"), required: true, wide: true },
        { name: "description", label: t("common.description"), type: "textarea", wide: true },
      ]}
      empty={{ name: "", description: "" }}
      toForm={(r) => ({ name: r.name, description: r.description })}
    />
  );
}
