import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import type { Exec } from "../../scripts/lib/import-apply";
import {
  checkSample,
  ImportRefusedError,
  planJiraImport,
  renderReport,
  runJiraImport,
  withEpicDates,
  type SampleExpectation,
} from "../../scripts/lib/jira-import";
import type { JiraExport, UserMapping } from "../../src/features/import/jira-parser";
import { createTestDb, queryLikePostgresJs } from "./harness";

const WS = "00000000-0000-0000-0000-0000000000a1";
const root = path.resolve(__dirname, "../..");
const read = <T>(file: string) => JSON.parse(readFileSync(path.join(root, file), "utf8")) as T;

const data = read<JiraExport>("migration/jira_export_nbi.json");
const mapping = read<UserMapping>("migration/user_mapping.json");
const sample = read<{ issues: SampleExpectation[] }>("migration/sample_check.json").issues;
const options = { data, mapping, workspaceSlug: "ntr-biosensors", projectKey: "NBI" };

let db: PGlite;
let exec: Exec;

const scalar = async <T>(sql: string, params: unknown[] = []) =>
  Object.values((await db.query<Record<string, T>>(sql, params)).rows[0]!)[0] as T;

/** Row counts of every table the import may touch. */
const snapshot = async () =>
  (
    await db.query(
      `SELECT (SELECT count(*) FROM issues)::int AS issues, (SELECT count(*) FROM users)::int AS users,
              (SELECT count(*) FROM labels)::int AS labels, (SELECT count(*) FROM activity_log)::int AS activity,
              (SELECT count(*) FROM workspace_members)::int AS members,
              (SELECT issue_counter FROM projects WHERE key = 'NBI') AS counter`,
    )
  ).rows[0];

beforeAll(async () => {
  db = await createTestDb();
  exec = async (sql, params = []) => (await queryLikePostgresJs(db, sql, params)) as never;
  // Supabase Auth: only Claudio has signed in. Edoardo has a seeded placeholder
  // row; the other two mapped users have no row at all.
  await db.exec(`CREATE TABLE auth.users (id uuid PRIMARY KEY)`);
  await db.exec(`INSERT INTO workspaces (id, name, slug) VALUES ('${WS}', 'NTR Biosensors', 'ntr-biosensors')`);
  for (const [email, name, signedIn] of [
    ["c.gabbiani@ntrbiosensors.com", "Claudio Gabbiani", true],
    ["e.salamone@ntrbiosensors.com", "Edoardo Salamone", false],
  ] as const) {
    const id = await scalar<string>(`INSERT INTO users (email, display_name) VALUES ($1, $2) RETURNING id`, [
      email,
      name,
    ]);
    await db.query(`INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'admin')`, [WS, id]);
    if (signedIn) await db.query(`INSERT INTO auth.users (id) VALUES ($1)`, [id]);
  }
  await db.exec(
    `INSERT INTO projects (workspace_id, key, name, color) VALUES ('${WS}', 'NBI', 'NTR Biosensors - Italia', '#0ea5e9')`,
  );
  await db.exec(`INSERT INTO projects (workspace_id, key, name) VALUES ('${WS}', 'TST', 'Test')`);
});

describe("epic dates (ADR-011)", () => {
  const { issues, epicDates } = planJiraImport(data, mapping);

  it("spans the children when every child has both dates", () => {
    expect(epicDates.dated).toHaveLength(9);
    expect(epicDates.dated).toContainEqual({ key: "NBI-8", startDate: "2025-11-04", dueDate: "2026-06-24" });
    const epic = issues.find((i) => i.key === "NBI-8")!;
    expect([epic.startDate, epic.dueDate, epic.progress]).toEqual(["2025-11-04", "2026-06-24", 0]);
  });

  it("leaves an epic without dates when a child lacks one", () => {
    expect(epicDates.skipped.map((e) => e.key).sort()).toEqual(["NBI-11", "NBI-3", "NBI-4"]);
    expect(epicDates.skipped.find((e) => e.key === "NBI-3")!.childrenWithoutDates.sort()).toEqual(["NBI-78", "NBI-79"]);
    expect(issues.find((i) => i.key === "NBI-3")).toMatchObject({ startDate: null, dueDate: null });
  });

  it("leaves an epic without children alone", () => {
    const epic = issues.find((i) => i.type === "epic")!;
    expect(withEpicDates([epic]).epicDates.skipped).toEqual([{ key: epic.key, children: 0, childrenWithoutDates: [] }]);
  });
});

describe("pnpm import:jira (dry run)", () => {
  it("reports the 77 issues of the real export and writes nothing", async () => {
    const before = await snapshot();
    const run = await runJiraImport(exec, { ...options, apply: false });
    expect(await snapshot()).toEqual(before);
    expect(run.applied).toBeNull();
    expect(run.plan.report).toMatchObject({ total: 77, byType: { epic: 12, task: 65, subtask: 0 } });
    expect(run.target).toMatchObject({
      existingIssues: 0,
      signInKnown: true,
      labelsToCreate: ["In linea", "Obiettivo"],
      missingStatuses: [],
    });
    expect(Object.fromEntries(run.target.users.map((u) => [u.email, u.state]))).toEqual({
      "c.gabbiani@ntrbiosensors.com": "active",
      "e.salamone@ntrbiosensors.com": "pending",
      "m.brunengo@ntrbiosensors.com": "missing",
      "n.ferrante@ntrbiosensors.com": "missing",
    });

    const report = renderReport(run, { date: "2026-12-03", projectKey: "NBI", mode: "dry-run" });
    expect(report).toContain("dry-run (nessuna scrittura)");
    expect(report).toContain("| task | 25 | 8 | 32 | 65 |");
    expect(report).toContain("| epic | 0 | 3 | 9 | 12 |");
    expect(report).toContain("Stati del progetto senza issue dopo l'import: Review.");
    expect(report).toContain('| Assegnatari originali | indiani | collaboratore esterno "Indiani dev" |');
    expect(report).toContain("| Assegnatario Jira | Merk | utente m.brunengo@ntrbiosensors.com | 9 |");
    expect(report).toContain("Edoardo Salamone <e.salamone@ntrbiosensors.com> (admin): in attesa del primo accesso");
    expect(report).toContain("In linea (");
    expect(report).toContain("— da creare");
    expect(report).toContain("NBI-3: NBI-78, NBI-79");
  });

  it("runs from the command line without a database and saves the report", () => {
    const tsx = path.join(root, "node_modules/tsx/dist/cli.mjs");
    const out = execFileSync(process.execPath, [tsx, "scripts/import-jira.ts", "--project", "NBI"], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, DATABASE_URL: "" },
    });
    expect(out).toContain("77 issue");
    expect(out).toContain("nessuna scrittura");
    expect(
      readdirSync(path.join(root, "migration/reports")).some((f) => /^import-\d{4}-\d{2}-\d{2}\.md$/.test(f)),
    ).toBe(true);
  }, 60_000);

  it("refuses --apply without a database", () => {
    const tsx = path.join(root, "node_modules/tsx/dist/cli.mjs");
    let status = 0;
    try {
      execFileSync(process.execPath, [tsx, "scripts/import-jira.ts", "--project", "NBI", "--apply"], {
        cwd: root,
        encoding: "utf8",
        stdio: "pipe",
        env: { ...process.env, DATABASE_URL: "" },
      });
    } catch (err) {
      status = (err as { status: number }).status;
    }
    expect(status).toBe(2);
  }, 60_000);
});

describe("pnpm import:jira --apply", () => {
  it("imports the 77 issues, keeps the Jira numbers and creates the pending users", async () => {
    const run = await runJiraImport(exec, { ...options, apply: true });
    expect(run.applied).toMatchObject({ inserted: 77, updated: 0, unknownEmails: [], unknownStatuses: [] });
    expect(run.applied!.pendingUsersCreated.sort()).toEqual([
      "m.brunengo@ntrbiosensors.com",
      "n.ferrante@ntrbiosensors.com",
    ]);

    const p = run.target.project.id;
    expect(await scalar(`SELECT count(*)::int FROM issues WHERE project_id = $1`, [p])).toBe(77);
    expect(await scalar(`SELECT count(*)::int FROM issues WHERE project_id <> $1`, [p])).toBe(0);
    expect(await scalar(`SELECT issue_counter FROM projects WHERE id = $1`, [p])).toBe(
      Math.max(...data.issues.map((i) => Number(i.key.split("-")[1]))),
    );
    expect(await scalar(`SELECT name FROM projects WHERE id = $1`, [p])).toBe("NTR Biosensors - Italia");
    expect(await scalar(`SELECT string_agg(name, ',' ORDER BY name) FROM labels WHERE workspace_id = $1`, [WS])).toBe(
      "In linea,Obiettivo",
    );
    // "Review" stays empty (CLAUDE.md §7).
    expect(
      await scalar(
        `SELECT count(*)::int FROM issues i JOIN statuses s ON s.id = i.status_id WHERE i.project_id = $1 AND s.name = 'Review'`,
        [p],
      ),
    ).toBe(0);
    // Pending users: member of the workspace with the mapped role, allow-listed, assigned.
    expect(
      await scalar(
        `SELECT m.role::text FROM workspace_members m JOIN users u ON u.id = m.user_id WHERE u.email = 'n.ferrante@ntrbiosensors.com'`,
      ),
    ).toBe("admin");
    expect(
      await scalar(
        `SELECT count(*)::int FROM issue_assignees a JOIN users u ON u.id = a.user_id WHERE u.email = 'm.brunengo@ntrbiosensors.com'`,
      ),
    ).toBeGreaterThanOrEqual(9);
    expect(
      await scalar(
        `SELECT count(*)::int FROM allowed_signins WHERE kind = 'email' AND value = 'n.ferrante@ntrbiosensors.com'`,
      ),
    ).toBe(1);
  });

  it("writes one `created` activity row per issue with the Jira key", async () => {
    expect(await scalar(`SELECT count(*)::int FROM activity_log`)).toBe(77);
    expect(
      await scalar(
        `SELECT (a.new_value ->> 'source') || ' ' || (a.new_value ->> 'key') FROM activity_log a JOIN issues i ON i.id = a.issue_id WHERE i.number = 41 AND a.action = 'created'`,
      ),
    ).toBe("jira NBI-41");
  });

  it("generates no notification", async () => {
    expect(await scalar(`SELECT count(*)::int FROM notifications`)).toBe(0);
    // Followers are still recorded, so later comments reach creator and assignees.
    expect(await scalar(`SELECT count(*)::int FROM issue_followers`)).toBeGreaterThan(77);
  });

  it("never calls the notification function from the import path", () => {
    for (const file of ["scripts/import-jira.ts", "scripts/lib/jira-import.ts", "scripts/lib/import-apply.ts"]) {
      const code = readFileSync(path.join(root, file), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      expect(code, file).not.toMatch(/notify_issue_event|INSERT INTO notifications|features\/notifications/i);
    }
  });

  it("passes the sample check: 10 issues, every field ✓", async () => {
    const p = await scalar<string>(`SELECT id FROM projects WHERE key = 'NBI'`);
    const rows = await checkSample(exec, p, sample);
    expect(rows.map((r) => r.key)).toEqual([
      "NBI-3", "NBI-26", "NBI-40", "NBI-28", "NBI-27", "NBI-8", "NBI-49", "NBI-51", "NBI-50", "NBI-53",
    ]); // prettier-ignore
    expect(rows.flatMap((r) => r.cells.filter((c) => !c.ok).map((c) => `${r.key}.${c.field}: ${c.found}`))).toEqual([]);
    expect(rows.every((r) => r.cells.length === 10)).toBe(true);
  });

  it("flags a value that differs and an issue that is missing", async () => {
    const p = await scalar<string>(`SELECT id FROM projects WHERE key = 'NBI'`);
    const rows = await checkSample(exec, p, [
      { ...sample[1]!, progress: 91 },
      { ...sample[1]!, key: "NBI-999" },
    ]);
    expect(rows[0]!.ok).toBe(false);
    expect(rows[0]!.cells.filter((c) => !c.ok).map((c) => c.field)).toEqual(["progress"]);
    expect(rows[1]!.cells.every((c) => !c.ok && c.found === "(assente)")).toBe(true);
  });

  it("refuses a project that already has issues and writes nothing", async () => {
    const before = await snapshot();
    await db.exec(`UPDATE issues SET title = 'edited in TASKME' WHERE number = 41`);
    await expect(runJiraImport(exec, { ...options, apply: true })).rejects.toThrow(ImportRefusedError);
    await expect(runJiraImport(exec, { ...options, apply: true })).rejects.toThrow(/contiene già 77 issue/);
    expect(await snapshot()).toEqual(before);
    expect(await scalar(`SELECT title FROM issues WHERE number = 41`)).toBe("edited in TASKME");
  });

  it("is idempotent with --force: 0 created, 77 updated", async () => {
    const run = await runJiraImport(exec, { ...options, apply: true, force: true });
    expect(run.applied).toMatchObject({ inserted: 0, updated: 77, pendingUsersCreated: [] });
    expect(await scalar(`SELECT count(*)::int FROM issues`)).toBe(77);
    expect(await scalar(`SELECT count(*)::int FROM activity_log`)).toBe(77);
    expect(await scalar(`SELECT count(*)::int FROM users`)).toBe(4);
    expect(await scalar(`SELECT count(*)::int FROM labels`)).toBe(2);
    expect(await scalar(`SELECT count(*)::int FROM notifications`)).toBe(0);
    expect(await scalar(`SELECT title FROM issues WHERE number = 41`)).toBe("Setup ambiente GCP");
  });

  it("refuses an unknown or archived project", async () => {
    await expect(runJiraImport(exec, { ...options, projectKey: "PN", apply: false })).rejects.toThrow(/non trovato/);
    await db.exec(`UPDATE projects SET archived_at = now() WHERE key = 'TST'`);
    await expect(runJiraImport(exec, { ...options, projectKey: "TST", apply: true })).rejects.toThrow(/archiviato/);
  });
});
