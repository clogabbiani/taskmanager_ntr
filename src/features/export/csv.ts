/**
 * CSV of the issues of a project (CLAUDE.md §6.5), made for Excel in Italian:
 * semicolon separator, CRLF, UTF-8 with BOM, dates as gg/mm/aaaa. Pure.
 */
import { it } from "@/i18n/it";
import { formatDate } from "@/lib/dates";

export const CSV_SEPARATOR = ";";
export const CSV_BOM = String.fromCharCode(0xfeff);

/**
 * One cell: quoted when needed, and neutralised when it could be read as a
 * formula by a spreadsheet (a title starting with = + - @ is still just text).
 */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[";\r\n]/.test(text) || text !== text.trim() ? `"${text.replace(/"/g, '""')}"` : text;
}

export const csvRow = (cells: readonly (string | number | null | undefined)[]) =>
  cells.map(csvCell).join(CSV_SEPARATOR);

export type CsvIssue = {
  number: number;
  title: string;
  type: "epic" | "task" | "subtask";
  parent_number: number | null;
  status_name: string;
  priority: "lowest" | "low" | "medium" | "high" | "highest";
  assignees: string[];
  labels: string[];
  start_date: string | null;
  due_date: string | null;
  planned_days: number | null;
  progress: number;
  risk: "none" | "low" | "medium" | "high";
  external_collaborators: string[];
  created_at: string;
  updated_at: string;
  archived_at: string | null;
};

const day = (timestamp: string | null) => (timestamp ? formatDate(timestamp.slice(0, 10)) : "");

export function issuesCsv(projectKey: string, issues: readonly CsvIssue[]): string {
  const h = it.data.csv;
  const header = [
    h.key,
    h.title,
    h.type,
    h.parent,
    h.status,
    h.priority,
    h.assignees,
    h.labels,
    h.start_date,
    h.due_date,
    h.planned_days,
    h.progress,
    h.risk,
    h.external_collaborators,
    h.created_at,
    h.updated_at,
    h.archived,
  ];
  const lines = issues.map((i) =>
    csvRow([
      `${projectKey}-${i.number}`,
      i.title,
      it.issue.types[i.type],
      i.parent_number === null ? "" : `${projectKey}-${i.parent_number}`,
      i.status_name,
      it.issue.priorities[i.priority],
      i.assignees.join(", "),
      i.labels.join(", "),
      formatDate(i.start_date),
      formatDate(i.due_date),
      i.planned_days,
      i.progress,
      it.issue.risks[i.risk],
      i.external_collaborators.join(", "),
      day(i.created_at),
      day(i.updated_at),
      i.archived_at ? h.yes : h.no,
    ]),
  );
  return `${CSV_BOM}${[csvRow(header), ...lines].join("\r\n")}\r\n`;
}

/** File name of a download: ASCII, with the date. */
export const exportFileName = (stem: string, date: string, extension: "json" | "csv") =>
  `${stem.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "export"}-${date}.${extension}`;
