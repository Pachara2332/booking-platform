import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb, FOOD, SALON } from "./harness";

const OWNER = "abababab-0000-4000-8000-000000000091";
let db: PGlite;

beforeAll(async () => {
  db = await createDb();
  await db.exec(`insert into auth.users (id) values ('${OWNER}'); insert into shop_members (shop_id, user_id, role) values ('${SALON}', '${OWNER}', 'owner')`);
});

describe("shop location", () => {
  it("stores valid coordinates and rejects partial or invalid locations", async () => {
    await asUser(db, OWNER, async () => {
      await db.query(`update shops set latitude = 13.7563, longitude = 100.5018, contact_name = 'เจ้าของร้าน' where id = $1`, [SALON]);
      await expect(db.query(`update shops set latitude = null where id = $1`, [SALON])).rejects.toMatchObject({ code: "23514" });
      await expect(db.query(`update shops set latitude = 91 where id = $1`, [SALON])).rejects.toMatchObject({ code: "23514" });
      const changed = await db.query(`update shops set latitude = 14, longitude = 100 where id = $1 returning id`, [FOOD]);
      expect(changed.rows).toHaveLength(0);
    });
  });
});
