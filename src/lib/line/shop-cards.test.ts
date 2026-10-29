import { describe, expect, it } from "vitest";
import { buildShopCard, type ShopCardShop } from "./shop-cards";

const shop: ShopCardShop = { slug: "tle-barber", name: "Tle Barber", type: "barber", address: "ที่อยู่ร้าน", phone: "0812345678", contact_name: "เติ้ล", latitude: 13.75, longitude: 100.5, logoUrl: "https://example.com/logo.png" };

describe("LINE shop cards", () => {
  it("uses shop-specific services, hours, logo and map links", () => {
    const card = buildShopCard("services", shop, [{ name: "ตัดผม", price_satang: 25000, duration_min: 30 }], [{ weekday: 1, opens: "09:00:00", closes: "18:00:00", is_24_hours: false }], "https://example.com/s/tle-barber");
    const json = JSON.stringify(card);
    expect(json).toContain("ตัดผม · ฿250 · 30 นาที");
    expect(json).toContain("จ. 09:00–18:00");
    expect(json).toContain("https://example.com/logo.png");
    expect(json).toContain("google.com/maps");
    expect(json).toContain("maps.apple.com");
  });

  it("shows contact details and omits map links when location is absent", () => {
    const card = buildShopCard("contact", { ...shop, latitude: null, longitude: null }, [], [], "https://example.com/s/tle-barber");
    const json = JSON.stringify(card);
    expect(json).toContain("ผู้ติดต่อ: เติ้ล");
    expect(json).toContain("โทร: 0812345678");
    expect(json).not.toContain("google.com/maps");
  });
});
