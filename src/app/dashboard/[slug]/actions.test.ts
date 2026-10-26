import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  getShopAccess: vi.fn(),
  slipProviderReady: vi.fn(),
  update: vi.fn(),
  eq: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getShopAccess: state.getShopAccess }));
vi.mock("@/lib/slip/provider", () => ({ slipProviderReady: state.slipProviderReady }));
vi.mock("@/lib/shop-image", () => ({ validateShopImage: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { updateShopInfo } from "./actions";

function shopForm(depositsEnabled: boolean) {
  const form = new FormData();
  const values: Record<string, string> = {
    slug: "mali-hair",
    name: "Mali Hair",
    address: "12 ถนนสุขุมวิท",
    phone: "0812345678",
    promptpayId: "0812345678",
    cancelBeforeHours: "2",
    holdMinutes: "15",
    slotStepMin: "30",
    bookingLeadMin: "30",
    bookingDaysAhead: "30",
    maxActivePerCustomer: "3",
    depositsEnabled: depositsEnabled ? "on" : "",
  };
  for (const [key, value] of Object.entries(values)) form.set(key, value);
  return form;
}

describe("updateShopInfo payment readiness", () => {
  beforeEach(() => {
    state.getShopAccess.mockReset().mockResolvedValue({
      role: "owner",
      shop: { id: "shop-id", slug: "mali-hair", deposits_enabled: false },
      supabase: { from: () => ({ update: state.update }) },
    });
    state.slipProviderReady.mockReset().mockResolvedValue(false);
    state.update.mockReset().mockReturnValue({ eq: state.eq });
    state.eq.mockReset().mockResolvedValue({ error: null });
  });

  it("does not enable deposits when slip verification is not ready", async () => {
    const result = await updateShopInfo({}, shopForm(true));

    expect(result.message).toContain("EasySlip");
    expect(state.slipProviderReady).toHaveBeenCalledWith("shop-id");
    expect(state.update).not.toHaveBeenCalled();
  });

  it("allows disabling deposits without a slip provider", async () => {
    state.getShopAccess.mockResolvedValueOnce({
      role: "owner",
      shop: { id: "shop-id", slug: "mali-hair", deposits_enabled: true },
      supabase: { from: () => ({ update: state.update }) },
    });
    const result = await updateShopInfo({}, shopForm(false));

    expect(result).toMatchObject({ ok: true });
    expect(state.slipProviderReady).not.toHaveBeenCalled();
    expect(state.update).toHaveBeenCalledWith(expect.objectContaining({ deposits_enabled: false }));
  });

  it("does not block other shop updates when deposits are already enabled", async () => {
    state.getShopAccess.mockResolvedValueOnce({
      role: "owner",
      shop: { id: "shop-id", slug: "mali-hair", deposits_enabled: true },
      supabase: { from: () => ({ update: state.update }) },
    });
    const result = await updateShopInfo({}, shopForm(true));

    expect(result).toMatchObject({ ok: true });
    expect(state.slipProviderReady).not.toHaveBeenCalled();
    expect(state.update).toHaveBeenCalledWith(expect.objectContaining({ deposits_enabled: true }));
  });
});
