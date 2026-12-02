import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runDaily } from "@/features/cron/daily";
import { processEmailQueue } from "./process-queue";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** A client that fails the test the moment anything is asked of it. */
const untouchable = new Proxy(
  {},
  {
    get(_target, property) {
      throw new Error(`the database was used (${String(property)}) while emails are off`);
    },
  },
) as SupabaseClient;

function productionWithResendKey(emailEnabled: string | undefined) {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("RESEND_API_KEY", "re_live_key_that_must_not_be_used");
  vi.stubEnv("EMAIL_ENABLED", emailEnabled as string);
  return vi.spyOn(globalThis, "fetch").mockImplementation(() => {
    throw new Error("an HTTP request left the process while emails are off");
  });
}

describe("email queue with EMAIL_ENABLED off (emails postponed to Phase 2)", () => {
  it.each([undefined, "false", "0", ""])("EMAIL_ENABLED=%j: disabled, nothing read, nothing marked", async (value) => {
    const fetchSpy = productionWithResendKey(value);
    const report = await processEmailQueue(untouchable);
    expect(report).toEqual({
      status: "disabled",
      reason: "email_disabled",
      candidates: 0,
      due: 0,
      claimed: 0,
      sent: 0,
      failed: 0,
      errors: [],
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

/**
 * A stand-in for the service-role client that records what the daily job does:
 * which tables it reads, which functions it calls, what it writes to Storage.
 */
function recordingAdmin() {
  const calls = {
    tables: [] as string[],
    rpc: [] as { name: string; args: Record<string, unknown> }[],
    uploads: [] as string[],
  };
  const query = (rows: unknown[]) => {
    const builder: Record<string, unknown> = {};
    const chain = () => builder;
    for (const method of ["select", "is", "gte", "lte", "neq", "eq", "in", "order", "range", "limit", "not"]) {
      builder[method] = chain;
    }
    builder.maybeSingle = async () => ({ data: rows[0] ?? null, error: null });
    builder.then = (resolve: (value: { data: unknown[]; error: null }) => unknown) =>
      resolve({ data: rows, error: null });
    return builder;
  };
  const rows: Record<string, unknown[]> = {
    issues: [{ id: "issue-due-tomorrow" }],
    workspaces: [{ id: "ws-1", slug: "ntr-biosensors" }],
  };
  const admin = {
    from(table: string) {
      calls.tables.push(table);
      return query(rows[table] ?? []);
    },
    async rpc(name: string, args: Record<string, unknown>) {
      calls.rpc.push({ name, args });
      return { data: 2, error: null };
    },
    storage: {
      from: () => ({
        async upload(path: string) {
          calls.uploads.push(path);
          return { data: { path }, error: null };
        },
        async list() {
          return { data: [], error: null };
        },
        async remove() {
          return { data: [], error: null };
        },
      }),
    },
  };
  return { admin: admin as unknown as SupabaseClient, calls };
}

describe("daily job with EMAIL_ENABLED off", () => {
  // A Monday at 07:30 in Rome: the weekly backup is due.
  const monday = new Date("2026-11-30T06:30:00Z");

  it("still creates the in-app due_soon notifications and the backup, sends no digest and no email", async () => {
    const fetchSpy = productionWithResendKey(undefined);
    const { admin, calls } = recordingAdmin();

    const report = await runDaily(admin, monday);

    // In-app deadlines: generated as before.
    expect(report.dueSoon).toEqual({ ok: true, issues: 1, notifications: 2 });
    expect(calls.rpc).toEqual([
      { name: "notify_issue_event", args: { p_issue_id: "issue-due-tomorrow", p_kind: "due_soon" } },
    ]);
    // Weekly export: written as before.
    expect(report.backup).toMatchObject({ ok: true, ran: true, files: ["ntr-biosensors/2026-11-30.json"] });
    expect(calls.uploads).toEqual(["ntr-biosensors/2026-11-30.json"]);
    // No digest, no deadline email, the queue untouched.
    expect(report.digest).toEqual({ ok: true, recipients: 0, sent: 0, skipped: "email_disabled" });
    expect(report.emailQueue).toMatchObject({ ok: true, report: { status: "disabled", reason: "email_disabled" } });
    expect(calls.tables).not.toContain("notification_prefs");
    expect(calls.tables).not.toContain("notifications");
    expect(calls.rpc.some((call) => call.name === "claim_notification_emails")).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("keeps the database busy every day, which is what stops Supabase from pausing the project", async () => {
    productionWithResendKey("false");
    const { admin, calls } = recordingAdmin();
    // A Tuesday: no backup, but the deadlines query still runs.
    await runDaily(admin, new Date("2026-12-01T06:30:00Z"));
    expect(calls.tables).toContain("issues");
    expect(calls.uploads).toEqual([]);
  });
});
