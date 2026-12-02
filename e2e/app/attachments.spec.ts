import { expect, test } from "@playwright/test";
import { it } from "../../src/i18n/it";
import { quickCreate, requireAuth, unique } from "./helpers";

test.beforeEach(() => requireAuth());

/** A 2×2 red PNG. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEUlEQVR4nGP4z8DwnwGMgRQAH+4D/dJQfRoAAAAASUVORK5CYII=",
  "base64",
);

test("attach a PNG, see it in the list and open its preview", async ({ page }) => {
  await quickCreate(page, unique("E2E allegato"));

  await page.getByTestId("attachment-input").first().setInputFiles({
    name: "schema di prova.png",
    mimeType: "image/png",
    buffer: PNG,
  });

  const row = page.getByTestId("attachment-row").filter({ hasText: "schema di prova.png" });
  await expect(row).toBeVisible();
  await expect(row).toContainText("E2E Tester");

  await row.getByRole("button", { name: /Anteprima di schema di prova\.png/ }).click();
  const preview = page.getByTestId("attachment-preview");
  const image = preview.getByRole("img", { name: "schema di prova.png" });
  await expect(image).toBeVisible();
  // The picture really came from Storage through the signed URL.
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(2);
  await page.keyboard.press("Escape");
  await expect(preview).toBeHidden();

  // The stable app address redirects to a signed URL the browser can fetch.
  const href = await row.getByRole("link", { name: /Scarica schema di prova\.png/ }).getAttribute("href");
  const response = await page.request.get(href!.replace("?download=1", ""));
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("image/png");

  await page.getByRole("tab", { name: it.issue.tabs.activity }).click();
  await expect(page.getByText(/ha allegato schema di prova\.png/)).toBeVisible();

  await page.getByRole("tab", { name: it.issue.tabs.details }).click();
  await row.getByRole("button", { name: /Elimina schema di prova\.png/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: it.attachments.delete }).click();
  await expect(page.getByTestId("attachment-row")).toHaveCount(0);
});

test("a file attached while writing a comment is sent with it", async ({ page }) => {
  await quickCreate(page, unique("E2E allegato"));

  const editor = page.getByRole("textbox", { name: it.comments.editorLabel });
  await editor.click();
  await page.keyboard.type("Ecco il file");
  await page
    .getByTestId("comment-editor")
    .getByTestId("attachment-input")
    .setInputFiles({ name: "nota.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByTestId("comment-editor").getByTestId("attachment-chip")).toContainText("nota.png");
  await page.getByRole("button", { name: it.comments.send }).click();

  const comment = page.getByTestId("comment").last();
  await expect(comment).toContainText("Ecco il file");
  await expect(comment.getByTestId("attachment-chip")).toContainText("nota.png");
  await expect(page.getByTestId("attachment-row").filter({ hasText: "nota.png" })).toContainText(
    it.attachments.fromComment,
  );
});
