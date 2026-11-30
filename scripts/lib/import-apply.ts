/**
 * Writes a planned import (src/features/import/jira-parser.ts) to the database.
 * Idempotent: issues are upserted on (project, number). Runs through a minimal
 * `exec(sql, params)` so the same code works with postgres.js (scripts) and
 * PGlite (tests). Meant for direct connections that bypass RLS.
 */
import type { ImportedIssue } from "../../src/features/import/jira-parser";
import { jsonArg, jsonParam } from "./json-param";

export type Exec = <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>;

export type ApplyOptions = {
  workspaceId: string;
  project: { key: string; name: string; color: string };
  issues: ImportedIssue[];
  labels: string[];
  /** Deletes every issue of the project first. */
  reset?: boolean;
  /** Written to the `created` activity row: { source, key }. */
  source: string;
};

export type ApplyResult = {
  projectId: string;
  inserted: number;
  updated: number;
  /** Assignee emails without a TASKME user: added to external collaborators instead. */
  unknownEmails: string[];
  unknownStatuses: string[];
};

const LABEL_COLORS = ["#0ea5e9", "#22c55e", "#f59e0b", "#a855f7", "#ef4444", "#14b8a6"];

export async function applyImport(exec: Exec, options: ApplyOptions): Promise<ApplyResult> {
  const { workspaceId, project, issues, labels, source } = options;

  // Default statuses are created by the projects_default_statuses trigger.
  const [p] = await exec<{ id: string }>(
    `INSERT INTO projects (workspace_id, key, name, color, is_private)
     VALUES ($1, $2, $3, $4, false)
     ON CONFLICT (workspace_id, key) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`,
    [workspaceId, project.key, project.name, project.color],
  );
  const projectId = p!.id;

  if (options.reset) {
    await exec(`DELETE FROM issues WHERE project_id = $1`, [projectId]);
    await exec(`UPDATE projects SET issue_counter = 0 WHERE id = $1`, [projectId]);
  }

  const existingLabels = await exec<{ id: string; name: string }>(
    `SELECT id, name FROM labels WHERE workspace_id = $1`,
    [workspaceId],
  );
  const labelId = new Map(existingLabels.map((l) => [l.name.toLowerCase(), l.id]));
  for (const [index, name] of labels.entries()) {
    if (labelId.has(name.toLowerCase())) continue;
    const [row] = await exec<{ id: string }>(
      `INSERT INTO labels (workspace_id, name, color) VALUES ($1, $2, $3) RETURNING id`,
      [workspaceId, name, LABEL_COLORS[index % LABEL_COLORS.length]],
    );
    labelId.set(name.toLowerCase(), row!.id);
  }

  const users = await exec<{ id: string; email: string }>(
    `SELECT u.id, u.email FROM users u JOIN workspace_members m ON m.user_id = u.id WHERE m.workspace_id = $1`,
    [workspaceId],
  );
  const userId = new Map(users.map((u) => [u.email.toLowerCase(), u.id]));

  const statuses = await exec<{ id: string; name: string; category: string }>(
    `SELECT id, name, category FROM statuses WHERE project_id = $1 ORDER BY position`,
    [projectId],
  );
  const statusId = new Map(statuses.map((s) => [s.name.toLowerCase(), s.id]));
  const fallbackStatus = statuses.find((s) => s.category === "todo")!.id;

  const unknownEmails = new Set<string>();
  const unknownStatuses = new Set<string>();
  const rows = issues.map((i) => {
    const known = i.assigneeEmails.filter((e) => userId.has(e));
    const missing = i.assigneeEmails.filter((e) => !userId.has(e));
    missing.forEach((e) => unknownEmails.add(e));
    const status = statusId.get(i.statusName.toLowerCase());
    if (!status) unknownStatuses.add(i.statusName);
    return {
      number: i.number,
      type: i.type,
      parent_number: i.parentNumber,
      title: i.title,
      description: i.description,
      status_id: status ?? fallbackStatus,
      priority: i.priority,
      start_date: i.startDate,
      due_date: i.dueDate,
      planned_days: i.plannedDays,
      progress: i.progress,
      risk: i.risk,
      external_collaborators: [...new Set([...i.externalCollaborators, ...missing])],
      rank: i.rank,
      created_by: (i.createdByEmail && userId.get(i.createdByEmail)) || null,
      created_at: i.createdAt,
      updated_at: i.updatedAt,
      key: i.key,
      assignee_ids: known.map((e) => userId.get(e)!),
      label_ids: i.labels.map((l) => labelId.get(l.toLowerCase())!),
    };
  });

  let inserted = 0;
  let updated = 0;
  // Parents first: the hierarchy trigger needs them in place.
  for (const type of ["epic", "task", "subtask"] as const) {
    const batch = rows.filter((r) => r.type === type);
    if (batch.length === 0) continue;
    const result = await exec<{ id: string; number: number; inserted: boolean }>(
      `INSERT INTO issues (project_id, number, type, parent_id, title, description_md, description_text, status_id,
                           priority, start_date, due_date, planned_days, progress, risk, external_collaborators,
                           rank, created_by, created_at, updated_at)
       SELECT $1::uuid, x.number, x.type::issue_type, parent.id, x.title, x.description, x.description, x.status_id,
              x.priority::issue_priority, x.start_date, x.due_date, x.planned_days, x.progress, x.risk::issue_risk,
              ARRAY(SELECT jsonb_array_elements_text(x.external_collaborators)), x.rank, x.created_by,
              x.created_at, x.updated_at
       FROM jsonb_to_recordset(${jsonArg(2)}) AS x(
              number int, type text, parent_number int, title text, description text, status_id uuid, priority text,
              start_date date, due_date date, planned_days int, progress smallint, risk text,
              external_collaborators jsonb, rank text, created_by uuid, created_at timestamptz, updated_at timestamptz)
       LEFT JOIN issues parent ON parent.project_id = $1::uuid AND parent.number = x.parent_number
       ON CONFLICT (project_id, number) DO UPDATE SET
         type = EXCLUDED.type, parent_id = EXCLUDED.parent_id, title = EXCLUDED.title,
         description_md = EXCLUDED.description_md, description_text = EXCLUDED.description_text,
         status_id = EXCLUDED.status_id, priority = EXCLUDED.priority, start_date = EXCLUDED.start_date,
         due_date = EXCLUDED.due_date, planned_days = EXCLUDED.planned_days, progress = EXCLUDED.progress,
         risk = EXCLUDED.risk, external_collaborators = EXCLUDED.external_collaborators, rank = EXCLUDED.rank,
         created_by = EXCLUDED.created_by, created_at = EXCLUDED.created_at, archived_at = NULL
       RETURNING id, number, (xmax = 0) AS inserted`,
      [projectId, jsonParam(batch)],
    );
    inserted += result.filter((r) => r.inserted).length;
    updated += result.filter((r) => !r.inserted).length;

    const idOf = new Map(result.map((r) => [r.number, r.id]));
    const ids = result.map((r) => r.id);
    await exec(`DELETE FROM issue_assignees WHERE issue_id = ANY($1::uuid[])`, [ids]);
    await exec(`DELETE FROM issue_labels WHERE issue_id = ANY($1::uuid[])`, [ids]);
    const assignees = batch.flatMap((r) =>
      r.assignee_ids.map((user_id) => ({ issue_id: idOf.get(r.number), user_id })),
    );
    const issueLabels = batch.flatMap((r) =>
      r.label_ids.map((label_id) => ({ issue_id: idOf.get(r.number), label_id })),
    );
    await exec(
      `INSERT INTO issue_assignees (issue_id, user_id)
       SELECT issue_id, user_id FROM jsonb_to_recordset(${jsonArg(1)}) AS x(issue_id uuid, user_id uuid)
       ON CONFLICT DO NOTHING`,
      [jsonParam(assignees)],
    );
    await exec(
      `INSERT INTO issue_labels (issue_id, label_id)
       SELECT issue_id, label_id FROM jsonb_to_recordset(${jsonArg(1)}) AS x(issue_id uuid, label_id uuid)
       ON CONFLICT DO NOTHING`,
      [jsonParam(issueLabels)],
    );
    const created = result
      .filter((r) => r.inserted)
      .map((r) => {
        const row = batch.find((b) => b.number === r.number)!;
        return {
          issue_id: r.id,
          actor_id: row.created_by,
          new_value: { source, key: row.key },
          created_at: row.created_at,
        };
      });
    await exec(
      `INSERT INTO activity_log (issue_id, actor_id, action, new_value, created_at)
       SELECT issue_id, actor_id, 'created', new_value, created_at
       FROM jsonb_to_recordset(${jsonArg(1)}) AS x(issue_id uuid, actor_id uuid, new_value jsonb, created_at timestamptz)`,
      [jsonParam(created)],
    );
  }

  // Forced numbers: realign the counter to the highest one (§3.3).
  await exec(
    `UPDATE projects SET issue_counter = GREATEST(issue_counter, COALESCE(
       (SELECT max(number) FROM issues WHERE project_id = $1), 0)) WHERE id = $1`,
    [projectId],
  );

  return {
    projectId,
    inserted,
    updated,
    unknownEmails: [...unknownEmails].sort(),
    unknownStatuses: [...unknownStatuses].sort(),
  };
}
