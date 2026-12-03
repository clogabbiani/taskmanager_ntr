/**
 * pnpm import:jira — definitive import of the Jira export (CLAUDE.md §7, ADR-011).
 *
 *   pnpm import:jira --project NBI            # dry run: report only, no writes
 *   pnpm import:jira --project NBI --apply    # writes, then checks the 10 sample issues
 *   pnpm import:jira --project NBI --check    # only re-reads the sample from the database
 *   pnpm import:jira --project NBI --apply --force   # also when the project already has issues
 *
 * Source: migration/jira_export_nbi.json. The report is printed and saved in
 * migration/reports/. Connects with DATABASE_URL (direct Postgres connection,
 * bypasses RLS); a dry run without DATABASE_URL reports from the files only.
 * No notification is generated. Exit code 1 when a sample value differs.
 */
import "dotenv/config";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import type { JiraExport, UserMapping } from "../src/features/import/jira-parser";
import type { Exec } from "./lib/import-apply";
import {
  checkSample,
  ImportRefusedError,
  inspectTarget,
  planJiraImport,
  renderReport,
  renderSample,
  runJiraImport,
  type SampleExpectation,
  type SampleRow,
} from "./lib/jira-import";
import { WORKSPACE } from "./lib/seed-plan";

const root = path.resolve(__dirname, "..");
const readJson = <T>(relative: string): T => JSON.parse(readFileSync(path.join(root, relative), "utf8")) as T;

function parseArgs(argv: string[]) {
  const known = new Set(["--project", "--apply", "--force", "--check"]);
  const index = argv.indexOf("--project");
  const project = index >= 0 ? argv[index + 1] : undefined;
  const unknown = argv.filter((a, i) => !known.has(a) && i !== index + 1);
  if (unknown.length) throw new ImportRefusedError(`Argomento non riconosciuto: ${unknown.join(" ")}`);
  if (!project || !/^[A-Z]{2,6}$/.test(project)) {
    throw new ImportRefusedError("Indicare il progetto di destinazione: pnpm import:jira --project NBI");
  }
  const args = {
    project,
    apply: argv.includes("--apply"),
    force: argv.includes("--force"),
    check: argv.includes("--check"),
  };
  if (args.check && args.apply) throw new ImportRefusedError("--check e --apply non si usano insieme.");
  if (args.force && !args.apply) throw new ImportRefusedError("--force ha senso solo con --apply.");
  return args;
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  const data = readJson<JiraExport & { exported_at?: string }>("migration/jira_export_nbi.json");
  const mapping = readJson<UserMapping>("migration/user_mapping.json");
  const sample = readJson<{ issues: SampleExpectation[] }>("migration/sample_check.json").issues;
  const date = new Date().toISOString().slice(0, 10);
  const meta = { date, projectKey: args.project, exportedAt: data.exported_at };

  const save = (name: string, text: string) => {
    const dir = path.join(root, "migration/reports");
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, name), text, "utf8");
    console.log(`\nReport salvato in migration/reports/${name}`);
  };

  const url = process.env.DATABASE_URL;
  if (!url) {
    if (args.apply || args.check) throw new ImportRefusedError("DATABASE_URL non impostata (vedi .env.example).");
    const text = renderReport(planJiraImport(data, mapping), { ...meta, mode: "dry-run" });
    console.log(text);
    save(`import-${date}.md`, text);
    console.log("Dry run senza database: nessuna scrittura.");
    return 0;
  }

  const sql = postgres(url, { prepare: false, max: 1, onnotice: () => {} });
  const execOn =
    (tx: postgres.Sql | postgres.TransactionSql): Exec =>
    async (text, params = []) =>
      (await tx.unsafe(text, params as postgres.ParameterOrJSON<never>[])) as never;
  const runOptions = { data, mapping, workspaceSlug: WORKSPACE.slug, projectKey: args.project };

  try {
    if (args.check) {
      const { plan } = planJiraImport(data, mapping);
      const target = await inspectTarget(execOn(sql), { ...runOptions, plan });
      const rows = await checkSample(execOn(sql), target.project.id, sample);
      console.log(renderSample(rows));
      return rows.every((r) => r.ok) ? 0 : 1;
    }

    if (!args.apply) {
      // Read-only transaction: a dry run cannot write even by mistake.
      const run = await sql.begin("read only", (tx) => runJiraImport(execOn(tx), { ...runOptions, apply: false }));
      const text = renderReport(run, { ...meta, mode: "dry-run" });
      console.log(text);
      save(`import-${date}.md`, text);
      console.log("Dry run: nessuna scrittura. Per importare: aggiungere --apply.");
      return 0;
    }

    // One transaction: either the whole import is written or nothing is.
    const run = await sql.begin((tx) => runJiraImport(execOn(tx), { ...runOptions, apply: true, force: args.force }));
    const rows: SampleRow[] = await checkSample(execOn(sql), run.target.project.id, sample);
    const text = renderReport(run, { ...meta, mode: "apply", sample: rows });
    console.log(text);
    save(`import-${date}-apply.md`, text);
    if (!rows.every((r) => r.ok)) {
      console.error("\nVERIFICA A CAMPIONE FALLITA: almeno un valore è diverso dall'atteso (vedi ✗ sopra).");
      return 1;
    }
    console.log("\nImport completato e campione verificato.");
    return 0;
  } finally {
    await sql.end();
  }
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    if (err instanceof ImportRefusedError) console.error(`IMPORT RIFIUTATO: ${err.message}`);
    else console.error(err);
    process.exit(err instanceof ImportRefusedError ? 2 : 1);
  });
