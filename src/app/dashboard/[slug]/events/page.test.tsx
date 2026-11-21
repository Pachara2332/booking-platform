import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ role: "owner", cancelled: null as string | null, tables: {} as Record<string, unknown[]>, queried: [] as string[] }));

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: () => ({}) }));
vi.mock("next/link", () => ({ default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => createElement("a", { href, "aria-current": (rest as { "aria-current"?: string })["aria-current"] }, children) }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("not found"); } }));
vi.mock("./forms", () => ({
  CancelEventForm: () => createElement("p", null, "CANCEL-FORM"),
  DiscountCodeForm: () => createElement("p", null, "DISCOUNT-FORM"),
  DiscountToggle: () => null,
  EventForm: () => createElement("p", null, "EVENT-FORM"),
  ReservationActions: () => null,
  WalkInForm: () => createElement("p", null, "WALKIN-FORM"),
  ZoneForm: () => createElement("p", null, "ZONE-FORM"),
}));
vi.mock("./floor-plan", () => ({ FloorPlanEditor: () => createElement("p", null, "FLOOR-PLAN") }));
vi.mock("@/app/s/[slug]/event-ticket", () => ({ EventTicket: () => createElement("p", null, "TICKET") }));
vi.mock("@/lib/auth", () => ({
  getShopAccess: async () => {
    const query = (table: string) => {
      state.queried.push(table);
      const builder: Record<string, unknown> = {
        then: (resolve: (value: unknown) => void) => resolve({ data: table === "events" ? [event()] : state.tables[table] ?? [] }),
        maybeSingle: async () => ({ data: null }),
        single: async () => ({ data: null }),
      };
      for (const method of ["select", "eq", "neq", "not", "gte", "in", "order", "limit"]) builder[method] = () => builder;
      return builder;
    };
    return { shop: { id: "shop-1", type: "event", timezone: "Asia/Bangkok" }, role: state.role, supabase: { from: query, rpc: (name: string) => query(name), storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: "" } }) }) } } };
  },
}));

import EventsPage from "./page";

const event = () => ({ id: "e1", title: "แมตช์แดงเดือด", description: null, starts_at: "2099-11-22T16:30:00Z", doors_open_at: null, booking_opens_at: null, booking_closes_at: null, venue_name: null, venue_address: null, venue_map_url: null, poster_path: null, active: true, cancelled_at: state.cancelled, event_zones: [{ id: "z1", name: "VIP", kind: "table", table_count: 4, max_party_size: 8, deposit_satang: 0, sort: 0 }], event_reservations: [] });
const reservation = (id: string, name: string, status: string) => ({ id, zone_id: "z1", party_size: 2, status, table_label: null, deposit_satang: 0, created_at: "2099-11-01T00:00:00Z", ticket_code: "A1B2C3D4E5", arrived_count: 0, discount_code_id: null, customers: { display_name: name, phone: null } });
const render = async (search: Record<string, string>) => renderToStaticMarkup(await EventsPage({ params: Promise.resolve({ slug: "nr" }), searchParams: Promise.resolve({ event: "e1", ...search }) } as PageProps<"/dashboard/[slug]/events">));
const current = (html: string) => [...html.matchAll(/<a[^>]*aria-current="page"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => m[1]);

describe("event page tabs", () => {
  beforeEach(() => {
    state.role = "owner";
    state.cancelled = null;
    state.queried = [];
    state.tables = { event_reservations: [reservation("r1", "Ton", "confirmed"), reservation("r2", "Mai", "cancelled")], audit_log: [{ id: 1, actor: null, action: "status", entity_id: "r1", data: { eventId: "e1" }, created_at: "2099-11-01T00:00:00Z" }] };
  });

  it("opens the door tab by default without loading settings data", async () => {
    const html = await render({});
    expect(current(html)[0]).toBe("วันงาน");
    expect(html).toContain("WALKIN-FORM");
    expect(html).toContain("คัดลอกลิงก์งาน");
    expect(html).not.toContain("รายชื่อการจอง");
    expect(html).not.toContain("EVENT-FORM");
    expect(state.queried).not.toContain("audit_log");
  });

  it("filters the list tab on the server and keeps the original numbering", async () => {
    const html = await render({ tab: "list", q: "mai" });
    expect(current(html)).toEqual(["รายชื่อ (2)", "ทั้งหมด 1"]);
    expect(html).toContain("2. Mai");
    expect(html).not.toContain("Ton");
    expect(html).toContain('href="?event=e1&amp;tab=list&amp;q=mai&amp;status=cancelled"');
    expect(await render({ tab: "list", q: "nobody" })).toContain("ไม่พบรายการที่ตรงกับการค้นหา");
    expect(await render({ tab: "list" })).toContain('href="?event=e1&amp;tab=door&amp;ticket=r1#ticket"');
  });

  it("hides the settings tab from staff", async () => {
    state.role = "staff";
    const html = await render({ tab: "settings" });
    expect(html).not.toContain("ตั้งค่างาน");
    expect(current(html)[0]).toBe("วันงาน");
    expect(html).not.toContain("EVENT-FORM");
  });

  it("shows change history to owners after the event is cancelled", async () => {
    state.cancelled = "2099-11-02T00:00:00Z";
    const html = await render({ tab: "settings" });
    expect(html).toContain("ประวัติการแก้ไข");
    expect(html).not.toContain("EVENT-FORM");
    expect(html).not.toContain("คัดลอกลิงก์งาน");
    expect((await render({})).match(/ตั้งค่างาน/)).not.toBeNull();
    state.cancelled = null;
    const open = await render({ tab: "settings" });
    expect(open).toContain("ประวัติการแก้ไข");
    expect(open).toContain("EVENT-FORM");
    expect(open).toContain("CANCEL-FORM");
  });
});
