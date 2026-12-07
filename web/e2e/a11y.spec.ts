import { test } from "@playwright/test";
import { ROLE, expectAccessible, loginAs, open } from "./helpers";

const pages: [string, number, string[]][] = [
  ["Mitarbeiter", ROLE.employee, ["/heute", "/zeiten", "/monat", "/abwesenheiten", "/urlaub", "/dienstplan", "/zeitkonto", "/profil", "/benachrichtigungen"]],
  ["Teamleitung", ROLE.lead, ["/uebersicht", "/genehmigungen", "/anwesenheit", "/kalender", "/schichtplanung"]],
  ["Personal", ROLE.hr, ["/mitarbeiter", "/zeitkonten", "/abschluesse", "/arbeitszeitgesetz", "/berichte", "/lohnexport"]],
  ["Plattform", ROLE.platform, ["/plattform", "/plattform/betriebe", "/profil"]],
  ["Administration", ROLE.admin, ["/firma", "/standorte", "/teams", "/terminals", "/benutzer", "/protokoll", "/feiertage"]],
];

for (const [name, featured, paths] of pages) {
  test(`axe: ${name}`, async ({ page }) => {
    test.setTimeout(120_000);
    await loginAs(page, featured);
    for (const path of paths) {
      await open(page, path);
      await expectAccessible(page, path);
    }
  });
}

test("axe: öffentliche Seiten", async ({ page }) => {
  for (const path of ["/impressum", "/datenschutz", "/terminal"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await expectAccessible(page, path);
  }
});
