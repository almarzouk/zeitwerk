"use client";

import { Suspense, use, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Award, BadgeCheck, CalendarX2, Download, FileSignature, KeyRound, Plus, QrCode, StopCircle, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Avatar, PageHeader, Section, Stat, StatusBadge } from "@/components/app/page";
import { DataTable } from "@/components/app/data-table";
import { ActionButton, FormDialog, FormFields, type Field } from "@/components/app/form";
import { MonthPicker } from "@/components/app/pickers";
import { DayRows } from "@/components/app/days";
import { MonthTimeline, MonthTotals } from "@/components/app/month";
import { AccountView } from "@/components/app/account";
import { AbsenceDialog } from "@/components/app/absence-dialog";
import { BalanceView } from "@/components/app/balance";
import { employeeFields, employeeTransform } from "@/components/app/employee-form";
import { EmptyState, Q } from "@/components/app/states";
import { useApi, useMutate } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { addDays, currentYM, fmtDate, hm, money, num, shiftMonth, signedHm, todayISO } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { useSession } from "@/lib/session";

type Detail = Schemas["EmployeeDetail"];

function Master({ d }: { d: Detail }) {
  const { t, locale } = useI18n();
  const { is } = useSession();
  const e = d.employee;
  const teams = useApi<Schemas["ListTeamsRow"][]>("/teams");
  const deps = useApi<Schemas["ListDepartmentsRow"][]>("/departments");
  const locs = useApi<Schemas["ListLocationsRow"][]>("/locations");
  const [values, setValues] = useState<Record<string, unknown>>({ ...e, teamId: e.teamId ?? "", departmentId: e.departmentId ?? "", birthDate: e.birthDate ?? "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const m = useMutate({ method: "PUT", path: `/employees/${e.id}`, invalidate: ["/employees"], success: t("emp.saved"), silentFields: true });
  if (!is("hr")) {
    const rows: [Key, string][] = [
      ["common.personnelNo", e.personnelNo],
      ["emp.job", e.jobTitle],
      ["common.email", e.email],
      ["common.phone", e.phone],
      ["emp.entry", fmtDate(e.entryDate, locale)],
      ["common.team", teams.data?.find((x) => x.id === e.teamId)?.name ?? "–"],
      ["common.location", locs.data?.find((x) => x.id === e.locationId)?.name ?? "–"],
    ];
    return (
      <Section>
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {rows.map(([k, v]) => (
            <div key={k} className="border-b pb-2">
              <dt className="text-xs text-muted-foreground">{t(k)}</dt>
              <dd className="text-sm font-medium">{v || "–"}</dd>
            </div>
          ))}
        </dl>
      </Section>
    );
  }
  return (
    <Section>
      <form
        className="space-y-5"
        onSubmit={(ev) => {
          ev.preventDefault();
          setErrors({});
          m.mutate(employeeTransform(values), { onError: (err) => setErrors(err.fields) });
        }}
      >
        <FormFields fields={employeeFields(t, teams.data ?? [], deps.data ?? [], locs.data ?? [])} values={values} setValues={setValues} errors={errors} />
        <div className="flex justify-end">
          <Button type="submit" disabled={m.isPending}>
            {t("common.save")}
          </Button>
        </div>
      </form>
    </Section>
  );
}

function Contracts({ d }: { d: Detail }) {
  const { t, locale } = useI18n();
  const { is } = useSession();
  const [open, setOpen] = useState(false);
  const [ending, setEnding] = useState<string | null>(null);
  const models = useApi<Schemas["ListWorkTimeModelsRow"][]>(open ? "/work-time-models" : null);
  const fields: Field[] = [
    {
      name: "kind",
      label: t("model.kind"),
      type: "select",
      required: true,
      options: ["vollzeit", "teilzeit", "minijob", "werkstudent", "azubi"].map((k) => ({ value: k, label: t(`contract.kind.${k}` as Key) })),
    },
    { name: "workTimeModelId", label: t("contract.model"), type: "select", required: true, options: (models.data ?? []).map((m) => ({ value: m.id, label: m.name })) },
    { name: "validFrom", label: t("contract.validFrom"), type: "date", required: true },
    { name: "validTo", label: t("contract.validTo"), type: "date" },
    { name: "weeklyHours", label: t("emp.weekly"), type: "number", required: true, min: 0, max: 60, step: 0.5 },
    { name: "workDaysPerWeek", label: t("contract.workDays"), type: "number", required: true, min: 1, max: 6 },
    { name: "vacationDaysPerYear", label: t("contract.vacationDays"), type: "number", required: true, min: 0, max: 60, step: 0.5 },
    { name: "hourlyWage", label: t("contract.wage"), type: "number", min: 0, step: 0.01, hint: "€" },
    { name: "minimumWageRelevant", label: t("contract.minWage"), type: "checkbox", wide: true },
  ];
  return (
    <Section
      title={t("emp.tab.contracts")}
      pad={false}
      actions={
        is("hr") && (
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus /> {t("contract.new")}
          </Button>
        )
      }
    >
      {d.contracts.length === 0 ? (
        <p className="p-5 text-sm text-muted-foreground">{t("state.empty")}</p>
      ) : (
        <div className="p-3">
          <DataTable
            rows={d.contracts}
            rowKey={(c) => c.id}
            caption={t("emp.tab.contracts")}
            columns={[
              { key: "k", header: t("model.kind"), cell: (c) => <span className="font-medium">{t(`contract.kind.${c.kind}` as Key)}</span> },
              { key: "f", header: t("contract.validFrom"), cell: (c) => fmtDate(c.validFrom, locale) },
              { key: "to", header: t("contract.validTo"), cell: (c) => (c.validTo ? fmtDate(c.validTo, locale) : t("contract.open")) },
              { key: "m", header: t("contract.model"), cell: (c) => c.modelName },
              { key: "w", header: t("emp.weekly"), align: "right", cell: (c) => <span className="tabular">{hm(c.weeklyMinutes)}</span> },
              { key: "v", header: t("contract.vacationDays"), align: "right", cell: (c) => <span className="tabular">{num(c.vacationDaysPerYear, locale)}</span>, mobile: false },
              { key: "h", header: t("contract.wage"), align: "right", cell: (c) => <span className="tabular">{c.hourlyWageCents ? money(c.hourlyWageCents, locale) : "–"}</span>, mobile: false },
              {
                key: "x",
                header: <span className="sr-only">{t("common.actions")}</span>,
                align: "right",
                cell: (c) =>
                  is("hr") && !c.validTo ? (
                    <Button size="sm" variant="ghost" onClick={() => setEnding(c.id)}>
                      <StopCircle /> {t("contract.end")}
                    </Button>
                  ) : null,
              },
            ]}
          />
        </div>
      )}
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title={t("contract.new")}
        path={`/employees/${d.employee.id}/contracts`}
        initial={{ kind: "vollzeit", validFrom: todayISO(), weeklyHours: 40, workDaysPerWeek: 5, vacationDaysPerYear: 30, hourlyWage: 15, minimumWageRelevant: false, workTimeModelId: "" }}
        fields={fields}
        transform={(v) => ({
          kind: v.kind,
          workTimeModelId: v.workTimeModelId,
          validFrom: v.validFrom,
          validTo: v.validTo || null,
          weeklyMinutes: Math.round(Number(v.weeklyHours) * 60),
          workDaysPerWeek: Number(v.workDaysPerWeek),
          vacationDaysPerYear: Number(v.vacationDaysPerYear),
          hourlyWageCents: Math.round(Number(v.hourlyWage ?? 0) * 100),
          minimumWageRelevant: Boolean(v.minimumWageRelevant),
        })}
        invalidate={["/employees"]}
        success={t("contract.saved")}
      />
      <FormDialog
        open={ending !== null}
        onOpenChange={(o) => !o && setEnding(null)}
        title={t("contract.end")}
        path={`/contracts/${ending}/end`}
        initial={{ validTo: todayISO() }}
        fields={[{ name: "validTo", label: t("contract.validTo"), type: "date", required: true }]}
        invalidate={["/employees"]}
        success={t("contract.saved")}
      />
    </Section>
  );
}

function Times({ id }: { id: string }) {
  const { t } = useI18n();
  const params = useSearchParams();
  const init = params.get("year") ? { year: Number(params.get("year")), month: Number(params.get("month")) } : shiftMonth(currentYM().year, currentYM().month, -1);
  const [ym, setYm] = useState(init);
  const q = useApi<Schemas["MonthView"]>("/time/month", { employeeId: id, ...ym });
  return (
    <div className="space-y-4">
      <MonthPicker year={ym.year} month={ym.month} onChange={setYm} />
      <Q q={q}>
        {(v) => (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label={t("common.actual")} value={hm(v.totals.actualMinutes)} tone="primary" />
              <Stat label={t("common.target")} value={hm(v.totals.targetMinutes)} />
              <Stat label={t("times.delta")} value={signedHm(v.totals.deltaMinutes)} tone={v.totals.deltaMinutes >= 0 ? "success" : "warning"} />
              <Stat label={t("month.violations")} value={v.totals.violations} tone={v.totals.violations ? "danger" : "default"} />
            </div>
            <div className="grid gap-5 lg:grid-cols-[1fr_18rem]">
              <DayRows days={v.days} correctionLinks={false} />
              <div className="space-y-5">
                <Section title={t("common.status")} actions={<StatusBadge status={v.closing.status} />}>
                  <MonthTimeline closing={v.closing} />
                </Section>
                <Section title={t("common.total")}>
                  <MonthTotals v={v} />
                </Section>
              </div>
            </div>
          </div>
        )}
      </Q>
    </div>
  );
}

function Account({ id }: { id: string }) {
  const { t } = useI18n();
  const { is } = useSession();
  const [open, setOpen] = useState(false);
  const q = useApi<Schemas["AccountDetail"]>(`/accounts/${id}`);
  return (
    <div className="space-y-4">
      {is("hr") && (
        <div className="flex justify-end">
          <Button variant="outline" onClick={() => setOpen(true)}>
            <Plus /> {t("acc.booking")}
          </Button>
        </div>
      )}
      <Q q={q}>{(a) => <AccountView a={a} />}</Q>
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title={t("acc.booking")}
        path={`/accounts/${id}/bookings`}
        initial={{ day: todayISO(), kind: "manual", hours: 0, note: "" }}
        fields={[
          { name: "day", label: t("common.date"), type: "date", required: true },
          {
            name: "kind",
            label: t("common.type"),
            type: "select",
            required: true,
            options: ["manual", "payout", "carry_over"].map((k) => ({ value: k, label: t(`acc.kind.${k}` as Key) })),
          },
          { name: "hours", label: t("acc.hours"), type: "number", required: true, step: 0.25, hint: t("acc.hoursHint") },
          { name: "note", label: t("common.reason"), type: "textarea", required: true, wide: true },
        ]}
        transform={(v) => ({ day: v.day, kind: v.kind, minutes: Math.round(Number(v.hours) * 60), note: v.note })}
        invalidate={["/accounts"]}
        success={t("acc.booked")}
      />
    </div>
  );
}

function Absences({ d }: { d: Detail }) {
  const { t, locale } = useI18n();
  const { is } = useSession();
  const [open, setOpen] = useState(false);
  const id = d.employee.id;
  const today = todayISO();
  const year = currentYM().year;
  const q = useApi<Schemas["ListAbsencesRow"][]>("/absences", { employeeId: id, from: `${year - 1}-01-01`, to: `${year + 1}-12-31` });
  const ent = useApi<Schemas["EntitlementView"][]>("/entitlements", { employeeId: id, year });
  return (
    <div className="space-y-5">
      <Section
        title={t("vac.title")}
        actions={
          is("hr") && (
            <Button size="sm" onClick={() => setOpen(true)}>
              <Plus /> {t("abs.new")}
            </Button>
          )
        }
      >
        <Q q={ent}>{(rows) => (rows[0] ? <BalanceView b={rows[0].balance} /> : <p className="text-sm text-muted-foreground">{t("state.empty")}</p>)}</Q>
      </Section>
      <Q q={q} empty={<EmptyState title={t("abs.empty")} />}>
        {(rows) => (
          <DataTable
            rows={rows.slice().sort((a, b) => b.startDate.localeCompare(a.startDate))}
            rowKey={(r) => r.id}
            caption={t("abs.title")}
            columns={[
              {
                key: "t",
                header: t("abs.type"),
                cell: (r) => (
                  <span className="inline-flex items-center gap-2">
                    <span className="size-2.5 rounded-full" style={{ background: r.color }} aria-hidden /> {r.typeName}
                  </span>
                ),
              },
              { key: "d", header: t("common.date"), cell: (r) => `${fmtDate(r.startDate, locale)} – ${fmtDate(r.endDate, locale)}` },
              { key: "n", header: t("abs.days"), align: "right", cell: (r) => num(r.days, locale, r.days % 1 ? 1 : 0) },
              { key: "s", header: t("common.status"), cell: (r) => <StatusBadge status={r.status} /> },
              {
                key: "x",
                header: <span className="sr-only">{t("common.actions")}</span>,
                align: "right",
                cell: (r) =>
                  is("hr") && r.status !== "cancelled" && r.status !== "rejected" && r.endDate >= today ? (
                    <ActionButton label={t("abs.cancel")} variant="ghost" icon={<CalendarX2 />} path={`/absences/${r.id}/cancel`} withNote invalidate={["/absences", "/entitlements"]} success={t("abs.cancelled")} />
                  ) : null,
              },
            ]}
          />
        )}
      </Q>
      <AbsenceDialog open={open} onOpenChange={setOpen} employeeId={id} />
    </div>
  );
}

function Qualifications({ d }: { d: Detail }) {
  const { t, locale } = useI18n();
  const { is } = useSession();
  const all = useApi<Schemas["ListQualificationsRow"][]>("/qualifications");
  const [items, setItems] = useState(() => d.qualifications.map((q) => ({ qualificationId: q.qualificationId, validUntil: q.validUntil ?? "" })));
  const m = useMutate({ method: "PUT", path: `/employees/${d.employee.id}/qualifications`, invalidate: ["/employees"], success: t("emp.qualsSaved") });
  const today = todayISO();
  return (
    <Section title={t("emp.tab.qualifications")}>
      <ul className="space-y-2">
        {(all.data ?? []).map((q) => {
          const it = items.find((i) => i.qualificationId === q.id);
          const expired = it?.validUntil && it.validUntil < today;
          return (
            <li key={q.id} className="flex flex-wrap items-center gap-3 rounded-xl border p-3">
              <label className="flex flex-1 items-center gap-2.5 text-sm font-medium">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--primary)]"
                  checked={!!it}
                  disabled={!is("hr")}
                  onChange={(e) => setItems(e.target.checked ? [...items, { qualificationId: q.id, validUntil: "" }] : items.filter((i) => i.qualificationId !== q.id))}
                />
                <Award className="size-4 text-muted-foreground" aria-hidden />
                {q.name}
              </label>
              {it && (
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  {t("emp.validUntil")}
                  <input
                    type="date"
                    className="h-8 rounded-lg border bg-card px-2 text-xs text-foreground"
                    value={it.validUntil}
                    disabled={!is("hr")}
                    onChange={(e) => setItems(items.map((i) => (i.qualificationId === q.id ? { ...i, validUntil: e.target.value } : i)))}
                  />
                  {expired && <span className="font-semibold text-destructive">{t("emp.expired")}</span>}
                  {!expired && it.validUntil && <span>{fmtDate(it.validUntil, locale)}</span>}
                </label>
              )}
            </li>
          );
        })}
      </ul>
      {is("hr") && (
        <div className="mt-4 flex justify-end">
          <Button onClick={() => m.mutate({ items: items.map((i) => ({ qualificationId: i.qualificationId, validUntil: i.validUntil || null })) })} disabled={m.isPending}>
            {t("common.save")}
          </Button>
        </div>
      )}
    </Section>
  );
}

function HrActions({ d }: { d: Detail }) {
  const { t } = useI18n();
  const [pin, setPin] = useState(false);
  const [exit, setExit] = useState(false);
  const id = d.employee.id;
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setPin(true)}>
        <KeyRound /> {t("emp.setPin")}
      </Button>
      <ActionButton label={t("emp.newBadge")} variant="outline" icon={<QrCode />} path={`/employees/${id}/badge`} description={t("emp.newBadgeHint")} success={t("emp.badgeIssued")} />
      <Button asChild variant="outline" size="sm">
        <a href={`/api/v1/employees/${id}/data-export`} download>
          <Download /> {t("emp.dataExport")}
        </a>
      </Button>
      {!d.employee.exitDate && (
        <Button variant="outline" size="sm" onClick={() => setExit(true)}>
          <StopCircle /> {t("emp.exitRecord")}
        </Button>
      )}
      <FormDialog
        open={pin}
        onOpenChange={setPin}
        title={t("emp.setPin")}
        path={`/employees/${id}/pin`}
        initial={{ pin: "" }}
        fields={[{ name: "pin", label: t("profile.pin"), type: "password", required: true, hint: t("profile.pinHint") }]}
        success={t("profile.pinSaved")}
        invalidate={["/employees"]}
      />
      <FormDialog
        open={exit}
        onOpenChange={setExit}
        title={t("emp.exitRecord")}
        description={t("emp.exitHint")}
        path={`/employees/${id}/exit`}
        initial={{ exitDate: addDays(todayISO(), 30) }}
        fields={[{ name: "exitDate", label: t("emp.exit"), type: "date", required: true }]}
        success={t("emp.exited")}
        invalidate={["/employees"]}
      />
    </>
  );
}

function EmployeeView({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const { is } = useSession();
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const tab = params.get("tab") ?? "master";
  const q = useApi<Detail>(`/employees/${id}`);
  const d = q.data;
  const name = d ? `${d.employee.firstName} ${d.employee.lastName}` : "";
  return (
    <>
      <PageHeader
        back="/mitarbeiter"
        title={
          d ? (
            <span className="flex items-center gap-3">
              <Avatar name={name} className="size-11" />
              <span>
                {name}
                <span className="block text-sm font-normal text-muted-foreground">
                  {d.employee.jobTitle} · {d.employee.personnelNo}
                </span>
              </span>
            </span>
          ) : (
            t("emp.title")
          )
        }
        actions={d && is("hr") ? <HrActions d={d} /> : undefined}
      />
      <Q q={q}>
        {(d) => (
          <>
            <div className="mb-5 flex flex-wrap gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1">
                <UserRound className="size-3.5" aria-hidden /> {d.userEmail ? `${t("emp.login")}: ${t(`role.${d.role}` as Key)}` : t("emp.noLogin")}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1">
                <KeyRound className="size-3.5" aria-hidden /> {d.hasPin ? t("emp.hasPin") : t("emp.noPin")}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1">
                <FileSignature className="size-3.5" aria-hidden /> {t("emp.entry")}: {fmtDate(d.employee.entryDate, locale)}
              </span>
              {d.employee.exitDate && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-warning-soft px-2.5 py-1 text-warning">
                  <StopCircle className="size-3.5" aria-hidden /> {t("emp.exit")}: {fmtDate(d.employee.exitDate, locale)}
                </span>
              )}
              {d.qualifications.length > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-info-soft px-2.5 py-1 text-info">
                  <BadgeCheck className="size-3.5" aria-hidden /> {d.qualifications.map((q) => q.name).join(", ")}
                </span>
              )}
            </div>
            <Tabs value={tab} onValueChange={(v) => router.replace(`${path}?tab=${v}`, { scroll: false })}>
              <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
                <TabsList className="mb-4">
                  {(["master", "contracts", "times", "account", "absences", "qualifications"] as const).map((k) => (
                    <TabsTrigger key={k} value={k}>
                      {t(`emp.tab.${k}` as Key)}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </div>
              <TabsContent value="master">
                <Master d={d} />
              </TabsContent>
              <TabsContent value="contracts">
                <Contracts d={d} />
              </TabsContent>
              <TabsContent value="times">
                <Times id={id} />
              </TabsContent>
              <TabsContent value="account">
                <Account id={id} />
              </TabsContent>
              <TabsContent value="absences">
                <Absences d={d} />
              </TabsContent>
              <TabsContent value="qualifications">
                <Qualifications d={d} />
              </TabsContent>
            </Tabs>
          </>
        )}
      </Q>
    </>
  );
}

export default function EmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense>
      <EmployeeView id={id} />
    </Suspense>
  );
}
