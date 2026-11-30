import { expect, test } from "@playwright/test";
import { it } from "../../src/i18n/it";
import { requireAuth } from "./helpers";

test.beforeEach(() => requireAuth());

test("I miei task opens from the sidebar and from its old address", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: new RegExp(`^${it.nav.myTasks}`) }).click();
  await expect(page).toHaveURL(/\/me$/);
  await expect(page.getByRole("heading", { name: it.myTasks.title })).toBeVisible();
  await expect(page.getByRole("switch", { name: it.myTasks.reviewAsDone })).not.toBeChecked();

  await page.goto("/my-tasks");
  await expect(page).toHaveURL(/\/me$/);
});
