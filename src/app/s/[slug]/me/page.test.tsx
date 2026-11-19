import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ type: "barber", identity: null as string | null }));

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => createElement("span", { "data-client-link": href }, children) }));
vi.mock("@/lib/customer", () => ({ findCustomer: async () => null, customerIdentity: async () => state.identity }));
vi.mock("../forget-device", () => ({ ForgetDeviceButton: ({ label }: { label: string }) => createElement("button", null, label) }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: vi.fn() }));
vi.mock("@/lib/event-ticket", () => ({ ticketQrDataUrl: async () => "data:image/png;base64," }));
vi.mock("@/lib/shop-public", () => ({ getPublicShop: async () => ({ id: "shop-1", type: state.type }) }));
vi.mock("./lists", () => ({ MyBookings: () => null, MyOrders: () => null }));
vi.mock("./waitlist", () => ({ MyWaitlist: () => null }));
vi.mock("./phone-membership", () => ({ PhoneMembership: () => null }));
vi.mock("./data-export", () => ({ CustomerDataExportLink: () => null }));
vi.mock("./delete-account", () => ({ DeleteCustomerAccount: () => null }));

import MePage from "./page";

describe("return to the shop from my bookings", () => {
  it("uses a fresh document navigation to start another booking", async () => {
    state.type = "barber";
    const html = renderToStaticMarkup(await MePage({ params: Promise.resolve({ slug: "my-shop" }), searchParams: Promise.resolve({}) }));
    expect(html).toMatch(/<a href="\/s\/my-shop"[^>]*>จองเพิ่ม<\/a>/);
    expect(html).not.toContain("data-client-link");
  });

  it("keeps the food shop's order link unchanged", async () => {
    state.type = "food";
    const html = renderToStaticMarkup(await MePage({ params: Promise.resolve({ slug: "my-shop" }), searchParams: Promise.resolve({}) }));
    expect(html).toContain('data-client-link="/s/my-shop"');
    expect(html).toContain("สั่งเพิ่ม");
  });

  it("lets a browser guest forget this device", async () => {
    state.identity = "guest:11111111-1111-4111-8111-111111111111";
    const html = renderToStaticMarkup(await MePage({ params: Promise.resolve({ slug: "my-shop" }), searchParams: Promise.resolve({}) }));
    expect(html).toContain("ไม่ใช่ฉัน · ลืมข้อมูลบนเครื่องนี้");
  });

  it("does not offer to forget a LINE identity", async () => {
    state.identity = "U1234";
    const html = renderToStaticMarkup(await MePage({ params: Promise.resolve({ slug: "my-shop" }), searchParams: Promise.resolve({}) }));
    expect(html).not.toContain("ลืมข้อมูลบนเครื่องนี้");
  });

  it("links to the shop privacy notice", async () => {
    state.identity = null;
    const html = renderToStaticMarkup(await MePage({ params: Promise.resolve({ slug: "my-shop" }), searchParams: Promise.resolve({}) }));
    expect(html).toContain('href="/s/my-shop/privacy"');
  });
});
