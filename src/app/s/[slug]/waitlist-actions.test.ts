import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ rpc: vi.fn(), upsertCustomer: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: vi.fn(), delete: vi.fn(), get: vi.fn() }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ allow: async () => true, RATE_LIMITED: "rate limited" }));
vi.mock("@/lib/booking/reference-photo", () => ({ readReferencePhoto: vi.fn() }));
vi.mock("@/lib/customer", () => ({ GUEST_COOKIE: "guest", rememberContactCookie: (id: string) => `remember_contact_${id}`, findCustomer: async () => null, upsertCustomer: state.upsertCustomer }));
vi.mock("@/lib/shop-public", () => ({ addDays: vi.fn(), bookableDates: vi.fn(), getBookingCatalog: vi.fn(), localDate: vi.fn(), slotsFor: vi.fn(), getPublicShop: async () => ({ id: "shop-1", slug: "nr", type: "event", deposits_enabled: true }) }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: () => ({ rpc: state.rpc }) }));

import { joinWaitlist, previewDiscount } from "./actions";

const EVENT = "6f1c3f7e-2a1b-4c3d-8e9f-0a1b2c3d4e5f";
const ZONE = "7f1c3f7e-2a1b-4c3d-8e9f-0a1b2c3d4e5f";
const input = (extra: Record<string, unknown> = {}) => ({ eventId: EVENT, zoneId: ZONE, partySize: 2, name: "ต้น", phone: "0812345678", consent: true, ...extra });

describe("joinWaitlist", () => {
  beforeEach(() => {
    state.rpc.mockReset().mockResolvedValue({ data: null, error: null });
    state.upsertCustomer.mockReset().mockResolvedValue("customer-1");
  });

  it("joins the waitlist for the customer through the RPC", async () => {
    expect(await joinWaitlist("nr", input())).toEqual({ ok: true, data: undefined });
    expect(state.rpc).toHaveBeenCalledWith("join_event_waitlist", { p_shop: "shop-1", p_customer: "customer-1", p_event: EVENT, p_zone: ZONE, p_party_size: 2 });
  });

  it("says when the zone has space again and validates input first", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: "P0022" } });
    expect(await joinWaitlist("nr", input())).toMatchObject({ ok: false, message: "โซนนี้เพิ่งมีที่ว่าง จองได้เลย" });
    state.rpc.mockReset();
    expect((await joinWaitlist("nr", input({ consent: false }))).ok).toBe(false);
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

describe("previewDiscount", () => {
  it("returns the discount for a valid code and a customer message otherwise", async () => {
    state.rpc.mockReset().mockReturnValue({ single: async () => ({ data: { base: 60000, discount: 12000 }, error: null }) });
    expect(await previewDiscount("nr", { eventId: EVENT, zoneId: ZONE, partySize: 2, code: " early20 " })).toEqual({ ok: true, data: { code: "EARLY20", discount: 12000 } });
    expect(state.rpc).toHaveBeenCalledWith("preview_event_discount", { p_shop: "shop-1", p_event: EVENT, p_zone: ZONE, p_party_size: 2, p_code: "EARLY20" });
    state.rpc.mockReturnValue({ single: async () => ({ data: null, error: { code: "P0024" } }) });
    expect(await previewDiscount("nr", { eventId: EVENT, zoneId: ZONE, partySize: 2, code: "ONCE" })).toEqual({ ok: false, message: "โค้ดส่วนลดถูกใช้ครบแล้ว" });
    expect((await previewDiscount("nr", { eventId: EVENT, zoneId: ZONE, partySize: 2, code: "x" })).ok).toBe(false);
  });
});
