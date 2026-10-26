import { describe, expect, it } from "vitest";
import { validateShopImage } from "./shop-image";

describe("validateShopImage", () => {
  it("accepts supported image signatures within each asset size limit", async () => {
    const logo = new File([new Uint8Array([0xff, 0xd8, 0xff, 0x00])], "logo.jpg", { type: "image/jpeg" });
    const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], "logo.png", { type: "image/png" });
    const banner = new File([new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])], "banner.webp", { type: "image/webp" });
    const paymentQr = new File([new Uint8Array([0xff, 0xd8, 0xff, 0x00])], "payment.jpg", { type: "image/jpeg" });
    expect(await validateShopImage(logo, "logo")).toEqual({ file: logo });
    expect(await validateShopImage(png, "logo")).toEqual({ file: png });
    expect(await validateShopImage(banner, "banner")).toEqual({ file: banner });
    expect(await validateShopImage(paymentQr, "paymentQr")).toEqual({ file: paymentQr });
  });

  it("treats an empty file input as an omitted optional image", async () => {
    expect(await validateShopImage(null, "logo")).toEqual({});
    expect(await validateShopImage(new File([], "", { type: "" }), "banner")).toEqual({});
  });

  it("rejects a declared image type that does not match its bytes", async () => {
    const file = new File(["not a png"], "cover.png", { type: "image/png" });
    expect(await validateShopImage(file, "banner")).toEqual({ error: "ไฟล์รูปภาพไม่ถูกต้อง" });
  });

  it("rejects unsupported formats and files above the asset limit", async () => {
    const svg = new File(["<svg></svg>"], "logo.svg", { type: "image/svg+xml" });
    const largeBanner = new File([new Uint8Array(1_048_577)], "cover.webp", { type: "image/webp" });
    const largePaymentQr = new File([new Uint8Array(1_048_577)], "payment.png", { type: "image/png" });
    expect(await validateShopImage(svg, "logo")).toEqual({ error: "ใช้ไฟล์ JPG, PNG หรือ WebP เท่านั้น" });
    expect(await validateShopImage(largeBanner, "banner")).toEqual({ error: "รูปปกต้องมีขนาดไม่เกิน 1 MB" });
    expect(await validateShopImage(largePaymentQr, "paymentQr")).toEqual({ error: "รูป QR รับเงินต้องมีขนาดไม่เกิน 1 MB" });
  });
});
