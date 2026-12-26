"use client";

import { useState } from "react";
import { Copy, KeyRound, Pencil, Plus, Tablet, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PageHeader, StatusBadge } from "@/components/app/page";
import { DataTable } from "@/components/app/data-table";
import { FormDialog } from "@/components/app/form";
import { EmptyState, Q } from "@/components/app/states";
import { useApi, useMutate } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { fmtDateTime } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

type Row = Schemas["ListTerminalsRow"];

function KeyDialog({ value, onClose }: { value: string; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("term.keyTitle")}</DialogTitle>
          <DialogDescription>{t("term.keyHint")}</DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <Input readOnly value={value} className="font-mono text-xs" onFocus={(e) => e.target.select()} aria-label={t("term.key")} />
          <Button variant="outline" onClick={() => navigator.clipboard.writeText(value).then(() => toast.success(t("common.copied")))} aria-label={t("common.copy")}>
            <Copy />
          </Button>
        </div>
        <p className="flex items-start gap-2 rounded-lg bg-accent p-3 text-sm font-medium">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {t("term.keyOnce")}
        </p>
        <DialogFooter>
          <Button onClick={onClose}>{t("common.close")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function TerminalsPage() {
  const { t, locale } = useI18n();
  const [edit, setEdit] = useState<Row | "new" | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const q = useApi<Row[]>("/terminals");
  const locs = useApi<Schemas["ListLocationsRow"][]>("/locations");
  const rotate = useMutate<{ id: string }, Schemas["Token"]>({ path: (i) => `/terminals/${i.id}/rotate-key`, invalidate: ["/terminals"], onSuccess: (out) => setKey(out.token) });
  return (
    <>
      <PageHeader
        title={t("term.title")}
        subtitle={t("term.subtitle")}
        actions={
          <Button onClick={() => setEdit("new")}>
            <Plus /> {t("term.new")}
          </Button>
        }
      />
      <Q q={q} empty={<EmptyState title={t("term.empty")} />}>
        {(rows) => (
          <DataTable
            rows={rows}
            rowKey={(r) => r.id}
            caption={t("term.title")}
            columns={[
              {
                key: "n",
                header: t("common.name"),
                cell: (r) => (
                  <span className="inline-flex items-center gap-2 font-medium">
                    <Tablet className="size-4 text-muted-foreground" aria-hidden /> {r.name}
                  </span>
                ),
              },
              { key: "l", header: t("common.location"), cell: (r) => r.locationName },
              { key: "k", header: t("term.key"), cell: (r) => <code className="text-xs text-muted-foreground">{r.keyPrefix}…</code>, mobile: false },
              { key: "s", header: t("term.lastSeen"), cell: (r) => (r.lastSeenAt ? fmtDateTime(r.lastSeenAt, locale) : t("term.never")) },
              { key: "a", header: t("common.status"), cell: (r) => <StatusBadge status={r.active ? "approved" : "withdrawn"} label={r.active ? t("common.active") : t("common.inactive")} /> },
              {
                key: "x",
                header: <span className="sr-only">{t("common.actions")}</span>,
                align: "right",
                cell: (r) => (
                  <div className="flex justify-end gap-1">
                    <Button size="sm" variant="ghost" onClick={() => rotate.mutate({ id: r.id })} disabled={rotate.isPending} aria-label={`${t("term.rotate")}: ${r.name}`}>
                      <KeyRound /> <span className="hidden lg:inline">{t("term.rotate")}</span>
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setEdit(r)} aria-label={`${t("common.edit")}: ${r.name}`}>
                      <Pencil />
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        )}
      </Q>
      <FormDialog<Schemas["TerminalWithKey"] | Schemas["UpdateTerminalRow"]>
        key={edit === "new" ? "new" : edit?.id}
        open={edit !== null}
        onOpenChange={(o) => !o && setEdit(null)}
        title={edit === "new" ? t("term.new") : t("common.edit")}
        method={edit === "new" ? "POST" : "PUT"}
        path={edit && edit !== "new" ? `/terminals/${edit.id}` : "/terminals"}
        initial={edit && edit !== "new" ? { name: edit.name, locationId: edit.locationId, active: edit.active } : { name: "", locationId: locs.data?.[0]?.id ?? "", active: true }}
        fields={[
          { name: "name", label: t("common.name"), required: true, wide: true, placeholder: t("term.namePlaceholder") },
          { name: "locationId", label: t("common.location"), type: "select", required: true, options: (locs.data ?? []).map((l) => ({ value: l.id, label: l.name })) },
          { name: "active", label: t("common.active"), type: "checkbox" },
        ]}
        transform={(v) => ({ ...v, active: Boolean(v.active) })}
        invalidate={["/terminals"]}
        success={t("term.saved")}
        onDone={(out) => {
          if (out && "key" in out) setKey(out.key);
        }}
      />
      {key && <KeyDialog value={key} onClose={() => setKey(null)} />}
    </>
  );
}
