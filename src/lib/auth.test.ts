import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  userId: "user-a",
  memberships: {} as Record<string, string>,
  shopLookups: 0,
  missingShop: false,
  redirectMovedShop: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: () => { throw new Error("REDIRECT"); },
}));
vi.mock("@/lib/shop-redirect", () => ({ redirectMovedShop: state.redirectMovedShop }));
vi.mock("@/lib/supabase/server", () => ({
  supabaseServer: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: state.userId } } }) },
    rpc: async () => ({ data: false }),
    from: (table: string) => {
      const filters: Record<string, string> = {};
      const query = {
        select: () => query,
        eq: (key: string, value: string) => { filters[key] = value; return query; },
        maybeSingle: async () => {
          if (table === "account_flags") return { data: { must_change_password: false } };
          if (table === "shops") {
            state.shopLookups++;
            return { data: state.missingShop ? null : { id: filters.slug, slug: filters.slug } };
          }
          const role = state.memberships[`${filters.user_id}:${filters.shop_id}`];
          return { data: role ? { role } : null };
        },
      };
      return query;
    },
  }),
}));

import { getShopAccess } from "./auth";

describe("shop access across requests", () => {
  beforeEach(() => {
    state.userId = "user-a";
    state.memberships = { "user-a:shop-a": "owner", "user-b:shop-a": "staff" };
    state.shopLookups = 0;
    state.missingShop = false;
    state.redirectMovedShop.mockReset();
  });

  it("rechecks identity and role for separate calls outside a render", async () => {
    expect((await getShopAccess("shop-a")).role).toBe("owner");
    state.userId = "user-b";
    expect((await getShopAccess("shop-a")).role).toBe("staff");
    expect(state.shopLookups).toBe(2);
  });

  it("does not grant access to another shop or after membership is removed", async () => {
    expect((await getShopAccess("shop-a")).role).toBe("owner");
    await expect(getShopAccess("shop-b")).rejects.toThrow("NOT_FOUND");
    delete state.memberships["user-a:shop-a"];
    await expect(getShopAccess("shop-a")).rejects.toThrow("NOT_FOUND");
  });

  it("sends an old slug to the moved shop before giving up", async () => {
    state.missingShop = true;
    state.redirectMovedShop.mockRejectedValue(new Error("REDIRECT"));
    await expect(getShopAccess("old-shop")).rejects.toThrow("REDIRECT");
    expect(state.redirectMovedShop).toHaveBeenCalledWith("old-shop", "dashboard");
    state.redirectMovedShop.mockResolvedValue(undefined);
    await expect(getShopAccess("gone-shop")).rejects.toThrow("NOT_FOUND");
  });
});
