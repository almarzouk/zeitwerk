"use client";

import { ArrowRight, Check, X } from "lucide-react";
import { PageHeader, StatusBadge } from "@/components/app/page";
import { ActionButton } from "@/components/app/form";
import { EmptyState, Q } from "@/components/app/states";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { fmtDateTime, fmtLongDay, fmtTime } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export default function SwapsPage() {
  const { t, locale } = useI18n();
  const { employeeId, is } = useSession();
  const q = useApi<Schemas["ListSwapsRow"][]>("/swaps");
  const lead = is("team_lead", "hr", "admin");
  return (
    <>
      <PageHeader title={t("swap.title")} subtitle={t("swap.subtitle")} />
      <Q q={q} empty={<EmptyState title={t("swap.empty")} />}>
        {(rows) => (
          <ul className="space-y-3">
            {rows.map((s) => {
              const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date(s.startsAt));
              const incoming = s.toEmployeeId === employeeId && s.status === "pending_colleague";
              const decide = lead && s.status === "pending_lead" && s.fromEmployeeId !== employeeId && s.toEmployeeId !== employeeId;
              return (
                <li key={s.id} className="rounded-2xl border bg-card p-4 shadow-[var(--shadow-card)] sm:flex sm:items-center sm:gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{s.fromName}</span>
                      <ArrowRight className="size-4 text-muted-foreground" aria-label={t("swap.to")} />
                      <span className="font-medium">{s.toName}</span>
                      <StatusBadge status={s.status} />
                    </div>
                    <p className="tabular mt-1 text-sm">
                      {fmtLongDay(day, locale)}, {fmtTime(s.startsAt, locale)}–{fmtTime(s.endsAt, locale)}
                    </p>
                    {s.message && <p className="mt-1 text-sm text-muted-foreground">„{s.message}“</p>}
                    <p className="mt-1 text-xs text-muted-foreground">{fmtDateTime(s.createdAt, locale)}</p>
                  </div>
                  {(incoming || decide) && (
                    <div className="mt-3 flex gap-2 sm:mt-0">
                      <ActionButton
                        label={t("common.reject")}
                        variant="outline"
                        icon={<X />}
                        path={`/swaps/${s.id}/reject`}
                        invalidate={["/swaps"]}
                        success={t("swap.rejected")}
                      />
                      <ActionButton
                        label={incoming ? t("swap.accept") : t("common.approve")}
                        icon={<Check />}
                        path={`/swaps/${s.id}/${incoming ? "accept" : "approve"}`}
                        invalidate={["/swaps", "/my/shifts"]}
                        success={incoming ? t("swap.accepted") : t("swap.approved")}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Q>
    </>
  );
}
