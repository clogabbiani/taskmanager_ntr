import { describe, expect, it } from "vitest";
import { badgeCount, describeNotification } from "./format";
import { issueKeyOf, notificationHref, PREF_OF_KIND, NOTIFICATION_KINDS } from "./model";

const issue = { number: 12, title: "Setup ambiente", project_key: "DEMO" };

describe("describeNotification", () => {
  it.each([
    ["mention", "Edoardo ti ha menzionato in DEMO-12"],
    ["assigned", "Edoardo ti ha assegnato DEMO-12"],
    ["comment", "Edoardo ha commentato DEMO-12"],
    ["status_changed", "Edoardo ha cambiato lo stato di DEMO-12"],
    ["due_soon", "DEMO-12 scade entro 24 ore"],
  ] as const)("%s", (kind, text) => {
    expect(describeNotification({ kind, issue }, "Edoardo")).toBe(text);
  });

  it("copes with a missing actor or issue", () => {
    expect(describeNotification({ kind: "comment", issue }, null)).toBe("Qualcuno ha commentato DEMO-12");
    expect(describeNotification({ kind: "mention", issue: null }, " ")).toBe(
      "Qualcuno ti ha menzionato in un'issue non più disponibile",
    );
  });
});

describe("links and keys", () => {
  it("builds the address of the issue", () => {
    expect(issueKeyOf({ issue })).toBe("DEMO-12");
    expect(notificationHref({ issue })).toBe("/p/DEMO/issues/DEMO-12");
    expect(notificationHref({ issue: null })).toBeNull();
  });
});

describe("badgeCount", () => {
  it("shows the number up to 99", () => {
    expect(badgeCount(0)).toBe("");
    expect(badgeCount(-3)).toBe("");
    expect(badgeCount(1)).toBe("1");
    expect(badgeCount(99)).toBe("99");
    expect(badgeCount(100)).toBe("99+");
  });
});

describe("email preferences", () => {
  it("maps every kind to one of the three switches", () => {
    expect(Object.keys(PREF_OF_KIND).sort()).toEqual([...NOTIFICATION_KINDS].sort());
    expect(PREF_OF_KIND.status_changed).toBe("email_on_comment");
    expect(PREF_OF_KIND.due_soon).toBe("email_on_assign");
  });
});
