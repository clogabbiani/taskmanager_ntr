import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { inflate } from "../../scripts/lib/demo-plan";
import { applyImport, type Exec } from "../../scripts/lib/import-apply";
import { planImport, type JiraExport, type UserMapping } from "../../src/features/import/jira-parser";
import { jsonArg, jsonParam } from "../../scripts/lib/json-param";
import { createTestDb, queryLikePostgresJs } from "./harness";

const WS = "00000000-0000-0000-0000-0000000000a1";
const root = path.resolve(__dirname, "../..");
const read = <T>(file: string) => JSON.parse(readFileSync(path.join(root, file), "utf8")) as T;

const mapping = read<UserMapping>("migration/user_mapping.json");
const plan = planImport(read<JiraExport>("migration/jira_export_nbi.json"), mapping);
const project = { key: "DEMO", name: "Demo", color: "#f97316" };

let db: PGlite;
let exec: Exec;

const scalar = async <T>(sql: string, params: unknown[] = []) =>
  Object.values((await db.query<Record<string, T>>(sql, params)).rows[0]!)[0] as T;

beforeAll(async () => {
  db = await createTestDb();
  // Parameters bound as postgres.js binds them, the driver of the real script.
  exec = async (sql, params = []) => (await queryLikePostgresJs(db, sql, params)) as never;
  await db.exec(`INSERT INTO workspaces (id, name, slug) VALUES ('${WS}', 'NTR Biosensors', 'ntr-biosensors')`);
  // Every mapped user with an email exists, except the last one (falls back to external collaborators).
  const users = mapping.users.filter((u) => u.email).slice(0, -1);
  for (const u of users) {
    const id = await scalar<string>(`INSERT INTO users (email, display_name) VALUES ($1, $2) RETURNING id`, [
      u.email!.toLowerCase(),
      u.jira_display_name,
    ]);
    await db.query(`INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'admin')`, [WS, id]);
  }
  await db.exec(`INSERT INTO projects (workspace_id, key, name) VALUES ('${WS}', 'NBI', 'NBI')`);
});

describe("JSON parameters (scripts/lib/json-param)", () => {
  const rows = [{ n: 1 }, { n: 2 }];

  it("reach jsonb_to_recordset as an array with the postgres.js binding", async () => {
    const result = await exec<{ n: number }>(`SELECT n FROM jsonb_to_recordset(${jsonArg(1)}) AS x(n int)`, [
      jsonParam(rows),
    ]);
    expect(result).toEqual(rows);
  });

  it("would break with a stringified payload bound to a jsonb placeholder", async () => {
    await expect(
      exec(`SELECT n FROM jsonb_to_recordset($1::jsonb) AS x(n int)`, [JSON.stringify(rows)]),
    ).rejects.toThrow(/non-array/);
  });
});

describe("pnpm db:seed:demo --dry-run", () => {
  it("prints the report without a database", () => {
    const tsx = path.join(root, "node_modules/tsx/dist/cli.mjs");
    const out = execFileSync(process.execPath, [tsx, "scripts/seed-demo.ts", "--dry-run"], {
      cwd: root,
      encoding: "utf8",
      // Empty on purpose: a dry run must not need (or reach) the database.
      env: { ...process.env, DATABASE_URL: "" },
    });
    expect(out).toContain("77 issue");
    expect(out).toContain("epic 12, task 65");
    expect(out).toContain("Dry run");
  }, 60_000);
});

describe("applyImport (pnpm db:seed:demo)", () => {
  it("creates the DEMO project with the 77 mapped issues", async () => {
    const result = await applyImport(exec, {
      workspaceId: WS,
      project,
      issues: plan.issues,
      labels: plan.labels,
      source: "jira-demo",
    });
    expect(result).toMatchObject({ inserted: 77, updated: 0, unknownStatuses: [] });
    expect(result.unknownEmails).toHaveLength(1);

    const p = result.projectId;
    expect(await scalar(`SELECT count(*)::int FROM issues WHERE project_id = $1 AND type = 'epic'`, [p])).toBe(12);
    expect(await scalar(`SELECT count(*)::int FROM issues WHERE project_id = $1 AND type = 'task'`, [p])).toBe(65);
    expect(await scalar(`SELECT issue_counter FROM projects WHERE id = $1`, [p])).toBe(
      Math.max(...plan.issues.map((i) => i.number)),
    );
    expect(await scalar(`SELECT count(*)::int FROM labels WHERE workspace_id = $1`, [WS])).toBe(2);
    expect(await scalar(`SELECT count(*)::int FROM activity_log WHERE new_value ->> 'source' = 'jira-demo'`)).toBe(77);
    expect(await scalar(`SELECT count(*)::int FROM issues WHERE project_id <> $1`, [p])).toBe(0);
  });

  it("maps NBI-41 field by field", async () => {
    const row = (
      await db.query<Record<string, unknown>>(
        `SELECT i.title, i.type, i.progress, i.planned_days, i.risk, i.start_date::text, i.due_date::text,
                i.description_md, s.name AS status, parent.number AS parent, i.created_at,
                (SELECT count(*)::int FROM issue_assignees a WHERE a.issue_id = i.id) AS assignees
         FROM issues i JOIN projects p ON p.id = i.project_id JOIN statuses s ON s.id = i.status_id
         LEFT JOIN issues parent ON parent.id = i.parent_id
         WHERE p.key = 'DEMO' AND i.number = 41`,
      )
    ).rows[0]!;
    expect(row).toMatchObject({
      title: "Setup ambiente GCP",
      type: "task",
      progress: 100,
      planned_days: 20,
      risk: "low",
      start_date: "2025-11-01",
      due_date: "2025-11-21",
      description_md: null,
      status: "Done",
      parent: 7,
      assignees: 1,
    });
  });

  it("is idempotent", async () => {
    const result = await applyImport(exec, {
      workspaceId: WS,
      project,
      issues: plan.issues,
      labels: plan.labels,
      source: "jira-demo",
    });
    expect(result).toMatchObject({ inserted: 0, updated: 77 });
    expect(await scalar(`SELECT count(*)::int FROM issues WHERE project_id = $1`, [result.projectId])).toBe(77);
    expect(await scalar(`SELECT count(*)::int FROM activity_log`)).toBe(77);
    expect(await scalar(`SELECT count(*)::int FROM statuses WHERE project_id = $1`, [result.projectId])).toBe(4);
  });

  it("inflates to 500 issues and resets back to 77", async () => {
    const big = inflate(plan.issues, 500, "DEMO");
    expect(big).toHaveLength(500);
    expect(inflate(plan.issues, 500, "DEMO")).toEqual(big);
    const inflated = await applyImport(exec, {
      workspaceId: WS,
      project,
      issues: big,
      labels: plan.labels,
      source: "jira-demo",
    });
    expect(inflated).toMatchObject({ inserted: 423, updated: 77 });
    expect(
      await scalar(`SELECT count(*)::int FROM issues WHERE project_id = $1 AND type = 'subtask'`, [inflated.projectId]),
    ).toBeGreaterThan(0);

    const reset = await applyImport(exec, {
      workspaceId: WS,
      project,
      issues: plan.issues,
      labels: plan.labels,
      reset: true,
      source: "jira-demo",
    });
    expect(reset).toMatchObject({ inserted: 77, updated: 0 });
    expect(await scalar(`SELECT count(*)::int FROM issues WHERE project_id = $1`, [reset.projectId])).toBe(77);
  });
});
