import { BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource, ResultMetadataType } from "@zxing/library";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { crc16, promptPayPayload, promptPayQrSvg } from "./promptpay";

describe("promptpay", () => {
  it("uses CRC-16/CCITT-FALSE", () => {
    expect(crc16("123456789")).toBe(0x29b1);
  });

  it("builds a dynamic payload for a phone number", () => {
    const p = promptPayPayload("081-234-5678", 20000);
    expect(p.startsWith("000201010212")).toBe(true);
    expect(p).toContain("29370016A000000677010111011300668123456785303764");
    expect(p).toContain("5406200.005802TH6304");
    expect(p.slice(-4)).toBe(crc16(p.slice(0, -4)).toString(16).toUpperCase().padStart(4, "0"));
  });

  it("builds a payload for a 13 digit id and rejects bad input", () => {
    expect(promptPayPayload("1234567890123", 5050)).toContain("0213123456789012353037645405" + "50.50");
    expect(() => promptPayPayload("12345", 100)).toThrow();
    expect(() => promptPayPayload("0812345678", 0)).toThrow();
  });

  it("keeps the amount QR readable with a centered shop logo area", async () => {
    const payload = promptPayPayload("0812345678", 20000);
    const svg = await promptPayQrSvg("0812345678", 20000);
    const { data, info } = await sharp(Buffer.from(svg))
      .resize(206, 206)
      .composite([{ input: Buffer.from('<svg width="48" height="48"><rect width="48" height="48" fill="white"/></svg>'), left: 79, top: 79 }])
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const luminance = new RGBLuminanceSource(new Uint8ClampedArray(data), info.width, info.height);
    const result = new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(luminance)));

    expect(result.getText()).toBe(payload);
    expect(result.getResultMetadata()?.get(ResultMetadataType.ERROR_CORRECTION_LEVEL)).toBe("H");
  });
});
