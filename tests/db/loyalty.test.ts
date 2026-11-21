import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, BARBER, createDb, FOOD, SALON } from "./harness";

const EVENT_SHOP = "58585858-5858-4858-8858-585858585858";
const EVENT = "eeeeeeee-0000-4000-8000-0000000006a1";
const ZONE = "aaaaaaaa-0000-4000-8000-0000000006a1";
const OWNER = "abababab-0000-4000-8000-0000000006a1";
const STAFF = "abababab-0000-4000-8000-0000000006a2";
const KITCHEN = "abababab-0000-4000-8000-0000000006a3";
const OTHER = "abababab-0000-4000-8000-0000000006a4";
const EVENT_STAFF = "abababab-0000-4000-8000-0000000006a5";
let db: PGlite;
let staffId: string;
let serviceId: string;
let day = 0;
let queueNo = 600;

async function as<T>(user: string | null, run: () => Promise<T>) {
  let out: T | undefined;
  await asUser(db, user, async () => {
    out = await run();
  });
  return out as T;
}

async function customer(shop: string, name: string) {
  return (await db.query<{ id: string }>(`insert into customers (shop_id, line_user_id, display_name) values ($1, $2, $3) returning id`, [shop, `guest:${crypto.randomUUID()}`, name])).rows[0].id;
}

async function arrivedBooking(customerId: string | null) {
  day += 1;
  const starts = new Date(Date.UTC(2038, 0, day, 3));
  return (await db.query<{ id: string }>(
    `insert into bookings (shop_id, customer_id, staff_id, service_id, starts_at, ends_at, status, source, price_satang, code)
     values ($1, $2, $3, $4, $5, $6, 'arrived', $7, 35000, $8) returning id`,
    [SALON, customerId, staffId, serviceId, starts.toISOString(), new Date(starts.getTime() + 3600_000).toISOString(), customerId ? "online" : "walkin", `loyalty-${day}`],
  )).rows[0].id;
}

async function setStatus(table: string, id: string, status: string) {
  await db.query(`update ${table} set status = $2 where id = $1`, [id, status]);
}

async function completed(customerId: string) {
  const id = await arrivedBooking(customerId);
  await setStatus("bookings", id, "completed");
  return id;
}

async function readyOrder(customerId: string | null) {
  queueNo += 1;
  return (await db.query<{ id: string }>(
    `insert into orders (shop_id, customer_id, business_date, queue_no, pickup_at, status, pay_method, total_satang, source)
     values ($1, $2, '2038-01-01', $3, '2038-01-01T05:00:00Z', 'ready', 'shop', 5000, $4) returning id`,
    [FOOD, customerId, queueNo, customerId ? "online" : "walkin"],
  )).rows[0].id;
}

async function stamps(customerId: string) {
  return (await db.query<{ n: number }>(`select count(*)::int as n from loyalty_stamps where customer_id = $1 and redemption_id is null`, [customerId])).rows[0].n;
}

async function enable(shop: string, required = 2, enabled = true) {
  await db.query(
    `insert into loyalty_cards (shop_id, enabled, stamps_required, reward) values ($1, $2, $3, 'ตัดฟรี 1 ครั้ง')
     on conflict (shop_id) do update set enabled = excluded.enabled, stamps_required = excluded.stamps_required`,
    [shop, enabled, required],
  );
}

async function redeem(user: string | null, shop: string, customerId: string) {
  return as(user, () => db.query<{ id: string; stamps_used: number; reward: string; redeemed_by: string }>(`select * from redeem_loyalty_reward($1, $2)`, [shop, customerId])).then((r) => r.rows[0]);
}

async function card(shop: string, customerId: string | null) {
  return (await db.query<{ stamps_required: number; reward: string; stamps: number }>(`select * from customer_loyalty_card($1, $2)`, [shop, customerId])).rows[0];
}

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}'), ('${STAFF}'), ('${KITCHEN}'), ('${OTHER}'), ('${EVENT_STAFF}');
    insert into shops (id, slug, type, name) values ('${EVENT_SHOP}', 'stamp-fest', 'event', 'Stamp Fest');
    insert into shop_members (shop_id, user_id, role) values
      ('${SALON}', '${OWNER}', 'owner'), ('${SALON}', '${STAFF}', 'staff'), ('${SALON}', '${KITCHEN}', 'kitchen'),
      ('${BARBER}', '${OTHER}', 'owner'), ('${EVENT_SHOP}', '${EVENT_STAFF}', 'staff');
    insert into events (id, shop_id, title, starts_at) values ('${EVENT}', '${EVENT_SHOP}', 'งานสะสมแต้ม', now() + interval '2 hours');
    insert into event_zones (id, shop_id, event_id, name, kind, table_count, max_party_size) values ('${ZONE}', '${EVENT_SHOP}', '${EVENT}', 'โต๊ะ', 'table', 5, 6);
  `);
  staffId = (await db.query<{ id: string }>(`select id from staff where shop_id = $1 limit 1`, [SALON])).rows[0].id;
  serviceId = (await db.query<{ id: string }>(`select id from services where shop_id = $1 limit 1`, [SALON])).rows[0].id;
});

describe("loyalty card settings", () => {
  it("lets only the owner write settings and hides them from kitchen accounts", async () => {
    const write = (user: string) => as(user, () => db.query(`insert into loyalty_cards (shop_id, enabled, stamps_required, reward) values ($1, true, 5, 'กาแฟฟรี')`, [SALON]));
    await expect(write(STAFF)).rejects.toMatchObject({ code: "42501" });
    await expect(write(OTHER)).rejects.toMatchObject({ code: "42501" });
    await write(OWNER);
    expect((await as(STAFF, () => db.query(`select * from loyalty_cards where shop_id = $1`, [SALON]))).rows).toHaveLength(1);
    expect((await as(KITCHEN, () => db.query(`select * from loyalty_cards where shop_id = $1`, [SALON]))).rows).toHaveLength(0);
    await expect(as(OWNER, () => db.query(`update loyalty_cards set stamps_required = 21 where shop_id = $1`, [SALON]))).rejects.toMatchObject({ code: "23514" });
    await expect(as(STAFF, () => db.query(`insert into loyalty_stamps (shop_id, customer_id, source, source_id) values ($1, gen_random_uuid(), 'booking', gen_random_uuid())`, [SALON]))).rejects.toMatchObject({ code: "42501" });
    await db.query(`delete from loyalty_cards where shop_id = $1`, [SALON]);
  });
});

describe("stamps", () => {
  it("gives no stamps while the card is missing or turned off", async () => {
    const c = await customer(SALON, "ไม่มีบัตร");
    await completed(c);
    await enable(SALON, 2, false);
    await completed(c);
    expect(await stamps(c)).toBe(0);
  });

  it("stamps a completed booking once, removes it when completion is undone and skips walk-ins without a customer", async () => {
    await enable(SALON);
    const c = await customer(SALON, "จองประจำ");
    const id = await completed(c);
    expect(await stamps(c)).toBe(1);
    await setStatus("bookings", id, "arrived");
    expect(await stamps(c)).toBe(0);
    await setStatus("bookings", id, "completed");
    expect(await stamps(c)).toBe(1);
    await db.query(`update bookings set price_satang = 36000 where id = $1`, [id]);
    expect((await db.query(`select 1 from loyalty_stamps where source = 'booking' and source_id = $1`, [id])).rows).toHaveLength(1);
    const walkIn = await arrivedBooking(null);
    await setStatus("bookings", walkIn, "completed");
    expect((await db.query(`select 1 from loyalty_stamps where source_id = $1`, [walkIn])).rows).toHaveLength(0);
  });

  it("stamps picked online orders and skips counter orders", async () => {
    await enable(FOOD);
    const c = await customer(FOOD, "สั่งประจำ");
    await setStatus("orders", await readyOrder(c), "picked");
    expect(await stamps(c)).toBe(1);
    const counter = await readyOrder(null);
    await setStatus("orders", counter, "picked");
    expect((await db.query(`select 1 from loyalty_stamps where source_id = $1`, [counter])).rows).toHaveLength(0);
  });

  it("stamps an event reservation once across partial check-ins", async () => {
    await enable(EVENT_SHOP);
    const c = await customer(EVENT_SHOP, "แฟนบอล");
    const id = (await db.query<{ id: string }>(`select id from create_event_reservation($1, $2, $3, $4, $5)`, [EVENT_SHOP, c, EVENT, ZONE, 2])).rows[0].id;
    await as(EVENT_STAFF, () => db.query(`select check_in_event_reservation($1, 1)`, [id]));
    await as(EVENT_STAFF, () => db.query(`select check_in_event_reservation($1, 1)`, [id]));
    expect(await stamps(c)).toBe(1);
    expect((await db.query(`select source from loyalty_stamps where source_id = $1`, [id])).rows).toEqual([{ source: "event_reservation" }]);
  });

  it("moves stamps with merged customers and clears them on anonymization", async () => {
    await enable(SALON);
    const keep = await customer(SALON, "บัญชีหลัก");
    const source = await customer(SALON, "บัญชีเก่า");
    await completed(source);
    await completed(keep);
    await db.query(`select merge_customer_records($1, $2, $3)`, [SALON, keep, source]);
    expect(await stamps(keep)).toBe(2);
    expect(await db.query<{ ok: boolean }>(`select anonymize_customer_profile($1, $2) as ok`, [SALON, keep]).then((r) => r.rows[0].ok)).toBe(true);
    expect(await stamps(keep)).toBe(0);
  });
});

describe("redeeming", () => {
  it("redeems only a full card, rolls extra stamps over and logs who redeemed", async () => {
    await enable(SALON, 2);
    const c = await customer(SALON, "ใกล้ครบ");
    await completed(c);
    await expect(redeem(STAFF, SALON, c)).rejects.toMatchObject({ code: "P0040" });
    await completed(c);
    await completed(c);
    const redemption = await redeem(STAFF, SALON, c);
    expect(redemption).toMatchObject({ stamps_used: 2, reward: "ตัดฟรี 1 ครั้ง", redeemed_by: STAFF });
    expect(await stamps(c)).toBe(1);
    expect((await db.query(`select 1 from loyalty_stamps where redemption_id = $1`, [redemption.id])).rows).toHaveLength(2);
    await expect(redeem(OWNER, SALON, c)).rejects.toMatchObject({ code: "P0040" });
  });

  it("refuses kitchen accounts, other shops and customers of another shop", async () => {
    await enable(SALON, 2);
    const c = await customer(SALON, "ครบแล้ว");
    await completed(c);
    await completed(c);
    await expect(redeem(KITCHEN, SALON, c)).rejects.toMatchObject({ code: "42501" });
    await expect(redeem(OTHER, SALON, c)).rejects.toMatchObject({ code: "42501" });
    await expect(redeem(OTHER, BARBER, c)).rejects.toMatchObject({ code: "P0002" });
    await expect(redeem(null, SALON, c)).rejects.toMatchObject({ code: "42501" });
    expect((await as(OTHER, () => db.query(`select * from loyalty_stamps where customer_id = $1`, [c]))).rows).toHaveLength(0);
    expect((await as(KITCHEN, () => db.query(`select * from loyalty_stamps where customer_id = $1`, [c]))).rows).toHaveLength(0);
    expect(await stamps(c)).toBe(2);
  });
});

describe("customer card", () => {
  it("returns only the given customer's stamps in that shop and nothing while the card is off", async () => {
    await enable(SALON, 3);
    const mine = await customer(SALON, "ของฉัน");
    const theirs = await customer(SALON, "ของคนอื่น");
    await completed(mine);
    await completed(theirs);
    await completed(theirs);
    expect(await card(SALON, mine)).toEqual({ stamps_required: 3, reward: "ตัดฟรี 1 ครั้ง", stamps: 1 });
    expect((await card(SALON, null)).stamps).toBe(0);
    expect(await card(BARBER, mine)).toBeUndefined();
    await enable(FOOD);
    expect((await card(FOOD, mine)).stamps).toBe(0);
    await enable(SALON, 3, false);
    expect(await card(SALON, mine)).toBeUndefined();
  });

  it("is not callable by browsers or back-office accounts", async () => {
    await expect(as(null, () => db.query(`select * from customer_loyalty_card($1, $2)`, [SALON, null]))).rejects.toMatchObject({ code: "42501" });
    await expect(as(OWNER, () => db.query(`select * from customer_loyalty_card($1, $2)`, [SALON, null]))).rejects.toMatchObject({ code: "42501" });
  });
});
