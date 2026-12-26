"use client";

import { useState } from "react";
import { CalendarPlus, Copy, MapPin, Repeat2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/app/page";
import { WeekPicker } from "@/components/app/pickers";
import { FormDialog } from "@/components/app/form";
import { EmptyState, Q } from "@/components/app/states";
import { ShiftLine } from "@/components/instrument/gauge";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { addDays, fmtLongDay, fmtTime, hm, todayISO, weekStart } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Shift = Schemas["ListMyShiftsRow"];

function berlinDay(ts: string) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date(ts));
}

function IcalDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useI18n();
  const q = useApi<Schemas["Token"]>(open ? "/me/ical-token" : null);
  const url = q.data ? `${typeof window === "undefined" ? "" : window.location.origin}/api/v1/ical/${q.data.token}` : "";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("shifts.ical")}</DialogTitle>
          <DialogDescription>{t("shifts.icalHint")}</DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <Input readOnly value={url} aria-label={t("shifts.ical")} onFocus={(e) => e.target.select()} />
          <Button
            variant="outline"
            disabled={!url}
            onClick={() => navigator.clipboard.writeText(url).then(() => toast.success(t("common.copied")))}
            aria-label={t("common.copy")}
          >
            <Copy />
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function MyShiftsPage() {
  const { t, locale } = useI18n();
  const [start, setStart] = useState(weekStart(todayISO()));
  const [ical, setIcal] = useState(false);
  const [swap, setSwap] = useState<Shift | null>(null);
  const q = useApi<Shift[]>("/my/shifts", { from: start, to: addDays(start, 13) });
  const colleagues = useApi<Schemas["Colleague"][]>(swap ? "/my/colleagues" : null);
  const today = todayISO();
  const days = Array.from({ length: 14 }, (_, i) => addDays(start, i));
  return (
    <>
      <PageHeader
        title={t("shifts.title")}
        subtitle={t("shifts.subtitle")}
        actions={
          <>
            <WeekPicker start={start} onChange={setStart} />
            <Button variant="outline" onClick={() => setIcal(true)}>
              <CalendarPlus /> {t("shifts.ical")}
            </Button>
          </>
        }
      />
      <Q q={q}>
        {(shifts) =>
          shifts.length === 0 ? (
            <EmptyState title={t("shifts.empty")} />
          ) : (
            <ol className="grid gap-3 md:grid-cols-2">
              {days.map((d) => {
                const list = shifts.filter((s) => berlinDay(s.startsAt) === d);
                if (!list.length) return null;
                return (
                  <li key={d} className={cn("rounded-xl bg-card p-4", d === today && "bg-accent")}>
                    <p className={cn("mb-3 font-bold tracking-tight", d === today && "text-primary")}>{fmtLongDay(d, locale)}</p>
                    <ul className="space-y-2">
                      {list.map((s) => {
                        const mins = (new Date(s.endsAt).getTime() - new Date(s.startsAt).getTime()) / 60000 - s.breakMinutes;
                        return (
                          <li key={s.assignmentId} className="flex items-center gap-3">
                            <div className="min-w-0 flex-1">
                              <ShiftLine from={s.startsAt} to={s.endsAt} color={s.color} />
                              <p className="tabular mt-1.5 text-xl font-extrabold tracking-tight">
                                {fmtTime(s.startsAt, locale)}–{fmtTime(s.endsAt, locale)}
                              </p>
                              <p className="truncate text-sm text-muted-foreground">
                                {s.templateName || t("shifts.shift")} · {hm(mins)}
                              </p>
                              <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted-foreground">
                                <MapPin className="size-3" aria-hidden /> {s.locationName}
                              </p>
                            </div>
                            {s.startsAt > new Date().toISOString() && (
                              <Button size="sm" variant="ghost" onClick={() => setSwap(s)} aria-label={t("shifts.swap")}>
                                <Repeat2 /> <span className="hidden sm:inline">{t("shifts.swap")}</span>
                              </Button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </li>
                );
              })}
            </ol>
          )
        }
      </Q>
      <IcalDialog open={ical} onOpenChange={setIcal} />
      <FormDialog
        open={swap !== null}
        onOpenChange={(o) => !o && setSwap(null)}
        title={t("shifts.swap")}
        description={swap ? `${fmtLongDay(berlinDay(swap.startsAt), locale)}, ${fmtTime(swap.startsAt, locale)}–${fmtTime(swap.endsAt, locale)}` : undefined}
        path="/swaps"
        initial={{ toEmployeeId: "", message: "" }}
        transform={(v) => ({ ...v, assignmentId: swap?.assignmentId })}
        fields={[
          {
            name: "toEmployeeId",
            label: t("swap.to"),
            type: "select",
            required: true,
            wide: true,
            options: (colleagues.data ?? []).map((c) => ({ value: c.id, label: c.name })),
          },
          { name: "message", label: t("swap.message"), type: "textarea", wide: true },
        ]}
        invalidate={["/swaps", "/my/shifts"]}
        success={t("swap.requested")}
        submitLabel={t("shifts.swap")}
      />
    </>
  );
}
