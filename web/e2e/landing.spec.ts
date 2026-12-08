import { expect, test } from "@playwright/test";
import { ROLE, expectAccessible } from "./helpers";

test.describe("Startseite", () => {
  test("zeigt ohne Anmeldung die Startseite mit Anmeldung, Demo und Rechtlichem", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Arbeitszeitgesetz");
    await expect(page.getByTestId(`demo-${ROLE.admin}`)).toBeVisible();
    await expect(page.getByRole("link", { name: "Impressum" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Datenschutz" })).toBeVisible();
    await expectAccessible(page, "/");
    await page.getByRole("main").getByRole("link", { name: "Anmelden", exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test("Demo-Rolle meldet von der Startseite an, danach führt / zur Startseite der Rolle", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId(`demo-${ROLE.employee}`).click();
    await expect(page).toHaveURL(/\/heute/);
    await page.goto("/");
    await expect(page).toHaveURL(/\/heute/);
  });

  test("lässt sich auf Englisch umschalten", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "English" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("working time law");
    await page.getByRole("button", { name: "Deutsch" }).click();
  });
});
