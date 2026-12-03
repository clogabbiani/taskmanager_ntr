import { expect, test } from "@playwright/test";
import { it } from "../../src/i18n/it";
import { requireAuth } from "./helpers";

test.beforeEach(() => requireAuth());

test("the welcome banner leads to the quick guide and does not come back", async ({ page }) => {
  await page.goto("/me");
  const banner = page.getByRole("status").filter({ hasText: it.help.welcome.title });
  await expect(banner).toBeVisible();

  await banner.getByRole("link", { name: it.help.welcome.link }).click();
  await expect(page).toHaveURL(/\/help$/);
  await expect(page.getByRole("heading", { level: 1, name: it.help.title })).toBeVisible();
  await expect(banner).toHaveCount(0);

  // Every section of the guide is on the one page.
  for (const section of [...it.help.sections, it.help.shortcuts, it.help.roles, it.help.jira]) {
    await expect(page.getByRole("heading", { level: 2, name: section.title, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("row")).toHaveCount(it.help.shortcuts.rows.length + it.help.roles.rows.length + 2);

  await page.goto("/me");
  await expect(page.getByRole("heading", { name: it.myTasks.title })).toBeVisible();
  await expect(banner).toHaveCount(0);
});

test("the banner can be dismissed and the guide opens from the account menu", async ({ page }) => {
  await page.goto("/me");
  const banner = page.getByRole("status").filter({ hasText: it.help.welcome.title });
  await banner.getByRole("button", { name: it.help.welcome.dismiss }).click();
  await expect(banner).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: it.myTasks.title })).toBeVisible();
  await expect(banner).toHaveCount(0);

  await page.getByRole("button", { name: it.userMenu.label }).click();
  await page.getByRole("menuitem", { name: it.help.menuLink }).click();
  await expect(page).toHaveURL(/\/help$/);
  await expect(page.getByRole("heading", { level: 1, name: it.help.title })).toBeVisible();
});
