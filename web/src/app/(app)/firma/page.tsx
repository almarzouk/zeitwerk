"use client";

import { useState } from "react";
import { Building2, Loader2, Scale } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader, Section } from "@/components/app/page";
import { FormFields, type Field } from "@/components/app/form";
import { Q } from "@/components/app/states";
import { useApi, useMutate } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { STATES } from "@/lib/states";

const KEYS = [
  "name",
  "street",
  "zip",
  "city",
  "stateCode",
  "industry",
  "maxDailyMinutes",
  "regularDailyMinutes",
  "minRestMinutes",
  "breakAfter6hMinutes",
  "breakAfter9hMinutes",
  "autoCloseAfterHours",
  "retentionMonths",
  "geoCaptureEnabled",
] as const;

function CompanyForm({ tenant }: { tenant: Schemas["Tenant"] }) {
  const { t } = useI18n();
  const { is, refetch } = useSession();
  const [values, setValues] = useState<Record<string, unknown>>(() => Object.fromEntries(KEYS.map((k) => [k, tenant[k]])));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const m = useMutate({ method: "PUT", path: "/tenant", invalidate: ["/tenant", "/me"], success: t("org.saved"), silentFields: true, onSuccess: () => refetch() });
  const company: Field[] = [
    { name: "name", label: t("common.name"), required: true, wide: true },
    { name: "street", label: t("org.street"), required: true, wide: true },
    { name: "zip", label: t("org.zip"), required: true },
    { name: "city", label: t("org.city"), required: true },
    { name: "stateCode", label: t("org.state"), type: "select", required: true, options: STATES },
    { name: "industry", label: t("org.industry") },
  ];
  const rules: Field[] = [
    { name: "maxDailyMinutes", label: t("org.maxDaily"), type: "number", min: 480, max: 720, step: 15, hint: t("org.maxDailyHint") },
    { name: "regularDailyMinutes", label: t("org.regularDaily"), type: "number", min: 240, max: 600, step: 15 },
    { name: "minRestMinutes", label: t("org.minRest"), type: "number", min: 540, max: 720, step: 30, hint: t("org.minRestHint") },
    { name: "breakAfter6hMinutes", label: t("org.break6"), type: "number", min: 30, max: 60, step: 5 },
    { name: "breakAfter9hMinutes", label: t("org.break9"), type: "number", min: 45, max: 90, step: 5 },
    { name: "autoCloseAfterHours", label: t("org.autoClose"), type: "number", min: 10, max: 24 },
    { name: "retentionMonths", label: t("org.retention"), type: "number", min: 24, max: 120, hint: t("org.retentionHint") },
    { name: "geoCaptureEnabled", label: t("org.geo"), type: "checkbox", wide: true, hint: t("org.geoHint") },
  ];
  const editable = is("admin");
  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        setErrors({});
        m.mutate(values, { onError: (err) => setErrors(err.fields) });
      }}
    >
      <fieldset disabled={!editable} className="grid gap-5 lg:grid-cols-2">
        <Section title={<span className="inline-flex items-center gap-2"><Building2 className="size-4" aria-hidden />{t("org.companyData")}</span>}>
          <FormFields fields={company} values={values} setValues={setValues} errors={errors} />
        </Section>
        <Section title={<span className="inline-flex items-center gap-2"><Scale className="size-4" aria-hidden />{t("org.rules")}</span>}>
          <FormFields fields={rules} values={values} setValues={setValues} errors={errors} />
        </Section>
      </fieldset>
      {editable && (
        <div className="flex justify-end">
          <Button type="submit" disabled={m.isPending}>
            {m.isPending && <Loader2 className="animate-spin" />} {t("common.save")}
          </Button>
        </div>
      )}
    </form>
  );
}

export default function CompanyPage() {
  const { t } = useI18n();
  const q = useApi<Schemas["Tenant"]>("/tenant");
  return (
    <>
      <PageHeader title={t("org.company")} subtitle={t("org.companySubtitle")} />
      <Q q={q}>{(tenant) => <CompanyForm tenant={tenant} />}</Q>
    </>
  );
}
