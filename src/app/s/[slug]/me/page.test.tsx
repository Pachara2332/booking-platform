import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ type: "barber" }));

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => createElement("span", { "data-client-link": href }, children) }));
vi.mock("@/lib/customer", () => ({ findCustomer: async () => null }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: vi.fn() }));
vi.mock("@/lib/shop-public", () => ({ getPublicShop: async () => ({ id: "shop-1", type: state.type }) }));
vi.mock("./lists", () => ({ MyBookings: () => null, MyOrders: () => null }));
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
});
