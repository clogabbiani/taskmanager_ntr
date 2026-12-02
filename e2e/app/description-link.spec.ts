import { expect, test } from "@playwright/test";
import { it } from "../../src/i18n/it";
import { quickCreate, requireAuth, unique } from "./helpers";

test.beforeEach(() => requireAuth());

test("add a link to the description from the popover, without browser prompts", async ({ page }) => {
  page.on("dialog", () => {
    throw new Error("The link editor must not use a browser dialog");
  });
  await quickCreate(page, unique("E2E link"));

  await page.getByRole("button", { name: it.issue.descriptionEmpty }).click();
  const editor = page.getByRole("textbox", { name: it.issue.fields.description });
  await expect(editor).toBeFocused();
  // The comment editor below has the same toolbar: use the one of the description.
  await page
    .getByRole("toolbar", { name: it.issue.fields.description })
    .getByRole("button", { name: it.issue.toolbar.link, exact: true })
    .click();

  await page.getByLabel(it.issue.toolbar.linkUrl).fill("javascript:alert(1)");
  await page.getByRole("button", { name: it.issue.toolbar.linkApply }).click();
  await expect(page.getByText(it.issue.toolbar.linkInvalid)).toBeVisible();

  await page.getByLabel(it.issue.toolbar.linkUrl).fill("example.org/specifica");
  // "Testo" is also the label of the text filter of the table behind the panel.
  await page.getByPlaceholder(it.issue.toolbar.linkTextPlaceholder).fill("Specifica");
  await page.getByRole("button", { name: it.issue.toolbar.linkApply }).click();
  await page.getByRole("button", { name: it.issue.save, exact: true }).click();

  const link = page.getByRole("link", { name: "Specifica" });
  await expect(link).toHaveAttribute("href", "https://example.org/specifica");
});
