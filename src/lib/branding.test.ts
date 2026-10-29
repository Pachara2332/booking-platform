import { describe, expect, it } from "vitest";
import { PLATFORM_LOGO, PLATFORM_TOUCH_ICON, shopBrandMetadata } from "./branding";

describe("shop branding metadata", () => {
  it("uses each shop's name and logo for browser icons", () => {
    expect(shopBrandMetadata("ร้านหนึ่ง", "https://example.com/shop-one.png")).toEqual({
      title: "ร้านหนึ่ง | Queue Desk",
      icons: { icon: "https://example.com/shop-one.png", apple: "https://example.com/shop-one.png" },
    });
    expect(shopBrandMetadata("ร้านสอง", "https://example.com/shop-two.png").icons).toEqual({
      icon: "https://example.com/shop-two.png", apple: "https://example.com/shop-two.png",
    });
  });

  it("uses the platform logo when the shop has no logo", () => {
    expect(shopBrandMetadata("ร้านใหม่", null).icons).toEqual({ icon: PLATFORM_LOGO, apple: PLATFORM_TOUCH_ICON });
  });
});
