import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/shop-public", () => ({ localDate: () => "2026-10-29", addDays: () => "2026-10-30" }));

const state = vi.hoisted(() => ({
  role: "owner",
  rpc: vi.fn(),
  metrics: { data: { confirmed_satang: 10000, pending_satang: 0, pending_count: 0, customer_count: 1 }, error: null as Error | null },
}));

vi.mock("@/lib/auth", () => ({
  getShopAccess: async () => {
    const query = {
      select: () => query,
      eq: () => query,
      gte: () => query,
      lt: () => query,
      order: () => query,
      limit: () => query,
      maybeSingle: () => Promise.resolve({ data: null }),
      then: (resolve: (value: { data: never[] }) => unknown) => Promise.resolve({ data: [] }).then(resolve),
    };
    return {
      shop: { id: "shop-1", type: "food", timezone: "Asia/Bangkok" },
      role: state.role,
      supabase: { from: () => query, rpc: state.rpc },
    };
  },
}));

vi.mock("./board", () => ({ KitchenBoard: () => createElement("p", null, "หน้าจอครัว") }));
vi.mock("../metrics", () => ({ ShopMetrics: () => createElement("p", null, "สรุปยอดร้าน") }));

import KitchenPage from "./page";

describe("food kitchen metrics", () => {
  beforeEach(() => {
    state.role = "owner";
    state.metrics = { data: { confirmed_satang: 10000, pending_satang: 0, pending_count: 0, customer_count: 1 }, error: null };
    state.rpc.mockReset().mockImplementation(() => ({ single: () => Promise.resolve(state.metrics) }));
  });

  async function renderPage() {
    return renderToStaticMarkup(await KitchenPage({ params: Promise.resolve({ slug: "shop" }), searchParams: Promise.resolve({}) }));
  }

  it("shows the summary to the owner using the current shop", async () => {
    expect(await renderPage()).toContain("สรุปยอดร้าน");
    expect(state.rpc).toHaveBeenCalledWith("shop_payment_metrics", expect.objectContaining({ p_shop: "shop-1" }));
  });

  it("does not request or show financial metrics for kitchen staff", async () => {
    state.role = "kitchen";
    const html = await renderPage();
    expect(html).toContain("หน้าจอครัว");
    expect(html).not.toContain("สรุปยอดร้าน");
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("keeps the kitchen usable when the summary cannot load", async () => {
    state.metrics.error = new Error("unavailable");
    const html = await renderPage();
    expect(html).toContain("โหลดสรุปยอดและลูกค้าไม่สำเร็จ");
    expect(html).toContain("หน้าจอครัว");
    expect(html).not.toContain("สรุปยอดร้าน</p>");
  });
});
