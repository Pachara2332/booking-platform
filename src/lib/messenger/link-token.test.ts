import { afterEach, describe, expect, it, vi } from "vitest";
import { messengerLinkSecret, signMessengerLink, verifyMessengerLink } from "./link-token";

const secret = "s".repeat(32);
const shop = "11111111-1111-4111-8111-111111111111";
const otherShop = "22222222-2222-4222-8222-222222222222";
const request = "33333333-3333-4333-8333-333333333333";

describe("Messenger link token", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("round-trips the opaque link request for the same shop", () => {
    const ref = signMessengerLink(secret, shop, request);
    expect(ref).toMatch(/^n2\.[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/);
    expect(verifyMessengerLink(secret, shop, ref)).toBe(request);
  });

  it("rejects other shops, other secrets and tampering", () => {
    const ref = signMessengerLink(secret, shop, request);
    expect(verifyMessengerLink(secret, otherShop, ref)).toBeNull();
    expect(verifyMessengerLink("t".repeat(32), shop, ref)).toBeNull();
    const [version, , mac] = ref.split(".");
    expect(verifyMessengerLink(secret, shop, [version, "44444444-4444-4444-8444-444444444444", mac].join("."))).toBeNull();
  });

  it("ignores malformed refs", () => {
    for (const ref of [undefined, 42, "", "GET_STARTED", "n2.not-a-uuid.x", `n1.${request}.1800000000.x`, `${signMessengerLink(secret, shop, request)}.extra`, "x".repeat(201)]) {
      expect(verifyMessengerLink(secret, shop, ref)).toBeNull();
    }
  });

  it("is disabled without a long enough secret", () => {
    vi.stubEnv("MESSENGER_LINK_SECRET", "short");
    expect(messengerLinkSecret()).toBeNull();
    vi.stubEnv("MESSENGER_LINK_SECRET", secret);
    expect(messengerLinkSecret()).toBe(secret);
  });
});
