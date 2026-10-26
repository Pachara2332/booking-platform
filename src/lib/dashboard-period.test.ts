import { describe, expect, it } from "vitest";
import { dashboardDateRange } from "./dashboard-period";

describe("dashboardDateRange", () => {
  it("uses the shop-local date as the day boundary", () => {
    expect(dashboardDateRange("2026-10-27", "day")).toEqual({ start: "2026-10-27", end: "2026-10-28" });
  });

  it("uses Monday through the next Monday for a week", () => {
    expect(dashboardDateRange("2026-10-25", "week")).toEqual({ start: "2026-10-19", end: "2026-10-26" });
  });

  it("uses calendar month boundaries including leap February and December", () => {
    expect(dashboardDateRange("2024-02-12", "month")).toEqual({ start: "2024-02-01", end: "2024-03-01" });
    expect(dashboardDateRange("2026-12-20", "month")).toEqual({ start: "2026-12-01", end: "2027-01-01" });
  });

  it("uses calendar year boundaries", () => {
    expect(dashboardDateRange("2026-10-27", "year")).toEqual({ start: "2026-01-01", end: "2027-01-01" });
  });
});
