import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyLineWebhookSignature } from "./webhook-signature";

describe("LINE webhook signatures", () => {
  const body = JSON.stringify({ events: [{ type: "message" }] });
  const secret = "line-channel-secret";
  const signature = createHmac("sha256", secret).update(body).digest("base64");

  it("accepts a signature over the exact raw request body", () => {
    expect(verifyLineWebhookSignature(body, signature, secret)).toBe(true);
    expect(verifyLineWebhookSignature(body + " ", signature, secret)).toBe(false);
  });

  it("rejects missing and malformed signatures", () => {
    expect(verifyLineWebhookSignature(body, null, secret)).toBe(false);
    expect(verifyLineWebhookSignature(body, "bad", secret)).toBe(false);
  });
});
