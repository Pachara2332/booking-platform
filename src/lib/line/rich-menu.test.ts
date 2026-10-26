import { describe, expect, it } from "vitest";
import { validateRichMenuConfig, validateRichMenuPng } from "./rich-menu";

const CONFIG = {
  buttons: [
    { label: "จองคิว", action: { type: "booking" } },
    { label: "บริการ", action: { type: "booking" } },
    { label: "นัดของฉัน", action: { type: "appointments" } },
    { label: "ติดต่อ", action: { type: "url", url: "https://example.com/contact" } },
    { label: "โปรโมชั่น", action: { type: "url", url: "https://example.com/promo" } },
    { label: "เว็บไซต์", action: { type: "url", url: "https://example.com" } },
  ],
};

function pngHeader(width: number, height: number, size = 33) {
  const bytes = new Uint8Array(size);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
}

describe("LINE Rich Menu template", () => {
  it("builds six non-overlapping URI areas for a 2500 by 1686 image", () => {
    const menu = validateRichMenuConfig(CONFIG, "demo-salon", "https://booking.example.com");
    expect(menu.size).toEqual({ width: 2500, height: 1686 });
    expect(menu.areas.map((area) => area.bounds)).toEqual([
      { x: 0, y: 132, width: 1250, height: 518 },
      { x: 1250, y: 132, width: 1250, height: 518 },
      { x: 0, y: 650, width: 1250, height: 518 },
      { x: 1250, y: 650, width: 1250, height: 518 },
      { x: 0, y: 1168, width: 1250, height: 518 },
      { x: 1250, y: 1168, width: 1250, height: 518 },
    ]);
    expect(menu.areas.map((area) => area.action.uri)).toEqual([
      "https://booking.example.com/s/demo-salon",
      "https://booking.example.com/s/demo-salon",
      "https://booking.example.com/s/demo-salon/me",
      "https://example.com/contact",
      "https://example.com/promo",
      "https://example.com",
    ]);
  });

  it("rejects incomplete labels, unsafe links, and a non-https public base URL", () => {
    expect(() => validateRichMenuConfig({ buttons: CONFIG.buttons.slice(0, 5) }, "demo-salon", "https://booking.example.com")).toThrow();
    expect(() => validateRichMenuConfig({ buttons: [{ ...CONFIG.buttons[0], label: " " }, ...CONFIG.buttons.slice(1)] }, "demo-salon", "https://booking.example.com")).toThrow();
    expect(() => validateRichMenuConfig({ buttons: [{ label: "Unsafe", action: { type: "url", url: "javascript:alert(1)" } }, ...CONFIG.buttons.slice(1)] }, "demo-salon", "https://booking.example.com")).toThrow();
    expect(() => validateRichMenuConfig({ buttons: [{ label: "Unsafe", action: { type: "url", url: "https://user:pass@example.com" } }, ...CONFIG.buttons.slice(1)] }, "demo-salon", "https://booking.example.com")).toThrow();
    expect(() => validateRichMenuConfig(CONFIG, "demo-salon", "http://booking.example.com")).toThrow();
  });

  it("accepts only a bounded PNG with the exact Rich Menu dimensions", () => {
    expect(validateRichMenuPng(pngHeader(2500, 1686))).toBe(true);
    expect(() => validateRichMenuPng(pngHeader(800, 540))).toThrow();
    expect(() => validateRichMenuPng(new Uint8Array([1, 2, 3]))).toThrow();
    expect(() => validateRichMenuPng(pngHeader(2500, 1686, 1_048_577))).toThrow();
  });
});
