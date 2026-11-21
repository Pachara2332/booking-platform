import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ eq: [] as [string, unknown][], or: [] as unknown[][], ticket: null as unknown, matches: [] as unknown[], role: "staff" }));

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => createElement("a", { href }, children) }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("not found"); } }));
vi.mock("./check-in-button", () => ({ CheckInButton: () => createElement("button", null, "CHECK-IN") }));
vi.mock("./bill-credit", () => ({ BillCredit: () => createElement("p", null, "BILL-CREDIT") }));
vi.mock("./scanner", () => ({ TicketScanner: () => createElement("button", null, "SCAN") }));
vi.mock("@/lib/auth", () => ({
  getShopAccess: async () => {
    const query = {
      select: () => query,
      eq: (column: string, value: unknown) => (state.eq.push([column, value]), query),
      neq: () => query,
      gte: () => query,
      or: (...args: unknown[]) => (state.or.push(args), query),
      order: () => query,
      limit: async () => ({ data: state.matches }),
      maybeSingle: async () => ({ data: state.ticket }),
    };
    return { shop: { id: "shop-1", type: "event", timezone: "Asia/Bangkok" }, role: state.role, supabase: { from: () => query } };
  },
}));

import CheckInPage from "./page";

const render = async (code?: string) => renderToStaticMarkup(await CheckInPage({ params: Promise.resolve({ slug: "nr" }), searchParams: Promise.resolve(code === undefined ? {} : { code }) } as PageProps<"/dashboard/[slug]/check-in">));
const ticket = (status: string, arrived = 0, arrivedAt: string | null = null) => ({ id: "r1", status, party_size: 4, table_label: "A5", ticket_code: "A1B2C3D4E5", arrived_count: arrived, arrived_at: arrivedAt, events: { id: "e1", title: "แมตช์แดงเดือด", starts_at: "2026-11-22T16:30:00Z" }, event_zones: { name: "VIP", kind: "table" }, customers: { display_name: "ต้น", phone: "0812345678" } });

describe("check-in page", () => {
  beforeEach(() => {
    state.eq = [];
    state.or = [];
    state.matches = [];
    state.ticket = null;
    state.role = "staff";
  });

  it("normalizes a typed code before looking it up in this shop", async () => {
    state.ticket = ticket("confirmed");
    const html = await render(" a1b2c-3d4e5 ");
    expect(state.eq).toEqual([["shop_id", "shop-1"], ["ticket_code", "A1B2C3D4E5"]]);
    expect(html).toContain("พร้อมเข้างาน");
    expect(html).toContain("CHECK-IN");
  });

  it("warns at the door for unpaid and cancelled tickets without a check-in button", async () => {
    state.ticket = ticket("pending_payment");
    expect(await render("A1B2C3D4E5")).toContain("ห้ามให้เข้า");
    state.ticket = ticket("cancelled");
    const html = await render("A1B2C3D4E5");
    expect(html).toContain("ยกเลิกแล้ว");
    expect(html).not.toContain("CHECK-IN");
  });

  it("offers the camera scanner on the page", async () => {
    expect(await render()).toContain("SCAN");
  });

  it("says when a code is unknown", async () => {
    expect(await render("FFFFFFFFFF")).toContain("ไม่พบตั๋วรหัสนี้");
  });

  it("searches by name or phone digits and links each match to its ticket", async () => {
    state.matches = [ticket("arrived", 2)];
    const html = await render("ต้น");
    expect(state.or.at(-1)).toEqual(["display_name.ilike.%ต้น%", { referencedTable: "customers" }]);
    expect(html).toContain('href="/dashboard/nr/check-in?code=A1B2C3D4E5"');
    expect(html).toContain("เข้าแล้ว 2/4");
    await render("081-234-5678");
    expect(state.or.at(-1)).toEqual(["phone.like.%812345678%", { referencedTable: "customers" }]);
    await render("ต้น,status.eq.cancelled");
    expect(String(state.or.at(-1)?.[0])).not.toContain(",");
    state.matches = [];
    expect(await render("ไม่มีใคร")).toContain("ไม่พบการจองที่ตรงกับ");
  });

  it("lets the rest of a party check in and warns about a check-in seconds ago", async () => {
    state.ticket = ticket("arrived", 3, new Date(Date.now() - 20_000).toISOString());
    const html = await render("A1B2C3D4E5");
    expect(html).toContain("เข้าแล้ว 3/4 คน");
    expect(html).toContain("เพิ่งเช็คอินไปเมื่อ");
    expect(html).toContain("CHECK-IN");
    state.ticket = ticket("arrived", 4);
    expect(await render("A1B2C3D4E5")).not.toContain("CHECK-IN");
    state.ticket = ticket("arrived", 4, new Date(Date.now() - 1_000).toISOString());
    const own = renderToStaticMarkup(await CheckInPage({ params: Promise.resolve({ slug: "nr" }), searchParams: Promise.resolve({ code: "A1B2C3D4E5", done: "1" }) } as PageProps<"/dashboard/[slug]/check-in">));
    expect(own).toContain("เช็คอินสำเร็จ");
    expect(own).not.toContain("เพิ่งเช็คอินไปเมื่อ");
  });

  it("is closed to kitchen accounts", async () => {
    state.role = "kitchen";
    await expect(render()).rejects.toThrow("not found");
  });
});
