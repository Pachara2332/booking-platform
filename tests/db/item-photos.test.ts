import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb, FOOD, SALON } from "./harness";

const OWNER = "aaaaaaaa-0000-4000-8000-000000000021";
const STAFF = "aaaaaaaa-0000-4000-8000-000000000022";
const KITCHEN = "aaaaaaaa-0000-4000-8000-000000000023";
const FOOD_OWNER = "aaaaaaaa-0000-4000-8000-000000000025";
let db: PGlite;
let serviceId: string;
let menuItemId: string;

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}'), ('${STAFF}'), ('${KITCHEN}'), ('${FOOD_OWNER}');
    insert into shop_members (shop_id, user_id, role) values
      ('${SALON}', '${OWNER}', 'owner'),
      ('${SALON}', '${STAFF}', 'staff'),
      ('${FOOD}', '${FOOD_OWNER}', 'owner'),
      ('${FOOD}', '${KITCHEN}', 'kitchen');
  `);
  serviceId = (await db.query<{ id: string }>(`insert into services (shop_id, name, duration_min, price_satang) values ($1, 'ตัดผม', 30, 20000) returning id`, [SALON])).rows[0].id;
  menuItemId = (await db.query<{ id: string }>(`insert into menu_items (shop_id, name, price_satang) values ($1, 'ข้าวผัด', 5000) returning id`, [FOOD])).rows[0].id;
});

beforeEach(async () => {
  await db.query(`update services set photo_path = null where id = $1`, [serviceId]);
  await db.query(`update menu_items set photo_path = null where id = $1`, [menuItemId]);
  await db.query(`delete from storage.objects where bucket_id = 'item-photos'`);
});

describe("service and menu photos", () => {
  it("uses a public one MiB raster image bucket", async () => {
    const bucket = await db.query<{ public: boolean; file_size_limit: number; allowed_mime_types: string[] }>(
      `select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'item-photos'`,
    );
    expect(bucket.rows[0]).toEqual({ public: true, file_size_limit: 1048576, allowed_mime_types: ["image/jpeg", "image/png", "image/webp"] });
  });

  it("lets the owner store photos in the shop folder and set the photo path", async () => {
    await asUser(db, OWNER, async () => {
      await db.query(`insert into storage.objects (bucket_id, name) values ('item-photos', $1)`, [`${SALON}/cut.webp`]);
      await db.query(`update services set photo_path = $2 where id = $1`, [serviceId, `${SALON}/cut.webp`]);
    });
    await asUser(db, FOOD_OWNER, async () => {
      await db.query(`update menu_items set photo_path = $2 where id = $1`, [menuItemId, `${FOOD}/rice.webp`]);
    });
    expect((await db.query<{ photo_path: string }>(`select photo_path from services where id = $1`, [serviceId])).rows[0].photo_path).toBe(`${SALON}/cut.webp`);
    expect((await db.query<{ photo_path: string }>(`select photo_path from menu_items where id = $1`, [menuItemId])).rows[0].photo_path).toBe(`${FOOD}/rice.webp`);
  });

  it("refuses photo uploads from staff and owners of other shops", async () => {
    await expect(asUser(db, STAFF, async () => {
      await db.query(`insert into storage.objects (bucket_id, name) values ('item-photos', $1)`, [`${SALON}/staff.webp`]);
    })).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(db, FOOD_OWNER, async () => {
      await db.query(`insert into storage.objects (bucket_id, name) values ('item-photos', $1)`, [`${SALON}/foreign.webp`]);
    })).rejects.toMatchObject({ code: "42501" });
  });

  it("does not let staff or kitchen change photo paths", async () => {
    await asUser(db, STAFF, async () => {
      await db.query(`update services set photo_path = 'x/y.webp' where id = $1`, [serviceId]);
    });
    expect((await db.query<{ photo_path: string | null }>(`select photo_path from services where id = $1`, [serviceId])).rows[0].photo_path).toBeNull();
    await expect(asUser(db, KITCHEN, async () => {
      await db.query(`update menu_items set photo_path = 'x/y.webp' where id = $1`, [menuItemId]);
    })).rejects.toMatchObject({ code: "42501" });
  });
});
