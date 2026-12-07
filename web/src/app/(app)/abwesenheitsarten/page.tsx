"use client";

import { Check, Minus } from "lucide-react";
import { CrudPage } from "@/components/app/crud";
import type { Schemas } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

const Flag = ({ on }: { on: boolean }) => (on ? <Check className="inline size-4 text-success" aria-label="ja" /> : <Minus className="inline size-4 text-muted-foreground" aria-label="nein" />);

export default function AbsenceTypesPage() {
  const { t } = useI18n();
  const { is } = useSession();
  return (
    <CrudPage<Schemas["AbsenceType"]>
      title={t("atype.title")}
      subtitle={t("atype.subtitle")}
      newLabel={t("atype.new")}
      path="/absence-types"
      saved={t("atype.saved")}
      canEdit={is("admin")}
      columns={[
        {
          key: "name",
          header: t("common.name"),
          cell: (r) => (
            <span className="inline-flex items-center gap-2 font-medium">
              <span className="size-3 rounded-full" style={{ background: r.color }} aria-hidden />
              {r.name} <span className="text-xs font-normal text-muted-foreground">{r.code}</span>
            </span>
          ),
        },
        { key: "paid", header: t("atype.paid"), align: "center", cell: (r) => <Flag on={r.paid} /> },
        { key: "appr", header: t("atype.needsApproval"), align: "center", cell: (r) => <Flag on={r.needsApproval} /> },
        { key: "vac", header: t("atype.deductsVacation"), align: "center", cell: (r) => <Flag on={r.deductsVacation} /> },
        { key: "work", header: t("atype.countsAsWork"), align: "center", cell: (r) => <Flag on={r.countsAsWork} /> },
      ]}
      fields={[
        { name: "name", label: t("common.name"), required: true },
        { name: "code", label: t("common.code"), required: true },
        { name: "color", label: t("common.color"), type: "color" },
        { name: "paid", label: t("atype.paid"), type: "checkbox" },
        { name: "needsApproval", label: t("atype.needsApproval"), type: "checkbox" },
        { name: "deductsVacation", label: t("atype.deductsVacation"), type: "checkbox" },
        { name: "countsAsWork", label: t("atype.countsAsWork"), type: "checkbox" },
      ]}
      empty={{ name: "", code: "", color: "#0ea5e9", paid: true, needsApproval: true, deductsVacation: false, countsAsWork: true }}
      toForm={(r) => ({ ...r })}
      transform={(v) => ({ name: v.name, code: v.code, color: v.color, paid: !!v.paid, needsApproval: !!v.needsApproval, deductsVacation: !!v.deductsVacation, countsAsWork: !!v.countsAsWork })}
    />
  );
}
