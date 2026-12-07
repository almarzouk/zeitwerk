"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/app/page";
import { EmptyState, Q } from "@/components/app/states";
import { useApi, useMutate } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { fmtDateTime } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export default function NotificationsPage() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const q = useApi<Schemas["NotificationList"]>("/notifications");
  const all = useMutate({ path: "/notifications/read-all", invalidate: ["/notifications", "/me"] });
  const one = useMutate<{ id: string }>({ path: (i) => `/notifications/${i.id}/read`, invalidate: ["/notifications", "/me"] });
  return (
    <>
      <PageHeader
        title={t("notif.title")}
        subtitle={q.data ? t("notif.unread", { n: q.data.unread }) : undefined}
        actions={
          <Button variant="outline" onClick={() => all.mutate({})} disabled={!q.data?.unread || all.isPending}>
            <CheckCheck /> {t("notif.markAll")}
          </Button>
        }
      />
      <Q q={q} isEmpty={(d) => d.items.length === 0} empty={<EmptyState title={t("notif.empty")} />}>
        {(d) => (
          <ul className="overflow-hidden rounded-2xl border bg-card shadow-[var(--shadow-card)]">
            {d.items.map((n) => {
              const unread = !n.readAt;
              const body = (
                <>
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", unread ? "bg-primary" : "bg-transparent")} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className={cn("block text-sm", unread ? "font-semibold" : "font-medium")}>{n.title}</span>
                    {n.body && <span className="block text-sm text-muted-foreground">{n.body}</span>}
                    <span className="mt-0.5 block text-xs text-muted-foreground">{fmtDateTime(n.createdAt, locale)}</span>
                  </span>
                  {unread && <span className="sr-only">{t("notif.new")}</span>}
                </>
              );
              return (
                <li key={n.id} className="border-b last:border-0">
                  {n.link ? (
                    <Link
                      href={n.link}
                      className="flex gap-3 px-4 py-3.5 hover:bg-accent"
                      onClick={(e) => {
                        if (unread) {
                          e.preventDefault();
                          one.mutate({ id: n.id }, { onSettled: () => router.push(n.link) });
                        }
                      }}
                      data-id={n.id}
                    >
                      {body}
                    </Link>
                  ) : (
                    <div className="flex gap-3 px-4 py-3.5">{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Q>
    </>
  );
}
