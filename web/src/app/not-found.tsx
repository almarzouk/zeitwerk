import Link from "next/link";
import { Logo } from "@/components/app/shell";
import { RestingDial } from "@/components/app/states";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main id="main" className="grid min-h-dvh place-items-center bg-card px-5">
      <div className="flex max-w-md flex-col items-center text-center">
        <Logo />
        <div className="mt-10 [&_svg]:size-40">
          <RestingDial />
        </div>
        <h1 className="mt-8 text-4xl font-extrabold tracking-[-0.04em]">Seite nicht gefunden</h1>
        <p className="mt-3 text-muted-foreground">Diese Adresse gibt es nicht oder nicht mehr.</p>
        <p lang="en" className="text-muted-foreground">
          This page does not exist.
        </p>
        <Link href="/" className={buttonVariants({ size: "lg", className: "mt-7" })}>
          Zur Startseite
        </Link>
      </div>
    </main>
  );
}
