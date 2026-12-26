"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, type Schemas } from "@/lib/api/client";
import { useI18n, type Key } from "@/lib/i18n";
import { homeFor } from "@/lib/nav";
import type { Role } from "@/lib/session";
import { cn } from "@/lib/utils";

export const DEMO_PASSWORD = "ZeitWerk-Demo-2026";

type DemoAccount = Schemas["ListDemoAccountsRow"];

/** Signs in (form or demo role) and sends the user to `next` or the home page of their role. */
export function useSignIn(next?: string | null) {
  const { t } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const signIn = async (mail: string, pw: string) => {
    setBusy(mail);
    setError(null);
    try {
      const s = await api<Schemas["SessionInfoOut"]>("/auth/login", { method: "POST", body: { email: mail, password: pw } });
      qc.clear();
      qc.setQueryData(["/me", {}], s.me);
      router.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : homeFor(s.me.role as Role, Boolean(s.me.employee)));
    } catch (e) {
      setError(e instanceof ApiError ? (e.code === "tenant.suspended" ? t("auth.suspended") : e.message) : t("state.error"));
      setBusy(null);
    }
  };

  return { signIn, busy, error };
}

/** Demo accounts of this instance, featured roles first. Empty when demo mode is off. */
export function useDemoAccounts() {
  const demo = useQuery({
    queryKey: ["demo-accounts"],
    queryFn: () => api<DemoAccount[]>("/auth/demo-accounts"),
    staleTime: 300_000,
  });
  const accounts = (demo.data ?? []).slice().sort((a, b) => (a.demoFeatured ?? 99) - (b.demoFeatured ?? 99));
  return { accounts, loading: demo.isPending };
}

/** One-click sign-in per demo role: the role first, then who and where. */
export function DemoAccountList({ accounts, busy, onSignIn, field }: { accounts: DemoAccount[]; busy: string | null; onSignIn: (email: string) => void; field?: boolean }) {
  const { t } = useI18n();
  return (
    <ul className={cn("zw-demos", field && "zw-demos-field")}>
      {accounts.map((a) => (
        <li key={a.email}>
          <button type="button" data-testid={`demo-${a.demoFeatured}`} onClick={() => onSignIn(a.email)} disabled={busy !== null} aria-busy={busy === a.email}>
            <b>{t(`role.${a.role}` as Key)}</b>
            <span>
              {a.role === "payroll" || a.role === "platform" ? a.displayName.replace(/ \(.*\)$/, "") : `${a.displayName}, ${a.tenantName.split(" ")[0]}`}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
