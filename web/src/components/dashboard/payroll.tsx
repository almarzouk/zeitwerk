"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { ArrowRight, Download } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { ErrorState, LoadingState } from "@/components/app/states";
import { YearDial, type MonthMark } from "@/components/instrument/tick-dials";
import { Choice, Panel, RankBars, Trend, useUrlState } from "@/components/viz";
import { api, type ApiError, type Schemas } from "@/lib/api/client";
import { useApi } from "@/lib/api/hooks";
import { currentYM, fmtDateTime, monthName, num, shiftMonth } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Freshness, Reading, reload, Ticks } from "./parts";

const COLOR: Record<string, string> = { "1100": "var(--viz-1)", "1200": "var(--viz-5)", "1210": "var(--viz-4)", "1220": "var(--viz-3)" };
const EXTRA = ["1100", "1200", "1210", "1220"];

/** The year of the payroll office: which months are ready, which are exported, and what is in them. */
export function PayrollYear() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const exportsQ = useApi<Schemas["ListPayrollExportsRow"][]>("/payroll/exports", undefined, { refetchInterval: 60_000 });
  const periods = useApi<Schemas["LockedPeriodsRow"][]>("/payroll/periods", undefined, { refetchInterval: 60_000 });
  const wage = useApi<Schemas["WageType"][]>("/wage-types");
  const list = useMemo(() => exportsQ.data ?? [], [exportsQ.data]);
  const newest = list[0];
  const [jahr, setJahr] = useUrlState<string>("jahr", "");
  const [monat, setMonat] = useUrlState<string>("monat", "");
  const [art, setArt] = useUrlState<string>("art", "");
  const year = Number(jahr) || newest?.year || currentYM().year;
  const month = Math.min(12, Math.max(1, Number(monat) || (newest?.year === year ? newest.month : currentYM().month)));
  const years = [...new Set([...list.map((x) => x.year), ...(periods.data ?? []).map((x) => x.year), currentYM().year])].sort();
  // the newest export of each month of the year
  const ofYear = useMemo(() => {
    const out = new Map<number, Schemas["ListPayrollExportsRow"]>();
    for (const x of list) if (x.year === year && !out.has(x.month)) out.set(x.month, x);
    return out;
  }, [list, year]);
  const ids = [...ofYear.entries()].sort((a, b) => a[0] - b[0]);
  const details = useQueries({
    queries: ids.map(([, x]) => ({ queryKey: [`/payroll/exports/${x.id}`, {}], queryFn: ({ signal }: { signal: AbortSignal }) => api<Schemas["PayrollDetail"]>(`/payroll/exports/${x.id}`, { signal }), staleTime: 60_000 })),
  });

  const queries = [exportsQ, periods, wage];
  const broken = [...queries, ...details].find((q) => q.isError && !q.data);
  if (broken) return <ErrorState error={broken.error as ApiError} onRetry={() => reload([...queries, ...details])} />;
  if (exportsQ.isPending || periods.isPending || wage.isPending || (details.length > 0 && details.every((d) => d.isPending))) return <LoadingState rows={8} />;

  const lines = new Map(ids.map(([m], i) => [m, details[i]?.data?.lines ?? []]));
  const hoursOf = (m: number, code?: string) => (lines.get(m) ?? []).reduce((s, l) => (code && l.wageTypeCode !== code ? s : s + l.quantityHours), 0);
  const locked = new Map((periods.data ?? []).filter((p) => p.year === year).map((p) => [p.month, p.lockedCount]));
  const marks: MonthMark[] = Array.from({ length: 12 }, (_, i) => ({ value: hoursOf(i + 1, art || undefined), state: ofYear.has(i + 1) ? "exported" : locked.has(i + 1) ? "locked" : "open" }));
  const codes = [...new Set([...(wage.data ?? []).map((w) => w.code), ...[...lines.values()].flat().map((l) => l.wageTypeCode)])].sort();
  const nameOf = (code: string) => (wage.data?.find((w) => w.code === code)?.name ?? code).replace(/ \(.*\)$/, "");
  const x = ofYear.get(month);
  const mark = marks[month - 1];
  const hours = (v: number) => `${num(v, locale, v < 100 ? 1 : 0)} ${t("unit.hours")}`;
  const title = monthName(year, month, locale);
  const state = x ? t("py.exported", { d: fmtDateTime(x.createdAt, locale) }) : mark.state === "locked" ? t("py.locked", { n: locked.get(month) ?? 0 }) : t("py.open");
  const next = shiftMonth(newest?.year ?? year, newest?.month ?? month, 1);

  // who carries the hours of the chosen wage type
  const people = new Map<string, { name: string; v: number }>();
  for (const l of lines.get(month) ?? []) {
    if (art ? l.wageTypeCode !== art : !EXTRA.includes(l.wageTypeCode)) continue;
    const p = people.get(l.employeeId) ?? { name: `${l.firstName} ${l.lastName}`, v: 0 };
    people.set(l.employeeId, { ...p, v: p.v + l.quantityHours });
  }
  const top = [...people].sort((a, b) => b[1].v - a[1].v).slice(0, 7);
  const shownMonths = ids.map(([m]) => m);
  const extra = EXTRA.filter((c) => codes.includes(c));
  const sum = (m: number) => extra.reduce((s, c) => s + hoursOf(m, c), 0);

  return (
    <>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div className="flex min-w-0 flex-wrap items-end gap-x-8 gap-y-3">
          {years.length > 1 && <Choice label={t("common.year")} value={String(year)} onChange={(v) => { setJahr(v); setMonat(""); }} options={years.map((y) => ({ value: String(y), label: String(y) }))} />}
          <Choice label={t("pay.wageType")} value={art} onChange={setArt} options={[{ value: "", label: t("py.allTypes") }, ...(wage.data ?? []).filter((w) => w.kind !== "regular" && w.kind !== "other_absence" && ids.some(([m]) => hoursOf(m, w.code) > 0)).map((w) => ({ value: w.code, label: t(`py.kind.${w.kind}` as Key) }))]} />
        </div>
        <Freshness queries={queries} />
      </div>

      <section className="od py" aria-label={t("py.title", { year })}>
        <div className="od-dial">
          <YearDial
            months={marks}
            names={Array.from({ length: 12 }, (_, i) => monthName(year, i + 1, locale).slice(0, 3))}
            month={month}
            onMonth={(m) => setMonat(String(m))}
            label={t("py.pick")}
            valueText={`${title}: ${x ? hours(mark.value) : state}`}
          >
            <b className="dial-count">{x ? num(mark.value, locale) : "–"}</b>
            <span>{t("unit.hours")}</span>
          </YearDial>
          <ul className="py-key">
            <li><i className="py-key-full" /> {t("py.keyExported")}</li>
            <li><i className="py-key-locked" /> {t("py.keyLocked")}</li>
            <li><i className="py-key-open" /> {t("py.keyOpen")}</li>
          </ul>
        </div>
        <div className="od-side on-field">
          <h2 className="text-[1.75rem] font-extrabold leading-tight tracking-[-0.03em]">{title}</h2>
          <p className="mb-5 mt-1 text-field-soft">{state}</p>
          {x ? (
            <>
              <RankBars
                format={hours}
                picked={art || null}
                onPick={(k) => setArt(k === art ? "" : k)}
                parts={codes.map((c) => ({ key: c, label: nameOf(c), value: hoursOf(month, c), color: "#fff" })).filter((p) => p.value > 0)}
              />
              <div className="mt-6 flex flex-wrap gap-2">
                <Link href={`/lohnexport/${x.id}`} className={cn(buttonVariants(), "bg-white text-[#1f2bd8] hover:bg-[#0c0f3a] hover:text-white")}>
                  {t("py.openExport")} <ArrowRight />
                </Link>
                <a href={`/api/v1/payroll/exports/${x.id}/csv`} download className={cn(buttonVariants(), "bg-field-deep text-white hover:bg-white hover:text-[#0c0f3a]")}>
                  <Download /> CSV
                </a>
              </div>
            </>
          ) : (
            <p className="max-w-[46ch] text-lg font-medium">{mark.state === "locked" ? t("py.lockedHint") : t("py.openHint")}</p>
          )}
        </div>
      </section>

      <div className="rd-row my-7">
        <Reading label={t("py.done")} value={ofYear.size} href={x ? `/lohnexport/${x.id}` : undefined} ticks={<Ticks on={ofYear.size} of={12} />} hint={t("py.ofYear", { year })} />
        <Reading label={t("py.people")} value={newest?.employeeCount ?? 0} href={newest && `/lohnexport/${newest.id}`} hint={newest && t("py.inExport", { month: monthName(newest.year, newest.month, locale) })} />
        <Reading label={t("py.extra")} value={newest?.year === year ? sum(newest.month) : 0} format={(v) => num(v, locale)} unit={t("unit.hours")} href="/lohnarten" hint={t("py.extraHint")} />
        <Reading label={t("py.next")} value={next.month} format={() => monthName(next.year, next.month, locale).replace(/ \d+$/, "")} hint={locked.has(next.month) ? t("py.locked", { n: locked.get(next.month)! }) : t("py.notLocked")} />
      </div>

      <div className="mb-7 grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title={t("py.trend")} note={t("py.trendHint")} table={{ head: [t("common.month"), ...extra.map(nameOf)], rows: shownMonths.map((m) => [monthName(year, m, locale), ...extra.map((c) => hours(hoursOf(m, c)))]) }}>
          <Trend
            label={t("py.trend")}
            kind="stacked"
            x={shownMonths.map((m) => monthName(year, m, locale).slice(0, 3))}
            xLong={shownMonths.map((m) => monthName(year, m, locale))}
            series={extra.map((c) => ({ key: c, label: nameOf(c), color: COLOR[c], values: shownMonths.map((m) => hoursOf(m, c)) }))}
            format={hours}
            axisFormat={(v) => num(v, locale)}
            totalLabel={t("dash.together")}
            height={370}
            onPick={(i) => { setMonat(String(shownMonths[i])); window.scrollTo({ top: 0, behavior: "smooth" }); }}
          />
        </Panel>
        <Panel title={art ? t("py.whoType", { type: nameOf(art) }) : t("py.who")} note={title}>
          {top.length ? <RankBars format={hours} parts={top.map(([id, p]) => ({ key: id, label: p.name, value: p.v }))} onPick={() => x && router.push(`/lohnexport/${x.id}`)} /> : <p className="text-sm text-muted-foreground">{t("py.nobody")}</p>}
        </Panel>
      </div>
    </>
  );
}
