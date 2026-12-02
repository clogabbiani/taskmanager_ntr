import { describe, expect, it } from "vitest";
import { NOTIFICATION_KINDS, type NotificationKind } from "@/features/notifications/model";
import { excerpt, subjectOf, type EmailNotification } from "./content";
import { renderDigestEmail, renderNotificationEmail } from "./render";

const APP = "https://taskme.example.org";

const base = (kind: NotificationKind, partial: Partial<EmailNotification> = {}): EmailNotification => ({
  id: "n1",
  kind,
  recipient: { email: "c.gabbiani@example.org", name: "Claudio Gabbiani" },
  actorName: "Edoardo Salamone",
  issue: {
    key: "DEMO-12",
    number: 12,
    project_key: "DEMO",
    title: "Setup ambiente GCP",
    status_name: "Review",
    due_date: "2026-12-02",
  },
  commentText: "Ho finito la configurazione, puoi dare un'occhiata prima di domani?",
  ...partial,
});

describe("notification emails: plain text", () => {
  it("mention", async () => {
    const email = await renderNotificationEmail(base("mention"), APP);
    expect(email.to).toBe("c.gabbiani@example.org");
    expect(email.subject).toBe("[TASKME] DEMO-12: Setup ambiente GCP");
    expect(email.text).toMatchInlineSnapshot(`
      "Edoardo Salamone ti ha menzionato in DEMO-12

      Ciao Claudio, sei stato menzionato in un commento.

      Edoardo Salamone ha scritto:
      > Ho finito la configurazione, puoi dare un'occhiata prima di domani?

      Apri DEMO-12: https://taskme.example.org/p/DEMO/issues/DEMO-12

      --
      Ricevi questa email perché hai attivato le notifiche via email in TASKME NTR.
      Gestisci le preferenze di notifica: https://taskme.example.org/settings/profile"
    `);
  });

  it("mention in a description (no comment to quote)", async () => {
    const email = await renderNotificationEmail(base("mention", { commentText: null }), APP);
    expect(email.text).toContain("Ciao Claudio, sei stato menzionato nella descrizione dell'issue.");
    expect(email.text).not.toContain("ha scritto:");
  });

  it("assigned", async () => {
    const email = await renderNotificationEmail(base("assigned", { commentText: null }), APP);
    expect(email.text).toMatchInlineSnapshot(`
      "Edoardo Salamone ti ha assegnato DEMO-12

      Ciao Claudio, ti è stata assegnata questa issue.

      Apri DEMO-12: https://taskme.example.org/p/DEMO/issues/DEMO-12

      --
      Ricevi questa email perché hai attivato le notifiche via email in TASKME NTR.
      Gestisci le preferenze di notifica: https://taskme.example.org/settings/profile"
    `);
  });

  it("comment", async () => {
    const email = await renderNotificationEmail(base("comment"), APP);
    expect(email.text).toMatchInlineSnapshot(`
      "Edoardo Salamone ha commentato DEMO-12

      Ciao Claudio, c'è un nuovo commento su un'issue che segui.

      Edoardo Salamone ha scritto:
      > Ho finito la configurazione, puoi dare un'occhiata prima di domani?

      Apri DEMO-12: https://taskme.example.org/p/DEMO/issues/DEMO-12

      --
      Ricevi questa email perché hai attivato le notifiche via email in TASKME NTR.
      Gestisci le preferenze di notifica: https://taskme.example.org/settings/profile"
    `);
  });

  it("status_changed", async () => {
    const email = await renderNotificationEmail(base("status_changed", { commentText: null }), APP);
    expect(email.text).toMatchInlineSnapshot(`
      "Edoardo Salamone ha cambiato lo stato di DEMO-12

      Ciao Claudio, lo stato di un'issue che segui è ora «Review».

      Apri DEMO-12: https://taskme.example.org/p/DEMO/issues/DEMO-12

      --
      Ricevi questa email perché hai attivato le notifiche via email in TASKME NTR.
      Gestisci le preferenze di notifica: https://taskme.example.org/settings/profile"
    `);
  });

  it("due_soon", async () => {
    const email = await renderNotificationEmail(base("due_soon", { actorName: null, commentText: null }), APP);
    expect(email.text).toMatchInlineSnapshot(`
      "DEMO-12 scade entro 24 ore

      Ciao Claudio, un'issue assegnata a te scade il 02/12/2026.

      Apri DEMO-12: https://taskme.example.org/p/DEMO/issues/DEMO-12

      --
      Ricevi questa email perché hai attivato le notifiche via email in TASKME NTR.
      Gestisci le preferenze di notifica: https://taskme.example.org/settings/profile"
    `);
  });

  it("copes with an issue that is gone", async () => {
    const email = await renderNotificationEmail(base("comment", { issue: null, commentText: null }), APP);
    expect(email.subject).toBe("[TASKME] Nuova notifica");
    expect(email.text).toContain("Apri TASKME: https://taskme.example.org");
  });
});

describe("notification emails: HTML", () => {
  it.each(NOTIFICATION_KINDS)(
    "%s has the headline, the link to the issue and the link to the preferences",
    async (kind) => {
      const email = await renderNotificationEmail(base(kind), APP);
      expect(email.html).toContain("<!DOCTYPE html");
      expect(email.html).toContain('lang="it"');
      expect(email.html).toContain('href="https://taskme.example.org/p/DEMO/issues/DEMO-12"');
      expect(email.html).toContain('href="https://taskme.example.org/settings/profile"');
      expect(email.html).toContain("DEMO-12");
    },
  );

  it("escapes what people wrote", async () => {
    const email = await renderNotificationEmail(
      base("comment", {
        actorName: "<b>Eve</b>",
        commentText: '<script>alert("x")</script> & co',
        issue: { ...base("comment").issue!, title: "<img src=x onerror=alert(1)>" },
      }),
      APP,
    );
    expect(email.html).not.toContain("<script>");
    expect(email.html).not.toContain("<img");
    expect(email.html).not.toContain("<b>Eve</b>");
    expect(email.html).toContain("&lt;script&gt;");
  });
});

describe("subject and excerpt", () => {
  it("keeps the subject on one line", () => {
    expect(subjectOf({ key: "DEMO-3", title: "Riga uno\r\nBcc: x@y.z   fine" })).toBe(
      "[TASKME] DEMO-3: Riga uno Bcc: x@y.z fine",
    );
  });

  it("shortens long comments at a word", () => {
    const long = `${"parola ".repeat(100)}fine`;
    const cut = excerpt(long)!;
    expect(cut.length).toBeLessThanOrEqual(281);
    expect(cut.endsWith("…")).toBe(true);
    expect(cut).not.toMatch(/\s…$/);
    expect(excerpt("  breve \n testo ")).toBe("breve testo");
    expect(excerpt("   ")).toBeNull();
    expect(excerpt(null)).toBeNull();
  });
});

describe("digest", () => {
  const recipient = { email: "c.gabbiani@example.org", name: "Claudio Gabbiani" };

  it("lists the unread notifications with their links", async () => {
    const email = await renderDigestEmail(
      recipient,
      [base("mention"), base("status_changed"), base("due_soon", { actorName: null })],
      APP,
    );
    expect(email.subject).toBe("[TASKME] Riepilogo: 3 notifiche da leggere");
    expect(email.text).toMatchInlineSnapshot(`
      "Ciao Claudio, ecco le notifiche delle ultime 24 ore che non hai ancora letto.

      - Edoardo Salamone ti ha menzionato in DEMO-12
        Setup ambiente GCP
        https://taskme.example.org/p/DEMO/issues/DEMO-12
      - Edoardo Salamone ha cambiato lo stato di DEMO-12
        Setup ambiente GCP
        https://taskme.example.org/p/DEMO/issues/DEMO-12
      - DEMO-12 scade entro 24 ore
        Setup ambiente GCP
        https://taskme.example.org/p/DEMO/issues/DEMO-12

      Apri le notifiche: https://taskme.example.org/notifications

      --
      Ricevi questa email perché hai attivato le notifiche via email in TASKME NTR.
      Gestisci le preferenze di notifica: https://taskme.example.org/settings/profile"
    `);
    expect(email.html).toContain('href="https://taskme.example.org/notifications"');
  });

  it("uses the singular for one notification and sums up a long list", async () => {
    expect((await renderDigestEmail(recipient, [base("comment")], APP)).subject).toBe(
      "[TASKME] Riepilogo: 1 notifica da leggere",
    );
    const many = await renderDigestEmail(
      recipient,
      Array.from({ length: 27 }, () => base("comment")),
      APP,
    );
    expect(many.subject).toBe("[TASKME] Riepilogo: 27 notifiche da leggere");
    expect(many.text.match(/^- /gm)).toHaveLength(20);
    expect(many.text).toContain("… e altre 7.");
  });
});
