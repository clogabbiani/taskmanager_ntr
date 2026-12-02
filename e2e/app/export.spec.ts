import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { it } from "../../src/i18n/it";
import { PROJECT, requireAuth } from "./helpers";

test.beforeEach(() => requireAuth());

test("export the issues of a project as CSV and everything as JSON", async ({ page }) => {
  await page.goto("/settings/data");
  await expect(page.getByRole("heading", { name: it.data.exportCsv })).toBeVisible();

  // CSV of the project the specs work in.
  await page.getByRole("combobox", { name: it.data.project }).click();
  await page.getByRole("option", { name: new RegExp(`^${PROJECT}`) }).click();
  const csvDownload = page.waitForEvent("download");
  await page.getByRole("link", { name: it.data.exportCsv }).click();
  const csvFile = await csvDownload;
  expect(csvFile.suggestedFilename()).toMatch(new RegExp(`^taskme-${PROJECT}-\\d{4}-\\d{2}-\\d{2}\\.csv$`));
  const csv = readFileSync(await csvFile.path(), "utf8");
  const lines = csv.slice(1).split("\r\n");
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  expect(lines[0]).toContain(`${it.data.csv.key};${it.data.csv.title};${it.data.csv.type}`);
  expect(lines.length).toBeGreaterThan(10);
  expect(lines.some((line) => line.startsWith(`${PROJECT}-1;`))).toBe(true);

  // Everything the user can read, as JSON.
  const jsonDownload = page.waitForEvent("download");
  await page.getByRole("link", { name: it.data.exportAll }).click();
  const jsonFile = await jsonDownload;
  expect(jsonFile.suggestedFilename()).toMatch(/^taskme-\d{4}-\d{2}-\d{2}\.json$/);
  const data = JSON.parse(readFileSync(await jsonFile.path(), "utf8")) as Record<string, unknown[]> & {
    scope: string;
  };
  expect(data.scope).toBe("user");
  expect(data.projects.some((p) => (p as { key: string }).key === PROJECT)).toBe(true);
  expect(data.issues.length).toBeGreaterThan(10);
  expect(data.statuses.length).toBeGreaterThanOrEqual(4);
  // Personal and administrative tables are in the weekly backup only.
  expect(data.allowed_signins).toBeUndefined();
  expect(data.notification_prefs).toBeUndefined();
});

test("the job routes refuse a call without the secret", async ({ request }) => {
  for (const path of ["/api/cron/email", "/api/cron/daily", "/api/cron/daily/winter"]) {
    const anonymous = await request.get(path, { maxRedirects: 0 });
    expect(anonymous.status(), path).toBe(401);
    const wrong = await request.get(path, {
      maxRedirects: 0,
      headers: { Authorization: "Bearer not-the-secret-1234567890" },
    });
    expect(wrong.status(), path).toBe(401);
  }
});
