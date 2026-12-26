"use client";

import { useMemo, useState } from "react";
import { RefreshCw, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/app/page";
import { DataTable } from "@/components/app/data-table";
import { ActionButton } from "@/components/app/form";
import { EmptyState, Q } from "@/components/app/states";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { currentYM, fmtDate, shiftMonth, signedHm } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

export default function AccountsPage() {
  const { t, locale } = useI18n();
  const { is } = useSession();
  const [search, setSearch] = useState("");
  const q = useApi<Schemas["ListAccountsRow"][]>("/accounts");
  const prev = shiftMonth(currentYM().year, currentYM().month, -1);
  const max = useMemo(() => Math.max(60, ...(q.data ?? []).map((r) => Math.abs(r.balanceMinutes))), [q.data]);
  return (
    <>
      <PageHeader
        title={t("accs.title")}
        subtitle={t("accs.subtitle")}
        actions={
          <>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input className="w-56 pl-9" placeholder={t("emp.search")} value={search} onChange={(e) => setSearch(e.target.value)} aria-label={t("common.search")} />
            </div>
            {is("hr") && (
              <ActionButton label={t("accs.recalc")} variant="outline" size="default" icon={<RefreshCw />} path="/accounts/recalculate" body={prev} invalidate={["/accounts"]} success={t("accs.recalcDone")} />
            )}
          </>
        }
      />
      <Q q={q} empty={<EmptyState title={t("state.empty")} />}>
        {(rows) => {
          const s = search.trim().toLowerCase();
          const list = rows.filter((r) => !s || `${r.firstName} ${r.lastName} ${r.personnelNo}`.toLowerCase().includes(s));
          return (
            <DataTable
              rows={list}
              rowKey={(r) => r.employeeId}
              caption={t("accs.title")}
              href={(r) => `/mitarbeiter/${r.employeeId}?tab=account`}
              columns={[
                { key: "n", header: t("common.employee"), cell: (r) => <span className="font-medium">{r.lastName}, {r.firstName}</span> },
                { key: "p", header: t("common.personnelNo"), cell: (r) => <span className="tabular text-muted-foreground">{r.personnelNo}</span>, mobile: false },
                { key: "t", header: t("common.team"), cell: (r) => r.teamName || "–" },
                {
                  key: "bar",
                  header: <span className="sr-only">{t("common.balance")}</span>,
                  mobile: false,
                  cell: (r) => (
                    <div className="relative mx-auto h-3 w-48 bg-[repeating-linear-gradient(90deg,var(--tick)_0_1px,transparent_1px_10%)]" aria-hidden>
                      <div className="absolute inset-y-0 left-1/2 w-[1.5px] bg-foreground" />
                      <div
                        className={cn("absolute inset-y-0.5", r.balanceMinutes >= 0 ? "left-1/2 rounded-r-sm bg-primary" : "right-1/2 rounded-l-sm bg-[color-mix(in_srgb,var(--primary)_45%,var(--card))]")}
                        style={{ width: `${(Math.abs(r.balanceMinutes) / max) * 50}%` }}
                      />
                    </div>
                  ),
                },
                {
                  key: "b",
                  header: t("common.balance"),
                  align: "right",
                  cell: (r) => <span className={cn("tabular font-bold", r.balanceMinutes < 0 && "text-muted-foreground")}>{signedHm(r.balanceMinutes)}</span>,
                },
                { key: "u", header: t("acc.untilShort"), cell: (r) => (r.calculatedUntil ? fmtDate(r.calculatedUntil, locale) : "–"), mobile: false },
              ]}
            />
          );
        }}
      </Q>
    </>
  );
}
