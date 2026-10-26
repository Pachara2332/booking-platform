import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  allow: vi.fn(),
  slotsFor: vi.fn(),
  shop: { id: "shop-1", type: "salon", timezone: "Asia/Bangkok", booking_days_ahead: 30 },
}));

vi.mock("@/lib/rate-limit", () => ({ allow: state.allow }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: vi.fn() }));
vi.mock("@/lib/customer", () => ({ findCustomer: vi.fn(), upsertCustomer: vi.fn() }));
vi.mock("@/lib/shop-public", () => ({
  addDays: () => "2030-01-31",
  getBookingCatalog: vi.fn(),
  getPublicShop: async () => state.shop,
  localDate: () => "2030-01-01",
  slotsFor: state.slotsFor,
}));

import { fetchSlots } from "./actions";

const SERVICE = "11111111-1111-4111-8111-111111111111";
const STAFF = "22222222-2222-4222-8222-222222222222";

describe("customer booking slot lookup", () => {
  beforeEach(() => {
    state.allow.mockReset().mockResolvedValue(true);
    state.slotsFor.mockReset().mockResolvedValue([]);
  });

  it("returns a ready empty result when the selected date has no slots", async () => {
    const result = await fetchSlots("sample-shop", SERVICE, STAFF, "2030-01-02");
    expect(result).toEqual({ status: "ready", slots: [] });
  });

  it("returns available slots as a ready result", async () => {
    state.slotsFor.mockResolvedValue(["2030-01-02T03:00:00.000Z"]);
    const result = await fetchSlots("sample-shop", SERVICE, STAFF, "2030-01-02");
    expect(result).toEqual({ status: "ready", slots: ["2030-01-02T03:00:00.000Z"] });
  });

  it("returns a distinct rate-limited result", async () => {
    state.allow.mockResolvedValue(false);
    const result = await fetchSlots("sample-shop", SERVICE, STAFF, "2030-01-02");
    expect(result).toEqual({ status: "rate_limited" });
  });

  it("preserves a rejected slot lookup for the client to recover from", async () => {
    state.slotsFor.mockRejectedValue(new Error("temporary lookup failure"));
    await expect(fetchSlots("sample-shop", SERVICE, STAFF, "2030-01-02")).rejects.toThrow("temporary lookup failure");
  });
});
