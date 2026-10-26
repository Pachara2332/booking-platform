import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb, FOOD, SALON } from "./harness";

const IDENTITY = "guest:11111111-1111-4111-8111-111111111177";
const LINE_ID = "Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER_ID = "guest:33333333-3333-4333-8333-333333333377";
let db: PGlite;
let customerId: string;
let bookingId: string;

beforeAll(async () => {
  db = await createDb();
  customerId = (await db.query<{ id: string }>(
    `insert into customers (shop_id, line_user_id, display_name, phone, note)
     values ($1, $2, 'ลูกค้าทดสอบ', '0812345678', 'บันทึกภายในร้าน') returning id`,
    [SALON, IDENTITY],
  )).rows[0].id;
  await db.query(`insert into customer_identities (shop_id, identity_id, customer_id) values ($1, $2, $3), ($1, $4, $3)`, [SALON, IDENTITY, customerId, LINE_ID]);
  const staffId = (await db.query<{ id: string }>(`select id from staff where shop_id = $1 limit 1`, [SALON])).rows[0].id;
  const serviceId = (await db.query<{ id: string }>(`select id from services where shop_id = $1 limit 1`, [SALON])).rows[0].id;
  bookingId = (await db.query<{ id: string }>(
    `insert into bookings (shop_id, customer_id, staff_id, service_id, starts_at, ends_at, status, price_satang, deposit_satang, code, customer_request)
     values ($1, $2, $3, $4, '2038-01-01T03:00:00Z', '2038-01-01T04:00:00Z', 'confirmed', 25000, 5000, 'export-1', 'ขอทรงสั้น') returning id`,
    [SALON, customerId, staffId, serviceId],
  )).rows[0].id;
  await db.query(
    `insert into payments (shop_id, booking_id, expected_satang, paid_satang, purpose, status, slip_path, provider_response)
     values ($1, $2, 5000, 5000, 'deposit', 'verified', 'private/slip.jpg', '{"private":"provider-secret"}')`,
    [SALON, bookingId],
  );
  await db.query(
    `insert into booking_reference_photos (id, shop_id, customer_id, booking_id, object_path)
     values ($1, $2, $3, $4, $5)`,
    ["11111111-1111-4111-8111-111111111177", SALON, customerId, bookingId, `${SALON}/${customerId}/11111111-1111-4111-8111-111111111177.jpg`],
  );
  const conversationId = (await db.query<{ id: string }>(
    `insert into line_conversations (shop_id, line_user_id, last_message_preview)
     values ($1, $2, 'สวัสดี') returning id`,
    [SALON, LINE_ID],
  )).rows[0].id;
  await db.query(
    `insert into line_messages (shop_id, conversation_id, direction, body, status)
     values ($1, $2, 'inbound', 'สวัสดี', 'received'), ($1, $2, 'outbound', 'ยินดีค่ะ', 'sent')`,
    [SALON, conversationId],
  );
  const foodCustomerId = (await db.query<{ id: string }>(
    `insert into customers (shop_id, line_user_id, display_name) values ($1, $2, 'ลูกค้าอีกคน') returning id`, [FOOD, IDENTITY],
  )).rows[0].id;
  const menuId = (await db.query<{ id: string }>(`select id from menu_items where shop_id = $1 limit 1`, [FOOD])).rows[0].id;
  const foodOrderId = (await db.query<{ id: string }>(
    `insert into orders (shop_id, customer_id, business_date, queue_no, pickup_at, status, pay_method, total_satang)
     values ($1, $2, '2038-01-01', 117, '2038-01-01T05:00:00Z', 'picked', 'shop', 5000) returning id`, [FOOD, foodCustomerId],
  )).rows[0].id;
  await db.query(
    `insert into order_items (shop_id, order_id, menu_item_id, name_snapshot, qty, unit_price_satang)
     values ($1, $2, $3, 'เมนูอื่นร้านอื่น', 1, 5000)`, [FOOD, foodOrderId, menuId],
  );
  const foodConversationId = (await db.query<{ id: string }>(
    `insert into line_conversations (shop_id, line_user_id, last_message_preview) values ($1, $2, 'ข้อความอีกร้าน') returning id`, [FOOD, LINE_ID],
  )).rows[0].id;
  await db.query(
    `insert into line_messages (shop_id, conversation_id, direction, body, status) values ($1, $2, 'inbound', 'ข้อความอีกร้าน', 'received')`,
    [FOOD, foodConversationId],
  );
  await db.query(`insert into customers (shop_id, line_user_id, display_name) values ($1, $2, 'คนอื่น')`, [SALON, OTHER_ID]);
});

describe("customer data export", () => {
  it("returns only the current shop customer's records and an explicit customer data allowlist", async () => {
    const result = await db.query<{ export_customer_data: Record<string, unknown> }>(
      `select export_customer_data($1, $2)`, [SALON, IDENTITY],
    );
    const payload = result.rows[0].export_customer_data as {
      customer: Record<string, unknown>;
      bookings: Array<Record<string, unknown>>;
      orders: Array<Record<string, unknown>>;
      payments: Array<Record<string, unknown>>;
      reference_photos: Array<Record<string, unknown>>;
      line_messages: Array<Record<string, unknown>>;
    };
    expect(payload.customer.display_name).toBe("ลูกค้าทดสอบ");
    expect(payload.bookings).toHaveLength(1);
    expect(payload.orders).toHaveLength(0);
    expect(payload.bookings[0].code).toBe("export-1");
    expect(payload.bookings[0].customer_request).toBe("ขอทรงสั้น");
    expect(payload.payments).toEqual([expect.objectContaining({ paid_satang: 5000, status: "verified" })]);
    expect(JSON.stringify(payload)).not.toContain("private/slip.jpg");
    expect(JSON.stringify(payload)).not.toContain("provider-secret");
    expect(JSON.stringify(payload)).not.toContain("บันทึกภายในร้าน");
    expect(payload.reference_photos).toHaveLength(1);
    expect(payload.line_messages).toHaveLength(2);
    expect(JSON.stringify(payload)).not.toContain("ลูกค้าอีกคน");
    expect(JSON.stringify(payload)).not.toContain("เมนูอื่นร้านอื่น");
    expect(JSON.stringify(payload)).not.toContain("ข้อความอีกร้าน");
    expect(JSON.stringify(payload)).not.toContain("คนอื่น");
  });

  it("returns null for an identity without a customer in the requested shop", async () => {
    const result = await db.query<{ export_customer_data: Record<string, unknown> | null }>(
      `select export_customer_data($1, $2)`, [SALON, "guest:44444444-4444-4444-8444-444444444477"],
    );
    expect(result.rows[0].export_customer_data).toBeNull();
  });

  it("returns an empty collection for a customer with no activity", async () => {
    const result = await db.query<{ export_customer_data: { bookings: unknown[]; orders: unknown[]; payments: unknown[] } }>(
      `select export_customer_data($1, $2)`, [SALON, OTHER_ID],
    );
    expect(result.rows[0].export_customer_data).toMatchObject({ bookings: [], orders: [], payments: [] });
  });

  it("allows only the service role to execute the export function", async () => {
    await asUser(db, null, async () => {
      await expect(db.query(`select export_customer_data($1, $2)`, [SALON, IDENTITY])).rejects.toMatchObject({ code: "42501" });
    });
    await db.exec("set role service_role");
    try {
      const result = await db.query(`select export_customer_data($1, $2)`, [SALON, IDENTITY]);
      expect(result.rows).toHaveLength(1);
    } finally {
      await db.exec("reset role");
    }
  });
});
