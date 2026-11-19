import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb } from "./harness";

const A = "abababab-0000-4000-8000-0000000009a1";
const B = "abababab-0000-4000-8000-0000000009a2";
const OWNER = "abababab-0000-4000-8000-0000000009a3";
let db: PGlite;

const admins = async () => (await db.query<{ user_id: string; email: string }>(`select user_id, email from admin_list_platform_admins($1)`, [A])).rows;

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id, email) values ('${A}', 'a@example.com'), ('${B}', 'b@users.queuedesk.invalid'), ('${OWNER}', 'owner@example.com');
    insert into platform_admins (user_id) values ('${A}');
  `);
});

describe("platform admin management", () => {
  it("lets an admin list and add admins with an audit entry", async () => {
    expect(await admins()).toEqual([{ user_id: A, email: "a@example.com" }]);
    await db.query(`select admin_add_platform_admin($1, $2)`, [A, B]);
    await db.query(`select admin_add_platform_admin($1, $2)`, [A, B]);
    expect((await admins()).map((a) => a.user_id)).toEqual([A, B]);
    expect((await db.query(`select actor from audit_log where entity = 'platform_admin' and entity_id = $1`, [B])).rows[0]).toEqual({ actor: A });
  });

  it("refuses non-admins, removing yourself and removing the last admin", async () => {
    await expect(db.query(`select admin_add_platform_admin($1, $2)`, [OWNER, OWNER])).rejects.toMatchObject({ code: "42501" });
    await expect(db.query(`select * from admin_list_platform_admins($1)`, [OWNER])).rejects.toMatchObject({ code: "42501" });
    await expect(db.query(`select admin_remove_platform_admin($1, $2)`, [A, A])).rejects.toMatchObject({ code: "P0025" });
    await db.query(`select admin_remove_platform_admin($1, $2)`, [B, A]);
    expect((await db.query(`select user_id from platform_admins`)).rows).toEqual([{ user_id: B }]);
    await expect(db.query(`select admin_remove_platform_admin($1, $2)`, [B, B])).rejects.toMatchObject({ code: "P0025" });
  });

  it("is not callable by signed-in users", async () => {
    await asUser(db, B, async () => {
      await expect(db.query(`select admin_add_platform_admin($1, $2)`, [B, OWNER])).rejects.toMatchObject({ code: "42501" });
    });
  });
});
