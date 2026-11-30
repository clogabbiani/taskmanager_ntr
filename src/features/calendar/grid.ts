/**
 * Calendar grid (CLAUDE.md §5.2): weeks start on Monday. Days are UTC day
 * numbers, as in the timeline geometry (no time zone arithmetic).
 */
import type { IssueRow } from "@/features/issues/model";
import { dayOf, partsOf, startOfMonth, startOfWeek } from "@/features/timeline/geometry";

export const CALENDAR_MODES = ["month", "week"] as const;
export type CalendarMode = (typeof CALENDAR_MODES)[number];

const MS_PER_DAY = 86_400_000;
const firstOf = (year: number, month: number) => Math.round(Date.UTC(year, month, 1) / MS_PER_DAY);

/** The seven days of the week containing `day`, Monday first. */
export function weekOf(day: number): number[] {
  const monday = startOfWeek(day);
  return Array.from({ length: 7 }, (_, i) => monday + i);
}

/** Whole weeks covering the month of `day` (4 to 6 rows of 7 days). */
export function monthGrid(day: number): number[][] {
  const { year, month } = partsOf(day);
  const first = firstOf(year, month);
  const last = firstOf(year, month + 1) - 1;
  const weeks: number[][] = [];
  for (let monday = startOfWeek(first); monday <= last; monday += 7) weeks.push(weekOf(monday));
  return weeks;
}

/** First day of the month `delta` months away. */
export function shiftMonth(day: number, delta: number): number {
  const { year, month } = partsOf(day);
  return firstOf(year, month + delta);
}

/** Moves the cursor one step: a month (to its first day) or a week. */
export function stepCursor(day: number, mode: CalendarMode, direction: 1 | -1): number {
  return mode === "month" ? shiftMonth(day, direction) : day + 7 * direction;
}

export const sameMonth = (a: number, b: number) => startOfMonth(a) === startOfMonth(b);

/** Issues by due date ("yyyy-MM-dd"), each day ordered by issue number. */
export function byDueDate<T extends Pick<IssueRow, "due_date" | "number">>(issues: readonly T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const issue of issues) {
    if (!issue.due_date || dayOf(issue.due_date) === null) continue;
    map.set(issue.due_date, [...(map.get(issue.due_date) ?? []), issue]);
  }
  for (const list of map.values()) list.sort((a, b) => a.number - b.number);
  return map;
}
