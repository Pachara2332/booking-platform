import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ rows: {} as Record<string, unknown>, claimed: [] as unknown[], rpc: vi.fn(), send: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/line/shop-card-reply", () => ({ loadShopCard: vi.fn() }));
vi.mock("./graph", () => ({ sendMessenger: state.send }));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: () => ({
    from: (table: string) => {
      const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: state.rows[table] ?? null, error: null }) };
      return query;
    },
    rpc: state.rpc,
  }),
}));

import { messengerNotificationText, processMessengerNotifications } from "./outbox";

const start = "2032-01-01T10:00:00Z";
const shopId = "22222222-2222-4222-8222-222222222222";
const psid = "2345678901234567";
const row = (template: string, payload: Record<string, unknown>, id = "n1") => ({ id, shop_id: shopId, psid, template, payload, lease_token: `lease-${id}` });

function finishCalls() {
  return state.rpc.mock.calls.filter(([name]) => name === "finish_messenger_notification").map(([, args]) => [args.p_id, args.p_outcome, args.p_error]);
}

describe("Messenger notifications", () => {
  beforeEach(() => {
    state.rows = {
      shops: { name: "ร้านตัวอย่าง", timezone: "Asia/Bangkok" },
      bookings: { status: "confirmed", starts_at: start, code: "ABC123" },
      orders: { status: "cooking", pickup_at: start, queue_no: 42 },
      event_reservations: { status: "confirmed", party_size: 4, table_label: "A5", deposit_satang: 0, events: { title: "แมตช์แดงเดือด", starts_at: start, venue_name: null, cancelled_at: null }, event_zones: { name: "หน้าจอใหญ่", kind: "table" } },
    };
    state.send.mockReset().mockResolvedValue({ outcome: "sent", error: null });
    state.rpc.mockReset().mockImplementation(async (name: string) => {
      if (name === "claim_messenger_notifications") return { data: state.claimed, error: null };
      if (name === "messenger_delivery_token") return { data: "page-token", error: null };
      if (name === "messenger_app_secret") return { data: "0123456789abcdef0123456789abcdef", error: null };
      return { data: null, error: null };
    });
  });

  it("reuses the LINE wording for bookings, orders and event reservations", async () => {
    expect(await messengerNotificationText(row("booking_confirmed", { bookingId: "b1", startsAt: start }))).toContain("ยืนยันการจอง ABC123");
    expect(await messengerNotificationText(row("booking_reminder", { bookingId: "b1", startsAt: "2032-01-02T10:00:00Z" }))).toBeNull();
    expect(await messengerNotificationText(row("order_ready", { orderId: "o1" }))).toBeNull();
    state.rows.orders = { status: "ready", pickup_at: start, queue_no: 42 };
    expect(await messengerNotificationText(row("order_ready", { orderId: "o1" }))).toContain("คิว 42 พร้อมรับแล้ว");
    expect(await messengerNotificationText(row("event_reservation_table", { reservationId: "r1", startsAt: start }))).toContain("โต๊ะ A5");
    expect(await messengerNotificationText(row("shop_booking_new", { bookingId: "b1", startsAt: start }))).toBeNull();
  });

  it("sends current events as updates, cancels stale ones and records failures", async () => {
    state.claimed = [
      row("booking_confirmed", { bookingId: "b1", startsAt: start }, "sent"),
      row("order_ready", { orderId: "o1" }, "stale"),
      row("booking_rescheduled", { bookingId: "b1", startsAt: start }, "blocked"),
    ];
    state.send.mockImplementation(async (_token: string, _secret: string, _psid: string, message: { text: string }) => message.text.includes("เลื่อนนัดหมาย")
      ? { outcome: "failed", error: "Messenger: outside 24-hour reply window" }
      : { outcome: "sent", error: null });
    await expect(processMessengerNotifications()).resolves.toEqual({ processed: 3, sent: 1 });
    expect(state.send).toHaveBeenCalledWith("page-token", "0123456789abcdef0123456789abcdef", psid, { text: expect.stringContaining("ABC123") }, fetch, "UPDATE");
    expect(finishCalls()).toEqual(expect.arrayContaining([
      ["sent", "sent", null],
      ["stale", "cancelled", "stale event"],
      ["blocked", "failed", "Messenger: outside 24-hour reply window"],
    ]));
  });

  it("retries when the shop credentials cannot be loaded", async () => {
    state.claimed = [row("booking_confirmed", { bookingId: "b1", startsAt: start }, "retry")];
    state.rpc.mockImplementation(async (name: string) => name === "claim_messenger_notifications" ? { data: state.claimed, error: null } : { data: null, error: name.startsWith("messenger_") ? { message: "vault" } : null });
    await processMessengerNotifications();
    expect(state.send).not.toHaveBeenCalled();
    expect(finishCalls()).toEqual([["retry", "retry", "worker error"]]);
  });
});
