"use client";

import { Suspense } from "react";
import { PageHeader } from "@/components/app/page";
import { LoadingState } from "@/components/app/states";
import { ManagerDashboard } from "@/components/dashboard/manager";
import { useGreeting } from "@/components/dashboard/parts";
import { PayrollYear } from "@/components/dashboard/payroll";
import { fmtLongDay, todayISO } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export default function DashboardPage() {
  const { locale } = useI18n();
  const { is } = useSession();
  const hello = useGreeting();
  return (
    <Suspense fallback={<LoadingState rows={8} />}>
      {is("team_lead", "hr", "admin") ? (
        <ManagerDashboard />
      ) : (
        <>
          <PageHeader title={hello} subtitle={fmtLongDay(todayISO(), locale)} />
          <PayrollYear />
        </>
      )}
    </Suspense>
  );
}
