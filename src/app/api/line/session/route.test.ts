import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const state = vi.hoisted(() => ({
  verify: vi.fn(),
  guest: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("@/lib/customer", () => ({ currentGuestId: state.guest, lineUserIdFor: (id: string) => `guest:${id}` }));
vi.mock("@/lib/line/id-token", () => ({ lineCookieName: (id: string) => `line_${id}`, verifyLineIdToken: state.verify }));
vi.mock("@/lib/rate-limit", () => ({ allow: async () => true }));
vi.mock("@/lib/shop-public", () => ({ getPublicShop: async () => ({ id: "11111111-1111-4111-8111-111111111111", slug: "mali-hair", liff_id: "1234567890-AbCdEfGh", liff_channel_id: "1234567890" }) }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: () => ({ rpc: state.rpc }) }));

import { POST } from "./route";

function request(origin: string, body: unknown) {
  return new NextRequest("http://localhost:3000/api/line/session", {
    method: "POST",
    headers: { origin, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("LINE session", () => {
  beforeEach(() => {
    state.verify.mockReset();
    state.guest.mockReset();
    state.rpc.mockReset();
    state.guest.mockResolvedValue(null);
    state.rpc.mockResolvedValue({ error: null });
  });

  it("rejects cross-origin requests without issuing a session", async () => {
    const response = await POST(request("https://attacker.example", { slug: "mali-hair", idToken: "token" }));
    expect(response.status).toBe(403);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("rejects an unverified token without issuing a session", async () => {
    state.verify.mockResolvedValue(null);
    const response = await POST(request("http://localhost:3000", { slug: "mali-hair", idToken: "bad" }));
    expect(response.status).toBe(401);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("links the signed guest to the verified LINE user before issuing a session", async () => {
    state.verify.mockResolvedValue({ userId: "Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", expiresAt: Math.floor(Date.now() / 1000) + 600 });
    state.guest.mockResolvedValue("11111111-1111-4111-8111-111111111199");
    const response = await POST(request("http://localhost:3000", { slug: "mali-hair", idToken: "valid" }));
    expect(response.status).toBe(200);
    expect(state.rpc).toHaveBeenCalledWith("link_guest_customer", {
      p_shop: "11111111-1111-4111-8111-111111111111",
      p_guest_id: "guest:11111111-1111-4111-8111-111111111199",
      p_line_user_id: "Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    });
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");
    expect(response.headers.get("set-cookie")).toContain("Path=/");
    expect(await response.json()).toMatchObject({ changed: true });
  });

  it("does not request another reload when a refreshed token belongs to the same LINE user", async () => {
    state.verify.mockResolvedValue({ userId: "Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", expiresAt: Math.floor(Date.now() / 1000) + 600 });
    const input = request("http://localhost:3000", { slug: "mali-hair", idToken: "new-token" });
    input.cookies.set("line_11111111-1111-4111-8111-111111111111", "old-token");
    const response = await POST(input);
    expect(await response.json()).toMatchObject({ changed: false });
    expect(state.verify).toHaveBeenCalledTimes(2);
  });

  it("does not issue a session if guest migration fails", async () => {
    state.verify.mockResolvedValue({ userId: "Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", expiresAt: Math.floor(Date.now() / 1000) + 600 });
    state.guest.mockResolvedValue("11111111-1111-4111-8111-111111111199");
    state.rpc.mockResolvedValue({ error: { message: "database unavailable" } });
    const response = await POST(request("http://localhost:3000", { slug: "mali-hair", idToken: "valid" }));
    expect(response.status).toBe(500);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("does not issue a LINE session when guest and LINE histories have different verified phones", async () => {
    state.verify.mockResolvedValue({ userId: "Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", expiresAt: Math.floor(Date.now() / 1000) + 600 });
    state.guest.mockResolvedValue("11111111-1111-4111-8111-111111111199");
    state.rpc.mockResolvedValue({ error: { code: "P0001", message: "verified phone mismatch" } });
    const response = await POST(request("http://localhost:3000", { slug: "mali-hair", idToken: "valid" }));
    expect(response.status).toBe(409);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(await response.json()).toMatchObject({ error: "identity_conflict" });
  });
});
