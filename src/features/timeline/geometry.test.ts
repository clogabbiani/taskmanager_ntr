import { describe, expect, it } from "vitest";
import {
  applyDrag,
  barRect,
  dayOf,
  dayToX,
  dropDates,
  headerTicks,
  isoOf,
  isZoom,
  localDay,
  PX_PER_DAY,
  rangeWidth,
  scrollToDay,
  snapDays,
  startOfMonth,
  startOfQuarter,
  startOfWeek,
  timelineRange,
  visibleDays,
  weekendDays,
  xToDay,
  zoomStep,
} from "./geometry";

const d = (iso: string) => dayOf(iso)!;

describe("day numbers", () => {
  it("round-trips ISO dates", () => {
    for (const iso of ["1970-01-01", "2024-02-29", "2026-03-29", "2026-10-25", "2026-12-31"]) {
      expect(isoOf(d(iso))).toBe(iso);
    }
    expect(d("1970-01-02")).toBe(1);
  });

  it("is not affected by daylight saving changes", () => {
    // Europe/Rome switches on 2026-03-29 and 2026-10-25: consecutive days stay 1 apart.
    expect(d("2026-03-30") - d("2026-03-28")).toBe(2);
    expect(d("2026-10-26") - d("2026-10-24")).toBe(2);
  });

  it("rejects malformed values", () => {
    expect(dayOf(null)).toBeNull();
    expect(dayOf("")).toBeNull();
    expect(dayOf("30/11/2026")).toBeNull();
  });

  it("reads the local calendar date", () => {
    expect(isoOf(localDay(new Date(2026, 10, 30, 23, 59)))).toBe("2026-11-30");
    expect(isoOf(localDay(new Date(2026, 10, 30, 0, 1)))).toBe("2026-11-30");
  });
});

describe("date ↔ x", () => {
  const origin = d("2026-11-02");

  it("maps a day to its left edge", () => {
    expect(dayToX(origin, origin, 36)).toBe(0);
    expect(dayToX(d("2026-11-05"), origin, 36)).toBe(108);
    expect(dayToX(d("2026-11-01"), origin, 14)).toBe(-14);
  });

  it("maps an x to the day under it", () => {
    expect(isoOf(xToDay(0, origin, 36))).toBe("2026-11-02");
    expect(isoOf(xToDay(35.9, origin, 36))).toBe("2026-11-02");
    expect(isoOf(xToDay(36, origin, 36))).toBe("2026-11-03");
    expect(isoOf(xToDay(-1, origin, 36))).toBe("2026-11-01");
  });

  it("round-trips at every zoom", () => {
    for (const px of Object.values(PX_PER_DAY)) {
      for (const iso of ["2026-01-01", "2026-11-30", "2027-02-28"]) {
        expect(xToDay(dayToX(d(iso), origin, px), origin, px)).toBe(d(iso));
      }
    }
  });

  it("snaps a pixel movement to whole days", () => {
    expect(snapDays(0, 36)).toBe(0);
    expect(snapDays(17, 36)).toBe(0);
    expect(snapDays(-17, 36)).toBe(0);
    expect(Object.is(snapDays(-17, 36), -0)).toBe(false);
    expect(snapDays(19, 36)).toBe(1);
    expect(snapDays(-19, 36)).toBe(-1);
    expect(snapDays(100, 14)).toBe(7);
    expect(snapDays(3, 2)).toBe(2);
  });

  it("draws a bar over start and due inclusive", () => {
    expect(barRect(d("2026-11-03"), d("2026-11-05"), origin, 36)).toEqual({ x: 36, width: 108 });
    expect(barRect(d("2026-11-03"), d("2026-11-03"), origin, 36)).toEqual({ x: 36, width: 36 });
    expect(barRect(d("2026-11-05"), d("2026-11-03"), origin, 36).width).toBe(36);
  });
});

describe("range", () => {
  const today = d("2026-11-30");

  it("covers every date and today, padded and aligned to weeks", () => {
    const r = timelineRange([d("2026-11-10"), d("2026-12-20")], today, "week");
    expect(r.start).toBeLessThanOrEqual(d("2026-11-10") - 28);
    expect(r.end).toBeGreaterThanOrEqual(d("2026-12-20") + 28);
    expect(startOfWeek(r.start)).toBe(r.start);
    expect(startOfWeek(r.end + 1)).toBe(r.end + 1);
    expect((r.end - r.start + 1) % 7).toBe(0);
  });

  it("is built around today without issues", () => {
    const r = timelineRange([], today, "day");
    expect(r.start).toBeLessThan(today);
    expect(r.end).toBeGreaterThan(today);
  });

  it("aligns to whole months and quarters", () => {
    const m = timelineRange([d("2026-02-10")], today, "month");
    expect(startOfMonth(m.start)).toBe(m.start);
    expect(startOfMonth(m.end + 1)).toBe(m.end + 1);
    const q = timelineRange([d("2026-02-10")], today, "quarter");
    expect(startOfQuarter(q.start)).toBe(q.start);
    expect(startOfQuarter(q.end + 1)).toBe(q.end + 1);
  });

  it("includes today even when every issue is in the past", () => {
    const r = timelineRange([d("2025-01-10"), d("2025-02-10")], today, "week");
    expect(r.end).toBeGreaterThan(today);
  });

  it("has a width proportional to the zoom", () => {
    const r = { start: 0, end: 9 };
    expect(rangeWidth(r, 36)).toBe(360);
    expect(rangeWidth(r, 2)).toBe(20);
  });

  it("computes the visible days of a scrolled viewport", () => {
    const r = { start: 100, end: 199 };
    expect(visibleDays(0, 360, r, 36)).toEqual({ start: 100, end: 110 });
    expect(visibleDays(720, 360, r, 36)).toEqual({ start: 120, end: 130 });
    expect(visibleDays(720, 360, r, 36, 72)).toEqual({ start: 118, end: 132 });
    expect(visibleDays(3500, 360, r, 36)).toEqual({ start: 197, end: 199 });
  });

  it("centres a day in the viewport", () => {
    const r = { start: 100, end: 199 };
    expect(scrollToDay(150, r, 10, 200)).toBe(405);
    expect(scrollToDay(100, r, 10, 200)).toBe(0);
  });
});

describe("header", () => {
  it("splits a range into months over days", () => {
    const range = { start: d("2026-11-28"), end: d("2026-12-03") };
    const { major, minor } = headerTicks("day", range);
    expect(minor).toHaveLength(6);
    expect(major.map((t) => [isoOf(t.start), t.days])).toEqual([
      ["2026-11-28", 3],
      ["2026-12-01", 3],
    ]);
  });

  it("uses weeks starting on Monday", () => {
    const { minor } = headerTicks("week", { start: d("2026-11-02"), end: d("2026-11-22") });
    expect(minor.map((t) => isoOf(t.start))).toEqual(["2026-11-02", "2026-11-09", "2026-11-16"]);
    expect(minor.every((t) => t.days === 7)).toBe(true);
  });

  it("uses years over months and quarters", () => {
    const range = { start: d("2026-10-01"), end: d("2027-03-31") };
    expect(headerTicks("month", range).minor).toHaveLength(6);
    expect(headerTicks("month", range).major.map((t) => t.days)).toEqual([92, 90]);
    expect(headerTicks("quarter", range).minor.map((t) => isoOf(t.start))).toEqual(["2026-10-01", "2027-01-01"]);
  });

  it("covers the range without gaps", () => {
    const range = { start: d("2026-01-15"), end: d("2026-09-20") };
    for (const zoom of ["day", "week", "month", "quarter"] as const) {
      for (const row of Object.values(headerTicks(zoom, range))) {
        expect(row.reduce((sum, t) => sum + t.days, 0)).toBe(range.end - range.start + 1);
        expect(row[0]!.start).toBe(range.start);
      }
    }
  });

  it("finds weekends", () => {
    expect(weekendDays({ start: d("2026-11-23"), end: d("2026-11-30") }).map(isoOf)).toEqual([
      "2026-11-28",
      "2026-11-29",
    ]);
  });
});

describe("interactions", () => {
  const start = d("2026-11-10");
  const end = d("2026-11-14");

  it("moves both dates", () => {
    expect(applyDrag("move", start, end, 3)).toEqual({ start: start + 3, end: end + 3 });
    expect(applyDrag("move", start, end, -10)).toEqual({ start: start - 10, end: end - 10 });
  });

  it("resizes one side and never inverts the bar", () => {
    expect(applyDrag("resize-end", start, end, 2)).toEqual({ start, end: end + 2 });
    expect(applyDrag("resize-end", start, end, -99)).toEqual({ start, end: start });
    expect(applyDrag("resize-start", start, end, -2)).toEqual({ start: start - 2, end });
    expect(applyDrag("resize-start", start, end, 99)).toEqual({ start: end, end });
  });

  it("gives dropped issues their planned days, or five", () => {
    expect(dropDates(start, 12)).toEqual({ start, end: start + 12 });
    expect(dropDates(start, null)).toEqual({ start, end: start + 5 });
    expect(dropDates(start, 0)).toEqual({ start, end: start + 5 });
  });

  it("steps the zoom within its bounds", () => {
    expect(zoomStep("week", 1)).toBe("day");
    expect(zoomStep("day", 1)).toBe("day");
    expect(zoomStep("week", -1)).toBe("month");
    expect(zoomStep("quarter", -1)).toBe("quarter");
    expect(isZoom("month")).toBe(true);
    expect(isZoom("year")).toBe(false);
  });
});
