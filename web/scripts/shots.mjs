// Screenshot review: logs in as a demo role and captures pages at phone and desktop size.
// usage: node scripts/shots.mjs <role-number> <outdir> <path> [path...]
import { chromium } from "@playwright/test";
import fs from "node:fs";

const [featured, outDir, ...paths] = process.argv.slice(2);
const BASE = process.env.BASE_URL || "http://localhost:3000";
const exe = process.env.CHROME_PATH || "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser";
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ executablePath: fs.existsSync(exe) ? exe : undefined });
for (const [name, vp] of [
  ["desktop", { width: 1440, height: 900 }],
  ["mobile", { width: 390, height: 844 }],
]) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, locale: "de-DE", timezoneId: "Europe/Berlin" });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  if (featured !== "0") {
    await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
    await page.getByTestId(`demo-${featured}`).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 });
  }
  for (const p of paths) {
    await page.goto(BASE + p, { waitUntil: "domcontentloaded" });
    await page.locator("#main, main").first().waitFor({ timeout: 60000 }).catch(() => {});
    await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
    await page.waitForFunction(() => !document.querySelector('#main [role="status"]'), null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(500);
    const file = `${outDir}/${name}${p.replaceAll("/", "_") || "_root"}.png`;
    await page.screenshot({ path: file, fullPage: true });
    console.log(file);
  }
  if (errors.length) console.log(`[${name}] console errors:\n  ` + [...new Set(errors)].join("\n  "));
  await ctx.close();
}
await browser.close();
