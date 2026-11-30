import { expect, test, type Locator, type Page } from "@playwright/test";
import { it } from "../../src/i18n/it";
import { PROJECT, quickCreate, requireAuth, unique } from "./helpers";

test.beforeEach(() => requireAuth());

const column = (page: Page, name: string) => page.locator(`[data-testid="board-column"][data-column="${name}"]`);

/** dnd-kit needs real pointer movement: press, move in steps, release. */
async function dragTo(page: Page, source: Locator, target: Locator) {
  const from = (await source.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + 16);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + 24, { steps: 3 });
  await page.mouse.move(to.x + to.width / 2, to.y + Math.min(to.height / 2, 120), { steps: 12 });
  await page.mouse.up();
}

test("move a card from To Do to In Progress and see the status in the panel", async ({ page }) => {
  const title = unique("E2E kanban");
  const path = await quickCreate(page, title);
  const key = path.split("/").pop()!;

  await page.goto(`/p/${PROJECT}?v=board&q=${encodeURIComponent(title)}`);
  const card = page.locator(`[data-testid="board-card"][data-issue="${key}"]`);
  await expect(column(page, "To Do").locator(card)).toBeVisible();

  await dragTo(page, card, column(page, "In Progress"));
  await expect(column(page, "In Progress").locator(card)).toBeVisible();
  await expect(column(page, "To Do").locator(card)).toHaveCount(0);
  // A drag must not open the detail panel.
  await expect(page).toHaveURL(new RegExp(`/p/${PROJECT}\?`));

  // Keyboard: Alt+→ moves the focused card to the next column.
  await card.focus();
  await page.keyboard.press("Alt+ArrowRight");
  await expect(column(page, "Review").locator(card)).toBeVisible();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect(column(page, "In Progress").locator(card)).toBeVisible();

  await card.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/issues/${key}$`));
  await expect(page.getByRole("combobox", { name: it.issue.fields.status })).toContainText("In Progress");
  await page.getByRole("tab", { name: it.issue.tabs.activity }).click();
  await expect(page.getByText(/ha cambiato Stato da To Do a In Progress/)).toBeVisible();
});

test("grouping by priority changes the priority when a card moves", async ({ page }) => {
  const title = unique("E2E priorità");
  const path = await quickCreate(page, title);
  const key = path.split("/").pop()!;

  await page.goto(`/p/${PROJECT}?v=board&by=priority&q=${encodeURIComponent(title)}`);
  const card = page.locator(`[data-testid="board-card"][data-issue="${key}"]`);
  await expect(column(page, it.issue.priorities.medium).locator(card)).toBeVisible();
  await card.focus();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect(column(page, it.issue.priorities.high).locator(card)).toBeVisible();

  await card.press("Enter");
  await expect(page.getByRole("combobox", { name: it.issue.fields.priority })).toContainText(it.issue.priorities.high);
});
