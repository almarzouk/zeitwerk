# Datenschutz in ZeitWerk (DSGVO)

Technische und organisatorische Umsetzung. Rechtlich verbindlich ist nur die Datenschutzerklärung des
jeweiligen Betreibers; die Seite `/datenschutz` der Demo beschreibt die Demo selbst.

## Grundsätze

| Prinzip | Umsetzung |
| --- | --- |
| Datenminimierung | Krankheit wird nur als Abwesenheitsart gespeichert, nie mit Diagnose. Kolleginnen und Kollegen sehen im Kalender nur „abwesend“. Standort beim Stempeln ist aus und nur mit Betriebsvereinbarung einschaltbar. |
| Zweckbindung | Arbeitszeitdaten dienen der Aufzeichnungspflicht (§ 16 Abs. 2 ArbZG, § 17 MiLoG) und der Lohnabrechnung (Art. 6 Abs. 1 lit. b und c DSGVO, § 26 BDSG). |
| Mandantentrennung | Jede Tabelle mit Personendaten hat eine PostgreSQL-Row-Level-Security-Richtlinie. Die App-Rolle ist kein Superuser und hat kein `BYPASSRLS`; ein Fehler im Anwendungscode kann daher keine Daten eines anderen Betriebs lesen. |
| Need-to-know | Fünf Rollen. Teamleitungen sehen nur ihre Teams, das Lohnbüro nur gesperrte Monate und Exporte; Mitarbeitende sehen von Projekten weder Stundensätze noch Budgets. Jede Regel wird in der API geprüft, nicht nur in der Oberfläche. |
| Nachvollziehbarkeit | Änderungen an Zeiten, Genehmigungen, Stammdaten, Rollen und Exporten stehen im Protokoll (wer, was, wann). |
| Speicherbegrenzung | Aufbewahrungsdauer je Betrieb hinterlegt (Standard und Minimum 24 Monate nach § 16 ArbZG); Löschung über Datenschutzanfragen. |
| Integrität und Vertraulichkeit | TLS über Caddy, Argon2id für Passwörter und PINs, httpOnly-Cookies, CSRF-Header, Rate-Limits, Audit-Log, tägliche Datenbank-Backups mit 7 Tagen Aufbewahrung (nur für root lesbar). |

## Betroffenenrechte

- **Auskunft (Art. 15) und Datenübertragbarkeit (Art. 20):** Im Profil lädt jede Person ihre Daten als JSON herunter;
  Personal kann die Auskunft für Beschäftigte erzeugen.
- **Löschung (Art. 17):** Löschanträge landen bei Personal unter „Datenschutzanfragen“. Wird ein Antrag erledigt, werden
  Name, Kontakt, PIN, Ausweis und Zugang der ausgeschiedenen Person entfernt; die Zeitnachweise bleiben pseudonymisiert,
  weil § 16 ArbZG und das Steuerrecht ihre Aufbewahrung verlangen.
- **Berichtigung (Art. 16):** Zeitkorrekturen beantragen Beschäftigte selbst; Personal ändert Stammdaten, beides protokolliert.

## Keine Drittanbieter

Keine Analyse-, Tracking-, Werbe-, Karten- oder Social-Media-Dienste. Schriften (Red Hat Display) werden vom eigenen Server
ausgeliefert, es gibt keine externen Skripte, die Content-Security-Policy erlaubt nur die eigene Herkunft.

## Cookies und lokaler Speicher

| Name | Zweck | Dauer |
| --- | --- | --- |
| `zw_access` | Anmeldung (httpOnly, SameSite Lax) | 15 Minuten |
| `zw_refresh` | Sitzung verlängern (httpOnly, SameSite Strict, nur `/api/v1/auth`) | 30 Tage, rotiert |
| `zw_auth` | Hinweis an die Oberfläche, dass eine Sitzung besteht (ohne Inhalt) | 30 Tage |
| `zw_lang`, `zw_theme` | Sprache und Darstellung | 1 Jahr |
| `zw_terminal_key` (localStorage) | Geräteschlüssel eines eingerichteten Terminals | bis zum Trennen |

Alle Einträge sind technisch erforderlich (§ 25 Abs. 2 TDDDG); ein Cookie-Banner ist nicht nötig.

## Auftragsverarbeitung

Wer ZeitWerk für einen Betrieb hostet, ist Auftragsverarbeiter nach Art. 28 DSGVO und braucht einen AV-Vertrag
mit dem Betrieb. Die Einführung ist nach § 87 Abs. 1 Nr. 6 BetrVG mitbestimmungspflichtig, wo ein Betriebsrat besteht.
