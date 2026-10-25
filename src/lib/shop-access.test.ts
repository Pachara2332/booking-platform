import { describe, expect, it } from "vitest";
import { canManageShop, resolveShopAccessRole } from "./shop-access";

describe("shop role access", () => {
  it("keeps membership roles distinct from platform support access", () => {
    expect(resolveShopAccessRole("owner", true)).toBe("platform_admin");
    expect(resolveShopAccessRole("staff", true)).toBe("platform_admin");
    expect(resolveShopAccessRole(null, true)).toBe("platform_admin");
    expect(resolveShopAccessRole("staff", false)).toBe("staff");
    expect(resolveShopAccessRole(null, false)).toBeNull();
  });

  it("allows shop management only to owners and platform admins", () => {
    expect(canManageShop("owner")).toBe(true);
    expect(canManageShop("platform_admin")).toBe(true);
    expect(canManageShop("staff")).toBe(false);
    expect(canManageShop("kitchen")).toBe(false);
  });
});
