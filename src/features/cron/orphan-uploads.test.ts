import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { cleanOrphanUploads, orphanUploads } from "./orphan-uploads";

// A Monday at 07:30 in Rome.
const monday = new Date("2026-12-07T06:30:00Z");
const hoursAgo = (h: number) => new Date(monday.getTime() - h * 3_600_000).toISOString();

describe("orphanUploads", () => {
  const known = new Set(["workspace/w/issue/a/1-kept.pdf"]);

  it("returns the objects without a row that are older than 24 hours", () => {
    expect(
      orphanUploads(
        [
          { path: "workspace/w/issue/a/1-kept.pdf", createdAt: hoursAgo(200) },
          { path: "workspace/w/issue/a/2-old-orphan.pdf", createdAt: hoursAgo(25) },
          { path: "workspace/w/issue/a/3-fresh-orphan.pdf", createdAt: hoursAgo(23) },
        ],
        known,
        monday,
      ),
    ).toEqual(["workspace/w/issue/a/2-old-orphan.pdf"]);
  });

  it("never touches an object without a readable creation date", () => {
    expect(
      orphanUploads(
        [
          { path: "x/no-date", createdAt: null },
          { path: "x/bad-date", createdAt: "not a date" },
        ],
        known,
        monday,
      ),
    ).toEqual([]);
  });
});

/** Storage with folders `workspace/<ws>/issue/<issue>/<file>` and an `attachments` table. */
function fakeAdmin(files: Record<string, string>, rows: string[]) {
  const removed: string[] = [];
  const list = async (prefix: string) => {
    const children = new Map<string, { name: string; id: string | null; created_at: string | null }>();
    for (const [path, createdAt] of Object.entries(files)) {
      if (!path.startsWith(`${prefix}/`)) continue;
      const [name, ...rest] = path.slice(prefix.length + 1).split("/");
      children.set(
        name!,
        rest.length ? { name: name!, id: null, created_at: null } : { name: name!, id: path, created_at: createdAt },
      );
    }
    return { data: [...children.values()], error: null };
  };
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "order", "range"]) builder[method] = () => builder;
  builder.then = (resolve: (value: unknown) => unknown) =>
    resolve({ data: rows.map((storage_path) => ({ storage_path })), error: null });
  const admin = {
    from: () => builder,
    storage: {
      from: () => ({
        list,
        async remove(paths: string[]) {
          removed.push(...paths);
          for (const p of paths) delete files[p];
          return { data: [], error: null };
        },
      }),
    },
  };
  return { admin: admin as unknown as SupabaseClient, removed };
}

describe("cleanOrphanUploads", () => {
  const files = () => ({
    "workspace/ws1/issue/i1/aaa-report.pdf": hoursAgo(300),
    "workspace/ws1/issue/i1/bbb-never-confirmed.png": hoursAgo(48),
    "workspace/ws1/issue/i2/ccc-uploading-now.png": hoursAgo(1),
    "workspace/ws1/issue/i2/ddd-abandoned.zip": hoursAgo(24 * 30),
  });
  const rows = ["workspace/ws1/issue/i1/aaa-report.pdf"];

  it("removes only the old files without a row, on Monday", async () => {
    const { admin, removed } = fakeAdmin(files(), rows);
    const result = await cleanOrphanUploads(admin, monday);
    expect(result).toEqual({
      ran: true,
      checked: 4,
      removed: ["workspace/ws1/issue/i1/bbb-never-confirmed.png", "workspace/ws1/issue/i2/ddd-abandoned.zip"],
    });
    expect(removed).toEqual(result.removed);
  });

  it("does nothing on the other days unless forced", async () => {
    const tuesday = new Date("2026-12-08T06:30:00Z");
    const first = fakeAdmin(files(), rows);
    expect(await cleanOrphanUploads(first.admin, tuesday)).toEqual({ ran: false, checked: 0, removed: [] });
    expect(first.removed).toEqual([]);
    const forced = fakeAdmin(files(), rows);
    // A day later the upload that was one hour old on Monday is past the 24 hours too.
    expect((await cleanOrphanUploads(forced.admin, tuesday, true)).removed).toHaveLength(3);
  });

  it("finds nothing the second time", async () => {
    const { admin } = fakeAdmin(files(), rows);
    await cleanOrphanUploads(admin, monday);
    expect(await cleanOrphanUploads(admin, monday)).toEqual({ ran: true, checked: 2, removed: [] });
  });
});
