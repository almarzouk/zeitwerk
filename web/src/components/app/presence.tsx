"use client";

import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Coffee, MapPin } from "lucide-react";
import { Avatar } from "@/components/app/page";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { fmtTime, hm } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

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
    <li className="flex items-center gap-3 rounded-2xl border bg-card p-3 shadow-[var(--shadow-card)]">
      <div className="relative">
        <Avatar name={name} />
        <span
          className={`absolute -bottom-0.5 -right-0.5 size-3 rounded-full ring-2 ring-card ${p.breakSince ? "bg-warning" : "bg-success"}`}
          aria-hidden
        />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{name}</p>
        <p className="truncate text-xs text-muted-foreground">
          {p.jobTitle} · {p.teamName}
        </p>
        <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted-foreground">
          <MapPin className="size-3" aria-hidden /> {p.locationName}
        </p>
      </div>
      <div className="text-right">
        {p.breakSince ? (
          <p className="inline-flex items-center gap-1 text-xs font-medium text-warning">
            <Coffee className="size-3.5" aria-hidden /> {t("presence.onBreak", { time: fmtTime(p.breakSince, locale) })}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">{t("presence.since", { time: p.startedAt ? fmtTime(p.startedAt, locale) : "–" })}</p>
        )}
        <p className="tabular text-sm font-semibold">{hm(mins)}</p>
      </div>
    </li>
  );
}
