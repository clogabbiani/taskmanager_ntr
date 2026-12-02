/**
 * Master switch of the emails (decision 2026-12-02: emails move to Phase 2,
 * notifications stay in-app). EMAIL_ENABLED defaults to off; only the exact
 * values below turn it on, so a typo or an empty variable keeps emails off.
 * While it is off no email is sent and nothing reaches Resend, whatever else
 * is configured.
 */
const ON = new Set(["true", "1"]);

export function emailEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return ON.has((env.EMAIL_ENABLED ?? "").trim().toLowerCase());
}
