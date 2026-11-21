import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, BARBER, createDb, SALON } from "./harness";

const OWNER = "dddddddd-0000-4000-8000-000000000001";
const STAFF = "dddddddd-0000-4000-8000-000000000002";
const OTHER_OWNER = "dddddddd-0000-4000-8000-000000000003";
let db: PGlite;

async function policy() {
  return (await db.query<{ cancel_policy: string | null }>(`select cancel_policy from shops where id = $1`, [SALON])).rows[0].cancel_policy;
}

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}'), ('${STAFF}'), ('${OTHER_OWNER}');
    insert into shop_members (shop_id, user_id, role) values ('${SALON}', '${OWNER}', 'owner'), ('${SALON}', '${STAFF}', 'staff'), ('${BARBER}', '${OTHER_OWNER}', 'owner');
  `);
});

describe("shop cancel policy", () => {
  it("starts empty and lets the owner set and clear it", async () => {
    expect(await policy()).toBeNull();
    await asUser(db, OWNER, async () => {
      const updated = await db.query(`update shops set cancel_policy = $2 where id = $1 returning id`, [SALON, "ยกเลิกก่อน 24 ชม. คืนมัดจำเต็มจำนวน\nไม่มาตามนัดไม่คืนมัดจำ"]);
      expect(updated.rows).toHaveLength(1);
    });
    expect(await policy()).toBe("ยกเลิกก่อน 24 ชม. คืนมัดจำเต็มจำนวน\nไม่มาตามนัดไม่คืนมัดจำ");
    await asUser(db, OWNER, async () => {
      await db.query(`update shops set cancel_policy = null where id = $1`, [SALON]);
    });
    expect(await policy()).toBeNull();
  });

  it("does not let staff or another shop's owner change it", async () => {
    for (const user of [STAFF, OTHER_OWNER]) {
      await asUser(db, user, async () => {
        const updated = await db.query(`update shops set cancel_policy = 'คืนเงินทุกกรณี' where id = $1 returning id`, [SALON]);
        expect(updated.rows).toHaveLength(0);
      });
    }
    expect(await policy()).toBeNull();
  });

  it("limits the length to 500 characters and rejects empty text", async () => {
    await db.query(`update shops set cancel_policy = $2 where id = $1`, [SALON, "ก".repeat(500)]);
    expect(await policy()).toHaveLength(500);
    for (const value of ["ก".repeat(501), ""]) {
      await expect(db.query(`update shops set cancel_policy = $2 where id = $1`, [SALON, value])).rejects.toMatchObject({ code: "23514" });
    }
    expect(await policy()).toHaveLength(500);
    await db.query(`update shops set cancel_policy = null where id = $1`, [SALON]);
  });
});
