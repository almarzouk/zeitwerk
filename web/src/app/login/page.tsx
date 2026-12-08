"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { CalendarCheck, FileSpreadsheet, Loader2, Scale, Tablet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DEMO_PASSWORD, DemoAccountList, useDemoAccounts, useSignIn } from "@/components/app/demo-login";
import { DemoBanner, Logo } from "@/components/app/shell";
import { useI18n, type Key } from "@/lib/i18n";

function LoginForm() {
  const { t, locale, setLocale } = useI18n();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { signIn, busy, error } = useSignIn(params.get("next"));
  const { accounts } = useDemoAccounts();

  return (
    <div className="flex min-h-dvh flex-col">
      {accounts.length > 0 && <DemoBanner />}
      <div className="grid flex-1 lg:grid-cols-[1.05fr_1fr]">
        <aside className="relative hidden overflow-hidden bg-sidebar p-12 text-sidebar-foreground lg:flex lg:flex-col">
          <div
            aria-hidden
            className="pointer-events-none absolute -right-40 -top-40 size-[34rem] rounded-full border-[48px] border-white/[0.03]"
          />
          <div aria-hidden className="pointer-events-none absolute -bottom-24 -left-24 size-80 rounded-full bg-primary/25 blur-3xl" />
          <Link href="/" className="relative w-fit rounded-lg">
            <Logo light className="text-xl" />
          </Link>
          <div className="relative mt-auto max-w-md">
            <h1 className="text-4xl font-semibold leading-tight tracking-tight text-white text-balance">{t("app.tagline")}</h1>
            <ul className="mt-8 space-y-4">
              {(
                [
                  [CalendarCheck, "login.featureTime"],
                  [Scale, "login.featureLaw"],
                  [FileSpreadsheet, "login.featurePayroll"],
                ] as [typeof Scale, Key][]
              ).map(([Icon, key]) => (
                <li key={key} className="flex items-center gap-3">
                  <span className="grid size-9 place-items-center rounded-xl bg-white/10">
                    <Icon className="size-4 text-amber" aria-hidden />
                  </span>
                  <span>{t(key)}</span>
                </li>
              ))}
            </ul>
          </div>
          <p className="relative mt-12 text-xs text-sidebar-muted">{t("legal.footer")}</p>
        </aside>

        <main className="flex flex-col px-5 py-8 sm:px-10">
          <div className="flex items-center justify-between">
            <Link href="/" className="rounded-lg lg:invisible">
              <Logo />
            </Link>
            <button
              className="rounded-lg px-2 py-1 text-sm text-muted-foreground hover:bg-accent"
              onClick={() => setLocale(locale === "de" ? "en" : "de")}
            >
              {locale === "de" ? "English" : "Deutsch"}
            </button>
          </div>

          <div className="mx-auto my-auto w-full max-w-md py-10">
            <h2 className="text-2xl font-semibold tracking-tight">{t("login.title")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t("login.subtitle")}</p>

            <form
              className="mt-6 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                signIn(email.trim(), password);
              }}
            >
              <div className="space-y-1.5">
                <Label htmlFor="email">{t("login.email")}</Label>
                <Input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="password">{t("login.password")}</Label>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              {error && (
                <p role="alert" className="rounded-lg bg-destructive-soft px-3 py-2 text-sm text-destructive">
                  {error}
                </p>
              )}
              <Button type="submit" className="w-full" size="lg" disabled={busy !== null}>
                {busy === email.trim() && busy ? <Loader2 className="animate-spin" /> : null}
                {busy === email.trim() && busy ? t("login.busy") : t("login.submit")}
              </Button>
            </form>

            {accounts.length > 0 && (
              <section className="mt-10" aria-labelledby="demo-title">
                <div className="flex items-baseline justify-between">
                  <h3 id="demo-title" className="text-sm font-semibold">
                    {t("login.demoTitle")}
                  </h3>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t("login.demoHint", { pw: DEMO_PASSWORD })}
                </p>
                <DemoAccountList accounts={accounts} busy={busy} onSignIn={(mail) => signIn(mail, DEMO_PASSWORD)} />
              </section>
            )}

            <Link
              href="/terminal"
              className="mt-8 inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
            >
              <Tablet className="size-4" aria-hidden /> {t("login.terminal")}
            </Link>
          </div>

          <footer className="flex gap-4 text-xs text-muted-foreground">
            <Link href="/impressum" className="hover:underline">
              {t("legal.imprint")}
            </Link>
            <Link href="/datenschutz" className="hover:underline">
              {t("legal.privacy")}
            </Link>
          </footer>
        </main>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
