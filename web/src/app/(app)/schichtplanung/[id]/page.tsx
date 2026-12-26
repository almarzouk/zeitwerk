"use client";

import { use, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Lock, Plus, Send, ShieldCheck, Trash2, UserMinus, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader, Section, StatusBadge } from "@/components/app/page";
import { ActionButton, FormDialog, NativeSelect, type Field } from "@/components/app/form";
import { Q } from "@/components/app/states";
import { useApi, useMutate } from "@/lib/api/hooks";
import { ApiError, type Schemas } from "@/lib/api/client";
import { addDays, fmtDay, fmtDate, fmtTime, hm, isoWeek } from "@/lib/format";
import { Gauge, ShiftLine } from "@/components/instrument/gauge";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Plan = Schemas["PlanDetail"];
type Shift = Schemas["ListShiftsForPlanRow"];

const berlinDay = (ts: string) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date(ts));
const berlinClock = (ts: string) =>
  new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ts));

function ShiftDialog({ plan, shift, onClose }: { plan: Plan; shift: Shift; onClose: () => void }) {
  const { t, locale } = useI18n();
  const [emp, setEmp] = useState("");
  const assigned = plan.assignments.filter((a) => a.shiftId === shift.id);
  const day = berlinDay(shift.startsAt);
  const inv = ["/shift-plans", "/my/shifts"];
  const assign = useMutate<{ employeeId: string }>({ path: `/shifts/${shift.id}/assignments`, invalidate: inv, success: t("plan.assigned"), onSuccess: () => setEmp("") });
  const candidates = plan.employees.filter((e) => !assigned.some((a) => a.employeeId === e.id));
  const weekday = ((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {shift.templateName || t("shifts.shift")} · {fmtTime(shift.startsAt, locale)}–{fmtTime(shift.endsAt, locale)}
          </DialogTitle>
          <DialogDescription>
            {fmtDate(day, locale)}
            {shift.qualificationName ? ` · ${shift.qualificationName}` : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <p className="text-sm font-semibold">{t("plan.assignedTo")}</p>
          {assigned.length === 0 && <p className="text-sm text-warning">{t("plan.unassigned")}</p>}
          <ul className="space-y-1.5">
            {assigned.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm">
                {a.firstName} {a.lastName}
                {plan.canEdit && (
                  <ActionButton
                    label={t("plan.unassign")}
                    variant="ghost"
                    icon={<UserMinus />}
                    method="DELETE"
                    path={`/assignments/${a.id}`}
                    invalidate={inv}
                    success={t("plan.removed")}
                    confirm={false}
                  />
                )}
              </li>
            ))}
          </ul>
        </div>
        {plan.canEdit && (
          <form
            className="space-y-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (emp) assign.mutate({ employeeId: emp });
            }}
          >
            <Label htmlFor="assign-emp">{t("plan.assign")}</Label>
            <div className="flex gap-2">
              <NativeSelect id="assign-emp" value={emp} onChange={(e) => setEmp(e.target.value)}>
                <option value="">–</option>
                {candidates.map((e) => {
                  const absent = e.absentDays.includes(day);
                  const blocked = e.unavailable.some((u) => u.weekday === weekday && u.kind === "unavailable");
                  const qualified = !shift.qualificationId || e.qualificationIds.includes(shift.qualificationId);
                  const flags = [absent && t("plan.flagAbsent"), blocked && t("plan.flagUnavailable"), !qualified && t("plan.flagQualification")].filter(Boolean);
                  return (
                    <option key={e.id} value={e.id}>
                      {e.name} · {hm(e.plannedMinutes)}/{hm(e.weeklyMinutes)}
                      {flags.length ? ` ⚠ ${flags.join(", ")}` : ""}
                    </option>
                  );
                })}
              </NativeSelect>
              <Button type="submit" disabled={!emp || assign.isPending}>
                {assign.isPending ? <Loader2 className="animate-spin" /> : <UserPlus />} {t("plan.assign")}
              </Button>
            </div>
          </form>
        )}
        <DialogFooter className="sm:justify-between">
          {plan.canEdit ? (
            <ActionButton
              label={t("plan.deleteShift")}
              variant="destructive"
              icon={<Trash2 />}
              method="DELETE"
              path={`/shifts/${shift.id}`}
              invalidate={inv}
              success={t("plan.shiftDeleted")}
            />
          ) : (
            <span />
          )}
          <Button variant="outline" onClick={onClose}>
            {t("common.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PublishButton({ plan }: { plan: Plan }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [blocked, setBlocked] = useState<string | null>(null);
  const m = useMutate<{ overrideReason: string }>({
    path: `/shift-plans/${plan.plan.id}/publish`,
    invalidate: ["/shift-plans"],
    success: t("plan.published"),
    onSuccess: () => setOpen(false),
  });
  const violations = plan.issues.filter((i) => i.severity === "violation").length;
  return (
    <>
      <Button
        onClick={() => {
          setBlocked(null);
          setReason("");
          setOpen(true);
        }}
        data-testid="publish-plan"
      >
        <Send /> {t("plan.publish")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("plan.publish")}</DialogTitle>
            <DialogDescription>{violations ? t("plan.publishViolations", { n: violations }) : t("plan.publishHint")}</DialogDescription>
          </DialogHeader>
          {(violations > 0 || blocked) && (
            <div className="space-y-1.5">
              <Label htmlFor="override">{t("plan.overrideReason")}</Label>
              <Textarea id="override" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
              {blocked && <p className="text-xs text-destructive">{blocked}</p>}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              disabled={m.isPending}
              onClick={() =>
                m.mutate({ overrideReason: reason }, { onError: (e) => e instanceof ApiError && e.code === "plan.violations" && setBlocked(e.message) })
              }
            >
              {m.isPending && <Loader2 className="animate-spin" />}
              {violations ? t("plan.force") : t("plan.publish")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Editor({ plan }: { plan: Plan }) {
  const { t, locale } = useI18n();
  const [sel, setSel] = useState<Shift | null>(null);
  const [addDay, setAddDay] = useState<string | null>(null);
  const quals = useApi<Schemas["ListQualificationsRow"][]>("/qualifications");
  const ws = plan.plan.weekStart;
  const days = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
  const byShift = useMemo(() => {
    const m = new Map<string, Schemas["ListAssignmentsForPlanRow"][]>();
    for (const a of plan.assignments) m.set(a.shiftId, [...(m.get(a.shiftId) ?? []), a]);
    return m;
  }, [plan.assignments]);
  const issuesFor = (id: string) => plan.issues.filter((i) => i.shiftId === id);
  const whose = (i: Schemas["PlanIssue"]) => {
    const s = plan.shifts.find((x) => x.id === i.shiftId);
    const who = plan.employees.find((e) => e.id === i.employeeId)?.name;
    return [s && fmtDay(berlinDay(s.startsAt), locale), who].filter(Boolean).join(", ");
  };
  const fields: Field[] = [
    { name: "templateId", label: t("plan.template"), type: "select", wide: true, options: plan.templates.filter((x) => x.active).map((x) => ({ value: x.id, label: `${x.name} (${x.startTime.slice(0, 5)}–${x.endTime.slice(0, 5)})` })) },
    { name: "startTime", label: t("plan.startsAt"), type: "time", hint: t("plan.timeHint") },
    { name: "endTime", label: t("plan.endsAt"), type: "time" },
    { name: "qualificationId", label: t("shifts.qualification"), type: "select", options: (quals.data ?? []).map((x) => ({ value: x.id, label: x.name })) },
    {
      name: "employeeId",
      label: t("plan.assign"),
      type: "select",
      options: plan.employees.filter((e) => !addDay || !e.absentDays.includes(addDay)).map((e) => ({ value: e.id, label: `${e.name} · ${hm(e.plannedMinutes)}/${hm(e.weeklyMinutes)}` })),
    },
    { name: "isOpen", label: t("plan.isOpen"), type: "checkbox", wide: true, hint: t("plan.isOpenHint") },
    { name: "note", label: t("common.note"), type: "textarea", wide: true },
  ];
  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_18rem]">
      <div className="min-w-0 space-y-4">
        {plan.issues.length > 0 && (
          <Section title={<span className="inline-flex items-center gap-2"><i className="size-3 rounded-full bg-lamp" aria-hidden />{t("plan.issues")} ({plan.issues.length})</span>}>
            <ul className="max-h-48 space-y-1.5 overflow-y-auto text-sm" tabIndex={0} aria-label={t("plan.issues")}>
              {plan.issues.map((i, k) => (
                <li key={k} className={"flex items-start gap-2"}>
                  <i className={cn("mt-1.5 size-2 shrink-0 rounded-full", i.severity === "violation" ? "bg-lamp" : "border border-foreground")} aria-hidden /> <span>
                    <b className="font-bold">{whose(i)}</b> {i.message}
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        )}
        <div className="overflow-x-auto pb-1">
          <ol className="grid min-w-[60rem] grid-cols-7 gap-2">
            {days.map((d) => {
              const list = plan.shifts.filter((s) => berlinDay(s.startsAt) === d).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
              const weekend = new Date(`${d}T12:00:00Z`).getUTCDay() % 6 === 0;
              return (
                <li key={d} className={cn("flex flex-col rounded-xl bg-card p-2", weekend && "bg-accent")}>
                  <p className="px-1 pb-2 pt-1 text-[0.8125rem] font-bold">
                    {new Intl.DateTimeFormat(locale === "de" ? "de-DE" : "en-GB", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`))}
                  </p>
                  <ul className="flex flex-1 flex-col gap-1.5">
                    {list.map((s) => {
                      const as = byShift.get(s.id) ?? [];
                      const iss = issuesFor(s.id);
                      return (
                        <li key={s.id}>
                          <button
                            type="button"
                            onClick={() => setSel(s)}
                            className="sh"
                          >
                            <ShiftLine from={s.startsAt} to={s.endsAt} color={s.color} open={as.length === 0} />
                            <span className="tabular flex items-center justify-between font-semibold">
                              {berlinClock(s.startsAt)}–{berlinClock(s.endsAt)}
                              {iss.length > 0 && <i role="img" className="size-2.5 rounded-full bg-lamp shadow-[0_0_8px_var(--lamp)]" aria-label={t("plan.issues")} />}
                            </span>
                            <span className="block truncate text-muted-foreground">{s.templateCode || s.templateName}</span>
                            {as.map((a) => (
                              <span key={a.id} className="mt-0.5 block truncate">
                                {a.firstName} {a.lastName.charAt(0)}.
                              </span>
                            ))}
                            {as.length === 0 && <span className="mt-0.5 block font-bold">{s.isOpen ? t("plan.openShift") : t("plan.unassigned")}</span>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  {plan.canEdit && (
                    <Button variant="ghost" size="sm" className="mt-2 w-full text-xs" onClick={() => setAddDay(d)} aria-label={`${t("plan.addShift")} ${fmtDate(d, locale)}`}>
                      <Plus /> {t("plan.addShiftShort")}
                    </Button>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      </div>
      <Section title={t("plan.hours")} pad={false}>
        <ul>
          {plan.employees
            .slice()
            .sort((a, b) => a.name.localeCompare(b.name, "de"))
            .map((e) => {
              const pct = e.weeklyMinutes ? Math.min(130, (e.plannedMinutes / e.weeklyMinutes) * 100) : 0;
              return (
                <li key={e.id} className="px-4 py-2.5">
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="truncate font-medium">{e.name}</span>
                    <span className="tabular shrink-0 text-xs text-muted-foreground">
                      {hm(e.plannedMinutes)} / {hm(e.weeklyMinutes)}
                    </span>
                  </div>
                  <Gauge className="mt-1.5" value={pct > 105 ? pct : Math.min(100, pct)} max={100} />
                  {e.absentDays.length > 0 && <p className="mt-1 text-xs text-muted-foreground">{t("plan.absentDays", { n: e.absentDays.length })}</p>}
                </li>
              );
            })}
        </ul>
      </Section>
      {sel && <ShiftDialog plan={plan} shift={plan.shifts.find((s) => s.id === sel.id) ?? sel} onClose={() => setSel(null)} />}
      <FormDialog
        open={addDay !== null}
        onOpenChange={(o) => !o && setAddDay(null)}
        title={t("plan.addShift")}
        description={addDay ? fmtDate(addDay, locale) : undefined}
        path={`/shift-plans/${plan.plan.id}/shifts`}
        initial={{ templateId: plan.templates.find((x) => x.active)?.id ?? "", startTime: "", endTime: "", qualificationId: "", employeeId: "", isOpen: false, note: "" }}
        transform={(v) => ({
          day: addDay,
          templateId: v.templateId || null,
          startTime: v.startTime || null,
          endTime: v.endTime || null,
          breakMinutes: null,
          qualificationId: v.qualificationId || null,
          isOpen: Boolean(v.isOpen),
          note: v.note ?? "",
          employeeIds: v.employeeId ? [v.employeeId] : [],
        })}
        fields={fields}
        invalidate={["/shift-plans"]}
        success={t("plan.shiftSaved")}
        submitLabel={t("plan.addShift")}
      />
    </div>
  );
}

export default function PlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { t, locale } = useI18n();
  const q = useApi<Plan>(`/shift-plans/${id}`);
  const p = q.data;
  return (
    <>
      <PageHeader
        back="/schichtplanung"
        title={p ? `${t("plan.week", { n: isoWeek(p.plan.weekStart) })} · ${p.location.name}` : t("plan.title")}
        subtitle={p ? `${fmtDate(p.plan.weekStart, locale)} – ${fmtDate(addDays(p.plan.weekStart, 6), locale)}` : undefined}
        actions={
          p && (
            <>
              <StatusBadge status={p.plan.status} />
              {p.plan.status === "published" ? (
                <ActionButton label={t("plan.reopen")} variant="outline" icon={<Lock />} path={`/shift-plans/${id}/reopen`} invalidate={["/shift-plans"]} success={t("plan.reopened")} />
              ) : (
                <>
                  <span className={cn("hidden items-center gap-1.5 text-sm sm:inline-flex", "font-semibold")}>
                    {p.issues.length ? <AlertTriangle className="size-4" aria-hidden /> : <ShieldCheck className="size-4" aria-hidden />}
                    {p.issues.length ? t("plan.issuesN", { n: p.issues.length }) : t("plan.noIssues")}
                  </span>
                  <PublishButton plan={p} />
                </>
              )}
            </>
          )
        }
      />
      {p?.plan.status === "published" && (
        <p className="mb-4 flex items-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-medium">
          <CheckCircle2 className="size-4" aria-hidden /> {t("plan.publishedNote")}
        </p>
      )}
      <Q q={q}>{(plan) => <Editor plan={plan} />}</Q>
    </>
  );
}
