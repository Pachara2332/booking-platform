import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({ role: "owner", type: "salon", isPlatformAdmin: false, path: "/dashboard/shop" }));

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => createElement("a", { href, ...rest }, children) }));
vi.mock("next/image", () => ({ default: ({ alt }: { alt: string }) => createElement("img", { alt }) }));
vi.mock("next/navigation", () => ({ usePathname: () => state.path }));
vi.mock("@/app/login/actions", () => ({ signOut: async () => {} }));
vi.mock("@/components/account-menu", () => ({ AccountMenu: () => createElement("div", null, "ACCOUNT") }));
vi.mock("@/lib/auth", () => ({
  getShopAccess: async () => ({
    shop: { id: "shop-1", slug: "shop", type: state.type, name: "ร้านตัวอย่าง", logo_path: null },
    role: state.role,
    user: { email: "owner@example.test" },
    isPlatformAdmin: state.isPlatformAdmin,
    supabase: {},
  }),
}));

import ShopLayout from "./layout";

async function render(options: { role: string; type: string; isPlatformAdmin?: boolean; path?: string }) {
  Object.assign(state, { isPlatformAdmin: false, path: "/dashboard/shop" }, options);
  return renderToStaticMarkup(await ShopLayout({ params: Promise.resolve({ slug: "shop" }), children: <p>PAGE</p> } as LayoutProps<"/dashboard/[slug]">));
}

describe("shop back-office layout", () => {
  beforeEach(() => {
    Object.assign(state, { role: "owner", type: "salon", isPlatformAdmin: false, path: "/dashboard/shop" });
  });

  it("shows an owner every item of a salon", async () => {
    const out = await render({ role: "owner", type: "salon" });
    for (const label of ["ภาพรวมร้าน", "ตารางนัด", "แชทลูกค้า", "การชำระเงิน", "ข้อมูลร้าน", "แจ้งเตือน LINE", "Messenger", "เวลาเปิด", "ช่าง", "บริการ", "ทีมงาน"]) expect(out, label).toContain(label);
    expect(out).toContain("PAGE");
  });

  it("shows staff only daily work", async () => {
    const out = await render({ role: "staff", type: "salon" });
    expect(out).toContain("ตารางนัด");
    expect(out).not.toContain("ภาพรวมร้าน");
    expect(out).not.toContain("ข้อมูลร้าน");
    expect(out).not.toContain("ทีมงาน");
  });

  it("hides payments and customer chat from kitchen", async () => {
    const out = await render({ role: "kitchen", type: "food" });
    expect(out).toContain("หน้าจอครัว");
    expect(out).not.toContain("การชำระเงิน");
    expect(out).not.toContain("แชทลูกค้า");
    expect(out).not.toContain("เวลารับ");
  });

  it("gives a platform admin a way back to the admin centre", async () => {
    const out = await render({ role: "platform_admin", type: "salon", isPlatformAdmin: true });
    expect(out).toContain('href="/admin"');
  });

  it("links to the customer shop and shows the account menu in the top bar", async () => {
    const out = await render({ role: "owner", type: "salon" });
    expect(out).toContain('href="/s/shop"');
    expect(out).toMatch(/<header[^>]*>[\s\S]*ACCOUNT[\s\S]*<\/header>/);
  });

  it("frames the page with the shared shell", async () => {
    const out = await render({ role: "owner", type: "salon" });
    expect(out).toMatch(/<header[^>]*>[\s\S]*ร้านตัวอย่าง[\s\S]*ดูหน้าร้านลูกค้า[\s\S]*<\/header>/);
    expect(out).toMatch(/<main[^>]*>[\s\S]*PAGE[\s\S]*<\/main>/);
    expect(out).toContain("data-merchant-ui");
  });

  it("marks only the current page", async () => {
    const out = await render({ role: "owner", type: "salon", path: "/dashboard/shop/bookings" });
    const current = [...out.matchAll(/<a[^>]*aria-current="page"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => m[1]);
    expect(current.length).toBeGreaterThan(0);
    for (const inner of current) expect(inner).toContain("ตารางนัด");
  });
});
