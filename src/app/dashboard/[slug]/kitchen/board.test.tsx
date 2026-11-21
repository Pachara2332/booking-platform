import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/supabase/browser", () => ({ supabaseBrowser: () => ({}) }));
vi.mock("../ops-actions", () => ({ setOrderStatus: vi.fn(), setSoldOut: vi.fn() }));

import { KitchenBoard } from "./board";

const order = (id: string, queue_no: number, pickup_at: string, source: string, status = "wait") => ({
  id,
  queue_no,
  pickup_at,
  status,
  pay_method: "prepaid",
  source,
  notes: [],
  total_satang: 5000,
  created_at: "2026-11-21T03:00:00Z",
  updated_at: "2026-11-21T03:00:00Z",
  customers: null,
  order_items: [{ name_snapshot: "ข้าวผัด", qty: 1, options: null, note: null }],
});

describe("kitchen board walk-in orders", () => {
  it("groups walk-in orders in one counter section without their own pickup columns", () => {
    const html = renderToStaticMarkup(
      createElement(KitchenBoard, {
        slug: "shop",
        shopId: "shop-1",
        timeZone: "Asia/Bangkok",
        capacity: 5,
        menu: [],
        orders: [
          order("a", 1, "2026-11-21T04:00:00Z", "online"),
          order("b", 2, "2026-11-21T04:03:17Z", "walkin"),
          order("c", 3, "2026-11-21T04:07:41Z", "walkin", "cooking"),
        ],
      }),
    );
    expect(html.match(/รับ \d/g)).toHaveLength(1);
    expect(html).toContain("1/5");
    expect(html).toContain("หน้าร้าน <span class=\"text-sm text-zinc-400\">2</span>");
    expect(html.match(/>หน้าร้าน<\/span>/g)).toHaveLength(2);
  });
});
