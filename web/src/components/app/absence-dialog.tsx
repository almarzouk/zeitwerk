"use client";

import { useEffect, useState } from "react";
import { CalendarCheck2, Info, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormFields, type Field } from "@/components/app/form";
import { useApi, useMutate } from "@/lib/api/hooks";
import { api, type Schemas } from "@/lib/api/client";
import { addDays, fmtDate, num, todayISO } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

/** AbsenceDialog requests an absence with a live preview of days and balance. */
export function AbsenceDialog({
  open,
  onOpenChange,
  employeeId,
  employees,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  employeeId?: string | null;
  employees?: { id: string; name: string }[];
}) {
  const { t, locale } = useI18n();
  const types = useApi<Schemas["AbsenceType"][]>(open ? "/absence-types" : null);
  const [v, setV] = useState<Record<string, unknown>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<Schemas["AbsencePreview"] | null>(null);
  const [previewErr, setPreviewErr] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      const start = addDays(todayISO(), 14);
      setV({ typeId: "", startDate: start, endDate: addDays(start, 4), halfDayStart: false, halfDayEnd: false, note: "", employeeId: employeeId ?? "" });
      setErrors({});
      setPreview(null);
    }
  }, [open, employeeId]);
  useEffect(() => {
    if (!open && types.data) return;
    if (open && types.data && !v.typeId) {
      const urlaub = types.data.find((x) => x.code === "URL") ?? types.data[0];
      if (urlaub) setV((p) => ({ ...p, typeId: urlaub.id }));
    }
  }, [open, types.data, v.typeId]);

  const body = () => ({
    typeId: v.typeId,
    startDate: v.startDate,
    endDate: v.endDate,
    halfDayStart: Boolean(v.halfDayStart),
    halfDayEnd: Boolean(v.halfDayEnd),
    note: v.note ?? "",
    employeeId: v.employeeId || null,
    substituteEmployeeId: null,
  });

  useEffect(() => {
    if (!open || !v.typeId || !v.startDate || !v.endDate) return;
    const ctl = new AbortController();
    const id = setTimeout(() => {
      api<Schemas["AbsencePreview"]>("/absences/preview", { method: "POST", body: body(), signal: ctl.signal })
        .then((p) => {
          setPreview(p);
          setPreviewErr(null);
        })
        .catch((e) => {
          if (e?.name !== "AbortError") {
            setPreview(null);
            setPreviewErr(e.message);
          }
        });
    }, 250);
    return () => {
      clearTimeout(id);
      ctl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, v.typeId, v.startDate, v.endDate, v.halfDayStart, v.halfDayEnd, v.employeeId]);

  const m = useMutate({
    path: "/absences",
    invalidate: ["/absences", "/entitlements", "/dashboard", "/time"],
    success: t("abs.created"),
    silentFields: true,
    onSuccess: () => onOpenChange(false),
  });
  const selected = types.data?.find((x) => x.id === v.typeId);
  const fields: Field[] = [
    ...(employees
      ? [{ name: "employeeId", label: t("common.employee"), type: "select" as const, required: true, wide: true, options: employees.map((e) => ({ value: e.id, label: e.name })) }]
      : []),
    {
      name: "typeId",
      label: t("abs.type"),
      type: "select",
      required: true,
      wide: true,
      options: (types.data ?? []).map((x) => ({ value: x.id, label: x.name })),
    },
    { name: "startDate", label: t("abs.start"), type: "date", required: true },
    { name: "endDate", label: t("abs.end"), type: "date", required: true },
    { name: "halfDayStart", label: t("abs.halfStart"), type: "checkbox" },
    { name: "halfDayEnd", label: t("abs.halfEnd"), type: "checkbox" },
    { name: "note", label: t("common.note"), type: "textarea", wide: true },
  ];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            setErrors({});
            m.mutate(body(), { onError: (err) => setErrors(err.fields) });
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("abs.new")}</DialogTitle>
            <DialogDescription>{t("abs.subtitle")}</DialogDescription>
          </DialogHeader>
          <FormFields fields={fields} values={v} setValues={setV} errors={errors} />
          <div className="rounded-xl border bg-muted/40 p-4 text-sm" aria-live="polite">
            <p className="mb-2 flex items-center gap-2 text-xs font-semibold text-muted-foreground">
              <CalendarCheck2 className="size-4" aria-hidden /> {t("abs.preview")}
            </p>
            {preview ? (
              <ul className="space-y-1">
                <li className="text-base font-semibold">{t("abs.previewDays", { days: num(preview.days, locale, preview.days % 1 ? 1 : 0) })}</li>
                {selected?.deductsVacation && (
                  <li>{t("abs.previewRemaining", { n: num(preview.balance.remaining - preview.days, locale, 1) })}</li>
                )}
                {preview.holidays.length > 0 && <li className="text-muted-foreground">{t("abs.previewHolidays", { list: preview.holidays.join(", ") })}</li>}
                {preview.teamAbsent.length > 0 && <li className="text-warning">{t("abs.previewTeam", { list: preview.teamAbsent.join(", ") })}</li>}
                {preview.conflicts > 0 && <li className="text-warning">{t("abs.previewConflicts", { n: preview.conflicts })}</li>}
              </ul>
            ) : previewErr ? (
              <p className="flex items-center gap-2 text-destructive">
                <Info className="size-4" aria-hidden /> {previewErr}
              </p>
            ) : (
              <Loader2 className="size-4 animate-spin text-muted-foreground" />
            )}
            {v.startDate ? (
              <p className="mt-2 text-xs text-muted-foreground">
                {fmtDate(String(v.startDate), locale)} – {fmtDate(String(v.endDate), locale)}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={m.isPending} data-testid="submit-absence">
              {m.isPending && <Loader2 className="animate-spin" />}
              {t("abs.new")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
