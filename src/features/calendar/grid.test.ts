import { describe, expect, it } from "vitest";
import { dayOf, isoOf } from "@/features/timeline/geometry";
import { byDueDate, monthGrid, sameMonth, shiftMonth, stepCursor, weekOf } from "./grid";

const d = (iso: string) => dayOf(iso)!;

describe("weekOf", () => {
  it("starts on Monday", () => {
    expect(weekOf(d("2026-11-30")).map(isoOf)).toEqual([
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ]);
    // A Sunday belongs to the week that started six days earlier.
    expect(isoOf(weekOf(d("2026-11-29"))[0]!)).toBe("2026-11-23");
  });
});

describe("monthGrid", () => {
  it("covers November 2026 with whole weeks", () => {
    const grid = monthGrid(d("2026-11-15"));
    expect(grid).toHaveLength(6);
    expect(isoOf(grid[0]![0]!)).toBe("2026-10-26");
    expect(isoOf(grid.at(-1)![6]!)).toBe("2026-12-06");
    expect(grid.every((week) => week.length === 7)).toBe(true);
  });

  it("uses four rows for a February starting on Monday", () => {
    const grid = monthGrid(d("2027-02-10"));
    expect(grid).toHaveLength(4);
    expect(isoOf(grid[0]![0]!)).toBe("2027-02-01");
    expect(isoOf(grid[3]![6]!)).toBe("2027-02-28");
  });

  it("uses five rows for a typical month", () => {
    expect(monthGrid(d("2026-12-01"))).toHaveLength(5);
  });

  it("contains every day of the month exactly once", () => {
    const days = monthGrid(d("2026-03-29")).flat();
    expect(new Set(days).size).toBe(days.length);
    for (let day = d("2026-03-01"); day <= d("2026-03-31"); day++) expect(days).toContain(day);
  });
});

describe("navigation", () => {
  it("shifts by whole months across years", () => {
    expect(isoOf(shiftMonth(d("2026-11-30"), 1))).toBe("2026-12-01");
    expect(isoOf(shiftMonth(d("2026-12-31"), 1))).toBe("2027-01-01");
    expect(isoOf(shiftMonth(d("2026-01-15"), -1))).toBe("2025-12-01");
    expect(isoOf(shiftMonth(d("2026-03-31"), -1))).toBe("2026-02-01");
  });

  it("steps by month or by week", () => {
    expect(isoOf(stepCursor(d("2026-11-30"), "month", -1))).toBe("2026-10-01");
    expect(isoOf(stepCursor(d("2026-11-30"), "week", 1))).toBe("2026-12-07");
    expect(isoOf(stepCursor(d("2026-11-30"), "week", -1))).toBe("2026-11-23");
  });

  it("compares months", () => {
    expect(sameMonth(d("2026-11-01"), d("2026-11-30"))).toBe(true);
    expect(sameMonth(d("2026-11-30"), d("2026-12-01"))).toBe(false);
  });
});

describe("byDueDate", () => {
  it("groups by due date, ordered by number, skipping issues without one", () => {
    const map = byDueDate([
      { number: 3, due_date: "2026-11-30" },
      { number: 1, due_date: "2026-11-30" },
      { number: 2, due_date: null },
      { number: 4, due_date: "2026-12-01" },
    ]);
    expect([...map.keys()]).toEqual(["2026-11-30", "2026-12-01"]);
    expect(map.get("2026-11-30")!.map((i) => i.number)).toEqual([1, 3]);
  });
});
