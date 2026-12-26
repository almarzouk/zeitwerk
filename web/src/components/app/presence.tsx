"use client";

import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { DayRing } from "@/components/instrument/day-bands";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { fmtTime, hm } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** usePresence loads who is clocked in and refreshes on live events. */
export function usePresence(locationId?: string) {
  const qc = useQueryClient();
  const q = useApi<Schemas["ListPresenceRow"][]>("/team/presence", locationId ? { locationId } : undefined, { refetchInterval: 60_000 });
  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    const es = new EventSource("/api/v1/team/live/stream");
    let t: ReturnType<typeof setTimeout> | undefined;
    es.addEventListener("presence", () => {
      clearTimeout(t);
      t = setTimeout(() => qc.invalidateQueries({ queryKey: ["/team/presence"] }), 400);
    });
    return () => {
      clearTimeout(t);
      es.close();
    };
  }, [qc]);
  return q;
}

export function PresenceCard({ p, now }: { p: Schemas["ListPresenceRow"]; now: number }) {
  const { t, locale } = useI18n();
  const name = `${p.firstName} ${p.lastName}`;
  const mins = Math.max(0, Math.round((now - new Date(p.startedAt ?? now).getTime()) / 60000));
  return (
    <li className="flex items-center gap-4 rounded-xl bg-card p-3.5">
      <DayRing from={new Date(p.startedAt ?? now).getTime()} now={now} paused={Boolean(p.breakSince)}>
        {p.firstName[0]}
        {p.lastName[0]}
      </DayRing>
      <div className="min-w-0 flex-1">
        <p className="truncate font-bold tracking-tight">{name}</p>
        <p className="truncate text-[0.8125rem] text-muted-foreground">{p.jobTitle || p.teamName}</p>
        <p className="truncate text-[0.8125rem] text-muted-foreground">{p.locationName}</p>
      </div>
      <div className="text-right">
        <p className="tabular text-xl font-extrabold tracking-tight">{hm(mins)}</p>
        <p className={cn("text-[0.8125rem]", p.breakSince ? "font-semibold" : "text-muted-foreground")}>
          {p.breakSince ? t("presence.onBreak", { time: fmtTime(p.breakSince, locale) }) : t("presence.since", { time: p.startedAt ? fmtTime(p.startedAt, locale) : "–" })}
        </p>
      </div>
    </li>
  );
}
