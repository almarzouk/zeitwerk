"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  BarChart3,
  CalendarDays,
  CalendarRange,
  Clock3,
  FileSpreadsheet,
  FolderKanban,
  LogIn,
  Scale,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { DEMO_PASSWORD, DemoAccountList, useDemoAccounts, useSignIn } from "@/components/app/demo-login";
import { DemoBanner, Logo } from "@/components/app/shell";
import { buttonVariants } from "@/components/ui/button";
import { useI18n, type Key } from "@/lib/i18n";

const features: [typeof Clock3, Key, Key][] = [
  [Clock3, "landing.f1Title", "landing.f1Text"],
  [Scale, "landing.f2Title", "landing.f2Text"],
  [CalendarRange, "landing.f3Title", "landing.f3Text"],
  [CalendarDays, "landing.f4Title", "landing.f4Text"],
  [Wallet, "landing.f5Title", "landing.f5Text"],
  [FileSpreadsheet, "landing.f6Title", "landing.f6Text"],
  [FolderKanban, "landing.f7Title", "landing.f7Text"],
  [BarChart3, "landing.f8Title", "landing.f8Text"],
  [ShieldCheck, "landing.f9Title", "landing.f9Text"],
];

const roles: [Key, Key][] = [
  ["role.employee", "landing.roleEmployee"],
  ["role.team_lead", "landing.roleLead"],
  ["role.hr", "landing.roleHr"],
  ["role.admin", "landing.roleAdmin"],
  ["role.payroll", "landing.rolePayroll"],
];

/** Public landing page. The middleware serves it at "/" to visitors without a session. */
export default function LandingPage() {
  const { t, locale, setLocale } = useI18n();
  const { accounts, loading } = useDemoAccounts();
  const { signIn, busy, error } = useSignIn();
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => setSignedIn(/(?:^|;\s*)zw_auth=1/.test(document.cookie)), []);

  const primary = signedIn ? (
    <Link href="/" className={buttonVariants({ size: "lg" })}>
      {t("landing.toApp")} <ArrowRight />
    </Link>
  ) : (
    <Link href="/login" className={buttonVariants({ size: "lg" })}>
      <LogIn /> {t("landing.login")}
    </Link>
  );

  return (
    <div className="flex min-h-dvh flex-col">
      {accounts.length > 0 && <DemoBanner />}
      <header className="border-b bg-card">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-5">
          <Link href="/willkommen" className="rounded-lg">
            <Logo />
          </Link>
          <div className="flex items-center gap-2">
            <button
              className="rounded-lg px-2 py-1 text-sm text-muted-foreground hover:bg-accent"
              onClick={() => setLocale(locale === "de" ? "en" : "de")}
              lang={locale === "de" ? "en" : "de"}
            >
              {locale === "de" ? "English" : "Deutsch"}
            </button>
            <Link href={signedIn ? "/" : "/login"} className={buttonVariants({ variant: "outline", size: "sm" })}>
              {signedIn ? t("landing.toApp") : t("landing.login")}
            </Link>
          </div>
        </div>
      </header>

      <main id="main" className="flex-1">
        <section className="relative overflow-hidden bg-sidebar text-sidebar-foreground">
          <div aria-hidden className="pointer-events-none absolute -right-40 -top-40 size-[34rem] rounded-full border-[48px] border-white/[0.03]" />
          <div aria-hidden className="pointer-events-none absolute -bottom-24 -left-24 size-80 rounded-full bg-primary/25 blur-3xl" />
          <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-5 py-14 lg:grid-cols-[1fr_1.1fr] lg:py-20">
            <div>
              <p className="text-xs font-semibold tracking-wider text-amber uppercase">{t("landing.eyebrow")}</p>
              <h1 className="mt-3 text-3xl font-semibold leading-tight tracking-tight text-white text-balance sm:text-4xl">{t("landing.title")}</h1>
              <p className="mt-4 text-base">{t("landing.lead")}</p>
              <div className="mt-7 flex flex-wrap gap-3">
                {primary}
                <a href="#demo" className={buttonVariants({ variant: "outline", size: "lg", className: "border-white/25 bg-transparent text-white hover:bg-white/10" })}>
                  {t("landing.tryDemo")}
                </a>
              </div>
              <dl className="mt-8 grid max-w-md grid-cols-3 gap-3">
                {(
                  [
                    ["100", "landing.statEmployees"],
                    ["3", "landing.statTenants"],
                    ["5", "landing.statRoles"],
                  ] as [string, Key][]
                ).map(([v, k]) => (
                  <div key={k} className="rounded-xl bg-white/[0.06] p-3">
                    <dt className="text-xs text-sidebar-muted">{t(k)}</dt>
                    <dd className="text-xl font-semibold text-white tabular-nums">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/willkommen/uebersicht.jpg"
              alt={t("landing.shotAlt")}
              width={1600}
              height={948}
              className="w-full rounded-2xl border border-white/10 shadow-2xl"
            />
          </div>
        </section>

        <section aria-labelledby="features" className="mx-auto max-w-6xl px-5 py-14">
          <h2 id="features" className="text-2xl font-semibold tracking-tight">
            {t("landing.featuresTitle")}
          </h2>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">{t("landing.featuresLead")}</p>
          <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {features.map(([Icon, title, text]) => (
              <li key={title} className="rounded-2xl border bg-card p-5 shadow-[var(--shadow-card)]">
                <span className="grid size-10 place-items-center rounded-xl bg-primary-soft text-primary">
                  <Icon className="size-5" aria-hidden />
                </span>
                <h3 className="mt-4 font-semibold">{t(title)}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{t(text)}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="demo" aria-labelledby="demo-heading" className="scroll-mt-6 border-y bg-card">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 lg:grid-cols-[1fr_1.1fr]">
            <div>
              <p className="text-xs font-semibold tracking-wider text-primary uppercase">{t("landing.demoEyebrow")}</p>
              <h2 id="demo-heading" className="mt-1 text-2xl font-semibold tracking-tight">
                {t("landing.demoTitle")}
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">{t("landing.demoText")}</p>
              <dl className="mt-6 space-y-2 text-sm">
                {roles.map(([r, d]) => (
                  <div key={r} className="flex gap-3">
                    <dt className="w-32 shrink-0 font-medium">{t(r)}</dt>
                    <dd className="text-muted-foreground">{t(d)}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div>
              {accounts.length > 0 ? (
                <DemoAccountList
                  accounts={accounts}
                  busy={busy}
                  onSignIn={(mail) => signIn(mail, DEMO_PASSWORD)}
                  className="grid gap-2 sm:grid-cols-2"
                />
              ) : (
                <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
                  {loading ? t("landing.demoLoading") : t("landing.noDemo")}
                </p>
              )}
              {error && (
                <p role="alert" className="mt-3 rounded-lg bg-destructive-soft px-3 py-2 text-sm text-destructive">
                  {error}
                </p>
              )}
              <p className="mt-4 text-sm text-muted-foreground">
                {t("landing.haveAccount")}{" "}
                <Link href="/login" className="font-medium text-primary hover:underline">
                  {t("landing.loginLink")}
                </Link>
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer>
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-5 py-6 text-xs text-muted-foreground sm:flex-row sm:items-center">
          <span>{t("legal.footer")}</span>
          <nav className="flex gap-4 sm:ml-auto" aria-label={t("legal.imprint") + " / " + t("legal.privacy")}>
            <Link href="/impressum" className="hover:underline">
              {t("legal.imprint")}
            </Link>
            <Link href="/datenschutz" className="hover:underline">
              {t("legal.privacy")}
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
