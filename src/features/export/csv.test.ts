import { describe, expect, it } from "vitest";
import { CSV_BOM, csvCell, csvRow, exportFileName, issuesCsv, type CsvIssue } from "./csv";

const issue = (partial: Partial<CsvIssue> = {}): CsvIssue => ({
  number: 41,
  title: "Setup ambiente GCP",
  type: "task",
  parent_number: 7,
  status_name: "Done",
  priority: "medium",
  assignees: ["Claudio Gabbiani", "Edoardo Salamone"],
  labels: ["In linea"],
  start_date: "2025-11-01",
  due_date: "2025-11-21",
  planned_days: 20,
  progress: 100,
  risk: "low",
  external_collaborators: ["ICAPE"],
  created_at: "2025-11-01T00:00:00+00:00",
  updated_at: "2026-06-10T08:47:00+00:00",
  archived_at: null,
  ...partial,
});

describe("csvCell", () => {
  it("leaves plain values alone", () => {
    expect(csvCell("Titolo")).toBe("Titolo");
    expect(csvCell(20)).toBe("20");
    expect(csvCell(0)).toBe("0");
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
  });

  it("quotes separators, quotes, line breaks and outer spaces", () => {
    expect(csvCell("a;b")).toBe('"a;b"');
    expect(csvCell('dice "ciao"')).toBe('"dice ""ciao"""');
    expect(csvCell("riga 1\nriga 2")).toBe('"riga 1\nriga 2"');
    expect(csvCell(" spazi ")).toBe('" spazi "');
    expect(csvCell("a, b")).toBe("a, b");
  });

  it("neutralises text a spreadsheet would run as a formula", () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe('"\'=HYPERLINK(""http://x"")"');
    expect(csvCell("+39 02 1234")).toBe("'+39 02 1234");
    expect(csvCell("-urgente")).toBe("'-urgente");
    expect(csvCell("@claudio")).toBe("'@claudio");
    // Numbers stay numbers.
    expect(csvCell(-5)).toBe("-5");
  });

  it("joins a row with semicolons", () => {
    expect(csvRow(["DEMO-1", "a;b", 3, null])).toBe('DEMO-1;"a;b";3;');
  });
});

describe("issuesCsv", () => {
  it("writes header and rows for Excel in Italian", () => {
    const csv = issuesCsv("DEMO", [
      issue(),
      issue({ number: 7, type: "epic", parent_number: null, archived_at: "2026-01-01T00:00:00Z" }),
    ]);
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines).toHaveLength(4);
    expect(lines[3]).toBe("");
    expect(lines[0]).toBe(
      "Chiave;Titolo;Tipo;Padre;Stato;Priorità;Assegnatari;Etichette;Inizio;Scadenza;Giorni pianificati;Avanzamento %;Rischio;Collaboratori esterni;Creata;Aggiornata;Archiviata",
    );
    expect(lines[1]).toBe(
      "DEMO-41;Setup ambiente GCP;Task;DEMO-7;Done;Media;Claudio Gabbiani, Edoardo Salamone;In linea;01/11/2025;21/11/2025;20;100;Basso;ICAPE;01/11/2025;10/06/2026;no",
    );
    expect(lines[2]!.startsWith("DEMO-7;Setup ambiente GCP;Epic;;Done;")).toBe(true);
    expect(lines[2]!.endsWith(";sì")).toBe(true);
  });

  it("keeps empty dates and numbers empty", () => {
    const csv = issuesCsv("DEMO", [issue({ start_date: null, due_date: null, planned_days: null, assignees: [] })]);
    expect(csv.split("\r\n")[1]).toContain(";;In linea;;;;100;");
  });
});

describe("exportFileName", () => {
  it("is ASCII with the date", () => {
    expect(exportFileName("taskme-DEMO", "2026-12-01", "csv")).toBe("taskme-DEMO-2026-12-01.csv");
    expect(exportFileName("NTR Biosensors / Italia", "2026-12-01", "json")).toBe(
      "NTR-Biosensors-Italia-2026-12-01.json",
    );
    expect(exportFileName("///", "2026-12-01", "json")).toBe("export-2026-12-01.json");
  });
});
