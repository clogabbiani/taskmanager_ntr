import { afterEach, describe, expect, it, vi } from "vitest";
import { emailEnabled } from "./enabled";
import { sendEmails, sendingDisabled } from "./mailer";

const message = { to: "someone@example.org", subject: "[TASKME] Prova", html: "<p>ciao</p>", text: "ciao" };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("sendingDisabled", () => {
  const on = { EMAIL_ENABLED: "true" };

  it("is on while EMAIL_ENABLED is off, whatever else is configured", () => {
    expect(sendingDisabled({ NODE_ENV: "production", RESEND_API_KEY: "re_live_key" })).toBe("email_disabled");
    expect(sendingDisabled({ NODE_ENV: "production", RESEND_API_KEY: "re_live_key", EMAIL_ENABLED: "false" })).toBe(
      "email_disabled",
    );
  });

  it("is on in tests whatever else is configured", () => {
    expect(sendingDisabled({ ...on, NODE_ENV: "test", RESEND_API_KEY: "re_live_key" })).toBe("test");
  });

  it("is on without an API key", () => {
    expect(sendingDisabled({ ...on, NODE_ENV: "production" })).toBe("no_api_key");
    expect(sendingDisabled({ ...on, NODE_ENV: "production", RESEND_API_KEY: "  " })).toBe("no_api_key");
  });

  it("is off in production with emails enabled and a key", () => {
    expect(sendingDisabled({ ...on, NODE_ENV: "production", RESEND_API_KEY: "re_key" })).toBeNull();
  });
});

describe("EMAIL_ENABLED off (the default)", () => {
  it.each([undefined, "", " ", "false", "0", "no", "yes", "on", "enabled"])("stays off for %j", (value) => {
    expect(emailEnabled({ EMAIL_ENABLED: value })).toBe(false);
  });

  it("turns on only with true or 1", () => {
    expect(emailEnabled({ EMAIL_ENABLED: "true" })).toBe(true);
    expect(emailEnabled({ EMAIL_ENABLED: " TRUE " })).toBe(true);
    expect(emailEnabled({ EMAIL_ENABLED: "1" })).toBe(true);
    expect(emailEnabled({})).toBe(false);
  });

  it("makes no request to Resend in production, even with RESEND_API_KEY set", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RESEND_API_KEY", "re_live_key_that_must_not_be_used");
    vi.stubEnv("EMAIL_FROM", "TASKME NTR <taskme@example.org>");
    for (const value of [undefined, "false", "0", ""]) {
      vi.stubEnv("EMAIL_ENABLED", value as string);
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => {
        throw new Error("a request reached Resend with EMAIL_ENABLED off");
      });
      const result = await sendEmails([message, { ...message, to: "other@example.org" }]);
      expect(fetchSpy, `EMAIL_ENABLED=${value}`).not.toHaveBeenCalled();
      expect(result).toMatchObject({ mode: "disabled", reason: "email_disabled" });
      fetchSpy.mockRestore();
    }
  });
});

describe("sendEmails in NODE_ENV=test", () => {
  it("makes no HTTP request, even with a Resend key set", async () => {
    expect(process.env.NODE_ENV).toBe("test");
    vi.stubEnv("EMAIL_ENABLED", "true");
    vi.stubEnv("RESEND_API_KEY", "re_this_key_must_never_be_used");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => {
      throw new Error("an HTTP request left the test run");
    });

    const result = await sendEmails([message, { ...message, to: "other@example.org" }]);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.mode).toBe("disabled");
    expect(result.reason).toBe("test");
    expect(result.outcomes).toHaveLength(2);
  });
});

describe("sendEmails with Resend (mocked transport)", () => {
  it("sends one batch request with sender, recipients and both bodies", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EMAIL_ENABLED", "true");
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    vi.stubEnv("EMAIL_FROM", "TASKME NTR <taskme@example.org>");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ data: [{ id: "e1" }, { id: "e2" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const result = await sendEmails([message, { ...message, to: "other@example.org" }]);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(String(url)).toBe("https://api.resend.com/emails/batch");
    const headers = new Headers((init as RequestInit).headers);
    expect(headers.get("authorization")).toBe("Bearer re_test_key");
    const body = JSON.parse(String((init as RequestInit).body)) as Record<string, string>[];
    expect(body.map((m) => m.to)).toEqual(["someone@example.org", "other@example.org"]);
    expect(body[0]).toMatchObject({
      from: "TASKME NTR <taskme@example.org>",
      subject: "[TASKME] Prova",
      html: "<p>ciao</p>",
      text: "ciao",
    });
    expect(result).toEqual({
      mode: "sent",
      outcomes: [
        { index: 0, ok: true },
        { index: 1, ok: true },
      ],
    });
  });

  it("reports every message as failed when the request fails", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EMAIL_ENABLED", "true");
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ name: "rate_limit_exceeded", message: "Too many requests", statusCode: 429 }), {
        status: 429,
        headers: { "content-type": "application/json" },
      }),
    );
    const result = await sendEmails([message, message]);
    expect(result.mode).toBe("sent");
    expect(result.outcomes.every((o) => !o.ok)).toBe(true);
  });

  it("sends nothing for an empty list", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EMAIL_ENABLED", "true");
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(await sendEmails([])).toEqual({ mode: "sent", outcomes: [] });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
