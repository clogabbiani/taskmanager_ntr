import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb, migrationStatements } from "./harness";

let db: PGlite;

beforeAll(async () => {
  db = await createTestDb();
});

const published = async () =>
  (
    await db.query<{ tablename: string }>(
      `SELECT tablename FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' ORDER BY tablename`,
    )
  ).rows.map((r) => r.tablename);

describe("realtime publication (0004, 0005, 0007)", () => {
  it("publishes the tables the project views listen to", async () => {
    expect(await published()).toEqual([
      "attachments",
      "comments",
      "issue_assignees",
      "issue_labels",
      "issues",
      "notifications",
      "statuses",
    ]);
  });

  it("can be applied again without errors (tables already published are skipped)", async () => {
    const statements = migrationStatements().filter((s) => s.includes("supabase_realtime"));
    expect(statements.length).toBeGreaterThan(0);
    for (const statement of statements) await db.exec(statement);
    expect(await published()).toHaveLength(7);
  });
});
