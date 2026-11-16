import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  shop: { liff_channel_id: null as string | null },
  customer: { id: "customer-1", display_name: "May", phone: null as string | null, phone_verified_at: null as string | null },
  alias: null as { customer_id: string } | null,
  cookieValues: new Map<string, string>(),
  filters: [] as Array<[string, string, unknown]>,
  verify: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => ({ value: state.cookieValues.get(name) }), set: vi.fn() }) }));
vi.mock("@/lib/env", () => ({ serverEnv: () => ({ CUSTOMER_SESSION_SECRET: "test-secret" }) }));
vi.mock("@/lib/guest-token", () => ({ decodeGuest: (token: string | undefined) => token ? "11111111-1111-4111-8111-111111111111" : null, encodeGuest: vi.fn() }));
vi.mock("@/lib/line/id-token", () => ({ lineCookieName: (id: string) => `line_${id}`, verifyLineIdToken: state.verify }));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: () => ({
    from: (table: string) => ({
      select: () => ({
        eq(key: string, value: unknown) { state.filters.push([table, key, value]); return this; },
        maybeSingle: async () => ({ data: table === "shops" ? state.shop : table === "customer_identities" ? state.alias : state.customer }),
      }),
    }),
    rpc: state.rpc,
  }),
}));

import { CONSENT_VERSION, findCustomer, rememberContactCookie, savedContactFor } from "./customer";

describe("customer identity", () => {
  beforeEach(() => {
    state.shop.liff_channel_id = null;
    state.alias = null;
    state.cookieValues.clear();
    state.filters.length = 0;
    state.verify.mockReset();
    state.rpc.mockReset();
    state.customer.phone = null;
    state.customer.phone_verified_at = null;
  });

  it("allows browser guest access while LINE is not connected", async () => {
    state.shop.liff_channel_id = "1234567890";
    state.cookieValues.set("guest", "signed-guest");
    state.verify.mockResolvedValue(null);
    expect(await findCustomer("shop-1")).toEqual(state.customer);
    expect(state.filters).toContainEqual(["customers", "line_user_id", "guest:11111111-1111-4111-8111-111111111111"]);
  });

  it("falls back to the signed browser identity when LINE token is expired", async () => {
    state.shop.liff_channel_id = "1234567890";
    state.cookieValues.set("line_shop-1", "expired-token");
    state.cookieValues.set("guest", "signed-guest");
    state.verify.mockResolvedValue(null);
    expect(await findCustomer("shop-1")).toEqual(state.customer);
    expect(state.verify).toHaveBeenCalledWith("expired-token", "1234567890");
  });

  it("resolves browser identity aliases to the linked LINE customer", async () => {
    state.cookieValues.set("guest", "signed-guest");
    state.alias = { customer_id: "customer-linked" };
    expect(await findCustomer("shop-1")).toEqual(state.customer);
    expect(state.filters).toContainEqual(["customer_identities", "identity_id", "guest:11111111-1111-4111-8111-111111111111"]);
    expect(state.filters).toContainEqual(["customers", "id", "customer-linked"]);
  });

  it("uses the selected shop's cookie and channel for customer lookup", async () => {
    state.shop.liff_channel_id = "1234567890";
    state.cookieValues.set("line_shop-1", "line-token-1");
    state.cookieValues.set("line_shop-2", "line-token-2");
    state.verify.mockResolvedValue({ userId: "Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" });
    expect(await findCustomer("shop-1")).toEqual(state.customer);
    expect(state.verify).toHaveBeenCalledWith("line-token-1", "1234567890");
    expect(state.filters).toContainEqual(["customers", "line_user_id", "Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"]);
  });

  it("retains the signed guest identity for a shop without LIFF", async () => {
    state.cookieValues.set("guest", "signed-guest");
    expect(await findCustomer("shop-1")).toEqual(state.customer);
    expect(state.filters).toContainEqual(["customers", "line_user_id", "guest:11111111-1111-4111-8111-111111111111"]);
    expect(state.verify).not.toHaveBeenCalled();
  });

  it("names the per-shop opt-in cookie for remembered contact details", () => {
    expect(rememberContactCookie("shop-1")).toBe("remember_contact_shop-1");
  });

  it("does not offer saved contact details without the customer's opt-in", async () => {
    state.cookieValues.set("guest", "token");
    state.customer.phone = "0990094187";
    expect(await savedContactFor("shop-1")).toBeNull();
  });

  it("does not offer saved contact details when no phone is on file", async () => {
    state.cookieValues.set("guest", "token");
    state.cookieValues.set("remember_contact_shop-1", "1");
    expect(await savedContactFor("shop-1")).toBeNull();
  });

  it("offers a masked phone and never the full number", async () => {
    state.cookieValues.set("guest", "token");
    state.cookieValues.set("remember_contact_shop-1", "1");
    state.customer.phone = "0990094187";
    const saved = await savedContactFor("shop-1");
    expect(saved).toEqual({ name: "May", phoneMasked: "••• ••• 4187", phoneVerified: false, canForget: true });
    expect(JSON.stringify(saved)).not.toContain("099009");
  });

  it("does not offer to forget a LINE identity", async () => {
    state.shop.liff_channel_id = "channel-1";
    state.verify.mockResolvedValue({ userId: "U1234" });
    state.cookieValues.set("line_shop-1", "id-token");
    state.cookieValues.set("remember_contact_shop-1", "1");
    state.customer.phone = "0990094187";
    state.customer.phone_verified_at = "2026-11-01T00:00:00Z";
    expect(await savedContactFor("shop-1")).toMatchObject({ phoneVerified: true, canForget: false });
  });

  it("records consent against the notice that mentions remembered details", () => {
    expect(CONSENT_VERSION).toBe("2026-11-17");
  });
});
