"use client";

import { useState } from "react";
import { Plus, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader, Section } from "@/components/app/page";
import { ActionButton, FormDialog, NativeSelect } from "@/components/app/form";
import { EmptyState, Q } from "@/components/app/states";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { currentYM, fmtLongDay } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { stateName } from "@/lib/states";

/** The calendar name often already contains the state; then it is not said twice. */
function calendarTitle(c: Schemas["ListHolidayCalendarsRow"]) {
  const state = stateName(c.stateCode);
  return c.name.includes(state) ? c.name : `${c.name} · ${state}`;
}

export default function HolidaysPage() {
  const { t, locale } = useI18n();
  const { is } = useSession();
  const [year, setYear] = useState(currentYM().year);
  const [cal, setCal] = useState("");
  const [add, setAdd] = useState(false);
  const cals = useApi<Schemas["ListHolidayCalendarsRow"][]>("/holiday-calendars");
  const calId = cal || cals.data?.[0]?.id || "";
  const q = useApi<Schemas["PublicHoliday"][]>(calId ? `/holiday-calendars/${calId}/holidays` : null, { year });
  const admin = is("admin");
  return (
    <>
      <PageHeader
        title={t("hol.title")}
        subtitle={t("hol.subtitle")}
        actions={
          <>
            {(cals.data?.length ?? 0) > 1 && (
              <NativeSelect className="w-56" value={calId} onChange={(e) => setCal(e.target.value)} aria-label={t("loc.holidayCalendar")}>
                {cals.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            )}
            <div className="flex gap-1 rounded-xl border bg-card p-1">
              {[year - 1, year, year + 1].map((y) => (
                <Button key={y} size="sm" variant={y === year ? "default" : "ghost"} onClick={() => setYear(y)}>
                  {y}
                </Button>
              ))}
            </div>
          </>
        }
      />
      <Section
        title={cals.data?.find((c) => c.id === calId) ? calendarTitle(cals.data.find((c) => c.id === calId)!) : t("hol.title")}
        actions={
          admin &&
          calId && (
            <div className="flex flex-wrap gap-2">
              <ActionButton
                label={t("hol.generate", { year })}
                variant="outline"
                icon={<Sparkles />}
                path={`/holiday-calendars/${calId}/generate?year=${year}`}
                description={t("hol.generateHint")}
                invalidate={["/holiday-calendars"]}
                success={t("hol.generated")}
              />
              <Button size="sm" onClick={() => setAdd(true)}>
                <Plus /> {t("hol.add")}
              </Button>
            </div>
          )
        }
        pad={false}
      >
        <Q q={q} empty={<div className="p-5"><EmptyState title={t("hol.empty")} /></div>}>
          {(rows) => (
            <ul className="py-2">
              {rows.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-5 py-3">
                  <span className="tabular w-full shrink-0 text-sm sm:w-56 text-muted-foreground">{fmtLongDay(h.day, locale)}</span>
                  <span className="flex-1 text-sm font-medium">
                    {h.name}
                    {h.halfDay && <span className="ml-2 rounded-md bg-muted px-1.5 py-0.5 text-xs font-normal">{t("hol.halfDay")}</span>}
                  </span>
                  {admin && (
                    <ActionButton
                      label={t("common.delete")}
                      title={t("common.deleteConfirm")}
                      variant="ghost"
                      icon={<Trash2 />}
                      method="DELETE"
                      path={`/holidays/${h.id}`}
                      invalidate={["/holiday-calendars"]}
                      success={t("common.deleted")}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </Q>
      </Section>
      <FormDialog
        open={add}
        onOpenChange={setAdd}
        title={t("hol.add")}
        path={`/holiday-calendars/${calId}/holidays`}
        initial={{ name: "", day: `${year}-12-24`, halfDay: false }}
        fields={[
          { name: "name", label: t("common.name"), required: true, wide: true },
          { name: "day", label: t("common.date"), type: "date", required: true },
          { name: "halfDay", label: t("hol.halfDay"), type: "checkbox" },
        ]}
        transform={(v) => ({ ...v, halfDay: Boolean(v.halfDay) })}
        invalidate={["/holiday-calendars"]}
        success={t("hol.saved")}
      />
    </>
  );
}
