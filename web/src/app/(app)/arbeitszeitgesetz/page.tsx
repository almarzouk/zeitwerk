"use client";

import { ShieldCheck } from "lucide-react";
import { PageHeader, StatusBadge } from "@/components/app/page";
import { DataTable } from "@/components/app/data-table";
import { ActionButton, NativeSelect } from "@/components/app/form";
import { RangePicker } from "@/components/app/pickers";
import { EmptyState, Q } from "@/components/app/states";
import { Choice, useUrlState } from "@/components/viz";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { isDay } from "@/lib/clock";
import { addDays, fmtDate, fmtDateTime, todayISO } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";

const RULES = ["rest_11h", "break_6h", "break_9h", "continuous_6h", "daily_max", "daily_over_8h", "sunday_work", "holiday_work"] as const;

export default function ViolationsPage() {
  const { t, locale } = useI18n();
  const [von, setVon] = useUrlState<string>("von", addDays(todayISO(), -30));
  const [bis, setBis] = useUrlState<string>("bis", todayISO());
  const [alle, setAlle] = useUrlState("alle", "0", ["0", "1"] as const);
  const [rule, setRule] = useUrlState("regel", "", ["", ...RULES] as const);
  const [team, setTeam] = useUrlState<string>("team", "");
  const range = { from: isDay(von) ? von : addDays(todayISO(), -30), to: isDay(bis) ? bis : todayISO() };
  const setRange = (r: { from: string; to: string }) => {
    setVon(r.from);
    setBis(r.to);
  };
  const openOnly = alle !== "1";
  const q = useApi<Schemas["ListViolationsRow"][]>("/violations", { ...range, openOnly });
  const found = [...new Set((q.data ?? []).map((r) => r.rule))].sort((a, b) => RULES.indexOf(a as (typeof RULES)[number]) - RULES.indexOf(b as (typeof RULES)[number]));
  const teams = [...new Set((q.data ?? []).map((r) => r.teamName).filter(Boolean))].sort();
  const list = (q.data ?? []).filter((r) => (!rule || r.rule === rule) && (!team || r.teamName === team));
  return (
    <>
      <PageHeader
        title={t("viol.title")}
        subtitle={t("viol.subtitle")}
        actions={
          <div className="flex flex-wrap items-end gap-3">
            <RangePicker from={range.from} to={range.to} onChange={setRange} />
            <label className="flex h-10 items-center gap-2 rounded-lg border border-input bg-background px-3 text-sm font-medium">
              <input type="checkbox" checked={openOnly} onChange={(e) => setAlle(e.target.checked ? "0" : "1")} className="size-4 accent-[var(--primary)]" />
              {t("viol.openOnly")}
            </label>
          </div>
        }
      />
      <div className="mb-5 flex flex-wrap items-end gap-x-8 gap-y-3">
        <Choice
          label={t("viol.rule")}
          value={rule}
          onChange={setRule}
          options={["", ...found, ...(rule && !found.includes(rule) ? [rule] : [])].map((r) => ({ value: r as typeof rule, label: r ? t(`rule.short.${r}` as Key) : t("viol.allRules"), count: (q.data ?? []).filter((x) => (!r || x.rule === r) && (!team || x.teamName === team)).length }))}
        />
        {(teams.length > 1 || team) && (
          <NativeSelect value={team} onChange={(e) => setTeam(e.target.value)} aria-label={t("common.team")} className="w-56">
            <option value="">{t("dash.allTeams")}</option>
            {[...new Set([...teams, ...(team ? [team] : [])])].map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </NativeSelect>
        )}
      </div>
      <Q q={q} isEmpty={() => list.length === 0} empty={<EmptyState title={t("viol.empty")} />}>
        {() => (
          <DataTable
            rows={list}
            rowKey={(r) => r.id}
            caption={t("viol.title")}
            columns={[
              { key: "emp", header: t("common.employee"), cell: (r) => <span className="font-medium">{r.firstName} {r.lastName}</span> },
              { key: "day", header: t("common.date"), cell: (r) => fmtDate(r.workDate, locale) },
              { key: "rule", header: t("viol.rule"), cell: (r) => t(`rule.${r.rule}` as Key) },
              { key: "sev", header: t("viol.severity"), cell: (r) => <StatusBadge status={r.severity} label={t(`sev.${r.severity}` as Key)} /> },
              { key: "team", header: t("common.team"), cell: (r) => r.teamName || "–", mobile: false },
              {
                key: "ack",
                header: t("common.status"),
                cell: (r) =>
                  r.acknowledgedAt ? (
                    <span className="inline-flex items-start gap-1.5 text-sm font-medium" title={r.ackNote}>
                      <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
                      <span>
                        {fmtDateTime(r.acknowledgedAt, locale)}
                        {r.ackNote && <span className="block text-xs text-muted-foreground">{r.ackNote}</span>}
                      </span>
                    </span>
                  ) : (
                    <ActionButton
                      label={t("viol.ack")}
                      variant="outline"
                      path={`/violations/${r.id}/acknowledge`}
                      withNote
                      noteLabel={t("viol.ackNote")}
                      invalidate={["/violations", "/dashboard"]}
                      success={t("viol.acked")}
                    />
                  ),
              },
            ]}
          />
        )}
      </Q>
    </>
  );
}
