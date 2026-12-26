"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { keepPreviousData } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/app/page";
import { ErrorState, LoadingState } from "@/components/app/states";
import { SeatDial } from "@/components/instrument/tick-dials";
import { Choice, countTicks, Panel, RankBars, Sheet, Split, Trend, useUrlState } from "@/components/viz";
import type { Schemas } from "@/lib/api/client";
import { useApi } from "@/lib/api/hooks";
import { addDays, fmtDate, fmtDateTime, fmtLongDay, num, todayISO } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { Freshness, Reading, reload, Ticks } from "./parts";

const FRESH = { refetchInterval: 60_000, placeholderData: keepPreviousData };
const PLANS = ["starter", "business", "enterprise"] as const;
const FILTER = ["alle", ...PLANS] as const;
const RANGES = ["14", "30", "90"] as const;
const MEASURES = ["plaetze", "buchungen"] as const;
const COLOR = { starter: "var(--viz-5)", business: "var(--viz-2)", enterprise: "var(--viz-1)" };

export function PlatformDashboard() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [range, setRange] = useUrlState("zeitraum", "30", RANGES);
  const [plan, setPlan] = useUrlState("tarif", "alle", FILTER);
  const [measure, setMeasure] = useUrlState("wert", "plaetze", MEASURES);
  const [open, setOpen] = useState<string | null>(null);
  const stats = useApi<Schemas["PlatformStats"]>("/platform/stats", { days: Number(range) }, FRESH);
  const tenants = useApi<Schemas["PlatformTenant"][]>("/platform/tenants", undefined, FRESH);
  const queries = [stats, tenants];
  const broken = queries.find((q) => q.isError && !q.data);
  const s = stats.data;
  const all = tenants.data ?? [];
  const rows = all.filter((r) => plan === "alle" || r.plan === plan);
  const most = Math.max(1, ...all.map((r) => r.entries30d));
  const one = all.find((r) => r.id === open);
  const n = (v: number) => num(v, locale);
  // the API leaves out days without entries; a gap has to show as a gap
  const counted = new Map(s?.perDay.map((d) => [d.day, d.entries]));
  const perDay = Array.from({ length: Number(range) }, (_, i) => addDays(todayISO(), i - Number(range) + 1)).map((day) => ({ day, entries: counted.get(day) ?? 0 }));
  const planName = (p: string) => t(`plat.plan.${p}` as Key);

  return (
    <>
      <PageHeader
        title={t("plat.title")}
        subtitle={t("plat.subtitle")}
        actions={<Freshness queries={queries} />}
      />
      <div className="mb-5 flex flex-wrap items-end gap-x-8 gap-y-3">
        <Choice label={t("dash.range")} value={range} onChange={setRange} options={RANGES.map((v) => ({ value: v, label: t("dash.days", { n: v }) }))} />
        <Choice label={t("plat.plan")} value={plan} onChange={setPlan} options={FILTER.map((v) => ({ value: v, label: v === "alle" ? t("pf.allPlans") : planName(v) }))} />
      </div>
      {broken ? (
        <ErrorState error={broken.error} onRetry={() => reload(queries)} />
      ) : !s || !tenants.data ? (
        <LoadingState rows={8} />
      ) : (
        <>
          <section className="wk" aria-label={t("pf.clocks", { n: rows.length })}>
            <header className="wk-head">
              <div>
                <h2>{t(rows.length === 1 ? "pf.clocksOne" : "pf.clocks", { n: rows.length, p: n(rows.reduce((x, r) => x + r.activeEmployees, 0)) })}</h2>
                <p>{t(measure === "plaetze" ? "pf.seatHint" : "pf.entryHint")}</p>
              </div>
              <div className="wk-tools" role="group" aria-label={t("dash.measure")}>
                {MEASURES.map((m) => (
                  <button key={m} type="button" className={measure === m ? "wk-button wk-play" : "wk-button"} aria-pressed={measure === m} onClick={() => setMeasure(m)}>
                    {t(m === "plaetze" ? "plat.seats" : "pf.entries")}
                  </button>
                ))}
              </div>
            </header>
            <ul className="pf-clocks">
              {rows.map((r) => {
                const free = r.seatLimit === 0;
                const byEntries = measure === "buchungen";
                return (
                  <li key={r.id}>
                    <button type="button" onClick={() => setOpen(r.id)}>
                      {byEntries ? (
                        <SeatDial on={Math.round((r.entries30d / most) * 100)} of={100}>
                          <b className="dial-count">{n(r.entries30d)}</b>
                          <span>{t("pf.entries")}</span>
                        </SeatDial>
                      ) : (
                        <SeatDial on={r.activeEmployees} of={free ? null : r.seatLimit}>
                          <b className="dial-count">{r.activeEmployees}</b>
                          <span>{free ? t("pf.noLimit") : t("pf.ofSeats", { n: r.seatLimit })}</span>
                        </SeatDial>
                      )}
                      <span className="pf-name">
                        <b>{r.name}</b>
                        <span>
                          {r.city}, {planName(r.plan)}
                        </span>
                        {r.overLimit && <strong>{t("plat.overLimit")}</strong>}
                        {r.suspendedAt && <strong>{t("plat.statusSuspended")}</strong>}
                      </span>
                    </button>
                  </li>
                );
              })}
              {rows.length === 0 && <li className="self-center text-lg font-medium">{t("pf.none")}</li>}
            </ul>
          </section>

          <div className="rd-row my-7">
            <Reading label={t("plat.tenants")} value={s.tenants} href="/plattform/betriebe" ticks={<Ticks on={s.tenants - s.suspended} of={s.tenants} />} hint={s.suspended ? `${s.suspended} ${t("plat.suspended")}` : t("pf.allActive")} />
            <Reading label={t("plat.employees")} value={s.activeEmployees} format={n} href="/plattform/betriebe" hint={t("pf.average", { n: num(s.activeEmployees / Math.max(1, s.tenants), locale) })} />
            <Reading label={t("plat.users")} value={s.users} format={n} href="/plattform/betriebe" ticks={<Ticks on={s.activeUsers7d} of={s.users} />} hint={t("plat.active7d", { n: s.activeUsers7d })} />
            <Reading label={t("plat.entries30d")} value={s.entries30d} format={n} href="/plattform/betriebe" hint={t("plat.absences30d", { n: s.absences30d, m: s.exports30d })} />
          </div>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Panel title={t("pf.perDay")} note={t("pf.perDayHint")} table={{ head: [t("common.date"), t("pf.entries")], rows: perDay.map((d) => [fmtDate(d.day, locale), n(d.entries)]) }}>
              <Trend
                label={t("pf.perDay")}
                kind="bar"
                busy={stats.isPlaceholderData}
                x={perDay.map((d) => fmtDate(d.day, locale, { year: undefined, day: "numeric", month: "numeric" }))}
                xLong={perDay.map((d) => fmtLongDay(d.day, locale))}
                series={[{ key: "b", label: t("pf.entries"), color: "var(--viz-1)", values: perDay.map((d) => d.entries) }]}
                format={n}
                ticks={countTicks}
                height={270}
              />
            </Panel>
            <Panel title={t("plat.plans")} note={t("pf.plansHint")}>
              <Split label={t("plat.plans")} format={n} picked={plan === "alle" ? null : plan} onPick={(k) => setPlan(k === plan ? "alle" : (k as (typeof PLANS)[number]))} parts={PLANS.map((p) => ({ key: p, label: planName(p), value: s.plans[p] ?? 0, color: COLOR[p] }))} />
              <dl className="mt-6 grid grid-cols-2 gap-y-2 border-t pt-4 text-sm">
                <dt className="text-muted-foreground">{t("plat.version")}</dt>
                <dd className="tabular text-right font-semibold">{s.version}</dd>
                <dt className="text-muted-foreground">{t("plat.database")}</dt>
                <dd className="text-right font-semibold">{s.database}</dd>
              </dl>
            </Panel>
            <Panel className="lg:col-span-2" title={t("plat.topTenants")} note={t("pf.topHint")}>
              <RankBars format={n} parts={[...rows].sort((a, b) => b.entries30d - a.entries30d).map((r) => ({ key: r.id, label: r.name, note: `${r.city}, ${planName(r.plan)}`, value: r.entries30d }))} onPick={setOpen} />
            </Panel>
          </div>
        </>
      )}

      <Sheet
        open={one !== undefined}
        onClose={() => setOpen(null)}
        title={one?.name ?? ""}
        note={one && `${one.industry}, ${one.city}`}
        close={t("shell.close")}
        footer={
          <button type="button" className={buttonVariants()} onClick={() => router.push("/plattform/betriebe")}>
            {t("nav.platformTenants")} <ArrowRight />
          </button>
        }
      >
        {one && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 py-4 text-[0.9375rem]">
            {(
              [
                [t("plat.plan"), planName(one.plan)],
                [t("plat.seats"), `${one.activeEmployees} / ${one.seatLimit || t("plat.unlimited")}`],
                [t("plat.users"), n(one.users)],
                [t("plat.entries30d"), n(one.entries30d)],
                [t("plat.lastActivity"), one.lastActivityAt ? fmtDateTime(one.lastActivityAt, locale) : "–"],
                [t("plat.status"), one.suspendedAt ? t("plat.statusSuspended") : t("plat.statusActive")],
              ] as [string, string][]
            ).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="tabular text-right font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
        )}
      </Sheet>
    </>
  );
}
