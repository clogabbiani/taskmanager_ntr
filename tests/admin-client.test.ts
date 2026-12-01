import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * CLAUDE.md §3.5: the service role key is for the import script, webhooks and
 * the email job, never for code served to the browser. The only module that
 * reads it is src/lib/supabase/admin.ts; these tests keep it where it belongs.
 */
const root = path.resolve(__dirname, "..");
const src = path.join(root, "src");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return files(full);
    return /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

const rel = (file: string) => path.relative(root, file).replace(/\\/g, "/");
const read = (file: string) => readFileSync(file, "utf8");

/** Relative or aliased import specifiers of a file, resolved to repo paths without extension. */
function imports(file: string): string[] {
  const out: string[] = [];
  for (const match of read(file).matchAll(/(?:from\s+|import\s*\(\s*|import\s+)["']([^"']+)["']/g)) {
    const spec = match[1]!;
    if (spec.startsWith("@/")) out.push(`src/${spec.slice(2)}`);
    else if (spec.startsWith(".")) out.push(rel(path.resolve(path.dirname(file), spec)));
  }
  return out;
}

const all = files(src);
const ADMIN = "src/lib/supabase/admin";
const isTest = (file: string) => /\.test\.tsx?$/.test(file);

/** Every file that reaches the admin client, directly or through other modules. */
function reachesAdmin(): Set<string> {
  const byModule = new Map(all.map((f) => [rel(f).replace(/\.(ts|tsx)$/, ""), f]));
  const resolve = (spec: string) => byModule.get(spec) ?? byModule.get(`${spec}/index`);
  const reaching = new Set<string>();
  let grew = true;
  while (grew) {
    grew = false;
    for (const file of all) {
      if (reaching.has(file) || isTest(file)) continue;
      const hit = imports(file).some((spec) => {
        if (spec === ADMIN) return true;
        const target = resolve(spec);
        return target !== undefined && reaching.has(target);
      });
      if (hit) {
        reaching.add(file);
        grew = true;
      }
    }
  }
  return reaching;
}

describe("service role client (src/lib/supabase/admin.ts)", () => {
  const reaching = [...reachesAdmin()].map(rel).sort();

  it("is imported, directly or indirectly, only by the cron routes and their modules", () => {
    expect(reaching).toEqual([
      "src/app/api/cron/daily/route.ts",
      "src/app/api/cron/daily/winter/route.ts",
      "src/app/api/cron/email/route.ts",
    ]);
  });

  it("is never reached from the pages of the app or from components", () => {
    const forbidden = reaching.filter(
      (file) => file.startsWith("src/app/(app)/") || file.startsWith("src/components/") || /\/components\//.test(file),
    );
    expect(forbidden).toEqual([]);
  });

  it("is never reached from a client module or a server action", () => {
    const exposed = [...reachesAdmin()].filter((file) => /^\s*["']use (client|server)["']/m.test(read(file))).map(rel);
    expect(exposed).toEqual([]);
  });

  it("is the only place that reads the service role key, and is server-only", () => {
    const readers = all
      .filter((file) => !isTest(file) && read(file).includes("SUPABASE_SERVICE_ROLE_KEY"))
      .map(rel)
      .sort();
    // env.ts only mentions the name in a comment.
    expect(readers).toEqual(["src/lib/env.ts", "src/lib/server-env.ts"]);
    expect(read(path.join(root, "src/lib/env.ts"))).not.toMatch(/process\.env\.SUPABASE_SERVICE_ROLE_KEY/);
    for (const file of ["src/lib/supabase/admin.ts", "src/lib/server-env.ts"]) {
      expect(read(path.join(root, file)), file).toMatch(/^import "server-only";/);
    }
  });

  it("is used with a browser-safe variable only for the URL", () => {
    const admin = read(path.join(root, "src/lib/supabase/admin.ts"));
    expect(admin).not.toMatch(/NEXT_PUBLIC_[A-Z_]*SERVICE/);
    const publicNames = all.flatMap((file) => read(file).match(/NEXT_PUBLIC_[A-Z0-9_]+/g) ?? []);
    expect(publicNames.filter((name) => /SERVICE|SECRET|RESEND|CRON/.test(name))).toEqual([]);
  });
});
