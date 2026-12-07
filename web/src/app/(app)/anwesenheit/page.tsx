"use client";

import { useEffect, useState } from "react";
import { Radio } from "lucide-react";
import { PageHeader, Stat } from "@/components/app/page";
import { NativeSelect } from "@/components/app/form";
import { EmptyState, Q } from "@/components/app/states";
import { PresenceCard, usePresence } from "@/components/app/presence";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n";

export default function PresencePage() {
  const { t } = useI18n();
  const [loc, setLoc] = useState("");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  const locations = useApi<Schemas["ListLocationsRow"][]>("/locations");
  const q = usePresence(loc || undefined);
  return (
    <>
      <PageHeader
        title={
          <span className="inline-flex items-center gap-3">
            {t("presence.title")}
            <span className="inline-flex items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-1 text-xs font-semibold text-success">
              <Radio className="size-3.5 animate-pulse" aria-hidden /> {t("presence.live")}
            </span>
          </span>
        }
        subtitle={t("presence.subtitle")}
        actions={
          (locations.data?.length ?? 0) > 1 ? (
            <NativeSelect className="w-56" value={loc} onChange={(e) => setLoc(e.target.value)} aria-label={t("common.location")}>
              <option value="">{t("common.allLocations")}</option>
              {locations.data?.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </NativeSelect>
          ) : null
        }
      />
      <Q q={q} empty={<EmptyState title={t("presence.empty")} />}>
        {(all) => {
          const rows = all.filter((r) => r.entryId);
          const out = all.filter((r) => !r.entryId);
          return (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat label={t("dash.present")} value={String(rows.length)} tone="success" />
                <Stat label={t("presence.working")} value={String(rows.filter((r) => !r.breakSince).length)} />
                <Stat label={t("presence.breaks")} value={String(rows.filter((r) => r.breakSince).length)} tone="warning" />
                <Stat label={t("presence.notIn")} value={String(out.length)} />
              </div>
              {rows.length === 0 ? (
                <EmptyState title={t("presence.empty")} />
              ) : (
                <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" aria-live="polite">
                  {rows.map((p) => (
                    <PresenceCard key={p.entryId ?? p.employeeId} p={p} now={now} />
                  ))}
                </ul>
              )}
              {out.length > 0 && (
                <section>
                  <h2 className="mb-2 text-sm font-semibold text-muted-foreground">
                    {t("presence.notIn")} ({out.length})
                  </h2>
                  <ul className="flex flex-wrap gap-1.5">
                    {out.map((p) => (
                      <li key={p.employeeId} className="rounded-full border bg-card px-2.5 py-1 text-xs text-muted-foreground">
                        {p.firstName} {p.lastName}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          );
        }}
      </Q>
    </>
  );
}
