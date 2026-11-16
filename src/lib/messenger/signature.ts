import { createHmac, timingSafeEqual } from "node:crypto";

export function safeEqual(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function verifyMessengerSignature(body: string, header: string | null, appSecret: string) {
  if (!header || !/^sha256=[0-9a-f]{64}$/.test(header)) return false;
  const expected = createHmac("sha256", appSecret).update(body).digest("hex");
  return safeEqual(header.slice(7), expected);
}

export function messengerVerifyToken(appSecret: string, shopId: string) {
  return createHmac("sha256", appSecret).update(`messenger-verify:${shopId}`).digest("hex").slice(0, 32);
}
