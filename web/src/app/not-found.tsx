import Link from "next/link";
import { Compass } from "lucide-react";
import { Logo } from "@/components/app/shell";

export default function NotFound() {
  return (
    <main id="main" className="grid min-h-dvh place-items-center bg-background px-5">
      <div className="max-w-md text-center">
        <Logo className="justify-center" />
        <span className="mx-auto mt-10 grid size-14 place-items-center rounded-2xl bg-primary-soft text-primary">
          <Compass className="size-7" aria-hidden />
        </span>
        <h1 className="mt-5 text-2xl font-semibold tracking-tight">Seite nicht gefunden</h1>
        <p className="mt-2 text-muted-foreground">Diese Adresse gibt es nicht oder nicht mehr. · This page does not exist.</p>
        <Link href="/" className="mt-6 inline-flex h-10 items-center rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground hover:bg-primary/90">
          Zur Startseite
        </Link>
      </div>
    </main>
  );
}
