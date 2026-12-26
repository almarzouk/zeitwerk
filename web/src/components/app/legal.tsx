import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Logo } from "@/components/app/shell";

/** LegalShell lays out the public legal pages (Impressum, Datenschutz). */
export function LegalShell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-background">
      <header className="on-field bg-field text-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-5 py-4">
          <Link href="/" className="inline-flex rounded-lg">
            <Logo light />
          </Link>
          <Link href="/login" className="inline-flex items-center gap-1.5 min-h-9 text-sm font-semibold hover:underline">
            <ArrowLeft className="size-4" aria-hidden /> Zur Anmeldung
          </Link>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-3xl px-5 py-10">
        <h1 className="text-4xl font-extrabold tracking-[-0.04em]">{title}</h1>
        <div className="mt-6 space-y-4 text-base leading-relaxed text-muted-foreground [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-bold [&_h2]:tracking-tight [&_h2]:text-foreground [&_li]:ml-5 [&_li]:list-disc [&_strong]:text-foreground">
          {children}
        </div>
      </main>
      <footer>
        <div className="mx-auto flex max-w-3xl flex-wrap gap-x-5 gap-y-2 px-5 py-6 text-sm text-muted-foreground">
          <Link href="/impressum" className="hover:underline">
            Impressum
          </Link>
          <Link href="/datenschutz" className="hover:underline">
            Datenschutz
          </Link>
          <span className="sm:ml-auto">ZeitWerk ist ein Portfolio-Projekt. Alle Personen und Firmen sind erfunden.</span>
        </div>
      </footer>
    </div>
  );
}
