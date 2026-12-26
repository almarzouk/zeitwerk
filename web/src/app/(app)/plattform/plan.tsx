"use client";

import { Badge } from "@/components/ui/badge";
import { useI18n, type Key } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export const PLANS = ["starter", "business", "enterprise"] as const;

const tone: Record<string, string> = {
  starter: "bg-muted text-muted-foreground",
  business: "bg-primary-soft text-primary",
  enterprise: "bg-primary-soft text-primary",
};

export function PlanBadge({ plan }: { plan: string }) {
  const { t } = useI18n();
  return (
    <Badge variant="outline" className={cn("border-transparent font-medium", tone[plan] ?? "bg-muted")}>
      {t(`plat.plan.${plan}` as Key)}
    </Badge>
  );
}
