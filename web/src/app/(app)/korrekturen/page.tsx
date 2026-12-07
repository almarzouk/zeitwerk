"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Plus, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader, StatusBadge } from "@/components/app/page";
import { DataTable } from "@/components/app/data-table";
import { ActionButton, FormFields, fromLocalInput, type Field } from "@/components/app/form";
import { EmptyState, Q } from "@/components/app/states";
import { useApi, useMutate } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { fmtDate, fmtDateTime, fmtTime, todayISO } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";

type Row = Schemas["ListCorrectionsRow"];

function NewCorrection({ open, onOpenChange, day: initialDay }: { open: boolean; onOpenChange: (o: boolean) => void; day?: string }) {
  const { t, locale } = useI18n();
  const [v, setV] = useState<Record<string, unknown>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (open) {
      setV({ kind: "add", day: initialDay ?? todayISO(), start: "08:00", end: "16:30", breakMinutes: 30, reason: "", originalEntryId: "" });
      setErrors({});
    }
  }, [open, initialDay]);
  const day = String(v.day ?? "");
  const days = useApi<Schemas["DaySummary"][]>(open && day ? "/time/days" : null, { from: day, to: day });
  const entries = days.data?.[0]?.entries ?? [];
  const m = useMutate<Record<string, unknown>, Schemas["TimeCorrection"]>({
    path: "/corrections",
    invalidate: ["/corrections", "/time", "/dashboard"],
    success: t("corr.created"),
    silentFields: true,
    onSuccess: () => onOpenChange(false),
  });
  const kind = String(v.kind);
  const fields: Field[] = [
    {
      name: "kind",
      label: t("corr.kind"),
      type: "select",
      required: true,
      wide: true,
      options: (["add", "change", "delete"] as const).map((k) => ({ value: k, label: t(`corr.kind.${k}` as Key) })),
    },
    { name: "day", label: t("corr.workDate"), type: "date", required: true },
    {
      name: "originalEntryId",
      label: t("corr.original"),
      type: "select",
      required: true,
      when: () => kind !== "add",
      options: entries.map((e) => ({ value: e.id, label: `${fmtTime(e.startedAt, locale)} – ${e.endedAt ? fmtTime(e.endedAt, locale) : "…"}` })),
    },
    { name: "start", label: t("corr.start"), type: "time", required: true, when: () => kind !== "delete" },
    { name: "end", label: t("corr.end"), type: "time", required: true, when: () => kind !== "delete" },
    { name: "breakMinutes", label: t("corr.breakMinutes"), type: "number", min: 0, max: 240, when: () => kind !== "delete" },
    { name: "reason", label: t("common.reason"), type: "textarea", required: true, wide: true, placeholder: t("corr.reasonHint") },
  ];
  const submit = () => {
    const endDay = String(v.end) <= String(v.start) ? new Date(new Date(`${day}T12:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10) : day;
    m.mutate(
      {
        kind,
        originalEntryId: kind === "add" ? null : v.originalEntryId || null,
        startedAt: kind === "delete" ? null : fromLocalInput(`${day}T${v.start}`),
        endedAt: kind === "delete" ? null : fromLocalInput(`${endDay}T${v.end}`),
        breakMinutes: kind === "delete" ? 0 : Number(v.breakMinutes ?? 0),
        reason: v.reason,
      },
      { onError: (e) => setErrors(e.fields) },
    );
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("corr.new")}</DialogTitle>
            <DialogDescription>{t("corr.subtitle")}</DialogDescription>
          </DialogHeader>
          <FormFields fields={fields} values={v} setValues={setV} errors={errors} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={m.isPending}>
              {t("corr.new")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CorrectionsInner() {
  const { t, locale } = useI18n();
  const params = useSearchParams();
  const [open, setOpen] = useState(params.get("neu") === "1");
  const q = useApi<Row[]>("/corrections", { pageSize: 100 });
  return (
    <>
      <PageHeader
        title={t("corr.title")}
        subtitle={t("corr.subtitle")}
        actions={
          <Button onClick={() => setOpen(true)} data-testid="new-correction">
            <Plus /> {t("corr.new")}
          </Button>
        }
      />
      <Q q={q} empty={<EmptyState title={t("corr.empty")} />}>
        {(rows) => (
          <DataTable
            rows={rows}
            rowKey={(r) => r.id}
            caption={t("corr.title")}
            columns={[
              { key: "day", header: t("corr.workDate"), cell: (r) => fmtDate(r.workDate, locale) },
              { key: "kind", header: t("corr.kind"), cell: (r) => t(`corr.kind.${r.kind}` as Key) },
              {
                key: "time",
                header: t("common.time"),
                cell: (r) => (r.startedAt ? `${fmtTime(r.startedAt, locale)} – ${fmtTime(r.endedAt, locale)}` : "–"),
              },
              { key: "reason", header: t("common.reason"), cell: (r) => <span className="line-clamp-2 text-muted-foreground">{r.reason}</span> },
              { key: "status", header: t("common.status"), cell: (r) => <StatusBadge status={r.status} /> },
              {
                key: "decided",
                header: t("corr.decided"),
                cell: (r) => (r.decidedAt ? <span title={r.decisionNote}>{fmtDateTime(r.decidedAt, locale)}</span> : "–"),
              },
              {
                key: "act",
                header: <span className="sr-only">{t("common.actions")}</span>,
                align: "right",
                cell: (r) =>
                  r.status === "pending" ? (
                    <ActionButton
                      label={t("common.withdraw")}
                      variant="outline"
                      icon={<Undo2 />}
                      path={`/corrections/${r.id}/withdraw`}
                      invalidate={["/corrections"]}
                      success={t("corr.withdrawn")}
                    />
                  ) : null,
              },
            ]}
          />
        )}
      </Q>
      <NewCorrection open={open} onOpenChange={setOpen} day={params.get("tag") ?? undefined} />
    </>
  );
}

export default function CorrectionsPage() {
  return (
    <Suspense>
      <CorrectionsInner />
    </Suspense>
  );
}
