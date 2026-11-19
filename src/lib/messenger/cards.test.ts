import { describe, expect, it } from "vitest";
import { buildMessengerShopCard, messengerCardKind } from "./cards";
import { messengerProfile } from "./menu";

const shop = { slug: "mali-hair", name: "มะลิ แฮร์", type: "salon" as const, address: "ถนนสุขุมวิท", phone: "021234567", contact_name: "มะลิ", latitude: 13.7, longitude: 100.5, logoUrl: null };

describe("Messenger shop cards", () => {
  it("maps menu payloads and keywords to card kinds", () => {
    expect(messengerCardKind("SERVICES", null)).toBe("services");
    expect(messengerCardKind("GET_STARTED", null)).toBe("services");
    expect(messengerCardKind(null, "ติดต่อร้าน")).toBe("contact");
    expect(messengerCardKind("CONTACT", "x")).toBe("contact");
    expect(messengerCardKind(null, "สวัสดี")).toBeNull();
  });

  it("lists upcoming events for event shops", () => {
    const text = buildMessengerShopCard("services", { ...shop, type: "event" }, [{ name: "แมตช์แดงเดือด", price_satang: 0, detail: "อา. 22 พ.ย. 23:30" }], [], "https://example.test/s/match").attachment.payload.text;
    expect(text).toContain("งานที่จะมาถึง");
    expect(text).toContain("• แมตช์แดงเดือด · อา. 22 พ.ย. 23:30");
    expect(text).not.toContain("เวลาเปิด");
  });

  it("builds a button template with the shop link and map buttons", () => {
    const card = buildMessengerShopCard("services", shop, [{ name: "ตัดผม", price_satang: 35050, duration_min: 45 }], [{ weekday: 1, opens: "10:00:00", closes: "20:00:00", is_24_hours: false }], "https://example.test/s/mali-hair");
    const payload = card.attachment.payload;
    expect(payload.template_type).toBe("button");
    expect(payload.text).toContain("ตัดผม ฿350.5 · 45 นาที");
    expect(payload.text).toContain("จ. 10:00–20:00");
    expect(payload.buttons).toHaveLength(3);
    expect(payload.buttons[0]).toEqual({ type: "web_url", url: "https://example.test/s/mali-hair", title: "ดูรายการและจอง" });
    for (const button of payload.buttons) expect(button.title.length).toBeLessThanOrEqual(20);
  });

  it("keeps the card text inside the Messenger limit", () => {
    const items = Array.from({ length: 8 }, (_, index) => ({ name: `บริการชื่อยาวมาก ${"ก".repeat(80)} ${index}`, price_satang: 10000 }));
    const card = buildMessengerShopCard("services", { ...shop, latitude: null, longitude: null }, items, [], "https://example.test/s/mali-hair");
    expect(card.attachment.payload.text.length).toBeLessThanOrEqual(640);
    expect(card.attachment.payload.buttons).toHaveLength(1);
  });

  it("shows contact details on the contact card", () => {
    const text = buildMessengerShopCard("contact", shop, [], [], "https://example.test/s/mali-hair").attachment.payload.text;
    expect(text).toContain("โทร: 021234567");
    expect(text).toContain("ที่อยู่: ถนนสุขุมวิท");
  });
});

describe("Messenger profile", () => {
  it("sets Get Started and three menu items from the shop type", () => {
    const profile = messengerProfile("food", "https://example.test/s/noodle");
    expect(profile.get_started).toEqual({ payload: "GET_STARTED" });
    expect(profile.persistent_menu[0].call_to_actions).toEqual([
      { type: "web_url", title: "เมนูร้าน", url: "https://example.test/s/noodle", webview_height_ratio: "full" },
      { type: "web_url", title: "จองบริการ", url: "https://example.test/s/noodle", webview_height_ratio: "full" },
      { type: "postback", title: "ติดต่อร้าน", payload: "CONTACT" },
    ]);
    expect(messengerProfile("salon", "https://example.test/s/mali").persistent_menu[0].call_to_actions[1]).toEqual({ type: "postback", title: "ดูบริการ", payload: "SERVICES" });
  });

  it("refuses non-HTTPS shop links", () => {
    expect(() => messengerProfile("salon", "http://example.test/s/mali")).toThrow();
  });
});
