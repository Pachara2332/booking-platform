import { describe, expect, it } from "vitest";
import { appointmentLabels, BRAND, brandColor, contrastWithWhite } from "./format";

describe("appointmentLabels", () => {
  it("uses neutral clinic wording without changing salon wording", () => {
    expect(appointmentLabels("clinic")).toEqual({ staff: "แพทย์/พนักงาน", service: "หัตถการ/บริการ" });
    expect(appointmentLabels("salon")).toEqual({ staff: "ช่าง", service: "บริการ" });
  });
});

describe("brandColor", () => {
  it("uses the admin-set brand color when present", () => {
    expect(brandColor({ type: "salon", theme: { brand: "#0f766e" } })).toBe("#0f766e");
  });

  it("falls back to the shop type color", () => {
    expect(brandColor({ type: "food", theme: {} })).toBe(BRAND.food);
    expect(brandColor({ type: "barber", theme: null })).toBe(BRAND.barber);
    expect(brandColor({ type: "event" })).toBe(BRAND.event);
  });
});

describe("contrastWithWhite", () => {
  it("matches WCAG contrast ratios against white text", () => {
    expect(contrastWithWhite("#000000")).toBeCloseTo(21, 5);
    expect(contrastWithWhite("#ffffff")).toBeCloseTo(1, 5);
    expect(contrastWithWhite("#767676")).toBeGreaterThanOrEqual(4.5);
    expect(contrastWithWhite("#777777")).toBeLessThan(4.5);
  });

  it("flags light brand colors below 4.5:1", () => {
    expect(contrastWithWhite("#fde047")).toBeLessThan(4.5);
    expect(contrastWithWhite(BRAND.barber)).toBeGreaterThan(4.5);
  });
});
