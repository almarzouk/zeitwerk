"use client";

import { CrudPage } from "@/components/app/crud";
import { StatusBadge } from "@/components/app/page";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { hm } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

type Row = Schemas["ShiftTemplate"];

export default function TemplatesPage() {
  const { t } = useI18n();
  const locations = useApi<Schemas["ListLocationsRow"][]>("/locations");
  const locName = (id: string | null) => (id ? (locations.data?.find((l) => l.id === id)?.name ?? "") : t("common.allLocations"));
  return (
    <CrudPage<Row>
      title={t("tmpl.title")}
      subtitle={t("tmpl.subtitle")}
      newLabel={t("tmpl.new")}
      path="/shift-templates"
      saved={t("tmpl.saved")}
      columns={[
        {
          key: "name",
          header: t("common.name"),
          cell: (r) => (
            <span className="inline-flex items-center gap-2 font-medium">
              <span className="size-3 rounded" style={{ background: r.color }} aria-hidden />
              {r.name} <span className="text-xs font-normal text-muted-foreground">{r.code}</span>
            </span>
          ),
        },
        { key: "time", header: t("common.time"), cell: (r) => <span className="tabular">{r.startTime.slice(0, 5)}–{r.endTime.slice(0, 5)}</span> },
        { key: "break", header: t("common.break"), align: "right", cell: (r) => <span className="tabular">{hm(r.breakMinutes)}</span> },
        { key: "loc", header: t("common.location"), cell: (r) => locName(r.locationId) },
        { key: "active", header: t("common.status"), cell: (r) => <StatusBadge status={r.active ? "approved" : "withdrawn"} label={r.active ? t("common.active") : t("common.inactive")} /> },
      ]}
      fields={[
        { name: "name", label: t("common.name"), required: true },
        { name: "code", label: t("common.code"), required: true },
        { name: "startTime", label: t("tmpl.start"), type: "time", required: true },
        { name: "endTime", label: t("tmpl.end"), type: "time", required: true },
        { name: "breakMinutes", label: t("tmpl.break"), type: "number", min: 0, max: 120, step: 5 },
        { name: "color", label: t("common.color"), type: "color" },
        { name: "locationId", label: t("common.location"), type: "select", wide: true, options: (locations.data ?? []).map((l) => ({ value: l.id, label: l.name })) },
        { name: "active", label: t("common.active"), type: "checkbox" },
      ]}
      empty={{ name: "", code: "", startTime: "08:00", endTime: "16:30", breakMinutes: 30, color: "#3048c9", locationId: locations.data?.[0]?.id ?? "", active: true }}
      toForm={(r) => ({ ...r, locationId: r.locationId ?? "", startTime: r.startTime.slice(0, 5), endTime: r.endTime.slice(0, 5) })}
      transform={(v) => ({ name: v.name, code: v.code, startTime: v.startTime, endTime: v.endTime, breakMinutes: Number(v.breakMinutes ?? 0), color: v.color, locationId: v.locationId || null, active: Boolean(v.active) })}
    />
  );
}
