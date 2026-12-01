import { timingSafeEqual } from "node:crypto";

/** Shortest secret accepted: a short or missing CRON_SECRET closes the routes. */
export const MIN_CRON_SECRET_LENGTH = 16;

/**
 * True when the request carries `Authorization: Bearer <CRON_SECRET>`. Vercel
 * Cron sends that header by itself when the variable is set on the project;
 * any other scheduler must send the same. Without a configured secret nothing
 * is authorised.
 */
export function isAuthorizedCron(
  authorization: string | null | undefined,
  secret: string | undefined = process.env.CRON_SECRET,
): boolean {
  if (!secret || secret.length < MIN_CRON_SECRET_LENGTH || !authorization) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const received = Buffer.from(authorization);
  return expected.length === received.length && timingSafeEqual(expected, received);
}
