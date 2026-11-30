import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;

/**
 * Signed-in browser state for the e2e/app specs. Saved either by
 * `pnpm test:e2e:login` (Google login by hand, against a real project) or by
 * the `auth` project below when the test-only sign-in is enabled (ADR-007).
 */
export const AUTH_FILE = "e2e/.auth/user.json";
const hasAuth = existsSync(AUTH_FILE);

/** Test-only sign-in (local or CI Supabase stack): no Google, no saved session needed. */
const bypass = process.env.E2E_AUTH_BYPASS === "1";
const ci = !!process.env.CI;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  reporter: ci ? [["github"], ["html", { open: "never" }]] : "list",
  // The dev server compiles each route on first use: be patient on cold CI runners.
  timeout: ci ? 120_000 : 30_000,
  expect: { timeout: ci ? 20_000 : 5_000 },
  use: { baseURL, trace: "retain-on-failure", locale: "it-IT", timezoneId: "Europe/Rome" },
  projects: [
    { name: "public", testMatch: /smoke\.spec\.ts/, use: { ...devices["Desktop Chrome"] } },
    {
      name: "login",
      testMatch: /login\.setup\.ts/,
      use: { ...devices["Desktop Chrome"], channel: "chrome", headless: false },
      timeout: 300_000,
    },
    ...(bypass
      ? [{ name: "auth", testMatch: /auth\.setup\.ts/, use: { ...devices["Desktop Chrome"] }, timeout: 300_000 }]
      : []),
    {
      name: "app",
      testMatch: /app[\\/].*\.spec\.ts/,
      dependencies: bypass ? ["auth"] : [],
      use: { ...devices["Desktop Chrome"], storageState: bypass || hasAuth ? AUTH_FILE : undefined },
    },
  ],
  // With E2E_BASE_URL set (e.g. a Vercel preview) no local server is started.
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: `pnpm exec next dev --port ${PORT}`,
        url: `${baseURL}/login`,
        reuseExistingServer: !ci,
        timeout: 180_000,
        env: {
          NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://example.supabase.co",
          NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "e2e-placeholder",
          // The sign-in route is compiled only with both variables (next.config.ts).
          ...(bypass ? { NODE_ENV: "test", E2E_AUTH_BYPASS: "1" } : {}),
        },
      },
});
