import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb, FOOD, SALON } from "./harness";

const OWNER = "aaaaaaaa-0000-4000-8000-000000000011";
const STAFF = "aaaaaaaa-0000-4000-8000-000000000012";
const FOREIGN_OWNER = "aaaaaaaa-0000-4000-8000-000000000013";
const PLATFORM_ADMIN = "aaaaaaaa-0000-4000-8000-000000000014";
let db: PGlite;

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}'), ('${STAFF}'), ('${FOREIGN_OWNER}'), ('${PLATFORM_ADMIN}');
    insert into shop_members (shop_id, user_id, role) values
      ('${SALON}', '${OWNER}', 'owner'),
      ('${SALON}', '${STAFF}', 'staff'),
      ('${FOOD}', '${FOREIGN_OWNER}', 'owner');
    insert into platform_admins (user_id) values ('${PLATFORM_ADMIN}');
  `);
});

beforeEach(async () => {
  await db.query(`update shops set address = null, phone = null, logo_path = null, banner_path = null where id = $1`, [SALON]);
  await db.query(`delete from storage.objects where bucket_id = 'shop-logos'`);
  await db.query(`delete from storage.objects where bucket_id = 'shop-banners'`);
  await db.query(`delete from storage.objects where bucket_id = 'shop-payment-qrs'`);
});

describe("shop branding", () => {
  it("lets an owner publish shop contact details and a logo path", async () => {
    await asUser(db, OWNER, async () => {
      await db.query(
        `update shops set address = $2, phone = $3, logo_path = $4 where id = $1`,
        [SALON, "12 ถนนตัวอย่าง กรุงเทพฯ", "+66 81 234 5678", `${SALON}/logo.webp`],
      );
    });
    const r = await db.query<{ address: string; phone: string; logo_path: string }>(
      `select address, phone, logo_path from shops where id = $1`, [SALON],
    );
    expect(r.rows[0]).toEqual({ address: "12 ถนนตัวอย่าง กรุงเทพฯ", phone: "+66 81 234 5678", logo_path: `${SALON}/logo.webp` });
  });

  it("prevents staff from changing public shop branding", async () => {
    await asUser(db, STAFF, async () => {
      await db.query(`update shops set address = 'ที่อยู่ที่ไม่ได้รับอนุญาต' where id = $1`, [SALON]);
    });
    const r = await db.query<{ address: string | null }>(`select address from shops where id = $1`, [SALON]);
    expect(r.rows[0].address).toBeNull();
  });

  it("limits logo uploads to the owning shop and allows only raster image types", async () => {
    const bucket = await db.query<{ public: boolean; file_size_limit: number; allowed_mime_types: string[] }>(
      `select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'shop-logos'`,
    );
    expect(bucket.rows[0]).toEqual({ public: true, file_size_limit: 2097152, allowed_mime_types: ["image/jpeg", "image/png", "image/webp"] });
    await asUser(db, OWNER, async () => {
      await db.query(`insert into storage.objects (bucket_id, name) values ('shop-logos', $1)`, [`${SALON}/logo.webp`]);
    });
    await expect(asUser(db, STAFF, async () => {
      await db.query(`insert into storage.objects (bucket_id, name) values ('shop-logos', $1)`, [`${SALON}/other.webp`]);
    })).rejects.toMatchObject({ code: "42501" });
  });

  it("stores an optional cover image path on the shop", async () => {
    await asUser(db, OWNER, async () => {
      await db.query(`update shops set banner_path = $2 where id = $1`, [SALON, `${SALON}/cover.webp`]);
    });
    const r = await db.query<{ banner_path: string | null }>(`select banner_path from shops where id = $1`, [SALON]);
    expect(r.rows[0].banner_path).toBe(`${SALON}/cover.webp`);
  });

  it("limits cover images to one MiB and grants storage access only to that shop's owner", async () => {
    const bucket = await db.query<{ public: boolean; file_size_limit: number; allowed_mime_types: string[] }>(
      `select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'shop-banners'`,
    );
    expect(bucket.rows[0]).toEqual({ public: true, file_size_limit: 1048576, allowed_mime_types: ["image/jpeg", "image/png", "image/webp"] });
    await asUser(db, OWNER, async () => {
      await db.query(`insert into storage.objects (bucket_id, name) values ('shop-banners', $1)`, [`${SALON}/cover.webp`]);
    });
    await expect(asUser(db, STAFF, async () => {
      await db.query(`insert into storage.objects (bucket_id, name) values ('shop-banners', $1)`, [`${SALON}/staff.webp`]);
    })).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(db, FOREIGN_OWNER, async () => {
      await db.query(`insert into storage.objects (bucket_id, name) values ('shop-banners', $1)`, [`${SALON}/foreign.webp`]);
    })).rejects.toMatchObject({ code: "42501" });
  });

  it("lets a platform admin manage brand and payment QR files for any shop", async () => {
    await asUser(db, PLATFORM_ADMIN, async () => {
      await db.query(`insert into storage.objects (bucket_id, name) values ('shop-logos', $1)`, [`${FOOD}/logo.webp`]);
      await db.query(`insert into storage.objects (bucket_id, name) values ('shop-banners', $1)`, [`${FOOD}/banner.webp`]);
      await db.query(`insert into storage.objects (bucket_id, name) values ('shop-payment-qrs', $1)`, [`${FOOD}/payment-qr.png`]);
      await db.query(`update storage.objects set name = $2 where bucket_id = 'shop-logos' and name = $1`, [`${FOOD}/logo.webp`, `${FOOD}/new-logo.webp`]);
      await db.query(`update storage.objects set name = $2 where bucket_id = 'shop-banners' and name = $1`, [`${FOOD}/banner.webp`, `${FOOD}/new-banner.webp`]);
      await db.query(`delete from storage.objects where bucket_id = 'shop-logos' and name = $1`, [`${FOOD}/new-logo.webp`]);
      await db.query(`delete from storage.objects where bucket_id = 'shop-banners' and name = $1`, [`${FOOD}/new-banner.webp`]);
      await db.query(`delete from storage.objects where bucket_id = 'shop-payment-qrs' and name = $1`, [`${FOOD}/payment-qr.png`]);
    });
  });
});
