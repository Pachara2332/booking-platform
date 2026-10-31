import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  getShopAccess: vi.fn(),
  signedUrl: vi.fn(),
  sessionSignedUrl: vi.fn(),
  paymentPath: "shop-id/payment-id/1.jpg" as string | null,
}));

vi.mock("@/lib/auth", () => ({ getShopAccess: state.getShopAccess }));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: () => ({ storage: { from: () => ({ createSignedUrl: state.signedUrl }) } }),
}));

import { slipUrl } from "./actions";

function access(role: string) {
  return {
    role,
    shop: { id: "shop-id" },
    supabase: {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: state.paymentPath ? { slip_path: state.paymentPath } : null }) }),
          }),
        }),
      }),
      storage: { from: () => ({ createSignedUrl: state.sessionSignedUrl }) },
    },
  };
}

describe("slipUrl", () => {
  beforeEach(() => {
    state.paymentPath = "shop-id/payment-id/1.jpg";
    state.getShopAccess.mockReset().mockResolvedValue(access("platform_admin"));
    state.signedUrl.mockReset().mockResolvedValue({ data: { signedUrl: "https://storage.example/slip" }, error: null });
    state.sessionSignedUrl.mockReset().mockResolvedValue({ data: { signedUrl: "https://storage.example/shop-slip" }, error: null });
  });

  it("lets a platform admin open a slip only after the shop-scoped payment lookup", async () => {
    await expect(slipUrl("shop-slug", "11111111-1111-4111-8111-111111111111")).resolves.toEqual({
      ok: true,
      url: "https://storage.example/slip",
    });
    expect(state.signedUrl).toHaveBeenCalledWith("shop-id/payment-id/1.jpg", 300);
    expect(state.sessionSignedUrl).not.toHaveBeenCalled();
  });

  it("keeps shop-member slip reads under the session storage policy", async () => {
    state.getShopAccess.mockResolvedValueOnce(access("owner"));

    await expect(slipUrl("shop-slug", "11111111-1111-4111-8111-111111111111")).resolves.toEqual({
      ok: true,
      url: "https://storage.example/shop-slip",
    });
    expect(state.signedUrl).not.toHaveBeenCalled();
    expect(state.sessionSignedUrl).toHaveBeenCalledWith("shop-id/payment-id/1.jpg", 300);
  });

  it("does not sign a slip URL when the payment is outside the shop", async () => {
    state.paymentPath = null;

    await expect(slipUrl("shop-slug", "11111111-1111-4111-8111-111111111111")).resolves.toEqual({
      ok: false,
      message: "ไม่มีรูปสลิป",
    });
    expect(state.signedUrl).not.toHaveBeenCalled();
    expect(state.sessionSignedUrl).not.toHaveBeenCalled();
  });

  it("does not let kitchen accounts open slips", async () => {
    state.getShopAccess.mockResolvedValueOnce({
      role: "kitchen",
      shop: { id: "shop-id" },
      supabase: {},
    });

    await expect(slipUrl("shop-slug", "11111111-1111-4111-8111-111111111111")).resolves.toEqual({
      ok: false,
      message: "ไม่มีสิทธิ์",
    });
    expect(state.signedUrl).not.toHaveBeenCalled();
    expect(state.sessionSignedUrl).not.toHaveBeenCalled();
  });
});
