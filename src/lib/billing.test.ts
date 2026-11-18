import { describe, expect, it } from "vitest";
import { estimateBill, monthRange } from "./billing";

describe("estimateBill", () => {
  it("charges by plan in satang", () => {
    expect(estimateBill("trial", 49900, 500, 120)).toBe(0);
    expect(estimateBill("monthly", 49900, 500, 120)).toBe(49900);
    expect(estimateBill("per_booking", 49900, 500, 120)).toBe(60000);
    expect(estimateBill("monthly_plus_booking", 49900, 500, 120)).toBe(109900);
  });
});

describe("monthRange", () => {
  it("covers the Bangkok calendar month, including the year end", () => {
    expect(monthRange(new Date("2026-11-30T18:00:00Z"))).toEqual({ start: new Date("2026-11-30T17:00:00Z"), end: new Date("2026-12-31T17:00:00Z") });
    const nov = monthRange(new Date("2026-11-19T03:00:00Z"));
    expect(nov.start.toISOString()).toBe("2026-10-31T17:00:00.000Z");
    expect(nov.end.toISOString()).toBe("2026-11-30T17:00:00.000Z");
  });
});
