import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import nextConfig, { e2eBypassEnabled, pageExtensions } from "../next.config";

const root = path.resolve(__dirname, "..");

describe("E2E sign-in bypass (ADR-007)", () => {
  it("is enabled only with E2E_AUTH_BYPASS=1 and NODE_ENV=test", () => {
    expect(e2eBypassEnabled({ E2E_AUTH_BYPASS: "1", NODE_ENV: "test" })).toBe(true);
    expect(e2eBypassEnabled({ E2E_AUTH_BYPASS: "1", NODE_ENV: "production" })).toBe(false);
    expect(e2eBypassEnabled({ E2E_AUTH_BYPASS: "1", NODE_ENV: "development" })).toBe(false);
    expect(e2eBypassEnabled({ E2E_AUTH_BYPASS: "1" })).toBe(false);
    expect(e2eBypassEnabled({ NODE_ENV: "test" })).toBe(false);
    expect(e2eBypassEnabled({ E2E_AUTH_BYPASS: "true", NODE_ENV: "test" })).toBe(false);
  });

  it("makes route.e2e.ts a route only in test runs", () => {
    expect(pageExtensions({ E2E_AUTH_BYPASS: "1", NODE_ENV: "test" })).toContain("e2e.ts");
    expect(pageExtensions({ E2E_AUTH_BYPASS: "1", NODE_ENV: "production" })).toEqual(["tsx", "ts", "jsx", "js"]);
    expect(pageExtensions({})).toEqual(["tsx", "ts", "jsx", "js"]);
  });

  it("is off in the config of this very test run unless asked for", () => {
    const asked = process.env.E2E_AUTH_BYPASS === "1" && process.env.NODE_ENV === "test";
    expect(nextConfig.pageExtensions?.includes("e2e.ts") ?? false).toBe(asked);
  });

  it("keeps the bypass route in a file production builds do not compile", () => {
    const dir = path.join(root, "src/app/api/e2e/login");
    expect(readdirSync(dir)).toEqual(["route.e2e.ts"]);
    expect(existsSync(path.join(dir, "route.ts"))).toBe(false);
  });
});
