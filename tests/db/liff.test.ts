import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb, FOOD, SALON } from "./harness";

let db: PGlite;
const OWNER_SALON = "dddddddd-0000-4000-8000-000000000001";

beforeAll(async () => {
  db = await createDb();
  await db.exec(`insert into auth.users (id) values ('${OWNER_SALON}'); insert into shop_members (shop_id, user_id, role) values ('${SALON}', '${OWNER_SALON}', 'owner')`);
});

describe("LINE customer linking", () => {
  it("keeps the guest customer and its booking when LINE is linked", async () => {
    await db.query(`update shops set liff_id = '1234567890-AbCdEfGh', liff_channel_id = '1234567890' where id = $1`, [SALON]);
    const guest = await db.query<{ id: string }>(
      `insert into customers (shop_id, line_user_id, display_name) values ($1, $2, 'Guest') returning id`,
      [SALON, "guest:11111111-1111-4111-8111-111111111199"],
    );
    const guestId = guest.rows[0].id;
    const staff = await db.query<{ id: string }>(`select id from staff where shop_id = $1 limit 1`, [SALON]);
    const service = await db.query<{ id: string }>(`select id from services where shop_id = $1 limit 1`, [SALON]);
    await db.query(
      `insert into bookings (shop_id, customer_id, staff_id, service_id, starts_at, ends_at, status, price_satang, code)
       values ($1, $2, $3, $4, '2032-01-01T03:00:00Z', '2032-01-01T04:00:00Z', 'confirmed', 10000, 'line1')`,
      [SALON, guestId, staff.rows[0].id, service.rows[0].id],
    );

    const linked = await db.query<{ link_guest_customer: string }>(
      `select link_guest_customer($1, $2, $3)`,
      [SALON, "guest:11111111-1111-4111-8111-111111111199", "Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"],
    );
    expect(linked.rows[0].link_guest_customer).toBe(guestId);
    const customer = await db.query<{ line_user_id: string }>(`select line_user_id from customers where id = $1`, [guestId]);
    expect(customer.rows[0].line_user_id).toBe("Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    const booking = await db.query<{ customer_id: string }>(`select customer_id from bookings where code = 'line1'`);
    expect(booking.rows[0].customer_id).toBe(guestId);
  });

  it("merges guest orders into an existing LINE customer in the same shop", async () => {
    await db.query(`update shops set liff_id = '1234567890-FoOdAbCd', liff_channel_id = '1234567890' where id = $1`, [FOOD]);
    const guest = await db.query<{ id: string }>(
      `insert into customers (shop_id, line_user_id, phone) values ($1, $2, '0812345678') returning id`,
      [FOOD, "guest:22222222-2222-4222-8222-222222222299"],
    );
    const line = await db.query<{ id: string }>(
      `insert into customers (shop_id, line_user_id) values ($1, $2) returning id`,
      [FOOD, "Ubbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"],
    );
    await db.query(
      `insert into orders (shop_id, customer_id, business_date, queue_no, pickup_at, status, pay_method, total_satang)
       values ($1, $2, '2032-01-01', 99, '2032-01-01T05:00:00Z', 'wait', 'shop', 5000)`,
      [FOOD, guest.rows[0].id],
    );

    const linked = await db.query<{ link_guest_customer: string }>(
      `select link_guest_customer($1, $2, $3)`,
      [FOOD, "guest:22222222-2222-4222-8222-222222222299", "Ubbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"],
    );
    expect(linked.rows[0].link_guest_customer).toBe(line.rows[0].id);
    const order = await db.query<{ customer_id: string }>(`select customer_id from orders where queue_no = 99 and shop_id = $1`, [FOOD]);
    expect(order.rows[0].customer_id).toBe(line.rows[0].id);
    const old = await db.query(`select id from customers where id = $1`, [guest.rows[0].id]);
    expect(old.rows).toHaveLength(0);
    const customer = await db.query<{ phone: string }>(`select phone from customers where id = $1`, [line.rows[0].id]);
    expect(customer.rows[0].phone).toBe("0812345678");
  });

  it("does not merge guest and LINE histories when their verified phones differ", async () => {
    const guestIdentity = "guest:22222222-2222-4222-8222-222222222298";
    const lineIdentity = "Ubbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const guest = await db.query<{ upsert_customer: string }>(
      `select upsert_customer($1, $2, 'Guest', null, 'test-v1')`, [SALON, guestIdentity],
    );
    const line = await db.query<{ upsert_customer: string }>(
      `select upsert_customer($1, $2, 'LINE', null, 'test-v1')`, [SALON, lineIdentity],
    );
    await db.query(`select link_customer_phone($1, $2, '+66812345681', 'test-v1')`, [SALON, guestIdentity]);
    await db.query(`select link_customer_phone($1, $2, '+66812345682', 'test-v1')`, [SALON, lineIdentity]);

    await expect(db.query(
      `select link_guest_customer($1, $2, $3)`, [SALON, guestIdentity, lineIdentity],
    )).rejects.toMatchObject({ code: "P0001" });

    const records = await db.query<{ id: string; phone: string }>(
      `select id, phone from customers where id in ($1, $2) order by phone`,
      [guest.rows[0].upsert_customer, line.rows[0].upsert_customer],
    );
    expect(records.rows).toEqual([
      { id: guest.rows[0].upsert_customer, phone: "+66812345681" },
      { id: line.rows[0].upsert_customer, phone: "+66812345682" },
    ]);
  });

  it("does not link a guest from a different shop", async () => {
    const guest = await db.query<{ id: string }>(
      `insert into customers (shop_id, line_user_id) values ($1, $2) returning id`,
      [FOOD, "guest:33333333-3333-4333-8333-333333333399"],
    );
    const linked = await db.query<{ link_guest_customer: string | null }>(
      `select link_guest_customer($1, $2, $3)`,
      [SALON, "guest:33333333-3333-4333-8333-333333333399", "Ucccccccccccccccccccccccccccccccc"],
    );
    expect(linked.rows[0].link_guest_customer).toBeNull();
    const unchanged = await db.query<{ line_user_id: string }>(`select line_user_id from customers where id = $1`, [guest.rows[0].id]);
    expect(unchanged.rows[0].line_user_id).toBe("guest:33333333-3333-4333-8333-333333333399");
  });

  it("requires LINE Login channel and LIFF ID to be configured together", async () => {
    await expect(db.query(`update shops set liff_id = null where id = $1`, [SALON])).rejects.toMatchObject({ code: "23514" });
  });

  it("prevents a shop owner from changing the LINE Login channel after setup", async () => {
    await asUser(db, OWNER_SALON, async () => {
      await expect(db.query(`update shops set liff_channel_id = '9999999999' where id = $1`, [SALON])).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("does not allow anonymous callers to link customers", async () => {
    await asUser(db, null, async () => {
      await expect(db.query(`select link_guest_customer($1, $2, $3)`, [SALON, "guest:x", "Ux"])).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("allows only the server service role to call the linking RPC", async () => {
    await db.exec("set role service_role");
    try {
      const result = await db.query<{ link_guest_customer: string | null }>(
        `select link_guest_customer($1, $2, $3)`,
        [SALON, "guest:44444444-4444-4444-8444-444444444499", "Udddddddddddddddddddddddddddddddd"],
      );
      expect(result.rows[0].link_guest_customer).toBeNull();
    } finally {
      await db.exec("reset role");
    }
  });
});
