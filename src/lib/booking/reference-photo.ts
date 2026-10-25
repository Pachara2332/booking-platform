export const MAX_REFERENCE_PHOTO_BYTES = 2_097_152;

export async function readReferencePhoto(file: unknown): Promise<{ ok: true; bytes: Uint8Array } | { ok: false }> {
  if (!(file instanceof File) || file.type !== "image/jpeg" || file.size < 4 || file.size > MAX_REFERENCE_PHOTO_BYTES) {
    return { ok: false };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return { ok: false };
  return { ok: true, bytes };
}
