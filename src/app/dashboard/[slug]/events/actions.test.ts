import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  getShopAccess: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  upload: vi.fn(),
  zoneError: null as { code: string; details?: string } | null,
  rpc: vi.fn(),
  deleteError: null as { code: string } | null,
  poster: {} as { file?: File; error?: string },
}));

vi.mock("@/lib/auth", () => ({ getShopAccess: state.getShopAccess }));
vi.mock("@/lib/shop-access", () => ({ canManageShop: (role: string) => role === "owner" }));
vi.mock("@/lib/shop-image", () => ({ validateShopImage: async () => state.poster }));
vi.mock("@/lib/shop-public", () => ({
  addDays: (date: string, n: number) => {
    const d = new Date(`${date}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { addEventWalkIn, cancelEvent, checkInReservation, moveReservation, saveDiscountCode, setDiscountActive, deleteZone, saveEvent, saveZone, setReservationStatus, setReservationTable } from "./actions";

const SHOP = { id: "s1", slug: "match-day", type: "event", timezone: "Asia/Bangkok", deposits_enabled: false };
const ID = "6f1c3f7e-2a1b-4c3d-8e9f-0a1b2c3d4e5f";

function access(role = "owner", shop: Partial<typeof SHOP> = {}) {
  const chain = (result: unknown) => ({ eq: () => chain(result), then: (resolve: (value: unknown) => void) => resolve(result), maybeSingle: async () => ({ data: { poster_path: "s1/old.jpg" } }) });
  return {
    role,
    shop: { ...SHOP, ...shop },
    supabase: {
      from: (table: string) => ({
        insert: (row: unknown) => {
          state.insert(table, row);
          const result = { error: table === "event_zones" ? state.zoneError : null };
          return { ...result, then: (resolve: (value: unknown) => void) => resolve(result), select: () => ({ single: async () => ({ data: { id: "e1" }, error: null }) }) };
        },
        update: (row: unknown) => (state.update(table, row), chain({ error: table === "event_zones" ? state.zoneError : null, count: 1 })),
        delete: () => chain(table === "event_zones" ? { error: state.deleteError, count: state.deleteError ? null : 1 } : { error: null }),
        select: () => chain({ data: null }),
      }),
      rpc: state.rpc,
      storage: { from: () => ({ upload: async (path: string) => (state.upload(path), { error: null }), remove: async (paths: string[]) => (state.remove(paths), { error: null }) }) },
    },
  };
}

function form(values: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries({ slug: "match-day", title: "แมตช์แดงเดือด", description: "", date: "2099-11-22", startTime: "23:30", doorsOpen: "19:00", zoneName: "หน้าจอใหญ่", tableCount: "40", maxPartySize: "6", deposit: "0", active: "on", ...values })) f.set(k, v);
  return f;
}

beforeEach(() => {
  for (const fn of [state.insert, state.update, state.remove, state.upload, state.rpc]) fn.mockReset();
  state.zoneError = null;
  state.deleteError = null;
  state.poster = {};
  state.getShopAccess.mockResolvedValue(access());
});

describe("saveEvent", () => {
  it("stores kickoff and doors open in the shop time zone with the first zone", async () => {
    expect(await saveEvent({}, form({ venueName: "NINETY 9 GARDEN นครปฐม", venueMapUrl: "https://maps.app.goo.gl/abc" }))).toMatchObject({ ok: true });
    expect(state.insert).toHaveBeenCalledWith("events", expect.objectContaining({ shop_id: "s1", starts_at: "2099-11-22T16:30:00.000Z", doors_open_at: "2099-11-22T12:00:00.000Z", description: null, venue_name: "NINETY 9 GARDEN นครปฐม", venue_address: null, venue_map_url: "https://maps.app.goo.gl/abc", active: true }));
    expect(state.insert).toHaveBeenCalledWith("event_zones", { shop_id: "s1", event_id: "e1", name: "หน้าจอใหญ่", kind: "table", table_count: 40, max_party_size: 6, deposit_satang: 0 });
  });

  it("puts doors open on the previous day when it is later than the start time", async () => {
    await saveEvent({}, form({ startTime: "01:00", doorsOpen: "20:00" }));
    expect(state.insert).toHaveBeenCalledWith("events", expect.objectContaining({ starts_at: "2099-11-21T18:00:00.000Z", doors_open_at: "2099-11-21T13:00:00.000Z" }));
  });

  it("allows no doors open time and rejects new events in the past", async () => {
    await saveEvent({}, form({ doorsOpen: "" }));
    expect(state.insert).toHaveBeenCalledWith("events", expect.objectContaining({ doors_open_at: null }));
    expect(await saveEvent({}, form({ date: "2020-01-01" }))).toMatchObject({ errors: { date: expect.any(String) } });
    expect(await saveEvent({}, form({ venueMapUrl: "javascript:alert(1)" }))).toMatchObject({ errors: { venueMapUrl: expect.any(String) } });
  });

  it("stores the booking window in the shop time zone and checks its order", async () => {
    await saveEvent({}, form({ bookingOpens: "2099-11-01T10:00", bookingCloses: "2099-11-22T20:00" }));
    expect(state.insert).toHaveBeenCalledWith("events", expect.objectContaining({ booking_opens_at: "2099-11-01T03:00:00.000Z", booking_closes_at: "2099-11-22T13:00:00.000Z" }));
    state.insert.mockReset();
    await saveEvent({}, form({}));
    expect(state.insert).toHaveBeenCalledWith("events", expect.objectContaining({ booking_opens_at: null, booking_closes_at: null }));
    expect(await saveEvent({}, form({ bookingCloses: "2099-11-23T00:00" }))).toMatchObject({ errors: { bookingCloses: expect.any(String) } });
    expect(await saveEvent({}, form({ bookingOpens: "2099-11-10T10:00", bookingCloses: "2099-11-10T10:00" }))).toMatchObject({ errors: { bookingCloses: expect.any(String) } });
    expect(await saveEvent({}, form({ bookingOpens: "tomorrow" }))).toMatchObject({ errors: { bookingOpens: expect.any(String) } });
  });

  it("needs deposits switched on before a zone can charge a deposit", async () => {
    expect(await saveEvent({}, form({ deposit: "500" }))).toMatchObject({ errors: { deposit: expect.any(String) } });
    state.getShopAccess.mockResolvedValue(access("owner", { deposits_enabled: true }));
    await saveEvent({}, form({ deposit: "500" }));
    expect(state.insert).toHaveBeenCalledWith("event_zones", expect.objectContaining({ deposit_satang: 50000 }));
  });

  it("uploads the poster and removes it again when the zone cannot be saved", async () => {
    state.poster = { file: new File([new Uint8Array([1])], "p.png", { type: "image/png" }) };
    state.zoneError = { code: "23514" };
    expect(await saveEvent({}, form({}))).toMatchObject({ message: expect.any(String) });
    expect(state.upload).toHaveBeenCalledWith(expect.stringMatching(/^s1\/[0-9a-f-]+\.png$/));
    expect(state.remove).toHaveBeenCalledWith([state.upload.mock.calls[0][0]]);
  });

  it("replaces the poster on edit and deletes the old file", async () => {
    state.poster = { file: new File([new Uint8Array([1])], "p.webp", { type: "image/webp" }) };
    expect(await saveEvent({}, form({ id: ID }))).toMatchObject({ ok: true });
    expect(state.update).toHaveBeenCalledWith("events", expect.objectContaining({ poster_path: expect.stringMatching(/\.webp$/) }));
    expect(state.remove).toHaveBeenCalledWith(["s1/old.jpg"]);
    expect(state.insert).not.toHaveBeenCalled();
  });

  it("refuses staff and non-event shops", async () => {
    state.getShopAccess.mockResolvedValue(access("staff"));
    expect(await saveEvent({}, form({}))).toMatchObject({ message: "ไม่มีสิทธิ์จัดการร้านนี้" });
    state.getShopAccess.mockResolvedValue(access("owner", { type: "food" }));
    expect(await saveEvent({}, form({}))).toMatchObject({ message: "ไม่มีสิทธิ์จัดการร้านนี้" });
    expect(state.insert).not.toHaveBeenCalled();
  });
});

describe("zones", () => {
  it("adds a zone to an event and explains why a booked zone cannot be deleted", async () => {
    const f = form({ eventId: ID, zoneName: "VIP", tableCount: "5", maxPartySize: "8" });
    expect(await saveZone({}, f)).toMatchObject({ ok: true });
    expect(state.insert).toHaveBeenCalledWith("event_zones", { shop_id: "s1", event_id: ID, name: "VIP", kind: "table", table_count: 5, max_party_size: 8, deposit_satang: 0, min_spend_satang: 0 });
    state.deleteError = { code: "23503" };
    const d = new FormData();
    d.set("slug", "match-day");
    d.set("id", ID);
    expect(await deleteZone({}, d)).toMatchObject({ message: expect.stringContaining("มีการจองแล้ว") });
  });
});

describe("ticket zones", () => {
  it("allows more seats than tables and checks the per booking total", async () => {
    expect(await saveZone({}, form({ eventId: ID, kind: "table", tableCount: "800" }))).toMatchObject({ errors: { tableCount: expect.any(String) } });
    expect(await saveZone({}, form({ eventId: ID, kind: "ticket", tableCount: "800", maxPartySize: "4" }))).toMatchObject({ ok: true });
    expect(state.insert).toHaveBeenLastCalledWith("event_zones", expect.objectContaining({ kind: "ticket", table_count: 800, max_party_size: 4 }));
    state.getShopAccess.mockResolvedValue(access("owner", { deposits_enabled: true }));
    expect(await saveZone({}, form({ eventId: ID, kind: "ticket", maxPartySize: "50", deposit: "30000" }))).toMatchObject({ errors: { deposit: expect.any(String) } });
  });

  it("explains why capacity or kind cannot change after booking", async () => {
    state.zoneError = { code: "P0018", details: "12" };
    expect(await saveZone({}, form({ eventId: ID, id: ID, kind: "ticket", tableCount: "5" }))).toEqual({ errors: { tableCount: "จองแล้ว 12 ที่นั่ง ลดจำนวนให้ต่ำกว่านี้ไม่ได้" } });
    state.zoneError = { code: "P0019" };
    expect(await saveZone({}, form({ eventId: ID, id: ID }))).toMatchObject({ errors: { kind: expect.stringContaining("เปลี่ยนประเภทไม่ได้") } });
    state.zoneError = { code: "P0007" };
    expect(await saveZone({}, form({ eventId: ID, id: ID }))).toEqual({ message: "งานนี้ยกเลิกแล้ว แก้ไขไม่ได้" });
  });
});

describe("cancelEvent", () => {
  it("needs the owner and the confirm checkbox before calling cancel_event", async () => {
    const f = (values: Record<string, string>) => {
      const d = new FormData();
      for (const [k, v] of Object.entries({ slug: "match-day", id: ID, ...values })) d.set(k, v);
      return d;
    };
    expect(await cancelEvent({}, f({}))).toMatchObject({ errors: { confirm: expect.any(String) } });
    expect(state.rpc).not.toHaveBeenCalled();
    state.rpc.mockResolvedValue({ data: 3, error: null });
    expect(await cancelEvent({}, f({ confirm: "on" }))).toMatchObject({ ok: true, message: expect.stringContaining("3 รายการ") });
    expect(state.rpc).toHaveBeenCalledWith("cancel_event", { p_event: ID });
    state.getShopAccess.mockResolvedValue(access("staff"));
    expect(await cancelEvent({}, f({ confirm: "on" }))).toMatchObject({ message: "ไม่มีสิทธิ์จัดการร้านนี้" });
    expect(state.rpc).toHaveBeenCalledTimes(1);
  });
});

describe("reservation updates", () => {
  it("accepts only known statuses and short table labels from non-kitchen members", async () => {
    state.getShopAccess.mockResolvedValue(access("staff"));
    expect(await setReservationStatus("match-day", ID, "arrived")).toEqual({ ok: true });
    expect(await setReservationStatus("match-day", ID, "deleted")).toMatchObject({ ok: false });
    expect(await setReservationTable("match-day", ID, " A5 ")).toEqual({ ok: true });
    expect(state.update).toHaveBeenLastCalledWith("event_reservations", { table_label: "A5" });
    await setReservationTable("match-day", ID, "");
    expect(state.update).toHaveBeenLastCalledWith("event_reservations", { table_label: null });
    expect(await setReservationTable("match-day", ID, "x".repeat(21))).toMatchObject({ ok: false });
    state.getShopAccess.mockResolvedValue(access("kitchen"));
    expect(await setReservationStatus("match-day", ID, "arrived")).toMatchObject({ ok: false });
  });
});

describe("door operations", () => {
  const ZONE = "7f1c3f7e-2a1b-4c3d-8e9f-0a1b2c3d4e5f";

  it("checks in part of a party through the RPC and explains overfull check-ins", async () => {
    state.rpc.mockResolvedValue({ data: null, error: null });
    expect(await checkInReservation("match-day", ID, 3)).toEqual({ ok: true });
    expect(state.rpc).toHaveBeenCalledWith("check_in_event_reservation", { p_reservation: ID, p_people: 3 });
    state.rpc.mockResolvedValue({ data: null, error: { code: "P0020" } });
    expect(await checkInReservation("match-day", ID, 3)).toMatchObject({ ok: false, message: expect.stringContaining("เกิน") });
    state.rpc.mockReset();
    for (const people of [0, 1.5, 51]) expect((await checkInReservation("match-day", ID, people)).ok).toBe(false);
    state.getShopAccess.mockResolvedValue(access("kitchen"));
    expect((await checkInReservation("match-day", ID, 1)).ok).toBe(false);
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("adds a walk-in with a normalized phone and maps zone full", async () => {
    state.rpc.mockResolvedValue({ data: null, error: null });
    expect(await addEventWalkIn("match-day", { eventId: ID, zoneId: ZONE, partySize: "4", name: " ต้น ", phone: "081-234-5678" })).toEqual({ ok: true });
    expect(state.rpc).toHaveBeenCalledWith("create_event_walk_in", { p_shop: "s1", p_event: ID, p_zone: ZONE, p_party_size: 4, p_name: "ต้น", p_phone: "+66812345678" });
    await addEventWalkIn("match-day", { eventId: ID, zoneId: ZONE, partySize: 2, name: "เอ", phone: "" });
    expect(state.rpc).toHaveBeenLastCalledWith("create_event_walk_in", expect.objectContaining({ p_phone: null }));
    state.rpc.mockResolvedValue({ data: null, error: { code: "P0017" } });
    expect(await addEventWalkIn("match-day", { eventId: ID, zoneId: ZONE, partySize: 2, name: "เอ" })).toEqual({ ok: false, message: "โซนนี้เต็มแล้ว" });
  });

  it("rejects bad walk-in input before calling the database", async () => {
    expect((await addEventWalkIn("match-day", { eventId: ID, zoneId: ZONE, partySize: 2, name: "  " })).ok).toBe(false);
    expect((await addEventWalkIn("match-day", { eventId: ID, zoneId: ZONE, partySize: 2, name: "เอ", phone: "12" })).ok).toBe(false);
    expect((await addEventWalkIn("match-day", { eventId: "x", zoneId: ZONE, partySize: 2, name: "เอ" })).ok).toBe(false);
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

describe("booking changes", () => {
  const ZONE = "7f1c3f7e-2a1b-4c3d-8e9f-0a1b2c3d4e5f";

  it("moves a reservation through the RPC and explains a price change", async () => {
    state.rpc.mockResolvedValue({ data: null, error: null });
    expect(await moveReservation("match-day", ID, ZONE, 3)).toEqual({ ok: true });
    expect(state.rpc).toHaveBeenCalledWith("staff_update_event_reservation", { p_reservation: ID, p_zone: ZONE, p_party_size: 3 });
    state.rpc.mockResolvedValue({ data: null, error: { code: "P0021" } });
    expect(await moveReservation("match-day", ID, ZONE, 3)).toMatchObject({ ok: false, message: expect.stringContaining("ราคา") });
    state.rpc.mockReset();
    expect((await moveReservation("match-day", ID, "zone", 3)).ok).toBe(false);
    expect((await moveReservation("match-day", ID, ZONE, 0)).ok).toBe(false);
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("says an event that already started cannot be cancelled", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: "P0002" } });
    const f = new FormData();
    f.set("slug", "match-day");
    f.set("id", ID);
    f.set("confirm", "on");
    expect(await cancelEvent({}, f)).toEqual({ message: "งานเริ่มไปแล้ว ยกเลิกทั้งงานไม่ได้" });
  });
});

describe("discount codes", () => {
  function codeForm(values: Record<string, string>) {
    const f = new FormData();
    for (const [k, v] of Object.entries({ slug: "match-day", eventId: ID, code: "early20", kind: "percent", value: "20", maxUses: "", expires: "", ...values })) f.set(k, v);
    return f;
  }

  it("saves percent and baht codes in the shop time zone", async () => {
    expect(await saveDiscountCode({}, codeForm({}))).toMatchObject({ ok: true });
    expect(state.insert).toHaveBeenCalledWith("event_discount_codes", { shop_id: "s1", event_id: ID, code: "EARLY20", kind: "percent", value: 20, max_uses: null, expires_at: null });
    await saveDiscountCode({}, codeForm({ code: "MINUS", kind: "amount", value: "99.50", maxUses: "10", expires: "2099-11-20T18:00" }));
    expect(state.insert).toHaveBeenLastCalledWith("event_discount_codes", { shop_id: "s1", event_id: ID, code: "MINUS", kind: "amount", value: 9950, max_uses: 10, expires_at: "2099-11-20T11:00:00.000Z" });
  });

  it("rejects bad codes and values before inserting", async () => {
    for (const values of [{ code: "a b" }, { value: "150" }, { value: "12.5" }, { kind: "amount", value: "1.234" }, { value: "0" }] as Record<string, string>[]) {
      expect((await saveDiscountCode({}, codeForm(values))).errors).toBeTruthy();
    }
    expect(state.insert).not.toHaveBeenCalled();
    state.getShopAccess.mockResolvedValue(access("staff"));
    expect(await saveDiscountCode({}, codeForm({}))).toMatchObject({ message: expect.any(String) });
    expect((await setDiscountActive("match-day", ID, false)).ok).toBe(false);
  });

  it("turns a code off for the owner", async () => {
    expect(await setDiscountActive("match-day", ID, false)).toEqual({ ok: true });
    expect(state.update).toHaveBeenCalledWith("event_discount_codes", { active: false });
  });
});
