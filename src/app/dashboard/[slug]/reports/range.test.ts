import { describe, expect, it } from "vitest";
import { reportRange } from "./range";

describe("reportRange", () => {
  it("defaults to the last 7 days including today", () => {
    expect(reportRange("2026-03-02", {})).toEqual({ preset: "7d", from: "2026-02-24", to: "2026-03-02", error: null });
  });

  it("covers today and the whole calendar month", () => {
    expect(reportRange("2026-02-10", { range: "today" })).toMatchObject({ from: "2026-02-10", to: "2026-02-10" });
    expect(reportRange("2026-02-10", { range: "month" })).toMatchObject({ from: "2026-02-01", to: "2026-02-28" });
    expect(reportRange("2026-12-31", { range: "month" })).toMatchObject({ from: "2026-12-01", to: "2026-12-31" });
  });

  it("accepts a custom range up to one year", () => {
    expect(reportRange("2026-03-02", { range: "custom", from: "2025-03-01", to: "2026-03-01" })).toEqual({ preset: "custom", from: "2025-03-01", to: "2026-03-01", error: null });
  });

  it("falls back to 7 days for reversed, too long or malformed custom ranges", () => {
    for (const [from, to] of [["2026-03-02", "2026-03-01"], ["2025-01-01", "2026-03-01"], ["2026-02-30", "2026-03-01"], ["x", "2026-03-01"], [["2026-03-01"], "2026-03-01"]]) {
      expect(reportRange("2026-03-02", { range: "custom", from, to })).toMatchObject({ preset: "7d", from: "2026-02-24", to: "2026-03-02", error: expect.any(String) });
    }
  });
});
