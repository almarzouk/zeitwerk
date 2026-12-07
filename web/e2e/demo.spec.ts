import { expect, test } from "@playwright/test";
import { ROLE, loginAs, open } from "./helpers";

test("Demo-Hinweis steht über jeder Seite", async ({ page }) => {
  await loginAs(page, ROLE.employee);
  await expect(page.getByRole("note").filter({ hasText: "Demo-Umgebung" })).toBeVisible();
});

test("Speichern in der Demo wird abgelehnt und erklärt", async ({ page }) => {
  await loginAs(page, ROLE.admin);
  await open(page, "/firma");
  const name = page.getByLabel("Name");
  await name.fill("Geänderter Name GmbH");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText(/schreibgeschützt/).first()).toBeVisible();
  await open(page, "/firma");
  await expect(page.getByLabel("Name")).not.toHaveValue("Geänderter Name GmbH");
});

test("die API blockiert Schreibzugriffe der Demo mit RFC-9457-Fehler", async ({ page }) => {
  await loginAs(page, ROLE.hr);
  const res = await page.request.post("/api/v1/departments", {
    data: { name: "Neu", costCenter: "1" },
    headers: { "X-ZeitWerk-Client": "web" },
  });
  expect(res.status()).toBe(403);
  expect(res.headers()["content-type"]).toContain("application/problem+json");
  expect((await res.json()).code).toBe("demo.read_only");
});
