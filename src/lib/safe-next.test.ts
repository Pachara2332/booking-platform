import { expect, it } from "vitest";
import { safeNext } from "./safe-next";

it("falls back to the dashboard for unsafe or looping targets", () => {
  for (const value of ["//evil.example", "/\\evil.example", "https://evil.example", "", null, undefined, 42, "/login", "/login?next=/a", "/login/x"]) {
    expect(safeNext(value)).toBe("/dashboard");
  }
});

it("keeps same-site back-office paths", () => {
  expect(safeNext("/dashboard/a?x=1")).toBe("/dashboard/a?x=1");
  expect(safeNext("/admin")).toBe("/admin");
  expect(safeNext("/loginx")).toBe("/loginx");
});
