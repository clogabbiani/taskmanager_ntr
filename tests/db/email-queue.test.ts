import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./harness";

/**
 * M3 PR 3 (ADR-009): the lock of the email queue. claim_notification_emails()
 * hands each notification to one run only, and is closed to clients.
 */
const WS = "00000000-0000-0000-0000-0000000000a1";
const ANNA = "00000000-0000-0000-0000-0000000000c1";
const BRUNO = "00000000-0000-0000-0000-0000000000c2";

let db: PGlite;
let issueId: string;

const claim = async (ids: string[]) =>
  (await db.query<{ id: string }>(`SELECT claim_notification_emails($1::uuid[]) AS id`, [ids])).rows.map((r) => r.id);

async function notification(kind = "comment"): Promise<string> {
  const r = await db.query<{ id: string }>(
    `INSERT INTO notifications (user_id, kind, issue_id, actor_id) VALUES ($1, $2::notification_kind, $3, $4) RETURNING id`,
    [BRUNO, kind, issueId, ANNA],
  );
  return r.rows[0]!.id;
}

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO workspaces (id, name, slug) VALUES ('${WS}', 'NTR', 'ntr');
    INSERT INTO users (id, email, display_name) VALUES ('${ANNA}', 'a@ntr.test', 'Anna'), ('${BRUNO}', 'b@ntr.test', 'Bruno');
    INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ('${WS}', '${ANNA}', 'admin'), ('${WS}', '${BRUNO}', 'member');
    INSERT INTO projects (workspace_id, key, name) VALUES ('${WS}', 'NBI', 'NBI');
  `);
  issueId = (
    await db.query<{ id: string }>(
      `INSERT INTO issues (project_id, number, type, title, status_id, created_by)
       SELECT p.id, 1, 'task', 'T', s.id, $1 FROM projects p JOIN statuses s ON s.project_id = p.id AND s.name = 'To Do'
       RETURNING id`,
      [ANNA],
    )
  ).rows[0]!.id;
});

beforeEach(async () => {
  await db.exec(`DELETE FROM notifications`);
});

describe("claim_notification_emails", () => {
  it("marks the notifications as emailed and returns them", async () => {
    const a = await notification();
    const b = await notification("mention");
    expect((await claim([a, b])).sort()).toEqual([a, b].sort());
    const rows = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM notifications WHERE emailed_at IS NOT NULL`,
    );
    expect(rows.rows[0]!.n).toBe(2);
  });

  it("gives each notification to one run only", async () => {
    const a = await notification();
    const b = await notification();
    // Two runs selected the same rows; the second one finds them taken.
    expect(await claim([a, b])).toHaveLength(2);
    expect(await claim([a, b])).toEqual([]);

    // A later run with a new notification gets only the new one.
    const c = await notification();
    expect(await claim([a, b, c])).toEqual([c]);
  });

  it("does not claim what was read between selection and lock", async () => {
    const a = await notification();
    const b = await notification();
    await db.query(`UPDATE notifications SET read_at = now() WHERE id = $1`, [a]);
    expect(await claim([a, b])).toEqual([b]);
    const read = await db.query<{ emailed_at: string | null }>(`SELECT emailed_at FROM notifications WHERE id = $1`, [
      a,
    ]);
    expect(read.rows[0]!.emailed_at).toBeNull();
  });

  it("can be released and claimed again after a failed send", async () => {
    const a = await notification();
    expect(await claim([a])).toEqual([a]);
    await db.query(`UPDATE notifications SET emailed_at = NULL WHERE id = $1`, [a]);
    expect(await claim([a])).toEqual([a]);
  });

  it("ignores unknown ids and an empty list", async () => {
    expect(await claim([])).toEqual([]);
    expect(await claim(["00000000-0000-0000-0000-00000000dead"])).toEqual([]);
  });

  it("is not callable by signed-in users: only the job (service role)", async () => {
    const a = await notification();
    await expect(
      asUser(db, { sub: BRUNO, email: "b@ntr.test" }, () =>
        db.query(`SELECT claim_notification_emails($1::uuid[])`, [[a]]),
      ),
    ).rejects.toThrow(/permission denied/);
    const granted = await db.query<{ grantee: string }>(
      `SELECT grantee FROM information_schema.routine_privileges
       WHERE routine_name = 'claim_notification_emails' AND privilege_type = 'EXECUTE' ORDER BY grantee`,
    );
    const grantees = granted.rows.map((r) => r.grantee);
    expect(grantees).toContain("service_role");
    expect(grantees).not.toContain("authenticated");
    expect(grantees).not.toContain("anon");
    expect(grantees).not.toContain("PUBLIC");
  });
});

describe("bucket backups", () => {
  it("is private and has no policy: clients cannot read or write it", async () => {
    const bucket = await db.query(`SELECT public FROM storage.buckets WHERE id = 'backups'`);
    expect(bucket.rows).toEqual([{ public: false }]);
    await db.exec(`INSERT INTO storage.objects (bucket_id, name) VALUES ('backups', 'ntr/2026-12-01.json')`);
    const seen = await asUser(
      db,
      { sub: ANNA, email: "a@ntr.test" },
      async () => (await db.query(`SELECT name FROM storage.objects WHERE bucket_id = 'backups'`)).rows,
    );
    expect(seen).toEqual([]);
    await expect(
      asUser(db, { sub: ANNA, email: "a@ntr.test" }, () =>
        db.query(`INSERT INTO storage.objects (bucket_id, name) VALUES ('backups', 'ntr/evil.json')`),
      ),
    ).rejects.toThrow(/row-level security/);
  });
});
