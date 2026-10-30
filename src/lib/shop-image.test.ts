import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { validateShopImage } from "./shop-image";

async function imageFile(format: "jpeg" | "png" | "webp", name: string) {
  const image = sharp({ create: { width: 1, height: 1, channels: 3, background: "white" } });
  const bytes = format === "jpeg" ? await image.jpeg().toBuffer() : format === "png" ? await image.png().toBuffer() : await image.webp().toBuffer();
  return new File([bytes], name, { type: `image/${format}` });
}

describe("validateShopImage", () => {
  it("accepts fully decodable supported images within each asset size limit", async () => {
    const logo = await imageFile("jpeg", "logo.jpg");
    const png = await imageFile("png", "logo.png");
    const banner = await imageFile("webp", "banner.webp");
    const paymentQr = await imageFile("jpeg", "payment.jpg");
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
