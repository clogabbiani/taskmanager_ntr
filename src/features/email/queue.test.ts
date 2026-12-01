import { describe, expect, it } from "vitest";
import {
  claimed,
  EMAIL_BATCH_SIZE,
  EMAIL_DELAY_MS,
  EMAIL_MAX_AGE_MS,
  emailWindow,
  selectForEmail,
  skipReason,
  type QueueCandidate,
} from "./queue";

const now = new Date("2026-12-01T10:00:00.000Z");
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();

let n = 0;
const candidate = (partial: Partial<QueueCandidate> = {}): QueueCandidate => ({
  id: `n${String(++n).padStart(3, "0")}`,
  kind: "comment",
  user_id: "u1",
  created_at: ago(5 * 60_000),
  read_at: null,
  emailed_at: null,
  ...partial,
});

const allOn = { email_on_mention: true, email_on_assign: true, email_on_comment: true };

describe("skipReason", () => {
  it("waits two minutes before sending", () => {
    expect(EMAIL_DELAY_MS).toBe(120_000);
    expect(skipReason(candidate({ created_at: ago(EMAIL_DELAY_MS - 1) }), allOn, now)).toBe("too_recent");
    expect(skipReason(candidate({ created_at: ago(EMAIL_DELAY_MS) }), allOn, now)).toBeNull();
    // A clock slightly behind the database must not send early.
    expect(skipReason(candidate({ created_at: ago(-30_000) }), allOn, now)).toBe("too_recent");
  });

  it("sends deadline reminders at once: the morning job creates and emails them in one go", () => {
    expect(skipReason(candidate({ kind: "due_soon", created_at: ago(1000) }), allOn, now)).toBeNull();
    expect(skipReason(candidate({ kind: "due_soon", created_at: ago(-30_000) }), allOn, now)).toBe("too_recent");
    expect(skipReason(candidate({ kind: "due_soon", created_at: ago(1000), read_at: ago(500) }), allOn, now)).toBe(
      "read",
    );
    expect(skipReason(candidate({ kind: "assigned", created_at: ago(1000) }), allOn, now)).toBe("too_recent");
  });

  it("does not email what was read in the meantime", () => {
    expect(skipReason(candidate({ read_at: ago(60_000) }), allOn, now)).toBe("read");
  });

  it("does not email twice", () => {
    expect(skipReason(candidate({ emailed_at: ago(60_000) }), allOn, now)).toBe("already_emailed");
  });

  it("gives up on notifications older than two days", () => {
    expect(skipReason(candidate({ created_at: ago(EMAIL_MAX_AGE_MS) }), allOn, now)).toBeNull();
    expect(skipReason(candidate({ created_at: ago(EMAIL_MAX_AGE_MS + 1000) }), allOn, now)).toBe("too_old");
  });

  it("respects the three switches, by kind", () => {
    const off = (key: keyof typeof allOn) => ({ ...allOn, [key]: false });
    expect(skipReason(candidate({ kind: "mention" }), off("email_on_mention"), now)).toBe("preference_off");
    expect(skipReason(candidate({ kind: "assigned" }), off("email_on_assign"), now)).toBe("preference_off");
    expect(skipReason(candidate({ kind: "due_soon" }), off("email_on_assign"), now)).toBe("preference_off");
    expect(skipReason(candidate({ kind: "comment" }), off("email_on_comment"), now)).toBe("preference_off");
    expect(skipReason(candidate({ kind: "status_changed" }), off("email_on_comment"), now)).toBe("preference_off");
    // A switch turned off does not silence the other kinds.
    expect(skipReason(candidate({ kind: "mention" }), off("email_on_comment"), now)).toBeNull();
    expect(skipReason(candidate({ kind: "comment" }), off("email_on_mention"), now)).toBeNull();
  });

  it("treats a missing preferences row as the defaults: everything on", () => {
    expect(skipReason(candidate({ kind: "mention" }), undefined, now)).toBeNull();
  });
});

describe("selectForEmail", () => {
  it("keeps what is due, oldest first", () => {
    const old = candidate({ created_at: ago(30 * 60_000) });
    const recent = candidate({ created_at: ago(60_000) });
    const read = candidate({ read_at: ago(1000) });
    const due = candidate({ created_at: ago(3 * 60_000) });
    const muted = candidate({ user_id: "u2", kind: "comment" });
    const mention = candidate({ user_id: "u2", kind: "mention", created_at: ago(10 * 60_000) });
    const prefs = new Map([["u2", { ...allOn, email_on_comment: false }]]);

    expect(selectForEmail([due, recent, read, old, muted, mention], prefs, now)).toEqual([old, mention, due]);
  });

  it("takes one batch at a time", () => {
    const many = Array.from({ length: EMAIL_BATCH_SIZE + 7 }, () => candidate());
    expect(selectForEmail(many, new Map(), now)).toHaveLength(EMAIL_BATCH_SIZE);
    expect(selectForEmail(many, new Map(), now, 3)).toHaveLength(3);
  });
});

describe("emailWindow", () => {
  it("spans the last two days", () => {
    expect(emailWindow(now)).toEqual({ from: "2026-11-29T10:00:00.000Z", to: "2026-12-01T10:00:00.000Z" });
  });
});

describe("claimed (the lock)", () => {
  it("lets a run send only what the database gave to it", () => {
    const a = candidate();
    const b = candidate();
    const c = candidate();
    // Another run took b in the meantime: the database returns a and c only.
    expect(claimed([a, b, c], [c.id, a.id])).toEqual([a, c]);
    expect(claimed([a, b, c], [])).toEqual([]);
    // An id that was not selected is ignored.
    expect(claimed([a], [a.id, "other"])).toEqual([a]);
  });
});
