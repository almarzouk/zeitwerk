"use client";

import { useEffect, useState } from "react";
import { Loader2, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/app/page";
import { DataTable } from "@/components/app/data-table";
import { FormFields, type Field } from "@/components/app/form";
import { EmptyState, Q } from "@/components/app/states";
import { useApi, useMutate } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { hm } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { useSession } from "@/lib/session";

type Row = Schemas["ListWorkTimeModelsRow"];

const WD = (n: number, locale: string) =>
  new Intl.DateTimeFormat(locale === "de" ? "de-DE" : "en-GB", { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, n)));

function ModelDialog({ id, onClose }: { id: string | "new"; onClose: () => void }) {
  const { t, locale } = useI18n();
  const [values, setValues] = useState<Record<string, unknown> | null>(
    id === "new" ? { name: "", kind: "flex", overtimeCapMinutes: 3600, undertimeCapMinutes: 1200, carryOver: true, coreStart: "", coreEnd: "", days: [480, 480, 480, 480, 480, 0, 0] } : null,
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const detail = useApi<Schemas["ModelDetail"]>(id === "new" ? null : `/work-time-models/${id}`);
  useEffect(() => {
    const d = detail.data;
    if (!d) return;
    const days = [1, 2, 3, 4, 5, 6, 7].map((w) => d.days.find((x) => x.weekday === w)?.targetMinutes ?? 0);
    setValues({ ...d.model, coreStart: d.model.coreStart?.slice(0, 5) ?? "", coreEnd: d.model.coreEnd?.slice(0, 5) ?? "", days });
  }, [detail.data]);
  const m = useMutate({
    method: id === "new" ? "POST" : "PUT",
    path: id === "new" ? "/work-time-models" : `/work-time-models/${id}`,
    invalidate: ["/work-time-models"],
    success: t("model.saved"),
    silentFields: true,
    onSuccess: onClose,
  });
  const fields: Field[] = [
    { name: "name", label: t("common.name"), required: true, wide: true },
    { name: "kind", label: t("model.kind"), type: "select", required: true, options: ["fixed", "flex", "shift"].map((k) => ({ value: k, label: t(`model.kind.${k}` as Key) })) },
    { name: "carryOver", label: t("model.carryOver"), type: "checkbox" },
    { name: "overtimeCapMinutes", label: t("model.overCap"), type: "number", min: 0, step: 60 },
    { name: "undertimeCapMinutes", label: t("model.underCap"), type: "number", min: 0, step: 60 },
    { name: "coreStart", label: t("model.coreStart"), type: "time", when: (v) => v.kind === "flex" },
    { name: "coreEnd", label: t("model.coreEnd"), type: "time", when: (v) => v.kind === "flex" },
  ];
  const days = (values?.days as number[]) ?? [];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{id === "new" ? t("model.new") : t("common.edit")}</DialogTitle>
        </DialogHeader>
        {!values ? (
          <Loader2 className="mx-auto my-8 animate-spin text-muted-foreground" />
        ) : (
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              setErrors({});
              m.mutate(
                {
                  name: values.name,
                  kind: values.kind,
                  carryOver: Boolean(values.carryOver),
                  overtimeCapMinutes: Number(values.overtimeCapMinutes ?? 0),
                  undertimeCapMinutes: Number(values.undertimeCapMinutes ?? 0),
                  coreStart: values.kind === "flex" && values.coreStart ? values.coreStart : null,
                  coreEnd: values.kind === "flex" && values.coreEnd ? values.coreEnd : null,
                  days: days.map(Number),
                },
                { onError: (err) => setErrors(err.fields) },
              );
            }}
          >
            <FormFields fields={fields} values={values} setValues={setValues} errors={errors} />
            <fieldset>
              <legend className="mb-2 text-sm font-medium">{t("model.days")}</legend>
              <div className="grid grid-cols-7 gap-1.5">
                {days.map((d, i) => (
                  <div key={i} className="space-y-1 text-center">
                    <Label htmlFor={`day-${i}`} className="text-xs text-muted-foreground">
                      {WD(i + 1, locale)}
                    </Label>
                    <Input
                      id={`day-${i}`}
                      type="number"
                      min={0}
                      max={12}
                      step={0.25}
                      className="px-1 text-center"
                      value={d / 60}
                      onChange={(e) => setValues({ ...values, days: days.map((x, j) => (j === i ? Math.round(Number(e.target.value) * 60) : x)) })}
                    />
                  </div>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {t("model.daysHint")} · {t("model.weekly")}: <span className="tabular font-medium">{hm(days.reduce((s, x) => s + x, 0))}</span>
              </p>
            </fieldset>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={m.isPending}>
                {m.isPending && <Loader2 className="animate-spin" />} {t("common.save")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default function ModelsPage() {
  const { t } = useI18n();
  const { is } = useSession();
  const [edit, setEdit] = useState<string | null>(null);
  const q = useApi<Row[]>("/work-time-models");
  const canEdit = is("hr", "admin");
  return (
    <>
      <PageHeader
        title={t("model.title")}
        subtitle={t("model.subtitle")}
        actions={
          canEdit && (
            <Button onClick={() => setEdit("new")}>
              <Plus /> {t("model.new")}
            </Button>
          )
        }
      />
      <Q q={q} empty={<EmptyState title={t("state.empty")} />}>
        {(rows) => (
          <DataTable
            rows={rows}
            rowKey={(r) => r.id}
            caption={t("model.title")}
            columns={[
              { key: "n", header: t("common.name"), cell: (r) => <span className="font-medium">{r.name}</span> },
              { key: "k", header: t("model.kind"), cell: (r) => t(`model.kind.${r.kind}` as Key) },
              { key: "core", header: t("model.core"), cell: (r) => (r.coreStart ? `${r.coreStart.slice(0, 5)}–${r.coreEnd?.slice(0, 5)}` : "–"), mobile: false },
              { key: "cap", header: t("model.caps"), cell: (r) => <span className="tabular">+{hm(r.overtimeCapMinutes)} / −{hm(r.undertimeCapMinutes)}</span> },
              { key: "c", header: t("emp.tab.contracts"), align: "right", cell: (r) => <span className="tabular">{r.contractCount}</span> },
              ...(canEdit
                ? [
                    {
                      key: "x",
                      header: <span className="sr-only">{t("common.actions")}</span>,
                      align: "right" as const,
                      cell: (r: Row) => (
                        <Button size="sm" variant="ghost" onClick={() => setEdit(r.id)} aria-label={`${t("common.edit")}: ${r.name}`}>
                          <Pencil />
                        </Button>
                      ),
                    },
                  ]
                : []),
            ]}
          />
        )}
      </Q>
      {edit && <ModelDialog key={edit} id={edit} onClose={() => setEdit(null)} />}
    </>
  );
}
