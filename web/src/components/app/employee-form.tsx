import type { Field } from "@/components/app/form";
import type { Schemas } from "@/lib/api/client";
import type { Key } from "@/lib/i18n";

type T = (k: Key, v?: Record<string, string | number>) => string;

export function employeeFields(
  t: T,
  teams: Schemas["ListTeamsRow"][],
  deps: Schemas["ListDepartmentsRow"][],
  locs: Schemas["ListLocationsRow"][],
): Field[] {
  return [
    { name: "firstName", label: t("emp.firstName"), required: true },
    { name: "lastName", label: t("emp.lastName"), required: true },
    { name: "personnelNo", label: t("common.personnelNo"), required: true },
    { name: "jobTitle", label: t("emp.job") },
    { name: "email", label: t("common.email"), type: "email" },
    { name: "phone", label: t("common.phone") },
    { name: "birthDate", label: t("emp.birthDate"), type: "date" },
    { name: "entryDate", label: t("emp.entry"), type: "date", required: true },
    { name: "street", label: t("emp.street"), wide: true },
    { name: "zip", label: t("emp.zip") },
    { name: "city", label: t("emp.city") },
    { name: "locationId", label: t("common.location"), type: "select", required: true, options: locs.map((l) => ({ value: l.id, label: l.name })) },
    { name: "teamId", label: t("common.team"), type: "select", options: teams.map((x) => ({ value: x.id, label: x.name })) },
    { name: "departmentId", label: t("emp.department"), type: "select", wide: true, options: deps.map((d) => ({ value: d.id, label: d.name })) },
  ];
}

export function employeeTransform(v: Record<string, unknown>) {
  const s = (k: string) => String(v[k] ?? "");
  return {
    firstName: s("firstName"),
    lastName: s("lastName"),
    personnelNo: s("personnelNo"),
    jobTitle: s("jobTitle"),
    email: s("email"),
    phone: s("phone"),
    birthDate: s("birthDate") || null,
    entryDate: s("entryDate"),
    street: s("street"),
    zip: s("zip"),
    city: s("city"),
    locationId: s("locationId") || null,
    teamId: s("teamId") || null,
    departmentId: s("departmentId") || null,
  };
}
