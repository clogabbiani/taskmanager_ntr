import { describe, expect, it } from "vitest";
import { dayOf } from "@/features/timeline/geometry";
import { bucketOf, groupMyIssues, isOpen, isReview, type StatusInfo } from "./buckets";

// Monday 30 November 2026: the week ends on Sunday 6 December.
const today = dayOf("2026-11-30")!;

const statuses = new Map<string, StatusInfo>([
  ["todo", { name: "To Do", category: "todo" }],
  ["doing", { name: "In Progress", category: "in_progress" }],
  ["review", { name: "Review", category: "in_progress" }],
  ["done", { name: "Done", category: "done" }],
]);

let n = 0;
const issue = (due_date: string | null, status_id = "todo", priority: "low" | "medium" | "high" = "medium") => ({
  number: ++n,
  project_id: "p",
  due_date,
  status_id,
  priority,
  archived_at: null as string | null,
});

describe("bucketOf", () => {
  it("splits by due date around today", () => {
    expect(bucketOf("2026-11-29", today)).toBe("overdue");
    expect(bucketOf("2025-01-01", today)).toBe("overdue");
    expect(bucketOf("2026-11-30", today)).toBe("today");
    expect(bucketOf("2026-12-01", today)).toBe("week");
    expect(bucketOf("2026-12-06", today)).toBe("week");
    expect(bucketOf("2026-12-07", today)).toBe("later");
    expect(bucketOf(null, today)).toBe("none");
  });

  it("has an empty 'this week' on Sunday", () => {
    const sunday = dayOf("2026-12-06")!;
    expect(bucketOf("2026-12-06", sunday)).toBe("today");
    expect(bucketOf("2026-12-07", sunday)).toBe("later");
    expect(bucketOf("2026-12-05", sunday)).toBe("overdue");
  });
});

describe("isOpen", () => {
  it("excludes done, archived and unknown statuses", () => {
    expect(isOpen(issue(null, "todo"), statuses, false)).toBe(true);
    expect(isOpen(issue(null, "done"), statuses, false)).toBe(false);
    expect(isOpen(issue(null, "ghost"), statuses, false)).toBe(false);
    expect(isOpen({ ...issue(null), archived_at: "2026-01-01" }, statuses, false)).toBe(false);
  });

  it("treats Review as done only when asked to", () => {
    expect(isOpen(issue(null, "review"), statuses, false)).toBe(true);
    expect(isOpen(issue(null, "review"), statuses, true)).toBe(false);
    expect(isOpen(issue(null, "doing"), statuses, true)).toBe(true);
    expect(isReview({ name: " review " })).toBe(true);
    expect(isReview({ name: "Code review" })).toBe(false);
  });
});

describe("groupMyIssues", () => {
  it("groups the open issues and orders them by due date, then priority", () => {
    const late = issue("2026-11-01", "doing", "low");
    const later = issue("2026-11-20", "todo", "high");
    const sameDayLow = issue("2026-11-20", "todo", "low");
    const now = issue("2026-11-30");
    const soon = issue("2026-12-03", "review");
    const far = issue("2027-01-10");
    const undated = issue(null);
    const finished = issue("2026-11-10", "done");

    const groups = groupMyIssues([undated, far, soon, now, sameDayLow, later, late, finished], statuses, today);
    expect(groups.overdue).toEqual([late, later, sameDayLow]);
    expect(groups.today).toEqual([now]);
    expect(groups.week).toEqual([soon]);
    expect(groups.later).toEqual([far]);
    expect(groups.none).toEqual([undated]);
  });

  it("drops Review issues when they count as done", () => {
    const soon = issue("2026-12-03", "review");
    expect(groupMyIssues([soon], statuses, today, true).week).toEqual([]);
  });
});
