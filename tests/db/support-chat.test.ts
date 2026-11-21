import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb } from "./harness";

const SHOP = "5c5c5c5c-5c5c-4c5c-8c5c-5c5c5c5c5c5c";
const OTHER_SHOP = "5d5d5d5d-5d5d-4d5d-8d5d-5d5d5d5d5d5d";
const OWNER = "abababab-0000-4000-8000-00000000bbb1";
const STAFF = "abababab-0000-4000-8000-00000000bbb2";
const OTHER_OWNER = "abababab-0000-4000-8000-00000000bbb3";
const ADMIN = "abababab-0000-4000-8000-00000000bbb4";
let db: PGlite;

async function as<T>(user: string, run: () => Promise<T>) {
  let out: T | undefined;
  await asUser(db, user, async () => {
    out = await run();
  });
  return out as T;
}

const send = (user: string, shop: string, fromAdmin: boolean, body: string) =>
  as(user, () => db.query(`insert into support_messages (shop_id, from_admin, body) values ($1, $2, $3)`, [shop, fromAdmin, body]));
const visible = (user: string, shop: string) =>
  as(user, () => db.query<{ body: string; read_at: string | null }>(`select body, read_at from support_messages where shop_id = $1 order by created_at`, [shop])).then((r) => r.rows);

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}'), ('${STAFF}'), ('${OTHER_OWNER}'), ('${ADMIN}');
    insert into platform_admins (user_id) values ('${ADMIN}');
    insert into shops (id, slug, type, name) values ('${SHOP}', 'chat-shop', 'salon', 'Chat Shop'), ('${OTHER_SHOP}', 'chat-other', 'food', 'Other Shop');
    insert into shop_members (shop_id, user_id, role) values ('${SHOP}', '${OWNER}', 'owner'), ('${SHOP}', '${STAFF}', 'staff'), ('${OTHER_SHOP}', '${OTHER_OWNER}', 'owner');
  `);
});

describe("support chat", () => {
  it("lets the owner and a platform admin talk in the shop thread", async () => {
    await send(OWNER, SHOP, false, "สวัสดีครับ ตั้งค่าพร้อมเพย์ไม่ได้");
    await send(ADMIN, SHOP, true, "ได้ครับ เดี๋ยวช่วยดูให้");
    expect((await visible(OWNER, SHOP)).map((m) => m.body)).toEqual(["สวัสดีครับ ตั้งค่าพร้อมเพย์ไม่ได้", "ได้ครับ เดี๋ยวช่วยดูให้"]);
    expect(await visible(ADMIN, SHOP)).toHaveLength(2);
  });

  it("hides the thread from staff and other shops' owners and blocks impersonation", async () => {
    expect(await visible(STAFF, SHOP)).toEqual([]);
    expect(await visible(OTHER_OWNER, SHOP)).toEqual([]);
    await expect(send(STAFF, SHOP, false, "staff")).rejects.toMatchObject({ code: "42501" });
    await expect(send(OTHER_OWNER, SHOP, false, "other shop")).rejects.toMatchObject({ code: "42501" });
    await expect(send(OWNER, SHOP, true, "pretend admin")).rejects.toMatchObject({ code: "42501" });
    await expect(send(OWNER, OTHER_SHOP, false, "wrong shop")).rejects.toMatchObject({ code: "42501" });
    await expect(as(OWNER, () => db.query(`insert into support_messages (shop_id, from_admin, body, sender_id) values ($1, false, 'forged', $2)`, [SHOP, ADMIN]))).rejects.toMatchObject({ code: "42501" });
    await expect(as(OWNER, () => db.query(`update support_messages set body = 'edited' where shop_id = $1`, [SHOP]))).resolves.toMatchObject({ affectedRows: 0 });
  });

  it("marks only the other side's messages as read", async () => {
    expect((await as(OWNER, () => db.query<{ n: number }>(`select mark_support_read($1) as n`, [SHOP]))).rows[0].n).toBe(1);
    const afterOwner = await visible(ADMIN, SHOP);
    expect(afterOwner.map((m) => m.read_at === null)).toEqual([true, false]);
    expect((await as(ADMIN, () => db.query<{ n: number }>(`select mark_support_read($1) as n`, [SHOP]))).rows[0].n).toBe(1);
    await expect(as(STAFF, () => db.query(`select mark_support_read($1)`, [SHOP]))).rejects.toMatchObject({ code: "42501" });
  });

  it("gives platform admins an inbox with unread counts and refuses everyone else", async () => {
    await send(OTHER_OWNER, OTHER_SHOP, false, "ขอเปลี่ยนชื่อร้าน");
    const rows = (await as(ADMIN, () => db.query<{ shop_slug: string; unread: number; last_body: string }>(`select shop_slug, unread, last_body from admin_support_inbox()`))).rows;
    expect(rows.map((r) => [r.shop_slug, Number(r.unread), r.last_body])).toEqual([["chat-other", 1, "ขอเปลี่ยนชื่อร้าน"], ["chat-shop", 0, "ได้ครับ เดี๋ยวช่วยดูให้"]]);
    await expect(as(OWNER, () => db.query(`select * from admin_support_inbox()`))).rejects.toMatchObject({ code: "42501" });
  });

  it("rejects empty or oversized messages", async () => {
    await expect(send(OWNER, SHOP, false, "")).rejects.toMatchObject({ code: "23514" });
    await expect(send(OWNER, SHOP, false, "x".repeat(2001))).rejects.toMatchObject({ code: "23514" });
  });
});
