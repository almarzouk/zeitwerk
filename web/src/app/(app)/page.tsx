"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { LoadingState } from "@/components/app/states";
import { homeFor } from "@/lib/nav";
import { useSession } from "@/lib/session";

export default function Home() {
  const { role, employeeId } = useSession();
  const router = useRouter();
  useEffect(() => {
    router.replace(homeFor(role, Boolean(employeeId)));
  }, [role, employeeId, router]);
  return <LoadingState rows={3} />;
}
