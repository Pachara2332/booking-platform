import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb } from "./harness";

const SHOP = "4c4c4c4c-4c4c-4c4c-8c4c-4c4c4c4c4c4c";
const OWNER = "abababab-0000-4000-8000-0000000007a1";
const STAFF = "abababab-0000-4000-8000-0000000007a2";
const EVENT = "eeeeeeee-0000-4000-8000-0000000007a1";
const SEATS = "aaaaaaaa-0000-4000-8000-0000000007a1";
const TABLE = "aaaaaaaa-0000-4000-8000-0000000007a2";
const FREE = "aaaaaaaa-0000-4000-8000-0000000007a3";
const C = Array.from({ length: 6 }, (_, i) => `cccccccc-0000-4000-8000-0000000007a${i}`);
let db: PGlite;

const reserve = async (customer: string, zone: string, party: number, code: string | null) =>
  (await db.query<{ id: string; status: string; deposit_satang: number; discount_satang: number }>(`select id, status, deposit_satang, discount_satang from create_event_reservation($1, $2, $3, $4, $5, $6)`, [SHOP, customer, EVENT, zone, party, code])).rows[0];
const addCode = (code: string, kind: string, value: number, extra = "") => db.query(`insert into event_discount_codes (shop_id, event_id, code, kind, value${extra ? ", max_uses" : ""}) values ($1, $2, $3, $4, $5${extra ? `, ${extra}` : ""})`, [SHOP, EVENT, code, kind, value]);

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}'), ('${STAFF}');
    insert into shops (id, slug, type, name, promptpay_id, deposits_enabled, max_active_per_customer) values ('${SHOP}', 'code-fest', 'event', 'Code Fest', '0812345678', true, 5);
    insert into shop_members (shop_id, user_id, role) values ('${SHOP}', '${OWNER}', 'owner'), ('${SHOP}', '${STAFF}', 'staff');
    insert into customers (id, shop_id, line_user_id) values ${C.map((id, i) => `('${id}', '${SHOP}', 'K${String(i).repeat(32)}')`).join(", ")};
    insert into events (id, shop_id, title, starts_at) values ('${EVENT}', '${SHOP}', 'งานโค้ด', now() + interval '5 days');
    insert into event_zones (id, shop_id, event_id, name, kind, table_count, max_party_size, deposit_satang) values
      ('${SEATS}', '${SHOP}', '${EVENT}', 'บัตร', 'ticket', 100, 4, 30000),
      ('${TABLE}', '${SHOP}', '${EVENT}', 'VIP', 'table', 10, 8, 50000),
      ('${FREE}', '${SHOP}', '${EVENT}', 'ฟรี', 'table', 10, 8, 0);
  `);
  await addCode("EARLY20", "percent", 20);
  await addCode("MINUS100", "amount", 10000);
  await addCode("FREEVIP", "amount", 99999999);
  await addCode("ONCE", "percent", 50, "1");
});

beforeEach(async () => {
  await db.query(`delete from event_reservations where shop_id = $1`, [SHOP]);
});

describe("event discount codes", () => {
  it("takes a percent off the whole ticket price and records the code", async () => {
    const r = await reserve(C[0], SEATS, 3, " early20 ");
    expect(r).toMatchObject({ status: "pending_payment", deposit_satang: 72000, discount_satang: 18000 });
  });

  it("takes a fixed amount and confirms right away when it covers the whole price", async () => {
    expect(await reserve(C[0], TABLE, 4, "MINUS100")).toMatchObject({ deposit_satang: 40000, discount_satang: 10000 });
    expect(await reserve(C[1], TABLE, 4, "FREEVIP")).toMatchObject({ status: "confirmed", deposit_satang: 0, discount_satang: 50000 });
  });

  it("ignores codes on free zones and works without a code", async () => {
    expect(await reserve(C[0], FREE, 2, "EARLY20")).toMatchObject({ status: "confirmed", deposit_satang: 0, discount_satang: 0 });
    expect(await reserve(C[1], TABLE, 2, null)).toMatchObject({ deposit_satang: 50000, discount_satang: 0 });
  });

  it("refuses unknown, inactive, expired and used-up codes", async () => {
    await expect(reserve(C[0], TABLE, 2, "NOPE")).rejects.toMatchObject({ code: "P0023" });
    await reserve(C[1], TABLE, 2, "ONCE");
    await expect(reserve(C[2], TABLE, 2, "ONCE")).rejects.toMatchObject({ code: "P0024" });
    await db.query(`update event_discount_codes set active = false where code = 'EARLY20'`);
    await expect(reserve(C[3], TABLE, 2, "EARLY20")).rejects.toMatchObject({ code: "P0023" });
    await db.query(`update event_discount_codes set active = true, expires_at = now() - interval '1 minute' where code = 'EARLY20'`);
    await expect(reserve(C[3], TABLE, 2, "EARLY20")).rejects.toMatchObject({ code: "P0023" });
    await db.query(`update event_discount_codes set expires_at = null where code = 'EARLY20'`);
  });

  it("previews the discount without using the code", async () => {
    const { rows } = await db.query<{ base: number; discount: number }>(`select * from preview_event_discount($1, $2, $3, 2, 'EARLY20')`, [SHOP, EVENT, SEATS]);
    expect(rows[0]).toEqual({ base: 60000, discount: 12000 });
    await expect(db.query(`select * from preview_event_discount($1, $2, $3, 2, 'EARLY20')`, [SHOP, EVENT, FREE])).rejects.toMatchObject({ code: "P0023" });
  });

  it("keeps the discount when staff move a discounted reservation within the same price", async () => {
    const r = await reserve(C[0], SEATS, 2, "MINUS100");
    await asUser(db, STAFF, async () => {
      await db.query(`select staff_update_event_reservation($1, $2, 2)`, [r.id, SEATS]);
      await expect(db.query(`select staff_update_event_reservation($1, $2, 3)`, [r.id, SEATS])).rejects.toMatchObject({ code: "P0021" });
    });
  });

  it("lets only owners manage codes and blocks members from editing reservation discounts", async () => {
    await asUser(db, STAFF, async () => {
      await expect(db.query(`insert into event_discount_codes (shop_id, event_id, code, kind, value) values ($1, $2, 'STAFF', 'percent', 10)`, [SHOP, EVENT])).rejects.toMatchObject({ code: "42501" });
    });
    await asUser(db, OWNER, async () => {
      await db.query(`insert into event_discount_codes (shop_id, event_id, code, kind, value) values ($1, $2, 'OWNER10', 'percent', 10)`, [SHOP, EVENT]);
    });
    const r = await reserve(C[0], TABLE, 2, null);
    await asUser(db, OWNER, async () => {
      await expect(db.query(`update event_reservations set discount_satang = 50000, deposit_satang = 0 where id = $1`, [r.id])).rejects.toMatchObject({ code: "P0001" });
    });
    await expect(addCode("BAD CODE", "percent", 10)).rejects.toMatchObject({ code: "23514" });
    await expect(addCode("TOOMUCH", "percent", 101)).rejects.toMatchObject({ code: "23514" });
  });
});
