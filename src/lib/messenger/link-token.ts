import { createHmac } from "node:crypto";
import { safeEqual } from "./signature";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function messengerLinkSecret() {
  const secret = process.env.MESSENGER_LINK_SECRET;
  return secret && secret.length >= 32 ? secret : null;
}

function signature(secret: string, shopId: string, requestId: string) {
  return createHmac("sha256", secret).update(`messenger-link:${shopId}:${requestId}`).digest("base64url");
}

export function signMessengerLink(secret: string, shopId: string, requestId: string) {
  return `n2.${requestId}.${signature(secret, shopId, requestId)}`;
}

export function verifyMessengerLink(secret: string, shopId: string, ref: unknown) {
  if (typeof ref !== "string" || ref.length > 200) return null;
  const [version, requestId, mac, ...rest] = ref.split(".");
  if (version !== "n2" || rest.length || !UUID.test(requestId ?? "") || !mac) return null;
  return safeEqual(mac, signature(secret, shopId, requestId)) ? requestId : null;
}
