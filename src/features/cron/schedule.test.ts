import { describe, expect, it } from "vitest";
import { isAuthorizedCron } from "@/lib/cron-auth";
import { addDays, backupsToPrune, digestSince, dueSoonDates, isBackupDay, isDailyHour, romeTime } from "./schedule";

describe("romeTime", () => {
  it("is UTC+1 in winter and UTC+2 in summer", () => {
    expect(romeTime(new Date("2026-12-01T06:30:00Z"))).toEqual({ date: "2026-12-01", hour: 7, minute: 30, weekday: 2 });
    expect(romeTime(new Date("2026-07-06T05:30:00Z"))).toEqual({ date: "2026-07-06", hour: 7, minute: 30, weekday: 1 });
  });

  it("moves to the next day before UTC does", () => {
    expect(romeTime(new Date("2026-12-31T23:30:00Z")).date).toBe("2027-01-01");
  });
});

describe("daily run: two UTC triggers, one Rome hour", () => {
  it("runs at 07:30 Rome all year: 06:30 UTC in winter, 05:30 UTC in summer", () => {
    // Winter: the 05:30 trigger is too early, the 06:30 one runs.
    expect(isDailyHour(new Date("2026-12-01T05:30:00Z"))).toBe(false);
    expect(isDailyHour(new Date("2026-12-01T06:30:00Z"))).toBe(true);
    // Summer: the 05:30 trigger runs, the 06:30 one is too late.
    expect(isDailyHour(new Date("2026-07-01T05:30:00Z"))).toBe(true);
    expect(isDailyHour(new Date("2026-07-01T06:30:00Z"))).toBe(false);
  });

  it("tolerates a scheduler that fires anywhere within the hour (Vercel Hobby)", () => {
    expect(isDailyHour(new Date("2026-12-01T06:00:00Z"))).toBe(true);
    expect(isDailyHour(new Date("2026-12-01T06:59:59Z"))).toBe(true);
    expect(isDailyHour(new Date("2026-12-01T07:00:00Z"))).toBe(false);
  });

  it("holds on the days the clocks change", () => {
    // 2026-03-29: CET → CEST. 2026-10-25: CEST → CET.
    expect(isDailyHour(new Date("2026-03-29T05:30:00Z"))).toBe(true);
    expect(isDailyHour(new Date("2026-03-29T06:30:00Z"))).toBe(false);
    expect(isDailyHour(new Date("2026-10-25T05:30:00Z"))).toBe(false);
    expect(isDailyHour(new Date("2026-10-25T06:30:00Z"))).toBe(true);
  });
});

describe("weekly backup", () => {
  it("is on Monday, Rome time", () => {
    expect(isBackupDay(new Date("2026-11-30T06:30:00Z"))).toBe(true);
    expect(isBackupDay(new Date("2026-12-01T06:30:00Z"))).toBe(false);
    // Sunday 23:30 UTC is already Monday in Rome.
    expect(isBackupDay(new Date("2026-11-29T23:30:00Z"))).toBe(true);
  });

  it("keeps the newest eight exports", () => {
    const names = Array.from({ length: 11 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}-05.json`);
    expect(backupsToPrune([...names].reverse())).toEqual(["2026-01-05.json", "2026-02-05.json", "2026-03-05.json"]);
    expect(backupsToPrune(names.slice(0, 8))).toEqual([]);
    expect(backupsToPrune(names, 10)).toEqual(["2026-01-05.json"]);
  });

  it("never deletes what is not a dated export", () => {
    expect(backupsToPrune(["notes.txt", ".emptyFolderPlaceholder", "latest.json"], 0)).toEqual([]);
  });
});

describe("due dates and digest window", () => {
  it("counts today and tomorrow as due soon, in Rome dates", () => {
    expect(dueSoonDates(new Date("2026-12-01T06:30:00Z"))).toEqual(["2026-12-01", "2026-12-02"]);
    expect(dueSoonDates(new Date("2026-12-31T06:30:00Z"))).toEqual(["2026-12-31", "2027-01-01"]);
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  });

  it("covers the 24 hours before the run", () => {
    expect(digestSince(new Date("2026-12-01T06:30:00Z"))).toBe("2026-11-30T06:30:00.000Z");
  });
});

describe("isAuthorizedCron", () => {
  const secret = "0123456789abcdef0123";

  it("accepts only the exact bearer", () => {
    expect(isAuthorizedCron(`Bearer ${secret}`, secret)).toBe(true);
    expect(isAuthorizedCron(`Bearer ${secret}x`, secret)).toBe(false);
    expect(isAuthorizedCron(`bearer ${secret}`, secret)).toBe(false);
    expect(isAuthorizedCron(secret, secret)).toBe(false);
    expect(isAuthorizedCron("", secret)).toBe(false);
    expect(isAuthorizedCron(null, secret)).toBe(false);
  });

  it("authorises nobody without a secret, or with a short one", () => {
    expect(isAuthorizedCron("Bearer ", "")).toBe(false);
    expect(isAuthorizedCron("Bearer undefined", undefined)).toBe(false);
    expect(isAuthorizedCron("Bearer short", "short")).toBe(false);
  });
});
