/**
 * CI helper: reads the connection details of the local Supabase stack
 * (`supabase status -o json`) and prints them as KEY=value lines for
 * $GITHUB_ENV. Key names changed across CLI versions, so several are accepted.
 *
 *   supabase status -o json | node scripts/ci-supabase-env.mjs >> "$GITHUB_ENV"
 */
import { readFileSync } from "node:fs";

const status = JSON.parse(readFileSync(0, "utf8"));
const pick = (...names) => {
  for (const name of names) if (typeof status[name] === "string" && status[name]) return status[name];
  // Names only: values are credentials of the throwaway stack, still not worth logging.
  throw new Error(`None of ${names.join(", ")} in supabase status. Keys: ${Object.keys(status).join(", ")}`);
};

const lines = {
  NEXT_PUBLIC_SUPABASE_URL: pick("API_URL", "api_url"),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: pick("ANON_KEY", "PUBLISHABLE_KEY", "anon_key", "publishable_key"),
  DATABASE_URL: pick("DB_URL", "db_url"),
};
for (const [key, value] of Object.entries(lines)) console.log(`${key}=${value}`);
