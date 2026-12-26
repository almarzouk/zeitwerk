"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Bell, Building2, Check, Globe, LogOut, Menu, Moon, Sun, User } from "lucide-react";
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
import { clock, minuteOf } from "@/lib/clock";
import { useNow } from "@/components/viz";

/** A dial whose hand draws the slanted stroke of the Z. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-8 shrink-0", className)} aria-hidden focusable="false">
      <circle cx="16" cy="16" r="16" className="fill-field" />
      <path d="M9 10.5h13M10 21.5h13" stroke="#fff" strokeWidth="3" fill="none" />
      <path d="M21.6 9 23.4 10.8 10.6 23.2 8.8 21.4Z" className="fill-hand" />
    </svg>
  );
}

export function Logo({ className, light }: { className?: string; light?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 text-lg font-extrabold tracking-[-0.03em]", light ? "text-white" : "text-foreground", className)}>
      {light ? (
        <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden focusable="false">
          <circle cx="16" cy="16" r="16" fill="#fff" />
          <path d="M9 10.5h13M10 21.5h13" stroke="#1f2bd8" strokeWidth="3" fill="none" />
          <path d="M21.6 9 23.4 10.8 10.6 23.2 8.8 21.4Z" className="fill-hand" />
        </svg>
      ) : (
        <LogoMark />
      )}
      ZeitWerk
    </span>
  );
}

export function DemoBanner() {
  const { t } = useI18n();
  return (
    <div className="no-print relative z-40 bg-primary-soft px-4 py-1 text-center text-xs font-medium leading-5 text-primary" role="note">
      {t("demo.banner")}
    </div>
  );
}

function NavList({ groups, onNavigate }: { groups: NavGroup[]; onNavigate?: () => void }) {
  const { t } = useI18n();
  const path = usePathname();
  return (
    <nav aria-label={t("shell.menu")} className="zw-nav">
      {groups.map((g) => (
        <div key={g.label}>
          <p>{t(g.label)}</p>
          <ul>
            {g.items.map((i) => (
              <li key={i.href}>
                <Link href={i.href} onClick={onNavigate} aria-current={isActive(path, i.href) ? "page" : undefined}>
                  {t(i.label)}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** The lower edge of the header: one day from midnight to midnight, with the running hand. */
function DayRuler() {
  const now = useNow(20_000);
  return (
    <div className="zw-day mx-4 sm:mx-6" aria-hidden>
      {[3, 6, 9, 12, 15, 18, 21].map((h) => (
        <span key={h} style={{ left: `${(h / 24) * 100}%` }}>
          {h}
        </span>
      ))}
      {now !== null && <i style={{ left: `${(minuteOf(now) / 1440) * 100}%` }} title={clock(minuteOf(now))} />}
    </div>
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
        <button className="flex items-center gap-2 rounded-lg p-1 pr-2 hover:bg-accent">
          <Avatar name={me.user.displayName} />
          <span className="sr-only max-w-56 truncate text-sm font-medium lg:not-sr-only">{me.user.displayName}</span>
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
      <aside className="zw-side no-print fixed inset-y-0 left-0 z-30 hidden w-62 flex-col lg:flex" style={{ top: demo ? 28 : 0 }}>
        <div className="flex h-16 shrink-0 items-center pl-6">
          <Link href="/" className="inline-flex rounded-lg">
            <Logo />
          </Link>
        </div>
        <div className="scrollbar-thin flex-1 overflow-y-auto">
          <NavList groups={groups} />
        </div>
      </aside>

      <div className="lg:pl-62">
        <header className="zw-top no-print sticky top-0 z-20">
          <div className="flex h-16 items-center gap-3 px-4 sm:px-6">
            <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setOpen(true)} aria-label={t("shell.menu")}>
              <Menu className="size-5" />
            </Button>
            <Link href="/" className="inline-flex rounded-lg lg:hidden">
              <Logo />
            </Link>
            <p className="hidden min-w-0 flex-1 truncate text-[0.9375rem] font-semibold lg:block">
              {me.tenant.name} <span className="ml-1 font-normal text-muted-foreground">{t(`role.${role}` as Key)}</span>
            </p>
            <div className="ml-auto flex items-center gap-1">
              {role !== "platform" && (
                <Button variant="ghost" size="icon" asChild className="relative">
                  <Link href="/benachrichtigungen">
                    <Bell className="size-5" aria-hidden />
                    <span className="sr-only">{`${t("shell.notifications")}${unread ? ` (${unread})` : ""}`}</span>
                    {unread > 0 && (
                      <span aria-hidden className="absolute right-0.5 top-0.5 grid min-w-4.5 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold leading-4.5 text-primary-foreground">
                        {unread > 9 ? "9+" : unread}
                      </span>
                    )}
                  </Link>
                </Button>
              )}
              <UserMenu />
            </div>
          </div>
          <DayRuler />
        </header>

        <main id="main" className="mx-auto w-full max-w-[1480px] px-4 pb-28 pt-6 sm:px-6 lg:pb-12">
          {routeAllowed(path, role, Boolean(employeeId)) ? children : <ForbiddenState />}
        </main>
        <footer className="no-print mx-auto hidden max-w-[1480px] px-6 pb-8 text-xs text-muted-foreground lg:flex lg:gap-4">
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
        className="zw-bar no-print safe-bottom fixed inset-x-0 bottom-0 z-30 grid lg:hidden"
        style={{ gridTemplateColumns: `repeat(${bar.length + 1}, minmax(0, 1fr))` }}
      >
        {bar.map((b) => {
          const active = isActive(path, b.href);
          return (
            <Link
              key={b.href}
              href={b.href}
              aria-current={active ? "page" : undefined}
              className={cn("flex flex-col items-center gap-1 pb-2 pt-4 text-[0.6875rem]", active ? "font-bold text-primary" : "font-medium text-muted-foreground")}
            >
              <b.icon className="size-5" aria-hidden />
              <span className="max-w-full truncate px-0.5">{t(b.short ?? b.label)}</span>
            </Link>
          );
        })}
        <button onClick={() => setOpen(true)} className="flex flex-col items-center gap-1 pb-2 pt-4 text-[0.6875rem] font-medium text-muted-foreground">
          <Menu className="size-5" aria-hidden />
          {t("shell.more")}
        </button>
      </nav>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="zw-side w-72 border-0 p-0">
          <SheetTitle className="sr-only">{t("shell.menu")}</SheetTitle>
          <div className="flex h-16 shrink-0 items-center pl-6">
            <Logo />
          </div>
          <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto pb-6">
            <NavList groups={groups} onNavigate={() => setOpen(false)} />
            <div className="flex gap-4 pl-[38px] text-sm text-muted-foreground">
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
