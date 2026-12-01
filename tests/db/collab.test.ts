import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, migrationStatements } from "./harness";

/**
 * M3 PR 1: RLS of comments and attachments, attach_to_comment() and the
 * policies on storage.objects for the `attachments` bucket (ADR-010).
 */
const WS = "00000000-0000-0000-0000-0000000000a1";
const OTHER_WS = "00000000-0000-0000-0000-0000000000a2";
const ADMIN = "00000000-0000-0000-0000-0000000000c2";
const MEMBER = "00000000-0000-0000-0000-0000000000c3";
const VIEWER = "00000000-0000-0000-0000-0000000000c4";
const COLLEAGUE = "00000000-0000-0000-0000-0000000000c5";

const claims = (sub: string) => ({ sub, email: `${sub.slice(-2)}@ntr.test` });
const admin = claims(ADMIN);
const member = claims(MEMBER);
const viewer = claims(VIEWER);
const colleague = claims(COLLEAGUE);

let db: PGlite;
/** Issue of the public project and of the private one (members: admin only). */
let open: string;
let secret: string;

type Who = ReturnType<typeof claims>;

const rows = <T>(who: Who, sql: string, params: unknown[] = []) =>
  asUser(db, who, async () => (await db.query<T>(sql, params)).rows);
const affected = (who: Who, sql: string, params: unknown[] = []) =>
  asUser(db, who, async () => (await db.query(sql, params)).affectedRows ?? 0);

const comment = async (who: Who, issue: string, body = "ciao") =>
  (
    await rows<{ id: string }>(
      who,
      `INSERT INTO comments (issue_id, author_id, body_md, body_text) VALUES ($1, $2, $3, $3) RETURNING id`,
      [issue, who.sub, body],
    )
  )[0]!.id;

const path = (issue: string, file: string, workspace = WS) => `workspace/${workspace}/issue/${issue}/${file}`;

const attachment = async (who: Who, issue: string, file: string) =>
  (
    await rows<{ id: string }>(
      who,
      `INSERT INTO attachments (issue_id, uploaded_by, storage_path, file_name, mime_type, size_bytes)
       VALUES ($1, $2, $3, $4, 'image/png', 10) RETURNING id`,
      [issue, who.sub, path(issue, file), file],
    )
  )[0]!.id;

const upload = (who: Who, name: string) =>
  affected(who, `INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES ('attachments', $1, $2, $3)`, [
    name,
    who.sub,
    who.sub,
  ]);

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO workspaces (id, name, slug) VALUES ('${WS}', 'NTR', 'ntr'), ('${OTHER_WS}', 'Other', 'other');
    INSERT INTO users (id, email, display_name) VALUES
      ('${ADMIN}', 'c2@ntr.test', 'Admin'), ('${MEMBER}', 'c3@ntr.test', 'Member'),
      ('${VIEWER}', 'c4@ntr.test', 'Viewer'), ('${COLLEAGUE}', 'c5@ntr.test', 'Colleague');
    INSERT INTO workspace_members (workspace_id, user_id, role) VALUES
      ('${WS}', '${ADMIN}', 'admin'), ('${WS}', '${MEMBER}', 'member'),
      ('${WS}', '${VIEWER}', 'viewer'), ('${WS}', '${COLLEAGUE}', 'member');
  `);
  const project = async (key: string, isPrivate: boolean) =>
    (
      await db.query<{ id: string }>(
        `INSERT INTO projects (workspace_id, key, name, is_private) VALUES ($1, $2, $2, $3) RETURNING id`,
        [WS, key, isPrivate],
      )
    ).rows[0]!.id;
  const issue = async (projectId: string) =>
    (
      await db.query<{ id: string }>(
        `INSERT INTO issues (project_id, number, type, title, status_id, created_by)
         SELECT $1, 1, 'task', 'T', s.id, $2 FROM statuses s WHERE s.project_id = $1 AND s.name = 'To Do' RETURNING id`,
        [projectId, ADMIN],
      )
    ).rows[0]!.id;
  const nbi = await project("NBI", false);
  const pn = await project("PN", true);
  await db.query(`INSERT INTO project_members (project_id, user_id) VALUES ($1, $2)`, [pn, ADMIN]);
  open = await issue(nbi);
  secret = await issue(pn);
});

describe("comments", () => {
  it("members write and read comments; viewers only read", async () => {
    const id = await comment(member, open);
    expect(await rows(viewer, `SELECT id FROM comments WHERE id = $1`, [id])).toHaveLength(1);
    await expect(comment(viewer, open)).rejects.toThrow(/row-level security/);
  });

  it("nobody writes a comment in the name of a colleague", async () => {
    await expect(
      rows(member, `INSERT INTO comments (issue_id, author_id, body_md) VALUES ($1, $2, 'x')`, [open, ADMIN]),
    ).rejects.toThrow(/row-level security/);
  });

  it("a private project hides its comments from who is not a member of it", async () => {
    const id = await comment(admin, secret, "riservato");
    expect(await rows(admin, `SELECT id FROM comments WHERE id = $1`, [id])).toHaveLength(1);
    expect(await rows(member, `SELECT id FROM comments WHERE issue_id = $1`, [secret])).toHaveLength(0);
    await expect(comment(member, secret)).rejects.toThrow(/row-level security/);
  });

  it("authors edit and archive their comments; admins any comment; other members none", async () => {
    const id = await comment(member, open, "mio");
    expect(await affected(colleague, `UPDATE comments SET body_md = 'x' WHERE id = $1`, [id])).toBe(0);
    expect(await affected(member, `UPDATE comments SET body_md = 'nuovo', edited_at = now() WHERE id = $1`, [id])).toBe(
      1,
    );
    expect(await affected(admin, `UPDATE comments SET archived_at = now() WHERE id = $1`, [id])).toBe(1);
  });

  it("issue and author of a comment cannot change", async () => {
    const id = await comment(admin, open);
    await expect(affected(admin, `UPDATE comments SET author_id = $2 WHERE id = $1`, [id, MEMBER])).rejects.toThrow(
      /cannot change issue or author/,
    );
    await expect(affected(admin, `UPDATE comments SET issue_id = $2 WHERE id = $1`, [id, secret])).rejects.toThrow(
      /cannot change issue or author/,
    );
  });
});

describe("attachments", () => {
  it("follow the issue: visible to its readers, written by members in their own name", async () => {
    const id = await attachment(member, open, "a.png");
    expect(await rows(viewer, `SELECT id FROM attachments WHERE id = $1`, [id])).toHaveLength(1);
    await expect(attachment(viewer, open, "v.png")).rejects.toThrow(/row-level security/);
    await expect(attachment(member, secret, "s.png")).rejects.toThrow(/row-level security/);

    const hidden = await attachment(admin, secret, "segreto.png");
    expect(await rows(member, `SELECT id FROM attachments WHERE id = $1`, [hidden])).toHaveLength(0);
  });

  it("are deleted by who uploaded them and by admins", async () => {
    const id = await attachment(member, open, "b.png");
    expect(await affected(colleague, `DELETE FROM attachments WHERE id = $1`, [id])).toBe(0);
    expect(await affected(member, `DELETE FROM attachments WHERE id = $1`, [id])).toBe(1);
    const other = await attachment(member, open, "c.png");
    expect(await affected(admin, `DELETE FROM attachments WHERE id = $1`, [other])).toBe(1);
  });

  it("rejects a file over 25 MB", async () => {
    await expect(
      rows(
        member,
        `INSERT INTO attachments (issue_id, uploaded_by, storage_path, file_name, mime_type, size_bytes)
         VALUES ($1, $2, 'p/too-big', 'big.bin', 'application/octet-stream', 26214401)`,
        [open, MEMBER],
      ),
    ).rejects.toThrow(/attachments_size_limit/);
  });

  it("attach_to_comment links only the author's own unlinked files of the same issue", async () => {
    const mine = await attachment(member, open, "mine.png");
    const theirs = await attachment(colleague, open, "theirs.png");
    const elsewhere = await attachment(admin, secret, "elsewhere.png");
    const commentId = await comment(member, open);

    const linked = await rows<{ n: number }>(member, `SELECT attach_to_comment($1, $2::uuid[]) AS n`, [
      commentId,
      [mine, theirs, elsewhere],
    ]);
    expect(linked[0]!.n).toBe(1);
    const state = await db.query<{ id: string; comment_id: string | null }>(
      `SELECT id, comment_id FROM attachments WHERE id = ANY($1::uuid[])`,
      [[mine, theirs, elsewhere]],
    );
    expect(Object.fromEntries(state.rows.map((r) => [r.id, r.comment_id]))).toEqual({
      [mine]: commentId,
      [theirs]: null,
      [elsewhere]: null,
    });

    await expect(rows(colleague, `SELECT attach_to_comment($1, $2::uuid[])`, [commentId, [theirs]])).rejects.toThrow(
      /forbidden/,
    );
  });
});

describe("storage: bucket attachments", () => {
  it("is private and limited to 25 MB", async () => {
    const bucket = await db.query(`SELECT public, file_size_limit::int AS max FROM storage.buckets WHERE id = $1`, [
      "attachments",
    ]);
    expect(bucket.rows).toEqual([{ public: false, max: 25 * 1024 * 1024 }]);
  });

  it("accepts uploads under an issue the user can write", async () => {
    expect(await upload(member, path(open, "u1-foto.png"))).toBe(1);
    await expect(upload(viewer, path(open, "u2-foto.png"))).rejects.toThrow(/row-level security/);
    await expect(upload(member, path(secret, "u3-foto.png"))).rejects.toThrow(/row-level security/);
    expect(await upload(admin, path(secret, "u4-riservato.pdf"))).toBe(1);
  });

  it("rejects paths that are not workspace/<ws>/issue/<issue>/<file>", async () => {
    for (const name of [
      `issue/${open}/x.png`,
      `workspace/${WS}/issue/${open}/sub/x.png`,
      `workspace/${WS}/issue/not-a-uuid/x.png`,
      path(open, "x.png", OTHER_WS),
      `workspace/${WS}/issue/00000000-0000-0000-0000-00000000dead/x.png`,
    ]) {
      await expect(upload(member, name), name).rejects.toThrow(/row-level security/);
    }
  });

  it("does not let other buckets through these policies", async () => {
    await db.exec(`INSERT INTO storage.buckets (id, name) VALUES ('other', 'other') ON CONFLICT DO NOTHING`);
    await expect(
      affected(member, `INSERT INTO storage.objects (bucket_id, name) VALUES ('other', $1)`, [path(open, "b.json")]),
    ).rejects.toThrow(/row-level security/);
  });

  it("shows objects only to who can read the issue", async () => {
    const visible = (who: Who) => rows<{ name: string }>(who, `SELECT name FROM storage.objects ORDER BY name`);
    expect((await visible(viewer)).map((r) => r.name)).toEqual([path(open, "u1-foto.png")]);
    expect(await visible(admin)).toHaveLength(2);
  });

  it("lets the uploader and the admins delete an object, nobody else", async () => {
    const name = path(open, "u1-foto.png");
    expect(await affected(colleague, `DELETE FROM storage.objects WHERE name = $1`, [name])).toBe(0);
    expect(await affected(viewer, `DELETE FROM storage.objects WHERE name = $1`, [name])).toBe(0);
    expect(await affected(member, `DELETE FROM storage.objects WHERE name = $1`, [name])).toBe(1);

    expect(await upload(member, path(open, "u5-nota.txt"))).toBe(1);
    expect(await affected(admin, `DELETE FROM storage.objects WHERE name = $1`, [path(open, "u5-nota.txt")])).toBe(1);
  });

  it("can be applied again", async () => {
    for (const statement of migrationStatements().filter((s) => s.includes("attachments_objects_"))) {
      await db.exec(statement);
    }
    const policies = await db.query(`SELECT policyname FROM pg_policies WHERE schemaname = 'storage'`);
    expect(policies.rows).toHaveLength(3);
  });
});
