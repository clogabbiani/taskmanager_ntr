import { NextResponse, type NextRequest } from "next/server";
import { emailEnabled } from "@/features/email/enabled";
import { EMAIL_OFF, processEmailQueue } from "@/features/email/process-queue";
import { isAuthorizedCron } from "@/lib/cron-auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Email queue (CLAUDE.md §5.4, ADR-009): sends the emails of the notifications
 * created more than two minutes ago and still unread. Meant to be called every
 * two minutes by a scheduler that sends `Authorization: Bearer <CRON_SECRET>`.
 * Idempotent: a second or overlapping call sends nothing twice.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  // Emails are off until Phase 2 (EMAIL_ENABLED): answer without touching the database.
  if (!emailEnabled()) return NextResponse.json(EMAIL_OFF, { headers: { "Cache-Control": "no-store" } });
  try {
    const report = await processEmailQueue(createAdminClient());
    return NextResponse.json(report, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "email queue failed";
    console.error("[cron/email]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
