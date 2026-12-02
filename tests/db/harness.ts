/**
 * In-process Postgres (PGlite) with a minimal stub of the Supabase environment
 * (auth schema, API roles), used to run the real migrations and exercise RLS.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

const root = path.resolve(__dirname, "../..");

const SUPABASE_STUB = `
  CREATE ROLE anon NOLOGIN;
  CREATE ROLE authenticated NOLOGIN;
  CREATE ROLE service_role NOLOGIN BYPASSRLS;
  CREATE ROLE supabase_auth_admin NOLOGIN;
  CREATE SCHEMA auth;
  GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
  CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
  $$;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT nullif(auth.jwt() ->> 'sub', '')::uuid
  $$;
  GRANT EXECUTE ON FUNCTION auth.jwt(), auth.uid() TO anon, authenticated, service_role;
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
  -- Minimal Supabase Storage: just what the bucket and the object policies need.
  CREATE SCHEMA storage;
  CREATE TABLE storage.buckets (
    id text PRIMARY KEY, name text NOT NULL, public boolean DEFAULT false,
    file_size_limit bigint, allowed_mime_types text[]
  );
  CREATE TABLE storage.objects (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text REFERENCES storage.buckets (id),
    name text, owner uuid, owner_id text, metadata jsonb, created_at timestamptz DEFAULT now(),
    UNIQUE (bucket_id, name)
  );
  ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
  GRANT USAGE ON SCHEMA storage TO authenticated, service_role;
  GRANT ALL ON storage.buckets, storage.objects TO authenticated, service_role;
`;

export function migrationStatements(): string[] {
  const journal = JSON.parse(readFileSync(path.join(root, "drizzle/meta/_journal.json"), "utf8")) as {
    entries: { tag: string }[];
  };
  return journal.entries.flatMap((e) =>
    readFileSync(path.join(root, "drizzle", `${e.tag}.sql`), "utf8")
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

export async function createTestDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  for (const stmt of migrationStatements()) {
    await db.exec(stmt);
  }
  return db;
}

/** Runs `fn` as the `authenticated` role with the given JWT claims, then resets. */
export async function asUser<T>(
  db: PGlite,
  claims: { sub: string; email?: string; user_metadata?: Record<string, unknown> },
  fn: () => Promise<T>,
): Promise<T> {
  await db.query(`SELECT set_config('request.jwt.claims', $1, false)`, [JSON.stringify(claims)]);
  await db.exec("SET ROLE authenticated");
  try {
    return await fn();
  } finally {
    await db.exec("RESET ROLE");
    await db.query(`SELECT set_config('request.jwt.claims', '', false)`);
  }
}

const JSON_OIDS = new Set([114, 3802]);

/**
 * Runs a query binding the parameters the way postgres.js does: the server
 * says which type each placeholder has, and json/jsonb ones are serialised with
 * JSON.stringify whatever the value is (postgres/src/types.js). PGlite alone
 * passes strings through, so it accepts payloads the real driver would break.
 */
export async function queryLikePostgresJs<T>(db: PGlite, sql: string, params: unknown[] = []): Promise<T[]> {
  const { queryParams } = await db.describeQuery(sql);
  const bound = params.map((value, i) =>
    JSON_OIDS.has(queryParams[i]?.dataTypeID ?? 0) ? JSON.stringify(value) : value,
  );
  return (await db.query<T>(sql, bound)).rows;
}
