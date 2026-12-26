"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Loader2, Tablet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DEMO_PASSWORD, DemoAccountList, useDemoAccounts, useSignIn } from "@/components/app/demo-login";
import { DemoBanner, Logo } from "@/components/app/shell";
import { Dial } from "@/components/instrument/dial";
import { useNow } from "@/components/viz";
import { clock, minuteOf } from "@/lib/clock";
import { useI18n, type Key } from "@/lib/i18n";

/** The clock on the wall: it shows the time, and it can be turned to the rules of the day. */
function WallClock() {
  const { t } = useI18n();
  const now = useNow(10_000);
  const [hand, setHand] = useState<number | null>(null);
  const minute = hand ?? (now === null ? 610 : minuteOf(now));
  const fact: Key = minute >= 1380 || minute < 360 ? "login.fact.night" : minute < 720 ? "login.fact.morning" : minute < 1020 ? "login.fact.day" : "login.fact.evening";
  return (
    <div className="li-clock">
      <Dial
        minute={minute}
        onMinute={setHand}
        label={t("login.dial")}
        valueText={t("week.clock", { t: clock(minute) })}
        arcs={[
          { from: 1380, to: 1440, kind: "planned" },
          { from: 0, to: 360, kind: "planned" },
          { from: Math.min(minute, 1439), to: Math.min(1440, minute + 660), kind: "rest" },
          ...(minute + 660 > 1440 ? [{ from: 0, to: minute - 780, kind: "rest" } as const] : []),
        ]}
        now={hand !== null && now !== null ? minuteOf(now) : null}
      >
        <b className="dial-count">{clock(minute)}</b>
      </Dial>
      <p>{t(fact)}</p>
    </div>
  );
}

function LoginForm() {
  const { t, locale, setLocale } = useI18n();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { signIn, busy, error } = useSignIn(params.get("next"));
  const { accounts } = useDemoAccounts();
  const own = busy !== null && busy === email.trim();

  return (
    <div className="flex min-h-dvh flex-col">
      {accounts.length > 0 && <DemoBanner />}
      <div className="li">
        <aside className="li-side">
          <Link href="/" className="inline-flex w-fit rounded-lg">
            <Logo light />
          </Link>
          <WallClock />
          <p className="li-foot">{t("legal.footer")}</p>
        </aside>

        <main className="li-main">
          <button className="li-lang" onClick={() => setLocale(locale === "de" ? "en" : "de")} lang={locale === "de" ? "en" : "de"}>
            {locale === "de" ? "English" : "Deutsch"}
          </button>
          <div className="mx-auto my-auto w-full max-w-md py-8">
            <h1 className="text-[2.5rem] font-extrabold leading-none tracking-[-0.04em]">{t("login.title")}</h1>
            <p className="mt-2 text-muted-foreground">{t("login.hello")}</p>

            <form
              className="mt-7 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                signIn(email.trim(), password);
              }}
            >
              <div className="space-y-1.5">
                <Label htmlFor="email">{t("login.email")}</Label>
                <Input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className="h-12 text-base" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="password">{t("login.password")}</Label>
                <Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="h-12 text-base" />
              </div>
              {error && (
                <p role="alert" className="rounded-lg bg-destructive-soft px-3 py-2 text-sm font-medium text-destructive">
                  {error}
                </p>
              )}
              <Button type="submit" className="w-full" size="lg" disabled={busy !== null}>
                {own && <Loader2 className="animate-spin" />}
                {own ? t("login.busy") : t("login.submit")}
              </Button>
            </form>

            {accounts.length > 0 && (
              <section className="mt-9" aria-labelledby="demo-title">
                <div className="scale-x mb-6" aria-hidden />
                <h2 id="demo-title" className="text-lg font-bold tracking-tight">
                  {t("login.demoTitle")}
                </h2>
                <p className="mb-3 mt-1 text-sm text-muted-foreground">{t("login.demoHint", { pw: DEMO_PASSWORD })}</p>
                <DemoAccountList accounts={accounts} busy={busy} onSignIn={(mail) => signIn(mail, DEMO_PASSWORD)} />
              </section>
            )}

            <Link href="/terminal" className="mt-7 inline-flex min-h-9 items-center gap-2 text-sm font-semibold text-primary underline-offset-4 hover:underline">
              <Tablet className="size-4" aria-hidden /> {t("login.terminal")}
            </Link>
          </div>
          <footer className="flex gap-5 text-sm text-muted-foreground">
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
