import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  shop: { liff_channel_id: null as string | null },
  customer: { id: "customer-1", display_name: "May", phone: null },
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
        maybeSingle: async () => ({ data: table === "shops" ? state.shop : state.customer }),
      }),
    }),
    rpc: state.rpc,
  }),
}));

import { findCustomer, upsertCustomer } from "./customer";

describe("customer identity", () => {
  beforeEach(() => {
    state.shop.liff_channel_id = null;
    state.cookieValues.clear();
    state.filters.length = 0;
    state.verify.mockReset();
    state.rpc.mockReset();
  });

  it("does not fall back to a guest for a configured LINE shop", async () => {
    state.shop.liff_channel_id = "1234567890";
    state.cookieValues.set("guest", "signed-guest");
    expect(await findCustomer("shop-1")).toBeNull();
    expect(await upsertCustomer("shop-1", "May", "0812345678")).toBeNull();
    expect(state.filters.some(([table]) => table === "customers")).toBe(false);
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("rejects an expired LINE token for a configured shop", async () => {
    state.shop.liff_channel_id = "1234567890";
    state.cookieValues.set("line_shop-1", "expired-token");
    state.cookieValues.set("guest", "signed-guest");
    state.verify.mockResolvedValue(null);
    expect(await findCustomer("shop-1")).toBeNull();
    expect(state.verify).toHaveBeenCalledWith("expired-token", "1234567890");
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
});
