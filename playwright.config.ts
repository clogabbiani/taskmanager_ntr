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
/** Session of the second test user (a colleague), saved only when E2E_USER2_EMAIL is set. */
export const AUTH_FILE_2 = "e2e/.auth/user2.json";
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
  reporter: ci ? [["list"], ["github"], ["html", { open: "never" }]] : "list",
  // CI runs against a compiled build (ADR-007): a test that needs more than a
  // minute is stuck, and a stuck suite must end well before the job's limit.
  timeout: ci ? 60_000 : 30_000,
  globalTimeout: ci ? 6 * 60_000 : 0,
  maxFailures: ci ? 4 : 0,
  expect: { timeout: ci ? 10_000 : 5_000 },
  use: {
    baseURL,
    trace: "retain-on-failure",
    locale: "it-IT",
    timezoneId: "Europe/Rome",
    // Each step fails on its own, naming the element or the URL it waited for.
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [
    { name: "public", testMatch: /smoke\.spec\.ts/, use: { ...devices["Desktop Chrome"] } },
    {
      name: "login",
      testMatch: /login\.setup\.ts/,
      use: { ...devices["Desktop Chrome"], channel: "chrome", headless: false },
      timeout: 300_000,
    },
    ...(bypass ? [{ name: "auth", testMatch: /auth\.setup\.ts/, use: { ...devices["Desktop Chrome"] } }] : []),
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
