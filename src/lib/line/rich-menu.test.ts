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

  it("builds three full-height URI areas for a 2500 by 843 image", () => {
    const menu = validateRichMenuConfig(CONFIG, SHOP, "https://booking.example.com");
    expect(menu.size).toEqual({ width: 2500, height: 843 });
    expect(menu.areas.map((area) => area.bounds)).toEqual([
      { x: 0, y: 0, width: 833, height: 843 },
      { x: 833, y: 0, width: 834, height: 843 },
      { x: 1667, y: 0, width: 833, height: 843 },
    ]);
    expect(menu.areas.map((area) => area.action.uri)).toEqual([
      "https://booking.example.com/s/demo-salon",
      "https://booking.example.com/s/demo-salon",
      "tel:021234567",
    ]);
  });

  it("opens the shop page for contact when the shop has no usable phone", () => {
    const menu = validateRichMenuConfig(CONFIG, { slug: "demo-salon", phone: null }, "https://booking.example.com");
    expect(menu.areas[2].action.uri).toBe("https://booking.example.com/s/demo-salon");
    const shortPhone = validateRichMenuConfig(CONFIG, { slug: "demo-salon", phone: "12" }, "https://booking.example.com");
    expect(shortPhone.areas[2].action.uri).toBe("https://booking.example.com/s/demo-salon");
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
