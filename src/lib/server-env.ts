import "server-only";

/**
 * Server-only configuration of the jobs (email queue, daily cron). Read at call
 * time, never at import time, so a missing variable fails the job that needs it
 * and nothing else.
 */

export const DEFAULT_EMAIL_FROM = "TASKME NTR <onboarding@resend.dev>";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}. See .env.example and docs/SETUP_M3.md.`);
  return value;
}

/** Service role key: bypasses RLS. Only for the cron routes (CLAUDE.md §3.5). */
export const serviceRoleKey = () => required("SUPABASE_SERVICE_ROLE_KEY");

/** Sender of the emails; resend.dev until the company domain is verified (Q3). */
export const emailFrom = () => process.env.EMAIL_FROM?.trim() || DEFAULT_EMAIL_FROM;

/** Null when Resend is not configured: emails are skipped, not failed. */
export const resendApiKey = () => process.env.RESEND_API_KEY?.trim() || null;

/**
 * Public address of the app, for the links in the emails: APP_URL, or the
 * production domain Vercel provides.
 */
export function appUrl(): string {
  const explicit = process.env.APP_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  return vercel ? `https://${vercel}` : "http://localhost:3000";
}
