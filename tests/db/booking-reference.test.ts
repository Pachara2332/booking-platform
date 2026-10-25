import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, bangkokAt, createDb, SALON } from "./harness";

const PHOTO_ID = "a0000000-0000-4000-8000-000000000001";

let db: PGlite;
let customer: string;
let otherCustomer: string;
let service: string;
let staff: string;

async function stagePhoto(id = PHOTO_ID, owner = customer) {
  await db.query(
    `insert into booking_reference_photos (id, shop_id, customer_id, object_path) values ($1, $2, $3, $4)`,
    [id, SALON, owner, `${SALON}/${owner}/${id}.jpg`],
  );
}

beforeAll(async () => {
  db = await createDb();
  customer = (await db.query<{ id: string }>(`select upsert_customer($1, 'guest:reference', 'ลูกค้าทรงผม', '0811111111', 'v1') as id`, [SALON])).rows[0].id;
  otherCustomer = (await db.query<{ id: string }>(`select upsert_customer($1, 'guest:other-reference', 'ลูกค้าอื่น', null, 'v1') as id`, [SALON])).rows[0].id;
  service = (await db.query<{ id: string }>(`select id from services where shop_id = $1 and sort = 1`, [SALON])).rows[0].id;
  staff = (await db.query<{ id: string }>(`select id from staff where shop_id = $1 and active limit 1`, [SALON])).rows[0].id;
});

describe("booking haircut requests and private photos", () => {
  it("attaches a staged photo and customer's request to the same booking", async () => {
    await db.query(`update services set accepts_reference_photo = true where id = $1`, [service]);
    await stagePhoto();
    const booking = (await db.query<{ id: string; customer_request: string }>(
      `select id, customer_request from create_booking_with_details($1, $2, $3, $4, $5, $6, $7)`,
      [SALON, customer, service, staff, bangkokAt(3, "10:00"), "รองทรงต่ำ ด้านบนเก็บความยาว", PHOTO_ID],
    )).rows[0];
    const photo = await db.query<{ booking_id: string; object_path: string }>(
      `select booking_id, object_path from booking_reference_photos where id = $1`,
      [PHOTO_ID],
    );
    expect(booking.customer_request).toBe("รองทรงต่ำ ด้านบนเก็บความยาว");
    expect(photo.rows[0]).toEqual({ booking_id: booking.id, object_path: `${SALON}/${customer}/${PHOTO_ID}.jpg` });
  });

  it("rejects a staged photo owned by another customer without creating a booking", async () => {
    const foreignPhoto = "a0000000-0000-4000-8000-000000000002";
    await stagePhoto(foreignPhoto, otherCustomer);
    const failure = await db.query<{ create_booking_with_details: string }>(
      `select create_booking_with_details($1, $2, $3, $4, $5, 'ขอทรงสั้น', $6)`,
      [SALON, customer, service, staff, bangkokAt(4, "10:00"), foreignPhoto],
    ).catch((error: { code?: string }) => error);
    expect(failure).toMatchObject({ code: "P0006" });
    expect((await db.query(`select id from bookings where starts_at = $1`, [bangkokAt(4, "10:00")])).rows).toHaveLength(0);
  });

  it("does not allow a photo on a service that has not enabled reference images", async () => {
    await db.query(`update services set accepts_reference_photo = false where id = $1`, [service]);
    const photoId = "a0000000-0000-4000-8000-000000000003";
    await stagePhoto(photoId);
    const failure = await db.query(
      `select create_booking_any_staff_with_details($1, $2, $3, $4, 'เก็บความยาวด้านบน', $5)`,
      [SALON, customer, service, bangkokAt(5, "10:00"), photoId],
    ).catch((error: { code?: string }) => error);
    expect(failure).toMatchObject({ code: "P0006" });
  });

  it("limits staff photo metadata to the member's own shop and excludes kitchen members", async () => {
    const staffUser = "b0000000-0000-4000-8000-000000000001";
    const kitchenUser = "b0000000-0000-4000-8000-000000000002";
    const otherShopUser = "b0000000-0000-4000-8000-000000000003";
    const photoId = "a0000000-0000-4000-8000-000000000007";
    await db.query(`insert into auth.users (id, email) values ($1, 'staff@test'), ($2, 'kitchen@test'), ($3, 'other@test')`, [staffUser, kitchenUser, otherShopUser]);
    await db.query(
      `insert into shop_members (shop_id, user_id, role) values ($1, $2, 'staff'), ($1, $3, 'kitchen'), ($4, $5, 'staff')`,
      [SALON, staffUser, kitchenUser, "22222222-2222-4222-8222-222222222222", otherShopUser],
    );
    await stagePhoto(photoId);
    await asUser(db, staffUser, async () => {
      expect((await db.query(`select id from booking_reference_photos where id = $1`, [photoId])).rows).toHaveLength(1);
    });
    await asUser(db, kitchenUser, async () => {
      expect((await db.query(`select id from booking_reference_photos where id = $1`, [photoId])).rows).toHaveLength(0);
    });
    await asUser(db, otherShopUser, async () => {
      expect((await db.query(`select id from booking_reference_photos where id = $1`, [photoId])).rows).toHaveLength(0);
    });
  });

  it("selects expired staged, cancelled, and old appointment photos for cleanup", async () => {
    await db.query(`update services set accepts_reference_photo = true where id = $1`, [service]);
    const stagedId = "a0000000-0000-4000-8000-000000000004";
    const cancelledId = "a0000000-0000-4000-8000-000000000005";
    const oldId = "a0000000-0000-4000-8000-000000000006";
    await stagePhoto(stagedId);
    await db.query(`update booking_reference_photos set created_at = now() - interval '2 hours' where id = $1`, [stagedId]);
    await stagePhoto(cancelledId);
    const cancelled = (await db.query<{ id: string }>(
      `select id from create_booking_with_details($1, $2, $3, $4, $5, '', $6)`,
      [SALON, customer, service, staff, bangkokAt(6, "10:00"), cancelledId],
    )).rows[0];
    await db.query(`update bookings set status = 'cancelled' where id = $1`, [cancelled.id]);
    await stagePhoto(oldId);
    const old = (await db.query<{ id: string }>(
      `select id from create_booking_with_details($1, $2, $3, $4, $5, '', $6)`,
      [SALON, customer, service, staff, bangkokAt(7, "10:00"), oldId],
    )).rows[0];
    await db.query(`update bookings set starts_at = now() - interval '32 days', ends_at = now() - interval '31 days' where id = $1`, [old.id]);
    const rows = await db.query<{ id: string }>(`select id from expired_booking_reference_photos()`);
    expect(rows.rows.map((row) => row.id)).toContain(stagedId);
    expect(rows.rows.map((row) => row.id)).toContain(cancelledId);
    expect(rows.rows.map((row) => row.id)).toContain(oldId);
  });
});
