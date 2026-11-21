import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, bangkokAt, createDb, FOOD, FOOD_DAYS } from "./harness";

const SHOP = "57575757-5757-4757-8757-575757575757";
const OWNER = "abababab-0000-4000-8000-0000000005a1";
const STAFF = "abababab-0000-4000-8000-0000000005a2";
const KITCHEN = "abababab-0000-4000-8000-0000000005a3";
const OTHER = "abababab-0000-4000-8000-0000000005a4";
let db: PGlite;
let rice: string;
let soup: string;
let soldOut: string;
let foreign: string;
let kaprao: string;
let mild: string;
let hot: string;
let egg: string;
let sausage: string;
let soldOutChoice: string;
let foreignChoice: string;

async function as<T>(user: string, run: () => Promise<T>) {
  let out: T | undefined;
  await asUser(db, user, async () => {
    out = await run();
  });
  return out as T;
}

type Order = { id: string; status: string; total_satang: number; queue_no: number; source: string; customer_id: string | null; pay_method: string };

async function sell(user: string, items: { menu_item_id: string; qty: number; choice_ids?: string[]; note?: string }[], shop = SHOP) {
  const { rows } = await as(user, () => db.query<Order>(`select * from create_counter_order($1, $2::jsonb)`, [shop, JSON.stringify(items)]));
  return rows[0];
}

async function pay(user: string, order: string, method: string, amount: number, received: number | null = null) {
  const { rows } = await as(user, () => db.query<Order>(`select * from record_counter_payment($1, $2, $3, $4)`, [order, method, amount, received]));
  return rows[0];
}

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}'), ('${STAFF}'), ('${KITCHEN}'), ('${OTHER}');
    insert into shops (id, slug, type, name) values ('${SHOP}', 'counter-kitchen', 'food', 'Counter Kitchen');
    insert into shop_members (shop_id, user_id, role) values ('${SHOP}', '${OWNER}', 'owner'), ('${SHOP}', '${STAFF}', 'staff'), ('${SHOP}', '${KITCHEN}', 'kitchen'), ('${FOOD}', '${OTHER}', 'owner');
  `);
  const insert = (shop: string, name: string, price: number, out = false) =>
    db.query<{ id: string }>(`insert into menu_items (shop_id, name, price_satang, sold_out) values ($1, $2, $3, $4) returning id`, [shop, name, price, out]).then((r) => r.rows[0].id);
  rice = await insert(SHOP, "ข้าวผัด", 5500);
  soup = await insert(SHOP, "ต้มยำ", 12000);
  soldOut = await insert(SHOP, "ข้าวมันไก่", 5000, true);
  foreign = await insert(FOOD, "ของร้านอื่น", 100);
  kaprao = await insert(SHOP, "กะเพรา", 5000);
  const insertId = (sql: string, params: unknown[]) => db.query<{ id: string }>(`${sql} returning id`, params).then((r) => r.rows[0].id);
  const spice = await insertId(`insert into menu_option_groups (shop_id, menu_item_id, name, min_select, max_select, sort) values ($1, $2, 'ความเผ็ด', 1, 1, 1)`, [SHOP, kaprao]);
  mild = await insertId(`insert into menu_option_choices (shop_id, group_id, name, sort) values ($1, $2, 'เผ็ดน้อย', 1)`, [SHOP, spice]);
  hot = await insertId(`insert into menu_option_choices (shop_id, group_id, name, sort) values ($1, $2, 'เผ็ดมาก', 2)`, [SHOP, spice]);
  const extras = await insertId(`insert into menu_option_groups (shop_id, menu_item_id, name, min_select, max_select, sort) values ($1, $2, 'เพิ่ม', 0, 2, 2)`, [SHOP, kaprao]);
  egg = await insertId(`insert into menu_option_choices (shop_id, group_id, name, price_delta_satang, sort) values ($1, $2, 'ไข่ดาว', 1000, 1)`, [SHOP, extras]);
  sausage = await insertId(`insert into menu_option_choices (shop_id, group_id, name, price_delta_satang, sort) values ($1, $2, 'ไส้กรอก', 1500, 2)`, [SHOP, extras]);
  soldOutChoice = await insertId(`insert into menu_option_choices (shop_id, group_id, name, price_delta_satang, sold_out, sort) values ($1, $2, 'กุนเชียง', 1500, true, 3)`, [SHOP, extras]);
  const foreignGroup = await insertId(`insert into menu_option_groups (shop_id, menu_item_id, name) values ($1, $2, 'ไข่')`, [FOOD, foreign]);
  foreignChoice = await insertId(`insert into menu_option_choices (shop_id, group_id, name) values ($1, $2, 'ไข่เจียว')`, [FOOD, foreignGroup]);
});

describe("counter orders", () => {
  it("prices items on the server and gives the next queue number without a customer", async () => {
    const before = (await db.query<{ n: number }>(`select coalesce(max(queue_no), 0) as n from orders where shop_id = $1`, [SHOP])).rows[0].n;
    const order = await sell(STAFF, [{ menu_item_id: rice, qty: 2 }, { menu_item_id: soup, qty: 1 }]);
    expect(order).toMatchObject({ status: "pending_payment", total_satang: 23000, source: "walkin", customer_id: null, pay_method: "prepaid", queue_no: before + 1 });
    const items = await db.query<{ name_snapshot: string; qty: number; unit_price_satang: number }>(`select name_snapshot, qty, unit_price_satang from order_items where order_id = $1 order by unit_price_satang`, [order.id]);
    expect(items.rows).toEqual([
      { name_snapshot: "ข้าวผัด", qty: 2, unit_price_satang: 5500 },
      { name_snapshot: "ต้มยำ", qty: 1, unit_price_satang: 12000 },
    ]);
    expect((await sell(OWNER, [{ menu_item_id: rice, qty: 1 }])).queue_no).toBe(before + 2);
  });

  it("rejects other shops' items, sold out items, bad quantities and empty carts", async () => {
    await expect(sell(STAFF, [{ menu_item_id: foreign, qty: 1 }])).rejects.toMatchObject({ code: "P0004" });
    await expect(sell(STAFF, [{ menu_item_id: soldOut, qty: 1 }])).rejects.toMatchObject({ code: "P0004" });
    await expect(sell(STAFF, [{ menu_item_id: rice, qty: 0 }])).rejects.toMatchObject({ code: "22023" });
    await expect(sell(STAFF, [{ menu_item_id: rice, qty: 51 }])).rejects.toMatchObject({ code: "22023" });
    await expect(sell(STAFF, [])).rejects.toMatchObject({ code: "22023" });
  });

  it("refuses kitchen accounts and members of other shops", async () => {
    await expect(sell(KITCHEN, [{ menu_item_id: rice, qty: 1 }])).rejects.toMatchObject({ code: "42501" });
    await expect(sell(OTHER, [{ menu_item_id: rice, qty: 1 }])).rejects.toMatchObject({ code: "42501" });
    await expect(sell(STAFF, [{ menu_item_id: foreign, qty: 1 }], FOOD)).rejects.toMatchObject({ code: "42501" });
    const order = await sell(STAFF, [{ menu_item_id: rice, qty: 1 }]);
    await expect(pay(KITCHEN, order.id, "cash", 5500)).rejects.toMatchObject({ code: "42501" });
    await expect(pay(OTHER, order.id, "cash", 5500)).rejects.toMatchObject({ code: "42501" });
    await expect(as(KITCHEN, () => db.query(`select cancel_counter_order($1)`, [order.id]))).rejects.toMatchObject({ code: "42501" });
  });

  it("does not let members insert counter payments directly", async () => {
    const order = await sell(STAFF, [{ menu_item_id: rice, qty: 1 }]);
    await expect(
      as(OWNER, () => db.query(`insert into order_counter_payments (shop_id, order_id, method, amount_satang, received_satang, recorded_by) values ($1, $2, 'cash', 5500, 5500, $3)`, [SHOP, order.id, OWNER])),
    ).rejects.toMatchObject({ code: "42501" });
  });
});

describe("counter order options", () => {
  it("prices options on the server and snapshots options and notes per line", async () => {
    const order = await sell(STAFF, [
      { menu_item_id: kaprao, qty: 2, choice_ids: [hot, egg, sausage], note: "  แยกไข่  " },
      { menu_item_id: kaprao, qty: 1, choice_ids: [mild] },
      { menu_item_id: rice, qty: 1 },
    ]);
    expect(order.total_satang).toBe(2 * (5000 + 1000 + 1500) + 5000 + 5500);
    const items = await db.query<{ unit_price_satang: number; qty: number; options: unknown; note: string | null }>(
      `select unit_price_satang, qty, options, note from order_items where order_id = $1 order by unit_price_satang desc, qty desc`, [order.id],
    );
    expect(items.rows).toEqual([
      {
        unit_price_satang: 7500,
        qty: 2,
        note: "แยกไข่",
        options: [
          { group: "ความเผ็ด", name: "เผ็ดมาก", price_satang: 0 },
          { group: "เพิ่ม", name: "ไข่ดาว", price_satang: 1000 },
          { group: "เพิ่ม", name: "ไส้กรอก", price_satang: 1500 },
        ],
      },
      { unit_price_satang: 5500, qty: 1, note: null, options: [] },
      { unit_price_satang: 5000, qty: 1, note: null, options: [{ group: "ความเผ็ด", name: "เผ็ดน้อย", price_satang: 0 }] },
    ]);
  });

  it("enforces required groups, max choices, ownership, sold out choices and the note limit", async () => {
    await expect(sell(STAFF, [{ menu_item_id: kaprao, qty: 1 }])).rejects.toMatchObject({ code: "P0004" });
    await expect(sell(STAFF, [{ menu_item_id: kaprao, qty: 1, choice_ids: [mild, hot] }])).rejects.toMatchObject({ code: "P0004" });
    await expect(sell(STAFF, [{ menu_item_id: kaprao, qty: 1, choice_ids: [mild, soldOutChoice] }])).rejects.toMatchObject({ code: "P0004" });
    await expect(sell(STAFF, [{ menu_item_id: kaprao, qty: 1, choice_ids: [mild, foreignChoice] }])).rejects.toMatchObject({ code: "P0004" });
    await expect(sell(STAFF, [{ menu_item_id: rice, qty: 1, choice_ids: [mild] }])).rejects.toMatchObject({ code: "P0004" });
    await expect(sell(STAFF, [{ menu_item_id: kaprao, qty: 1, choice_ids: [mild, mild] }])).rejects.toMatchObject({ code: "P0001" });
    await expect(sell(STAFF, [{ menu_item_id: kaprao, qty: 1, choice_ids: [mild], note: "x".repeat(141) }])).rejects.toMatchObject({ code: "P0001" });
    expect((await sell(STAFF, [{ menu_item_id: kaprao, qty: 1, choice_ids: [mild], note: "x".repeat(140) }])).total_satang).toBe(5000);
  });
});

describe("walk-in orders and pickup slots", () => {
  it("does not count walk-in orders against online pickup slot capacity", async () => {
    const pickup = bangkokAt(2, "11:00", FOOD_DAYS);
    await db.query(`update shops set deposits_enabled = true where id = $1`, [FOOD]);
    await db.query(`update pickup_settings set capacity = 1 where shop_id = $1`, [FOOD]);
    const walkIn = await sell(OTHER, [{ menu_item_id: foreign, qty: 1 }], FOOD);
    await db.query(`update orders set pickup_at = $2 where id = $1`, [walkIn.id, pickup]);
    const customer = (n: string) => db.query<{ v: string }>(`select upsert_customer($1, $2, 'C', null, 'v1') as v`, [FOOD, `guest:${n}`]).then((r) => r.rows[0].v);
    const online = (who: string) => db.query(`select * from create_order($1, $2, $3, 'prepaid', '{}', $4::jsonb)`, [FOOD, who, pickup, JSON.stringify([{ menu_item_id: foreign, qty: 1 }])]);
    await expect(online(await customer("slot-a"))).resolves.toBeTruthy();
    await expect(online(await customer("slot-b"))).rejects.toMatchObject({ code: "P0003" });
  });
});

describe("counter payments", () => {
  it("takes split payments until the balance is zero, then sends the order to the kitchen", async () => {
    const order = await sell(STAFF, [{ menu_item_id: rice, qty: 2 }, { menu_item_id: soup, qty: 1 }]);
    expect((await pay(STAFF, order.id, "cash", 10000, 50000)).status).toBe("pending_payment");
    expect((await pay(OWNER, order.id, "promptpay", 13000)).status).toBe("wait");
    const rows = await db.query<{ method: string; amount_satang: number; received_satang: number | null; change_satang: number | null; recorded_by: string }>(
      `select method, amount_satang, received_satang, change_satang, recorded_by from order_counter_payments where order_id = $1 order by created_at, amount_satang`,
      [order.id],
    );
    expect(rows.rows).toEqual([
      { method: "cash", amount_satang: 10000, received_satang: 50000, change_satang: 40000, recorded_by: STAFF },
      { method: "promptpay", amount_satang: 13000, received_satang: null, change_satang: null, recorded_by: OWNER },
    ]);
    const visible = await as(KITCHEN, () => db.query<{ status: string }>(`select status from orders where id = $1`, [order.id]));
    expect(visible.rows[0].status).toBe("wait");
    await expect(pay(STAFF, order.id, "cash", 100)).rejects.toMatchObject({ code: "P0007" });
  });

  it("rejects overpaying the balance, zero amounts and cash received below the amount", async () => {
    const order = await sell(STAFF, [{ menu_item_id: rice, qty: 1 }]);
    await expect(pay(STAFF, order.id, "cash", 5600, 10000)).rejects.toMatchObject({ code: "P0026" });
    await expect(pay(STAFF, order.id, "promptpay", 0)).rejects.toMatchObject({ code: "P0026" });
    await expect(pay(STAFF, order.id, "cash", 5500, 5000)).rejects.toMatchObject({ code: "23514" });
    await expect(pay(STAFF, order.id, "card", 5500)).rejects.toMatchObject({ code: "23514" });
    await pay(STAFF, order.id, "cash", 3000);
    await expect(pay(STAFF, order.id, "promptpay", 2600)).rejects.toMatchObject({ code: "P0026" });
    expect((await pay(STAFF, order.id, "promptpay", 2500)).status).toBe("wait");
  });

  it("cancels an unpaid counter order but not online or paid ones", async () => {
    const order = await sell(STAFF, [{ menu_item_id: rice, qty: 1 }]);
    const cancelled = await as(STAFF, () => db.query<{ status: string }>(`select status from cancel_counter_order($1)`, [order.id]));
    expect(cancelled.rows[0].status).toBe("cancelled");
    await expect(pay(STAFF, order.id, "cash", 5500)).rejects.toMatchObject({ code: "P0007" });
    const paid = await sell(STAFF, [{ menu_item_id: rice, qty: 1 }]);
    await pay(STAFF, paid.id, "cash", 5500);
    await expect(as(STAFF, () => db.query(`select cancel_counter_order($1)`, [paid.id]))).rejects.toMatchObject({ code: "P0007" });
  });

  it("cancels earlier days' counter orders that took no money when the next counter order is made", async () => {
    const stale = async (queue: number) =>
      (await db.query<{ id: string }>(
        `insert into orders (shop_id, business_date, queue_no, pickup_at, status, pay_method, total_satang, source)
         values ($1, (now() at time zone 'Asia/Bangkok')::date - 1, $2, now() - interval '1 day', 'pending_payment', 'prepaid', 5500, 'walkin') returning id`,
        [SHOP, queue],
      )).rows[0].id;
    const untouched = await stale(901);
    const partlyPaid = await stale(902);
    await db.query(`insert into order_counter_payments (shop_id, order_id, method, amount_satang, received_satang, recorded_by) values ($1, $2, 'cash', 2000, 2000, $3)`, [SHOP, partlyPaid, STAFF]);
    const today = await sell(STAFF, [{ menu_item_id: rice, qty: 1 }]);
    await sell(STAFF, [{ menu_item_id: rice, qty: 1 }]);
    const statuses = await db.query<{ id: string; status: string }>(`select id, status from orders where id = any($1::uuid[])`, [[untouched, partlyPaid, today.id]]);
    expect(Object.fromEntries(statuses.rows.map((r) => [r.id, r.status]))).toEqual({ [untouched]: "cancelled", [partlyPaid]: "pending_payment", [today.id]: "pending_payment" });
  });

  it("does not notify the shop LINE about its own counter sales and keeps online orders requiring a customer", async () => {
    await db.exec(`update shops set line_notify_user_id = 'U${"c".repeat(32)}', line_channel_id = 'chan', line_token_secret_id = gen_random_uuid() where id = '${SHOP}'`);
    const order = await sell(STAFF, [{ menu_item_id: rice, qty: 1 }]);
    await pay(STAFF, order.id, "cash", 5500);
    const outbox = await db.query(`select 1 from notifications_outbox where shop_id = $1 and template = 'shop_order_new'`, [SHOP]);
    expect(outbox.rows).toHaveLength(0);
    await expect(
      db.query(`insert into orders (shop_id, business_date, queue_no, pickup_at, pay_method, total_satang) values ($1, current_date, 9999, now(), 'prepaid', 0)`, [SHOP]),
    ).rejects.toMatchObject({ code: "23514" });
  });
});
