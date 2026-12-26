"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useI18n, type Key } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function PageHeader({
  title,
  subtitle,
  actions,
  back,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  back?: string;
}) {
  const { t } = useI18n();
  return (
    <div className="mb-7 flex flex-col gap-x-6 gap-y-4 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0">
        {back && (
          <Link href={back} className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ChevronLeft className="size-4" aria-hidden /> {t("common.back")}
          </Link>
        )}
        <h1 className="text-[1.75rem] font-extrabold leading-[1.1] tracking-[-0.03em] text-balance sm:text-[2.125rem]">{title}</h1>
        {subtitle && <p className="mt-1.5 text-[0.9375rem] text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Section({
  title,
  actions,
  children,
  className,
  pad = true,
}: {
  title?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  pad?: boolean;
}) {
  return (
    <section className={cn("min-w-0 rounded-2xl bg-card", className)}>
      {(title || actions) && (
        <div className="relative flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-5 pb-4 pt-3.5">
          {title && <h2 className="text-[1.0625rem] font-bold tracking-[-0.015em]">{title}</h2>}
          {actions}
          <span className="scale-x absolute inset-x-5 bottom-0" aria-hidden />
        </div>
      )}
      <div className={pad ? "p-5" : undefined}>{children}</div>
    </section>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone = "default",
  href,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: "default" | "primary" | "success" | "warning" | "danger";
  href?: string;
}) {
  const lamp = { default: undefined, primary: "bg-primary", success: "bg-[var(--viz-2)]", warning: "bg-lamp", danger: "bg-destructive" }[tone];
  const body = (
    <>
      <span className="rd-label flex items-center gap-2">
        {lamp && <i className={cn("size-2.5 shrink-0 rounded-full", lamp)} aria-hidden />}
        {label}
      </span>
      <span className="rd-value">{value}</span>
      {hint && <span className="rd-hint">{hint}</span>}
    </>
  );
  return href ? (
    <Link href={href} className="rd">
      {body}
    </Link>
  ) : (
    <div className="rd">{body}</div>
  );
}

const statusTone: Record<string, string> = {
  pending: "bg-warning-soft text-warning",
  pending_colleague: "bg-warning-soft text-warning",
  pending_lead: "bg-warning-soft text-warning",
  open: "bg-muted text-muted-foreground",
  draft: "bg-muted text-muted-foreground",
  confirmed: "bg-info-soft text-info",
  approved: "bg-success-soft text-success",
  published: "bg-success-soft text-success",
  done: "bg-success-soft text-success",
  working: "bg-success-soft text-success",
  locked: "bg-primary-soft text-primary",
  on_break: "bg-warning-soft text-warning",
  rejected: "bg-destructive-soft text-destructive",
  cancelled: "bg-muted text-muted-foreground line-through",
  withdrawn: "bg-muted text-muted-foreground",
  violation: "bg-lamp text-lamp-ink",
  warning: "bg-warning-soft text-warning",
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const { t } = useI18n();
  const key = `status.${status}` as Key;
  return (
    <Badge variant="outline" className={cn("border-transparent", statusTone[status] ?? "bg-muted")}>
      {label ?? t(key)}
    </Badge>
  );
}

export function Pager({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
}) {
  const { t } = useI18n();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <div className="mt-4 flex items-center justify-between text-sm text-muted-foreground">
      <span>{t("common.page", { n: page, total: pages })}</span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label={t("common.prev")}>
          <ChevronLeft />
        </Button>
        <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label={t("common.next")}>
          <ChevronRight />
        </Button>
      </div>
    </div>
  );
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return (
    <span aria-hidden className={cn("relative grid size-9 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-bold text-primary", className)}>
      <i className="absolute inset-0 rounded-full before:absolute before:left-1/2 before:top-0 before:h-[18%] before:w-[2px] before:-translate-x-1/2 before:bg-primary" style={{ rotate: `${h}deg` }} />
      {initials}
    </span>
  );
}

export function Toolbar({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("mb-4 flex flex-wrap items-end gap-3", className)}>{children}</div>;
}
