/**
 * Weekly cleanup of orphan uploads (ADR-010): an upload has three steps (signed
 * URL, file sent by the browser, confirmation that writes the `attachments`
 * row). A file whose confirmation never arrived stays in Storage with no row
 * pointing at it. Once a week the job removes those older than 24 hours.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { ATTACHMENTS_BUCKET } from "@/features/attachments/files";
import { isBackupDay } from "./schedule";

/** An upload younger than this may still be waiting for its confirmation. */
export const ORPHAN_MIN_AGE_MS = 24 * 60 * 60_000;

const PAGE = 1000;
/** Safety valve: never delete more than this in one run. */
export const ORPHAN_REMOVE_LIMIT = 500;

export type StoredObject = { path: string; createdAt: string | null };

/**
 * Objects with no `attachments` row and older than 24 hours. An object without
 * a creation date is never touched. Pure.
 */
export function orphanUploads(objects: readonly StoredObject[], known: ReadonlySet<string>, now: Date): string[] {
  const limit = now.getTime() - ORPHAN_MIN_AGE_MS;
  return objects
    .filter((o) => {
      if (known.has(o.path) || !o.createdAt) return false;
      const created = Date.parse(o.createdAt);
      return Number.isFinite(created) && created < limit;
    })
    .map((o) => o.path)
    .sort();
}

type Entry = { name: string; id: string | null; created_at: string | null };

async function listFolder(admin: SupabaseClient, prefix: string): Promise<Entry[]> {
  const out: Entry[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await admin.storage
      .from(ATTACHMENTS_BUCKET)
      .list(prefix, { limit: PAGE, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as Entry[]));
    if ((data ?? []).length < PAGE) return out;
  }
}

/** Every file under `workspace/<ws>/issue/<issue>/` (the only layout uploads use, ADR-010). */
async function listUploads(admin: SupabaseClient): Promise<StoredObject[]> {
  const objects: StoredObject[] = [];
  for (const workspace of await listFolder(admin, "workspace")) {
    const issuesPrefix = `workspace/${workspace.name}/issue`;
    for (const issue of await listFolder(admin, issuesPrefix)) {
      const folder = `${issuesPrefix}/${issue.name}`;
      for (const file of await listFolder(admin, folder)) {
        // Folders come back without an id.
        if (file.id) objects.push({ path: `${folder}/${file.name}`, createdAt: file.created_at });
      }
    }
  }
  return objects;
}

async function knownPaths(admin: SupabaseClient): Promise<Set<string>> {
  const known = new Set<string>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin
      .from("attachments")
      .select("storage_path")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as { storage_path: string }[]) known.add(row.storage_path);
    if ((data ?? []).length < PAGE) return known;
  }
}

export type CleanupResult = { ran: boolean; checked: number; removed: string[] };

/** Runs on the weekly day (Monday), or on any day with `force`. */
export async function cleanOrphanUploads(admin: SupabaseClient, now: Date, force = false): Promise<CleanupResult> {
  if (!force && !isBackupDay(now)) return { ran: false, checked: 0, removed: [] };
  // Files first, rows second: a confirmation arriving in between is seen.
  const objects = await listUploads(admin);
  const orphans = orphanUploads(objects, await knownPaths(admin), now).slice(0, ORPHAN_REMOVE_LIMIT);
  for (let i = 0; i < orphans.length; i += 100) {
    const { error } = await admin.storage.from(ATTACHMENTS_BUCKET).remove(orphans.slice(i, i + 100));
    if (error) throw new Error(error.message);
  }
  return { ran: true, checked: objects.length, removed: orphans };
}
