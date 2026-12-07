import type { Schemas } from "@/lib/api/client";
import type { useI18n } from "@/lib/i18n";

type Row = Schemas["ListProjectsRow"];

export function projectFields(t: ReturnType<typeof useI18n>["t"], customers: Schemas["ListCustomersRow"][]) {
  return [
    { name: "name", label: t("common.name"), required: true, wide: true },
    { name: "code", label: t("common.code"), required: true },
    { name: "customerId", label: t("proj.customer"), type: "select" as const, options: customers.map((c) => ({ value: c.id, label: c.name })) },
    { name: "budgetHours", label: t("proj.budgetHours"), type: "number" as const, min: 0, step: 1 },
    { name: "hourlyRate", label: t("proj.rate"), type: "number" as const, min: 0, step: 0.5, hint: "€" },
    { name: "startsOn", label: t("common.from"), type: "date" as const },
    { name: "endsOn", label: t("common.to"), type: "date" as const },
    { name: "billable", label: t("proj.billable"), type: "checkbox" as const },
    { name: "active", label: t("common.active"), type: "checkbox" as const },
  ];
}

export function projectToForm(p: Schemas["Project"] | Row) {
  return {
    name: p.name,
    code: p.code,
    customerId: p.customerId ?? "",
    budgetHours: p.budgetMinutes / 60,
    hourlyRate: p.hourlyRateCents / 100,
    startsOn: p.startsOn ?? "",
    endsOn: p.endsOn ?? "",
    billable: p.billable,
    active: p.active,
  };
}

export function projectTransform(v: Record<string, unknown>) {
  return {
    name: v.name,
    code: v.code,
    customerId: v.customerId || null,
    budgetMinutes: Math.round(Number(v.budgetHours ?? 0) * 60),
    hourlyRateCents: Math.round(Number(v.hourlyRate ?? 0) * 100),
    startsOn: v.startsOn || null,
    endsOn: v.endsOn || null,
    billable: Boolean(v.billable),
    active: Boolean(v.active),
  };
}

