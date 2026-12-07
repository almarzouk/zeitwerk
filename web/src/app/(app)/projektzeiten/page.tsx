"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader, Stat } from "@/components/app/page";
import { DataTable } from "@/components/app/data-table";
import { ActionButton, FormDialog } from "@/components/app/form";
import { WeekPicker } from "@/components/app/pickers";
import { EmptyState, Q } from "@/components/app/states";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { addDays, fmtDay, hm, todayISO, weekStart } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export default function ProjectTimesPage() {
  const { t, locale } = useI18n();
  const { employeeId } = useSession();
  const [start, setStart] = useState(weekStart(todayISO()));
  const [open, setOpen] = useState(false);
  const [projectId, setProjectId] = useState("");
  const projects = useApi<Schemas["ListProjectsRow"][]>("/projects", { activeOnly: true });
  const detail = useApi<Schemas["ProjectDetail"]>(projectId ? `/projects/${projectId}` : null);
  const q = useApi<Schemas["ListProjectBookingsRow"][]>(employeeId ? "/project-bookings" : null, { employeeId, from: start, to: addDays(start, 6) });
  const noProjects = projects.data && projects.data.length === 0;
  return (
    <>
      <PageHeader
        title={t("proj.title")}
        subtitle={t("proj.subtitle")}
        actions={
          <>
            <WeekPicker start={start} onChange={setStart} />
            <Button
              onClick={() => {
                setProjectId(projects.data?.[0]?.id ?? "");
                setOpen(true);
              }}
              disabled={!projects.data?.length}
              data-testid="book-project"
            >
              <Plus /> {t("proj.book")}
            </Button>
          </>
        }
      />
      {noProjects ? (
        <EmptyState title={t("proj.none")} />
      ) : (
        <Q q={q} empty={<EmptyState title={t("proj.empty")} />}>
          {(rows) => {
            const total = rows.reduce((s, r) => s + r.minutes, 0);
            const billable = rows.filter((r) => r.billable).reduce((s, r) => s + r.minutes, 0);
            return (
              <div className="space-y-5">
                <div className="grid gap-3 sm:grid-cols-3">
                  <Stat label={t("common.total")} value={hm(total)} />
                  <Stat label={t("proj.billable")} value={hm(billable)} tone="success" />
                  <Stat label={t("proj.projects")} value={String(new Set(rows.map((r) => r.projectId)).size)} />
                </div>
                <DataTable
                  rows={rows}
                  rowKey={(r) => r.id}
                  caption={t("proj.title")}
                  columns={[
                    {
                      key: "p",
                      header: t("proj.project"),
                      cell: (r) => (
                        <span>
                          <span className="font-medium">{r.projectName}</span>
                          <span className="ml-2 text-xs text-muted-foreground">{r.projectCode}</span>
                        </span>
                      ),
                    },
                    { key: "d", header: t("common.date"), cell: (r) => fmtDay(r.day, locale) },
                    { key: "task", header: t("proj.task"), cell: (r) => r.taskName || "–" },
                    { key: "m", header: t("common.hours"), align: "right", cell: (r) => <span className="tabular font-medium">{hm(r.minutes)}</span> },
                    { key: "n", header: t("common.note"), cell: (r) => <span className="text-muted-foreground">{r.note || "–"}</span>, mobile: false },
                    {
                      key: "x",
                      header: <span className="sr-only">{t("common.actions")}</span>,
                      align: "right",
                      cell: (r) => (
                        <ActionButton
                          label={t("common.delete")}
                          variant="ghost"
                          icon={<Trash2 />}
                          method="DELETE"
                          path={`/project-bookings/${r.id}`}
                          invalidate={["/project-bookings"]}
                          success={t("proj.deleted")}
                        />
                      ),
                    },
                  ]}
                />
              </div>
            );
          }}
        </Q>
      )}
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title={t("proj.book")}
        path="/project-bookings"
        initial={{ projectId: projects.data?.[0]?.id ?? "", taskId: "", day: todayISO(), minutes: 60, note: "" }}
        transform={(v) => ({ ...v, taskId: v.taskId || null, minutes: Number(v.minutes) })}
        fields={[
          {
            name: "projectId",
            label: t("proj.project"),
            type: "select",
            required: true,
            wide: true,
            options: (projects.data ?? []).map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` })),
          },
          {
            name: "taskId",
            label: t("proj.task"),
            type: "select",
            wide: true,
            options: (detail.data?.tasks ?? []).filter((x) => x.active).map((x) => ({ value: x.id, label: x.name })),
          },
          { name: "day", label: t("common.date"), type: "date", required: true },
          { name: "minutes", label: t("proj.minutes"), type: "number", required: true, min: 5, max: 960, step: 5 },
          { name: "note", label: t("common.note"), type: "textarea", wide: true },
        ]}
        invalidate={["/project-bookings"]}
        success={t("proj.booked")}
        submitLabel={t("proj.book")}
      >
        {(v) => {
          if (v.projectId !== projectId) queueMicrotask(() => setProjectId(String(v.projectId ?? "")));
          return null;
        }}
      </FormDialog>
    </>
  );
}
