"use client";

import { use, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Download, Search, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader, Section, Stat } from "@/components/app/page";
import { Q } from "@/components/app/states";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { fmtDateTime, monthName, num } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

export default function PayrollDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const q = useApi<Schemas["PayrollDetail"]>(`/payroll/exports/${id}`);
  const wage = useApi<Schemas["WageType"][]>("/wage-types");
  const codes = useMemo(() => [...new Set((q.data?.lines ?? []).map((l) => l.wageTypeCode))].sort(), [q.data]);
  const wageName = (code: string) => wage.data?.find((w) => w.code === code)?.name ?? code;
  const e = q.data?.export;
  return (
    <>
      <PageHeader
        back="/lohnexport"
        title={e ? `${t("pay.title")} ${monthName(e.year, e.month, locale)}` : t("pay.title")}
        subtitle={e ? `${t("pay.createdAt")}: ${fmtDateTime(e.createdAt, locale)}` : undefined}
        actions={
          <Button asChild>
            <a href={`/api/v1/payroll/exports/${id}/csv`} download onClick={() => setTimeout(() => qc.invalidateQueries({ queryKey: [`/payroll/exports/${id}`] }), 1500)} data-testid="download-csv">
              <Download /> {t("pay.downloadCsv")}
            </a>
          </Button>
        }
      />
      <Q q={q}>
        {(d) => {
          const people = new Map<string, { name: string; no: string; lines: Map<string, number> }>();
          for (const l of d.lines) {
            const p = people.get(l.employeeId) ?? { name: `${l.lastName}, ${l.firstName}`, no: l.personnelNo, lines: new Map() };
            p.lines.set(l.wageTypeCode, (p.lines.get(l.wageTypeCode) ?? 0) + l.quantityHours);
            people.set(l.employeeId, p);
          }
          const s = search.trim().toLowerCase();
          const list = [...people.values()].filter((p) => !s || `${p.name} ${p.no}`.toLowerCase().includes(s)).sort((a, b) => a.no.localeCompare(b.no));
          const totals = codes.map((c) => d.lines.filter((l) => l.wageTypeCode === c).reduce((x, l) => x + l.quantityHours, 0));
          return (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat label={t("pay.employees")} value={String(d.export.employeeCount)} />
                <Stat label={t("pay.lines")} value={String(d.export.lineCount)} />
                <Stat label={t("pay.downloads")} value={String(d.export.downloadedCount)} />
                <Stat label={t("pay.checksum")} value={<code className="text-sm">{d.export.sha256.slice(0, 10)}…</code>} icon={ShieldCheck} />
              </div>
              <Section
                title={t("pay.lines")}
                pad={false}
                actions={
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                    <Input className="h-9 w-52 pl-9" placeholder={t("emp.search")} value={search} onChange={(ev) => setSearch(ev.target.value)} aria-label={t("common.search")} />
                  </div>
                }
              >
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[48rem] text-sm">
                    <caption className="sr-only">{t("pay.lines")}</caption>
                    <thead>
                      <tr className="border-b bg-muted/50 text-xs text-muted-foreground">
                        <th scope="col" className="px-4 py-2.5 text-left font-semibold">
                          {t("common.employee")}
                        </th>
                        {codes.map((c) => (
                          <th key={c} scope="col" className="px-3 py-2.5 text-right font-semibold" title={wageName(c)}>
                            <span className="block font-mono">{c}</span>
                            <span className="block max-w-28 truncate font-normal">{wageName(c)}</span>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((p) => (
                        <tr key={p.no} className="border-b last:border-0 hover:bg-muted/30">
                          <th scope="row" className="px-4 py-2 text-left font-medium">
                            {p.name} <span className="ml-1 text-xs font-normal text-muted-foreground">{p.no}</span>
                          </th>
                          {codes.map((c) => (
                            <td key={c} className="tabular px-3 py-2 text-right">
                              {p.lines.has(c) ? num(p.lines.get(c) ?? 0, locale, 2) : <span className="text-muted-foreground">–</span>}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 bg-muted/40 font-semibold">
                        <th scope="row" className="px-4 py-2.5 text-left">
                          {t("common.total")}
                        </th>
                        {totals.map((x, i) => (
                          <td key={codes[i]} className="tabular px-3 py-2.5 text-right">
                            {num(x, locale, 2)}
                          </td>
                        ))}
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </Section>
              <p className="text-xs text-muted-foreground">{t("pay.hoursNote")}</p>
            </div>
          );
        }}
      </Q>
    </>
  );
}
