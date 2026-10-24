import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, BARBER, createDb, SALON } from "./harness";

const ADMIN = "ffffffff-0000-4000-8000-000000000001";
const OWNER_A = "ffffffff-0000-4000-8000-000000000002";
const OWNER_B = "ffffffff-0000-4000-8000-000000000003";
const STAFF_A = "ffffffff-0000-4000-8000-000000000004";
const SHARED = "ffffffff-0000-4000-8000-000000000005";
let db: PGlite;

const can = async (actor: string, shop: string, target: string) =>
  (await db.query<{ v: boolean }>(`select can_manage_account($1, $2, $3) as v`, [actor, shop, target])).rows[0].v;

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id, email) values
      ('${ADMIN}', 'admin@x.co'), ('${OWNER_A}', 'a@x.co'), ('${OWNER_B}', 'b@x.co'), ('${STAFF_A}', 's@x.co'), ('${SHARED}', 'shared@x.co');
    insert into platform_admins (user_id) values ('${ADMIN}');
    insert into shop_members (shop_id, user_id, role) values
      ('${SALON}', '${OWNER_A}', 'owner'), ('${BARBER}', '${OWNER_B}', 'owner'),
      ('${SALON}', '${STAFF_A}', 'staff'), ('${SALON}', '${SHARED}', 'staff'), ('${BARBER}', '${SHARED}', 'staff');
    insert into account_flags (user_id, must_change_password) values ('${STAFF_A}', true), ('${OWNER_A}', false);
  `);
});

describe("account flags", () => {
  it("each user reads only their own flag and cannot write it", async () => {
    await asUser(db, STAFF_A, async () => {
      expect((await db.query(`select * from account_flags`)).rows).toEqual([expect.objectContaining({ user_id: STAFF_A, must_change_password: true })]);
      const r = await db.query(`update account_flags set must_change_password = false where user_id = $1`, [STAFF_A]);
      expect(r.affectedRows).toBe(0);
    });
  });
});

describe("shop_member_list", () => {
  it("shows emails of members to the shop owner only", async () => {
    await asUser(db, OWNER_A, async () => {
      const rows = (await db.query<{ email: string }>(`select * from shop_member_list($1)`, [SALON])).rows;
      expect(rows.map((r) => r.email).sort()).toEqual(["a@x.co", "s@x.co", "shared@x.co"]);
      expect((await db.query(`select * from shop_member_list($1)`, [BARBER])).rows).toHaveLength(0);
    });
    await asUser(db, STAFF_A, async () => {
      expect((await db.query(`select * from shop_member_list($1)`, [SALON])).rows).toHaveLength(0);
    });
  });
});

describe("can_manage_account", () => {
  it("lets an owner manage staff who only work in their shops", async () => {
    expect(await can(OWNER_A, SALON, STAFF_A)).toBe(true);
  });

  it("blocks managing staff shared with another owner's shop, other owners, self and admins", async () => {
    expect(await can(OWNER_A, SALON, SHARED)).toBe(false);
    expect(await can(OWNER_A, SALON, OWNER_A)).toBe(false);
    expect(await can(OWNER_A, BARBER, OWNER_B)).toBe(false);
    expect(await can(OWNER_A, SALON, ADMIN)).toBe(false);
  });

  it("lets platform admins manage anyone", async () => {
    expect(await can(ADMIN, BARBER, OWNER_B)).toBe(true);
  });

  it("is not callable by clients", async () => {
    await asUser(db, OWNER_A, async () => {
      await expect(db.query(`select can_manage_account($1, $2, $3)`, [OWNER_A, SALON, STAFF_A])).rejects.toMatchObject({ code: "42501" });
    });
  });
});
