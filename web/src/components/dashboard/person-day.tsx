"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Dial, type Arc } from "@/components/instrument/dial";
import type { Block, Row } from "@/components/instrument/week";
import { Sheet } from "@/components/viz";
import { clock, isoOf, minuteOf } from "@/lib/clock";
import { fmtLongDay, hm } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";

/** Arcs of one calendar day. Work past midnight is cut off at the edge of the dial. */
export function dayArcs(row: Pick<Row, "blocks" | "rests">, from: number, to: number): Arc[] {
  const cut = (s: { from: number; to: number }, kind: Arc["kind"]): Arc | null => (s.to <= from || s.from >= to ? null : { kind, from: (Math.max(s.from, from) - from) / 60_000, to: (Math.min(s.to, to) - from) / 60_000 });
  return [
    ...row.rests.map((r) => cut(r, r.short ? "short" : "rest")),
    ...row.blocks.map((b) => cut(b, b.kind)),
    ...row.blocks.flatMap((b) => b.breaks.map((x) => cut(x, "break"))),
  ].filter((a): a is Arc => a !== null);
}

/** The record behind one bar of the week: one person, one day. */
export function PersonDay({ pick, edges, onClose }: { pick: { row: Row; block: Block | null } | null; edges: number[]; onClose: () => void }) {
  const { t, locale } = useI18n();
  const row = pick?.row;
  const block = pick?.block;
  const day = block ? isoOf(block.from) : null;
  const i = block ? edges.findIndex((e, k) => k < 7 && block.from >= e && block.from < edges[k + 1]) : -1;
  const rest = block ? row?.rests.find((r) => r.to === block.from) : undefined;
  const facts: [string, string, boolean?][] = block
    ? [
        [t("day.from"), clock(minuteOf(block.from))],
        [t("day.to"), block.open ? t("week.running") : clock(minuteOf(block.to))],
        [t("day.breaks"), block.breaks.length ? block.breaks.map((b) => `${clock(minuteOf(b.from))}–${clock(minuteOf(b.to))}`).join(", ") : block.pause ? hm(block.pause) : t("day.noBreak")],
        [t("day.work"), hm((block.to - block.from) / 60_000 - block.pause)],
        ...(rest ? ([[t("day.restBefore"), hm(rest.minutes), rest.short]] as [string, string, boolean][]) : []),
      ]
    : [];
  return (
    <Sheet
      open={pick !== null}
      onClose={onClose}
      title={row?.name ?? ""}
      note={row && `${row.job} · ${row.team}`}
      close={t("shell.close")}
      footer={
        row && (
          <div className="flex flex-wrap gap-2">
            <Link href={`/mitarbeiter/${row.id}?tab=times${day ? `&year=${Number(day.slice(0, 4))}&month=${Number(day.slice(5, 7))}` : ""}`} className={buttonVariants()}>
              {t("day.toPerson")} <ArrowRight />
            </Link>
            {block?.planId && (
              <Link href={`/schichtplanung/${block.planId}`} className={buttonVariants({ variant: "outline" })}>
                {t("day.toPlan")}
              </Link>
            )}
          </div>
        )
      }
    >
      {row && block && i >= 0 ? (
        <>
          <p className="py-3 text-base font-bold">
            {fmtLongDay(day!, locale)}
            {block.kind === "planned" && <span className="ml-2 font-medium text-muted-foreground">{t("week.plannedOne")}</span>}
          </p>
          <div className="mx-auto max-w-[300px]">
            <Dial tone="paper" minute={minuteOf(block.from)} label={t("day.dial")} valueText={facts.map((f) => f.slice(0, 2).join(" ")).join(", ")} arcs={dayArcs(row, edges[i], edges[i + 1])}>
              <b className="dial-count" style={{ fontSize: "1.625rem" }}>
                {hm((block.to - block.from) / 60_000 - block.pause)}
              </b>
              <span>{t("unit.hours")}</span>
            </Dial>
          </div>
          <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-sm">
            {facts.map(([k, v, bad]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="tabular text-right font-semibold">{bad ? <span className="rounded-md bg-lamp px-2 py-0.5 text-lamp-ink">{v}</span> : v}</dd>
              </div>
            ))}
          </dl>
          {(block.rules.length > 0 || rest?.short) && (
            <ul className="mt-5 space-y-2">
              {[...(rest?.short ? ["rest_11h"] : []), ...block.rules].map((r) => (
                <li key={r} className="rounded-lg bg-lamp px-3 py-2 text-sm font-semibold text-lamp-ink">
                  {t(`rule.${r}` as Key)}
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p className="py-6 text-sm text-muted-foreground">{t("day.nothing")}</p>
      )}
    </Sheet>
  );
}
