"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, CheckCircle2, Coffee, Delete, Loader2, LogIn, LogOut, Play, Power, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Logo } from "@/components/app/shell";
import { Dial } from "@/components/instrument/dial";
import type { Schemas } from "@/lib/api/client";
import { minuteOf } from "@/lib/clock";
import { useI18n, type Key } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const STORE = "zw_terminal_key";
const DEMO_KEY = "zwt_demo_sonnenkorn_1";

type Ctx = Schemas["TerminalCtx"];
type Result = Schemas["StampResult"];

async function call<T>(key: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Terminal ${key}`, "X-ZeitWerk-Client": "terminal", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    credentials: "omit",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || data.title || `HTTP ${res.status}`);
  return data as T;
}

function Clock() {
  const { t, locale } = useI18n();
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  if (!now) return <div className="aspect-square" />;
  const l = locale === "de" ? "de-DE" : "en-GB";
  const time = now.toLocaleTimeString(l, { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" });
  const second = now.getSeconds() || 60;
  return (
    <div className="kio-clock">
      <Dial minute={minuteOf(now.getTime())} label={t("login.dial")} valueText={time} arcs={[{ from: 0, to: second * 24, kind: "worked" }]}>
        <b className="dial-count">{time}</b>
      </Dial>
      <p className="mt-5 text-lg font-semibold">{now.toLocaleDateString(l, { timeZone: "Europe/Berlin", weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
    </div>
  );
}

function Setup({ onConnect }: { onConnect: (key: string) => void }) {
  const { t } = useI18n();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const connect = async (k: string) => {
    setBusy(true);
    setErr(null);
    try {
      await call<Ctx>(k, "/terminal/session");
      onConnect(k);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="kio-card mx-auto w-full max-w-md">
      <h1 className="text-3xl font-extrabold tracking-[-0.035em]">{t("term.kiosk.setupTitle")}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{t("term.kiosk.setupHint")}</p>
      <form
        className="mt-6 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (key.trim()) connect(key.trim());
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="tkey">{t("term.kiosk.key")}</Label>
          <Input id="tkey" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} className="font-mono" placeholder="zwt_…" />
        </div>
        {err && (
          <p role="alert" className="rounded-lg bg-destructive-soft px-3 py-2 text-sm text-destructive">
            {err}
          </p>
        )}
        <Button type="submit" className="w-full" size="lg" disabled={busy || !key.trim()}>
          {busy && <Loader2 className="animate-spin" />} {t("term.kiosk.connect")}
        </Button>
        <Button type="button" variant="outline" className="w-full" onClick={() => connect(DEMO_KEY)} disabled={busy} data-testid="demo-terminal">
          {t("term.kiosk.demoKey")}
        </Button>
      </form>
    </div>
  );
}

const KINDS: { kind: string; icon: typeof LogIn; label: Key; tone: string }[] = [
  { kind: "toggle", icon: LogIn, label: "term.kiosk.kind.toggle", tone: "bg-primary text-primary-foreground" },
  { kind: "break_start", icon: Coffee, label: "term.kiosk.kind.break_start", tone: "bg-foreground text-background" },
  { kind: "break_end", icon: Play, label: "term.kiosk.kind.break_end", tone: "bg-foreground text-background" },
];

function Kiosk({ apiKey, ctx, onReset }: { apiKey: string; ctx: Ctx; onReset: () => void }) {
  const { t, locale } = useI18n();
  const [no, setNo] = useState("");
  const [pin, setPin] = useState("");
  const [field, setField] = useState<"no" | "pin">("no");
  const [kind, setKind] = useState("toggle");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const clear = useCallback(() => {
    setNo("");
    setPin("");
    setField("no");
    setKind("toggle");
    setResult(null);
    setErr(null);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  const press = (d: string) => {
    setErr(null);
    if (field === "no") setNo((v) => (v + d).slice(0, 12));
    else setPin((v) => (v + d).slice(0, 6));
  };
  const back = () => (field === "no" ? setNo((v) => v.slice(0, -1)) : setPin((v) => v.slice(0, -1)));
  const stamp = async () => {
    if (!no || pin.length < 4) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await call<Result>(apiKey, "/terminal/stamp", { personnelNo: no.trim(), pin, badge: "", kind, clientUuid: crypto.randomUUID() });
      setResult(r);
      clearTimeout(timer.current);
      timer.current = setTimeout(clear, 6000);
    } catch (e) {
      setErr((e as Error).message);
      setPin("");
    } finally {
      setBusy(false);
    }
  };
  const time = result ? new Date(result.at).toLocaleTimeString(locale === "de" ? "de-DE" : "en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" }) : "";
  const doneKey = result ? (`term.kiosk.done.${result.kind}` as Key) : null;
  return (
    <div className="mx-auto grid w-full max-w-6xl gap-x-16 gap-y-6 lg:grid-cols-[minmax(0,1fr)_26rem] lg:items-center">
      <div className="space-y-5 text-center">
        <Clock />
        <div className="text-field-soft">
          <p className="text-lg font-bold text-white">{ctx.tenantName}</p>
          <p>
            {ctx.locationName} · {ctx.name}
          </p>
        </div>
        {ctx.demo && (
          <p className="mx-auto max-w-md rounded-xl bg-field-deep px-4 py-3 text-sm text-white">
            {t("term.kiosk.demoNote")} <span className="mt-0.5 block font-bold">{t("term.kiosk.demoSample")}</span>
          </p>
        )}
      </div>
      <div className="kio-card" aria-live="polite">
        {result ? (
          <div className="flex min-h-[26rem] flex-col items-center justify-center text-center" data-testid="stamp-result">
            <CheckCircle2 className="size-20 text-primary" aria-hidden />
            <p className="mt-4 text-3xl font-extrabold tracking-[-0.03em]">{t("term.kiosk.hello", { name: result.employeeName.split(" ")[0] })}</p>
            <p className="mt-2 text-lg">{doneKey ? t(doneKey, { time }) : time}</p>
            {result.findings.length > 0 && (
              <ul className="mt-4 space-y-1.5 text-sm font-semibold [&_li]:rounded-md [&_li]:bg-lamp [&_li]:px-3 [&_li]:py-1 [&_li]:text-lamp-ink">
                {result.findings.map((f) => (
                  <li key={f}>{t(`rule.${f}` as Key)}</li>
                ))}
              </ul>
            )}
            <Button variant="outline" className="mt-8" onClick={clear}>
              {t("common.close")}
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {(["no", "pin"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setField(f)}
                  className={cn("rounded-xl border-2 px-3.5 py-2 text-left transition", field === f ? "border-hand bg-background" : "border-transparent bg-card")}
                >
                  <span className="block text-xs text-muted-foreground">{f === "no" ? t("term.kiosk.personnelNo") : t("term.kiosk.pin")}</span>
                  <span className="tabular block h-8 text-2xl font-extrabold tracking-widest" data-testid={`kiosk-${f}`}>
                    {f === "no" ? no : "•".repeat(pin.length)}
                  </span>
                </button>
              ))}
            </div>
            {field === "no" && (
              <div className="flex gap-1.5">
                {["A", "B", "H"].map((p) => (
                  <Button key={p} type="button" variant="secondary" size="sm" className="flex-1" onClick={() => press(p)}>
                    {p}
                  </Button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-3 gap-2" role="group" aria-label={t("term.kiosk.keypad")}>
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                <button key={d} type="button" onClick={() => press(d)} className="kio-key tabular">
                  {d}
                </button>
              ))}
              <button type="button" onClick={() => (field === "no" ? setNo("") : setPin(""))} className="h-14 rounded-xl text-sm font-medium text-muted-foreground hover:bg-accent">
                {t("term.kiosk.clear")}
              </button>
              <button type="button" onClick={() => press("0")} className="kio-key tabular">
                0
              </button>
              <button type="button" onClick={back} className="grid h-14 place-items-center rounded-xl hover:bg-accent" aria-label={t("common.back")}>
                <Delete className="size-6" aria-hidden />
              </button>
            </div>
            {field === "no" ? (
              <Button className="h-12 w-full text-base" disabled={!no} onClick={() => setField("pin")}>
                {t("common.next")}
              </Button>
            ) : (
              <>
                <p className="text-sm font-medium">{t("term.kiosk.action")}</p>
                <div className="grid grid-cols-3 gap-2">
                  {KINDS.map((k) => (
                    <button
                      key={k.kind}
                      type="button"
                      onClick={() => setKind(k.kind)}
                      aria-pressed={kind === k.kind}
                      className={cn("flex flex-col items-center gap-1 rounded-xl border-2 px-2 py-2.5 text-xs font-semibold transition", kind === k.kind ? "border-primary bg-primary-soft text-primary" : "border-transparent bg-card")}
                    >
                      <k.icon className="size-5" aria-hidden />
                      {t(k.label)}
                    </button>
                  ))}
                </div>
                {err && (
                  <p role="alert" className="flex items-center gap-2 rounded-xl bg-destructive-soft px-3 py-2 text-sm text-destructive">
                    <XCircle className="size-4 shrink-0" aria-hidden /> {err}
                  </p>
                )}
                <button
                  type="button"
                  onClick={stamp}
                  disabled={busy || pin.length < 4}
                  className={cn("flex h-14 w-full items-center justify-center gap-2 rounded-xl text-lg font-bold transition hover:bg-foreground hover:text-background disabled:opacity-50", KINDS.find((k) => k.kind === kind)?.tone)}
                  data-testid="kiosk-stamp"
                >
                  {busy ? <Loader2 className="animate-spin" /> : kind === "toggle" ? <LogOut className="size-5" aria-hidden /> : null}
                  {t("term.kiosk.stamp")}
                </button>
              </>
            )}
          </div>
        )}
      </div>
      <div className="flex justify-center gap-4 text-sm lg:col-span-2">
        <Link href="/login" className="inline-flex items-center gap-1.5 min-h-9 text-field-soft hover:text-white">
          <ArrowLeft className="size-4" aria-hidden /> {t("term.kiosk.toLogin")}
        </Link>
        <button type="button" onClick={onReset} className="inline-flex items-center gap-1.5 min-h-9 text-field-soft hover:text-white">
          <Power className="size-4" aria-hidden /> {t("term.kiosk.reset")}
        </button>
      </div>
    </div>
  );
}

export default function TerminalPage() {
  const { t } = useI18n();
  const [key, setKey] = useState<string | null>(null);
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setKey(localStorage.getItem(STORE));
    setReady(true);
  }, []);
  useEffect(() => {
    if (!key) {
      setCtx(null);
      return;
    }
    call<Ctx>(key, "/terminal/session")
      .then((c) => {
        setCtx(c);
        setErr(null);
      })
      .catch((e) => {
        setErr((e as Error).message);
        localStorage.removeItem(STORE);
        setKey(null);
      });
  }, [key]);
  return (
    <main id="main" className="kio">
      <header className="flex items-center justify-between">
        <Logo light />
        <span className="text-sm font-semibold text-field-soft">{t("term.kiosk.title")}</span>
      </header>
      <div className="relative flex flex-1 items-center py-8">
        {!ready ? null : ctx && key ? (
          <Kiosk
            apiKey={key}
            ctx={ctx}
            onReset={() => {
              localStorage.removeItem(STORE);
              setKey(null);
            }}
          />
        ) : (
          <div className="kio-start">
            <Clock />
            <div className="space-y-3">
              {err && <p className="mx-auto max-w-md rounded-xl bg-white px-3 py-2 text-sm font-medium text-[#c4200a]">{err}</p>}
              <Setup
                onConnect={(k) => {
                  localStorage.setItem(STORE, k);
                  setKey(k);
                }}
              />
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
