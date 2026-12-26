"use client";

import { Suspense } from "react";
import { LoadingState } from "@/components/app/states";
import { PlatformDashboard } from "@/components/dashboard/platform";

export default function PlatformPage() {
  return (
    <Suspense fallback={<LoadingState rows={8} />}>
      <PlatformDashboard />
    </Suspense>
  );
}
