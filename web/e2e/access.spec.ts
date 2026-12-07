import { expect, test } from "@playwright/test";
import { ROLE, loginAs, open } from "./helpers";

// Each role sees "Kein Zugriff" on pages it may not open, also when it types the address.
const denied: [string, number, string[]][] = [
  ["Mitarbeiter", ROLE.employee, ["/benutzer", "/mitarbeiter", "/lohnexport", "/projekte", "/standorte", "/protokoll"]],
  ["Teamleitung", ROLE.lead, ["/firma", "/benutzer", "/lohnexport", "/protokoll"]],
  ["Lohnbüro", ROLE.payroll, ["/mitarbeiter", "/genehmigungen", "/heute", "/firma"]],
  ["Administration", ROLE.admin, ["/plattform", "/plattform/betriebe"]],
  ["Plattform", ROLE.platform, ["/mitarbeiter", "/uebersicht", "/firma", "/benachrichtigungen", "/heute"]],
];

for (const [name, featured, paths] of denied) {
  test(`${name}: gesperrte Seiten zeigen „Kein Zugriff“`, async ({ page }) => {
    await loginAs(page, featured);
    for (const path of paths) {
      await open(page, path);
      await expect(page.getByTestId("forbidden"), path).toBeVisible();
    }
  });
}

test("Mitarbeiter sieht keine Verwaltung im Menü", async ({ page }) => {
  await loginAs(page, ROLE.employee);
  const nav = page.getByRole("navigation").first();
  await expect(nav.getByRole("link", { name: "Heute" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Mitarbeiter", exact: true })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Lohnexport" })).toHaveCount(0);
});

test("die API lehnt fremde Rollen ab", async ({ page }) => {
  await loginAs(page, ROLE.employee);
  const res = await page.request.get("/api/v1/employees");
  expect(res.status()).toBe(403);
  const body = await res.json();
  expect(body.status).toBe(403);
});

test("Admin erreicht alle Verwaltungsseiten", async ({ page }) => {
  await loginAs(page, ROLE.admin);
  for (const path of ["/firma", "/benutzer", "/mitarbeiter", "/lohnexport", "/protokoll", "/terminals"]) {
    await open(page, path);
    await expect(page.getByTestId("forbidden"), path).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 }), path).toBeVisible();
  }
});

test("Plattform-Admin landet auf der Plattform-Übersicht und sieht alle Betriebe", async ({ page }) => {
  await loginAs(page, ROLE.platform);
  await expect(page).toHaveURL(/\/plattform$/);
  await expect(page.getByRole("heading", { name: "Plattform-Übersicht" })).toBeVisible();
  await open(page, "/plattform/betriebe");
  for (const name of ["Bäckerei Sonnenkorn", "Ingenieurbüro Albrecht", "Hotel Alte Post Lüneburg"]) {
    await expect(page.getByText(name, { exact: false }).first()).toBeVisible();
  }
  const res = await page.request.get("/api/v1/employees");
  expect(res.status()).toBe(403);
});

test("Firmenrollen erreichen die Plattform-API nicht", async ({ page }) => {
  await loginAs(page, ROLE.admin);
  expect((await page.request.get("/api/v1/platform/tenants")).status()).toBe(403);
});
