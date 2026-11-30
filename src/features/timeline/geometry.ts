/**
 * Timeline geometry (ADR-005). Pure functions: dates are UTC day numbers (days
 * since 1970-01-01), so there is no time zone or DST arithmetic anywhere. A bar
 * covers its start and due days inclusive.
 */

export const ZOOMS = ["day", "week", "month", "quarter"] as const;
export type Zoom = (typeof ZOOMS)[number];

export const PX_PER_DAY: Record<Zoom, number> = { day: 36, week: 14, month: 5, quarter: 2 };

/** Days of margin around the extreme dates, per zoom. */
const PADDING: Record<Zoom, number> = { day: 14, week: 28, month: 60, quarter: 120 };

const MS_PER_DAY = 86_400_000;

export const isZoom = (v: string | null | undefined): v is Zoom => (ZOOMS as readonly string[]).includes(v ?? "");

/** "2026-11-30" → day number (null when empty or malformed). */
export function dayOf(iso: string | null | undefined): number | null {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso) : null;
  if (!m) return null;
  return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / MS_PER_DAY);
}

/** Day number → "2026-11-30". */
export function isoOf(day: number): string {
  return new Date(day * MS_PER_DAY).toISOString().slice(0, 10);
}

/** Day number of a local calendar date (today as the user sees it). */
export function localDay(date: Date = new Date()): number {
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / MS_PER_DAY);
}

const utc = (day: number) => new Date(day * MS_PER_DAY);
const dayFromUtc = (y: number, m: number, d: number) => Math.round(Date.UTC(y, m, d) / MS_PER_DAY);

/** Monday on or before the day. */
export function startOfWeek(day: number): number {
  return day - ((utc(day).getUTCDay() + 6) % 7);
}

export function startOfMonth(day: number): number {
  const d = utc(day);
  return dayFromUtc(d.getUTCFullYear(), d.getUTCMonth(), 1);
}

export function startOfQuarter(day: number): number {
  const d = utc(day);
  return dayFromUtc(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3, 1);
}

export function startOfYear(day: number): number {
  return dayFromUtc(utc(day).getUTCFullYear(), 0, 1);
}

const addMonths = (day: number, months: number) => {
  const d = utc(day);
  return dayFromUtc(d.getUTCFullYear(), d.getUTCMonth() + months, 1);
};

// ---------------------------------------------------------------------------
// Scale
// ---------------------------------------------------------------------------

/** Left edge of a day. */
export const dayToX = (day: number, origin: number, pxPerDay: number) => (day - origin) * pxPerDay;

/** Day under an x coordinate. */
export const xToDay = (x: number, origin: number, pxPerDay: number) => origin + Math.floor(x / pxPerDay);

/** A pointer movement in pixels as a whole number of days. */
export const snapDays = (dx: number, pxPerDay: number) => {
  const days = Math.round(dx / pxPerDay);
  return days === 0 ? 0 : days;
};

/** Rectangle of a bar covering start..end inclusive. */
export function barRect(start: number, end: number, origin: number, pxPerDay: number) {
  return { x: dayToX(start, origin, pxPerDay), width: (Math.max(start, end) - start + 1) * pxPerDay };
}

export type Range = { start: number; end: number };

const UNIT_START: Record<Zoom, (day: number) => number> = {
  day: startOfWeek,
  week: startOfWeek,
  month: startOfMonth,
  quarter: startOfQuarter,
};

/**
 * Range drawn by the timeline: every date plus today, padded and aligned to
 * whole weeks / months / quarters. `end` is inclusive.
 */
export function timelineRange(days: readonly number[], today: number, zoom: Zoom): Range {
  let min = today;
  let max = today;
  for (const d of days) {
    if (d < min) min = d;
    if (d > max) max = d;
  }
  const start = UNIT_START[zoom](min - PADDING[zoom]);
  const lastUnit = UNIT_START[zoom](max + PADDING[zoom]);
  const end =
    (zoom === "month" ? addMonths(lastUnit, 1) : zoom === "quarter" ? addMonths(lastUnit, 3) : lastUnit + 7) - 1;
  return { start, end };
}

export const rangeWidth = (range: Range, pxPerDay: number) => (range.end - range.start + 1) * pxPerDay;

/** Days visible in a horizontally scrolled viewport, clamped to the range. */
export function visibleDays(
  scrollLeft: number,
  viewportWidth: number,
  range: Range,
  pxPerDay: number,
  overscanPx = 0,
): Range {
  const from = xToDay(Math.max(0, scrollLeft - overscanPx), range.start, pxPerDay);
  const to = xToDay(scrollLeft + viewportWidth + overscanPx, range.start, pxPerDay);
  return { start: Math.max(range.start, from), end: Math.min(range.end, to) };
}

/** scrollLeft that puts a day at the given fraction of the viewport. */
export function scrollToDay(day: number, range: Range, pxPerDay: number, viewportWidth: number, at = 0.5): number {
  return Math.max(0, dayToX(day, range.start, pxPerDay) + pxPerDay / 2 - viewportWidth * at);
}

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

export type Tick = { start: number; days: number; unit: "day" | "week" | "month" | "quarter" | "year" };

function ticks(range: Range, unit: Tick["unit"]): Tick[] {
  const out: Tick[] = [];
  const next = (day: number) => {
    switch (unit) {
      case "day":
        return day + 1;
      case "week":
        return startOfWeek(day) + 7;
      case "month":
        return addMonths(startOfMonth(day), 1);
      case "quarter":
        return addMonths(startOfQuarter(day), 3);
      case "year":
        return addMonths(startOfYear(day), 12);
    }
  };
  for (let day = range.start; day <= range.end;) {
    const end = Math.min(next(day), range.end + 1);
    out.push({ start: day, days: end - day, unit });
    day = end;
  }
  return out;
}

const HEADER_UNITS: Record<Zoom, { major: Tick["unit"]; minor: Tick["unit"] }> = {
  day: { major: "month", minor: "day" },
  week: { major: "month", minor: "week" },
  month: { major: "year", minor: "month" },
  quarter: { major: "year", minor: "quarter" },
};

/** Two header rows for a range (pass the visible range to draw only what is on screen). */
export function headerTicks(zoom: Zoom, range: Range): { major: Tick[]; minor: Tick[] } {
  if (range.end < range.start) return { major: [], minor: [] };
  const units = HEADER_UNITS[zoom];
  return { major: ticks(range, units.major), minor: ticks(range, units.minor) };
}

/** Saturdays and Sundays in a range (shaded at day and week zoom). */
export function weekendDays(range: Range): number[] {
  const out: number[] = [];
  for (let day = range.start; day <= range.end; day++) {
    const weekday = utc(day).getUTCDay();
    if (weekday === 0 || weekday === 6) out.push(day);
  }
  return out;
}

export const isWeekend = (day: number) => {
  const weekday = utc(day).getUTCDay();
  return weekday === 0 || weekday === 6;
};

/** Calendar parts of a day, for labels. */
export function partsOf(day: number) {
  const d = utc(day);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth(),
    date: d.getUTCDate(),
    quarter: Math.floor(d.getUTCMonth() / 3) + 1,
  };
}

// ---------------------------------------------------------------------------
// Interactions
// ---------------------------------------------------------------------------

export type DragMode = "move" | "resize-start" | "resize-end";

/** Dates after dragging a bar by a number of days; a resize never inverts the bar. */
export function applyDrag(mode: DragMode, start: number, end: number, deltaDays: number): Range {
  switch (mode) {
    case "move":
      return { start: start + deltaDays, end: end + deltaDays };
    case "resize-start":
      return { start: Math.min(start + deltaDays, end), end };
    case "resize-end":
      return { start, end: Math.max(end + deltaDays, start) };
  }
}

export const DEFAULT_DROP_DAYS = 5;

/** Dates given to an unplanned issue dropped on a day: start there, end after its planned days (or 5). */
export function dropDates(day: number, plannedDays: number | null | undefined): Range {
  return { start: day, end: day + (plannedDays && plannedDays > 0 ? plannedDays : DEFAULT_DROP_DAYS) };
}

export function zoomStep(zoom: Zoom, direction: 1 | -1): Zoom {
  // "In" means more detail: quarter → month → week → day.
  const index = ZOOMS.indexOf(zoom) - direction;
  return ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, index))]!;
}
