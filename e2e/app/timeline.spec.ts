import { expect, test } from "@playwright/test";
import { it } from "../../src/i18n/it";
import { t } from "../../src/i18n/format";
import { PROJECT, pressUntil, quickCreate, requireAuth, unique } from "./helpers";

test.beforeEach(() => requireAuth());

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const italian = (isoDate: string) => isoDate.split("-").reverse().join("/");
const addDays = (isoDate: string, days: number) => {
  const [y, m, d] = isoDate.split("-").map(Number);
  return iso(new Date(y!, m! - 1, d! + days));
};

test("plan an issue on the timeline, drag its bar and see the new dates in the panel", async ({ page }) => {
  const title = unique("E2E timeline");
  const path = await quickCreate(page, title);
  const key = path.split("/").pop()!;

  // Day zoom: 36px per day. The new issue has no dates, so it sits in "Non pianificate".
  await page.goto(`/p/${PROJECT}?v=timeline&zoom=day&q=${encodeURIComponent(title)}`);
  await expect(page.getByText(it.timeline.unplanned)).toBeVisible();
  await page.getByRole("button", { name: t(it.timeline.plan, { key }) }).press("Enter");

  const today = iso(new Date());
  const bar = page.locator(`[data-testid="timeline-bar"][data-issue="${key}"]`);
  await expect(bar).toHaveAttribute("data-start", today);
  await expect(bar).toHaveAttribute("data-due", addDays(today, 5));

  // Drag the bar three days to the right.
  const box = (await bar.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 4 });
  await page.mouse.move(box.x + box.width / 2 + 108, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(bar).toHaveAttribute("data-start", addDays(today, 3));
  await expect(bar).toHaveAttribute("data-due", addDays(today, 8));
  // A drag must not open the detail panel.
  await expect(page).toHaveURL(new RegExp(`/p/${PROJECT}\?`));

  // Resize: pull the right edge two days further.
  const edge = bar.getByTestId("timeline-resize-end");
  const edgeBox = (await edge.boundingBox())!;
  await page.mouse.move(edgeBox.x + edgeBox.width / 2, edgeBox.y + edgeBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(edgeBox.x + edgeBox.width / 2 + 72, edgeBox.y + edgeBox.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(bar).toHaveAttribute("data-due", addDays(today, 10));

  // The panel shows the saved dates.
  await bar.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/issues/${key}$`));
  await expect(page.getByRole("button", { name: it.issue.fields.start_date })).toContainText(
    italian(addDays(today, 3)),
  );
  await expect(page.getByRole("button", { name: it.issue.fields.due_date })).toContainText(italian(addDays(today, 10)));
});

test("zoom with the keyboard and keep it in the URL", async ({ page }) => {
  await page.goto(`/p/${PROJECT}?v=timeline`);
  const timeline = page.getByTestId("timeline");
  await expect(timeline).toHaveAttribute("data-zoom", "week");
  await pressUntil(page, "-", () => expect(timeline).toHaveAttribute("data-zoom", "month", { timeout: 1_000 }));
  await expect(page).toHaveURL(/[?&]zoom=month/);
  await page.keyboard.press("+");
  await page.keyboard.press("+");
  await expect(timeline).toHaveAttribute("data-zoom", "day");
});
