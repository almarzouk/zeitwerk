"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, PageHeader, Pager } from "@/components/app/page";
import { DataTable } from "@/components/app/data-table";
import { FormDialog, NativeSelect } from "@/components/app/form";
import { EmptyState, Q } from "@/components/app/states";
import { employeeFields, employeeTransform } from "@/components/app/employee-form";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { fmtDate, hm, todayISO } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export default function EmployeesPage() {
  const { t, locale } = useI18n();
  const { is } = useSession();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [team, setTeam] = useState("");
  const [exited, setExited] = useState(false);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const teams = useApi<Schemas["ListTeamsRow"][]>("/teams");
  const deps = useApi<Schemas["ListDepartmentsRow"][]>(open ? "/departments" : null);
  const locs = useApi<Schemas["ListLocationsRow"][]>(open ? "/locations" : null);
  const q = useApi<Schemas["ListEmployeesRowList"]>("/employees", { q: search.trim() || undefined, teamId: team || undefined, includeExited: exited || undefined, page, pageSize: 25 });
  return (
    <>
      <PageHeader
        title={t("emp.title")}
        subtitle={q.data ? t("emp.subtitle", { n: q.data.total }) : undefined}
        actions={
          is("hr") && (
            <Button onClick={() => setOpen(true)} data-testid="new-employee">
              <Plus /> {t("emp.new")}
            </Button>
          )
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1 sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            className="pl-9"
            placeholder={t("emp.search")}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            aria-label={t("common.search")}
          />
        </div>
        {(teams.data?.length ?? 0) > 1 && (
          <NativeSelect className="w-48" value={team} onChange={(e) => (setTeam(e.target.value), setPage(1))} aria-label={t("common.team")}>
            <option value="">{t("emp.allTeams")}</option>
            {teams.data?.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </NativeSelect>
        )}
        <label className="flex h-10 items-center gap-2 rounded-xl border bg-card px-3 text-sm">
          <input type="checkbox" checked={exited} onChange={(e) => setExited(e.target.checked)} className="size-4 accent-[var(--primary)]" />
          {t("emp.includeExited")}
        </label>
      </div>
      <Q q={q} isEmpty={(d) => d.items.length === 0} empty={<EmptyState title={t("emp.empty")} />}>
        {(d) => (
          <>
            <DataTable
              rows={d.items}
              rowKey={(r) => r.id}
              caption={t("emp.title")}
              href={(r) => `/mitarbeiter/${r.id}`}
              columns={[
                {
                  key: "n",
                  header: t("common.name"),
                  cell: (r) => (
                    <span className="flex items-center gap-3">
                      <Avatar name={`${r.firstName} ${r.lastName}`} className="hidden sm:grid" />
                      <span className="min-w-0">
                        <span className="block font-medium">
                          {r.lastName}, {r.firstName}
                        </span>
                        <span className="block text-xs text-muted-foreground">{r.jobTitle}</span>
                      </span>
                    </span>
                  ),
                },
                { key: "p", header: t("common.personnelNo"), cell: (r) => <span className="tabular">{r.personnelNo}</span> },
                { key: "t", header: t("common.team"), cell: (r) => r.teamName || "–" },
                { key: "l", header: t("common.location"), cell: (r) => r.locationName || "–", mobile: false },
                { key: "c", header: t("emp.contract"), cell: (r) => (r.contractKind ? t(`contract.kind.${r.contractKind}` as Key) : "–"), mobile: false },
                { key: "w", header: t("emp.weekly"), align: "right", cell: (r) => <span className="tabular">{r.weeklyMinutes ? hm(r.weeklyMinutes) : "–"}</span> },
                {
                  key: "e",
                  header: t("emp.entry"),
                  cell: (r) =>
                    r.exitDate && r.exitDate < todayISO() ? (
                      <span className="text-muted-foreground">{t("emp.exitedOn", { date: fmtDate(r.exitDate, locale) })}</span>
                    ) : (
                      fmtDate(r.entryDate, locale)
                    ),
                  mobile: false,
                },
              ]}
            />
            <Pager page={d.page} pageSize={d.pageSize} total={d.total} onPage={setPage} />
          </>
        )}
      </Q>
      <FormDialog<Schemas["Employee"]>
        open={open}
        onOpenChange={setOpen}
        title={t("emp.new")}
        path="/employees"
        initial={{ entryDate: todayISO(), locationId: locs.data?.[0]?.id ?? "" }}
        fields={employeeFields(t, teams.data ?? [], deps.data ?? [], locs.data ?? [])}
        transform={employeeTransform}
        invalidate={["/employees"]}
        success={t("emp.created")}
        submitLabel={t("emp.new")}
        onDone={(e) => router.push(`/mitarbeiter/${e.id}`)}
      />
    </>
  );
}
