"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Bell, Building2, Check, Clock3, Globe, LogOut, Menu, Moon, Sun, User } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Avatar } from "@/components/app/page";
import { api } from "@/lib/api/client";
import { useI18n, type Key } from "@/lib/i18n";
import { bottomBar, isActive, navFor, routeAllowed, type NavGroup } from "@/lib/nav";
import { ForbiddenState } from "@/components/app/states";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

export function Logo({ className, light }: { className?: string; light?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-semibold tracking-tight", className)}>
      <span className="grid size-8 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
        <Clock3 className="size-[18px]" aria-hidden />
      </span>
      <span className={light ? "text-white" : undefined}>
        Zeit<span className={light ? "text-amber" : "text-warning"}>Werk</span>
      </span>
    </span>
  );
}

export function DemoBanner() {
  const { t } = useI18n();
  return (
    <div className="no-print bg-amber/15 px-4 py-1.5 text-center text-xs font-medium text-warning dark:text-amber" role="note">
      {t("demo.banner")}
    </div>
  );
}

function NavList({ groups, onNavigate }: { groups: NavGroup[]; onNavigate?: () => void }) {
  const { t } = useI18n();
  const path = usePathname();
  return (
    <nav aria-label={t("shell.menu")} className="space-y-5">
      {groups.map((g) => (
        <div key={g.label}>
          <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted">{t(g.label)}</p>
          <ul className="space-y-0.5">
            {g.items.map((i) => {
              const active = isActive(path, i.href);
              return (
                <li key={i.href}>
                  <Link
                    href={i.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
                      active ? "bg-sidebar-active font-medium text-white" : "text-sidebar-foreground hover:bg-white/5 hover:text-white",
                    )}
                  >
                    <i.icon className={cn("size-4 shrink-0", active ? "text-amber" : "text-sidebar-muted")} aria-hidden />
                    {t(i.label)}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function UserMenu() {
  const { me, role } = useSession();
  const { t, locale, setLocale } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const [dark, setDark] = useState(() => typeof document !== "undefined" && document.documentElement.classList.contains("dark"));
  const switchTenant = async (tenantId: string) => {
    await api("/auth/switch", { method: "POST", body: { tenantId } });
    qc.clear();
    window.location.assign("/");
  };
  const logout = async () => {
    try {
      await api("/auth/logout", { method: "POST" });
    } finally {
      qc.clear();
      router.replace("/login");
    }
  };
  const toggleTheme = () => {
    const next = !dark;
    document.documentElement.classList.toggle("dark", next);
    document.cookie = `zw_theme=${next ? "dark" : "light"}; path=/; max-age=31536000; samesite=lax`;
    setDark(next);
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="flex items-center gap-2 rounded-full p-0.5 pr-2 hover:bg-accent">
          <Avatar name={me.user.displayName} />
          <span className="sr-only max-w-36 truncate text-sm font-medium lg:not-sr-only">{me.user.displayName}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>
          <p className="truncate font-medium">{me.user.displayName}</p>
          <p className="truncate text-xs font-normal text-muted-foreground">
            {t(`role.${role}` as Key)} · {me.tenant.name}
          </p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/profil">
            <User /> {t("shell.profile")}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setLocale(locale === "de" ? "en" : "de")}>
          <Globe /> {locale === "de" ? "English" : "Deutsch"}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={toggleTheme}>
          {dark ? <Sun /> : <Moon />} {dark ? t("shell.themeLight") : t("shell.themeDark")}
        </DropdownMenuItem>
        {me.memberships.length > 1 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs text-muted-foreground">{t("shell.switchTenant")}</DropdownMenuLabel>
            {me.memberships.map((m) => (
              <DropdownMenuItem key={m.tenantId} onSelect={() => m.tenantId !== me.tenant.id && switchTenant(m.tenantId)}>
                <Building2 /> <span className="flex-1 truncate">{m.tenantName}</span>
                {m.tenantId === me.tenant.id && <Check className="text-primary" />}
              </DropdownMenuItem>
            ))}
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={logout}>
          <LogOut /> {t("shell.logout")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { me, role, demo, employeeId } = useSession();
  const { t } = useI18n();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const groups = navFor(role, Boolean(employeeId));
  const bar = bottomBar(role, Boolean(employeeId));
  const unread = me.unreadNotifications;
  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-card focus:px-3 focus:py-2">
        {t("shell.skip")}
      </a>
      {demo && <DemoBanner />}
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-sidebar lg:flex" style={{ top: demo ? 28 : 0 }}>
        <div className="flex h-16 items-center px-5">
          <Link href="/">
            <Logo light />
          </Link>
        </div>
        <div className="scrollbar-thin flex-1 overflow-y-auto px-3 pb-6">
          <NavList groups={groups} />
        </div>
        <div className="border-t border-white/10 px-5 py-3 text-xs text-sidebar-muted">
          <p className="truncate font-medium text-sidebar-foreground">{me.tenant.name}</p>
          <p className="truncate">{t(`role.${role}` as Key)}</p>
        </div>
      </aside>

      <div className="lg:pl-64">
        <header className="no-print sticky top-0 z-20 flex h-16 items-center gap-3 border-b bg-background/85 px-4 backdrop-blur sm:px-6">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setOpen(true)} aria-label={t("shell.menu")}>
            <Menu className="size-5" />
          </Button>
          <Link href="/" className="lg:hidden">
            <Logo />
          </Link>
          <div className="hidden min-w-0 flex-1 lg:block">
            <p className="truncate text-sm text-muted-foreground">{me.tenant.name}</p>
          </div>
          <div className="ml-auto flex items-center gap-1">
            {role !== "platform" && (
            <Button variant="ghost" size="icon" asChild className="relative">
              <Link href="/benachrichtigungen">
                <Bell className="size-5" aria-hidden />
                <span className="sr-only">{`${t("shell.notifications")}${unread ? ` (${unread})` : ""}`}</span>
                {unread > 0 && (
                  <span aria-hidden className="absolute right-1.5 top-1.5 grid min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-4 text-white">
                    {unread > 9 ? "9+" : unread}
                  </span>
                )}
              </Link>
            </Button>
            )}
            <UserMenu />
          </div>
        </header>

        <main id="main" className="mx-auto w-full max-w-7xl px-4 pb-28 pt-6 sm:px-6 lg:pb-10">
          {routeAllowed(path, role, Boolean(employeeId)) ? children : <ForbiddenState />}
        </main>
        <footer className="no-print mx-auto hidden max-w-7xl px-6 pb-8 text-xs text-muted-foreground lg:flex lg:gap-4">
          <span>{t("legal.footer")}</span>
          <Link href="/impressum" className="hover:underline">
            {t("legal.imprint")}
          </Link>
          <Link href="/datenschutz" className="hover:underline">
            {t("legal.privacy")}
          </Link>
        </footer>
      </div>

      <nav
        aria-label={t("shell.quick")}
        className="no-print safe-bottom fixed inset-x-0 bottom-0 z-30 grid border-t bg-card/95 backdrop-blur lg:hidden"
        style={{ gridTemplateColumns: `repeat(${bar.length + 1}, minmax(0, 1fr))` }}
      >
        {bar.map((b) => {
          const active = isActive(path, b.href);
          return (
            <Link
              key={b.href}
              href={b.href}
              aria-current={active ? "page" : undefined}
              className={cn("flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium", active ? "text-primary" : "text-muted-foreground")}
            >
              <b.icon className="size-5" aria-hidden />
              <span className="max-w-full truncate px-1">{t(b.label)}</span>
            </Link>
          );
        })}
        <button onClick={() => setOpen(true)} className="flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium text-muted-foreground">
          <Menu className="size-5" aria-hidden />
          {t("shell.more")}
        </button>
      </nav>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="w-72 border-0 bg-sidebar p-0 text-sidebar-foreground">
          <SheetTitle className="sr-only">{t("shell.menu")}</SheetTitle>
          <div className="flex h-16 items-center px-5">
            <Logo light />
          </div>
          <div className="scrollbar-thin h-[calc(100dvh-4rem)] overflow-y-auto px-3 pb-10">
            <NavList groups={groups} onNavigate={() => setOpen(false)} />
            <div className="mt-6 flex gap-4 px-3 text-xs text-sidebar-muted">
              <Link href="/impressum" onClick={() => setOpen(false)}>
                {t("legal.imprint")}
              </Link>
              <Link href="/datenschutz" onClick={() => setOpen(false)}>
                {t("legal.privacy")}
              </Link>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
