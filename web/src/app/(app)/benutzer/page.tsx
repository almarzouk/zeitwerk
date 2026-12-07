"use client";

import { useState } from "react";
import { Ban, Copy, Plus, ShieldCheck, TriangleAlert, UserCog } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Avatar, PageHeader, StatusBadge } from "@/components/app/page";
import { DataTable } from "@/components/app/data-table";
import { ActionButton, FormDialog } from "@/components/app/form";
import { EmptyState, Q } from "@/components/app/states";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { fmtDateTime } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { useSession } from "@/lib/session";

type Row = Schemas["ListMembersRow"];
const ROLES = ["employee", "team_lead", "hr", "payroll", "admin"];

export default function UsersPage() {
  const { t, locale } = useI18n();
  const { me } = useSession();
  const [create, setCreate] = useState(false);
  const [role, setRole] = useState<Row | null>(null);
  const [pw, setPw] = useState<string | null>(null);
  const q = useApi<Row[]>("/members");
  const emps = useApi<Schemas["ListEmployeesRowList"]>(create ? "/employees" : null, { pageSize: 200 });
  const roleOptions = ROLES.map((r) => ({ value: r, label: t(`role.${r}` as Key) }));
  return (
    <>
      <PageHeader
        title={t("mem.title")}
        subtitle={t("mem.subtitle")}
        actions={
          <Button onClick={() => setCreate(true)}>
            <Plus /> {t("mem.new")}
          </Button>
        }
      />
      <Q q={q} empty={<EmptyState title={t("state.empty")} />}>
        {(rows) => (
          <DataTable
            rows={rows}
            rowKey={(r) => r.id}
            caption={t("mem.title")}
            columns={[
              {
                key: "n",
                header: t("common.name"),
                cell: (r) => (
                  <span className="flex items-center gap-3">
                    <Avatar name={r.displayName} className="hidden sm:grid" />
                    <span className="min-w-0">
                      <span className="block font-medium">
                        {r.displayName}
                        {r.isDemo && <span className="ml-2 rounded bg-amber/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-warning">Demo</span>}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">{r.email}</span>
                    </span>
                  </span>
                ),
              },
              { key: "r", header: t("mem.role"), cell: (r) => t(`role.${r.role}` as Key) },
              { key: "l", header: t("profile.lastLogin"), cell: (r) => (r.lastLoginAt ? fmtDateTime(r.lastLoginAt, locale) : "–"), mobile: false },
              { key: "s", header: t("common.status"), cell: (r) => <StatusBadge status={r.disabled ? "rejected" : "approved"} label={r.disabled ? t("mem.disabled") : t("common.active")} /> },
              {
                key: "x",
                header: <span className="sr-only">{t("common.actions")}</span>,
                align: "right",
                cell: (r) =>
                  r.userId === me.user.id ? null : (
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setRole(r)} aria-label={`${t("users.changeRole")}: ${r.displayName}`}>
                        <UserCog />
                      </Button>
                      <ActionButton
                        label={r.disabled ? t("users.enable") : t("mem.disable")}
                        variant="ghost"
                        icon={r.disabled ? <ShieldCheck /> : <Ban />}
                        method="PUT"
                        path={`/members/${r.id}/disabled`}
                        body={{ disabled: !r.disabled }}
                        description={r.disabled ? undefined : t("users.disableHint")}
                        invalidate={["/members"]}
                        success={t("mem.saved")}
                      />
                    </div>
                  ),
              },
            ]}
          />
        )}
      </Q>
      <FormDialog<Schemas["CreatedMember"]>
        open={create}
        onOpenChange={setCreate}
        title={t("mem.new")}
        description={t("users.newHint")}
        path="/members"
        initial={{ displayName: "", email: "", role: "employee", employeeId: "" }}
        fields={[
          { name: "displayName", label: t("profile.displayName"), required: true },
          { name: "email", label: t("common.email"), type: "email", required: true },
          { name: "role", label: t("mem.role"), type: "select", required: true, options: roleOptions },
          { name: "employeeId", label: t("common.employee"), type: "select", options: (emps.data?.items ?? []).map((e) => ({ value: e.id, label: `${e.lastName}, ${e.firstName} (${e.personnelNo})` })) },
        ]}
        transform={(v) => ({ ...v, employeeId: v.employeeId || null })}
        invalidate={["/members"]}
        success={t("mem.saved")}
        onDone={(out) => setPw(out.initialPassword)}
      />
      <FormDialog
        key={role?.id}
        open={role !== null}
        onOpenChange={(o) => !o && setRole(null)}
        title={t("users.changeRole")}
        description={role?.displayName}
        method="PUT"
        path={`/members/${role?.id}/role`}
        initial={{ role: role?.role ?? "employee" }}
        fields={[{ name: "role", label: t("mem.role"), type: "select", required: true, options: roleOptions }]}
        invalidate={["/members"]}
        success={t("mem.saved")}
      />
      {pw && (
        <Dialog open onOpenChange={(o) => !o && setPw(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{t("mem.tempPassword")}</DialogTitle>
              <DialogDescription>{t("users.initialPasswordHint")}</DialogDescription>
            </DialogHeader>
            <div className="flex gap-2">
              <Input readOnly value={pw} className="font-mono" onFocus={(e) => e.target.select()} aria-label={t("mem.tempPassword")} />
              <Button variant="outline" onClick={() => navigator.clipboard.writeText(pw).then(() => toast.success(t("common.copied")))} aria-label={t("common.copy")}>
                <Copy />
              </Button>
            </div>
            <p className="flex items-start gap-2 rounded-xl bg-warning-soft p-3 text-sm text-warning">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {t("term.keyOnce")}
            </p>
            <DialogFooter>
              <Button onClick={() => setPw(null)}>{t("common.close")}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
