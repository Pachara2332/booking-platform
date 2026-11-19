import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const state = vi.hoisted(() => ({ shop: vi.fn(), customer: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/customer", () => ({ findCustomer: state.customer }));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: () => ({ from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: state.shop }) }) }) }), rpc: state.rpc }),
}));

import { GET } from "./route";
import { verifyMessengerLink } from "@/lib/messenger/link-token";

const secret = "s".repeat(32);
const shopId = "11111111-1111-4111-8111-111111111111";
const customerId = "33333333-3333-4333-8333-333333333333";
const requestId = "55555555-5555-4555-8555-555555555555";
const params = { params: Promise.resolve({ slug: "mali-hair" }) };
const request = () => new NextRequest("https://example.test/api/messenger/link/mali-hair");

describe("Messenger opt-in link", () => {
  beforeEach(() => {
    vi.stubEnv("MESSENGER_LINK_SECRET", secret);
    state.shop.mockReset().mockResolvedValue({ data: { id: shopId, messenger_page_id: "100200300400" } });
    state.customer.mockReset().mockResolvedValue({ id: customerId });
    state.rpc.mockReset().mockResolvedValue({ data: requestId, error: null });
  });
  afterEach(() => vi.unstubAllEnvs());

  it("redirects the current customer to the shop page with a signed ref", async () => {
    const response = await GET(request(), params);
    expect(response.status).toBe(303);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const target = new URL(response.headers.get("location")!);
    expect(target.origin + target.pathname).toBe("https://m.me/100200300400");
    expect(verifyMessengerLink(secret, shopId, target.searchParams.get("ref"))).toBe(requestId);
    expect(target.searchParams.get("ref")).not.toContain(customerId);
    expect(state.rpc).toHaveBeenCalledWith("create_messenger_link_request", { p_shop: shopId, p_customer: customerId });
    expect(state.customer).toHaveBeenCalledWith(shopId);
  });

  it("sends people without a customer record, Messenger page or secret back to my bookings", async () => {
    state.customer.mockResolvedValue(null);
    expect((await GET(request(), params)).headers.get("location")).toBe("https://example.test/s/mali-hair/me");
    state.customer.mockResolvedValue({ id: customerId });
    state.shop.mockResolvedValue({ data: { id: shopId, messenger_page_id: null } });
    expect((await GET(request(), params)).headers.get("location")).toBe("https://example.test/s/mali-hair/me");
    state.shop.mockResolvedValue({ data: { id: shopId, messenger_page_id: "100200300400" } });
    vi.stubEnv("MESSENGER_LINK_SECRET", "");
    expect((await GET(request(), params)).headers.get("location")).toBe("https://example.test/s/mali-hair/me");
  });
});
