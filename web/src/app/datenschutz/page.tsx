import type { Metadata } from "next";
import { LegalShell } from "@/components/app/legal";

export const metadata: Metadata = { title: "Datenschutz · ZeitWerk" };

export default function DatenschutzPage() {
  return (
    <LegalShell title="Datenschutzerklärung">
      <p className="rounded-xl bg-info-soft p-4 text-sm text-info">
        Kurz gesagt: Diese Demo setzt nur technisch notwendige Cookies, nutzt keine Analyse- oder Werbedienste, lädt keine Inhalte von Drittanbietern und
        wird jede Nacht auf erfundene Beispieldaten zurückgesetzt.
      </p>
      <h2>1. Verantwortlicher</h2>
      <p>Verantwortlich im Sinne der DSGVO ist der im Impressum genannte Anbieter dieses Portfolio-Projekts.</p>
      <h2>2. Welche Daten verarbeitet werden</h2>
      <ul>
        <li>
          <strong>Server-Protokolle:</strong> IP-Adresse, Zeitpunkt, aufgerufene Adresse und Browserkennung, um den Betrieb abzusichern (Art. 6 Abs. 1 lit. f
          DSGVO). Protokolle werden nach höchstens 14 Tagen gelöscht.
        </li>
        <li>
          <strong>Anmeldung:</strong> E-Mail-Adresse, Passwort als Argon2-Hash und aktive Sitzungen mit Browserkennung. Angemeldete Geräte lassen sich im Profil
          jederzeit abmelden.
        </li>
        <li>
          <strong>Arbeitszeitdaten:</strong> Buchungen, Pausen, Abwesenheiten, Schichten und Zeitkonten zur Erfüllung der Aufzeichnungspflichten nach § 16 ArbZG
          und § 17 MiLoG (Art. 6 Abs. 1 lit. b und c DSGVO, § 26 BDSG). In der Demo sind alle diese Daten erfunden.
        </li>
        <li>
          <strong>Gesundheitsdaten:</strong> Krankheitstage werden nur als Abwesenheitsart gespeichert, nie mit Diagnose. Kolleginnen und Kollegen sehen im
          Kalender nur „abwesend“.
        </li>
        <li>
          <strong>Protokoll:</strong> Änderungen an Zeiten, Genehmigungen und Stammdaten werden mit Benutzer und Zeitpunkt protokolliert, damit Nachweise
          revisionssicher bleiben.
        </li>
      </ul>
      <h2>3. Cookies und lokaler Speicher</h2>
      <ul>
        <li>
          <strong>zw_access</strong> und <strong>zw_refresh</strong>: Anmeldung (httpOnly, Secure, SameSite Lax bzw. Strict; 15 Minuten bzw. 30 Tage).
        </li>
        <li>
          <strong>zw_auth</strong>: Hinweis für die Oberfläche, dass eine Sitzung besteht (enthält keine Daten).
        </li>
        <li>
          <strong>zw_lang</strong> und <strong>zw_theme</strong>: gewählte Sprache und Darstellung.
        </li>
        <li>
          <strong>Terminal-Schlüssel</strong> im lokalen Speicher des Stempelgeräts, nur auf eingerichteten Terminals.
        </li>
      </ul>
      <p>Eine Einwilligung ist dafür nicht nötig, weil alle Einträge für den Betrieb erforderlich sind (§ 25 Abs. 2 TDDDG).</p>
      <h2>4. Keine Drittanbieter</h2>
      <p>Schriften werden vom eigenen Server ausgeliefert. Es gibt keine Analyse-, Tracking-, Karten- oder Social-Media-Dienste.</p>
      <h2>5. Speicherdauer</h2>
      <p>
        Arbeitszeitnachweise werden mindestens zwei Jahre aufbewahrt (§ 16 Abs. 2 ArbZG), die Dauer ist je Betrieb einstellbar. Nach Ablauf und nach einem
        Löschantrag werden die Personendaten ausgeschiedener Beschäftigter entfernt; die Zeitnachweise bleiben pseudonymisiert. In der Demo werden alle Daten jede Nacht zurückgesetzt.
      </p>
      <h2>6. Ihre Rechte</h2>
      <p>
        Sie haben das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit und Widerspruch (Art. 15 bis 21 DSGVO).
        Eine Datenauskunft als JSON-Datei und einen Löschantrag finden Sie im Profil. Außerdem können Sie sich bei einer Datenschutz-Aufsichtsbehörde beschweren.
      </p>
    </LegalShell>
  );
}
