import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  deleteError: { code: "23503" },
  updateError: null as { code: string } | null,
  update: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  getShopAccess: async () => ({
    role: "owner",
    shop: { id: "shop-1", slug: "sample-shop" },
    supabase: {
      from: () => ({
        delete: () => ({ eq: () => ({ eq: async () => ({ error: state.deleteError }) }) }),
        update: (values: unknown) => {
          state.update(values);
          return { eq: () => ({ eq: async () => ({ error: state.updateError }) }) };
        },
      }),
    },
  }),
}));
vi.mock("@/lib/shop-access", () => ({ canManageShop: () => true }));

import { deleteService } from "./actions";

describe("deleteService", () => {
  beforeEach(() => {
    state.deleteError = { code: "23503" };
    state.updateError = null;
    state.update.mockReset();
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
