"use client";

import { PageHeader } from "@/components/app/page";
import { Q } from "@/components/app/states";
import { AccountView } from "@/components/app/account";
import { useApi } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export default function MyAccountPage() {
  const { t } = useI18n();
  const { employeeId } = useSession();
  const q = useApi<Schemas["AccountDetail"]>(employeeId ? `/accounts/${employeeId}` : null);
  return (
    <>
      <PageHeader title={t("acc.title")} subtitle={t("acc.subtitle")} />
      <Q q={q}>{(a) => <AccountView a={a} />}</Q>
    </>
  );
}

