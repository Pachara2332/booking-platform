import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  getShopAccess: vi.fn(),
  slipProviderReady: vi.fn(),
  deleteError: { code: "23503" } as { code: string } | null,
  updateError: null as { code: string } | null,
  update: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getShopAccess: state.getShopAccess }));
vi.mock("@/lib/slip/provider", () => ({ slipProviderReady: state.slipProviderReady }));
vi.mock("@/lib/shop-image", () => ({ validateShopImage: vi.fn() }));
vi.mock("@/lib/shop-access", () => ({ canManageShop: () => true }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { deleteService, updateShopInfo } from "./actions";

function supabase() {
  return {
    from: (table: string) => ({
      delete: () => ({ eq: () => ({ eq: async () => ({ error: state.deleteError }) }) }),
      update: (values: unknown) => {
        state.update(values);
        return {
          eq: () => table === "services"
            ? { eq: async () => ({ error: state.updateError }) }
            : Promise.resolve({ error: null }),
        };
      },
    }),
  };
}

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
      supabase: supabase(),
    });
    state.slipProviderReady.mockReset().mockResolvedValue(false);
    state.update.mockReset();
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
      supabase: supabase(),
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
      supabase: supabase(),
    });
    const result = await updateShopInfo({}, shopForm(true));

    expect(result).toMatchObject({ ok: true });
    expect(state.slipProviderReady).not.toHaveBeenCalled();
    expect(state.update).toHaveBeenCalledWith(expect.objectContaining({ deposits_enabled: true }));
  });
});

describe("deleteService", () => {
  beforeEach(() => {
    state.deleteError = { code: "23503" };
    state.updateError = null;
    state.update.mockReset();
    state.getShopAccess.mockReset().mockResolvedValue({
      role: "owner",
      shop: { id: "shop-1", slug: "sample-shop" },
      supabase: supabase(),
    });
  });

  it("removes a service from booking while preserving its historical record", async () => {
    const formData = new FormData();
    formData.set("slug", "sample-shop");
    formData.set("id", "11111111-1111-4111-8111-111111111111");

    const result = await deleteService({}, formData);

    expect(state.update).toHaveBeenCalledWith({ active: false });
    expect(result).toEqual({ ok: true, message: "นำบริการออกจากรายการจองแล้ว โดยเก็บประวัติการนัดเดิมไว้" });
  });
});
