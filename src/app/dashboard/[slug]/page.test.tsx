import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({ role: "owner", type: "barber", redirect: vi.fn() }));

vi.mock("next/navigation", () => ({
  redirect: state.redirect,
  notFound: () => { throw new Error("not found"); },
}));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => createElement("a", { href }, children) }));
vi.mock("@/lib/auth", () => ({
  getShopAccess: async () => {
    const result = {
      "opening_hours": Array.from({ length: 7 }, (_, weekday) => ({ weekday })),
      "services": [{ id: "service-1" }],
      "staff": [{ id: "staff-1", title: "ช่าง" }],
      "staff_services": [{ service_id: "service-1", staff_id: "staff-1" }],
      "bookings": [],
    };
    const from = (table: keyof typeof result) => {
      const tableQuery = {
        select: () => tableQuery,
        eq: () => tableQuery,
        gte: () => tableQuery,
        lt: () => tableQuery,
        neq: () => tableQuery,
        in: () => tableQuery,
        order: () => tableQuery,
        limit: () => tableQuery,
        then: (resolve: (value: { data: unknown[]; count: number; error: null }) => unknown) =>
          Promise.resolve({ data: result[table], count: 0, error: null }).then(resolve),
      };
      return tableQuery;
    };
    return {
      role: state.role,
      shop: { id: "shop-1", slug: "shop", type: state.type, name: "ร้านตัวอย่าง", address: "ที่อยู่ร้าน", phone: null, timezone: "Asia/Bangkok" },
      supabase: {
        from,
        rpc: () => ({ single: async () => ({ data: { confirmed_satang: 0, pending_satang: 0, pending_count: 0, customer_count: 0 }, error: null }) }),
      },
    };
  },
}));
vi.mock("@/lib/shop-public", () => ({ localDate: () => "2026-10-31", addDays: () => "2026-11-01" }));
vi.mock("@/lib/booking/availability", () => ({ zonedTime: () => new Date("2026-10-31T00:00:00.000Z") }));
vi.mock("@/lib/format", () => ({ formatDate: () => "วันที่ทดสอบ", formatTime: () => "10:00", appointmentLabels: (type: string) => type === "clinic" ? { staff: "แพทย์/พนักงาน", service: "หัตถการ/บริการ" } : { staff: "ช่าง", service: "บริการ" } }));
vi.mock("./metrics", () => ({ ShopMetrics: () => createElement("p", null, "สรุปยอดร้าน") }));

import ShopHome from "./page";

describe("shop dashboard overview access", () => {
  beforeEach(() => {
    state.role = "owner";
    state.type = "barber";
    state.redirect.mockReset().mockImplementation((path: string) => { throw new Error(`redirect:${path}`); });
  });

  async function renderPage() {
    return renderToStaticMarkup(await ShopHome({ params: Promise.resolve({ slug: "shop" }), searchParams: Promise.resolve({}) }));
  }

  it("shows the salon or barber overview to platform admins", async () => {
    state.role = "platform_admin";

    expect(await renderPage()).toContain("ภาพรวมร้าน");
    expect(state.redirect).not.toHaveBeenCalled();
  });

  it("uses clinic labels on the overview", async () => {
    state.type = "clinic";

    const out = await renderPage();
    expect(out).toContain("จัดการแพทย์/พนักงาน");
    expect(out).toContain("จัดการหัตถการ/บริการ");
    expect(out).not.toContain("จัดการช่าง");
  });

  it("continues to redirect staff to bookings", async () => {
    state.role = "staff";

    await expect(renderPage()).rejects.toThrow("redirect:/dashboard/shop/bookings");
  });
});
