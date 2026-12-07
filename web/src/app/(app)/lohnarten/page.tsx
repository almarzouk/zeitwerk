"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/app/page";
import { DataTable } from "@/components/app/data-table";
import { FormDialog } from "@/components/app/form";
import { Q } from "@/components/app/states";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { useI18n, type Key } from "@/lib/i18n";
import { useSession } from "@/lib/session";

const KINDS = ["regular", "overtime", "night", "sunday", "holiday", "vacation", "sick", "other_absence"];

export default function WageTypesPage() {
  const { t } = useI18n();
  const { is } = useSession();
  const q = useApi<Schemas["WageType"][]>("/wage-types");
  const [edit, setEdit] = useState<{ kind: string; code: string; name: string } | null>(null);
  return (
    <>
      <PageHeader title={t("wage.title")} subtitle={t("wage.subtitle")} />
      <Q q={q} isEmpty={() => false}>
        {(rows) => {
          const list = KINDS.map((k) => rows.find((r) => r.kind === k) ?? { id: k, kind: k, code: "", name: "" });
          return (
            <DataTable
              rows={list}
              rowKey={(r) => r.kind}
              caption={t("wage.title")}
              columns={[
                { key: "kind", header: t("pay.kind"), cell: (r) => <span className="font-medium">{t(`pay.kind.${r.kind}` as Key)}</span> },
                { key: "code", header: t("wage.number"), cell: (r) => <span className="tabular font-mono">{r.code || "–"}</span> },
                { key: "name", header: t("common.name"), cell: (r) => r.name || <span className="text-muted-foreground">{t("wage.unmapped")}</span> },
                ...(is("hr")
                  ? [
                      {
                        key: "x",
                        header: <span className="sr-only">{t("common.actions")}</span>,
                        align: "right" as const,
                        cell: (r: { kind: string; code: string; name: string }) => (
                          <Button size="sm" variant="ghost" onClick={() => setEdit({ kind: r.kind, code: r.code, name: r.name || t(`pay.kind.${r.kind}` as Key) })} aria-label={t("common.edit")}>
                            <Pencil />
                          </Button>
                        ),
                      },
                    ]
                  : []),
              ]}
            />
          );
        }}
      </Q>
      <FormDialog
        key={edit?.kind}
        open={edit !== null}
        onOpenChange={(o) => !o && setEdit(null)}
        title={edit ? t(`pay.kind.${edit.kind}` as Key) : ""}
        method="PUT"
        path="/wage-types"
        initial={edit ?? {}}
        fields={[
          { name: "code", label: t("wage.number"), required: true },
          { name: "name", label: t("common.name"), required: true },
        ]}
        transform={(v) => ({ kind: edit?.kind, code: v.code, name: v.name })}
        invalidate={["/wage-types"]}
        success={t("wage.saved")}
      />
    </>
  );
}
