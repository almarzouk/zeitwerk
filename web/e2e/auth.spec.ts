import { expect, test } from "@playwright/test";
import { DEMO_PASSWORD, ROLE, expectAccessible, loginAs } from "./helpers";

test.describe("Anmeldung", () => {
  test("Login-Seite ist barrierefrei und zeigt die Demo-Zugänge", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Anmelden" })).toBeVisible();
    await expect(page.getByTestId("demo-1")).toBeVisible();
    await expectAccessible(page, "/login");
  });

  test("falsches Passwort zeigt einen Fehler", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("E-Mail-Adresse").fill("markus.peters@sonnenkorn.example");
    await page.getByLabel("Passwort").fill("falsch-falsch");
    await page.getByRole("button", { name: "Anmelden", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Passwort ist falsch" })).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test("Anmeldung mit E-Mail und Passwort", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("E-Mail-Adresse").fill("markus.peters@sonnenkorn.example");
    await page.getByLabel("Passwort").fill(DEMO_PASSWORD);
    await page.getByRole("button", { name: "Anmelden", exact: true }).click();
    await expect(page).toHaveURL(/\/heute/);
    await expect(page.getByTestId("clock-status")).toBeVisible();
  });

  test("ohne Anmeldung geht es zur Login-Seite", async ({ page }) => {
    await page.goto("/heute");
    await expect(page).toHaveURL(/\/login/);
  });

  const homes: [string, number, RegExp, string][] = [
    ["Administration", ROLE.admin, /\/uebersicht/, "Übersicht"],
    ["Mitarbeiter", ROLE.employee, /\/heute/, "Heute"],
    ["Teamleitung", ROLE.lead, /\/uebersicht/, "Übersicht"],
    ["Personal", ROLE.hr, /\/uebersicht/, "Übersicht"],
    ["Lohnbüro", ROLE.payroll, /\/lohnexport/, "Lohnexport"],
  ];
  for (const [name, featured, url, nav] of homes) {
    test(`Rolle ${name} landet auf ihrer Startseite`, async ({ page }) => {
      await loginAs(page, featured);
      await expect(page).toHaveURL(url);
      await expect(page.getByRole("navigation").getByRole("link", { name: nav, exact: true }).first()).toBeVisible();
    });
  }

  test("Abmelden beendet die Sitzung", async ({ page }) => {
    await loginAs(page, ROLE.employee);
    await page.getByRole("button", { name: "Markus Peters" }).click();
    await page.getByRole("menuitem", { name: "Abmelden" }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/heute");
    await expect(page).toHaveURL(/\/login/);
  });
});
