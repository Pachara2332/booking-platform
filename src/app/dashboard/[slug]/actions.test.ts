import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  getShopAccess: vi.fn(),
  deleteError: { code: "23503" } as { code: string } | null,
  updateError: null as { code: string } | null,
  update: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
  photoPath: null as string | null,
}));

vi.mock("@/lib/auth", () => ({ getShopAccess: state.getShopAccess }));
vi.mock("@/lib/shop-image", () => ({ validateShopImage: vi.fn() }));
vi.mock("@/lib/shop-access", () => ({ canManageShop: () => true, isAppointmentShop: (type: string) => type === "salon" || type === "barber" }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { deleteService, removeShopPaymentQr, saveOwnerBarberServices, updateShopInfo, uploadShopPaymentQr } from "./actions";
import { validateShopImage } from "@/lib/shop-image";

function supabase() {
  return {
    from: (table: string) => ({
      delete: () => ({ eq: () => ({ eq: async () => ({ error: state.deleteError }) }) }),
      select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { photo_path: state.photoPath }, error: null }) }) }) }),
      update: (values: unknown) => {
        state.update(values);
        return {
          eq: () => table === "services"
            ? { eq: async () => ({ error: state.updateError }) }
            : Promise.resolve({ error: null }),
        };
      },
    }),
    storage: {
      from: (bucket: string) => ({
        upload: (path: string, file: File, options: unknown) => state.upload(bucket, path, file, options),
        remove: (paths: string[]) => state.remove(bucket, paths),
      }),
    },
  };
}

function shopForm(depositsEnabled: boolean, promptpayId = "0812345678") {
  const form = new FormData();
  const values: Record<string, string> = {
    slug: "mali-hair",
    name: "Mali Hair",
    address: "12 ถนนสุขุมวิท",
    phone: "0812345678",
    promptpayId,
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
      shop: { id: "shop-id", slug: "mali-hair", deposits_enabled: false, payment_qr_path: null },
      supabase: supabase(),
    });
    state.update.mockReset();
    state.upload.mockReset().mockResolvedValue({ error: null });
    state.remove.mockReset().mockResolvedValue({ error: null });
  });

  it("does not enable deposits without a PromptPay number or uploaded shop QR", async () => {
    const result = await updateShopInfo({}, shopForm(true, ""));

    expect(result.errors?.promptpayId).toContain("อัปโหลด QR");
    expect(state.update).not.toHaveBeenCalled();
  });

  it("allows deposits when the shop has uploaded its own payment QR", async () => {
    state.getShopAccess.mockResolvedValueOnce({
      role: "owner",
      shop: { id: "shop-id", slug: "mali-hair", deposits_enabled: false, payment_qr_path: "shop-id/qr.png" },
      supabase: supabase(),
    });
    const result = await updateShopInfo({}, shopForm(true, ""));

    expect(result).toMatchObject({ ok: true });
    expect(state.update).toHaveBeenCalledWith(expect.objectContaining({ deposits_enabled: true, promptpay_id: null }));
  });

  it("allows disabling deposits without a payment QR", async () => {
    state.getShopAccess.mockResolvedValueOnce({
      role: "owner",
      shop: { id: "shop-id", slug: "mali-hair", deposits_enabled: true, payment_qr_path: null },
      supabase: supabase(),
    });
    const result = await updateShopInfo({}, shopForm(false));

    expect(result).toMatchObject({ ok: true });
    expect(state.update).toHaveBeenCalledWith(expect.objectContaining({ deposits_enabled: false }));
  });

  it("does not block other shop updates when deposits are already enabled", async () => {
    state.getShopAccess.mockResolvedValueOnce({
      role: "owner",
      shop: { id: "shop-id", slug: "mali-hair", deposits_enabled: true, payment_qr_path: null },
      supabase: supabase(),
    });
    const result = await updateShopInfo({}, shopForm(true));

    expect(result).toMatchObject({ ok: true });
    expect(state.update).toHaveBeenCalledWith(expect.objectContaining({ deposits_enabled: true }));
  });
});

describe("shop payment QR settings", () => {
  beforeEach(() => {
    state.getShopAccess.mockReset().mockResolvedValue({
      role: "owner",
      shop: { id: "shop-id", slug: "mali-hair", deposits_enabled: false, promptpay_id: null, payment_qr_path: "shop-id/old.png" },
      supabase: supabase(),
    });
    state.update.mockReset();
    state.upload.mockReset().mockResolvedValue({ error: null });
    state.remove.mockReset().mockResolvedValue({ error: null });
  });

  it("replaces the public receiving QR with a shop-scoped upload", async () => {
    const file = new File([new Uint8Array([0xff, 0xd8, 0xff])], "payment.jpg", { type: "image/jpeg" });
    vi.mocked(validateShopImage).mockResolvedValue({ file });
    const form = new FormData();
    form.set("slug", "mali-hair");
    form.set("paymentQr", file);

    const result = await uploadShopPaymentQr({}, form);

    expect(result).toMatchObject({ ok: true });
    expect(state.upload).toHaveBeenCalledWith("shop-payment-qrs", expect.stringMatching(/^shop-id\/[\da-f-]+\.jpg$/), file, expect.any(Object));
    expect(state.update).toHaveBeenCalledWith(expect.objectContaining({ payment_qr_path: expect.stringMatching(/^shop-id\/[\da-f-]+\.jpg$/) }));
    expect(state.remove).toHaveBeenCalledWith("shop-payment-qrs", ["shop-id/old.png"]);
  });

  it("keeps the only payment QR while deposits are enabled", async () => {
    state.getShopAccess.mockResolvedValueOnce({
      role: "owner",
      shop: { id: "shop-id", slug: "mali-hair", deposits_enabled: true, promptpay_id: null, payment_qr_path: "shop-id/only.png" },
      supabase: supabase(),
    });
    const form = new FormData();
    form.set("slug", "mali-hair");

    const result = await removeShopPaymentQr({}, form);

    expect(result.message).toContain("ปิดรับชำระ");
    expect(state.update).not.toHaveBeenCalled();
    expect(state.remove).not.toHaveBeenCalled();
  });
});

describe("deleteService", () => {
  beforeEach(() => {
    state.deleteError = { code: "23503" };
    state.updateError = null;
    state.photoPath = null;
    state.update.mockReset();
    state.remove.mockReset().mockResolvedValue({ error: null });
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

  it("deletes the service photo when the service itself is deleted", async () => {
    state.deleteError = null;
    state.photoPath = "shop-1/cut.webp";
    const formData = new FormData();
    formData.set("slug", "sample-shop");
    formData.set("id", "11111111-1111-4111-8111-111111111111");

    const result = await deleteService({}, formData);

    expect(state.remove).toHaveBeenCalledWith("item-photos", ["shop-1/cut.webp"]);
    expect(result).toEqual({ ok: true, message: "ลบบริการแล้ว" });
  });

  it("keeps the photo when the service is only archived", async () => {
    state.photoPath = "shop-1/cut.webp";
    const formData = new FormData();
    formData.set("slug", "sample-shop");
    formData.set("id", "11111111-1111-4111-8111-111111111111");

    await deleteService({}, formData);

    expect(state.remove).not.toHaveBeenCalled();
  });
});

describe("saveOwnerBarberServices", () => {
  it("requires at least one service before creating an owner barber profile", async () => {
    const from = vi.fn();
    state.getShopAccess.mockResolvedValueOnce({
      role: "owner",
      shop: { id: "shop-1", slug: "sample-shop", type: "barber" },
      supabase: { from },
    });
    const formData = new FormData();
    formData.set("slug", "sample-shop");
    formData.set("name", "เจ้าของร้าน");
    formData.set("active", "true");

    const result = await saveOwnerBarberServices({}, formData);

    expect(result.message).toContain("อย่างน้อยหนึ่งรายการ");
    expect(from).not.toHaveBeenCalled();
  });
});
