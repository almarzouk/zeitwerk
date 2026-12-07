"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Download, KeyRound, Laptop, Loader2, LogOut, QrCode, ShieldCheck, Trash2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, PageHeader, Section } from "@/components/app/page";
import { ActionButton, FormFields, type Field } from "@/components/app/form";
import { Q } from "@/components/app/states";
import { useApi, useMutate } from "@/lib/api/hooks";
import type { Schemas } from "@/lib/api/client";
import { fmtDateTime } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

function useForm(initial: Record<string, unknown>) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  return { values, setValues, errors, setErrors };
}

function ProfileForm({ user }: { user: Schemas["User"] }) {
  const { t, setLocale } = useI18n();
  const { refetch } = useSession();
  const f = useForm({ displayName: user.displayName, locale: user.locale });
  const m = useMutate({
    method: "PATCH",
    path: "/me",
    silentFields: true,
    success: t("profile.saved"),
    onSuccess: () => {
      setLocale(f.values.locale === "en" ? "en" : "de");
      refetch();
    },
  });
  const fields: Field[] = [
    { name: "displayName", label: t("profile.displayName"), required: true },
    {
      name: "locale",
      label: t("profile.language"),
      type: "select",
      required: true,
      options: [
        { value: "de", label: "Deutsch" },
        { value: "en", label: "English" },
      ],
    },
  ];
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        f.setErrors({});
        m.mutate(f.values, { onError: (err) => f.setErrors(err.fields) });
      }}
    >
      <div className="flex items-center gap-4">
        <Avatar name={user.displayName} className="size-14 text-lg" />
        <div className="min-w-0">
          <p className="truncate font-semibold">{user.displayName}</p>
          <p className="truncate text-sm text-muted-foreground">{user.email}</p>
        </div>
      </div>
      <FormFields fields={fields} values={f.values} setValues={f.setValues} errors={f.errors} />
      <div className="flex justify-end">
        <Button type="submit" disabled={m.isPending}>
          {m.isPending && <Loader2 className="animate-spin" />} {t("common.save")}
        </Button>
      </div>
    </form>
  );
}

function PasswordForm() {
  const { t } = useI18n();
  const f = useForm({ currentPassword: "", newPassword: "" });
  const m = useMutate({
    path: "/me/password",
    silentFields: true,
    success: t("profile.passwordChanged"),
    onSuccess: () => f.setValues({ currentPassword: "", newPassword: "" }),
  });
  const fields: Field[] = [
    { name: "currentPassword", label: t("profile.currentPassword"), type: "password", required: true },
    { name: "newPassword", label: t("profile.newPassword"), type: "password", required: true, hint: t("profile.passwordHint") },
  ];
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        f.setErrors({});
        m.mutate(f.values, { onError: (err) => f.setErrors(err.fields) });
      }}
    >
      <FormFields fields={fields} values={f.values} setValues={f.setValues} errors={f.errors} />
      <div className="flex justify-end">
        <Button type="submit" variant="outline" disabled={m.isPending}>
          {m.isPending && <Loader2 className="animate-spin" />} {t("profile.password")}
        </Button>
      </div>
    </form>
  );
}

function PinForm() {
  const { t } = useI18n();
  const f = useForm({ pin: "" });
  const m = useMutate({ path: "/me/pin", silentFields: true, success: t("profile.pinSaved"), onSuccess: () => f.setValues({ pin: "" }) });
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        f.setErrors({});
        m.mutate(f.values, { onError: (err) => f.setErrors(err.fields) });
      }}
    >
      <div className="min-w-40 flex-1">
        <FormFields
          fields={[{ name: "pin", label: t("profile.pin"), type: "password", required: true, hint: t("profile.pinHint") }]}
          values={f.values}
          setValues={f.setValues}
          errors={f.errors}
        />
      </div>
      <Button type="submit" variant="outline" disabled={m.isPending} className="mb-5">
        {m.isPending && <Loader2 className="animate-spin" />} {t("common.save")}
      </Button>
    </form>
  );
}

function Badge() {
  const { t } = useI18n();
  const q = useApi<Schemas["Token"]>("/me/badge");
  const [svg, setSvg] = useState("");
  useEffect(() => {
    if (q.data) QRCode.toString(q.data.token, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#11162a", light: "#ffffff" } }).then(setSvg);
  }, [q.data]);
  return (
    <div className="flex flex-col items-center gap-3 text-center sm:flex-row sm:text-left">
      <div className="size-40 shrink-0 overflow-hidden rounded-2xl border bg-white p-2" role="img" aria-label={t("profile.badge")}>
        {svg ? <div className="size-full [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: svg }} /> : <Loader2 className="m-auto mt-14 animate-spin text-muted-foreground" />}
      </div>
      <p className="text-sm text-muted-foreground">{t("profile.badgeHint")}</p>
    </div>
  );
}

function Sessions() {
  const { t, locale } = useI18n();
  const q = useApi<Schemas["ListActiveSessionsRow"][]>("/me/sessions");
  return (
    <Q q={q}>
      {(rows) => (
        <ul className="divide-y">
          {rows.map((s) => (
            <li key={s.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
              <Laptop className="size-5 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{describeAgent(s.userAgent)}</p>
                <p className="text-xs text-muted-foreground">{fmtDateTime(s.createdAt, locale)}</p>
              </div>
              <ActionButton
                label={t("profile.revoke")}
                variant="ghost"
                icon={<LogOut />}
                method="DELETE"
                path={`/me/sessions/${s.id}`}
                invalidate={["/me/sessions"]}
                success={t("profile.revoked")}
              />
            </li>
          ))}
        </ul>
      )}
    </Q>
  );
}

function describeAgent(ua: string) {
  if (!ua) return "–";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} · ${os}` : browser;
}

export default function ProfilePage() {
  const { t } = useI18n();
  const { me, employeeId, role } = useSession();
  return (
    <>
      <PageHeader title={t("profile.title")} subtitle={t("profile.subtitle")} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title={<span className="inline-flex items-center gap-2"><UserRound className="size-4" aria-hidden />{t("profile.title")}</span>}>
          <ProfileForm user={me.user} />
        </Section>
        <Section title={<span className="inline-flex items-center gap-2"><KeyRound className="size-4" aria-hidden />{t("profile.password")}</span>}>
          <PasswordForm />
        </Section>
        {employeeId && (
          <Section title={<span className="inline-flex items-center gap-2"><QrCode className="size-4" aria-hidden />{t("profile.badge")}</span>}>
            <div className="space-y-5">
              <Badge />
              <PinForm />
            </div>
          </Section>
        )}
        <Section title={<span className="inline-flex items-center gap-2"><Laptop className="size-4" aria-hidden />{t("profile.sessions")}</span>}>
          <Sessions />
        </Section>
        {role !== "platform" && (
        <Section
          className="lg:col-span-2"
          title={<span className="inline-flex items-center gap-2"><ShieldCheck className="size-4" aria-hidden />{t("profile.privacy")}</span>}
        >
          <div className="grid gap-5 md:grid-cols-2">
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">{t("profile.exportHint")}</p>
              <Button asChild variant="outline">
                <a href="/api/v1/me/data-export" download>
                  <Download /> {t("profile.exportData")}
                </a>
              </Button>
            </div>
            {employeeId && (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">{t("profile.erasureHint")}</p>
                <ActionButton
                  label={t("profile.requestErasure")}
                  variant="outline"
                  size="default"
                  icon={<Trash2 />}
                  path="/data-requests"
                  body={{ employeeId: null, kind: "erasure" }}
                  withNote
                  description={t("profile.erasureHint")}
                  success={t("profile.erasureSent")}
                />
              </div>
            )}
          </div>
        </Section>
        )}
      </div>
    </>
  );
}
