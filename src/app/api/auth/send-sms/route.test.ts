import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";

const key = Buffer.from("hook-secret-for-tests-0123456789").toString("base64");
const fetchMock = vi.fn();

function request(body: string, options: { id?: string; timestamp?: number; signature?: string } = {}) {
  const id = options.id ?? "msg_1";
  const timestamp = String(options.timestamp ?? Math.floor(Date.now() / 1000));
  const signature = options.signature ?? `v1,${createHmac("sha256", Buffer.from(key, "base64")).update(`${id}.${timestamp}.${body}`).digest("base64")}`;
  return new NextRequest("https://example.test/api/auth/send-sms", {
    method: "POST",
    headers: { "webhook-id": id, "webhook-timestamp": timestamp, "webhook-signature": signature, "content-type": "application/json" },
    body,
  });
}

const payload = (phone = "66812345678", otp = "123456") => JSON.stringify({ user: { id: "user-1", phone }, sms: { otp } });

describe("Supabase send SMS hook", () => {
  beforeEach(() => {
    process.env.SEND_SMS_HOOK_SECRET = `v1,whsec_${key}`;
    process.env.THAIBULKSMS_API_KEY = "api-key";
    process.env.THAIBULKSMS_API_SECRET = "api-secret";
    process.env.THAIBULKSMS_SENDER = "QueueDesk";
    fetchMock.mockReset().mockResolvedValue(new Response(JSON.stringify({ phone_number_list: [{ number: "66812345678" }], bad_phone_number_list: [] }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends the OTP to ThaiBulkSMS with basic auth and the registered sender", async () => {
    const response = await POST(request(payload()));
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api-v2.thaibulksms.com/sms");
    expect(init.headers.Authorization).toBe(`Basic ${Buffer.from("api-key:api-secret").toString("base64")}`);
    const body = init.body as URLSearchParams;
    expect(body.get("msisdn")).toBe("+66812345678");
    expect(body.get("sender")).toBe("QueueDesk");
    expect(body.get("message")).toContain("123456");
  });

  it("rejects a forged, tampered, or stale signature without sending", async () => {
    expect((await POST(request(payload(), { signature: "v1,AAAA" }))).status).toBe(401);
    const signed = request(payload());
    const tampered = new NextRequest(signed.url, { method: "POST", headers: signed.headers, body: payload("66899999999") });
    expect((await POST(tampered)).status).toBe(401);
    expect((await POST(request(payload(), { timestamp: Math.floor(Date.now() / 1000) - 600 }))).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses non-Thai mobile numbers and malformed OTP payloads", async () => {
    expect((await POST(request(payload("14155550100")))).status).toBe(400);
    expect((await POST(request(payload("6621234567")))).status).toBe(400);
    expect((await POST(request(payload("66812345678", "12ab56")))).status).toBe(400);
    expect((await POST(request(JSON.stringify({})))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports a provider failure so Supabase does not treat the OTP as sent", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 401 }));
    expect((await POST(request(payload()))).status).toBe(502);
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ bad_phone_number_list: [{ number: "66812345678" }] }), { status: 201 }));
    expect((await POST(request(payload()))).status).toBe(502);
    fetchMock.mockRejectedValue(new Error("network"));
    expect((await POST(request(payload()))).status).toBe(502);
  });

  it("fails closed when the hook or provider is not configured", async () => {
    delete process.env.THAIBULKSMS_SENDER;
    expect((await POST(request(payload()))).status).toBe(500);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
