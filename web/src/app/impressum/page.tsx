import type { Metadata } from "next";
import { LegalShell } from "@/components/app/legal";

export const metadata: Metadata = { title: "Impressum · ZeitWerk" };

export default function ImpressumPage() {
  return (
    <LegalShell title="Impressum">
      <p className="rounded-lg bg-accent p-4 text-sm font-medium text-foreground">
        Dies ist ein Demonstrationsprojekt. Das Unternehmen „ZeitWerk Software GmbH“, alle Kundenbetriebe und alle Personen sind frei erfunden.
      </p>
      <h2>Angaben gemäß § 5 DDG</h2>
      <p>
        ZeitWerk Software GmbH (fiktiv)
        <br />
        Hafenweg 8
        <br />
        48155 Münster
      </p>
      <p>
        Vertreten durch die Geschäftsführung: Clara Westermann (fiktiv)
        <br />
        Registergericht: Amtsgericht Münster, HRB 000000 (fiktiv)
        <br />
        USt-IdNr.: DE999999999 (fiktiv)
      </p>
      <h2>Kontakt</h2>
      <p>E-Mail: kontakt@zeitwerk.example</p>
      <h2>Verantwortlich für den Inhalt des Portfolio-Projekts</h2>
      <p>Portfolio-Projekt zur Softwareentwicklung. Der Quellcode ist öffentlich auf GitHub einsehbar; Kontaktangaben stehen im dortigen Profil.</p>
      <h2>Haftung für Inhalte</h2>
      <p>
        Die Inhalte dieser Demo dienen ausschließlich der Vorführung. Es werden keine echten Arbeitszeiten verarbeitet und keine Verträge geschlossen. Die
        Berechnungen zum Arbeitszeitgesetz und Mindestlohn sind Beispiele und ersetzen keine Rechtsberatung.
      </p>
    </LegalShell>
  );
}
