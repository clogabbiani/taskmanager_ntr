import { NextResponse, type NextRequest } from "next/server";
import { claimDailyRun, runDaily, saveDailyReport } from "@/features/cron/daily";
import { DAILY_HOUR, isDailyHour, romeTime } from "@/features/cron/schedule";
import { isAuthorizedCron } from "@/lib/cron-auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Daily job, 07:30 Europe/Rome (CLAUDE.md §5.4, §6.5; ADR-009): `due_soon`
 * notifications, daily digests, the weekly export on Mondays, a pass of the
 * email queue. Protected by `Authorization: Bearer <CRON_SECRET>`.
 *
 * Vercel schedules are in UTC: the job is triggered twice (see vercel.json) and
 * does its work only in the Rome hour it is meant for, once per day.
 *   ?force=1   run now, whatever the hour and even if today's run is done
 *   ?backup=1  also do the weekly export, whatever the day
 *   ?cleanup=1 also remove the orphan uploads, whatever the day
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const params = request.nextUrl.searchParams;
  const force = params.get("force") === "1";
  const now = new Date();
  const headers = { "Cache-Control": "no-store" };

  if (!force && !isDailyHour(now)) {
    const { hour } = romeTime(now);
    return NextResponse.json({ skipped: `it is ${hour} in Rome, the job runs at ${DAILY_HOUR}` }, { headers });
  }

  try {
    const admin = createAdminClient();
    const { date } = romeTime(now);
    if (!(await claimDailyRun(admin, date)) && !force) {
      return NextResponse.json({ skipped: `already run on ${date}` }, { headers });
    }
    const report = await runDaily(admin, now, {
      forceBackup: params.get("backup") === "1",
      forceCleanup: params.get("cleanup") === "1",
    });
    await saveDailyReport(admin, report);
    const failed = [report.dueSoon, report.digest, report.backup, report.cleanup, report.emailQueue].some((s) => !s.ok);
    if (failed) console.error("[cron/daily]", JSON.stringify(report));
    return NextResponse.json(report, { status: failed ? 500 : 200, headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : "daily job failed";
    console.error("[cron/daily]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
