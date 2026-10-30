import sharp from "sharp";

export const MAX_REFERENCE_PHOTO_BYTES = 2_097_152;
const maxImageEdge = 6000;
const maxImagePixels = 24_000_000;

export async function readReferencePhoto(file: unknown): Promise<{ ok: true; bytes: Uint8Array } | { ok: false }> {
  if (!(file instanceof File) || file.type !== "image/jpeg" || file.size < 4 || file.size > MAX_REFERENCE_PHOTO_BYTES) {
    return { ok: false };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return { ok: false };
  try {
    const metadata = await sharp(bytes, { failOn: "error", limitInputPixels: 100_000_000 }).metadata();
    if (metadata.format !== "jpeg" || !metadata.width || !metadata.height) return { ok: false };
    if (metadata.width > maxImageEdge || metadata.height > maxImageEdge || metadata.width * metadata.height > maxImagePixels) return { ok: false };
    await sharp(bytes, { failOn: "error", limitInputPixels: maxImagePixels }).stats();
    return { ok: true, bytes };
  } catch {
    return { ok: false };
  }
}
