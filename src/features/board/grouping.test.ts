import { describe, expect, it } from "vitest";
import type { IssueRow } from "@/features/issues/model";
import {
  adjacentColumn,
  buildLayout,
  cardToken,
  columnIds,
  columnsOf,
  containerColumn,
  containerId,
  containerLane,
  createPatch,
  findContainer,
  isBoardGroup,
  movePatch,
  moveToken,
  neighbours,
  NONE,
  rankBetween,
  tokenContainer,
  tokenIssue,
} from "./grouping";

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
    status_id: "todo",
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

const epic = issue({ id: "E1", type: "epic" });
const task = issue({ id: "T1", parent_id: "E1", assignee_ids: ["anna", "bruno"], label_ids: ["l1"], rank: "b" });
const sub = issue({ id: "S1", type: "subtask", parent_id: "T1", rank: "a" });
const orphan = issue({ id: "T2", priority: "high", risk: "low", rank: "c" });
const all = [epic, task, sub, orphan];
const byId = new Map(all.map((i) => [i.id, i]));

const source = {
  statuses: [{ id: "todo" }, { id: "doing" }, { id: "done" }],
  members: [{ id: "anna" }, { id: "bruno" }],
  labels: [{ id: "l1" }, { id: "l2" }],
  epics: [{ id: "E1" }],
};

describe("columns", () => {
  it("lists the columns of every grouping", () => {
    expect(columnIds("status", source)).toEqual(["todo", "doing", "done"]);
    expect(columnIds("assignee", source)).toEqual(["anna", "bruno", NONE]);
    expect(columnIds("label", source)).toEqual(["l1", "l2", NONE]);
    expect(columnIds("epic", source)).toEqual(["E1", NONE]);
    expect(columnIds("priority", source)).toEqual(["highest", "high", "medium", "low", "lowest"]);
    expect(columnIds("risk", source)).toEqual(["high", "medium", "low", "none"]);
  });

  it("puts an issue in one column per assignee or label, or in NONE", () => {
    expect(columnsOf(task, "status", byId)).toEqual(["todo"]);
    expect(columnsOf(task, "assignee", byId)).toEqual(["anna", "bruno"]);
    expect(columnsOf(orphan, "assignee", byId)).toEqual([NONE]);
    expect(columnsOf(task, "label", byId)).toEqual(["l1"]);
    expect(columnsOf(orphan, "label", byId)).toEqual([NONE]);
    expect(columnsOf(sub, "epic", byId)).toEqual(["E1"]);
    expect(columnsOf(orphan, "epic", byId)).toEqual([NONE]);
    expect(columnsOf(orphan, "priority", byId)).toEqual(["high"]);
    expect(columnsOf(orphan, "risk", byId)).toEqual(["low"]);
  });

  it("validates the grouping parameter", () => {
    expect(isBoardGroup("risk")).toBe(true);
    expect(isBoardGroup("bogus")).toBe(false);
    expect(isBoardGroup(null)).toBe(false);
  });
});

describe("movePatch", () => {
  it("changes nothing when the column is the same", () => {
    expect(movePatch(task, "status", "todo", "todo")).toBeNull();
  });

  it("changes the single-value field of the grouping", () => {
    expect(movePatch(task, "status", "todo", "doing")).toEqual({ status_id: "doing" });
    expect(movePatch(task, "priority", "medium", "highest")).toEqual({ priority: "highest" });
    expect(movePatch(task, "risk", "none", "high")).toEqual({ risk: "high" });
  });

  it("adds the new assignee and removes the one of the source column", () => {
    expect(movePatch(task, "assignee", "anna", "carla")).toEqual({ assignee_ids: ["bruno", "carla"] });
  });

  it("does not duplicate an assignee the issue already has", () => {
    expect(movePatch(task, "assignee", "anna", "bruno")).toEqual({ assignee_ids: ["bruno"] });
  });

  it("only removes the source value when dropped on NONE", () => {
    expect(movePatch(task, "assignee", "anna", NONE)).toEqual({ assignee_ids: ["bruno"] });
    expect(movePatch(task, "label", "l1", NONE)).toEqual({ label_ids: [] });
  });

  it("only adds the target value when dragged from NONE", () => {
    expect(movePatch(orphan, "assignee", NONE, "anna")).toEqual({ assignee_ids: ["anna"] });
    expect(movePatch(orphan, "label", NONE, "l2")).toEqual({ label_ids: ["l2"] });
  });

  it("swaps labels like assignees", () => {
    expect(movePatch(task, "label", "l1", "l2")).toEqual({ label_ids: ["l2"] });
  });

  it("re-parents tasks between epics and refuses subtasks", () => {
    expect(movePatch(task, "epic", "E1", "E2")).toEqual({ parent_id: "E2" });
    expect(movePatch(task, "epic", "E1", NONE)).toEqual({ parent_id: null });
    expect(movePatch(sub, "epic", "E1", "E2")).toBeNull();
  });

  it("never mutates the issue", () => {
    movePatch(task, "assignee", "anna", "carla");
    expect(task.assignee_ids).toEqual(["anna", "bruno"]);
  });
});

describe("createPatch", () => {
  it("gives a new issue the value of its column", () => {
    expect(createPatch("status", "doing")).toEqual({ status_id: "doing" });
    expect(createPatch("assignee", "anna")).toEqual({ assignee_ids: ["anna"] });
    expect(createPatch("label", "l1")).toEqual({ label_ids: ["l1"] });
    expect(createPatch("epic", "E1")).toEqual({ parent_id: "E1" });
    expect(createPatch("risk", "high")).toEqual({ risk: "high" });
    expect(createPatch("assignee", NONE)).toEqual({});
  });
});

describe("layout", () => {
  const cards = [task, sub, orphan];

  it("orders the cards of each column by rank", () => {
    const layout = buildLayout(cards, "status", ["todo", "doing"], byId, null);
    expect(layout).toEqual({ todo: ["S1@todo", "T1@todo", "T2@todo"], doing: [] });
  });

  it("keeps a status without issues as an empty column, in its position (Review after the Jira import)", () => {
    const statuses = { ...source, statuses: [{ id: "todo" }, { id: "doing" }, { id: "review" }, { id: "done" }] };
    const columns = columnIds("status", statuses);
    const done = issue({ id: "T9", status_id: "done", rank: "d" });
    const layout = buildLayout([...cards, done], "status", columns, byId, null);
    expect(Object.keys(layout)).toEqual(["todo", "doing", "review", "done"]);
    expect(layout.review).toEqual([]);
    expect(layout.done).toEqual(["T9@done"]);
  });

  it("repeats a card in every column of a multi-value grouping", () => {
    const layout = buildLayout(cards, "assignee", ["anna", "bruno", NONE], byId, null);
    expect(layout.anna).toEqual(["T1@anna"]);
    expect(layout.bruno).toEqual(["T1@bruno"]);
    expect(layout[NONE]).toEqual(["S1@none", "T2@none"]);
  });

  it("splits the cards in swimlanes per epic", () => {
    const layout = buildLayout(cards, "status", ["todo"], byId, ["E1", NONE]);
    expect(layout).toEqual({ "E1|todo": ["S1@E1|todo", "T1@E1|todo"], "none|todo": ["T2@none|todo"] });
  });

  it("parses tokens and containers", () => {
    const token = cardToken("T1", containerId("todo", "E1"));
    expect(token).toBe("T1@E1|todo");
    expect(tokenIssue(token)).toBe("T1");
    expect(tokenContainer(token)).toBe("E1|todo");
    expect(containerColumn("E1|todo")).toBe("todo");
    expect(containerLane("E1|todo")).toBe("E1");
    expect(containerColumn("todo")).toBe("todo");
    expect(containerLane("todo")).toBeNull();
  });

  it("moves a token between containers and reports its neighbours", () => {
    const layout = buildLayout(cards, "status", ["todo", "doing"], byId, null);
    const moved = moveToken(layout, "T1@todo", "doing", 0);
    expect(moved).toEqual({ todo: ["S1@todo", "T2@todo"], doing: ["T1@todo"] });
    expect(findContainer(moved, "T1@todo")).toBe("doing");
    expect(neighbours(moved, "T1@todo")).toEqual({ beforeId: null, afterId: null });

    const reordered = moveToken(layout, "T2@todo", "todo", 1);
    expect(reordered.todo).toEqual(["S1@todo", "T2@todo", "T1@todo"]);
    expect(neighbours(reordered, "T2@todo")).toEqual({ beforeId: "S1", afterId: "T1" });
    expect(layout.todo).toEqual(["S1@todo", "T1@todo", "T2@todo"]);
  });

  it("clamps the insertion index", () => {
    const layout = { a: ["x@a"], b: [] };
    expect(moveToken(layout, "x@a", "b", 99)).toEqual({ a: [], b: ["x@a"] });
    expect(moveToken(layout, "x@a", "b", -3)).toEqual({ a: [], b: ["x@a"] });
  });
});

describe("rankBetween and adjacentColumn", () => {
  it("returns a rank between two neighbours", () => {
    const r = rankBetween("a", "c");
    expect(r > "a" && r < "c").toBe(true);
    expect(rankBetween(null, "b") < "b").toBe(true);
    expect(rankBetween("b", null) > "b").toBe(true);
  });

  it("falls back to a rank after the lower bound when the bounds are not ordered", () => {
    expect(rankBetween("c", "a") > "c").toBe(true);
    expect(rankBetween("b", "b") > "b").toBe(true);
    expect(typeof rankBetween(null, null)).toBe("string");
  });

  it("finds the next and previous column", () => {
    const columns = ["todo", "doing", "done"];
    expect(adjacentColumn(columns, "todo", 1)).toBe("doing");
    expect(adjacentColumn(columns, "todo", -1)).toBeNull();
    expect(adjacentColumn(columns, "done", 1)).toBeNull();
    expect(adjacentColumn(columns, "bogus", 1)).toBeNull();
  });
});
