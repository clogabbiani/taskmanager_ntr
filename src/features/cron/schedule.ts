/**
 * When the daily job does what (CLAUDE.md §5.4, §6.5; ADR-009). Vercel Cron
 * schedules are in UTC and know nothing of daylight saving time, so the job is
 * triggered at 05:30 and at 06:30 UTC and runs only when it is 7 o'clock in
 * Rome. Pure: the clock is always passed in.
 */

export const TIME_ZONE = "Europe/Rome";

/** Hour (Rome) in which the daily job runs: 07:30, with the tolerance of the scheduler. */
export const DAILY_HOUR = 7;

/** Weekly export: Monday. */
export const BACKUP_WEEKDAY = 1;

/** Weekly exports kept in Storage (CLAUDE.md §6.5: the last 8). */
export const BACKUPS_KEPT = 8;

export type RomeTime = {
  /** Calendar date in Rome, "yyyy-MM-dd". */
  date: string;
  hour: number;
  minute: number;
  /** 0 = Sunday … 6 = Saturday. */
  weekday: number;
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function romeTime(now: Date): RomeTime {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      weekday: "short",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    weekday: WEEKDAYS.indexOf(parts.weekday!),
  };
}

/** True during the hour of the daily run (Rome time). */
export const isDailyHour = (now: Date) => romeTime(now).hour === DAILY_HOUR;

export const isBackupDay = (now: Date) => romeTime(now).weekday === BACKUP_WEEKDAY;

/** "2026-12-01" + 1 → "2026-12-02" (calendar arithmetic, no time zone involved). */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}

/**
 * Due dates that count as "within 24 hours" at the morning run: today and
 * tomorrow. A due date has no time of day, so an issue is announced the day
 * before and, if still open and the reminder was read, on the day itself.
 */
export function dueSoonDates(now: Date): [string, string] {
  const today = romeTime(now).date;
  return [today, addDays(today, 1)];
}

/** Start of the period a digest covers: the 24 hours before the run. */
export const digestSince = (now: Date) => new Date(now.getTime() - 24 * 60 * 60_000).toISOString();

/**
 * Which stored exports to delete: everything but the newest `keep`. Names start
 * with the date, so they sort chronologically.
 */
export function backupsToPrune(names: readonly string[], keep = BACKUPS_KEPT): string[] {
  const dated = names.filter((n) => /^\d{4}-\d{2}-\d{2}.*\.json$/.test(n)).sort();
  return dated.slice(0, Math.max(0, dated.length - keep));
}
