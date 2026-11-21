import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, bangkokAt, createDb, FOOD, FOOD_DAYS } from "./harness";

const FOOD_OWNER = "eeeeeeee-0000-4000-8000-000000000001";
const FOOD_KITCHEN = "eeeeeeee-0000-4000-8000-000000000002";
const OTHER_OWNER = "eeeeeeee-0000-4000-8000-000000000003";
const OTHER_FOOD = "eeeeeeee-1111-4000-8000-000000000001";
let db: PGlite;
let customer: string;
let item: string;
let plain: string;
let spice: string;
let mild: string;
let hot: string;
let size: string;
let large: string;
let extras: string;
let egg: string;
let sausage: string;
let otherItemChoice: string;
let otherShopChoice: string;

async function code(sql: string, params: unknown[] = []) {
  try {
    await db.query(sql, params);
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return "ok";
}

const lines = (rows: unknown[]) =>
  `select * from create_order('${FOOD}', '${customer}', '${bangkokAt(2, "11:00", FOOD_DAYS)}', 'prepaid', '{}', '${JSON.stringify(rows)}'::jsonb)`;

async function insertId(sql: string, params: unknown[]) {
  return (await db.query<{ id: string }>(`${sql} returning id`, params)).rows[0].id;
}

beforeAll(async () => {
  db = await createDb();
  await db.query(`update shops set deposits_enabled = true where id = $1`, [FOOD]);
  await db.query(`update pickup_settings set capacity = 500 where shop_id = $1`, [FOOD]);
  await db.exec(`
    insert into shops (id, slug, type, name, phone) values ('${OTHER_FOOD}', 'other-food', 'food', 'Other', '0000000000');
    insert into auth.users (id) values ('${FOOD_OWNER}'), ('${FOOD_KITCHEN}'), ('${OTHER_OWNER}');
    insert into shop_members (shop_id, user_id, role) values
      ('${FOOD}', '${FOOD_OWNER}', 'owner'),
      ('${FOOD}', '${FOOD_KITCHEN}', 'kitchen'),
      ('${OTHER_FOOD}', '${OTHER_OWNER}', 'owner');
  `);
  customer = (await db.query<{ v: string }>(`select upsert_customer($1, 'guest:opt', 'O', null, 'v1') as v`, [FOOD])).rows[0].v;
  item = await insertId(`insert into menu_items (shop_id, name, price_satang) values ($1, 'กะเพรา', 5000)`, [FOOD]);
  plain = await insertId(`insert into menu_items (shop_id, name, price_satang) values ($1, 'น้ำเปล่า', 1000)`, [FOOD]);
  spice = await insertId(`insert into menu_option_groups (shop_id, menu_item_id, name, min_select, max_select, sort) values ($1, $2, 'ความเผ็ด', 1, 1, 1)`, [FOOD, item]);
  mild = await insertId(`insert into menu_option_choices (shop_id, group_id, name) values ($1, $2, 'เผ็ดน้อย')`, [FOOD, spice]);
  hot = await insertId(`insert into menu_option_choices (shop_id, group_id, name) values ($1, $2, 'เผ็ดมาก')`, [FOOD, spice]);
  size = await insertId(`insert into menu_option_groups (shop_id, menu_item_id, name, min_select, max_select, sort) values ($1, $2, 'ขนาด', 0, 1, 2)`, [FOOD, item]);
  large = await insertId(`insert into menu_option_choices (shop_id, group_id, name, price_delta_satang) values ($1, $2, 'พิเศษ', 1000)`, [FOOD, size]);
  extras = await insertId(`insert into menu_option_groups (shop_id, menu_item_id, name, min_select, max_select, sort) values ($1, $2, 'เพิ่ม', 0, 2, 3)`, [FOOD, item]);
  egg = await insertId(`insert into menu_option_choices (shop_id, group_id, name, price_delta_satang, sort) values ($1, $2, 'ไข่ดาว', 1000, 1)`, [FOOD, extras]);
  sausage = await insertId(`insert into menu_option_choices (shop_id, group_id, name, price_delta_satang, sort) values ($1, $2, 'ไส้กรอก', 1500, 2)`, [FOOD, extras]);
  await db.query(`insert into menu_option_choices (shop_id, group_id, name, price_delta_satang, sort) values ($1, $2, 'กุนเชียง', 1500, 3)`, [FOOD, extras]);
  const otherGroup = await insertId(`insert into menu_option_groups (shop_id, menu_item_id, name) values ($1, $2, 'น้ำแข็ง')`, [FOOD, plain]);
  otherItemChoice = await insertId(`insert into menu_option_choices (shop_id, group_id, name) values ($1, $2, 'ไม่ใส่น้ำแข็ง')`, [FOOD, otherGroup]);
  const otherShopItem = await insertId(`insert into menu_items (shop_id, name, price_satang) values ($1, 'ข้าวผัด', 4000)`, [OTHER_FOOD]);
  const otherShopGroup = await insertId(`insert into menu_option_groups (shop_id, menu_item_id, name) values ($1, $2, 'ไข่')`, [OTHER_FOOD, otherShopItem]);
  otherShopChoice = await insertId(`insert into menu_option_choices (shop_id, group_id, name) values ($1, $2, 'ไข่เจียว')`, [OTHER_FOOD, otherShopGroup]);
});

describe("menu item options", () => {
  it("prices options on the server and keeps each option set on its own line", async () => {
    const order = (await db.query<{ id: string; total_satang: number }>(lines([
      { menu_item_id: item, qty: 2, choice_ids: [hot, large, egg, sausage], note: "  แยกไข่  " },
      { menu_item_id: item, qty: 1, choice_ids: [mild] },
      { menu_item_id: plain, qty: 1 },
    ]))).rows[0];
    expect(order.total_satang).toBe(2 * (5000 + 1000 + 1000 + 1500) + 5000 + 1000);
    const items = (await db.query<{ unit_price_satang: number; qty: number; options: { group: string; name: string; price_satang: number }[]; note: string | null }>(
      `select unit_price_satang, qty, options, note from order_items where order_id = $1 order by unit_price_satang desc`, [order.id],
    )).rows;
    expect(items).toHaveLength(3);
    expect(items[0]).toEqual({
      unit_price_satang: 8500,
      qty: 2,
      note: "แยกไข่",
      options: [
        { group: "ความเผ็ด", name: "เผ็ดมาก", price_satang: 0 },
        { group: "ขนาด", name: "พิเศษ", price_satang: 1000 },
        { group: "เพิ่ม", name: "ไข่ดาว", price_satang: 1000 },
        { group: "เพิ่ม", name: "ไส้กรอก", price_satang: 1500 },
      ],
    });
    expect(items[1]).toMatchObject({ unit_price_satang: 5000, options: [{ group: "ความเผ็ด", name: "เผ็ดน้อย", price_satang: 0 }], note: null });
    expect(items[2]).toMatchObject({ unit_price_satang: 1000, options: [], note: null });
  });

  it("rejects a missing required group and too many choices", async () => {
    expect(await code(lines([{ menu_item_id: item, qty: 1, choice_ids: [] }]))).toBe("P0004");
    expect(await code(lines([{ menu_item_id: item, qty: 1 }]))).toBe("P0004");
    expect(await code(lines([{ menu_item_id: item, qty: 1, choice_ids: [mild, hot] }]))).toBe("P0004");
    const third = (await db.query<{ id: string }>(`select id from menu_option_choices where group_id = $1 and name = 'กุนเชียง'`, [extras])).rows[0].id;
    expect(await code(lines([{ menu_item_id: item, qty: 1, choice_ids: [mild, egg, sausage, third] }]))).toBe("P0004");
    expect(await code(lines([{ menu_item_id: item, qty: 1, choice_ids: [mild, mild] }]))).toBe("P0001");
  });

  it("rejects choices from another item or another shop", async () => {
    expect(await code(lines([{ menu_item_id: item, qty: 1, choice_ids: [mild, otherItemChoice] }]))).toBe("P0004");
    expect(await code(lines([{ menu_item_id: item, qty: 1, choice_ids: [mild, otherShopChoice] }]))).toBe("P0004");
    expect(await code(lines([{ menu_item_id: plain, qty: 1, choice_ids: [mild] }]))).toBe("P0004");
  });

  it("rejects sold out choices and overlong notes", async () => {
    await db.query(`update menu_option_choices set sold_out = true where id = $1`, [egg]);
    expect(await code(lines([{ menu_item_id: item, qty: 1, choice_ids: [mild, egg] }]))).toBe("P0004");
    await db.query(`update menu_option_choices set sold_out = false where id = $1`, [egg]);
    expect(await code(lines([{ menu_item_id: item, qty: 1, choice_ids: [mild], note: "x".repeat(141) }]))).toBe("P0001");
    expect(await code(lines([{ menu_item_id: item, qty: 1, choice_ids: [mild], note: "x".repeat(140) }]))).toBe("ok");
  });

  it("keeps the ordered option snapshot after the menu changes", async () => {
    const order = (await db.query<{ id: string; total_satang: number }>(lines([{ menu_item_id: item, qty: 1, choice_ids: [mild, large] }]))).rows[0];
    await db.query(`update menu_option_choices set name = 'ใหญ่', price_delta_satang = 3000 where id = $1`, [large]);
    await db.query(`update menu_option_groups set name = 'ไซส์' where id = $1`, [size]);
    await db.query(`update menu_items set price_satang = 9000 where id = $1`, [item]);
    const row = (await db.query<{ unit_price_satang: number; options: unknown }>(`select unit_price_satang, options from order_items where order_id = $1`, [order.id])).rows[0];
    expect(row.unit_price_satang).toBe(6000);
    expect(row.options).toEqual([{ group: "ความเผ็ด", name: "เผ็ดน้อย", price_satang: 0 }, { group: "ขนาด", name: "พิเศษ", price_satang: 1000 }]);
    expect((await db.query<{ total_satang: number }>(`select total_satang from orders where id = $1`, [order.id])).rows[0].total_satang).toBe(6000);
    await db.query(`delete from menu_option_groups where id = $1`, [size]);
    expect((await db.query<{ options: unknown[] }>(`select options from order_items where order_id = $1`, [order.id])).rows[0].options).toHaveLength(2);
    await db.query(`update menu_items set price_satang = 5000 where id = $1`, [item]);
  });

  it("clears line notes when the customer is anonymized", async () => {
    const order = (await db.query<{ id: string }>(lines([{ menu_item_id: item, qty: 1, choice_ids: [mild], note: "ไม่ใส่ถั่ว" }]))).rows[0];
    await db.query(`update orders set status = 'cancelled' where customer_id = $1`, [customer]);
    expect((await db.query<{ v: boolean }>(`select anonymize_customer_profile($1, $2) as v`, [FOOD, customer])).rows[0].v).toBe(true);
    expect((await db.query<{ note: string | null }>(`select note from order_items where order_id = $1`, [order.id])).rows[0].note).toBeNull();
  });
});

describe("menu option permissions", () => {
  it("lets only the shop owner manage groups and choices", async () => {
    await asUser(db, FOOD_OWNER, async () => {
      const g = (await db.query<{ id: string }>(`insert into menu_option_groups (shop_id, menu_item_id, name) values ($1, $2, 'ซอส') returning id`, [FOOD, plain])).rows[0].id;
      await db.query(`insert into menu_option_choices (shop_id, group_id, name) values ($1, $2, 'ซอสพริก')`, [FOOD, g]);
      await db.query(`update menu_option_choices set sold_out = true where group_id = $1`, [g]);
      await db.query(`delete from menu_option_groups where id = $1`, [g]);
    });
    await asUser(db, FOOD_KITCHEN, async () => {
      expect((await db.query(`select id from menu_option_groups where id = $1`, [spice])).rows).toHaveLength(1);
      expect(await code(`insert into menu_option_groups (shop_id, menu_item_id, name) values ($1, $2, 'x')`, [FOOD, plain])).toBe("42501");
      expect((await db.query(`update menu_option_choices set sold_out = true where id = $1 returning id`, [mild])).rows).toHaveLength(0);
    });
  });

  it("hides and protects groups and choices from other shops", async () => {
    await asUser(db, OTHER_OWNER, async () => {
      expect((await db.query(`select id from menu_option_groups where shop_id = $1`, [FOOD])).rows).toHaveLength(0);
      expect((await db.query(`select id from menu_option_choices where shop_id = $1`, [FOOD])).rows).toHaveLength(0);
      expect(await code(`insert into menu_option_groups (shop_id, menu_item_id, name) values ($1, $2, 'x')`, [FOOD, item])).toBe("42501");
      expect(await code(`insert into menu_option_choices (shop_id, group_id, name) values ($1, $2, 'x')`, [FOOD, spice])).toBe("42501");
      expect((await db.query(`update menu_option_choices set sold_out = true where id = $1 returning id`, [mild])).rows).toHaveLength(0);
      expect((await db.query(`delete from menu_option_groups where id = $1 returning id`, [spice])).rows).toHaveLength(0);
    });
    await asUser(db, null, async () => {
      expect((await db.query(`select id from menu_option_groups`)).rows).toHaveLength(0);
      expect((await db.query(`select id from menu_option_choices`)).rows).toHaveLength(0);
    });
  });

  it("does not let a group point at another shop's menu item", async () => {
    const otherItem = (await db.query<{ id: string }>(`select id from menu_items where shop_id = $1`, [OTHER_FOOD])).rows[0].id;
    expect(await code(`insert into menu_option_groups (shop_id, menu_item_id, name) values ($1, $2, 'x')`, [FOOD, otherItem])).toBe("23503");
    expect(await code(`insert into menu_option_choices (shop_id, group_id, name) values ($1, $2, 'x')`, [OTHER_FOOD, spice])).toBe("23503");
  });
});
