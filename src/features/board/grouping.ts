/**
 * Kanban grouping (CLAUDE.md §5.2): which column a card belongs to and which
 * fields change when it is dropped on another column. Pure functions.
 */
import {
  ISSUE_PRIORITIES,
  ISSUE_RISKS,
  type IssuePatch,
  type IssuePriority,
  type IssueRisk,
  type IssueRow,
} from "@/features/issues/model";
import { epicOf } from "@/features/views/filters";
import { after, between, compareRanks } from "@/lib/rank";

export const BOARD_GROUPS = ["status", "assignee", "epic", "label", "priority", "risk"] as const;
export type BoardGroup = (typeof BOARD_GROUPS)[number];

/** Column (or lane) of the issues without a value: unassigned, no label, no epic. */
export const NONE = "none";

export const isBoardGroup = (v: string | null | undefined): v is BoardGroup =>
  (BOARD_GROUPS as readonly string[]).includes(v ?? "");

type Lookup = ReadonlyMap<string, Pick<IssueRow, "id" | "type" | "parent_id">>;

export type ColumnSource = {
  statuses: readonly { id: string }[];
  members: readonly { id: string }[];
  labels: readonly { id: string }[];
  epics: readonly { id: string }[];
};

/** Column ids in display order. Multi-value and optional groupings end with NONE. */
export function columnIds(group: BoardGroup, source: ColumnSource): string[] {
  switch (group) {
    case "status":
      return source.statuses.map((s) => s.id);
    case "assignee":
      return [...source.members.map((m) => m.id), NONE];
    case "label":
      return [...source.labels.map((l) => l.id), NONE];
    case "epic":
      return [...source.epics.map((e) => e.id), NONE];
    case "priority":
      return [...ISSUE_PRIORITIES].reverse();
    case "risk":
      return [...ISSUE_RISKS].reverse();
  }
}

/** Columns showing the issue: one per assignee or label, a single one otherwise. */
export function columnsOf(issue: IssueRow, group: BoardGroup, byId: Lookup): string[] {
  switch (group) {
    case "status":
      return [issue.status_id];
    case "assignee":
      return issue.assignee_ids.length ? issue.assignee_ids : [NONE];
    case "label":
      return issue.label_ids.length ? issue.label_ids : [NONE];
    case "epic":
      return [epicOf(issue, byId) ?? NONE];
    case "priority":
      return [issue.priority];
    case "risk":
      return [issue.risk];
  }
}

const swap = (values: readonly string[], from: string, to: string) => {
  const next = values.filter((v) => v !== from);
  if (to !== NONE && !next.includes(to)) next.push(to);
  return next;
};

/**
 * Fields to change when a card moves from one column to another. For
 * multi-value fields the target value is added and the source one removed.
 * Returns null when nothing changes or the move is not possible.
 */
export function movePatch(issue: IssueRow, group: BoardGroup, from: string, to: string): IssuePatch | null {
  if (from === to) return null;
  switch (group) {
    case "status":
      return { status_id: to };
    case "priority":
      return { priority: to as IssuePriority };
    case "risk":
      return { risk: to as IssueRisk };
    case "assignee":
      return { assignee_ids: swap(issue.assignee_ids, from, to) };
    case "label":
      return { label_ids: swap(issue.label_ids, from, to) };
    case "epic":
      // Only tasks hang directly from an epic; a subtask follows its task.
      return issue.type === "task" ? { parent_id: to === NONE ? null : to } : null;
  }
}

/** Fields giving a new issue the value of the column it is created in. */
export function createPatch(group: BoardGroup, column: string): IssuePatch {
  if (column === NONE) return {};
  switch (group) {
    case "status":
      return { status_id: column };
    case "priority":
      return { priority: column as IssuePriority };
    case "risk":
      return { risk: column as IssueRisk };
    case "assignee":
      return { assignee_ids: [column] };
    case "label":
      return { label_ids: [column] };
    case "epic":
      return { parent_id: column };
  }
}

export type Layout = Record<string, string[]>;

/** Card token: an issue can appear in several columns, so cards are identified by issue and column. */
export const cardToken = (issueId: string, container: string) => `${issueId}@${container}`;
export const tokenIssue = (token: string) => token.slice(0, token.indexOf("@"));
export const tokenContainer = (token: string) => token.slice(token.indexOf("@") + 1);

/** Container id: a column, or a column inside a swimlane. */
export const containerId = (column: string, lane: string | null) => (lane === null ? column : `${lane}|${column}`);
export const containerColumn = (container: string) => container.slice(container.indexOf("|") + 1);
export const containerLane = (container: string) =>
  container.includes("|") ? container.slice(0, container.indexOf("|")) : null;

const byRank = (a: IssueRow, b: IssueRow) => compareRanks(a.rank, b.rank) || a.number - b.number;

/**
 * Cards of every container, ordered by rank. With `lanes` (swimlanes per epic)
 * containers are `lane|column`.
 */
export function buildLayout(
  issues: readonly IssueRow[],
  group: BoardGroup,
  columns: readonly string[],
  byId: Lookup,
  lanes: readonly string[] | null,
): Layout {
  const layout: Layout = {};
  for (const lane of lanes ?? [null]) for (const column of columns) layout[containerId(column, lane)] = [];
  for (const issue of [...issues].sort(byRank)) {
    const lane = lanes ? (epicOf(issue, byId) ?? NONE) : null;
    for (const column of columnsOf(issue, group, byId)) {
      const container = containerId(column, lane);
      layout[container]?.push(cardToken(issue.id, container));
    }
  }
  return layout;
}

/** Container currently holding a card token. */
export function findContainer(layout: Layout, token: string): string | null {
  for (const [container, tokens] of Object.entries(layout)) if (tokens.includes(token)) return container;
  return null;
}

/** Moves a token to a position of a container (returns a new layout). */
export function moveToken(layout: Layout, token: string, container: string, index: number): Layout {
  const next: Layout = {};
  for (const [id, tokens] of Object.entries(layout)) next[id] = tokens.filter((t) => t !== token);
  const target = [...(next[container] ?? [])];
  target.splice(Math.max(0, Math.min(index, target.length)), 0, token);
  next[container] = target;
  return next;
}

/** Issue ids around a token in its container: the neighbours `reorderIssue` needs. */
export function neighbours(layout: Layout, token: string): { beforeId: string | null; afterId: string | null } {
  const container = findContainer(layout, token);
  const tokens = container ? layout[container]! : [];
  const index = tokens.indexOf(token);
  const self = tokenIssue(token);
  // The same issue can sit next to itself only across columns, never inside one.
  const before = tokens[index - 1];
  const next = tokens[index + 1];
  return {
    beforeId: before && tokenIssue(before) !== self ? tokenIssue(before) : null,
    afterId: next && tokenIssue(next) !== self ? tokenIssue(next) : null,
  };
}

/** Rank between two neighbours, with the same fallback as the server action. */
export function rankBetween(lo: string | null, hi: string | null): string {
  try {
    return lo !== null && hi !== null && lo >= hi ? after(lo) : between(lo, hi);
  } catch {
    return after(lo);
  }
}

/** Column next to the current one (Alt+←/→), or null at the edges. */
export function adjacentColumn(columns: readonly string[], current: string, direction: 1 | -1): string | null {
  const index = columns.indexOf(current);
  if (index < 0) return null;
  return columns[index + direction] ?? null;
}
