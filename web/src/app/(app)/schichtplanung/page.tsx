"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CalendarRange, ChevronRight, CircleAlert, MapPin, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader, StatusBadge } from "@/components/app/page";
import { FormDialog, NativeSelect } from "@/components/app/form";
import { EmptyState, Q } from "@/components/app/states";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { addDays, fmtDate, isoWeek, todayISO, weekStart } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

export default function PlansPage() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [loc, setLoc] = useState("");
  const [open, setOpen] = useState(false);
  const thisWeek = weekStart(todayISO());
  const locations = useApi<Schemas["ListLocationsRow"][]>("/locations");
  const teams = useApi<Schemas["ListTeamsRow"][]>("/teams");
  const q = useApi<Schemas["ListShiftPlansRow"][]>("/shift-plans", { locationId: loc || undefined, from: addDays(thisWeek, -28), to: addDays(thisWeek, 56) });
  return (
    <>
      <PageHeader
        title={t("plan.title")}
        subtitle={t("plan.subtitle")}
        actions={
          <>
            {(locations.data?.length ?? 0) > 1 && (
              <NativeSelect className="w-52" value={loc} onChange={(e) => setLoc(e.target.value)} aria-label={t("common.location")}>
                <option value="">{t("common.allLocations")}</option>
                {locations.data?.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </NativeSelect>
            )}
            <Button onClick={() => setOpen(true)} data-testid="new-plan">
              <Plus /> {t("plan.new")}
            </Button>
          </>
        }
      />
      <Q q={q} empty={<EmptyState title={t("plan.empty")} />}>
        {(rows) => (
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {rows
              .slice()
              .sort((a, b) => b.weekStart.localeCompare(a.weekStart))
              .map((p) => (
                <li key={p.id}>
                  <Link
                    href={`/schichtplanung/${p.id}`}
                    className={`group flex h-full flex-col rounded-2xl border bg-card p-4 shadow-[var(--shadow-card)] transition hover:border-primary/40 ${p.weekStart === thisWeek ? "ring-2 ring-primary/30" : ""}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-lg font-semibold tracking-tight">{t("plan.week", { n: isoWeek(p.weekStart) })}</p>
                        <p className="tabular text-sm text-muted-foreground">
                          {fmtDate(p.weekStart, locale)} – {fmtDate(addDays(p.weekStart, 6), locale)}
                        </p>
                      </div>
                      <StatusBadge status={p.status} />
                    </div>
                    <p className="mt-3 flex items-center gap-1.5 text-sm text-muted-foreground">
                      <MapPin className="size-3.5" aria-hidden /> {p.locationName}
                    </p>
                    <div className="mt-auto flex items-center gap-4 pt-4 text-sm">
                      <span className="inline-flex items-center gap-1.5">
                        <CalendarRange className="size-4 text-muted-foreground" aria-hidden /> {t("plan.shiftsN", { n: p.shiftCount })}
                      </span>
                      {p.openCount > 0 && (
                        <span className="inline-flex items-center gap-1.5 text-warning">
                          <CircleAlert className="size-4" aria-hidden /> {t("plan.openN", { n: p.openCount })}
                        </span>
                      )}
                      <ChevronRight className="ml-auto size-4 text-muted-foreground transition group-hover:translate-x-0.5" aria-hidden />
                    </div>
                  </Link>
                </li>
              ))}
          </ul>
        )}
      </Q>
      <FormDialog<Schemas["ShiftPlan"]>
        open={open}
        onOpenChange={setOpen}
        title={t("plan.new")}
        path="/shift-plans"
        initial={{ locationId: loc || locations.data?.[0]?.id || "", teamId: "", weekStart: addDays(thisWeek, 7), copyFromPrevious: true, fromRequirements: false }}
        transform={(v) => ({ ...v, teamId: v.teamId || null, weekStart: weekStart(String(v.weekStart)) })}
        fields={[
          { name: "locationId", label: t("common.location"), type: "select", required: true, options: (locations.data ?? []).map((l) => ({ value: l.id, label: l.name })) },
          { name: "teamId", label: t("common.team"), type: "select", options: (teams.data ?? []).map((x) => ({ value: x.id, label: x.name })) },
          { name: "weekStart", label: t("plan.weekStart"), type: "date", required: true, hint: t("plan.weekStartHint") },
          { name: "copyFromPrevious", label: t("plan.copyPrevious"), type: "checkbox", wide: true },
          { name: "fromRequirements", label: t("plan.fromRequirements"), type: "checkbox", wide: true },
        ]}
        invalidate={["/shift-plans"]}
        success={t("plan.created")}
        submitLabel={t("plan.new")}
        onDone={(p) => router.push(`/schichtplanung/${p.id}`)}
      />
    </>
  );
}
