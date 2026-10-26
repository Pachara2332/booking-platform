import { describe, expect, it } from "vitest";
import { parseBahtToSatang } from "./money";

describe("parseBahtToSatang", () => {
  it("converts decimal amounts without floating point rounding", () => {
    expect(parseBahtToSatang("250")).toBe(25000);
    expect(parseBahtToSatang("250.5")).toBe(25050);
    expect(parseBahtToSatang("250.05")).toBe(25005);
  });

  it("rejects malformed and out-of-range amounts", () => {
    expect(parseBahtToSatang("1e3")).toBeNull();
    expect(parseBahtToSatang("1.234")).toBeNull();
    expect(parseBahtToSatang("21474836.48")).toBeNull();
  });
});
