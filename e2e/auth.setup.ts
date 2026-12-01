import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { AUTH_FILE, AUTH_FILE_2 } from "../playwright.config";

/**
 * Runs before the e2e/app specs when E2E_AUTH_BYPASS=1 (ADR-007): signs in the
 * test user through the test-only route and saves the session. Create the user
 * first with `pnpm e2e:user`.
 */
test("sign in through the test-only route", async ({ page }) => {
  const response = await page.goto("/api/e2e/login");
  expect(response?.status(), await response?.text()).toBe(200);
  await expect(page).not.toHaveURL(/\/login|\/unauthorized|\/api\/e2e/);
  mkdirSync(path.dirname(AUTH_FILE), { recursive: true });
  await page.context().storageState({ path: AUTH_FILE });
});

test("sign in the second user (colleague)", async ({ page }) => {
  test.skip(!process.env.E2E_USER2_EMAIL, "E2E_USER2_EMAIL is not set");
  const response = await page.goto("/api/e2e/login?as=2");
  expect(response?.status(), await response?.text()).toBe(200);
  await expect(page).not.toHaveURL(/\/login|\/unauthorized|\/api\/e2e/);
  mkdirSync(path.dirname(AUTH_FILE_2), { recursive: true });
  await page.context().storageState({ path: AUTH_FILE_2 });
});
