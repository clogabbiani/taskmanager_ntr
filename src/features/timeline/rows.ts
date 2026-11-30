/**
 * Timeline rows (ADR-005): epics are expandable groups, planned issues are
 * rows inside them (subtasks right under their task), issues without dates go
 * to the "unplanned" section at the bottom.
 */
import type { IssueRow } from "@/features/issues/model";
import { epicOf } from "@/features/views/filters";
import { compareRanks } from "@/lib/rank";
import { dayOf, type Range } from "./geometry";

export const NO_EPIC = "none";
export const UNPLANNED = "unplanned";

export type TimelineRow =
  | {
      kind: "group";
      id: string;
      epic: IssueRow | null;
      /** Planned issues inside the group. */
      count: number;
      collapsed: boolean;
      /** The epic's own dates, or the span of its planned children. */
      span: Range | null;
      /** True when the span comes from the epic's own dates (then the bar can be dragged). */
      ownDates: boolean;
    }
  | { kind: "issue"; issue: IssueRow; depth: 1 | 2; span: Range }
  | { kind: "section"; id: typeof UNPLANNED; count: number; collapsed: boolean }
  | { kind: "unplanned"; issue: IssueRow };

/** Bar of an issue: both dates, or a single day when only one is set. */
export function spanOf(issue: Pick<IssueRow, "start_date" | "due_date">): Range | null {
  const start = dayOf(issue.start_date);
  const due = dayOf(issue.due_date);
  if (start === null && due === null) return null;
  return { start: start ?? due!, end: due ?? start! };
}

const byStart = (a: { issue: IssueRow; span: Range }, b: { issue: IssueRow; span: Range }) =>
  a.span.start - b.span.start || compareRanks(a.issue.rank, b.issue.rank) || a.issue.number - b.issue.number;

/**
 * @param issues   issues to show (already filtered)
 * @param byId     every loaded issue of the project (to find epics of filtered-out parents)
 * @param collapsed ids of collapsed groups (epic ids, NO_EPIC, UNPLANNED)
 */
export function buildRows(
  issues: readonly IssueRow[],
  byId: ReadonlyMap<string, IssueRow>,
  collapsed: ReadonlySet<string>,
): TimelineRow[] {
  const shown = new Set(issues.map((i) => i.id));
  const planned = new Map<string, { issue: IssueRow; span: Range }[]>();
  const unplanned: IssueRow[] = [];
  const epics = new Map<string, IssueRow>();

  for (const issue of issues) {
    if (issue.type === "epic") {
      epics.set(issue.id, issue);
      continue;
    }
    const span = spanOf(issue);
    if (!span) {
      unplanned.push(issue);
      continue;
    }
    const group = epicOf(issue, byId) ?? NO_EPIC;
    if (group !== NO_EPIC && !epics.has(group)) epics.set(group, byId.get(group)!);
    planned.set(group, [...(planned.get(group) ?? []), { issue, span }]);
  }

  const groups: {
    id: string;
    epic: IssueRow | null;
    children: { issue: IssueRow; span: Range }[];
    span: Range | null;
    ownDates: boolean;
  }[] = [];
  for (const epic of epics.values()) {
    const children = planned.get(epic.id) ?? [];
    const own = spanOf(epic);
    if (!own && children.length === 0) {
      // An epic without dates and without planned children has nothing to draw.
      if (shown.has(epic.id)) unplanned.push(epic);
      continue;
    }
    const span = own ?? {
      start: Math.min(...children.map((c) => c.span.start)),
      end: Math.max(...children.map((c) => c.span.end)),
    };
    groups.push({ id: epic.id, epic, children, span, ownDates: own !== null });
  }
  groups.sort((a, b) => a.span!.start - b.span!.start || (a.epic?.number ?? 0) - (b.epic?.number ?? 0));
  const orphans = planned.get(NO_EPIC);
  if (orphans?.length) groups.push({ id: NO_EPIC, epic: null, children: orphans, span: null, ownDates: false });

  const rows: TimelineRow[] = [];
  for (const g of groups) {
    const isCollapsed = collapsed.has(g.id);
    rows.push({
      kind: "group",
      id: g.id,
      epic: g.epic,
      count: g.children.length,
      collapsed: isCollapsed,
      span: g.span,
      ownDates: g.ownDates,
    });
    if (isCollapsed) continue;

    // Subtasks follow their task when the task is in the same group.
    const inGroup = new Set(g.children.map((c) => c.issue.id));
    const subtasks = new Map<string, { issue: IssueRow; span: Range }[]>();
    const top: { issue: IssueRow; span: Range }[] = [];
    for (const child of g.children) {
      const parent = child.issue.type === "subtask" ? child.issue.parent_id : null;
      if (parent && inGroup.has(parent)) subtasks.set(parent, [...(subtasks.get(parent) ?? []), child]);
      else top.push(child);
    }
    for (const child of top.sort(byStart)) {
      rows.push({ kind: "issue", issue: child.issue, depth: 1, span: child.span });
      for (const sub of (subtasks.get(child.issue.id) ?? []).sort(byStart)) {
        rows.push({ kind: "issue", issue: sub.issue, depth: 2, span: sub.span });
      }
    }
  }

  if (unplanned.length > 0) {
    const isCollapsed = collapsed.has(UNPLANNED);
    rows.push({ kind: "section", id: UNPLANNED, count: unplanned.length, collapsed: isCollapsed });
    if (!isCollapsed) {
      unplanned.sort((a, b) => compareRanks(a.rank, b.rank) || a.number - b.number);
      for (const issue of unplanned) rows.push({ kind: "unplanned", issue });
    }
  }
  return rows;
}

/** Every day the rows put on the chart (to size the range). */
export function rowDays(rows: readonly TimelineRow[]): number[] {
  const out: number[] = [];
  for (const row of rows) {
    if ((row.kind === "group" || row.kind === "issue") && row.span) out.push(row.span.start, row.span.end);
  }
  return out;
}

/** Flips a group in the collapsed set (returns a new set). */
export function toggleCollapsed(collapsed: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(collapsed);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}
