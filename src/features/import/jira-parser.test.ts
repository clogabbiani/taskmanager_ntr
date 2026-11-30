import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  createPersonResolver,
  keyNumber,
  parseDescription,
  planImport,
  plannedStartDate,
  toIsoTimestamp,
  type JiraExport,
  type JiraIssue,
  type UserMapping,
} from "./jira-parser";

const mapping: UserMapping = {
  users: [
    {
      jira_display_name: "Claudio Gabbiani",
      jira_account_id: "acc-c",
      email: "C@ntr.test",
      role: "owner",
      aliases: ["Claudio"],
    },
    { jira_display_name: "Edoardo Salamone", email: "e@ntr.test", role: "admin", aliases: ["Edoardo", "Salamone"] },
    { jira_display_name: "Merk", jira_account_id: "acc-m", email: null, role: "admin", aliases: ["Marco"] },
    { jira_display_name: "Nicola Ferrante", email: "n@ntr.test", role: "admin", aliases: ["Nicola"] },
  ],
  external_collaborator_normalization: { "india dev": "Indiani dev" },
};

const issue = (over: Partial<JiraIssue>): JiraIssue => ({
  key: "NBI-1",
  type: "Task",
  summary: "Titolo",
  description: null,
  status: "To Do",
  assignee: null,
  reporter: "Claudio Gabbiani",
  created: "2026-03-02T00:00:00.000+0100",
  updated: "2026-06-10T10:47:01.809+0200",
  duedate: null,
  priority: null,
  labels: [],
  parent_key: null,
  ...over,
});

const plan = (issues: JiraIssue[]) => planImport({ project: { key: "NBI", name: "NBI" }, issues }, mapping);

describe("parseDescription", () => {
  it("parses every segment and leaves no residual", () => {
    expect(
      parseDescription(
        "Rischio/Categoria: Rischio alto | Avanzamento: 30% | Giorni pianificati: 60 | Assegnatari originali: ICAPE, indiani",
      ),
    ).toEqual({
      risk: "high",
      labels: [],
      progress: 30,
      plannedDays: 60,
      originalAssignees: ["ICAPE", "indiani"],
      residual: null,
    });
  });

  it("maps the category to a label instead of a risk", () => {
    expect(parseDescription("Rischio/Categoria: In linea | Avanzamento: 75%").labels).toEqual(["In linea"]);
    expect(parseDescription("Rischio/Categoria: Obiettivo").labels).toEqual(["Obiettivo"]);
    expect(parseDescription("Rischio/Categoria: Obiettivo").risk).toBeNull();
  });

  it("treats every segment as optional", () => {
    expect(parseDescription("Avanzamento: 0% | Assegnatari originali: Claudio")).toMatchObject({
      risk: null,
      progress: 0,
      plannedDays: null,
      originalAssignees: ["Claudio"],
      residual: null,
    });
    expect(parseDescription(null).residual).toBeNull();
    expect(parseDescription("   ").residual).toBeNull();
  });

  it("keeps unknown text as residual", () => {
    const p = parseDescription("Vedi specifica v2 | Avanzamento: 10% | Rischio/Categoria: Boh");
    expect(p.progress).toBe(10);
    expect(p.residual).toBe("Vedi specifica v2 | Rischio/Categoria: Boh");
  });

  it("clamps progress to 100", () => {
    expect(parseDescription("Avanzamento: 250%").progress).toBe(100);
  });
});

describe("dates and keys", () => {
  it("takes the start date only from a local-midnight creation time", () => {
    expect(plannedStartDate("2025-11-01T00:00:00.000+0100")).toBe("2025-11-01");
    expect(plannedStartDate("2026-04-02T00:00:00.000+0200")).toBe("2026-04-02");
    expect(plannedStartDate("2026-06-07T16:56:49.524+0200")).toBeNull();
    expect(plannedStartDate("2026-06-07T00:00:00.001+0200")).toBeNull();
  });

  it("normalises the Jira offset", () => {
    expect(toIsoTimestamp("2025-11-01T00:00:00.000+0100")).toBe("2025-11-01T00:00:00.000+01:00");
    expect(Date.parse(toIsoTimestamp("2025-11-01T00:00:00.000+0100"))).toBe(Date.UTC(2025, 9, 31, 23));
  });

  it("extracts the number from a key", () => {
    expect(keyNumber("NBI-41")).toBe(41);
    expect(() => keyNumber("NBI")).toThrow();
  });
});

describe("createPersonResolver", () => {
  const resolve = createPersonResolver(mapping);

  it("resolves display names, aliases and account ids to users with an email", () => {
    expect(resolve("Claudio Gabbiani")).toEqual({ kind: "user", email: "c@ntr.test", displayName: "Claudio Gabbiani" });
    expect(resolve("salamone")).toMatchObject({ kind: "user", email: "e@ntr.test" });
    expect(resolve("Whatever", "acc-c")).toMatchObject({ kind: "user", email: "c@ntr.test" });
  });

  it("sends mapped users without an email to external collaborators", () => {
    expect(resolve("Marco")).toEqual({ kind: "external", name: "Merk" });
    expect(resolve("Merk", "acc-m")).toEqual({ kind: "external", name: "Merk" });
  });

  it("normalises external names", () => {
    expect(resolve("india dev")).toEqual({ kind: "external", name: "Indiani dev" });
    expect(resolve("indiani")).toEqual({ kind: "external", name: "Indiani dev" });
    expect(resolve("Indiani dev")).toEqual({ kind: "external", name: "Indiani dev" });
    expect(resolve("Indiani fornitori")).toEqual({ kind: "external", name: "Indiani fornitori" });
    expect(resolve("ICAPE")).toEqual({ kind: "external", name: "ICAPE" });
    expect(resolve(null)).toBeNull();
  });
});

describe("planImport", () => {
  it("maps a full issue", () => {
    const { issues } = plan([
      issue({ key: "NBI-7", type: "Epic", summary: "Cloud", created: "2025-10-01T09:00:00.000+0200" }),
      issue({
        key: "NBI-41",
        summary: " Setup ambiente GCP ",
        description:
          "Rischio/Categoria: Rischio basso | Avanzamento: 100% | Giorni pianificati: 20 | Assegnatari originali: Claudio, india dev, Marco",
        status: "Done",
        assignee: "Edoardo Salamone",
        created: "2025-11-01T00:00:00.000+0100",
        duedate: "2025-11-21",
        labels: ["rischio-basso", "in-linea"],
        parent_key: "NBI-7",
      }),
    ]);
    expect(issues.map((i) => i.key)).toEqual(["NBI-7", "NBI-41"]);
    expect(issues[1]).toMatchObject({
      number: 41,
      type: "task",
      parentNumber: 7,
      title: "Setup ambiente GCP",
      description: null,
      statusName: "Done",
      priority: "medium",
      risk: "low",
      progress: 100,
      plannedDays: 20,
      startDate: "2025-11-01",
      dueDate: "2025-11-21",
      labels: ["In linea"],
      assigneeEmails: ["e@ntr.test", "c@ntr.test"],
      externalCollaborators: ["Indiani dev", "Merk"],
      createdByEmail: "c@ntr.test",
    });
  });

  it("lets the risk label win over the description and reports it", () => {
    const { issues, report } = plan([
      issue({ description: "Rischio/Categoria: Rischio basso", labels: ["rischio-alto"] }),
    ]);
    expect(issues[0]!.risk).toBe("high");
    expect(report.warnings).toHaveLength(1);
  });

  it("does not create labels for risk labels and never writes epic progress", () => {
    const { issues, labels } = plan([
      issue({ type: "Epic", description: "Avanzamento: 40%", labels: ["rischio-medio", "obiettivo"] }),
    ]);
    expect(labels).toEqual(["Obiettivo"]);
    expect(issues[0]).toMatchObject({ progress: 0, risk: "medium" });
  });

  it("keeps the residual description and maps the priority", () => {
    const { issues } = plan([issue({ description: "Nota libera | Avanzamento: 5%", priority: "High" })]);
    expect(issues[0]).toMatchObject({ description: "Nota libera", progress: 5, priority: "high" });
  });

  it("has no start date when the issue was created during the day", () => {
    const { issues } = plan([issue({ created: "2026-06-07T16:56:49.527+0200", duedate: "2026-07-01" })]);
    expect(issues[0]).toMatchObject({ startDate: null, dueDate: "2026-07-01" });
  });

  it("drops a start date after the due date", () => {
    const { issues, report } = plan([issue({ created: "2026-03-10T00:00:00.000+0100", duedate: "2026-03-01" })]);
    expect(issues[0]!.startDate).toBeNull();
    expect(report.warnings[0]!.message).toMatch(/start/);
  });

  it("falls back to the owner when the reporter is unknown", () => {
    expect(plan([issue({ reporter: "Somebody Else" })]).issues[0]!.createdByEmail).toBe("c@ntr.test");
  });

  it("orders by creation time and issues ascending ranks", () => {
    const { issues } = plan([
      issue({ key: "NBI-3", created: "2026-03-01T00:00:00.000+0100" }),
      issue({ key: "NBI-2", created: "2026-01-01T00:00:00.000+0100" }),
      issue({ key: "NBI-1", created: "2026-01-01T00:00:00.000+0100" }),
    ]);
    expect(issues.map((i) => i.number)).toEqual([1, 2, 3]);
    expect([...issues].sort((a, b) => (a.rank < b.rank ? -1 : 1)).map((i) => i.number)).toEqual([1, 2, 3]);
  });

  it("drops parents that would break the hierarchy", () => {
    const { issues, report } = plan([
      issue({ key: "NBI-1", type: "Task" }),
      issue({ key: "NBI-2", type: "Task", parent_key: "NBI-1" }),
      issue({ key: "NBI-3", type: "Task", parent_key: "NBI-99" }),
    ]);
    expect(issues.map((i) => i.parentNumber)).toEqual([null, null, null]);
    expect(report.warnings).toHaveLength(2);
  });
});

describe("the real NBI export", () => {
  const root = path.resolve(__dirname, "../../..");
  const data = JSON.parse(readFileSync(path.join(root, "migration/jira_export_nbi.json"), "utf8")) as JiraExport;
  const realMapping = JSON.parse(readFileSync(path.join(root, "migration/user_mapping.json"), "utf8")) as UserMapping;
  const result = planImport(data, realMapping);

  it("has 77 issues: 12 epics and 65 tasks", () => {
    expect(result.report.total).toBe(77);
    expect(result.report.byType).toEqual({ epic: 12, task: 65, subtask: 0 });
  });

  it("empties every description (they only hold the known segments)", () => {
    expect(result.report.descriptionsKept).toBe(0);
  });

  it("creates only the In linea and Obiettivo labels", () => {
    expect(result.labels).toEqual(["In linea", "Obiettivo"]);
  });

  it("keeps the Jira numbers and a valid hierarchy", () => {
    const byNumber = new Map(result.issues.map((i) => [i.number, i]));
    expect(byNumber.get(41)).toMatchObject({ title: "Setup ambiente GCP", parentNumber: 7, startDate: "2025-11-01" });
    for (const i of result.issues) {
      if (i.parentNumber !== null) expect(byNumber.get(i.parentNumber)!.type).toBe("epic");
      if (i.startDate && i.dueDate) expect(i.startDate <= i.dueDate).toBe(true);
    }
  });

  it("normalises the Indian developers and never leaves an alias of a mapped user outside", () => {
    expect(result.report.externalNames).toContain("Indiani dev");
    expect(result.report.externalNames).not.toContain("india dev");
    expect(result.report.externalNames).not.toContain("indiani");
    expect(result.report.externalNames).not.toContain("Claudio");
    expect(result.report.externalNames).not.toContain("Salamone");
  });
});
