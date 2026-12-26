import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import "@fontsource-variable/red-hat-display";
import "./globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: { default: "ZeitWerk", template: "%s · ZeitWerk" },
  description: "Arbeitszeiterfassung und Schichtplanung für kleine und mittlere Betriebe.",
  applicationName: "ZeitWerk",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#080a26" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const jar = await cookies();
  const locale = jar.get("zw_lang")?.value === "en" ? "en" : "de";
  const dark = jar.get("zw_theme")?.value === "dark";
  return (
    <html lang={locale} className={dark ? "dark" : undefined} suppressHydrationWarning>
      <body className="min-h-dvh">
        <Providers locale={locale}>{children}</Providers>
      </body>
    </html>
  );
}
