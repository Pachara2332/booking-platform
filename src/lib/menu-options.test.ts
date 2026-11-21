import { describe, expect, it } from "vitest";
import { choiceInput, toggleChoice, unitPrice, type OptionGroup } from "./menu-options";

const group = (min: number, max: number): OptionGroup => ({
  id: "g",
  name: "ไข่",
  min,
  max,
  choices: [
    { id: "a", name: "ไข่ดาว", price_satang: 1000, sold_out: false },
    { id: "b", name: "ไข่เจียว", price_satang: 1500, sold_out: false },
    { id: "c", name: "ไข่ต้ม", price_satang: 0, sold_out: false },
  ],
});

describe("toggleChoice", () => {
  it("lets an optional single choice be cleared", () => {
    const g = group(0, 1);
    expect(choiceInput(g)).toBe("checkbox");
    expect(toggleChoice([], g, "a")).toEqual(["a"]);
    expect(toggleChoice(["a"], g, "b")).toEqual(["b"]);
    expect(toggleChoice(["a"], g, "a")).toEqual([]);
  });

  it("keeps a required single choice selected", () => {
    const g = group(1, 1);
    expect(choiceInput(g)).toBe("radio");
    expect(toggleChoice(["a"], g, "a")).toEqual(["a"]);
    expect(toggleChoice(["a"], g, "b")).toEqual(["b"]);
  });

  it("stops at the group maximum and keeps other groups", () => {
    const g = group(0, 2);
    expect(toggleChoice(["x", "a", "b"], g, "c")).toEqual(["x", "a", "b"]);
    expect(toggleChoice(["x", "a"], g, "a")).toEqual(["x"]);
  });

  it("prices a line with its choices", () => {
    expect(unitPrice({ price_satang: 5500, options: [group(0, 2)] }, ["a", "b"])).toBe(8000);
  });
});
