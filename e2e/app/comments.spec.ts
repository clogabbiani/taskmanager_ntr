import { expect, test } from "@playwright/test";
import { it } from "../../src/i18n/it";
import { quickCreate, requireAuth, unique } from "./helpers";

test.beforeEach(() => requireAuth());

/** A colleague every seeded workspace has (scripts/lib/seed-plan.ts). */
const COLLEAGUE = "Edoardo Salamone";

test("write a comment with a mention and see the chip", async ({ page }) => {
  await quickCreate(page, unique("E2E commento"));

  const editor = page.getByRole("textbox", { name: it.comments.editorLabel });
  await editor.click();
  await page.keyboard.type("Ciao @Edo");

  const list = page.getByTestId("mention-list");
  await expect(list).toBeVisible();
  await expect(list.getByRole("option", { name: new RegExp(COLLEAGUE) })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(list).toBeHidden();
  await expect(editor.locator("[data-mention]")).toHaveText(`@${COLLEAGUE}`);

  await page.keyboard.type("puoi guardare?");
  await page.keyboard.press("Control+Enter");

  const comment = page.getByTestId("comment").last();
  await expect(comment).toContainText("puoi guardare?");
  await expect(comment.locator("[data-mention]")).toHaveText(`@${COLLEAGUE}`);
  // The editor is ready for the next comment.
  await expect(editor).toHaveText("");

  // Stored as Markdown, rendered as a chip again after a reload.
  await page.reload();
  await expect(page.getByTestId("comment").last().locator("[data-mention]")).toHaveText(`@${COLLEAGUE}`);

  await page.getByRole("tab", { name: it.issue.tabs.activity }).click();
  await expect(page.getByText(/ha commentato/)).toBeVisible();
});

test("edit and delete a comment", async ({ page }) => {
  await quickCreate(page, unique("E2E commento"));

  const editor = page.getByRole("textbox", { name: it.comments.editorLabel });
  await editor.click();
  await page.keyboard.type("Prima versione");
  await page.getByRole("button", { name: it.comments.send }).click();
  const comment = page.getByTestId("comment").last();
  await expect(comment).toContainText("Prima versione");

  await comment.getByRole("button", { name: /Azioni sul commento/ }).click();
  await page.getByRole("menuitem", { name: it.comments.edit }).click();
  const editing = page.getByRole("textbox", { name: it.comments.editLabel });
  await editing.click();
  await page.keyboard.press("Control+A");
  await page.keyboard.type("Seconda versione");
  await page.keyboard.press("Control+Enter");
  await expect(comment).toContainText("Seconda versione");
  await expect(comment).toContainText(it.comments.edited);

  await comment.getByRole("button", { name: /Azioni sul commento/ }).click();
  await page.getByRole("menuitem", { name: it.comments.delete }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: it.comments.delete }).click();
  await expect(page.getByTestId("comment")).toHaveCount(0);
  await expect(page.getByText(it.comments.empty)).toBeVisible();
});
