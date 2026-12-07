"use client";

import { Award, Hand, MapPin } from "lucide-react";
import { PageHeader } from "@/components/app/page";
import { ActionButton } from "@/components/app/form";
import { EmptyState, Q } from "@/components/app/states";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { fmtLongDay, fmtTime, hm } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

export default function OpenShiftsPage() {
  const { t, locale } = useI18n();
  const q = useApi<Schemas["ListOpenShiftsRow"][]>("/my/open-shifts");
  return (
    <>
      <PageHeader title={t("shifts.open")} subtitle={t("shifts.openSubtitle")} />
      <Q q={q} empty={<EmptyState title={t("shifts.openEmpty")} />}>
        {(rows) => (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {rows.map((s) => {
              const mins = (new Date(s.endsAt).getTime() - new Date(s.startsAt).getTime()) / 60000 - s.breakMinutes;
              const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date(s.startsAt));
              return (
                <li key={s.id} className="flex flex-col rounded-2xl border bg-card p-4 shadow-[var(--shadow-card)]">
                  <p className="text-sm font-medium text-muted-foreground">{fmtLongDay(day, locale)}</p>
                  <p className="tabular mt-1 text-2xl font-semibold tracking-tight">
                    {fmtTime(s.startsAt, locale)}–{fmtTime(s.endsAt, locale)}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {s.templateName || t("shifts.shift")} · {hm(mins)}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2 text-xs">
                    <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1">
                      <MapPin className="size-3" aria-hidden /> {s.locationName}
                    </span>
                    {s.qualificationName && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-info-soft px-2 py-1 text-info">
                        <Award className="size-3" aria-hidden /> {s.qualificationName}
                      </span>
                    )}
                  </div>
                  {s.note && <p className="mt-2 text-sm">{s.note}</p>}
                  <div className="mt-4 flex justify-end pt-1">
                    <ActionButton
                      label={t("shifts.claim")}
                      icon={<Hand />}
                      path={`/shifts/${s.id}/claim`}
                      invalidate={["/my/open-shifts", "/my/shifts"]}
                      success={t("shifts.claimed")}
                      testId="claim-shift"
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Q>
    </>
  );
}
