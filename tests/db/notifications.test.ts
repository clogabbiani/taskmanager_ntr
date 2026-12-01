import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { asUser, createTestDb, migrationStatements } from "./harness";

/**
 * M3 PR 2 (ADR-008): who follows an issue, who notify_issue_event() notifies
 * for each kind, and the RLS of notifications and issue_followers.
 */
const WS = "00000000-0000-0000-0000-0000000000a1";
const ANNA = "00000000-0000-0000-0000-0000000000c1"; // admin, member of the private project
const BRUNO = "00000000-0000-0000-0000-0000000000c2"; // member
const CARLA = "00000000-0000-0000-0000-0000000000c3"; // member
const VIEWER = "00000000-0000-0000-0000-0000000000c4";
const STRANGER = "00000000-0000-0000-0000-0000000000c9"; // a user outside the workspace

const claims = (sub: string) => ({ sub, email: `${sub.slice(-2)}@ntr.test` });
type Who = ReturnType<typeof claims>;
const anna = claims(ANNA);
const bruno = claims(BRUNO);
const carla = claims(CARLA);
const viewer = claims(VIEWER);

let db: PGlite;
let nbi: string;
let pn: string;
let todo: Record<string, string>;
let counter = 0;

const rows = <T>(who: Who, sql: string, params: unknown[] = []) =>
  asUser(db, who, async () => (await db.query<T>(sql, params)).rows);
const affected = (who: Who, sql: string, params: unknown[] = []) =>
  asUser(db, who, async () => (await db.query(sql, params)).affectedRows ?? 0);

/** New issue created by `who` in the public project (or the given one). */
async function issue(who: Who, project = nbi): Promise<string> {
  const r = await db.query<{ id: string }>(
    `INSERT INTO issues (project_id, number, type, title, status_id, created_by)
     VALUES ($1, $2, 'task', 'T', $3, $4) RETURNING id`,
    [project, ++counter, todo[project], who.sub],
  );
  return r.rows[0]!.id;
}

const comment = async (who: Who, issueId: string) =>
  (
    await rows<{ id: string }>(
      who,
      `INSERT INTO comments (issue_id, author_id, body_md, body_text) VALUES ($1, $2, 'ciao', 'ciao') RETURNING id`,
      [issueId, who.sub],
    )
  )[0]!.id;

const assign = (issueId: string, userId: string) =>
  db.query(`INSERT INTO issue_assignees (issue_id, user_id) VALUES ($1, $2)`, [issueId, userId]);

const notify = async (who: Who, issueId: string, kind: string, commentId: string | null = null, to?: string[]) =>
  (
    await rows<{ n: number }>(who, `SELECT notify_issue_event($1, $2::notification_kind, $3, $4::uuid[]) AS n`, [
      issueId,
      kind,
      commentId,
      to ?? null,
    ])
  )[0]!.n;

/** Recipients of the notifications of an issue, as "kind:user" (sorted). */
async function sent(issueId: string): Promise<string[]> {
  const r = await db.query<{ kind: string; user_id: string }>(
    `SELECT kind, user_id FROM notifications WHERE issue_id = $1`,
    [issueId],
  );
  const name: Record<string, string> = { [ANNA]: "anna", [BRUNO]: "bruno", [CARLA]: "carla", [VIEWER]: "viewer" };
  return r.rows.map((n) => `${n.kind}:${name[n.user_id] ?? n.user_id}`).sort();
}

async function followers(issueId: string): Promise<Record<string, boolean>> {
  const r = await db.query<{ user_id: string; muted: boolean }>(
    `SELECT user_id, muted FROM issue_followers WHERE issue_id = $1`,
    [issueId],
  );
  return Object.fromEntries(r.rows.map((f) => [f.user_id, f.muted]));
}

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO workspaces (id, name, slug) VALUES ('${WS}', 'NTR', 'ntr');
    INSERT INTO users (id, email, display_name) VALUES
      ('${ANNA}', 'c1@ntr.test', 'Anna'), ('${BRUNO}', 'c2@ntr.test', 'Bruno'), ('${CARLA}', 'c3@ntr.test', 'Carla'),
      ('${VIEWER}', 'c4@ntr.test', 'Viewer'), ('${STRANGER}', 'c9@else.test', 'Stranger');
    INSERT INTO workspace_members (workspace_id, user_id, role) VALUES
      ('${WS}', '${ANNA}', 'admin'), ('${WS}', '${BRUNO}', 'member'),
      ('${WS}', '${CARLA}', 'member'), ('${WS}', '${VIEWER}', 'viewer');
  `);
  const project = async (key: string, isPrivate: boolean) =>
    (
      await db.query<{ id: string }>(
        `INSERT INTO projects (workspace_id, key, name, is_private) VALUES ($1, $2, $2, $3) RETURNING id`,
        [WS, key, isPrivate],
      )
    ).rows[0]!.id;
  nbi = await project("NBI", false);
  pn = await project("PN", true);
  await db.query(`INSERT INTO project_members (project_id, user_id) VALUES ($1, $2), ($1, $3)`, [pn, ANNA, BRUNO]);
  const statuses = await db.query<{ id: string; project_id: string }>(
    `SELECT id, project_id FROM statuses WHERE name = 'To Do'`,
  );
  todo = Object.fromEntries(statuses.rows.map((s) => [s.project_id, s.id]));
});

beforeEach(async () => {
  await db.exec(`DELETE FROM notifications`);
});

describe("followers", () => {
  it("creator, assignees and commenters follow an issue automatically", async () => {
    const id = await issue(anna);
    expect(await followers(id)).toEqual({ [ANNA]: false });
    await assign(id, BRUNO);
    await comment(carla, id);
    expect(await followers(id)).toEqual({ [ANNA]: false, [BRUNO]: false, [CARLA]: false });
  });

  it("who unfollowed is not added again", async () => {
    const id = await issue(anna);
    expect(await affected(anna, `UPDATE issue_followers SET muted = true WHERE issue_id = $1`, [id])).toBe(1);
    await assign(id, ANNA);
    await comment(anna, id);
    expect(await followers(id)).toEqual({ [ANNA]: true });
  });

  it("everyone sees and changes only their own row, on issues they can read", async () => {
    const id = await issue(anna);
    await assign(id, BRUNO);
    expect(await rows(bruno, `SELECT user_id FROM issue_followers WHERE issue_id = $1`, [id])).toEqual([
      { user_id: BRUNO },
    ]);
    expect(await affected(bruno, `UPDATE issue_followers SET muted = true WHERE issue_id = $1`, [id])).toBe(1);
    expect((await followers(id))[ANNA]).toBe(false);

    // Following by hand: for oneself only, and never an issue of a private project one is not in.
    const other = await issue(anna);
    expect(
      await affected(carla, `INSERT INTO issue_followers (issue_id, user_id) VALUES ($1, $2)`, [other, CARLA]),
    ).toBe(1);
    await expect(
      affected(carla, `INSERT INTO issue_followers (issue_id, user_id) VALUES ($1, $2)`, [other, BRUNO]),
    ).rejects.toThrow(/row-level security/);
    const hidden = await issue(anna, pn);
    await expect(
      affected(carla, `INSERT INTO issue_followers (issue_id, user_id) VALUES ($1, $2)`, [hidden, CARLA]),
    ).rejects.toThrow(/row-level security/);
    expect(await affected(carla, `DELETE FROM issue_followers WHERE issue_id = $1`, [other])).toBe(0);
  });

  it("backfills existing issues when the migration runs again", async () => {
    const id = await issue(anna);
    await assign(id, BRUNO);
    await db.exec(`DELETE FROM issue_followers WHERE issue_id = '${id}'`);
    for (const statement of migrationStatements().filter((s) => s.includes("Issues that exist already"))) {
      await db.exec(statement);
    }
    expect(await followers(id)).toEqual({ [ANNA]: false, [BRUNO]: false });
  });
});

describe("notify_issue_event: recipients by kind", () => {
  it("mention: the mentioned people, who start following; never the author", async () => {
    const id = await issue(anna);
    const c = await comment(anna, id);
    expect(await notify(anna, id, "mention", c, [BRUNO, ANNA, BRUNO])).toBe(1);
    expect(await sent(id)).toEqual(["mention:bruno"]);
    expect(await followers(id)).toEqual({ [ANNA]: false, [BRUNO]: false });
  });

  it("mention: reaches also who muted the issue, and leaves it muted", async () => {
    const id = await issue(anna);
    await assign(id, BRUNO);
    await affected(bruno, `UPDATE issue_followers SET muted = true WHERE issue_id = $1`, [id]);
    expect(await notify(anna, id, "mention", null, [BRUNO])).toBe(1);
    expect((await followers(id))[BRUNO]).toBe(true);
  });

  it("mention: skips people outside the workspace or outside a private project", async () => {
    const open = await issue(anna);
    expect(await notify(anna, open, "mention", null, [STRANGER])).toBe(0);
    const hidden = await issue(anna, pn);
    expect(await notify(anna, hidden, "mention", null, [BRUNO, CARLA, VIEWER])).toBe(1);
    expect(await sent(hidden)).toEqual(["mention:bruno"]);
    expect(await followers(hidden)).toEqual({ [ANNA]: false, [BRUNO]: false });
  });

  it("assigned: the new assignees, not who assigned", async () => {
    const id = await issue(anna);
    await assign(id, BRUNO);
    await assign(id, ANNA);
    expect(await notify(anna, id, "assigned", null, [BRUNO, ANNA])).toBe(1);
    expect(await sent(id)).toEqual(["assigned:bruno"]);
  });

  it("comment: the followers that did not mute, except the author", async () => {
    const id = await issue(anna);
    await assign(id, BRUNO);
    await assign(id, CARLA);
    await affected(carla, `UPDATE issue_followers SET muted = true WHERE issue_id = $1`, [id]);
    const c = await comment(bruno, id);
    expect(await notify(bruno, id, "comment", c)).toBe(1);
    expect(await sent(id)).toEqual(["comment:anna"]);
  });

  it("comment: who is mentioned in that comment gets the mention only", async () => {
    const id = await issue(anna);
    await assign(id, BRUNO);
    await assign(id, CARLA);
    const c = await comment(anna, id);
    await notify(anna, id, "mention", c, [BRUNO]);
    await notify(anna, id, "comment", c);
    expect(await sent(id)).toEqual(["comment:carla", "mention:bruno"]);
  });

  it("status_changed: the followers, except who changed it", async () => {
    const id = await issue(anna);
    await assign(id, BRUNO);
    await comment(carla, id);
    expect(await notify(bruno, id, "status_changed")).toBe(2);
    expect(await sent(id)).toEqual(["status_changed:anna", "status_changed:carla"]);
  });

  it("due_soon: the assignees, only without a user session (daily job)", async () => {
    const id = await issue(anna);
    await assign(id, BRUNO);
    await assign(id, CARLA);
    await expect(notify(anna, id, "due_soon")).rejects.toThrow(/forbidden/);
    const r = await db.query<{ n: number }>(`SELECT notify_issue_event($1, 'due_soon') AS n`, [id]);
    expect(r.rows[0]!.n).toBe(2);
    expect(await sent(id)).toEqual(["due_soon:bruno", "due_soon:carla"]);
    // Nothing else can be sent in nobody's name.
    await expect(db.query(`SELECT notify_issue_event($1, 'comment')`, [id])).rejects.toThrow(/forbidden/);
  });
});

describe("notify_issue_event: de-duplication and guards", () => {
  it("does not repeat an unread notification of the same kind, issue and comment", async () => {
    const id = await issue(anna);
    await assign(id, BRUNO);
    expect(await notify(anna, id, "status_changed")).toBe(1);
    expect(await notify(anna, id, "status_changed")).toBe(0);
    expect(await sent(id)).toEqual(["status_changed:bruno"]);

    // Once read, the next change notifies again.
    await affected(bruno, `UPDATE notifications SET read_at = now() WHERE issue_id = $1`, [id]);
    expect(await notify(anna, id, "status_changed")).toBe(1);
  });

  it("treats each comment as a separate event", async () => {
    const id = await issue(anna);
    await assign(id, BRUNO);
    const first = await comment(anna, id);
    const second = await comment(anna, id);
    expect(await notify(anna, id, "comment", first)).toBe(1);
    expect(await notify(anna, id, "comment", first)).toBe(0);
    expect(await notify(anna, id, "comment", second)).toBe(1);
  });

  it("is refused to viewers and to who cannot read the issue", async () => {
    const id = await issue(anna);
    await expect(notify(viewer, id, "mention", null, [BRUNO])).rejects.toThrow(/forbidden/);
    const hidden = await issue(anna, pn);
    await expect(notify(carla, hidden, "mention", null, [BRUNO])).rejects.toThrow(/forbidden/);
  });

  it("refuses a comment of another issue and ignores an unknown issue", async () => {
    const one = await issue(anna);
    const two = await issue(anna);
    const c = await comment(anna, two);
    await expect(notify(anna, one, "comment", c)).rejects.toThrow(/does not belong/);
    expect(await notify(anna, "00000000-0000-0000-0000-00000000dead", "status_changed")).toBe(0);
  });
});

describe("notifications RLS", () => {
  it("shows everyone only their own notifications", async () => {
    const id = await issue(anna);
    await notify(anna, id, "mention", null, [BRUNO, CARLA]);
    const mine = await rows<{ user_id: string }>(bruno, `SELECT user_id FROM notifications`);
    expect(mine).toEqual([{ user_id: BRUNO }]);
    expect(await rows(anna, `SELECT id FROM notifications`)).toEqual([]);
  });

  it("lets the recipient mark them read, nobody else", async () => {
    const id = await issue(anna);
    await notify(anna, id, "mention", null, [BRUNO]);
    expect(await affected(carla, `UPDATE notifications SET read_at = now() WHERE issue_id = $1`, [id])).toBe(0);
    expect(await affected(bruno, `UPDATE notifications SET read_at = now() WHERE issue_id = $1`, [id])).toBe(1);
  });

  it("cannot be written directly: only through notify_issue_event", async () => {
    const id = await issue(anna);
    await expect(
      affected(anna, `INSERT INTO notifications (user_id, kind, issue_id, actor_id) VALUES ($1, 'mention', $2, $3)`, [
        BRUNO,
        id,
        ANNA,
      ]),
    ).rejects.toThrow(/row-level security/);
  });

  it("are published for Realtime", async () => {
    const r = await db.query(
      `SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'notifications'`,
    );
    expect(r.rows).toHaveLength(1);
  });
});
