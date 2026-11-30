import { describe, expect, it } from "vitest";
import { EMPTY_FILTERS } from "./filters";
import { DEFAULT_COLUMNS, normaliseColumns, viewQuery, viewUrl } from "./use-view-state";

describe("normaliseColumns", () => {
  it("falls back to the defaults", () => {
    expect(normaliseColumns(undefined)).toEqual(DEFAULT_COLUMNS);
  });

  it("drops unknown columns and appends new ones to the order", () => {
    const n = normaliseColumns({
      visible: ["title", "bogus", "key"],
      order: ["title", "key", "bogus"],
      sizes: { title: 300, bogus: 99 },
    });
    expect(n.visible).toEqual(["title", "key"]);
    expect(n.order.slice(0, 3)).toEqual(["title", "key", "status"]);
    expect(n.order).toHaveLength(DEFAULT_COLUMNS.order.length);
    expect(n.sizes).toEqual({ title: 300 });
  });
});

describe("viewQuery and viewUrl", () => {
  const params = new URLSearchParams("status=x&zoom=month&collapsed=a,b&by=risk&v=timeline&view=123&bogus=1");

  it("keeps the view-specific settings next to the filters", () => {
    const qs = viewQuery(params, { ...EMPTY_FILTERS, q: "ble" }, [{ id: "due_date", desc: true }], "epic");
    expect(qs.toString()).toBe("q=ble&sort=due_date%3Adesc&group=epic&zoom=month&collapsed=a%2Cb&by=risk");
  });

  it("adds the view kind (except the default table) and the saved view id", () => {
    const qs = new URLSearchParams("q=ble");
    expect(viewUrl("/p/NBI", qs, "table", null)).toBe("/p/NBI?q=ble");
    expect(viewUrl("/p/NBI", qs, "timeline", "123")).toBe("/p/NBI?q=ble&v=timeline&view=123");
    expect(viewUrl("/p/NBI", new URLSearchParams(), "table", null)).toBe("/p/NBI");
    expect(qs.toString()).toBe("q=ble");
  });
});
