/**
 * pnpm db:seed:demo — project DEMO with the 77 issues of the NBI Jira export,
 * mapped with the rules of CLAUDE.md §7 (dress rehearsal of the M4 import).
 *
 *   pnpm db:seed:demo                 # upsert DEMO (idempotent)
 *   pnpm db:seed:demo --reset         # empty DEMO and recreate it
 *   pnpm db:seed:demo --size 500      # add generated issues up to 500 (performance checks)
 *   pnpm db:seed:demo --dry-run       # print the report without touching the database
 *
 * Connects with DATABASE_URL (direct Postgres connection, bypasses RLS). Only
 * the DEMO project is written; NBI, PN and TST are never touched.
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { planImport, type JiraExport, type UserMapping } from "../src/features/import/jira-parser";
import { inflate } from "./lib/demo-plan";
import { applyImport, type Exec } from "./lib/import-apply";
import { WORKSPACE } from "./lib/seed-plan";

const DEMO = { key: "DEMO", name: "Demo (dati NBI)", color: "#f97316" };

function readJson<T>(relative: string): T {
  return JSON.parse(readFileSync(path.resolve(__dirname, "..", relative), "utf8")) as T;
}

function parseArgs(argv: string[]) {
  const sizeIndex = argv.indexOf("--size");
  const size = sizeIndex >= 0 ? Number(argv[sizeIndex + 1]) : null;
  if (size !== null && (!Number.isInteger(size) || size < 1 || size > 5000)) {
    throw new Error("--size expects an integer between 1 and 5000");
  }
  return { reset: argv.includes("--reset"), dryRun: argv.includes("--dry-run"), size };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const plan = planImport(
    readJson<JiraExport>("migration/jira_export_nbi.json"),
    readJson<UserMapping>("migration/user_mapping.json"),
  );
  const issues = args.size ? inflate(plan.issues, args.size, DEMO.key) : plan.issues;

  const { report } = plan;
  console.log(`Export Jira ${plan.projectKey}: ${report.total} issue`);
  console.log(`  epic ${report.byType.epic}, task ${report.byType.task}, subtask ${report.byType.subtask}`);
  console.log(
    `  start_date ${report.withStartDate}, due_date ${report.withDueDate}, progress>0 ${report.withProgress}, ` +
      `planned_days ${report.withPlannedDays}, risk ${report.withRisk}, descrizioni residue ${report.descriptionsKept}`,
  );
  console.log(`  etichette: ${plan.labels.join(", ") || "-"}`);
  console.log(`  assegnatari mappati: ${report.assignedUsers.join(", ") || "-"}`);
  console.log(`  collaboratori esterni: ${report.externalNames.join(", ") || "-"}`);
  for (const w of report.warnings) console.warn(`  ATTENZIONE ${w.key}: ${w.message}`);
  if (issues.length > plan.issues.length) {
    console.log(`  + ${issues.length - plan.issues.length} issue generate (--size ${args.size})`);
  }

  if (args.dryRun) {
    console.log("Dry run: nessuna scrittura.");
    return;
  }

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set (see .env.example)");
  const sql = postgres(url, { prepare: false, max: 1, onnotice: () => {} });
  try {
    const result = await sql.begin(async (tx) => {
      const exec: Exec = async (text, params = []) =>
        (await tx.unsafe(text, params as postgres.ParameterOrJSON<never>[])) as never;
      const [ws] = await exec<{ id: string }>(`SELECT id FROM workspaces WHERE slug = $1`, [WORKSPACE.slug]);
      if (!ws) throw new Error(`Workspace "${WORKSPACE.slug}" not found: run pnpm db:seed first`);
      return applyImport(exec, {
        workspaceId: ws.id,
        project: DEMO,
        issues,
        labels: plan.labels,
        reset: args.reset,
        source: "jira-demo",
      });
    });
    console.log(
      `Progetto ${DEMO.key} pronto: ${result.inserted} issue create, ${result.updated} aggiornate` +
        (args.reset ? " (dopo reset)." : "."),
    );
    for (const email of result.unknownEmails) {
      console.warn(`ATTENZIONE: ${email} non è un utente TASKME: messo fra i collaboratori esterni.`);
    }
    for (const name of result.unknownStatuses) {
      console.warn(`ATTENZIONE: stato "${name}" assente nel progetto: usato lo stato iniziale.`);
    }
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
