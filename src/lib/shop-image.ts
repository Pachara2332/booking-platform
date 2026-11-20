import sharp from "sharp";

type ShopImageKind = "logo" | "banner" | "paymentQr" | "poster" | "avatar" | "itemPhoto";
type ShopImageResult = { file?: File; error?: string };

const imageTypes = ["image/jpeg", "image/png", "image/webp"];
const maxImageEdge = 6000;
const maxImagePixels = 24_000_000;

export async function validateShopImage(value: FormDataEntryValue | null, kind: ShopImageKind): Promise<ShopImageResult> {
  if (value === null) return {};
  if (!(value instanceof File)) return { error: "ไฟล์รูปภาพไม่ถูกต้อง" };
  if (!value.size) return {};
  if (!imageTypes.includes(value.type)) return { error: "ใช้ไฟล์ JPG, PNG หรือ WebP เท่านั้น" };
  if (value.size > (kind === "logo" || kind === "poster" ? 2_097_152 : 1_048_576)) {
    return { error: kind === "logo" ? "รูปโลโก้ต้องมีขนาดไม่เกิน 2 MB" : kind === "poster" ? "รูปโปสเตอร์ต้องมีขนาดไม่เกิน 2 MB" : kind === "paymentQr" ? "รูป QR รับเงินต้องมีขนาดไม่เกิน 1 MB" : kind === "avatar" ? "รูปโปรไฟล์ต้องมีขนาดไม่เกิน 1 MB" : kind === "itemPhoto" ? "รูปต้องมีขนาดไม่เกิน 1 MB" : "รูปปกต้องมีขนาดไม่เกิน 1 MB" };
  }

  const bytes = new Uint8Array(await value.arrayBuffer());
  const valid = value.type === "image/jpeg"
    ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
    : value.type === "image/png"
      ? bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
      : bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  if (!valid) return { error: "ไฟล์รูปภาพไม่ถูกต้อง" };
  try {
    const image = sharp(bytes, { failOn: "error", limitInputPixels: 100_000_000 });
    const metadata = await image.metadata();
    const expectedFormat = value.type.slice("image/".length);
    if (metadata.format !== expectedFormat || !metadata.width || !metadata.height) return { error: "ไฟล์รูปภาพไม่ถูกต้อง" };
    if (metadata.width > maxImageEdge || metadata.height > maxImageEdge || metadata.width * metadata.height > maxImagePixels) {
      return { error: "รูปต้องมีขนาดไม่เกิน 6,000 × 6,000 พิกเซล และไม่เกิน 24 ล้านพิกเซล" };
    }
    await sharp(bytes, { failOn: "error", limitInputPixels: maxImagePixels }).stats();
    return { file: value };
  } catch {
    return { error: "ไฟล์รูปภาพเสียหรือเปิดอ่านไม่ได้" };
  }
}
