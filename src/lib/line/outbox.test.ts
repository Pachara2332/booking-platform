import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: vi.fn() }));

import { eventReservationMessage, lineMessage, pushLine, paymentReviewMessage, waitlistMessage } from "./outbox";

const shop = { name: "ร้านตัวอย่าง", timezone: "Asia/Bangkok" };
const start = "2032-01-01T10:00:00Z";
const row = {
  id: "11111111-1111-4111-8111-111111111111",
  shop_id: "22222222-2222-4222-8222-222222222222",
  to_line_user_id: "Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  template: "booking_reminder",
  payload: { bookingId: "booking-1", startsAt: start },
  lease_token: "33333333-3333-4333-8333-333333333333",
};

describe("LINE notification delivery", () => {
  it("words event reservation messages and drops stale ones", () => {
    const reservation = { status: "confirmed", party_size: 4, table_label: "A5", deposit_satang: 50000, events: { title: "แมตช์แดงเดือด", starts_at: start, venue_name: "NINETY 9 GARDEN", cancelled_at: null }, event_zones: { name: "หน้าจอใหญ่", kind: "table" } };
    const event = (template: string) => ({ ...row, template, payload: { reservationId: "r1", startsAt: start } });
    expect(eventReservationMessage(event("event_reservation_confirmed"), shop, reservation)).toMatch(/ยืนยันการจองโต๊ะ\nแมตช์แดงเดือด[\s\S]*NINETY 9 GARDEN\nหน้าจอใหญ่ · โต๊ะ A5 · 4 คน/);
    expect(eventReservationMessage(event("shop_event_reservation_new"), shop, reservation)).toContain("มีการจองโต๊ะใหม่");
    expect(eventReservationMessage(event("event_reservation_table"), shop, reservation)).toContain("ร้านจัดโต๊ะให้แล้ว");
    expect(eventReservationMessage(event("event_reservation_reminder"), shop, reservation, Date.parse(start) + 1)).toBeNull();
    expect(eventReservationMessage(event("event_reservation_confirmed"), shop, { ...reservation, status: "cancelled" })).toBeNull();
    expect(eventReservationMessage(event("event_reservation_cancelled"), shop, { ...reservation, status: "cancelled" })).toContain("ยกเลิกการจองโต๊ะแล้ว");
    expect(eventReservationMessage(event("event_reservation_confirmed"), shop, null)).toBeNull();
    const seats = { ...reservation, table_label: null, event_zones: { name: "หอประชุม", kind: "ticket" } };
    expect(eventReservationMessage(event("event_reservation_confirmed"), shop, seats)).toMatch(/ยืนยันการจองที่นั่ง[\s\S]*หอประชุม · 4 ที่นั่ง$/);
    const called = eventReservationMessage(event("event_reservation_cancelled"), shop, { ...seats, status: "cancelled", events: { ...reservation.events, cancelled_at: start } });
    expect(called).toContain("ร้านยกเลิกงาน แมตช์แดงเดือด");
    expect(called).toContain("หากชำระค่าบัตรแล้ว ร้านจะติดต่อเรื่องคืนเงิน");
    expect(eventReservationMessage(event("event_reservation_rescheduled"), shop, reservation)).toMatch(/เลื่อนงานเป็นวันใหม่\nแมตช์แดงเดือด[\s\S]*ตั๋วเดิมยังใช้ได้/);
    expect(eventReservationMessage(event("event_reservation_rescheduled"), shop, { ...reservation, status: "pending_payment" })).toContain("เลื่อนงาน");
    expect(eventReservationMessage({ ...event("event_reservation_rescheduled"), payload: { reservationId: "r1", startsAt: "2031-01-01T00:00:00Z" } }, shop, reservation)).toBeNull();
    expect(eventReservationMessage(event("event_reservation_rescheduled"), shop, { ...reservation, status: "cancelled" })).toBeNull();
  });

  it("skips reminders for cancelled or moved bookings", () => {
    expect(lineMessage(row, shop, { status: "cancelled", starts_at: start, code: "ABC123" }, null, 0)).toBeNull();
    expect(lineMessage(row, shop, { status: "confirmed", starts_at: "2032-01-02T10:00:00Z", code: "ABC123" }, null, 0)).toBeNull();
    expect(lineMessage(row, shop, { status: "confirmed", starts_at: start, code: "ABC123" }, null, 0)).toContain("เตือนนัดหมาย ABC123");
  });

  it("only sends ready messages while food is actually ready", () => {
    const ready = { ...row, template: "order_ready", payload: { orderId: "order-1" } };
    expect(lineMessage(ready, shop, null, { status: "cooking", pickup_at: start, queue_no: 42 })).toBeNull();
    expect(lineMessage(ready, shop, null, { status: "ready", pickup_at: start, queue_no: 42 })).toContain("คิว 42 พร้อมรับแล้ว");
    expect(lineMessage({ ...ready, template: "order_cancelled" }, shop, null, { status: "cancelled", pickup_at: start, queue_no: 42 })).toContain("ยกเลิกออเดอร์คิว 42");
  });

  it("uses a stable LINE retry key and accepts already-delivered responses", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 409 }));
    const result = await pushLine(row.id, row.to_line_user_id, "test-token", "ข้อความ", fetcher);
    expect(result.outcome).toBe("sent");
    expect(fetcher).toHaveBeenCalledWith("https://api.line.me/v2/bot/message/push", expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({ "X-Line-Retry-Key": row.id }),
    }));
  });

  it("retries outages and fails invalid requests", async () => {
    const unavailable = vi.fn().mockResolvedValue(new Response(null, { status: 503 }));
    const invalid = vi.fn().mockResolvedValue(new Response(null, { status: 400 }));
    expect((await pushLine(row.id, row.to_line_user_id, "test-token", "ข้อความ", unavailable)).outcome).toBe("retry");
    expect((await pushLine(row.id, row.to_line_user_id, "test-token", "ข้อความ", invalid)).outcome).toBe("failed");
  });

  it("tells the shop about a slip waiting for review and drops it once handled", () => {
    expect(paymentReviewMessage(shop, { status: "pending", review_requested_at: "2026-11-19T03:00:00Z", reported_paid_satang: 50000 })).toMatch(/มีสลิปรอตรวจ ฿500[\s\S]*หน้าการชำระเงิน/);
    expect(paymentReviewMessage(shop, { status: "verified", review_requested_at: "2026-11-19T03:00:00Z", reported_paid_satang: 50000 })).toBeNull();
    expect(paymentReviewMessage(shop, { status: "pending", review_requested_at: null, reported_paid_satang: null })).toBeNull();
    expect(paymentReviewMessage(shop, null)).toBeNull();
  });

  it("words the waitlist notice with a link and drops it when stale", () => {
    const w = { status: "notified", party_size: 2, event_id: "e1", events: { title: "แมตช์", starts_at: "2099-01-01T00:00:00Z", cancelled_at: null }, event_zones: { name: "VIP" }, shops: { slug: "nr" } };
    expect(waitlistMessage("NR", w, "https://q.example")).toBe("NR\nมีที่ว่างแล้ว แมตช์\nโซน VIP · 2 คน\nใครจองก่อนได้ก่อน รีบจองได้เลย\nhttps://q.example/s/nr/e/e1");
    expect(waitlistMessage("NR", w, undefined)).not.toContain("https://");
    expect(waitlistMessage("NR", { ...w, status: "booked" }, "https://q.example")).toBeNull();
    expect(waitlistMessage("NR", { ...w, events: { ...w.events, cancelled_at: "2026-01-01T00:00:00Z" } }, "https://q.example")).toBeNull();
    expect(waitlistMessage("NR", { ...w, events: { ...w.events, starts_at: "2020-01-01T00:00:00Z" } }, "https://q.example")).toBeNull();
  });
});
