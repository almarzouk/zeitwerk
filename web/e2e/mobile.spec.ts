import { expect, test } from "@playwright/test";
import { ROLE, expectAccessible, loginAs, open } from "./helpers";

test("Mitarbeiter am Handy: untere Leiste und Menü", async ({ page }) => {
  await loginAs(page, ROLE.employee);
  await expect(page.getByTestId("clock-status")).toBeVisible();
  const bar = page.getByRole("navigation", { name: "Schnellzugriff" });
  await bar.getByRole("link", { name: "Meine Zeiten" }).click();
  await expect(page).toHaveURL(/\/zeiten/);
  await page.getByRole("button", { name: "Menü" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Zeitkonto" }).click();
  await expect(page).toHaveURL(/\/zeitkonto/);
  await expectAccessible(page, "/zeitkonto (mobil)");
});

test("Teamleitung am Handy: Genehmigungen ohne Querscrollen", async ({ page }) => {
  await loginAs(page, ROLE.lead);
  await open(page, "/genehmigungen");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await expectAccessible(page, "/genehmigungen (mobil)");
});
