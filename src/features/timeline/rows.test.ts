import { describe, expect, it } from "vitest";
import type { IssueRow } from "@/features/issues/model";
import { dayOf } from "./geometry";
import { buildRows, NO_EPIC, rowDays, spanOf, toggleCollapsed, UNPLANNED, type TimelineRow } from "./rows";

let n = 0;
function issue(over: Partial<IssueRow> & { id: string }): IssueRow {
  n++;
  return {
    project_id: "p",
    number: n,
    type: "task",
    parent_id: null,
    title: over.id,
    description_md: null,
    status_id: "s",
    priority: "medium",
    start_date: null,
    due_date: null,
    planned_days: null,
    progress: 0,
    computed_progress: 0,
    risk: "none",
    external_collaborators: [],
    rank: null,
    created_by: null,
    archived_at: null,
    created_at: "",
    updated_at: "",
    assignee_ids: [],
    label_ids: [],
    ...over,
  };
}

const all = [
  issue({ id: "E1", type: "epic" }),
  issue({ id: "E2", type: "epic", start_date: "2026-01-01", due_date: "2026-03-01" }),
  issue({ id: "E3", type: "epic" }),
  issue({ id: "T1", parent_id: "E1", start_date: "2026-02-10", due_date: "2026-02-20" }),
  issue({ id: "T2", parent_id: "E1", start_date: "2026-02-01", due_date: "2026-02-05" }),
  issue({ id: "S1", type: "subtask", parent_id: "T1", start_date: "2026-02-11", due_date: "2026-02-12" }),
  issue({ id: "T3", parent_id: "E1" }),
  issue({ id: "T4", due_date: "2026-04-01" }),
  issue({ id: "T5" }),
];
const byId = new Map(all.map((i) => [i.id, i]));

const label = (r: TimelineRow) =>
  r.kind === "group"
    ? `[${r.id}]`
    : r.kind === "section"
      ? `<${r.id}>`
      : r.kind === "issue"
        ? `${" ".repeat(r.depth)}${r.issue.id}`
        : `?${r.issue.id}`;
const shape = (rows: TimelineRow[]) => rows.map(label);

describe("spanOf", () => {
  it("uses both dates, or a single day when only one is set", () => {
    expect(spanOf({ start_date: "2026-02-01", due_date: "2026-02-05" })).toEqual({
      start: dayOf("2026-02-01"),
      end: dayOf("2026-02-05"),
    });
    expect(spanOf({ start_date: null, due_date: "2026-02-05" })).toEqual({
      start: dayOf("2026-02-05"),
      end: dayOf("2026-02-05"),
    });
    expect(spanOf({ start_date: "2026-02-01", due_date: null })).toEqual({
      start: dayOf("2026-02-01"),
      end: dayOf("2026-02-01"),
    });
    expect(spanOf({ start_date: null, due_date: null })).toBeNull();
  });
});

describe("buildRows", () => {
  it("groups planned issues by epic, subtasks under their task, unplanned at the bottom", () => {
    expect(shape(buildRows(all, byId, new Set()))).toEqual([
      "[E2]",
      "[E1]",
      " T2",
      " T1",
      "  S1",
      `[${NO_EPIC}]`,
      " T4",
      `<${UNPLANNED}>`,
      "?E3",
      "?T3",
      "?T5",
    ]);
  });

  it("spans an epic over its children unless it has its own dates", () => {
    const rows = buildRows(all, byId, new Set());
    const e1 = rows.find((r) => r.kind === "group" && r.id === "E1");
    const e2 = rows.find((r) => r.kind === "group" && r.id === "E2");
    expect(e1).toMatchObject({
      count: 3,
      ownDates: false,
      span: { start: dayOf("2026-02-01"), end: dayOf("2026-02-20") },
    });
    expect(e2).toMatchObject({
      count: 0,
      ownDates: true,
      span: { start: dayOf("2026-01-01"), end: dayOf("2026-03-01") },
    });
  });

  it("hides the children of collapsed groups and the collapsed unplanned section", () => {
    const rows = buildRows(all, byId, new Set(["E1", UNPLANNED]));
    expect(shape(rows)).toEqual(["[E2]", "[E1]", `[${NO_EPIC}]`, " T4", `<${UNPLANNED}>`]);
    expect(rows.find((r) => r.kind === "group" && r.id === "E1")).toMatchObject({ collapsed: true, count: 3 });
    expect(rows.at(-1)).toMatchObject({ collapsed: true, count: 3 });
  });

  it("keeps the epic header of a filtered-out epic whose task is shown", () => {
    const filtered = all.filter((i) => i.id === "T1" || i.id === "S1");
    expect(shape(buildRows(filtered, byId, new Set()))).toEqual(["[E1]", " T1", "  S1"]);
  });

  it("shows a subtask at the first level when its task is filtered out", () => {
    const filtered = all.filter((i) => i.id === "S1");
    expect(shape(buildRows(filtered, byId, new Set()))).toEqual(["[E1]", " S1"]);
  });

  it("returns nothing for an empty project", () => {
    expect(buildRows([], new Map(), new Set())).toEqual([]);
  });

  it("lists the days drawn on the chart", () => {
    const days = rowDays(buildRows(all, byId, new Set()));
    expect(Math.min(...days)).toBe(dayOf("2026-01-01"));
    expect(Math.max(...days)).toBe(dayOf("2026-04-01"));
  });
});

describe("toggleCollapsed", () => {
  it("adds and removes an id without mutating", () => {
    const a = new Set(["x"]);
    expect([...toggleCollapsed(a, "y")]).toEqual(["x", "y"]);
    expect([...toggleCollapsed(a, "x")]).toEqual([]);
    expect([...a]).toEqual(["x"]);
  });
});
