"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { DEMO_PASSWORD, DemoAccountList, useDemoAccounts, useSignIn } from "@/components/app/demo-login";
import { DemoBanner, Logo } from "@/components/app/shell";
import { HolidayRuler } from "@/components/landing/holiday-ruler";
import { LegalDial } from "@/components/landing/legal-dial";
import { NightShift } from "@/components/landing/night-shift";
import { SampleWeek } from "@/components/landing/sample-week";
import { useI18n, type Key } from "@/lib/i18n";

const rest: [Key, Key][] = [
  ["landing.f1Title", "landing.f1Text"],
  ["landing.f3Title", "landing.f3Text"],
  ["landing.f5Title", "landing.f5Text"],
  ["landing.f6Title", "landing.f6Text"],
  ["landing.f7Title", "landing.f7Text"],
  ["landing.f9Title", "landing.f9Text"],
];

/** Public landing page. The middleware serves it at "/" to visitors without a session. */
export default function LandingPage() {
  const { t, locale, setLocale } = useI18n();
  const { accounts, loading } = useDemoAccounts();
  const { signIn, busy, error } = useSignIn();
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => setSignedIn(/(?:^|;\s*)zw_auth=1/.test(document.cookie)), []);

  return (
    <div className="lp">
      {accounts.length > 0 && <DemoBanner />}
      <div className="lp-field">
        <header className="lp-top">
          <Link href="/willkommen" className="inline-flex rounded-lg">
            <Logo light />
          </Link>
          <div className="flex items-center gap-1">
            <button className="lp-quiet" onClick={() => setLocale(locale === "de" ? "en" : "de")} lang={locale === "de" ? "en" : "de"}>
              {locale === "de" ? "English" : "Deutsch"}
            </button>
            <Link href={signedIn ? "/" : "/login"} className="lp-quiet">
              {signedIn ? t("landing.toApp") : t("landing.login")}
            </Link>
          </div>
        </header>
        <div className="lp-ruler" aria-hidden />
      </div>

      <main id="main">
        <section className="lp-field lp-hero">
          <h1>{t("landing.title")}</h1>
          <div className="lp-start">
            <p className="lp-lead">{t("landing.lead")}</p>
            <div id="demo" className="scroll-mt-6">
              <h2 className="lp-demo-title">{t("landing.demoTitle")}</h2>
              {accounts.length > 0 ? (
                <DemoAccountList field accounts={accounts} busy={busy} onSignIn={(mail) => signIn(mail, DEMO_PASSWORD)} />
              ) : (
                <p className="mt-3 text-field-soft">{loading ? t("landing.demoLoading") : t("landing.noDemo")}</p>
              )}
              {error && (
                <p role="alert" className="mt-3 rounded-lg bg-white px-3 py-2 text-sm font-medium text-[#c4200a]">
                  {error}
                </p>
              )}
              <p className="mt-5 text-[0.9375rem] text-field-soft">
                {t("landing.haveAccount")}{" "}
                <Link href={signedIn ? "/" : "/login"} className="font-bold text-white underline underline-offset-4">
                  {signedIn ? t("landing.toApp") : t("landing.login")}
                </Link>
              </p>
            </div>
          </div>
          <div className="lp-dial">
            <p className="lp-task">{t("landing.task")}</p>
            <LegalDial />
          </div>
        </section>

        <section className="lp-body lp-week" aria-labelledby="lp-week">
          <div className="lp-head">
            <h2 id="lp-week">{t("landing.weekHead")}</h2>
            <p>{t("landing.weekText")}</p>
          </div>
          <SampleWeek />
        </section>

        <section className="lp-body lp-year" aria-labelledby="lp-year">
          <div className="lp-head">
            <h2 id="lp-year">{t("landing.yearHead")}</h2>
            <p>{t("landing.yearText")}</p>
          </div>
          <HolidayRuler />
        </section>

        <section className="lp-body lp-pair" aria-labelledby="lp-night">
          <div>
            <div className="lp-head">
              <h2 id="lp-night">{t("landing.nightHead")}</h2>
              <p>{t("landing.nightText")}</p>
            </div>
            <NightShift />
          </div>
          <div>
            <h2 className="lp-rest-title">{t("landing.featuresTitle")}</h2>
            <dl className="lp-rest">
              {rest.map(([k, d]) => (
                <div key={k}>
                  <dt>{t(k)}</dt>
                  <dd>{t(d)}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="lp-field lp-end">
          <p>{t("landing.endText")}</p>
          <a href="#demo" className="lp-cta">
            {t("landing.tryDemo")} <ArrowRight className="size-5" aria-hidden />
          </a>
        </section>
      </main>

      <footer className="lp-foot">
        <span>{t("legal.footer")}</span>
        <nav aria-label={t("landing.legal")}>
          <Link href="/impressum">{t("legal.imprint")}</Link>
          <Link href="/datenschutz">{t("legal.privacy")}</Link>
        </nav>
      </footer>
    </div>
  );
}
