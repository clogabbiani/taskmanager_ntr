import { existsSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { AUTH_FILE_2 } from "../../playwright.config";
import { it } from "../../src/i18n/it";
import { quickCreate, requireAuth, unique } from "./helpers";

test.beforeEach(() => requireAuth());

/** Display name of the second test user (scripts/e2e-user.ts). */
const COLLEAGUE = "E2E Collega";

test("a mention reaches the colleague: counter at 1, the notification opens the issue", async ({ page, browser }) => {
  test.skip(!existsSync(AUTH_FILE_2), "No second user: set E2E_USER2_EMAIL and run `pnpm e2e:user`.");

  // The colleague is already looking at the app, with nothing to read.
  const context = await browser.newContext({ storageState: AUTH_FILE_2, locale: "it-IT" });
  const colleague = await context.newPage();
  await colleague.goto("/notifications");
  await expect(colleague.getByRole("heading", { name: it.notifications.title })).toBeVisible();
  const markAll = colleague.getByRole("button", { name: it.notifications.markAll });
  if (await markAll.isEnabled()) await markAll.click();
  await expect(colleague.getByTestId("notification-badge")).toBeHidden();

  // A mentions B in a comment.
  const title = unique("E2E notifica");
  const issuePath = await quickCreate(page, title);
  const key = issuePath.split("/").pop()!;
  const editor = page.getByRole("textbox", { name: it.comments.editorLabel });
  await editor.click();
  await page.keyboard.type("Senti @Collega");
  await expect(page.getByTestId("mention-list").getByRole("option", { name: new RegExp(COLLEAGUE) })).toBeVisible();
  await page.keyboard.press("Enter");
  await page.keyboard.type("che ne pensi?");
  await page.keyboard.press("Control+Enter");
  await expect(page.getByTestId("comment").last().locator("[data-mention]")).toHaveText(`@${COLLEAGUE}`);

  // B sees the counter move without reloading (Realtime), then opens the notification.
  const badge = colleague.getByTestId("notification-badge");
  await expect(badge).toHaveText("1");
  await colleague.getByRole("button", { name: /Notifiche, 1 non lett/ }).click();
  const notification = colleague.getByTestId("notification").first();
  await expect(notification).toContainText(`E2E Tester ti ha menzionato in ${key}`);
  await expect(notification).toContainText(title);
  await notification.click();

  await expect(colleague).toHaveURL(new RegExp(`${issuePath}$`));
  await expect(colleague.getByRole("textbox", { name: it.issue.fields.title })).toHaveValue(title);
  await expect(badge).toBeHidden();

  // Read, but still in the full list; only one notification for the comment (the mention).
  await colleague.goto("/notifications");
  const row = colleague.getByTestId("notification").filter({ hasText: key });
  await expect(row).toHaveCount(1);
  await expect(row).toHaveAttribute("data-unread", "false");

  await context.close();
});

test("follow and unfollow an issue from its menu", async ({ page }) => {
  await quickCreate(page, unique("E2E segui"));

  // Who creates an issue follows it.
  await page.getByRole("button", { name: it.issue.menu }).click();
  await page.getByRole("menuitem", { name: it.notifications.unfollow }).click();
  await expect(page.getByText(it.notifications.unfollowed)).toBeVisible();

  await page.getByRole("button", { name: it.issue.menu }).click();
  await page.getByRole("menuitem", { name: it.notifications.follow, exact: true }).click();
  await expect(page.getByText(it.notifications.followed)).toBeVisible();
});

test("email preferences: hidden while emails are off, saved when they are on", async ({ page }) => {
  await page.goto("/settings/profile");
  await expect(page.getByRole("heading", { name: it.settings.profile.notifications })).toBeVisible();
  if (process.env.EMAIL_ENABLED !== "true") {
    // Default (emails postponed to Phase 2): no switches, one line saying so.
    await expect(page.getByText(it.settings.profile.emailLater)).toBeVisible();
    await expect(page.getByRole("switch")).toHaveCount(0);
    await expect(page.getByText(it.settings.profile.digest)).toHaveCount(0);
    return;
  }
  const toggle = page.getByRole("switch", { name: it.settings.profile.emailOnComment });
  const before = await toggle.getAttribute("aria-checked");
  await toggle.click();
  await expect(page.getByText(it.settings.profile.prefsSaved)).toBeVisible();
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-checked", before === "true" ? "false" : "true");
  // Back to how it was.
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", before!);
});
