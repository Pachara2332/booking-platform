import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { messengerVerifyToken, safeEqual, verifyMessengerSignature } from "./signature";

describe("Messenger webhook signatures", () => {
  const secret = "0123456789abcdef0123456789abcdef";
  const body = JSON.stringify({ object: "page", entry: [{ id: "100200300400", messaging: [{ message: { text: "สวัสดี" } }] }] });
  const header = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

  it("accepts the app secret signature over the exact raw body", () => {
    expect(verifyMessengerSignature(body, header, secret)).toBe(true);
    expect(verifyMessengerSignature(`${body} `, header, secret)).toBe(false);
    expect(verifyMessengerSignature(body, header, "fedcba9876543210fedcba9876543210")).toBe(false);
  });

  it("rejects missing, unprefixed and malformed signatures", () => {
    expect(verifyMessengerSignature(body, null, secret)).toBe(false);
    expect(verifyMessengerSignature(body, header.slice(7), secret)).toBe(false);
    expect(verifyMessengerSignature(body, "sha256=zz", secret)).toBe(false);
    expect(verifyMessengerSignature(body, header.toUpperCase(), secret)).toBe(false);
  });

  it("derives a stable per-shop verify token that changes with the secret", () => {
    const token = messengerVerifyToken(secret, "shop-a");
    expect(token).toMatch(/^[0-9a-f]{32}$/);
    expect(messengerVerifyToken(secret, "shop-a")).toBe(token);
    expect(messengerVerifyToken(secret, "shop-b")).not.toBe(token);
    expect(messengerVerifyToken("fedcba9876543210fedcba9876543210", "shop-a")).not.toBe(token);
  });

  it("compares strings of different lengths safely", () => {
    expect(safeEqual("abc", "abcd")).toBe(false);
    expect(safeEqual("abc", "abc")).toBe(true);
  });
});
