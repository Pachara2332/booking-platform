import { describe, expect, it } from "vitest";
import { richMenuConfig, validateRichMenuConfig, validateRichMenuPng } from "./rich-menu";

const SHOP = { slug: "demo-salon", phone: "02-123-4567" };
const CONFIG = richMenuConfig("salon");

function pngHeader(width: number, height: number, size = 33) {
  const bytes = new Uint8Array(size);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
}

describe("LINE Rich Menu template", () => {
  it("uses three fixed buttons per shop type", () => {
    expect(richMenuConfig("salon").buttons.map((button) => button.label)).toEqual(["จองบริการ", "ดูบริการ", "ติดต่อร้าน"]);
    expect(richMenuConfig("barber").buttons.map((button) => button.label)).toEqual(["จองบริการ", "ดูบริการ", "ติดต่อร้าน"]);
    expect(richMenuConfig("food").buttons.map((button) => button.label)).toEqual(["เมนูร้าน", "จองบริการ", "ติดต่อร้าน"]);
  });

  it("builds booking and message actions across three full-height areas", () => {
    const menu = validateRichMenuConfig(CONFIG, SHOP, "https://booking.example.com");
    expect(menu.size).toEqual({ width: 2500, height: 843 });
    expect(menu.areas.map((area) => area.bounds)).toEqual([
      { x: 0, y: 0, width: 833, height: 843 },
      { x: 833, y: 0, width: 834, height: 843 },
      { x: 1667, y: 0, width: 833, height: 843 },
    ]);
    expect(menu.areas.map((area) => area.action)).toEqual([
      { type: "uri", label: "จองบริการ", uri: "https://booking.example.com/s/demo-salon" },
      { type: "message", label: "ดูบริการ", text: "ดูบริการ" },
      { type: "message", label: "ติดต่อร้าน", text: "ติดต่อร้าน" },
    ]);
  });

  it("sends food shops to the shop page for both booking-style buttons", () => {
    const menu = validateRichMenuConfig(richMenuConfig("food"), SHOP, "https://booking.example.com");
    expect(menu.areas.map((area) => area.action.type)).toEqual(["uri", "uri", "message"]);
    expect(menu.areas[0].action).toEqual({ type: "uri", label: "เมนูร้าน", uri: "https://booking.example.com/s/demo-salon" });
    expect(menu.areas[1].action).toEqual({ type: "uri", label: "จองบริการ", uri: "https://booking.example.com/s/demo-salon" });
  });

  it("shows a contact message even when the shop has no phone", () => {
    const menu = validateRichMenuConfig(CONFIG, { slug: "demo-salon", phone: null }, "https://booking.example.com");
    expect(menu.areas[2].action).toEqual({ type: "message", label: "ติดต่อร้าน", text: "ติดต่อร้าน" });
    const shortPhone = validateRichMenuConfig(CONFIG, { slug: "demo-salon", phone: "12" }, "https://booking.example.com");
    expect(shortPhone.areas[2].action.type).toBe("message");
  });

  it("rejects wrong button counts, empty labels, unsupported actions, and a non-https public base URL", () => {
    expect(() => validateRichMenuConfig({ buttons: CONFIG.buttons.slice(0, 2) }, SHOP, "https://booking.example.com")).toThrow();
    expect(() => validateRichMenuConfig({ buttons: [{ ...CONFIG.buttons[0], label: " " }, ...CONFIG.buttons.slice(1)] }, SHOP, "https://booking.example.com")).toThrow();
    expect(() => validateRichMenuConfig({ buttons: [{ label: "Unsafe", action: { type: "url", url: "https://example.com" } }, ...CONFIG.buttons.slice(1)] }, SHOP, "https://booking.example.com")).toThrow();
    expect(() => validateRichMenuConfig(CONFIG, SHOP, "http://booking.example.com")).toThrow();
  });

  it("accepts only a bounded PNG with the exact Rich Menu dimensions", () => {
    expect(validateRichMenuPng(pngHeader(2500, 843))).toBe(true);
    expect(() => validateRichMenuPng(pngHeader(2500, 1686))).toThrow();
    expect(() => validateRichMenuPng(new Uint8Array([1, 2, 3]))).toThrow();
    expect(() => validateRichMenuPng(pngHeader(2500, 843, 1_048_577))).toThrow();
  });
});
