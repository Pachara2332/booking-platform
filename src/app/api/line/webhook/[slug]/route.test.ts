import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const state = vi.hoisted(() => ({ shop: vi.fn(), rpc: vi.fn() }));

vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: () => ({
    from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: state.shop }) }) }) }),
    rpc: state.rpc,
  }),
}));

import { POST } from "./route";

const secret = "channel-secret-for-test";
const shopId = "11111111-1111-4111-8111-111111111111";
const userId = "Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

function request(body: string, signature?: string) {
  return new NextRequest("https://example.test/api/line/webhook/mali-hair", {
    method: "POST",
    headers: signature ? { "x-line-signature": signature } : {},
    body,
  });
}

function sign(body: string) {
  return createHmac("sha256", secret).update(body).digest("base64");
}

describe("LINE webhook route", () => {
  beforeEach(() => {
    state.shop.mockReset().mockResolvedValue({ data: { id: shopId } });
    state.rpc.mockReset().mockResolvedValue({ data: secret, error: null });
  });

  it("rejects unsigned requests before processing events", async () => {
    const response = await POST(request(JSON.stringify({ events: [] })), { params: Promise.resolve({ slug: "mali-hair" }) });
    expect(response.status).toBe(401);
    expect(state.rpc).not.toHaveBeenCalledWith("process_line_webhook_event", expect.anything());
  });

  it("verifies the raw body and passes supported text messages to the inbox RPC", async () => {
    const body = JSON.stringify({ events: [{ type: "message", webhookEventId: "event-1", source: { userId }, message: { type: "text", text: "สวัสดี" } }] });
    const response = await POST(request(body, sign(body)), { params: Promise.resolve({ slug: "mali-hair" }) });
    expect(response.status).toBe(200);
    expect(state.rpc).toHaveBeenCalledWith("process_line_webhook_event", {
      p_shop: shopId,
      p_user_id: userId,
      p_event_id: "event-1",
      p_event_type: "message",
      p_body: "สวัสดี",
    });
  });
});
