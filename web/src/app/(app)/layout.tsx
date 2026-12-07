"use client";

import { AppShell, Logo } from "@/components/app/shell";
import { ErrorState } from "@/components/app/states";
import { SessionProvider, useSessionQuery } from "@/lib/session";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const q = useSessionQuery();
  if (q.isPending) {
    return (
      <div className="grid min-h-dvh place-items-center" role="status" aria-live="polite">
        <div className="flex flex-col items-center gap-3">
          <Logo className="text-lg" />
          <div className="h-1 w-32 overflow-hidden rounded-full bg-muted">
            <div className="h-full w-1/3 animate-pulse rounded-full bg-primary" />
          </div>
        </div>
      </div>
    );
  }
  if (q.isError) {
    return (
      <div className="mx-auto max-w-md p-6 pt-24">
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      </div>
    );
  }
  return (
    <SessionProvider me={q.data} refetch={() => q.refetch()}>
      <AppShell>{children}</AppShell>
    </SessionProvider>
  );
}
