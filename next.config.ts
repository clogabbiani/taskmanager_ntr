import type { NextConfig } from "next";

/**
 * The E2E sign-in route (src/app/api/e2e/login/route.e2e.ts, ADR-007) exists
 * only in test runs: its file extension is a page extension only when both
 * conditions hold. In any other build Next.js does not see the file at all,
 * so the URL answers 404.
 */
export function e2eBypassEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.E2E_AUTH_BYPASS === "1" && env.NODE_ENV === "test";
}

export function pageExtensions(env: Record<string, string | undefined> = process.env): string[] {
  return [...(e2eBypassEnabled(env) ? ["e2e.ts"] : []), "tsx", "ts", "jsx", "js"];
}

const nextConfig: NextConfig = {
  pageExtensions: pageExtensions(),
  webpack(config) {
    // Webpack's persistent cache logs "Serializing big strings" on cold builds.
    // It is a cache-performance hint about webpack internals, not about our code;
    // keep only real infrastructure errors so the build output stays warning-free.
    config.infrastructureLogging = { ...config.infrastructureLogging, level: "error" };
    return config;
  },
};

export default nextConfig;
