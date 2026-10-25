import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyLineWebhookSignature(body: string, signature: string | null, channelSecret: string) {
  if (!signature) return false;
  const expected = createHmac("sha256", channelSecret).update(body).digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(signature, "base64");
  } catch {
    return false;
  }
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
