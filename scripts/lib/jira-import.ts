/**
 * Definitive Jira import (CLAUDE.md §7, ADR-011): everything `pnpm import:jira`
 * does except argument parsing and the database connection, so the same code
 * runs on postgres.js (script) and PGlite (tests).
 *
 * The import writes rows directly: it never calls `notify_issue_event`, so
 * nobody is notified about imported issues.
 */
import {
  createPersonResolver,
  parseDescription,
  planImport,
  type ImportedIssue,
  type ImportPlan,
  type JiraExport,
  type UserMapping,
} from "../../src/features/import/jira-parser";
import { applyImport, type ApplyResult, type Exec } from "./import-apply";

// ---------------------------------------------------------------------------
// Epic dates
// ---------------------------------------------------------------------------

export type EpicDates = {
  dated: { key: string; startDate: string; dueDate: string }[];
  /** Epics left without dates: no children, or some child lacks a date. */
  skipped: { key: string; children: number; childrenWithoutDates: string[] }[];
};

/**
 * Import-only rule: an epic whose children all have both dates spans from the
 * earliest start to the latest due date. In the app epic dates stay free.
 */
export function withEpicDates(issues: ImportedIssue[]): { issues: ImportedIssue[]; epicDates: EpicDates } {
  const epicDates: EpicDates = { dated: [], skipped: [] };
  const out = issues.map((issue) => {
    if (issue.type !== "epic") return issue;
    const children = issues.filter((c) => c.parentNumber === issue.number);
    const incomplete = children.filter((c) => !c.startDate || !c.dueDate);
    if (children.length === 0 || incomplete.length > 0) {
      epicDates.skipped.push({
        key: issue.key,
        children: children.length,
        childrenWithoutDates: incomplete.map((c) => c.key),
      });
      return issue;
    }
    const startDate = children.map((c) => c.startDate!).sort()[0]!;
    const dueDate = children
      .map((c) => c.dueDate!)
      .sort()
      .at(-1)!;
    epicDates.dated.push({ key: issue.key, startDate, dueDate });
    return { ...issue, startDate, dueDate };
  });
  return { issues: out, epicDates };
}

// ---------------------------------------------------------------------------
// People: how every Jira name was resolved
// ---------------------------------------------------------------------------

export type NameResolution = {
  name: string;
  /** Where the name comes from in the export. */
  source: "assignee" | "reporter" | "original";
  result: { kind: "user"; email: string } | { kind: "external"; name: string };
  issues: number;
};

export function resolveNames(data: JiraExport, mapping: UserMapping): NameResolution[] {
  const resolve = createPersonResolver(mapping);
  const rows = new Map<string, NameResolution>();
  const add = (source: NameResolution["source"], name: string | null | undefined, accountId?: string | null) => {
    const person = resolve(name, accountId);
    if (!person || !name) return;
    const id = `${source}|${name.trim().toLowerCase()}`;
    const row = rows.get(id);
    if (row) row.issues++;
    else {
      rows.set(id, {
        name: name.trim(),
        source,
        result:
          person.kind === "user" ? { kind: "user", email: person.email } : { kind: "external", name: person.name },
        issues: 1,
      });
    }
  };
  for (const issue of data.issues) {
    add("assignee", issue.assignee, issue.assignee_account_id);
    add("reporter", issue.reporter);
    for (const name of parseDescription(issue.description).originalAssignees) add("original", name);
  }
  return [...rows.values()].sort((a, b) => a.source.localeCompare(b.source) || a.name.localeCompare(b.name, "it"));
}

// ---------------------------------------------------------------------------
// Target inspection (read-only)
// ---------------------------------------------------------------------------

export type MappedUserState = {
  email: string;
  displayName: string;
  role: string;
  /** active: has signed in; pending: placeholder row waiting for the first sign-in; missing: no row yet. */
  state: "active" | "pending" | "missing";
};

export type TargetState = {
  workspaceId: string;
  project: { id: string; key: string; name: string; color: string; issueCounter: number };
  existingIssues: number;
  /** First existing issues (by number), shown in the report when the target is not empty. */
  existing: { number: number; title: string; archived: boolean; createdAt: string }[];
  users: MappedUserState[];
  /** False when auth.users is not readable: existing rows are then reported as active. */
  signInKnown: boolean;
  labelsExisting: string[];
  labelsToCreate: string[];
  statuses: string[];
  missingStatuses: string[];
};

export class ImportRefusedError extends Error {}

export async function inspectTarget(
  exec: Exec,
  options: { workspaceSlug: string; projectKey: string; plan: ImportPlan; mapping: UserMapping },
): Promise<TargetState> {
  const { workspaceSlug, projectKey, plan, mapping } = options;
  const [ws] = await exec<{ id: string }>(`SELECT id FROM workspaces WHERE slug = $1`, [workspaceSlug]);
  if (!ws) throw new ImportRefusedError(`Workspace "${workspaceSlug}" non trovato: eseguire prima pnpm db:seed.`);

  const [project] = await exec<{
    id: string;
    key: string;
    name: string;
    color: string;
    issue_counter: number;
    archived_at: string | null;
  }>(`SELECT id, key, name, color, issue_counter, archived_at FROM projects WHERE workspace_id = $1 AND key = $2`, [
    ws.id,
    projectKey,
  ]);
  if (!project) {
    throw new ImportRefusedError(`Progetto ${projectKey} non trovato: l'import non crea progetti (pnpm db:seed).`);
  }
  if (project.archived_at) throw new ImportRefusedError(`Il progetto ${projectKey} è archiviato.`);

  const [{ n: existingIssues } = { n: 0 }] = await exec<{ n: number }>(
    `SELECT count(*)::int AS n FROM issues WHERE project_id = $1`,
    [project.id],
  );

  const existing = await exec<{ number: number; title: string; archived: boolean; created_at: string }>(
    `SELECT number, title, archived_at IS NOT NULL AS archived, created_at::date::text AS created_at
     FROM issues WHERE project_id = $1 ORDER BY number LIMIT 20`,
    [project.id],
  );

  const [{ known } = { known: false }] = await exec<{ known: boolean }>(
    `SELECT to_regclass('auth.users') IS NOT NULL AS known`,
  );
  const rows = await exec<{ email: string; signed_in: boolean }>(
    known
      ? `SELECT lower(u.email) AS email, EXISTS (SELECT 1 FROM auth.users a WHERE a.id = u.id) AS signed_in FROM users u`
      : `SELECT lower(u.email) AS email, true AS signed_in FROM users u`,
  );
  const signedIn = new Map(rows.map((r) => [r.email, r.signed_in]));
  const users: MappedUserState[] = mapping.users
    .filter((u) => u.email?.includes("@"))
    .map((u) => {
      const email = u.email!.trim().toLowerCase();
      const state = !signedIn.has(email) ? "missing" : signedIn.get(email) ? "active" : "pending";
      return { email, displayName: u.jira_display_name, role: u.role ?? "member", state };
    });

  const labels = await exec<{ name: string }>(`SELECT name FROM labels WHERE workspace_id = $1`, [ws.id]);
  const have = new Set(labels.map((l) => l.name.toLowerCase()));
  const statuses = await exec<{ name: string }>(`SELECT name FROM statuses WHERE project_id = $1 ORDER BY position`, [
    project.id,
  ]);
  const statusNames = new Set(statuses.map((s) => s.name.toLowerCase()));

  return {
    workspaceId: ws.id,
    project: {
      id: project.id,
      key: project.key,
      name: project.name,
      color: project.color,
      issueCounter: project.issue_counter,
    },
    existingIssues,
    existing: existing.map((e) => ({
      number: e.number,
      title: e.title,
      archived: e.archived,
      createdAt: e.created_at,
    })),
    users,
    signInKnown: known,
    labelsExisting: plan.labels.filter((l) => have.has(l.toLowerCase())),
    labelsToCreate: plan.labels.filter((l) => !have.has(l.toLowerCase())),
    statuses: statuses.map((s) => s.name),
    missingStatuses: [...new Set(plan.issues.map((i) => i.statusName))].filter(
      (s) => !statusNames.has(s.toLowerCase()),
    ),
  };
}

// ---------------------------------------------------------------------------
// Pending users
// ---------------------------------------------------------------------------

/**
 * Mapped users who never signed in get a placeholder row, exactly like the seed:
 * `claim_signin()` re-keys it to the Supabase Auth id at the first sign-in, so
 * their assignments are not lost (ADR-001, ADR-011).
 */
export async function ensurePendingUsers(exec: Exec, workspaceId: string, users: MappedUserState[]): Promise<string[]> {
  const created: string[] = [];
  for (const u of users.filter((x) => x.state === "missing")) {
    const [row] = await exec<{ id: string }>(
      `INSERT INTO users (email, display_name) VALUES ($1, $2)
       ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email RETURNING id`,
      [u.email, u.displayName],
    );
    await exec(
      `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, $3::workspace_role)
       ON CONFLICT (workspace_id, user_id) DO NOTHING`,
      [workspaceId, row!.id, u.role],
    );
    await exec(`INSERT INTO notification_prefs (user_id) VALUES ($1) ON CONFLICT DO NOTHING`, [row!.id]);
    await exec(
      `INSERT INTO allowed_signins (workspace_id, kind, value) VALUES ($1, 'email', $2) ON CONFLICT DO NOTHING`,
      [workspaceId, u.email],
    );
    created.push(u.email);
  }
  return created;
}

// ---------------------------------------------------------------------------
// Sample check
// ---------------------------------------------------------------------------

export type SampleExpectation = {
  key: string;
  title: string;
  status: string;
  /** Emails, any order. */
  assignees: string[];
  start_date: string | null;
  due_date: string | null;
  planned_days: number | null;
  /** For an epic: the computed value (weighted by planned days). */
  progress: number;
  risk: string;
  labels: string[];
  external_collaborators: string[];
};

export const SAMPLE_FIELDS = [
  "title",
  "status",
  "assignees",
  "start_date",
  "due_date",
  "planned_days",
  "progress",
  "risk",
  "labels",
  "external_collaborators",
] as const;
export type SampleField = (typeof SAMPLE_FIELDS)[number];

export type SampleCell = { field: SampleField; expected: string; found: string; ok: boolean };
export type SampleRow = { key: string; cells: SampleCell[]; ok: boolean };

const show = (value: unknown): string => {
  if (value === null || value === undefined) return "—";
  if (Array.isArray(value)) {
    return value.length
      ? [...value]
          .map(String)
          .sort((a, b) => a.localeCompare(b, "it"))
          .join(", ")
      : "—";
  }
  return String(value);
};

/** Reads the sample issues back from the database and compares them field by field. */
export async function checkSample(exec: Exec, projectId: string, sample: SampleExpectation[]): Promise<SampleRow[]> {
  const number = (key: string) => Number(/-(\d+)$/.exec(key)?.[1]);
  const found = await exec<Record<SampleField, unknown> & { number: number }>(
    `SELECT i.number, i.title, s.name AS status, i.start_date::text AS start_date, i.due_date::text AS due_date,
            i.planned_days, public.computed_progress(i)::int AS progress, i.risk::text AS risk,
            i.external_collaborators,
            ARRAY(SELECT lower(u.email) FROM issue_assignees a JOIN users u ON u.id = a.user_id
                  WHERE a.issue_id = i.id) AS assignees,
            ARRAY(SELECT l.name FROM issue_labels il JOIN labels l ON l.id = il.label_id
                  WHERE il.issue_id = i.id) AS labels
     FROM issues i JOIN statuses s ON s.id = i.status_id
     WHERE i.project_id = $1 AND i.archived_at IS NULL AND i.number = ANY($2::int[])`,
    [projectId, sample.map((s) => number(s.key))],
  );
  const byNumber = new Map(found.map((f) => [f.number, f]));
  return sample.map((expected) => {
    const row = byNumber.get(number(expected.key));
    const cells = SAMPLE_FIELDS.map((field) => {
      const want = show(expected[field]);
      const got = row ? show(row[field]) : "(assente)";
      return { field, expected: want, found: got, ok: want === got };
    });
    return { key: expected.key, cells, ok: cells.every((c) => c.ok) };
  });
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

export type ImportRunOptions = {
  data: JiraExport;
  mapping: UserMapping;
  workspaceSlug: string;
  projectKey: string;
  apply: boolean;
  /** Allows --apply on a project that already has issues (they are upserted by number). */
  force?: boolean;
};

export type ImportRun = {
  plan: ImportPlan;
  issues: ImportedIssue[];
  epicDates: EpicDates;
  names: NameResolution[];
  target: TargetState;
  applied: (ApplyResult & { pendingUsersCreated: string[] }) | null;
};

/** Plans the import without a database (used by the dry run when DATABASE_URL is missing). */
export function planJiraImport(data: JiraExport, mapping: UserMapping) {
  const plan = planImport(data, mapping);
  const { issues, epicDates } = withEpicDates(plan.issues);
  return { plan, issues, epicDates, names: resolveNames(data, mapping) };
}

/**
 * Dry run (default): reads the target and returns the report data, no writes.
 * With `apply`: writes inside the caller's transaction. Refuses a target that
 * already has issues unless `force` is set.
 */
export async function runJiraImport(exec: Exec, options: ImportRunOptions): Promise<ImportRun> {
  const { data, mapping, workspaceSlug, projectKey, apply, force } = options;
  const planned = planJiraImport(data, mapping);
  const target = await inspectTarget(exec, { workspaceSlug, projectKey, plan: planned.plan, mapping });

  if (!apply) return { ...planned, target, applied: null };

  if (target.existingIssues > 0 && !force) {
    throw new ImportRefusedError(
      `Il progetto ${projectKey} contiene già ${target.existingIssues} issue: import annullato, nulla è stato scritto. ` +
        `Per aggiornare le issue con lo stesso numero rilanciare con --force.`,
    );
  }

  const pendingUsersCreated = await ensurePendingUsers(exec, target.workspaceId, target.users);
  const result = await applyImport(exec, {
    workspaceId: target.workspaceId,
    project: { key: target.project.key, name: target.project.name, color: target.project.color },
    issues: planned.issues,
    labels: planned.plan.labels,
    source: "jira",
  });
  return { ...planned, target, applied: { ...result, pendingUsersCreated } };
}

// ---------------------------------------------------------------------------
// Report (Markdown, also printed to the terminal)
// ---------------------------------------------------------------------------

const table = (head: string[], rows: (string | number)[][]) =>
  [
    `| ${head.join(" | ")} |`,
    `| ${head.map(() => "---").join(" | ")} |`,
    ...rows.map((r) => `| ${r.join(" | ")} |`),
  ].join("\n");

const list = (items: string[]) => (items.length ? items.map((i) => `- ${i}`).join("\n") : "- (nessuno)");

export function renderReport(
  run: Omit<ImportRun, "target" | "applied"> & Partial<Pick<ImportRun, "target" | "applied">>,
  meta: { date: string; projectKey: string; mode: "dry-run" | "apply"; exportedAt?: string; sample?: SampleRow[] },
): string {
  const { plan, issues, epicDates, names, target, applied } = run;
  const count = (f: (i: ImportedIssue) => boolean) => issues.filter(f).length;
  const out: string[] = [];
  const h = (title: string) => out.push("", `## ${title}`, "");

  out.push(`# Import Jira → TASKME — ${meta.projectKey} — ${meta.date}`, "");
  out.push(
    `Modalità: **${meta.mode === "apply" ? "APPLY (scritture eseguite)" : "dry-run (nessuna scrittura)"}** · ` +
      `sorgente: export Jira ${plan.projectKey}${meta.exportedAt ? ` del ${meta.exportedAt}` : ""} · ` +
      `${plan.report.total} issue`,
  );
  if (meta.projectKey !== plan.projectKey) {
    out.push("", `> ATTENZIONE: l'export è del progetto ${plan.projectKey}, il target è ${meta.projectKey}.`);
  }

  h("Progetto di destinazione");
  if (!target) out.push("Database non letto (`DATABASE_URL` assente): report dai soli file.");
  else {
    out.push(
      `${target.project.key} "${target.project.name}": **${target.existingIssues} issue presenti**, contatore a ${target.project.issueCounter}.`,
    );
    if (target.existingIssues > 0) {
      const planned = new Set(issues.map((i) => i.number));
      out.push(
        "",
        "> ATTENZIONE: il progetto non è vuoto. `--apply` si rifiuta di partire senza `--force`.",
        "> Con `--force` le issue con lo stesso numero di una issue Jira vengono **sovrascritte**.",
        "",
        table(
          ["Issue presente", "Titolo", "Creata", "Archiviata", "Con --force"],
          target.existing.map((e) => [
            `${target.project.key}-${e.number}`,
            e.title.replace(/\|/g, "/"),
            e.createdAt,
            e.archived ? "sì" : "no",
            planned.has(e.number) ? "SOVRASCRITTA dalla issue Jira con lo stesso numero" : "resta com'è",
          ]),
        ),
      );
      if (target.existingIssues > target.existing.length) {
        out.push("", `(prime ${target.existing.length} di ${target.existingIssues})`);
      }
    }
  }
  if (applied) {
    out.push(
      "",
      `Risultato: **${applied.inserted} issue create, ${applied.updated} aggiornate**. ` +
        `Contatore riallineato a ${Math.max(...issues.map((i) => i.number))}. Nessuna notifica generata.`,
    );
  }

  h("Issue per tipo e stato");
  const statusNames = [...new Set(issues.map((i) => i.statusName))].sort();
  out.push(
    table(
      ["Tipo", ...statusNames, "Totale"],
      (["epic", "task", "subtask"] as const).map((type) => [
        type,
        ...statusNames.map((s) => count((i) => i.type === type && i.statusName === s)),
        plan.report.byType[type],
      ]),
    ),
  );
  if (target) {
    const unused = target.statuses.filter((s) => !statusNames.some((n) => n.toLowerCase() === s.toLowerCase()));
    out.push("", `Stati del progetto senza issue dopo l'import: ${unused.join(", ") || "nessuno"}.`);
    if (target.missingStatuses.length) {
      out.push(
        `> ATTENZIONE: stati assenti nel progetto (si userebbe lo stato iniziale): ${target.missingStatuses.join(", ")}.`,
      );
    }
  }

  h("Campi letti");
  out.push(
    table(
      ["Campo", "Issue"],
      [
        ["start_date (created alle 00:00:00)", count((i) => i.type !== "epic" && i.startDate !== null)],
        ["due_date", count((i) => i.type !== "epic" && i.dueDate !== null)],
        ["planned_days", plan.report.withPlannedDays],
        ["progress > 0", plan.report.withProgress],
        [
          "risk basso / medio / alto",
          (["low", "medium", "high"] as const).map((r) => count((i) => i.risk === r)).join(" / "),
        ],
        ["priorità diversa da media", count((i) => i.priority !== "medium")],
        ["con padre (epic)", count((i) => i.parentNumber !== null)],
      ],
    ),
  );

  h("Date delle epic (min inizio / max scadenza dei figli)");
  out.push(
    table(
      ["Epic", "Inizio", "Scadenza"],
      epicDates.dated.map((e) => [e.key, e.startDate, e.dueDate]),
    ),
  );
  if (epicDates.skipped.length) {
    out.push(
      "",
      "Epic lasciate senza date (un figlio non ha entrambe le date):",
      list(
        epicDates.skipped.map((e) =>
          e.children === 0 ? `${e.key}: nessun figlio` : `${e.key}: ${e.childrenWithoutDates.join(", ")}`,
        ),
      ),
    );
  }

  h("Persone");
  const label = {
    assignee: "Assegnatario Jira",
    reporter: "Reporter Jira",
    original: "Assegnatari originali",
  } as const;
  out.push(
    table(
      ["Origine", "Nome in Jira", "Diventa", "Issue"],
      names.map((n) => [
        label[n.source],
        n.name,
        n.result.kind === "user" ? `utente ${n.result.email}` : `collaboratore esterno "${n.result.name}"`,
        n.issues,
      ]),
    ),
  );
  if (target) {
    const stateText = {
      active: "attivo",
      pending: "in attesa del primo accesso",
      missing: "mai entrato, nessuna riga: l'import la crea in attesa del primo accesso",
    } as const;
    out.push(
      "",
      "Utenti del mapping:",
      list(target.users.map((u) => `${u.displayName} <${u.email}> (${u.role}): ${stateText[u.state]}`)),
    );
    if (!target.signInKnown) out.push("", "(`auth.users` non leggibile: gli utenti esistenti risultano attivi.)");
  }
  if (applied?.unknownEmails.length) {
    out.push(
      "",
      `> ATTENZIONE: email senza utente, finite fra i collaboratori esterni: ${applied.unknownEmails.join(", ")}.`,
    );
  }
  out.push(
    "",
    "Collaboratori esterni:",
    list(plan.report.externalNames.map((n) => `${n} (${count((i) => i.externalCollaborators.includes(n))} issue)`)),
  );

  h("Etichette");
  out.push(
    list(
      plan.labels.map((l) => {
        const state = !target ? "" : target.labelsToCreate.includes(l) ? " — da creare" : " — già presente";
        return `${l} (${count((i) => i.labels.includes(l))} issue)${applied && state === " — da creare" ? " — creata" : state}`;
      }),
    ),
  );

  h("Descrizioni residue");
  out.push(list(issues.filter((i) => i.description !== null).map((i) => `${i.key}: ${i.description}`)));

  h("Avvisi");
  out.push(list(plan.report.warnings.map((w) => `${w.key}: ${w.message}`)));

  if (meta.sample) {
    h("Verifica a campione (atteso / trovato)");
    out.push(renderSample(meta.sample));
  }
  return out.join("\n") + "\n";
}

export function renderSample(rows: SampleRow[]): string {
  const lines = rows.map((row) => {
    const bad = row.cells.filter((c) => !c.ok);
    return [
      row.key,
      ...row.cells.map((c) => (c.ok ? `✓ ${c.found}` : `✗ atteso ${c.expected}, trovato ${c.found}`)),
      bad.length ? "✗" : "✓",
    ];
  });
  const failed = rows.filter((r) => !r.ok).length;
  return (
    table(["Issue", ...SAMPLE_FIELDS, "Esito"], lines) +
    `\n\n${failed === 0 ? `Campione: ${rows.length} su ${rows.length} ✓` : `Campione: ${failed} issue con ✗ su ${rows.length}`}`
  );
}
