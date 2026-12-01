import { expect, test } from "@playwright/test";
import { it } from "../../src/i18n/it";
import { t } from "../../src/i18n/format";
import { PROJECT, requireAuth, unique } from "./helpers";

test.beforeEach(() => requireAuth());

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const italian = (isoDate: string) => isoDate.split("-").reverse().join("/");

test("create an issue from a calendar day and move its due date", async ({ page }) => {
  const title = unique("E2E calendario");
  const now = new Date();
  // Two days in the middle of the current month: both are always on screen.
  const first = iso(new Date(now.getFullYear(), now.getMonth(), 10));
  const second = iso(new Date(now.getFullYear(), now.getMonth(), 12));

  await page.goto(`/p/${PROJECT}?v=calendar`);
  await page.getByRole("button", { name: t(it.calendar.create, { date: italian(first) }) }).click();
  const dialog = page.getByRole("dialog", { name: it.calendar.createTitle });
  await dialog.getByLabel(it.quickCreate.titleLabel).fill(title);
  await dialog.getByRole("button", { name: it.quickCreate.submit }).click();

  const day = (date: string) => page.locator(`[data-testid="calendar-day"][data-date="${date}"]`);
  const chip = page.getByTestId("calendar-chip").filter({ hasText: title });
  await expect(day(first).locator(chip)).toBeVisible();

  // Drag the chip two days later.
  const from = (await chip.boundingBox())!;
  const centre = async () => {
    const box = (await day(second).boundingBox())!;
    return [box.x + box.width / 2, box.y + box.height / 2] as const;
  };
  await page.mouse.move(from.x + 20, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 32, from.y + from.height / 2 + 4, { steps: 3 });
  await page.mouse.move(...(await centre()), { steps: 12 });
  // The grid can scroll while dragging near its edge: aim again at where the day is now.
  await page.mouse.move(...(await centre()), { steps: 3 });
  await page.mouse.up();
  await expect(day(second).locator(chip)).toBeVisible();

  await chip.press("Enter");
  // Exact name: the calendar chips behind the panel mention the due date too.
  await expect(page.getByRole("button", { name: it.issue.fields.due_date, exact: true })).toContainText(
    italian(second),
  );
});
