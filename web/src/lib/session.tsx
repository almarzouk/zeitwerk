"use client";

import { createContext, useContext } from "react";
import { useApi } from "./api/hooks";
import type { Schemas } from "./api/client";

export type Me = Schemas["Me"];
export type Role = "employee" | "team_lead" | "hr" | "admin" | "payroll" | "platform";

interface Session {
  me: Me;
  role: Role;
  demo: boolean;
  employeeId: string | null;
  /** has one of the roles; admin includes hr rights like the API does */
  is: (...roles: Role[]) => boolean;
  refetch: () => void;
}

const Ctx = createContext<Session | null>(null);

export function useSessionQuery() {
  return useApi<Me>("/me", undefined, { staleTime: 60_000, retry: false });
}

export function SessionProvider({ me, refetch, children }: { me: Me; refetch: () => void; children: React.ReactNode }) {
  const role = me.role as Role;
  const value: Session = {
    me,
    role,
    demo: me.demo,
    employeeId: me.employee?.id ?? null,
    is: (...roles) => roles.includes(role) || (role === "admin" && roles.includes("hr")),
    refetch,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error("useSession outside SessionProvider");
  return s;
}
