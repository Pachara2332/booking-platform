import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb, SALON } from "./harness";

const ADMIN = "eeeeeeee-0000-4000-8000-000000000001";
const OWNER = "eeeeeeee-0000-4000-8000-000000000002";
let db: PGlite;

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${ADMIN}'), ('${OWNER}');
    insert into platform_admins (user_id) values ('${ADMIN}');
    insert into shop_members (shop_id, user_id, role) values ('${SALON}', '${OWNER}', 'owner');
    insert into auth_events (event, email_hash, email_masked, error_code) values ('code_failed', 'h1', 'ow***@example.com', 'over_email_send_rate_limit');
  `);
});

describe("auth_events", () => {
  it("is readable by platform admins only", async () => {
    await asUser(db, ADMIN, async () => {
      expect((await db.query(`select * from auth_events`)).rows).toHaveLength(1);
    });
    await asUser(db, OWNER, async () => {
      expect((await db.query(`select * from auth_events`)).rows).toHaveLength(0);
    });
    await asUser(db, null, async () => {
      expect((await db.query(`select * from auth_events`)).rows).toHaveLength(0);
    });
  });

  it("cannot be written by signed-in users", async () => {
    await asUser(db, ADMIN, async () => {
      await expect(db.query(`insert into auth_events (event, email_hash, email_masked) values ('logout', 'x', 'x')`)).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("only accepts known events", async () => {
    await expect(db.query(`insert into auth_events (event, email_hash, email_masked) values ('hacked', 'x', 'x')`)).rejects.toMatchObject({ code: "23514" });
  });
});
