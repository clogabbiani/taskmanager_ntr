/**
 * pnpm e2e:user — creates the Playwright test users on a LOCAL or CI Supabase
 * stack (ADR-007). Never run it against production: it refuses any Supabase
 * URL that is not on localhost.
 *
 * - Auth user with email + password, through the public sign-up endpoint (anon
 *   key): the local stack confirms emails automatically. No service role key.
 * - TASKME user and workspace membership with the role in E2E_USER_ROLE
 *   (default admin), like `pnpm db:seed` does for the real team; the first
 *   sign-in re-keys the row to the Auth id (claim_signin).
 * - With E2E_USER2_EMAIL / E2E_USER2_PASSWORD a second user, a plain member
 *   ("E2E Collega"): the colleague who receives mentions and notifications.
 */
import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";
import { WORKSPACE } from "./lib/seed-plan";

const ROLES = ["owner", "admin", "member", "viewer"];

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

async function main() {
  const url = required("NEXT_PUBLIC_SUPABASE_URL");
  const host = new URL(url).hostname;
  if (host !== "localhost" && host !== "127.0.0.1" && host !== "[::1]") {
    throw new Error(`Refusing to create a test user on ${host}: this script is for local and CI stacks only`);
  }
  const role = process.env.E2E_USER_ROLE ?? "admin";
  if (!ROLES.includes(role)) throw new Error(`E2E_USER_ROLE must be one of ${ROLES.join(", ")}`);

  const people = [
    {
      email: required("E2E_USER_EMAIL").toLowerCase(),
      password: required("E2E_USER_PASSWORD"),
      name: "E2E Tester",
      role,
    },
  ];
  if (process.env.E2E_USER2_EMAIL) {
    people.push({
      email: process.env.E2E_USER2_EMAIL.toLowerCase(),
      password: required("E2E_USER2_PASSWORD"),
      name: "E2E Collega",
      role: "member",
    });
  }

  const supabase = createClient(url, required("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const sql = postgres(required("DATABASE_URL"), { prepare: false, max: 1 });
  try {
    const [ws] = await sql<{ id: string }[]>`SELECT id FROM workspaces WHERE slug = ${WORKSPACE.slug}`;
    if (!ws) throw new Error(`Workspace "${WORKSPACE.slug}" not found: run pnpm db:seed first`);

    for (const person of people) {
      const { error } = await supabase.auth.signUp({
        email: person.email,
        password: person.password,
        options: { data: { full_name: person.name } },
      });
      if (error && !/already|registered|exists/i.test(error.message)) throw error;

      const [user] = await sql<{ id: string }[]>`
        INSERT INTO users (email, display_name) VALUES (${person.email}, ${person.name})
        ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email
        RETURNING id`;
      await sql`
        INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (${ws.id}, ${user!.id}, ${person.role})
        ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role`;
      await sql`INSERT INTO notification_prefs (user_id) VALUES (${user!.id}) ON CONFLICT DO NOTHING`;
      await sql`
        INSERT INTO allowed_signins (workspace_id, kind, value) VALUES (${ws.id}, 'email', ${person.email})
        ON CONFLICT DO NOTHING`;
      console.log(`Utente E2E ${person.email} pronto (${person.role}).`);
    }
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
