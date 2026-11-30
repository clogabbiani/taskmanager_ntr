/**
 * Inflates the DEMO project with generated issues (`pnpm db:seed:demo --size N`)
 * for the performance checks of PROMPT_M2 §15. Deterministic: the same size
 * always yields the same issues, so re-running the seed is still idempotent.
 */
import type { ImportedIssue } from "../../src/features/import/jira-parser";
import { sequence } from "../../src/lib/rank";

/** mulberry32: tiny seeded PRNG, good enough for demo data. */
export function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const VERBS = ["Verifica", "Progettazione", "Test", "Revisione", "Integrazione", "Calibrazione", "Documentazione"];
const OBJECTS = ["sensore", "firmware", "scheda", "app", "cloud", "connettore", "batteria", "case", "protocollo BLE"];
const STATUSES = ["To Do", "To Do", "In Progress", "Review", "Done", "Done"];
const RISKS = ["none", "none", "low", "low", "medium", "high"] as const;
const PRIORITIES = ["lowest", "low", "medium", "medium", "medium", "high", "highest"] as const;

const DAY = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Returns `base` plus generated tasks and subtasks up to `size` issues in total. */
export function inflate(base: ImportedIssue[], size: number, projectKey: string): ImportedIssue[] {
  if (size <= base.length) return base;
  const random = prng(size);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;

  const epics = base.filter((i) => i.type === "epic");
  const emails = [...new Set(base.flatMap((i) => i.assigneeEmails))];
  const externals = [...new Set(base.flatMap((i) => i.externalCollaborators))];
  const labels = [...new Set(base.flatMap((i) => i.labels))];
  const dated = base.filter((i) => i.startDate).map((i) => Date.parse(`${i.startDate}T00:00:00Z`));
  const from = dated.length ? Math.min(...dated) : Date.UTC(2026, 0, 1);
  const span = 420;

  const out = [...base];
  const tasks: ImportedIssue[] = [];
  let number = Math.max(0, ...base.map((i) => i.number));
  while (out.length < size) {
    number++;
    const subtask = tasks.length > 0 && random() < 0.15;
    const parent = subtask ? pick(tasks) : epics.length && random() < 0.9 ? pick(epics) : null;
    const planned = 3 + Math.floor(random() * 40);
    const start = from + Math.floor(random() * span) * DAY;
    const hasDates = random() < 0.9;
    const status = pick(STATUSES);
    const created = new Date(start - 7 * DAY).toISOString();
    const issue: ImportedIssue = {
      key: `${projectKey}-${number}`,
      number,
      type: subtask ? "subtask" : "task",
      parentNumber: parent?.number ?? null,
      title: `${pick(VERBS)} ${pick(OBJECTS)} #${number}`,
      description: null,
      statusName: status,
      priority: pick(PRIORITIES),
      risk: pick(RISKS),
      progress: status === "Done" ? 100 : status === "To Do" ? 0 : Math.floor(random() * 19) * 5,
      plannedDays: planned,
      startDate: hasDates ? isoDay(start) : null,
      dueDate: hasDates ? isoDay(start + planned * DAY) : null,
      labels: labels.length && random() < 0.25 ? [pick(labels)] : [],
      assigneeEmails: emails.length && random() < 0.8 ? [pick(emails)] : [],
      externalCollaborators: externals.length && random() < 0.2 ? [pick(externals)] : [],
      createdByEmail: base[0]?.createdByEmail ?? null,
      createdAt: created,
      updatedAt: created,
      rank: "",
    };
    if (!subtask) tasks.push(issue);
    out.push(issue);
  }

  // Generated issues rank after the imported ones, keeping the imported order intact.
  const ranks = sequence(out.length);
  return out.map((issue, index) => ({ ...issue, rank: ranks[index]! }));
}
