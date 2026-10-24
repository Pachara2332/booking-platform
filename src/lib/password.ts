import { z } from "zod";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";

export function generatePassword(groups = 3, size = 4) {
  const out: string[] = [];
  const limit = 256 - (256 % ALPHABET.length);
  while (out.length < groups * size) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    for (const b of bytes) if (b < limit && out.length < groups * size) out.push(ALPHABET[b % ALPHABET.length]);
  }
  return Array.from({ length: groups }, (_, i) => out.slice(i * size, i * size + size).join("")).join("-");
}

export const newPasswordSchema = z
  .object({
    password: z
      .string()
      .min(10, "อย่างน้อย 10 ตัวอักษร")
      .max(72, "ยาวไม่เกิน 72 ตัวอักษร")
      .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), "ต้องมีทั้งตัวอักษรและตัวเลข"),
    confirm: z.string(),
  })
  .refine((d) => d.password === d.confirm, { message: "รหัสผ่านไม่ตรงกัน", path: ["confirm"] });
