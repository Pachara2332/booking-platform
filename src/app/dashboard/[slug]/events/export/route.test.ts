import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const state = vi.hoisted(() => ({ role: "owner", event: { title: "แมตช์" } as unknown, rows: [] as unknown[] }));

vi.mock("@/lib/auth", () => ({
  getShopAccess: async () => {
    const query = (result: unknown) => {
      const q = { select: () => q, eq: () => q, order: async () => ({ data: result }), maybeSingle: async () => ({ data: result }) };
      return q;
    };
    return { role: state.role, shop: { id: "s1", type: "event", timezone: "Asia/Bangkok" }, supabase: { from: (table: string) => query(table === "events" ? state.event : state.rows) } };
  },
}));

import { GET } from "./route";

const ID = "6f1c3f7e-2a1b-4c3d-8e9f-0a1b2c3d4e5f";
const call = (event = ID) => GET(new NextRequest(`http://localhost/dashboard/nr/events/export?event=${event}`), { params: Promise.resolve({ slug: "nr" }) } as never);
const row = { party_size: 4, arrived_count: 2, status: "arrived", table_label: "A5", deposit_satang: 50000, ticket_code: "A1B2C3D4E5", created_at: "2026-11-18T03:00:00Z", event_zones: { name: "VIP" }, customers: { display_name: "=ต้น", phone: "+66812345678" } };

describe("reservation CSV export", () => {
  beforeEach(() => {
    state.role = "owner";
    state.event = { title: "แมตช์" };
    state.rows = [row];
  });

  it("downloads the event list with money for owners and neutralized formulas", async () => {
    const res = await call();
    expect(res.headers.get("content-type")).toContain("text/csv");
    const text = await res.text();
    expect(text).toContain("มัดจำ/ค่าบัตร (บาท)");
    expect(text).toContain("1,'=ต้น,'+66812345678,VIP,4,2,A5,เข้างานแล้ว,500.00,A1B2C3D4E5");
  });

  it("leaves money out for staff and refuses kitchen, bad ids and other shops' events", async () => {
    state.role = "staff";
    expect(await (await call()).text()).not.toContain("มัดจำ");
    state.role = "kitchen";
    expect((await call()).status).toBe(404);
    state.role = "owner";
    expect((await call("nope")).status).toBe(404);
    state.event = null;
    expect((await call()).status).toBe(404);
  });
});
