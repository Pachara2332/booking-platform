import { describe, expect, it } from "vitest";
import { summarizeEvent } from "./event-summary";

const zones = [
  { id: "vip", name: "VIP", kind: "table" as const, table_count: 10 },
  { id: "garden", name: "สวน", kind: "table" as const, table_count: 30 },
  { id: "stand", name: "ยืน", kind: "ticket" as const, table_count: 100 },
];
const r = (zone_id: string, status: string, party_size: number) => ({ zone_id, status, party_size });

describe("summarizeEvent", () => {
  it("counts bookings, people, check-ins and fill per zone and kind", () => {
    const s = summarizeEvent(zones, [
      r("vip", "arrived", 8), r("vip", "confirmed", 6), r("vip", "pending_payment", 4), r("vip", "cancelled", 5),
      r("garden", "arrived", 4), r("garden", "no_show", 6),
      r("stand", "arrived", 3), r("stand", "confirmed", 2), r("stand", "cancelled", 4),
    ], []);
    expect(s.bookings).toBe(9);
    expect(s.count).toEqual({ pending_payment: 1, confirmed: 2, arrived: 3, no_show: 1, cancelled: 2 });
    expect(s.peopleBooked).toBe(33);
    expect(s.peopleArrived).toBe(15);
    expect(s.groupsArrived).toBe(3);
    expect(s.attendance).toBe(50);
    expect(s.cancelRate).toBe(22);
    expect(s.zones.map((z) => [z.name, z.used, z.capacity, z.fill, z.arrived])).toEqual([["VIP", 3, 10, 30, 8], ["สวน", 2, 30, 7, 4], ["ยืน", 5, 100, 5, 3]]);
    expect(s.tables).toEqual({ used: 5, capacity: 40, fill: 13 });
    expect(s.tickets).toEqual({ used: 5, capacity: 100, fill: 5 });
  });

  it("splits money into received, awaiting slip review, awaiting refund and refunded", () => {
    const s = summarizeEvent(zones, [], [
      { status: "verified", paid_satang: 50000, reported_paid_satang: 50000, review_requested_at: null },
      { status: "verified", paid_satang: 50000, reported_paid_satang: null, review_requested_at: null },
      { status: "pending", paid_satang: null, reported_paid_satang: 50000, review_requested_at: "2026-11-20T10:00:00Z" },
      { status: "pending", paid_satang: null, reported_paid_satang: null, review_requested_at: null },
      { status: "refund_pending", paid_satang: 50000, reported_paid_satang: 50000, review_requested_at: null },
      { status: "refunded", paid_satang: 19900, reported_paid_satang: 19900, review_requested_at: null },
    ]);
    expect(s.money).toEqual({ received: 100000, awaitingReview: 50000, awaitingReviewCount: 1, refundPending: 50000, refunded: 19900 });
  });

  it("handles an event with no bookings and no ticket zones", () => {
    const s = summarizeEvent([zones[0]], [], []);
    expect(s).toMatchObject({ bookings: 0, attendance: 0, cancelRate: 0, tickets: null, tables: { used: 0, capacity: 10, fill: 0 } });
  });
});
