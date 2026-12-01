/**
 * TEST ONLY — sign-in without Google for Playwright (ADR-007).
 *
 * This file is a route only when E2E_AUTH_BYPASS=1 and NODE_ENV=test (see
 * `pageExtensions` in next.config.ts): production builds never compile it and
 * the URL answers 404. It signs in a pre-created test user with email and
 * password through the normal Supabase client (anon key), then runs the same
 * allow-list check as the OAuth callback. No elevated key is used here.
 */
import { NextResponse, type NextRequest } from "next/server";
import { safeNextPath } from "@/features/auth/redirect";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Same rule as `e2eBypassEnabled` in next.config.ts, on the environment of the
 * running server. The bundler replaces the literal `process.env.NODE_ENV` with
 * "production" in every compiled build (also the test build of the CI), so the
 * variable is read through a copy to get the real value.
 */
function enabledAtRuntime(): boolean {
  const env: Record<string, string | undefined> = { ...process.env };
  return env.E2E_AUTH_BYPASS === "1" && env.NODE_ENV === "test";
}

export async function GET(request: NextRequest) {
  // Second guard, at run time, in case the file is ever compiled by mistake.
  if (!enabledAtRuntime()) return new NextResponse(null, { status: 404 });

  // `?as=2` signs in the second test user (a colleague, for notifications).
  const second = request.nextUrl.searchParams.get("as") === "2";
  const email = second ? process.env.E2E_USER2_EMAIL : process.env.E2E_USER_EMAIL;
  const password = second ? process.env.E2E_USER2_PASSWORD : process.env.E2E_USER_PASSWORD;
  if (!email || !password) {
    const names = second ? "E2E_USER2_EMAIL and E2E_USER2_PASSWORD" : "E2E_USER_EMAIL and E2E_USER_PASSWORD";
    return NextResponse.json({ error: `${names} are required` }, { status: 500 });
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return NextResponse.json({ error: error.message }, { status: 401 });

  const { data: allowed, error: claimError } = await supabase.rpc("claim_signin");
  if (claimError || allowed !== true) {
    await supabase.auth.signOut();
    return NextResponse.json({ error: "test user is not in allowed_signins" }, { status: 403 });
  }

  const { searchParams, origin } = request.nextUrl;
  return NextResponse.redirect(new URL(safeNextPath(searchParams.get("next")), origin));
}
