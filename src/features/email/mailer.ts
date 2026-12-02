import "server-only";

import { Resend } from "resend";
import { emailFrom, resendApiKey } from "@/lib/server-env";
import { emailEnabled } from "./enabled";
import type { RenderedEmail } from "./render";

export type SendOutcome = { index: number; ok: true } | { index: number; ok: false; error: string };

/** Why nothing is sent: emails switched off (EMAIL_ENABLED), a test run, or no Resend key. */
export type DisabledReason = "email_disabled" | "test" | "no_api_key";

export type SendResult = {
  /** "sent": Resend was called. "disabled": nothing left this process. */
  mode: "sent" | "disabled";
  /** Why nothing was sent, when disabled. */
  reason?: DisabledReason;
  outcomes: SendOutcome[];
};

/**
 * Why emails must not leave this process, or null when they may. EMAIL_ENABLED
 * comes first: while it is off nothing is sent even with a Resend key set.
 * Tests (and the E2E build, which runs with NODE_ENV=test) never call Resend;
 * neither does an environment without an API key.
 */
export function sendingDisabled(env: Record<string, string | undefined> = process.env): DisabledReason | null {
  if (!emailEnabled(env)) return "email_disabled";
  if (env.NODE_ENV === "test") return "test";
  if (!env.RESEND_API_KEY?.trim()) return "no_api_key";
  return null;
}

/** Resend accepts up to 100 messages in one batch request. */
export const RESEND_BATCH_LIMIT = 100;

/**
 * Sends the messages through Resend in one batch request (its rate limit is a
 * couple of requests per second) and reports them one by one: with permissive
 * validation a refused address does not hold back the others.
 */
export async function sendEmails(messages: readonly RenderedEmail[]): Promise<SendResult> {
  const reason = sendingDisabled();
  if (reason) return { mode: "disabled", reason, outcomes: messages.map((_, index) => ({ index, ok: true })) };
  if (messages.length === 0) return { mode: "sent", outcomes: [] };
  if (messages.length > RESEND_BATCH_LIMIT) throw new Error(`At most ${RESEND_BATCH_LIMIT} emails per batch`);

  const resend = new Resend(resendApiKey()!);
  const from = emailFrom();
  const failAll = (error: string): SendResult => ({
    mode: "sent",
    outcomes: messages.map((_, index) => ({ index, ok: false, error })),
  });
  try {
    const { data, error } = await resend.batch.send(
      messages.map((m) => ({ from, to: m.to, subject: m.subject, html: m.html, text: m.text })),
      { batchValidation: "permissive" },
    );
    if (error || !data) return failAll(error?.message ?? "send failed");
    const refused = new Map((data.errors ?? []).map((e) => [e.index, e.message]));
    return {
      mode: "sent",
      outcomes: messages.map((_, index) =>
        refused.has(index) ? { index, ok: false, error: refused.get(index)! } : { index, ok: true },
      ),
    };
  } catch (error) {
    return failAll(error instanceof Error ? error.message : "send failed");
  }
}
