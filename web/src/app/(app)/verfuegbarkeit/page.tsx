"use client";

import { useEffect, useState } from "react";
import { Loader2, Plus, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader, Section } from "@/components/app/page";
import { NativeSelect } from "@/components/app/form";
import { Q } from "@/components/app/states";
import { useApi, useMutate } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Item = { weekday: number; fromTime: string; toTime: string; kind: string; note: string };

function weekdayName(n: number, locale: string) {
  // 2024-01-01 was a Monday.
  return new Intl.DateTimeFormat(locale === "de" ? "de-DE" : "en-GB", { weekday: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, n)));
}

function Editor({ initial }: { initial: Item[] }) {
  const { t, locale } = useI18n();
  const [items, setItems] = useState<Item[]>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => setItems(initial), [initial]);
  const m = useMutate<{ items: Item[] }>({ method: "PUT", path: "/availability", invalidate: ["/availability"], success: t("avail.saved"), silentFields: true });
  const set = (i: number, patch: Partial<Item>) => setItems(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setErrors({});
        m.mutate({ items }, { onError: (err) => setErrors(err.fields) });
      }}
      className="space-y-4"
    >
      <Section pad={false}>
        <ul className="divide-y">
          {[1, 2, 3, 4, 5, 6, 7].map((wd) => {
            const mine = items.map((x, i) => ({ x, i })).filter(({ x }) => x.weekday === wd);
            return (
              <li key={wd} className={cn("flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-start", wd >= 6 && "bg-accent")}>
                <div className="flex items-center justify-between lg:w-40 lg:pt-1.5">
                  <h2 className="text-sm font-semibold">{weekdayName(wd, locale)}</h2>
                </div>
                <ul className="flex min-h-8 flex-1 flex-wrap items-center gap-2">
                  {mine.length === 0 && <li className="text-sm text-muted-foreground">{t("avail.flexible")}</li>}
                  {mine.map(({ x, i }) => (
                    <li
                      key={i}
                      className={cn(
                        "flex w-full flex-wrap items-center gap-1.5 rounded-xl border p-2 sm:w-auto",
                        x.kind === "available" ? "border-success/40 bg-success-soft/60" : "border-destructive/30 bg-destructive-soft/60",
                      )}
                    >
                      <NativeSelect className="h-8 w-auto text-xs" value={x.kind} onChange={(e) => set(i, { kind: e.target.value })} aria-label={t("avail.kind")}>
                        <option value="available">{t("avail.available")}</option>
                        <option value="unavailable">{t("avail.unavailable")}</option>
                      </NativeSelect>
                      <Input className="h-8 w-[6.5rem] text-xs" type="time" value={x.fromTime} onChange={(e) => set(i, { fromTime: e.target.value })} aria-label={t("common.from")} />
                      <span aria-hidden>–</span>
                      <Input
                        className="h-8 w-[6.5rem] text-xs"
                        type="time"
                        value={x.toTime}
                        onChange={(e) => set(i, { toTime: e.target.value })}
                        aria-label={t("common.to")}
                        aria-invalid={errors[`items.${i}.toTime`] ? true : undefined}
                      />
                      <Input className="h-8 min-w-0 flex-1 text-xs sm:w-36 sm:flex-none" placeholder={t("common.note")} value={x.note} onChange={(e) => set(i, { note: e.target.value })} aria-label={t("common.note")} />
                      <Button type="button" size="sm" variant="ghost" onClick={() => setItems(items.filter((_, j) => j !== i))} aria-label={t("common.delete")}>
                        <Trash2 />
                      </Button>
                      {errors[`items.${i}.toTime`] && <p className="w-full text-xs text-destructive">{errors[`items.${i}.toTime`]}</p>}
                    </li>
                  ))}
                </ul>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="self-start"
                  onClick={() => setItems([...items, { weekday: wd, fromTime: "08:00", toTime: "16:00", kind: "unavailable", note: "" }])}
                  aria-label={`${t("avail.add")}: ${weekdayName(wd, locale)}`}
                >
                  <Plus /> {t("avail.addShort")}
                </Button>
              </li>
            );
          })}
        </ul>
      </Section>
      <div className="flex justify-end">
        <Button type="submit" disabled={m.isPending} data-testid="save-availability">
          {m.isPending ? <Loader2 className="animate-spin" /> : <Save />} {t("common.save")}
        </Button>
      </div>
    </form>
  );
}

export default function AvailabilityPage() {
  const { t } = useI18n();
  const q = useApi<Schemas["Availability"][]>("/availability");
  return (
    <>
      <PageHeader title={t("avail.title")} subtitle={t("avail.subtitle")} />
      <Q q={q} isEmpty={() => false}>
        {(rows) => (
          <Editor
            initial={rows.map((r) => ({ weekday: r.weekday, fromTime: r.fromTime.slice(0, 5), toTime: r.toTime.slice(0, 5), kind: r.kind, note: r.note }))}
          />
        )}
      </Q>
    </>
  );
}
