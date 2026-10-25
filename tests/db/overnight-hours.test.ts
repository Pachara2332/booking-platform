import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, bangkokAt, createDb, FOOD, SALON } from "./harness";

const OWNER = "dddddddd-0000-4000-8000-000000000011";
let db: PGlite;

async function code(sql: string, params: unknown[] = []) {
  try {
    await db.query(sql, params);
  } catch (error) {
    return (error as { code?: string }).code;
  }
  return "ok";
}

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}');
    insert into shop_members (shop_id, user_id, role) values
      ('${FOOD}', '${OWNER}', 'owner'), ('${SALON}', '${OWNER}', 'owner');
  `);
});

describe("food overnight hours", () => {
  it("lets food owners save overnight and explicitly all-day schedules", async () => {
    const days = [
      { weekday: 0, opens: "18:00", closes: "02:00", is_24_hours: false },
      { weekday: 1, opens: "00:00", closes: "00:00", is_24_hours: true },
    ];
    await asUser(db, OWNER, async () => {
      await db.query(`select set_opening_hours($1, $2::jsonb)`, [FOOD, JSON.stringify(days)]);
      expect(await code(`select set_opening_hours($1, $2::jsonb)`, [SALON, JSON.stringify([days[1]])])).toBe("P0001");
    });
    const rows = await db.query(`select weekday, opens::text, closes::text, is_24_hours from opening_hours where shop_id = $1 order by weekday`, [FOOD]);
    expect(rows.rows).toEqual([
      { weekday: 0, opens: "18:00:00", closes: "02:00:00", is_24_hours: false },
      { weekday: 1, opens: "00:00:00", closes: "00:00:00", is_24_hours: true },
    ]);
  });

  it("accepts pickup in an overnight window and after midnight under the previous weekday", async () => {
    await db.query(`update opening_hours set opens = '18:00', closes = '02:00' where shop_id = $1 and weekday = 0`, [FOOD]);
    await db.query(`update opening_hours set opens = '10:30', closes = '14:00', is_24_hours = false where shop_id = $1 and weekday = 1`, [FOOD]);
    const afterMidnight = bangkokAt(7, "01:00", [1]);
    const previousDay = new Date(`${afterMidnight.slice(0, 10)}T12:00:00Z`);
    previousDay.setUTCDate(previousDay.getUTCDate() - 1);
    const closedDate = previousDay.toISOString().slice(0, 10);
    expect(await code(`select check_pickup($1, $2::timestamptz, 15)`, [FOOD, afterMidnight])).toBe("ok");
    expect((await db.query(`select (($1::timestamptz at time zone 'Asia/Bangkok')::date - 1)::text as previous_day, extract(dow from (($1::timestamptz at time zone 'Asia/Bangkok')::date - 1))::int as weekday`, [afterMidnight])).rows).toEqual([{ previous_day: closedDate, weekday: 0 }]);
    await db.query(`insert into shop_closures (shop_id, day) values ($1, $2::date)`, [FOOD, closedDate]);
    expect((await db.query(`select day::text from shop_closures where shop_id = $1 and day = $2::date`, [FOOD, closedDate])).rows).toEqual([{ day: closedDate }]);
    expect(await code(`select check_pickup($1, $2::timestamptz, 15)`, [FOOD, afterMidnight])).toBe("P0005");
    await db.query(`delete from shop_closures where shop_id = $1 and day = $2::date`, [FOOD, closedDate]);
  });

  it("accepts the last complete slot on an all-day schedule", async () => {
    await db.query(`update opening_hours set opens = '00:00', closes = '00:00', is_24_hours = true where shop_id = $1 and weekday = 0`, [FOOD]);
    const lastSlot = bangkokAt(7, "23:45", [0]);
    expect(await code(`select check_pickup($1, $2::timestamptz, 15)`, [FOOD, lastSlot])).toBe("ok");
  });
});
