"use client";

import { use, useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader, Section, Stat, StatusBadge } from "@/components/app/page";
import { FormDialog } from "@/components/app/form";
import { ForbiddenState, Q } from "@/components/app/states";
import { useSession } from "@/lib/session";
import { projectFields, projectToForm, projectTransform } from "@/components/app/project-form";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { fmtDate, hm, money, monthName } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Task = Schemas["ProjectTask"];

export default function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { t, locale } = useI18n();
  const { is } = useSession();
  const manager = is("team_lead", "hr");
  const q = useApi<Schemas["ProjectDetail"]>(manager ? `/projects/${id}` : null);
  const customers = useApi<Schemas["ListCustomersRow"][]>(manager ? "/customers" : null);
  const [edit, setEdit] = useState(false);
  const [task, setTask] = useState<Task | "new" | null>(null);
  const p = q.data?.project;
  if (!manager) return <ForbiddenState />;
  return (
    <>
      <PageHeader
        back="/projekte"
        title={p ? p.name : t("proj.listTitle")}
        subtitle={p ? `${p.code}${customers.data?.find((c) => c.id === p.customerId) ? ` · ${customers.data?.find((c) => c.id === p.customerId)?.name}` : ""}` : undefined}
        actions={
          p && (
            <>
              <StatusBadge status={p.active ? "approved" : "withdrawn"} label={p.active ? t("common.active") : t("common.inactive")} />
              <Button variant="outline" onClick={() => setEdit(true)}>
                <Pencil /> {t("common.edit")}
              </Button>
            </>
          )
        }
      />
      <Q q={q}>
        {(d) => {
          const booked = d.byEmployee.reduce((s, r) => s + r.minutes, 0);
          const pct = d.project.budgetMinutes ? (booked / d.project.budgetMinutes) * 100 : 0;
          const maxEmp = Math.max(1, ...d.byEmployee.map((r) => r.minutes));
          const months = d.byMonth.slice().sort((a, b) => a.month.localeCompare(b.month)).slice(-12);
          const maxM = Math.max(1, ...months.map((m) => m.minutes));
          return (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat label={t("proj.used")} value={hm(booked)} tone="primary" />
                <Stat label={t("proj.budget")} value={d.project.budgetMinutes ? hm(d.project.budgetMinutes) : "–"} hint={d.project.budgetMinutes ? `${Math.round(pct)} %` : undefined} tone={pct > 100 ? "danger" : pct > 85 ? "warning" : "default"} />
                <Stat label={t("proj.rate")} value={d.project.billable ? money(d.project.hourlyRateCents, locale) : "–"} />
                <Stat label={t("rep.amount")} value={d.project.billable ? money(Math.round((booked / 60) * d.project.hourlyRateCents), locale) : "–"} tone="success" />
              </div>
              {d.project.budgetMinutes > 0 && (
                <div className="h-3 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${Math.round(pct)} %`}>
                  <div className={cn("h-full rounded-full", pct > 100 ? "bg-destructive" : pct > 85 ? "bg-warning" : "bg-primary")} style={{ width: `${Math.min(100, pct)}%` }} />
                </div>
              )}
              <div className="grid gap-5 lg:grid-cols-2">
                <Section title={t("proj.byEmployee")}>
                  {d.byEmployee.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t("proj.empty")}</p>
                  ) : (
                    <ul className="space-y-2.5">
                      {d.byEmployee.map((r) => (
                        <li key={r.name}>
                          <div className="flex justify-between text-sm">
                            <span>{r.name}</span>
                            <span className="tabular font-medium">{hm(r.minutes)}</span>
                          </div>
                          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                            <div className="h-full rounded-full bg-primary" style={{ width: `${(r.minutes / maxEmp) * 100}%` }} />
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </Section>
                <Section title={t("proj.byMonth")}>
                  {months.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t("proj.empty")}</p>
                  ) : (
                    <div className="flex h-48 items-end gap-2" role="list" aria-label={t("proj.byMonth")}>
                      {months.map((m) => {
                        const [y, mo] = m.month.split("-").map(Number);
                        return (
                          <div key={m.month} role="listitem" className="flex flex-1 flex-col items-center gap-1" aria-label={`${monthName(y, mo, locale)}: ${hm(m.minutes)}`}>
                            <span className="tabular text-[10px] text-muted-foreground">{Math.round(m.minutes / 60)}</span>
                            <div className="w-full rounded-t-md bg-primary" style={{ height: `${(m.minutes / maxM) * 140}px` }} />
                            <span className="text-[10px] capitalize text-muted-foreground">{monthName(y, mo, locale).slice(0, 3)}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Section>
              </div>
              <Section
                title={t("proj.tasks")}
                actions={
                  <Button size="sm" variant="outline" onClick={() => setTask("new")}>
                    <Plus /> {t("proj.addTask")}
                  </Button>
                }
              >
                {d.tasks.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t("state.empty")}</p>
                ) : (
                  <ul className="divide-y">
                    {d.tasks.map((x) => (
                      <li key={x.id} className="flex items-center gap-3 py-2.5">
                        <span className={cn("flex-1 text-sm font-medium", !x.active && "text-muted-foreground line-through")}>{x.name}</span>
                        <span className="tabular text-xs text-muted-foreground">{x.budgetMinutes ? `${t("proj.budget")} ${hm(x.budgetMinutes)}` : ""}</span>
                        <Button size="sm" variant="ghost" onClick={() => setTask(x)} aria-label={`${t("common.edit")}: ${x.name}`}>
                          <Pencil />
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
              {(d.project.startsOn || d.project.endsOn) && (
                <p className="text-sm text-muted-foreground">
                  {d.project.startsOn ? fmtDate(d.project.startsOn, locale) : "…"} – {d.project.endsOn ? fmtDate(d.project.endsOn, locale) : "…"}
                </p>
              )}
              <FormDialog
                open={edit}
                onOpenChange={setEdit}
                title={t("common.edit")}
                method="PUT"
                path={`/projects/${id}`}
                initial={projectToForm(d.project)}
                fields={projectFields(t, customers.data ?? [])}
                transform={projectTransform}
                invalidate={["/projects"]}
                success={t("proj.saved")}
              />
              <FormDialog
                key={task === "new" ? "new" : task?.id}
                open={task !== null}
                onOpenChange={(o) => !o && setTask(null)}
                title={task === "new" ? t("proj.addTask") : t("common.edit")}
                method={task === "new" ? "POST" : "PUT"}
                path={task && task !== "new" ? `/projects/${id}/tasks/${task.id}` : `/projects/${id}/tasks`}
                initial={task && task !== "new" ? { name: task.name, budgetHours: task.budgetMinutes / 60, active: task.active } : { name: "", budgetHours: 0, active: true }}
                fields={[
                  { name: "name", label: t("common.name"), required: true, wide: true },
                  { name: "budgetHours", label: t("proj.budgetHours"), type: "number", min: 0 },
                  { name: "active", label: t("common.active"), type: "checkbox" },
                ]}
                transform={(v) => ({ name: v.name, budgetMinutes: Math.round(Number(v.budgetHours ?? 0) * 60), active: Boolean(v.active) })}
                invalidate={["/projects"]}
                success={t("proj.saved")}
              />
            </div>
          );
        }}
      </Q>
    </>
  );
}
