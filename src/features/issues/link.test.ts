import { describe, expect, it } from "vitest";
import { normaliseLinkUrl } from "./link";

describe("normaliseLinkUrl", () => {
  it("keeps http, https and mailto addresses", () => {
    expect(normaliseLinkUrl("https://ntrbiosensors.com/docs?a=1#x")).toBe("https://ntrbiosensors.com/docs?a=1#x");
    expect(normaliseLinkUrl(" http://example.org ")).toBe("http://example.org");
    expect(normaliseLinkUrl("mailto:info@example.org")).toBe("mailto:info@example.org");
    expect(normaliseLinkUrl("http://localhost:3000/p/NBI")).toBe("http://localhost:3000/p/NBI");
  });

  it("adds https:// when the scheme is missing", () => {
    expect(normaliseLinkUrl("example.org/page")).toBe("https://example.org/page");
    expect(normaliseLinkUrl("www.example.org")).toBe("https://www.example.org");
  });

  it("rejects empty, malformed and unsafe addresses", () => {
    expect(normaliseLinkUrl("")).toBeNull();
    expect(normaliseLinkUrl("   ")).toBeNull();
    expect(normaliseLinkUrl("solo testo")).toBeNull();
    expect(normaliseLinkUrl("parola")).toBeNull();
    expect(normaliseLinkUrl("javascript:alert(1)")).toBeNull();
    expect(normaliseLinkUrl("data:text/html,x")).toBeNull();
    expect(normaliseLinkUrl("file:///etc/passwd")).toBeNull();
  });
});
