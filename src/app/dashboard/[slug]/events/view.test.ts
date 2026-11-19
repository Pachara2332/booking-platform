import { describe, expect, it } from "vitest";
import { eventHref, eventPublicPath, eventTab, filterReservations, searchTerm, statusFilter } from "./view";

const row = (status: string, name: string | null, phone: string | null, code: string, table: string | null = null) => ({ status, table_label: table, ticket_code: code, customers: { display_name: name, phone } });
const rows = [
  row("confirmed", "Ton", "+66812345678", "A1B2C3D4E5", "A5"),
  row("cancelled", "Mai", "+66898765432", "FFFF000011"),
  row("arrived", "ต้น", null, "0011223344", "B12"),
  row("pending_payment", null, null, "9999999999"),
];

describe("event view tabs", () => {
  it("defaults to the door tab and hides settings from staff", () => {
    expect(eventTab(undefined, true)).toBe("door");
    expect(eventTab("list", false)).toBe("list");
    expect(eventTab("settings", true)).toBe("settings");
    expect(eventTab("settings", false)).toBe("door");
    expect(eventTab(["list"], true)).toBe("door");
  });

  it("builds links that keep the event, tab and filters", () => {
    expect(eventHref("e1", { tab: "door", ticket: "r1" })).toBe("?event=e1&tab=door&ticket=r1");
    expect(eventHref("e1", { tab: "list", q: "ต้น 08", status: "all" })).toBe("?event=e1&tab=list&q=%E0%B8%95%E0%B9%89%E0%B8%99+08");
    expect(eventHref("e1", { tab: "list", status: "arrived" })).toBe("?event=e1&tab=list&status=arrived");
    expect(eventPublicPath("nr sports", "e1")).toBe("/s/nr%20sports/e/e1");
  });

  it("accepts only known statuses and short string search terms", () => {
    expect(statusFilter("no_show")).toBe("no_show");
    expect(statusFilter("deleted")).toBe("all");
    expect(statusFilter(["arrived"])).toBe("all");
    expect(searchTerm("  ton  ")).toBe("ton");
    expect(searchTerm(["ton"])).toBe("");
    expect(searchTerm("x".repeat(200))).toHaveLength(100);
  });
});

describe("filterReservations", () => {
  const names = (term: string, status: Parameters<typeof filterReservations>[2] = "all") => filterReservations(rows, term, status).shown.map(({ row, n }) => `${n}:${row.customers.display_name}`);

  it("keeps the original numbering and counts every status", () => {
    const all = filterReservations(rows, "", "all");
    expect(all.shown.map(({ n }) => n)).toEqual([1, 2, 3, 4]);
    expect(all.counts).toEqual({ all: 4, pending_payment: 1, confirmed: 1, arrived: 1, no_show: 0, cancelled: 1 });
    expect(names("", "arrived")).toEqual(["3:ต้น"]);
  });

  it("matches name case-insensitively, phone digits, ticket code and table label", () => {
    expect(names("ton")).toEqual(["1:Ton"]);
    expect(names("ต้น")).toEqual(["3:ต้น"]);
    expect(names("081-234")).toEqual(["1:Ton"]);
    expect(names("+66 89876")).toEqual(["2:Mai"]);
    expect(names("a1b2-c3")).toEqual(["1:Ton"]);
    expect(names("b12")).toEqual(["3:ต้น"]);
    expect(names("a")).toEqual(["1:Ton", "2:Mai"]);
    expect(names("99")).toEqual([]);
    expect(names("nobody")).toEqual([]);
  });

  it("counts statuses within the search result", () => {
    const result = filterReservations(rows, "ton", "cancelled");
    expect(result.counts.all).toBe(1);
    expect(result.counts.confirmed).toBe(1);
    expect(result.shown).toEqual([]);
  });
});
