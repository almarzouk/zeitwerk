import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/** Featured demo accounts, in the order of the login page. */
export const ROLE = {
  admin: 1,
  employee: 2,
  lead: 3,
  hr: 4,
  projectEmployee: 5,
  payroll: 6,
  hotelLead: 7,
  platform: 8,
} as const;

export const DEMO_PASSWORD = "ZeitWerk-Demo-2026";

/** loginAs signs in with a one-click demo account and waits for the app shell. */
export async function loginAs(page: Page, featured: number) {
  await page.goto("/login");
  await page.getByTestId(`demo-${featured}`).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await expect(page.locator("#main")).toBeVisible();
}

/** settle waits until the page has loaded its data. */
export async function settle(page: Page) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await expect(page.locator('#main [role="status"]')).toHaveCount(0);
}

/** open navigates and waits for the data. */
export async function open(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator("#main")).toBeVisible();
  await settle(page);
}

/** expectAccessible fails on serious or critical WCAG 2.1 AA violations. */
export async function expectAccessible(page: Page, label = page.url()) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const bad = result.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  const report = bad.map((v) => `${v.id} (${v.impact}): ${v.help}\n    ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join("\n    ")}`);
  expect.soft(report, `axe violations on ${label}`).toEqual([]);
}
