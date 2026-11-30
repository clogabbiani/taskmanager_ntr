/**
 * "I miei task" (CLAUDE.md §5.2): open issues assigned to the user, grouped by
 * due date. Pure functions; days are UTC day numbers as in the timeline.
 */
import { ISSUE_PRIORITIES, type IssueRow, type StatusCategory } from "@/features/issues/model";
import { dayOf, startOfWeek } from "@/features/timeline/geometry";

export const BUCKETS = ["overdue", "today", "week", "later", "none"] as const;
export type Bucket = (typeof BUCKETS)[number];

/** Section of an issue: weeks end on Sunday, so "this week" is tomorrow up to Sunday. */
export function bucketOf(due: string | null, today: number): Bucket {
  const day = dayOf(due);
  if (day === null) return "none";
  if (day < today) return "overdue";
  if (day === today) return "today";
  return day <= startOfWeek(today) + 6 ? "week" : "later";
}

export type StatusInfo = { name: string; category: StatusCategory };

/** The default "Review" status: in progress for the workflow, optionally treated as done here. */
export const isReview = (status: Pick<StatusInfo, "name"> | undefined) =>
  status?.name.trim().toLowerCase() === "review";

/** Open = not archived, known status, not done (and not in Review when that counts as done). */
export function isOpen(
  issue: Pick<IssueRow, "status_id" | "archived_at">,
  statuses: ReadonlyMap<string, StatusInfo>,
  reviewAsDone: boolean,
): boolean {
  if (issue.archived_at) return false;
  const status = statuses.get(issue.status_id);
  if (!status || status.category === "done") return false;
  return !(reviewAsDone && isReview(status));
}

type Sortable = Pick<IssueRow, "due_date" | "priority" | "number" | "project_id">;

const byUrgency = (a: Sortable, b: Sortable) =>
  (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") ||
  ISSUE_PRIORITIES.indexOf(b.priority) - ISSUE_PRIORITIES.indexOf(a.priority) ||
  a.project_id.localeCompare(b.project_id) ||
  a.number - b.number;

/** Open issues per section: earliest due date first, then highest priority. */
export function groupMyIssues<T extends Sortable & Pick<IssueRow, "status_id" | "archived_at">>(
  issues: readonly T[],
  statuses: ReadonlyMap<string, StatusInfo>,
  today: number,
  reviewAsDone = false,
): Record<Bucket, T[]> {
  const out: Record<Bucket, T[]> = { overdue: [], today: [], week: [], later: [], none: [] };
  for (const issue of issues) {
    if (isOpen(issue, statuses, reviewAsDone)) out[bucketOf(issue.due_date, today)].push(issue);
  }
  for (const bucket of BUCKETS) out[bucket].sort(byUrgency);
  return out;
}
