"use client";

import type { Schemas } from "@/lib/api/client";
import { num } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";

/** BalanceView shows a vacation balance, one mark for every day. */
export function BalanceView({ b }: { b: Schemas["Balance"] }) {
  const { t, locale } = useI18n();
  const total = Math.max(0, b.entitlement + b.carriedOver - b.expired);
  const ends = [b.taken, b.taken + b.planned, b.taken + b.planned + b.pending];
  const kind = (i: number) => (i < ends[0] ? "vb-taken" : i < ends[1] ? "vb-planned" : i < ends[2] ? "vb-pending" : "vb-free");
  const rows: [Key, number, string?][] = [
    ["vac.entitlement", b.entitlement],
    ["vac.carriedOver", b.carriedOver],
    ["vac.expired", -b.expired],
    ["vac.taken", -b.taken, "vb-taken"],
    ["vac.planned", -b.planned, "vb-planned"],
    ["vac.pending", -b.pending, "vb-pending"],
  ];
  return (
    <div className="grid gap-x-10 gap-y-6 md:grid-cols-[auto_1fr] md:items-center">
      <p>
        <b className="tabular block text-[5.5rem] font-extrabold leading-[0.85] tracking-[-0.06em] text-primary">{num(b.remaining, locale, b.remaining % 1 ? 1 : 0)}</b>
        <span className="mt-3 block font-semibold">{t("vac.remaining")}</span>
      </p>
      <div>
        <div className="vb" role="img" aria-label={`${t("vac.taken")} ${b.taken}, ${t("vac.planned")} ${b.planned}, ${t("vac.pending")} ${b.pending}, ${t("vac.remaining")} ${b.remaining}`}>
          {Array.from({ length: Math.ceil(total) }, (_, i) => (
            <i key={i} className={kind(i)} />
          ))}
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-x-8 gap-y-2.5 text-sm sm:grid-cols-3">
          {rows.map(([k, n, mark]) => (
            <div key={k} className="flex items-center gap-2">
              {mark && <i className={`vb-key ${mark}`} aria-hidden />}
              <dt className="text-muted-foreground">{t(k)}</dt>
              <dd className="tabular ml-auto font-bold">{num(n, locale, n % 1 ? 1 : 0)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
