"use client";

import { Suspense } from "react";
import { LoadingState } from "@/components/app/states";
import { OwnDay } from "@/components/dashboard/own-day";

export default function TodayPage() {
  return (
    <Suspense fallback={<LoadingState rows={8} />}>
      <OwnDay />
    </Suspense>
  );
}
