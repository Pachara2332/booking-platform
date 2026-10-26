type ShopImageKind = "logo" | "banner" | "paymentQr";
type ShopImageResult = { file?: File; error?: string };

const imageTypes = ["image/jpeg", "image/png", "image/webp"];

export async function validateShopImage(value: FormDataEntryValue | null, kind: ShopImageKind): Promise<ShopImageResult> {
  if (value === null) return {};
  if (!(value instanceof File)) return { error: "ไฟล์รูปภาพไม่ถูกต้อง" };
  if (!value.size) return {};
  if (!imageTypes.includes(value.type)) return { error: "ใช้ไฟล์ JPG, PNG หรือ WebP เท่านั้น" };
  if (value.size > (kind === "logo" ? 2_097_152 : 1_048_576)) {
    return { error: kind === "logo" ? "รูปโลโก้ต้องมีขนาดไม่เกิน 2 MB" : kind === "paymentQr" ? "รูป QR รับเงินต้องมีขนาดไม่เกิน 1 MB" : "รูปปกต้องมีขนาดไม่เกิน 1 MB" };
  }

  const bytes = new Uint8Array(await value.slice(0, 12).arrayBuffer());
  const valid = value.type === "image/jpeg"
    ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
    : value.type === "image/png"
      ? bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
      : bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  return valid ? { file: value } : { error: "ไฟล์รูปภาพไม่ถูกต้อง" };
}
