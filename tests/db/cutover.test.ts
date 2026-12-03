/**
 * The SQL statements docs/CUTOVER.md asks Claudio to run by hand in the
 * Supabase SQL editor, exercised on the real migrations.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import type { Exec } from "../../scripts/lib/import-apply";
import { runJiraImport } from "../../scripts/lib/jira-import";
import type { JiraExport, UserMapping } from "../../src/features/import/jira-parser";
import { createTestDb, queryLikePostgresJs } from "./harness";

const WS = "00000000-0000-0000-0000-0000000000a1";
const root = path.resolve(__dirname, "../..");
const read = <T>(file: string) => JSON.parse(readFileSync(path.join(root, file), "utf8")) as T;
const data = read<JiraExport>("migration/jira_export_nbi.json");
const mapping = read<UserMapping>("migration/user_mapping.json");
const runbook = readFileSync(path.join(root, "docs/CUTOVER.md"), "utf8");

let db: PGlite;
let exec: Exec;
const count = async (sql: string) => Number(Object.values((await db.query<Record<string, unknown>>(sql)).rows[0]!)[0]);

beforeAll(async () => {
  db = await createTestDb();
  exec = async (sql, params = []) => (await queryLikePostgresJs(db, sql, params)) as never;
  await db.exec(`INSERT INTO workspaces (id, name, slug) VALUES ('${WS}', 'NTR Biosensors', 'ntr-biosensors')`);
  for (const key of ["NBI", "DEMO", "TST"]) {
    await db.exec(`INSERT INTO projects (workspace_id, key, name) VALUES ('${WS}', '${key}', '${key}')`);
  }
  for (const projectKey of ["NBI", "DEMO"]) {
    await runJiraImport(exec, { data, mapping, workspaceSlug: "ntr-biosensors", projectKey, apply: true });
  }
  // DEMO has been used: a comment and an attachment row hang off one of its issues.
  await db.exec(`
    INSERT INTO comments (issue_id, author_id, body_md, body_text)
    SELECT i.id, i.created_by, 'prova', 'prova' FROM issues i JOIN projects p ON p.id = i.project_id
    WHERE p.key = 'DEMO' AND i.number = 41;
    INSERT INTO attachments (issue_id, uploaded_by, storage_path, file_name, mime_type, size_bytes)
    SELECT i.id, i.created_by, 'workspace/x/issue/' || i.id || '/a-file.pdf', 'file.pdf', 'application/pdf', 10
    FROM issues i JOIN projects p ON p.id = i.project_id WHERE p.key = 'DEMO' AND i.number = 41;
  `);
});

/** The fenced or inline SQL of the runbook that starts with the given words. */
function runbookSql(start: string): string {
  const index = runbook.indexOf(start);
  expect(index, `"${start}" is in docs/CUTOVER.md`).toBeGreaterThan(-1);
  const end = Math.min(...["```", "`"].map((mark) => runbook.indexOf(mark, index)).filter((i) => i > -1));
  return runbook.slice(index, end);
}

describe("docs/CUTOVER.md, step 9: hard delete of DEMO and TST", () => {
  it("the check query lists the two projects with their issues", async () => {
    await db.exec(`UPDATE projects SET archived_at = now() WHERE key IN ('DEMO', 'TST')`);
    const rows = (await db.query<{ key: string; issue: number }>(runbookSql("select p.key, p.name"))).rows;
    expect(rows.map((r) => [r.key, Number(r.issue)]).sort()).toEqual([
      ["DEMO", 77],
      ["TST", 0],
    ]);
  });

  it("the delete removes them with everything attached and leaves NBI alone", async () => {
    await db.exec(runbookSql("delete from projects where key in"));
    expect(await count(`SELECT count(*) FROM projects`)).toBe(1);
    expect(await count(`SELECT count(*) FROM issues`)).toBe(77);
    expect(
      await count(`SELECT count(*) FROM issues i JOIN projects p ON p.id = i.project_id WHERE p.key = 'NBI'`),
    ).toBe(77);
    expect(await count(`SELECT count(*) FROM comments`)).toBe(0);
    expect(await count(`SELECT count(*) FROM attachments`)).toBe(0);
    expect(await count(`SELECT count(*) FROM activity_log`)).toBe(77);
    expect(await count(`SELECT count(*) FROM statuses`)).toBe(4);
  });

  it("does not delete a project that is not archived", async () => {
    await db.exec(`INSERT INTO projects (workspace_id, key, name) VALUES ('${WS}', 'TST', 'TST')`);
    await db.exec(runbookSql("delete from projects where key in"));
    expect(await count(`SELECT count(*) FROM projects WHERE key = 'TST'`)).toBe(1);
  });
});

describe("docs/CUTOVER.md, starting the import again from zero", () => {
  it("empties NBI and the import runs again without --force", async () => {
    await db.exec(runbookSql("delete from issues where project_id = (select id from projects where key = 'NBI')"));
    expect(await count(`SELECT count(*) FROM issues`)).toBe(0);
    expect(await count(`SELECT issue_counter FROM projects WHERE key = 'NBI'`)).toBe(0);
    const run = await runJiraImport(exec, {
      data,
      mapping,
      workspaceSlug: "ntr-biosensors",
      projectKey: "NBI",
      apply: true,
    });
    expect(run.applied).toMatchObject({ inserted: 77, updated: 0 });
  });
});
