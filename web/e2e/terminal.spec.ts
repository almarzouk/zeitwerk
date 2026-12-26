import { expect, test } from "@playwright/test";

async function connectAndEnter(page: import("@playwright/test").Page, no: string, pin: string) {
  await page.goto("/terminal");
  await page.getByTestId("demo-terminal").click();
  await page.getByRole("button", { name: no[0], exact: true }).click();
  for (const d of no.slice(1)) await page.getByRole("button", { name: d, exact: true }).click();
  await page.getByRole("button", { name: "Weiter" }).click();
  for (const d of pin) await page.getByRole("button", { name: d, exact: true }).click();
}

test("Stempeln am Terminal mit Personalnummer und PIN", async ({ page }) => {
  await connectAndEnter(page, "B1015", "2468");
  await expect(page.getByTestId("kiosk-no")).toHaveText("B1015");
  await page.getByTestId("kiosk-stamp").click();
  await expect(page.getByTestId("stamp-result")).toContainText("Markus");
});

test("falsche PIN wird abgelehnt", async ({ page }) => {
  await connectAndEnter(page, "B1015", "1111");
  await page.getByTestId("kiosk-stamp").click();
  await expect(page.locator("#main").getByRole("alert")).toBeVisible();
  await expect(page.getByTestId("stamp-result")).toHaveCount(0);
});
