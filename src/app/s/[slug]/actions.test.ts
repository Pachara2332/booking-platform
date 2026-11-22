import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  allow: vi.fn(),
  slotsFor: vi.fn(),
  bookableDates: vi.fn(),
  getBookingCatalog: vi.fn(),
  shop: { id: "shop-1", type: "salon", timezone: "Asia/Bangkok", booking_days_ahead: 30 },
}));

vi.mock("@/lib/rate-limit", () => ({ allow: state.allow }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: vi.fn() }));
vi.mock("@/lib/customer", () => ({ findCustomer: vi.fn(), upsertCustomer: vi.fn() }));
vi.mock("@/lib/shop-public", () => ({
  addDays: () => "2030-01-31",
  bookableDates: state.bookableDates,
  getBookingCatalog: state.getBookingCatalog,
  getPublicShop: async () => state.shop,
  localDate: () => "2030-01-01",
  slotsFor: state.slotsFor,
}));

import { book, fetchSlots, findNextSlot } from "./actions";

const SERVICE = "11111111-1111-4111-8111-111111111111";
const STAFF = "22222222-2222-4222-8222-222222222222";

describe("customer booking slot lookup", () => {
  beforeEach(() => {
    state.allow.mockReset().mockResolvedValue(true);
    state.slotsFor.mockReset().mockResolvedValue([]);
    state.bookableDates.mockReset().mockResolvedValue([]);
    state.getBookingCatalog.mockReset().mockResolvedValue({ staff: [] });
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

  it("finds the first slot on the nearest open date from the selected date", async () => {
    state.bookableDates.mockResolvedValue([
      { date: "2030-01-01", open: true },
      { date: "2030-01-02", open: true },
      { date: "2030-01-03", open: true },
    ]);
    state.slotsFor.mockImplementation(async (_shop, _service, _staff, date) => date === "2030-01-03" ? ["2030-01-03T03:00:00.000Z"] : []);

    const result = await findNextSlot("sample-shop", SERVICE, STAFF, "2030-01-02");

    expect(result).toEqual({ status: "found", date: "2030-01-03", startsAt: "2030-01-03T03:00:00.000Z" });
    expect(state.slotsFor).toHaveBeenCalledTimes(2);
    expect(state.allow).toHaveBeenCalledTimes(1);
  });

  it("finds the earliest slot across eligible staff when any staff is selected", async () => {
    state.bookableDates.mockResolvedValue([{ date: "2030-01-02", open: true }]);
    state.getBookingCatalog.mockResolvedValue({ staff: [
      { id: STAFF, serviceIds: [SERVICE] },
      { id: "33333333-3333-4333-8333-333333333333", serviceIds: [SERVICE] },
      { id: "44444444-4444-4444-8444-444444444444", serviceIds: ["55555555-5555-4555-8555-555555555555"] },
    ] });
    state.slotsFor.mockImplementation(async (_shop, _service, staffId) => staffId === STAFF ? ["2030-01-02T04:00:00.000Z"] : ["2030-01-02T03:00:00.000Z"]);

    const result = await findNextSlot("sample-shop", SERVICE, "any", "2030-01-02");

    expect(result).toEqual({ status: "found", date: "2030-01-02", startsAt: "2030-01-02T03:00:00.000Z" });
    expect(state.slotsFor).toHaveBeenCalledTimes(2);
  });

  it("loads eligible staff once when searching multiple days", async () => {
    state.bookableDates.mockResolvedValue([
      { date: "2030-01-02", open: true },
      { date: "2030-01-03", open: true },
    ]);
    state.getBookingCatalog.mockResolvedValue({ staff: [{ id: STAFF, serviceIds: [SERVICE] }] });
    state.slotsFor.mockImplementation(async (_shop, _service, _staff, date) => date === "2030-01-03" ? ["2030-01-03T03:00:00.000Z"] : []);

    expect(await findNextSlot("sample-shop", SERVICE, "any", "2030-01-02")).toEqual({ status: "found", date: "2030-01-03", startsAt: "2030-01-03T03:00:00.000Z" });
    expect(state.getBookingCatalog).toHaveBeenCalledTimes(1);
    expect(state.slotsFor).toHaveBeenCalledTimes(2);
  });

  it("skips closed dates and returns unavailable when no open date has a slot", async () => {
    state.bookableDates.mockResolvedValue([
      { date: "2030-01-02", open: false },
      { date: "2030-01-03", open: true },
    ]);

    const result = await findNextSlot("sample-shop", SERVICE, STAFF, "2030-01-02");

    expect(result).toEqual({ status: "unavailable" });
    expect(state.slotsFor).toHaveBeenCalledTimes(1);
    expect(state.slotsFor).toHaveBeenCalledWith(state.shop, SERVICE, STAFF, "2030-01-03", undefined);
  });

  it("applies the slot lookup rate limit once for a multi-date search", async () => {
    state.allow.mockResolvedValue(false);

    const result = await findNextSlot("sample-shop", SERVICE, STAFF, "2030-01-02");

    expect(result).toEqual({ status: "rate_limited" });
    expect(state.bookableDates).not.toHaveBeenCalled();
  });

  it.each(["2030-02-31", "2030-99-99"])("rejects invalid calendar date %s before searching", async (date) => {
    const result = await findNextSlot("sample-shop", SERVICE, STAFF, date);

    expect(result).toEqual({ status: "unavailable" });
    expect(state.allow).not.toHaveBeenCalled();
  });
});

describe("clinic booking details", () => {
  it("rejects direct customer requests and photos before creating a customer", async () => {
    state.shop.type = "clinic";
    const note = new FormData();
    note.set("customerRequest", "medical note");
    expect(await book("sample-shop", note)).toEqual({ ok: false, message: "คลินิกไม่รับข้อความหรือรูปแนบในการจอง" });
    const photo = new FormData();
    photo.set("referencePhoto", new File(["photo"], "photo.jpg", { type: "image/jpeg" }));
    expect(await book("sample-shop", photo)).toEqual({ ok: false, message: "คลินิกไม่รับข้อความหรือรูปแนบในการจอง" });
    state.shop.type = "salon";
  });
});
