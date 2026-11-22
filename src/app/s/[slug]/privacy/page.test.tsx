import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ shop: null as Record<string, unknown> | null }));

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("not found"); } }));
vi.mock("@/lib/env", () => ({ privacyEnv: () => ({ PRIVACY_OPERATOR_NAME: "Queue Desk Co.", PRIVACY_CONTACT_EMAIL: "privacy@example.com" }) }));
vi.mock("@/lib/customer", () => ({ CONSENT_VERSION: "2026-11-17" }));
vi.mock("@/lib/shop-public", () => ({ getPublicShop: async () => state.shop }));

import ShopPrivacyPage from "./page";

async function render() {
  return renderToStaticMarkup(await ShopPrivacyPage({ params: Promise.resolve({ slug: "mali" }), searchParams: Promise.resolve({}) } as PageProps<"/s/[slug]/privacy">));
}

beforeEach(() => {
  state.shop = { id: "s1", slug: "mali", type: "salon", name: "มะลิ ซาลอน", address: "ลาดพร้าว 71", phone: "02-123-4567" };
});

it("names the shop as controller and the platform operator as processor", async () => {
  const html = await render();
  expect(html).toContain("มะลิ ซาลอน");
  expect(html).toContain("ลาดพร้าว 71");
  expect(html).toContain("02-123-4567");
  expect(html).toContain("Queue Desk Co.");
  expect(html).toContain('href="mailto:privacy@example.com"');
});

it("lists the service providers that receive customer data", async () => {
  const html = await render();
  for (const provider of ["Supabase", "Vercel", "LINE", "Meta", "ThaiBulkSMS"]) expect(html).toContain(provider);
  expect(html).toContain("นอกประเทศไทย");
});

it("explains rights and points to the self-service tools", async () => {
  const html = await render();
  expect(html).toContain('href="/s/mali/me"');
  expect(html).toContain("ถอนความยินยอม");
  expect(html).toContain("2026-11-17");
});

it("omits booking requests and reference photos for clinics", async () => {
  state.shop = { ...state.shop, type: "clinic" };
  const html = await render();
  expect(html).not.toContain("คำขอถึงช่าง");
  expect(html).not.toContain("รูปอ้างอิง");
});

it("returns not found for an unknown shop", async () => {
  state.shop = null;
  await expect(render()).rejects.toThrow("not found");
});
