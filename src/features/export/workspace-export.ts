/**
 * Full export of a workspace as JSON (CLAUDE.md §6.5). The same code serves
 * the download in Impostazioni → Dati (the user's client: RLS returns only what
 * they can read) and the weekly backup (service role: everything).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CsvIssue } from "./csv";

export const EXPORT_VERSION = 1;

/** PostgREST returns at most 1000 rows per request (supabase/config.toml: max_rows). */
const PAGE = 1000;

type Row = Record<string, unknown>;

/** Reads every row of a query, a page at a time, in a stable order. */
async function all(
  build: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as Row[];
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

/** Rows of `table` whose `column` is one of `values`, in chunks that fit a URL. */
async function byIds(
  supabase: SupabaseClient,
  table: string,
  select: string,
  column: string,
  values: readonly string[],
  order: string,
): Promise<Row[]> {
  const rows: Row[] = [];
  for (let i = 0; i < values.length; i += 100) {
    const chunk = values.slice(i, i + 100);
    rows.push(
      ...(await all((from, to) =>
        supabase.from(table).select(select).in(column, chunk).order(order).order(column).range(from, to),
      )),
    );
  }
  return rows;
}

export type WorkspaceExport = {
  version: number;
  exported_at: string;
  /** "user": what one member can read. "backup": the whole workspace. */
  scope: "user" | "backup";
  workspace: Row | null;
  members: Row[];
  projects: Row[];
  project_members: Row[];
  statuses: Row[];
  labels: Row[];
  issues: Row[];
  issue_assignees: Row[];
  issue_labels: Row[];
  issue_links: Row[];
  comments: Row[];
  /** Metadata only: the files stay in Storage. */
  attachments: Row[];
  activity_log: Row[];
  saved_views: Row[];
  /** Backup only: who follows what, allow-list, notification preferences. */
  issue_followers?: Row[];
  allowed_signins?: Row[];
  notification_prefs?: Row[];
};

export async function buildWorkspaceExport(
  supabase: SupabaseClient,
  workspaceId: string,
  scope: WorkspaceExport["scope"],
  now: Date = new Date(),
): Promise<WorkspaceExport> {
  const one = async (table: string, column: string) =>
    all((from, to) => supabase.from(table).select("*").eq(column, workspaceId).order("created_at").range(from, to));

  const { data: workspace } = await supabase.from("workspaces").select("*").eq("id", workspaceId).maybeSingle();
  const members = await all((from, to) =>
    supabase
      .from("workspace_members")
      .select("role, joined_at, users(id, email, display_name, avatar_url, created_at)")
      .eq("workspace_id", workspaceId)
      .order("joined_at")
      .range(from, to),
  );
  const projects = await one("projects", "workspace_id");
  const labels = await one("labels", "workspace_id");
  const saved_views = await one("saved_views", "workspace_id");

  const projectIds = projects.map((p) => p.id as string);
  const project_members = await byIds(supabase, "project_members", "*", "project_id", projectIds, "created_at");
  const statuses = await byIds(supabase, "statuses", "*", "project_id", projectIds, "position");
  const issues = await byIds(
    supabase,
    "issues",
    "id, project_id, number, type, parent_id, title, description_md, status_id, priority, start_date, due_date, planned_days, progress, risk, external_collaborators, rank, created_by, archived_at, created_at, updated_at",
    "project_id",
    projectIds,
    "number",
  );

  const issueIds = issues.map((i) => i.id as string);
  const ofIssues = (table: string, select: string, column = "issue_id", order = "created_at") =>
    byIds(supabase, table, select, column, issueIds, order);

  const result: WorkspaceExport = {
    version: EXPORT_VERSION,
    exported_at: now.toISOString(),
    scope,
    workspace: (workspace as Row | null) ?? null,
    members,
    projects,
    project_members,
    statuses,
    labels,
    issues,
    issue_assignees: await ofIssues("issue_assignees", "issue_id, user_id, created_at"),
    issue_labels: await ofIssues("issue_labels", "issue_id, label_id, created_at"),
    issue_links: await ofIssues("issue_links", "*", "from_issue_id"),
    comments: await ofIssues(
      "comments",
      "id, issue_id, author_id, body_md, edited_at, archived_at, created_at, updated_at",
    ),
    attachments: await ofIssues("attachments", "*"),
    activity_log: await ofIssues("activity_log", "*"),
    saved_views,
  };

  if (scope === "backup") {
    result.issue_followers = await ofIssues("issue_followers", "*");
    result.allowed_signins = await one("allowed_signins", "workspace_id");
    const userIds = members
      .map((m) => (m.users as { id: string } | null)?.id)
      .filter((id): id is string => Boolean(id));
    result.notification_prefs = await byIds(supabase, "notification_prefs", "*", "user_id", userIds, "created_at");
  }
  return result;
}

/** Issues of one project in the shape of the CSV, names resolved. */
export async function loadCsvIssues(supabase: SupabaseClient, projectId: string): Promise<CsvIssue[]> {
  const rows = await all((from, to) =>
    supabase
      .from("issues")
      .select(
        "id, number, title, type, parent_id, priority, start_date, due_date, planned_days, progress, computed_progress, risk, external_collaborators, created_at, updated_at, archived_at, statuses(name), issue_assignees(users(display_name)), issue_labels(labels(name))",
      )
      .eq("project_id", projectId)
      .order("number")
      .range(from, to),
  );
  const numberById = new Map(rows.map((r) => [r.id as string, r.number as number]));
  return rows.map((r) => {
    const raw = r as unknown as Omit<CsvIssue, "parent_number" | "status_name" | "assignees" | "labels"> & {
      parent_id: string | null;
      computed_progress: number | null;
      statuses: { name: string } | null;
      issue_assignees: { users: { display_name: string } | null }[] | null;
      issue_labels: { labels: { name: string } | null }[] | null;
    };
    return {
      number: raw.number,
      title: raw.title,
      type: raw.type,
      parent_number: raw.parent_id ? (numberById.get(raw.parent_id) ?? null) : null,
      status_name: raw.statuses?.name ?? "",
      priority: raw.priority,
      assignees: (raw.issue_assignees ?? []).map((a) => a.users?.display_name).filter((n): n is string => Boolean(n)),
      labels: (raw.issue_labels ?? []).map((l) => l.labels?.name).filter((n): n is string => Boolean(n)),
      start_date: raw.start_date,
      due_date: raw.due_date,
      planned_days: raw.planned_days,
      // An epic's progress is computed from its children (CLAUDE.md §3.3).
      progress: raw.type === "epic" ? (raw.computed_progress ?? 0) : raw.progress,
      risk: raw.risk,
      external_collaborators: raw.external_collaborators ?? [],
      created_at: raw.created_at,
      updated_at: raw.updated_at,
      archived_at: raw.archived_at,
    };
  });
}
