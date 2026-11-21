import { createElement } from "react";
import { prerender } from "react-dom/static";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({ shop: {} as Record<string, unknown>, saved: null as Record<string, unknown> | null, flowProps: [] as Record<string, unknown>[] }));

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => createElement("a", { href, ...rest }, children) }));
vi.mock("next/image", () => ({ default: ({ alt }: { alt: string }) => createElement("img", { alt }) }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("not found"); } }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: () => ({ storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: "" } }) }) } }) }));
vi.mock("@/lib/shop-public", () => ({
  getPublicShop: async () => state.shop,
  localDate: () => "2026-11-17",
  getHours: async () => ({ hours: [], closed: new Set() }),
  getBookingCatalog: async () => ({ services: [], staff: [] }),
  getFoodCatalog: async () => ({ menu: [], slots: [] }),
  getEventCatalog: async () => [
    { id: "e1", title: "แมตช์แดงเดือด", starts_at: "2026-11-22T16:30:00Z", doors_open_at: null, venue_name: "NINETY 9 GARDEN", venue_address: null, poster_url: null, zones: [{ id: "z1", name: "ทั่วไป", kind: "table", left: 3 }] },
    { id: "e2", title: "งานเต็ม", starts_at: "2026-12-20T10:00:00Z", doors_open_at: null, venue_name: null, venue_address: null, poster_url: null, zones: [{ id: "z2", name: "บัตร", kind: "ticket", left: 0 }] },
    { id: "e3", title: "งานเปิดจองทีหลัง", starts_at: "2099-12-20T10:00:00Z", booking_opens_at: "2099-12-01T03:00:00Z", doors_open_at: null, venue_name: null, venue_address: null, poster_url: null, zones: [{ id: "z3", name: "บัตร", kind: "ticket", left: 10 }] },
    { id: "e4", title: "งานปิดจองแล้ว", starts_at: "2099-12-25T10:00:00Z", booking_closes_at: "2020-01-01T00:00:00Z", doors_open_at: null, venue_name: null, venue_address: null, poster_url: null, zones: [{ id: "z4", name: "บัตร", kind: "ticket", left: 10 }] },
  ],
  bookableDates: async () => [],
}));
vi.mock("@/lib/shop-hours-display", () => ({
  getShopHoursDisplay: () => ({ today: "วันนี้เปิด 10:00–20:00 น.", days: [{ weekday: 1, name: "จันทร์", label: "10:00–20:00 น." }] }),
}));
vi.mock("@/lib/customer", () => ({ savedContactFor: async () => state.saved }));
vi.mock("./booking-flow", () => ({ BookingFlow: (props: Record<string, unknown>) => (state.flowProps.push(props), createElement("p", null, "FLOW")) }));
vi.mock("./order-flow", () => ({ OrderFlow: (props: Record<string, unknown>) => (state.flowProps.push(props), createElement("p", null, "FLOW")) }));
vi.mock("./event-flow", () => ({ EventFlow: (props: Record<string, unknown>) => (state.flowProps.push(props), createElement("p", null, "FLOW")) }));

import ShopPage from "./page";

const render = async () => {
  const { prelude } = await prerender(await ShopPage({ params: Promise.resolve({ slug: "mali" }), searchParams: Promise.resolve({}) } as PageProps<"/s/[slug]">));
  return new Response(prelude).text();
};

describe("customer shop header", () => {
  beforeEach(() => {
    state.saved = null;
    state.flowProps = [];
    state.shop = { id: "s1", slug: "mali", type: "salon", name: "มะลิ ซาลอน", timezone: "Asia/Bangkok", address: "ลาดพร้าว 71", phone: "02-123-4567", logo_path: null, banner_path: null };
  });

  it("puts hours, call and map in one header before the booking flow", async () => {
    const out = await render();
    const header = out.match(/<header[^>]*>([\s\S]*?)<\/header>/)?.[1] ?? "";
    expect(header).toContain("มะลิ ซาลอน");
    expect(header).toContain("วันนี้เปิด 10:00–20:00 น.");
    expect(header).toMatch(/<a[^>]*href="tel:021234567"[^>]*>[\s\S]*โทรหาร้าน/);
    expect(header).toMatch(/<a[^>]*href="https:\/\/www\.google\.com\/maps[^"]*"[^>]*>[\s\S]*แผนที่/);
    expect(out).not.toContain("ที่ตั้งร้าน");
    expect(out.indexOf("</header>")).toBeLessThan(out.indexOf("FLOW"));
  });

  it("shows the shop cancel policy in the header only when set", async () => {
    expect(await render()).not.toContain("นโยบายการยกเลิกและคืนเงิน");
    state.shop = { ...state.shop, cancel_before_hours: 3, deposits_enabled: true, cancel_policy: "ยกเลิกหลัง 3 ชม. ไม่คืนมัดจำ" };
    const header = (await render()).match(/<header[^>]*>([\s\S]*?)<\/header>/)?.[1] ?? "";
    expect(header).toContain("นโยบายการยกเลิกและคืนเงิน");
    expect(header).toContain("เลื่อนหรือยกเลิกเองได้ก่อนเวลานัด 3 ชั่วโมง");
    expect(header).toContain("ยกเลิกหลัง 3 ชม. ไม่คืนมัดจำ");
    expect(state.flowProps.at(-1)?.cancelPolicy).toBe("ยกเลิกหลัง 3 ชม. ไม่คืนมัดจำ");
  });

  it("makes call and map tap targets at least 44px", async () => {
    const out = await render();
    for (const link of out.match(/<a[^>]*href="(?:tel:|https:\/\/www\.google)[^>]*>/g) ?? []) expect(link).toContain("min-h-11");
  });

  it("leaves out actions the shop has not filled in", async () => {
    state.shop = { ...state.shop, address: null, phone: null };
    const out = await render();
    expect(out).not.toContain("โทรหาร้าน");
    expect(out).not.toContain("แผนที่");
  });

  it("hands the booking flow only the masked saved contact", async () => {
    state.saved = { name: "May", phoneMasked: "••• ••• 4187", phoneVerified: false, canForget: true };
    await render();
    expect(state.flowProps.at(-1)?.saved).toEqual(state.saved);
  });

  it("hands the order flow the saved contact for food shops", async () => {
    state.shop = { ...state.shop, type: "food" };
    state.saved = { name: "May", phoneMasked: "••• ••• 4187", phoneVerified: true, canForget: false };
    await render();
    expect(state.flowProps.at(-1)?.saved).toEqual(state.saved);
  });

  it("lists events only and links each open event to its own booking page", async () => {
    state.shop = { ...state.shop, type: "event", cancel_before_hours: 2 };
    const out = await render();
    expect(out).toContain("จองโต๊ะร่วมงาน");
    expect(out).toContain("การจองของฉัน");
    expect(out).toMatch(/<a[^>]*href="\/s\/mali\/e\/e1"[^>]*>[\s\S]*แมตช์แดงเดือด[\s\S]*NINETY 9 GARDEN[\s\S]*เหลือ 3 โต๊ะ/);
    expect(out).toContain("งานเต็ม");
    expect(out).toMatch(/<a[^>]*href="\/s\/mali\/e\/e2"[^>]*>[\s\S]*งานเต็ม[\s\S]*เต็มแล้ว · เข้าคิวรอได้/);
    expect(out).toMatch(/<a[^>]*href="\/s\/mali\/e\/e3"[^>]*>[\s\S]*งานเปิดจองทีหลัง[\s\S]*เปิดจอง /);
    expect(out).toContain("ปิดรับจองแล้ว");
    expect(out).not.toContain('href="/s/mali/e/e4"');
    expect(state.flowProps).toEqual([]);
  });


  it("passes no saved contact when the customer has not opted in", async () => {
    await render();
    expect(state.flowProps.at(-1)?.saved).toBeNull();
  });
});
