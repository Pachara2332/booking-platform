import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: vi.fn() }));

import { lineMessage, pushLine } from "./outbox";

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
});
