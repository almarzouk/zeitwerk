"use client";

import type { Schemas } from "@/lib/api/client";
import { num } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";

/** BalanceView shows a vacation balance with a stacked bar. */
export function BalanceView({ b }: { b: Schemas["Balance"] }) {
  const { t, locale } = useI18n();
  const total = b.entitlement + b.carriedOver - b.expired;
  const seg = (n: number) => `${total > 0 ? Math.max(0, (n / total) * 100) : 0}%`;
  const rows: [Key, number, string][] = [
    ["vac.entitlement", b.entitlement, ""],
    ["vac.carriedOver", b.carriedOver, ""],
    ["vac.expired", -b.expired, "text-muted-foreground"],
    ["vac.taken", -b.taken, ""],
    ["vac.planned", -b.planned, ""],
    ["vac.pending", -b.pending, "text-warning"],
  ];
  return (
    <div className="grid gap-6 md:grid-cols-[16rem_1fr] md:items-center">
      <div className="text-center md:text-left">
        <p className="text-sm text-muted-foreground">{t("vac.remaining")}</p>
        <p className="tabular text-6xl font-semibold tracking-tight text-primary">{num(b.remaining, locale, b.remaining % 1 ? 1 : 0)}</p>
        <p className="text-sm text-muted-foreground">{t("common.days")}</p>
      </div>
      <div className="space-y-4">
        <div className="flex h-4 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${t("vac.taken")} ${b.taken}, ${t("vac.planned")} ${b.planned}, ${t("vac.pending")} ${b.pending}, ${t("vac.remaining")} ${b.remaining}`}>
          <div className="bg-primary" style={{ width: seg(b.taken) }} />
          <div className="bg-primary/50" style={{ width: seg(b.planned) }} />
          <div className="bg-amber" style={{ width: seg(b.pending) }} />
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
          {rows.map(([k, n, cls]) => (
            <div key={k} className="flex justify-between gap-2 border-b pb-1.5">
              <dt className="text-muted-foreground">{t(k)}</dt>
              <dd className={`tabular font-medium ${cls}`}>{num(n, locale, n % 1 ? 1 : 0)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

