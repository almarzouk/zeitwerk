"use client";

import { AlertTriangle, Inbox, Lock, RotateCw } from "lucide-react";
import type { UseQueryResult } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function LoadingState({ rows = 5, className }: { rows?: number; className?: string }) {
  const { t } = useI18n();
  return (
    <div className={cn("space-y-3", className)} role="status" aria-live="polite">
      <span className="sr-only">{t("state.loading")}</span>
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-12 w-full rounded-xl" style={{ opacity: 1 - i * 0.12 }} />
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  hint,
  icon: Icon = Inbox,
  action,
  className,
}: {
  title?: string;
  hint?: string;
  icon?: React.ComponentType<{ className?: string }>;
  action?: React.ReactNode;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <div className={cn("flex flex-col items-center justify-center rounded-2xl border border-dashed bg-card px-6 py-12 text-center", className)}>
      <div className="mb-3 grid size-12 place-items-center rounded-full bg-muted">
        <Icon className="size-5 text-muted-foreground" aria-hidden />
      </div>
      <p className="font-medium">{title ?? t("state.empty")}</p>
      {hint && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useI18n();
  const e = error instanceof ApiError ? error : null;
  if (e && e.status === 403 && !e.demoReadOnly) return <ForbiddenState />;
  return (
    <div role="alert" className="flex flex-col items-center rounded-2xl border border-destructive/30 bg-destructive-soft px-6 py-10 text-center">
      <AlertTriangle className="mb-3 size-6 text-destructive" aria-hidden />
      <p className="font-medium">{e?.message || t("state.error")}</p>
      <p className="mt-1 max-w-md text-sm text-muted-foreground">{t("state.errorHint", { id: e?.requestId ?? "–" })}</p>
      {onRetry && (
        <Button variant="outline" className="mt-4" onClick={onRetry}>
          <RotateCw /> {t("state.retry")}
        </Button>
      )}
    </div>
  );
}

export function ForbiddenState() {
  const { t } = useI18n();
  return (
    <div className="flex flex-col items-center rounded-2xl border bg-card px-6 py-12 text-center" data-testid="forbidden">
      <div className="mb-3 grid size-12 place-items-center rounded-full bg-warning-soft">
        <Lock className="size-5 text-warning" aria-hidden />
      </div>
      <p className="font-semibold">{t("state.forbidden")}</p>
      <p className="mt-1 text-sm text-muted-foreground">{t("state.forbiddenHint")}</p>
    </div>
  );
}

/**
 * Q renders the four states of a query: loading, error (with retry or 403),
 * empty and data.
 */
export function Q<T>({
  q,
  children,
  empty,
  isEmpty,
  loading,
}: {
  q: UseQueryResult<T, ApiError>;
  children: (data: T) => React.ReactNode;
  empty?: React.ReactNode;
  isEmpty?: (data: T) => boolean;
  loading?: React.ReactNode;
}) {
  if (q.isPending) return <>{loading ?? <LoadingState />}</>;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const data = q.data as T;
  const emptyCheck = isEmpty ?? ((d: T) => Array.isArray(d) && d.length === 0);
  if (empty !== undefined && emptyCheck(data)) return <>{empty}</>;
  return <>{children(data)}</>;
}
