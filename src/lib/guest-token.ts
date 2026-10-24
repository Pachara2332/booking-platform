import { createHmac, timingSafeEqual } from "node:crypto";

const ID = /^[0-9a-f-]{36}$/;

function sign(id: string, secret: string) {
  return createHmac("sha256", secret).update(id).digest("base64url");
}

export function encodeGuest(id: string, secret: string) {
  return `${id}.${sign(id, secret)}`;
}

export function decodeGuest(value: string | undefined, secret: string): string | null {
  if (!value) return null;
  const [id, sig] = value.split(".");
  if (!id || !sig || !ID.test(id)) return null;
  const expected = Buffer.from(sign(id, secret));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given) ? id : null;
}
