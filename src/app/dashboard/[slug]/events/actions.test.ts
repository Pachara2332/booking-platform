import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  getShopAccess: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  upload: vi.fn(),
  zoneError: null as { code: string } | null,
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

import { deleteZone, saveEvent, saveZone, setReservationStatus, setReservationTable } from "./actions";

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
        update: (row: unknown) => (state.update(table, row), chain({ error: null, count: 1 })),
        delete: () => chain(table === "event_zones" ? { error: state.deleteError, count: state.deleteError ? null : 1 } : { error: null }),
        select: () => chain({ data: null }),
      }),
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
  for (const fn of [state.insert, state.update, state.remove, state.upload]) fn.mockReset();
  state.zoneError = null;
  state.deleteError = null;
  state.poster = {};
  state.getShopAccess.mockResolvedValue(access());
});

describe("saveEvent", () => {
  it("stores kickoff and doors open in the shop time zone with the first zone", async () => {
    expect(await saveEvent({}, form({ venueName: "NINETY 9 GARDEN นครปฐม", venueMapUrl: "https://maps.app.goo.gl/abc" }))).toMatchObject({ ok: true });
    expect(state.insert).toHaveBeenCalledWith("events", expect.objectContaining({ shop_id: "s1", starts_at: "2099-11-22T16:30:00.000Z", doors_open_at: "2099-11-22T12:00:00.000Z", description: null, venue_name: "NINETY 9 GARDEN นครปฐม", venue_address: null, venue_map_url: "https://maps.app.goo.gl/abc", active: true }));
    expect(state.insert).toHaveBeenCalledWith("event_zones", { shop_id: "s1", event_id: "e1", name: "หน้าจอใหญ่", table_count: 40, max_party_size: 6, deposit_satang: 0 });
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
    expect(state.insert).toHaveBeenCalledWith("event_zones", { shop_id: "s1", event_id: ID, name: "VIP", table_count: 5, max_party_size: 8, deposit_satang: 0 });
    state.deleteError = { code: "23503" };
    const d = new FormData();
    d.set("slug", "match-day");
    d.set("id", ID);
    expect(await deleteZone({}, d)).toMatchObject({ message: expect.stringContaining("มีการจองแล้ว") });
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
