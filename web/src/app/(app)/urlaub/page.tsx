"use client";

import { useState } from "react";
import { Info } from "lucide-react";
import { PageHeader, Section } from "@/components/app/page";
import { Q } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { currentYM } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { BalanceView } from "@/components/app/balance";
import { useSession } from "@/lib/session";

export default function VacationPage() {
  const { t } = useI18n();
  const { employeeId } = useSession();
  const [year, setYear] = useState(currentYM().year);
  const q = useApi<Schemas["EntitlementView"][]>(employeeId ? "/entitlements" : null, { year, employeeId });
  return (
    <>
      <PageHeader
        title={t("vac.title")}
        subtitle={t("vac.subtitle", { year })}
        actions={
          <div className="flex gap-1 rounded-xl border bg-card p-1">
            {[year - 1, year, year + 1].map((y) => (
              <Button key={y} size="sm" variant={y === year ? "default" : "ghost"} onClick={() => setYear(y)}>
                {y}
              </Button>
            ))}
          </div>
        }
      />
      <Q q={q}>
        {(rows) => (
          <div className="space-y-4">
            <Section>{rows[0] ? <BalanceView b={rows[0].balance} /> : <p className="text-sm text-muted-foreground">{t("state.empty")}</p>}</Section>
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden /> {t("vac.carryHint")}
            </p>
          </div>
        )}
      </Q>
    </>
  );
}
