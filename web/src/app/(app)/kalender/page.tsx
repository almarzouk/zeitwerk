"use client";

import { useState } from "react";
import { PageHeader } from "@/components/app/page";
import { MonthPicker } from "@/components/app/pickers";
import { EmptyState, Q } from "@/components/app/states";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { addDays, currentYM, todayISO } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const pad = (n: number) => String(n).padStart(2, "0");

export default function CalendarPage() {
  const { t, locale } = useI18n();
  const [ym, setYm] = useState(currentYM());
  const first = `${ym.year}-${pad(ym.month)}-01`;
  const n = new Date(Date.UTC(ym.year, ym.month, 0)).getUTCDate();
  const last = `${ym.year}-${pad(ym.month)}-${pad(n)}`;
  const days = Array.from({ length: n }, (_, i) => addDays(first, i));
  const today = todayISO();
  const q = useApi<Schemas["CalendarEntry"][]>("/absences/calendar", { from: first, to: last });
  const wd = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
  const short = new Intl.DateTimeFormat(locale === "de" ? "de-DE" : "en-GB", { weekday: "narrow", timeZone: "UTC" });
  return (
    <>
      <PageHeader title={t("cal.title")} subtitle={t("cal.subtitle")} actions={<MonthPicker year={ym.year} month={ym.month} onChange={setYm} />} />
      <Q q={q} empty={<EmptyState title={t("cal.empty")} />}>
        {(entries) => {
          const people = new Map<string, { name: string; items: Schemas["CalendarEntry"][] }>();
          for (const e of entries) {
            const p = people.get(e.employeeId) ?? { name: e.name, items: [] };
            p.items.push(e);
            people.set(e.employeeId, p);
          }
          const rows = [...people.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name, "de"));
          const legend = new Map(entries.map((e) => [e.kind, e.color]));
          return (
            <div className="space-y-4">
              <div className="overflow-x-auto rounded-2xl border bg-card shadow-[var(--shadow-card)]">
                <table className="w-full min-w-[56rem] border-collapse text-xs">
                  <caption className="sr-only">{t("cal.title")}</caption>
                  <thead>
                    <tr className="border-b bg-muted/50">
                      <th scope="col" className="sticky left-0 z-10 w-44 bg-muted px-3 py-2 text-left font-semibold">
                        {t("common.employee")}
                      </th>
                      {days.map((d) => (
                        <th
                          key={d}
                          scope="col"
                          className={cn("w-7 px-0 py-1.5 text-center font-medium", (wd(d) === 0 || wd(d) === 6) && "bg-muted text-muted-foreground", d === today && "text-primary")}
                        >
                          <span className="block text-[10px] uppercase">{short.format(new Date(`${d}T12:00:00Z`))}</span>
                          <span className="tabular">{Number(d.slice(8))}</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(([id, p]) => (
                      <tr key={id} className="border-b last:border-0">
                        <th scope="row" className="sticky left-0 z-10 truncate bg-card px-3 py-2 text-left font-medium">
                          {p.name}
                        </th>
                        {days.map((d) => {
                          const hit = p.items.find((e) => e.startDate <= d && e.endDate >= d);
                          const weekend = wd(d) === 0 || wd(d) === 6;
                          return (
                            <td key={d} className={cn("h-9 p-0.5", weekend && "bg-muted/60")} title={hit ? `${p.name}: ${hit.kind}` : undefined}>
                              {hit && !weekend && (
                                <span
                                  className={cn("block h-full rounded-[5px]", hit.status === "pending" && "opacity-50 [background-image:repeating-linear-gradient(45deg,transparent_0_3px,rgba(255,255,255,.5)_3px_6px)]")}
                                  style={{ backgroundColor: hit.color }}
                                  aria-label={`${hit.kind}${hit.status === "pending" ? ` (${t("status.pending")})` : ""}`}
                                  role="img"
                                />
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                <span className="font-semibold text-muted-foreground">{t("cal.legend")}:</span>
                {[...legend.entries()].map(([k, c]) => (
                  <span key={k} className="inline-flex items-center gap-1.5">
                    <span className="size-3 rounded" style={{ background: c }} aria-hidden /> {k}
                  </span>
                ))}
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <span className="size-3 rounded bg-primary opacity-50" aria-hidden /> {t("status.pending")}
                </span>
              </div>
            </div>
          );
        }}
      </Q>
    </>
  );
}
