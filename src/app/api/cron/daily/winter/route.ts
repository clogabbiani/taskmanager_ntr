/**
 * Same job as /api/cron/daily, under a second address: vercel.json triggers
 * the daily job at 05:30 UTC (07:30 in Rome in summer) and at 06:30 UTC (07:30
 * in winter), and the job itself runs only in the right Rome hour.
 */
export { GET } from "../route";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
