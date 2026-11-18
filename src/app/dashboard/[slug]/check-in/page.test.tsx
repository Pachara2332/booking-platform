import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ eq: [] as [string, unknown][], ticket: null as unknown, role: "staff" }));

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => createElement("a", { href }, children) }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("not found"); } }));
vi.mock("./check-in-button", () => ({ CheckInButton: () => createElement("button", null, "CHECK-IN") }));
vi.mock("@/lib/auth", () => ({
  getShopAccess: async () => {
    const query = {
      select: () => query,
      eq: (column: string, value: unknown) => (state.eq.push([column, value]), query),
      maybeSingle: async () => ({ data: state.ticket }),
    };
    return { shop: { id: "shop-1", type: "event", timezone: "Asia/Bangkok" }, role: state.role, supabase: { from: () => query } };
  },
}));

import CheckInPage from "./page";

const render = async (code?: string) => renderToStaticMarkup(await CheckInPage({ params: Promise.resolve({ slug: "nr" }), searchParams: Promise.resolve(code === undefined ? {} : { code }) } as PageProps<"/dashboard/[slug]/check-in">));
const ticket = (status: string) => ({ id: "r1", status, party_size: 4, table_label: "A5", ticket_code: "A1B2C3D4E5", events: { id: "e1", title: "แมตช์แดงเดือด", starts_at: "2026-11-22T16:30:00Z" }, event_zones: { name: "VIP", kind: "table" }, customers: { display_name: "ต้น", phone: "0812345678" } });

describe("check-in page", () => {
  beforeEach(() => {
    state.eq = [];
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

  it("does not query for malformed codes and says when a code is unknown", async () => {
    expect(await render("hello")).toContain("ไม่พบตั๋วรหัสนี้");
    expect(state.eq).toEqual([]);
    expect(await render("FFFFFFFFFF")).toContain("ไม่พบตั๋วรหัสนี้");
  });

  it("is closed to kitchen accounts", async () => {
    state.role = "kitchen";
    await expect(render()).rejects.toThrow("not found");
  });
});
