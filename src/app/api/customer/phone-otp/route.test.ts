import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const state = vi.hoisted(() => ({
  identity: vi.fn(),
  allow: vi.fn(),
  send: vi.fn(),
  verify: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("@/lib/customer", () => ({ customerIdentity: state.identity }));
vi.mock("@/lib/phone", () => ({ normalizeCustomerPhone: (value: string) => value.startsWith("+") ? value : "+66" + value.slice(1) }));
vi.mock("@/lib/rate-limit", () => ({ allow: state.allow, hashed: (value: string) => `hash:${value}` }));
vi.mock("@/lib/shop-public", () => ({ getPublicShop: async () => ({ id: "shop-1" }) }));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: () => ({
    auth: { signInWithOtp: state.send, verifyOtp: state.verify },
    rpc: state.rpc,
  }),
}));

import { POST } from "./route";

function request(body: Record<string, unknown>, origin = "https://example.test") {
  return new NextRequest("https://example.test/api/customer/phone-otp", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("customer phone OTP route", () => {
  beforeEach(() => {
    state.identity.mockReset().mockResolvedValue("guest:11111111-1111-4111-8111-111111111111");
    state.allow.mockReset().mockResolvedValue(true);
    state.send.mockReset().mockResolvedValue({ error: null });
    state.verify.mockReset().mockResolvedValue({ data: { user: { phone: "+66812345678", phone_confirmed_at: "2026-10-25T00:00:00Z" } }, error: null });
    state.rpc.mockReset().mockResolvedValue({ error: null });
  });

  it("rejects cross-origin requests and missing merge consent", async () => {
    const crossOrigin = await POST(request({ action: "send", slug: "mali-hair", phone: "0812345678", consent: true }, "https://evil.test"));
    const noConsent = await POST(request({ action: "send", slug: "mali-hair", phone: "0812345678", consent: false }));
    expect(crossOrigin.status).toBe(403);
    expect(noConsent.status).toBe(400);
    expect(state.send).not.toHaveBeenCalled();
  });

  it("sends an OTP only after rate limiting and explicit consent", async () => {
    const response = await POST(request({ action: "send", slug: "mali-hair", phone: "0812345678", consent: true }));
    expect(response.status).toBe(200);
    expect(state.allow).toHaveBeenCalledWith("phone-otp-send-ip");
    expect(state.allow).toHaveBeenCalledWith("phone-otp-send-phone", "hash:+66812345678");
    expect(state.send).toHaveBeenCalledWith({ phone: "+66812345678", options: { shouldCreateUser: true } });
  });

  it("fails closed when the OTP rate limit is exhausted", async () => {
    state.allow.mockResolvedValue(false);
    const response = await POST(request({ action: "send", slug: "mali-hair", phone: "0812345678", consent: true }));
    expect(response.status).toBe(429);
    expect(state.send).not.toHaveBeenCalled();
  });

  it("links the current guest or LINE identity only after Supabase verifies the SMS code", async () => {
    const response = await POST(request({ action: "verify", slug: "mali-hair", phone: "0812345678", code: "123456", consent: true }));
    expect(response.status).toBe(200);
    expect(state.verify).toHaveBeenCalledWith({ phone: "+66812345678", token: "123456", type: "sms" });
    expect(state.rpc).toHaveBeenCalledWith("link_customer_phone", {
      p_shop: "shop-1",
      p_identity: "guest:11111111-1111-4111-8111-111111111111",
      p_phone: "+66812345678",
      p_consent_version: "customer-phone-link-2026-10-25",
    });
  });

  it("does not link or report success when the OTP is unverified", async () => {
    state.verify.mockResolvedValue({ data: { user: { phone_confirmed_at: null } }, error: null });
    const response = await POST(request({ action: "verify", slug: "mali-hair", phone: "0812345678", code: "000000", consent: true }));
    expect(response.status).toBe(400);
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("does not link if the verified Auth user does not match the submitted number", async () => {
    state.verify.mockResolvedValue({ data: { user: { phone: "+14155552671", phone_confirmed_at: "2026-10-25T00:00:00Z" } }, error: null });
    const response = await POST(request({ action: "verify", slug: "mali-hair", phone: "0812345678", code: "123456", consent: true }));
    expect(response.status).toBe(400);
    expect(state.rpc).not.toHaveBeenCalled();
  });
});
