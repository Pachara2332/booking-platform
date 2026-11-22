import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, bangkokAt, createDb, FOOD } from "./harness";

const CLINIC = "66666666-6666-4666-8666-666666666666";
const OWNER = "55555555-5555-4555-8555-555555555555";
const EVENT = "77777777-7777-4777-8777-777777777777";
let db: PGlite;
let staff: string;
let service: string;
let customer: string;

beforeAll(async () => {
  db = await createDb();
  await db.query("insert into shops (id, slug, type, name, promptpay_id, deposits_enabled) values ($1, 'qa-clinic', 'clinic', 'QA Clinic', '0000000000', true)", [CLINIC]);
  await db.query("insert into shops (id, slug, type, name) values ($1, 'qa-event', 'event', 'QA Event')", [EVENT]);
  await db.query("insert into opening_hours (shop_id, weekday, opens, closes) select $1, d, '10:00', '19:00' from generate_series(0, 6) d", [CLINIC]);
  await db.query("insert into auth.users (id) values ($1)", [OWNER]);
  await db.query("insert into shop_members (shop_id, user_id, role) values ($1, $2, 'owner')", [CLINIC, OWNER]);
  await db.query("insert into shop_members (shop_id, user_id, role) values ($1, $2, 'owner')", [FOOD, OWNER]);
  staff = (await db.query<{ id: string }>("insert into staff (shop_id, name) values ($1, 'ผู้ให้บริการ') returning id", [CLINIC])).rows[0].id;
  service = (await db.query<{ id: string }>("insert into services (shop_id, name, duration_min, price_satang, deposit_satang, accepts_reference_photo) values ($1, 'บริการทดสอบ', 60, 100000, 20000, true) returning id", [CLINIC])).rows[0].id;
  await db.query("insert into staff_services (shop_id, staff_id, service_id) values ($1, $2, $3)", [CLINIC, staff, service]);
  customer = (await db.query<{ id: string }>("insert into customers (shop_id, line_user_id, display_name) values ($1, 'guest:clinic', 'ลูกค้าทดสอบ') returning id", [CLINIC])).rows[0].id;
});

describe("clinic appointment shop", () => {
  it("loads four sample clinics with services, staff, and courses", async () => {
    const samples = (await db.query<{ slug: string; services: number; staff: number; courses: number }>("select s.slug, (select count(*)::int from services where shop_id = s.id) as services, (select count(*)::int from staff where shop_id = s.id) as staff, (select count(*)::int from prepaid_products where shop_id = s.id and kind = 'course') as courses from shops s where s.type = 'clinic' and s.slug like 'demo-%' order by s.slug")).rows;
    expect(samples).toEqual([
      { slug: "demo-clinic", services: 3, staff: 3, courses: 1 },
      { slug: "demo-dental-clinic", services: 2, staff: 2, courses: 0 },
      { slug: "demo-massage-clinic", services: 2, staff: 2, courses: 0 },
      { slug: "demo-physio-clinic", services: 2, staff: 2, courses: 1 },
    ]);
  });

  it("books a clinic appointment with a deposit and blocks overlap", async () => {
    const starts = bangkokAt(3, "11:00");
    const result = (await db.query<{ status: string; deposit_satang: number }>("select * from create_booking($1, $2, $3, $4, $5)", [CLINIC, customer, service, staff, starts])).rows[0];
    expect(result).toMatchObject({ status: "pending_payment", deposit_satang: 20000 });
    await expect(db.query("select * from create_booking($1, $2, $3, $4, $5)", [CLINIC, customer, service, staff, starts])).rejects.toMatchObject({ code: "23P01" });
    await expect(db.query("select * from create_booking($1, $2, $3, $4, $5)", [FOOD, customer, service, staff, bangkokAt(4, "11:00")])).rejects.toMatchObject({ code: "P0001" });
    await expect(db.query("select * from create_booking($1, $2, $3, $4, $5)", [EVENT, customer, service, staff, bangkokAt(4, "11:00")])).rejects.toMatchObject({ code: "P0001" });
  });

  it("allows clinic walk-in appointments for shop staff", async () => {
    await asUser(db, OWNER, async () => {
      const booking = (await db.query<{ source: string; status: string }>("select * from create_walkin_booking($1, $2, $3, $4, 'Walk-in')", [CLINIC, staff, service, bangkokAt(4, "15:00")])).rows[0];
      expect(booking).toMatchObject({ source: "walkin", status: "confirmed" });
    });
  });

  it("does not store a customer request through the details RPC", async () => {
    await expect(db.query("select * from create_booking_with_details($1, $2, $3, $4, $5, $6, null)", [CLINIC, customer, service, staff, bangkokAt(5, "11:00"), "medical note"])).rejects.toMatchObject({ code: "P0001" });
    await expect(db.query("select * from create_booking_with_details($1, $2, $3, $4, $5, '', $6)", [CLINIC, customer, service, staff, bangkokAt(5, "11:00"), "66666666-6666-4666-8666-666666666666"])).rejects.toMatchObject({ code: "P0001" });
    await expect(db.query("select * from create_booking_any_staff_with_details($1, $2, $3, $4, $5, null)", [CLINIC, customer, service, bangkokAt(5, "12:00"), "medical note"])).rejects.toMatchObject({ code: "P0001" });
    const result = (await db.query<{ customer_request: string }>("select * from create_booking_with_details($1, $2, $3, $4, $5, '', null)", [CLINIC, customer, service, staff, bangkokAt(5, "11:00")])).rows[0];
    expect(result.customer_request).toBe("");
  });

  it("allows a clinic course product and rejects a food prepaid product", async () => {
    await asUser(db, OWNER, async () => {
      await db.query("insert into prepaid_products (shop_id, kind, name, price_satang, service_id, sessions) values ($1, 'course', 'คอร์ส', 300000, $2, 3)", [CLINIC, service]);
    });
    const product = (await db.query<{ id: string }>("select id from prepaid_products where shop_id = $1", [CLINIC])).rows[0];
    expect(product.id).toBeTruthy();
    await asUser(db, OWNER, async () => {
      await expect(db.query("insert into prepaid_products (shop_id, kind, name, price_satang, credit_satang) values ($1, 'credit', 'เครดิต', 300000, 300000)", [FOOD])).rejects.toMatchObject({ code: "42501" });
    });
    await asUser(db, OWNER, async () => {
      const sale = (await db.query<{ id: string }>("select * from sell_prepaid($1, $2, 'cash')", [product.id, customer])).rows[0];
      expect(sale.id).toBeTruthy();
    });
    await db.query("update shops set deposits_enabled = false where id = $1", [CLINIC]);
    const booking = (await db.query<{ id: string }>("select * from create_booking($1, $2, $3, $4, $5)", [CLINIC, customer, service, staff, bangkokAt(6, "11:00")])).rows[0];
    await db.query("update bookings set status = 'arrived' where id = $1", [booking.id]);
    await db.query("update bookings set status = 'completed' where id = $1", [booking.id]);
    await asUser(db, OWNER, async () => {
      const payment = (await db.query<{ provider: string; paid_satang: number }>("select * from use_prepaid_on_booking($1, 'course')", [booking.id])).rows[0];
      expect(payment).toMatchObject({ provider: "prepaid", paid_satang: 100000 });
    });
  });
});
