import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "./csv";

describe("csv", () => {
  it("quotes commas, quotes and new lines", () => {
    expect(csvCell('ต้น, "VIP"')).toBe('"ต้น, ""VIP"""');
    expect(csvCell("a\nb")).toBe('"a\nb"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(42)).toBe("42");
  });

  it("neutralizes spreadsheet formulas", () => {
    for (const value of ["=HYPERLINK(1)", "+66812345678", "-1", "@SUM(A1)"]) expect(csvCell(value).startsWith("'")).toBe(true);
  });

  it("adds a BOM so Excel reads Thai and ends rows with CRLF", () => {
    expect(toCsv([["ชื่อ", "คน"], ["ต้น", 4]])).toBe("﻿ชื่อ,คน\r\nต้น,4\r\n");
  });
});
