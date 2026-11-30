/**
 * Jira → TASKME mapping (CLAUDE.md §7). Pure functions, no I/O: used by
 * `pnpm db:seed:demo` now and by `scripts/import-jira.ts` in M4.
 */
import type { IssuePriority, IssueRisk, IssueType } from "@/features/issues/model";
import { sequence } from "@/lib/rank";

export type JiraIssue = {
  key: string;
  type: string;
  summary: string;
  description: string | null;
  status: string;
  assignee: string | null;
  assignee_account_id?: string | null;
  reporter: string | null;
  created: string;
  updated: string;
  duedate: string | null;
  priority: string | null;
  labels: string[] | null;
  parent_key?: string | null;
};

export type JiraExport = { project: { key: string; name: string }; issues: JiraIssue[] };

export type MappedUser = {
  jira_display_name: string;
  jira_account_id?: string | null;
  email: string | null;
  aliases?: string[];
  role?: string;
};

export type UserMapping = {
  users: MappedUser[];
  external_collaborator_normalization?: Record<string, string>;
};

export type ImportedIssue = {
  /** Original Jira key, e.g. "NBI-41". */
  key: string;
  number: number;
  type: IssueType;
  parentNumber: number | null;
  title: string;
  description: string | null;
  statusName: string;
  priority: IssuePriority;
  risk: IssueRisk;
  progress: number;
  plannedDays: number | null;
  startDate: string | null;
  dueDate: string | null;
  labels: string[];
  assigneeEmails: string[];
  externalCollaborators: string[];
  createdByEmail: string | null;
  createdAt: string;
  updatedAt: string;
  rank: string;
};

// ---------------------------------------------------------------------------
// Description segments
// ---------------------------------------------------------------------------

export type ParsedDescription = {
  risk: IssueRisk | null;
  labels: string[];
  progress: number | null;
  plannedDays: number | null;
  originalAssignees: string[];
  /** Text left once the known segments are removed (null when nothing is left). */
  residual: string | null;
};

const RISK_WORD: Record<string, IssueRisk> = { basso: "low", medio: "medium", alto: "high" };
const CATEGORY_LABEL: Record<string, string> = { "in linea": "In linea", obiettivo: "Obiettivo" };

/**
 * Parses `Rischio/Categoria: X | Avanzamento: N% | Giorni pianificati: G |
 * Assegnatari originali: A, B`. Every segment is optional; anything else is
 * kept as residual text.
 */
export function parseDescription(description: string | null | undefined): ParsedDescription {
  const out: ParsedDescription = {
    risk: null,
    labels: [],
    progress: null,
    plannedDays: null,
    originalAssignees: [],
    residual: null,
  };
  if (!description?.trim()) return out;

  const residual: string[] = [];
  for (const raw of description.split("|")) {
    const segment = raw.trim();
    if (!segment) continue;
    let m: RegExpExecArray | null;
    if ((m = /^Rischio\s*\/\s*Categoria\s*:\s*(.+)$/i.exec(segment))) {
      const value = m[1]!.trim().toLowerCase();
      const risk = /^rischio\s+(basso|medio|alto)$/.exec(value);
      if (risk) out.risk = RISK_WORD[risk[1]!]!;
      else if (CATEGORY_LABEL[value]) out.labels.push(CATEGORY_LABEL[value]);
      else residual.push(segment);
    } else if ((m = /^Avanzamento\s*:\s*(\d{1,3})\s*%?$/i.exec(segment))) {
      out.progress = Math.min(100, Number(m[1]));
    } else if ((m = /^Giorni pianificati\s*:\s*(\d+)$/i.exec(segment))) {
      out.plannedDays = Number(m[1]);
    } else if ((m = /^Assegnatari originali\s*:\s*(.+)$/i.exec(segment))) {
      out.originalAssignees = m[1]!
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else {
      residual.push(segment);
    }
  }
  out.residual = residual.length ? residual.join(" | ") : null;
  return out;
}

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

export type Person = { kind: "user"; email: string; displayName: string } | { kind: "external"; name: string };

const BUILTIN_NORMALIZATION: Record<string, string> = {
  "indiani dev": "Indiani dev",
  "india dev": "Indiani dev",
  indiani: "Indiani dev",
};

/**
 * Resolves a Jira display name, account id or "Assegnatari originali" alias to
 * a mapped user (only when the mapping has an email for them) or to an
 * external collaborator name, normalised.
 */
export function createPersonResolver(mapping: UserMapping) {
  const byName = new Map<string, MappedUser>();
  const byAccount = new Map<string, MappedUser>();
  for (const u of mapping.users) {
    byName.set(u.jira_display_name.trim().toLowerCase(), u);
    for (const alias of u.aliases ?? []) byName.set(alias.trim().toLowerCase(), u);
    if (u.jira_account_id) byAccount.set(u.jira_account_id, u);
  }
  const normalization = new Map<string, string>(Object.entries(BUILTIN_NORMALIZATION));
  for (const [from, to] of Object.entries(mapping.external_collaborator_normalization ?? {})) {
    normalization.set(from.trim().toLowerCase(), to);
  }

  return (name: string | null | undefined, accountId?: string | null): Person | null => {
    const clean = name?.trim() ?? "";
    const user = (accountId ? byAccount.get(accountId) : undefined) ?? byName.get(clean.toLowerCase());
    if (user) {
      return user.email?.includes("@")
        ? { kind: "user", email: user.email.trim().toLowerCase(), displayName: user.jira_display_name }
        : { kind: "external", name: user.jira_display_name };
    }
    if (!clean) return null;
    return { kind: "external", name: normalization.get(clean.toLowerCase()) ?? clean };
  };
}

// ---------------------------------------------------------------------------
// Issue mapping
// ---------------------------------------------------------------------------

const TYPE: Record<string, IssueType> = { epic: "epic", task: "task", "sub-task": "subtask", subtask: "subtask" };
const PRIORITY: Record<string, IssuePriority> = {
  highest: "highest",
  high: "high",
  medium: "medium",
  low: "low",
  lowest: "lowest",
};
const LABEL_RISK: Record<string, IssueRisk> = {
  "rischio-basso": "low",
  "rischio-medio": "medium",
  "rischio-alto": "high",
};
const LABEL_NAME: Record<string, string> = { "in-linea": "In linea", obiettivo: "Obiettivo" };

/** "NBI-41" → 41. */
export function keyNumber(key: string): number {
  const m = /-(\d+)$/.exec(key.trim());
  if (!m) throw new Error(`Invalid Jira key "${key}"`);
  return Number(m[1]);
}

/** Jira timestamps use "+0100": normalise to "+01:00" so every engine parses them. */
export function toIsoTimestamp(jira: string): string {
  return jira.replace(/([+-]\d{2})(\d{2})$/, "$1:$2");
}

/**
 * Planned dates were imported into Jira from a Gantt as `created` at exactly
 * 00:00:00 local time: those are start dates. Returns the local calendar date.
 */
export function plannedStartDate(created: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})T00:00:00(?:\.0+)?(?:Z|[+-]\d{2}:?\d{2})?$/.exec(created.trim());
  return m ? m[1]! : null;
}

export type ImportWarning = { key: string; message: string };

function mapIssue(
  raw: JiraIssue,
  resolve: ReturnType<typeof createPersonResolver>,
  ownerEmail: string | null,
  warnings: ImportWarning[],
): Omit<ImportedIssue, "rank"> {
  const warn = (message: string) => warnings.push({ key: raw.key, message });
  const type = TYPE[raw.type.trim().toLowerCase()];
  if (!type) throw new Error(`${raw.key}: unknown issue type "${raw.type}"`);

  const parsed = parseDescription(raw.description);

  let risk: IssueRisk = parsed.risk ?? "none";
  const labels = new Set(parsed.labels);
  for (const label of raw.labels ?? []) {
    const l = label.trim().toLowerCase();
    if (LABEL_RISK[l]) {
      if (parsed.risk && parsed.risk !== LABEL_RISK[l]) warn(`risk: label "${label}" wins over the description`);
      risk = LABEL_RISK[l];
    } else if (LABEL_NAME[l]) labels.add(LABEL_NAME[l]);
    else if (l) labels.add(label.trim());
  }

  const assigneeEmails = new Set<string>();
  const externals = new Set<string>();
  const add = (p: Person | null) => {
    if (!p) return;
    if (p.kind === "user") assigneeEmails.add(p.email);
    else externals.add(p.name);
  };
  add(resolve(raw.assignee, raw.assignee_account_id));
  for (const name of parsed.originalAssignees) add(resolve(name));

  const reporter = resolve(raw.reporter);
  const createdByEmail = reporter?.kind === "user" ? reporter.email : ownerEmail;

  const dueDate = raw.duedate && /^\d{4}-\d{2}-\d{2}$/.test(raw.duedate) ? raw.duedate : null;
  let startDate = plannedStartDate(raw.created);
  if (startDate && dueDate && startDate > dueDate) {
    warn(`start ${startDate} is after due ${dueDate}: start date dropped`);
    startDate = null;
  }

  const priority = raw.priority ? PRIORITY[raw.priority.trim().toLowerCase()] : undefined;
  if (raw.priority && !priority) warn(`unknown priority "${raw.priority}": medium`);

  return {
    key: raw.key,
    number: keyNumber(raw.key),
    type,
    parentNumber: type !== "epic" && raw.parent_key ? keyNumber(raw.parent_key) : null,
    title: raw.summary.trim(),
    description: parsed.residual,
    statusName: raw.status.trim(),
    priority: priority ?? "medium",
    risk,
    // Epic progress is derived from the children, never written (§3.3).
    progress: type === "epic" ? 0 : (parsed.progress ?? 0),
    plannedDays: parsed.plannedDays,
    startDate,
    dueDate,
    labels: [...labels],
    assigneeEmails: [...assigneeEmails],
    externalCollaborators: [...externals],
    createdByEmail,
    createdAt: toIsoTimestamp(raw.created),
    updatedAt: toIsoTimestamp(raw.updated),
  };
}

export type ImportPlan = {
  projectKey: string;
  issues: ImportedIssue[];
  labels: string[];
  report: {
    total: number;
    byType: Record<IssueType, number>;
    withStartDate: number;
    withDueDate: number;
    withProgress: number;
    withPlannedDays: number;
    withRisk: number;
    descriptionsKept: number;
    /** Names that did not match a mapped user and became external collaborators. */
    externalNames: string[];
    assignedUsers: string[];
    warnings: ImportWarning[];
  };
};

/** Maps a whole export. Issues come back in `created` order, which is also the initial rank. */
export function planImport(data: JiraExport, mapping: UserMapping): ImportPlan {
  const resolve = createPersonResolver(mapping);
  const owner = mapping.users.find((u) => u.role === "owner" && u.email?.includes("@"));
  const warnings: ImportWarning[] = [];

  const mapped = data.issues
    .map((raw) => mapIssue(raw, resolve, owner?.email?.trim().toLowerCase() ?? null, warnings))
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.number - b.number);

  const numbers = new Set<number>();
  for (const i of mapped) {
    if (numbers.has(i.number)) throw new Error(`Duplicate issue number ${i.number}`);
    numbers.add(i.number);
  }
  const byNumber = new Map(mapped.map((i) => [i.number, i]));
  for (const i of mapped) {
    const parent = i.parentNumber === null ? undefined : byNumber.get(i.parentNumber);
    if (i.parentNumber !== null && !parent) {
      warnings.push({ key: i.key, message: `parent ${i.parentNumber} is not in the export: imported without parent` });
      i.parentNumber = null;
    } else if (
      parent &&
      !((i.type === "task" && parent.type === "epic") || (i.type === "subtask" && parent.type === "task"))
    ) {
      warnings.push({ key: i.key, message: `parent ${parent.key} is a ${parent.type}: imported without parent` });
      i.parentNumber = null;
    }
    if (i.type === "subtask" && i.parentNumber === null) {
      warnings.push({ key: i.key, message: "subtask without a task parent: imported as task" });
      i.type = "task";
    }
  }

  const ranks = sequence(mapped.length);
  const issues = mapped.map((i, index) => ({ ...i, rank: ranks[index]! }));

  const count = (f: (i: ImportedIssue) => boolean) => issues.filter(f).length;
  return {
    projectKey: data.project.key,
    issues,
    labels: [...new Set(issues.flatMap((i) => i.labels))].sort(),
    report: {
      total: issues.length,
      byType: {
        epic: count((i) => i.type === "epic"),
        task: count((i) => i.type === "task"),
        subtask: count((i) => i.type === "subtask"),
      },
      withStartDate: count((i) => i.startDate !== null),
      withDueDate: count((i) => i.dueDate !== null),
      withProgress: count((i) => i.progress > 0),
      withPlannedDays: count((i) => i.plannedDays !== null),
      withRisk: count((i) => i.risk !== "none"),
      descriptionsKept: count((i) => i.description !== null),
      externalNames: [...new Set(issues.flatMap((i) => i.externalCollaborators))].sort((a, b) =>
        a.localeCompare(b, "it"),
      ),
      assignedUsers: [...new Set(issues.flatMap((i) => i.assigneeEmails))].sort(),
      warnings,
    },
  };
}
