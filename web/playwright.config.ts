import fs from "node:fs";
import { defineConfig, devices } from "@playwright/test";

// Runs against a running stack (API on :8080 behind the Next dev/prod server on :3000)
// seeded with `go run ./cmd/seed` and DEMO_MODE=true. Set BASE_URL to test a deployment.
// CHROME_PATH lets a local run use an installed Chromium-based browser.
const exe = process.env.CHROME_PATH;

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: process.env.BASE_URL || "http://localhost:3000",
    locale: "de-DE",
    timezoneId: "Europe/Berlin",
    trace: "off",
    launchOptions: exe && fs.existsSync(exe) ? { executablePath: exe } : {},
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } }, testIgnore: /mobile\.spec\.ts/ },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /mobile\.spec\.ts/ },
  ],
});
