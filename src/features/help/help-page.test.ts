import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it as test, vi } from "vitest";
import { canAdmin, canWrite } from "@/features/auth/permissions";
import { it } from "@/i18n/it";
import { welcomeKey } from "./welcome";

vi.mock("@/features/auth/session", () => ({ requireMember: async () => ({ id: "u1", role: "member" }) }));

const h = it.help;
const sections = [...h.sections, h.shortcuts, h.roles, h.jira];

describe("quick guide (/help)", () => {
  test("renders every section on one page, with the contents list pointing at them", async () => {
    const { default: HelpPage } = await import("@/app/(app)/help/page");
    const html = renderToStaticMarkup(await HelpPage());
    expect(html).toContain(`<h1`);
    for (const s of sections) {
      expect(html, s.id).toContain(`href="#${s.id}"`);
      expect(html, s.id).toContain(`id="${s.id}"`);
    }
    expect(html.match(/<h2/g)).toHaveLength(sections.length);
    // Shortcuts and roles tables: one row per entry plus the two header rows.
    expect(html.match(/<tr/g)).toHaveLength(h.shortcuts.rows.length + h.roles.rows.length + 2);
  });

  test("covers the topics the team asked for", () => {
    expect(h.sections.map((s) => s.id)).toEqual([
      "creare",
      "gerarchia",
      "campi",
      "viste",
      "miei-task",
      "commenti",
      "allegati",
      "notifiche",
      "viste-salvate",
    ]);
    expect(new Set(sections.map((s) => s.id)).size).toBe(sections.length);
    expect(h.jira.paragraphs.join(" ")).toContain("Le chiavi NBI-n sono le stesse di Jira");
    for (const view of ["Tabella", "Kanban", "Timeline", "Calendario"]) {
      expect(h.sections.find((s) => s.id === "viste")!.items.some((i) => i.startsWith(`${view}:`))).toBe(true);
      expect(h.shortcuts.rows.some((r) => r.where === view)).toBe(true);
    }
    expect(h.shortcuts.rows.find((r) => r.keys === "C")?.action).toBe("Nuova issue");
  });

  test("the roles table agrees with the permission rules of the app", () => {
    const row = (start: string) => h.roles.rows.find((r) => r.action.startsWith(start))!;
    const write = row("Creare, modificare e commentare");
    expect([write.viewer, write.member, write.admin]).toEqual(
      (["viewer", "member", "admin"] as const).map((role) => (canWrite(role) ? "yes" : "no")),
    );
    for (const start of ["Eliminare definitivamente", "Creare e modificare progetti", "Gestire membri"]) {
      const r = row(start);
      expect([r.viewer, r.member, r.admin], start).toEqual(
        (["viewer", "member", "admin"] as const).map((role) => (canAdmin(role) ? "yes" : "no")),
      );
    }
    expect(row("Archiviare").member).toBe("own");
    expect(canAdmin("owner")).toBe(true);
  });

  test("remembers the dismissed welcome banner per user", () => {
    expect(welcomeKey("a")).not.toBe(welcomeKey("b"));
  });
});
