import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, BARBER, createDb, FOOD, SALON } from "./harness";

const OWNER_SALON = "abababab-0000-4000-8000-000000000001";
const OWNER_BARBER = "abababab-0000-4000-8000-000000000002";
const KITCHEN_FOOD = "abababab-0000-4000-8000-000000000003";
const LINE_USER = "Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

let db: PGlite;
let conversation: string;

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${OWNER_SALON}'), ('${OWNER_BARBER}'), ('${KITCHEN_FOOD}');
    insert into shop_members (shop_id, user_id, role) values
      ('${SALON}', '${OWNER_SALON}', 'owner'),
      ('${BARBER}', '${OWNER_BARBER}', 'owner'),
      ('${FOOD}', '${KITCHEN_FOOD}', 'kitchen');
    update shops set line_token_secret_id = 'dddddddd-0000-4000-8000-000000000001' where id = '${SALON}';
  `);
  const secret = await db.query<{ id: string }>(`select vault.create_secret('channel-secret-for-test', 'test-line-secret') as id`);
  await db.query(`update shops set line_channel_secret_secret_id = $1 where id = $2`, [secret.rows[0].id, SALON]);
  await db.query(`select process_line_webhook_event($1, $2, 'event-1', 'message', 'สวัสดี', 'line-message-initial', floor(extract(epoch from now()) * 1000)::bigint)`, [SALON, LINE_USER]);
  const result = await db.query<{ id: string }>(`select id from line_conversations where shop_id = $1 and line_user_id = $2`, [SALON, LINE_USER]);
  conversation = result.rows[0].id;
});

describe("per-shop LINE inbox", () => {
  it("does not mark newer messages read using a stale conversation snapshot", async () => {
    const user = "U12345678901234567890123456789012";
    await db.query(`select process_line_webhook_event($1, $2, 'snapshot-first', 'message', 'first', 'snapshot-message-first', $3)`, [SALON, user, Date.now()]);
    const first = await db.query<{ id: string; last_message_at: string }>(`select id, last_message_at from line_conversations where shop_id = $1 and line_user_id = $2`, [SALON, user]);
    await db.query(`update line_conversations set last_message_at = last_message_at + interval '1 second' where id = $1`, [first.rows[0].id]);
    await asUser(db, OWNER_SALON, async () => {
      await db.query(`select mark_line_conversation_read_if_current($1, $2)`, [first.rows[0].id, first.rows[0].last_message_at]);
      const unread = await db.query<{ unread_count: number }>(`select unread_count from line_conversations where id = $1`, [first.rows[0].id]);
      expect(unread.rows[0].unread_count).toBe(1);
      const current = await db.query<{ last_message_at: string }>(`select last_message_at from line_conversations where id = $1`, [first.rows[0].id]);
      await db.query(`select mark_line_conversation_read_if_current($1, $2)`, [first.rows[0].id, current.rows[0].last_message_at]);
      const read = await db.query<{ unread_count: number }>(`select unread_count from line_conversations where id = $1`, [first.rows[0].id]);
      expect(read.rows[0].unread_count).toBe(0);
    });
    await db.query(`delete from line_conversations where id = $1`, [first.rows[0].id]);
  });
  it("claims only the requested shop reply once for immediate delivery", async () => {
    let messageId = "";
    await asUser(db, OWNER_SALON, async () => {
      const result = await db.query<{ queue_line_reply: string }>(`select queue_line_reply($1, 'ข้อความทดสอบ')`, [conversation]);
      messageId = result.rows[0].queue_line_reply;
      await expect(db.query(`select * from claim_line_reply_now($1, $2)`, [SALON, messageId])).rejects.toMatchObject({ code: "42501" });
    });
    expect((await db.query(`select * from claim_line_reply_now($1, $2)`, [BARBER, messageId])).rows).toHaveLength(0);
    const claimed = await db.query<{ id: string; lease_token: string }>(`select * from claim_line_reply_now($1, $2)`, [SALON, messageId]);
    expect(claimed.rows).toHaveLength(1);
    expect((await db.query(`select * from claim_line_reply_now($1, $2)`, [SALON, messageId])).rows).toHaveLength(0);
    await db.query(`select finish_line_reply($1, $2, 'sent', null)`, [messageId, claimed.rows[0].lease_token]);
    await db.query(`delete from line_messages where id = $1`, [messageId]);
  });
  it("prevents one LINE OA channel from being assigned to multiple shops", async () => {
    await db.query(`update shops set line_channel_id = '8765432100' where id = $1`, [SALON]);
    await expect(db.query(`update shops set line_channel_id = '8765432100' where id = $1`, [BARBER])).rejects.toMatchObject({ code: "23505" });
    await db.query(`update shops set line_channel_id = '8765432101' where id = $1`, [BARBER]);
    await db.query(`update shops set line_channel_id = null where id = $1`, [FOOD]);
  });

  it("stores and rotates the channel token and webhook secret in Vault", async () => {
    await db.query(`select configure_line_channel($1, $2, $3, $4, $5)`, [BARBER, "1234567890", "initial-token-long-enough-for-test", "channel-secret-initial", null]);
    const initial = await db.query<{ line_delivery_token: string }>(`select line_delivery_token($1)`, [BARBER]);
    const secret = await db.query<{ line_webhook_secret: string }>(`select line_webhook_secret($1)`, [BARBER]);
    expect(initial.rows[0].line_delivery_token).toBe("initial-token-long-enough-for-test");
    expect(secret.rows[0].line_webhook_secret).toBe("channel-secret-initial");
    await db.query(`select configure_line_channel($1, $2, $3, $4, $5)`, [BARBER, "1234567890", null, "channel-secret-replaced", null]);
    const rotated = await db.query<{ line_webhook_secret: string }>(`select line_webhook_secret($1)`, [BARBER]);
    expect(rotated.rows[0].line_webhook_secret).toBe("channel-secret-replaced");
  });

  it("deduplicates redelivered webhook messages and increments unread once", async () => {
    await db.query(`select process_line_webhook_event($1, $2, 'event-1', 'message', 'สวัสดี', 'line-message-initial', 1000)`, [SALON, LINE_USER]);
    const messages = await db.query(`select id from line_messages where shop_id = $1`, [SALON]);
    const unread = await db.query<{ unread_count: number }>(`select unread_count from line_conversations where id = $1`, [conversation]);
    expect(messages.rows).toHaveLength(1);
    expect(unread.rows[0].unread_count).toBe(1);
  });

  it("removes recalled LINE messages and restores the previous conversation preview", async () => {
    const user = "Ubbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    await db.query(`select process_line_webhook_event($1, $2, 'event-recalled', 'message', 'รูปภาพจากลูกค้า', 'line-message-recalled', 1000)`, [SALON, user]);
    await db.query(`select process_line_webhook_event($1, $2, 'event-next', 'message', 'ยังมีข้อความนี้', 'line-message-next', 2000)`, [SALON, user]);
    await db.query(`select process_line_webhook_event($1, $2, 'event-unsend', 'unsend', null, 'line-message-recalled', 3000)`, [SALON, user]);
    await db.query(`select process_line_webhook_event($1, $2, 'event-unsend', 'unsend', null, 'line-message-recalled', 3000)`, [SALON, user]);
    await db.query(`select process_line_webhook_event($1, $2, 'event-recalled', 'message', 'รูปภาพจากลูกค้า', 'line-message-recalled', 1000)`, [SALON, user]);
    const userConversation = await db.query<{ id: string }>(`select id from line_conversations where shop_id = $1 and line_user_id = $2`, [SALON, user]);
    const remaining = await db.query<{ line_message_id: string }>(`select line_message_id from line_messages where conversation_id = $1 and direction = 'inbound'`, [userConversation.rows[0].id]);
    const status = await db.query<{ unread_count: number; last_message_preview: string }>(`select unread_count, last_message_preview from line_conversations where id = $1`, [userConversation.rows[0].id]);
    const tombstones = await db.query(`select line_message_id from line_unsent_message_ids where shop_id = $1 and line_user_id = $2`, [SALON, user]);
    expect(remaining.rows.map((row) => row.line_message_id)).toEqual(["line-message-next"]);
    expect(status.rows[0]).toEqual({ unread_count: 1, last_message_preview: "ยังมีข้อความนี้" });
    expect(tombstones.rows).toEqual([{ line_message_id: "line-message-recalled" }]);

    const readUser = "Udddddddddddddddddddddddddddddddd";
    await db.query(`select process_line_webhook_event($1, $2, 'event-read', 'message', 'ข้อความที่อ่านแล้ว', 'line-message-read', 1000)`, [SALON, readUser]);
    const readConversation = await db.query<{ id: string }>(`select id from line_conversations where shop_id = $1 and line_user_id = $2`, [SALON, readUser]);
    await asUser(db, OWNER_SALON, () => db.query(`select mark_line_conversation_read($1)`, [readConversation.rows[0].id]).then(() => undefined));
    await db.query(`select process_line_webhook_event($1, $2, 'event-unread', 'message', 'ข้อความใหม่', 'line-message-unread', 2000)`, [SALON, readUser]);
    await db.query(`select process_line_webhook_event($1, $2, 'event-unsend-read', 'unsend', null, 'line-message-read', 3000)`, [SALON, readUser]);
    const stillUnread = await db.query<{ unread_count: number }>(`select unread_count from line_conversations where id = $1`, [readConversation.rows[0].id]);
    expect(stillUnread.rows[0].unread_count).toBe(1);
  });

  it("keeps the webhook secret in Vault and denies anonymous secret reads", async () => {
    const value = await db.query<{ line_webhook_secret: string }>(`select line_webhook_secret($1)`, [SALON]);
    expect(value.rows[0].line_webhook_secret).toBe("channel-secret-for-test");
    await asUser(db, null, async () => {
      await expect(db.query(`select line_webhook_secret($1)`, [SALON])).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("isolates conversations by shop and denies kitchen access", async () => {
    await asUser(db, OWNER_BARBER, async () => {
      expect((await db.query(`select id from line_conversations`)).rows).toHaveLength(0);
    });
    await asUser(db, KITCHEN_FOOD, async () => {
      expect((await db.query(`select id from line_conversations`)).rows).toHaveLength(0);
      await expect(db.query(`select queue_line_reply($1, 'hello')`, [conversation])).rejects.toMatchObject({ code: "P0002" });
    });
  });

  it("queues staff replies for the worker and marks conversations read", async () => {
    await asUser(db, OWNER_SALON, async () => {
      const queued = await db.query<{ queue_line_reply: string }>(`select queue_line_reply($1, 'ยินดีให้บริการค่ะ')`, [conversation]);
      await db.query(`select mark_line_conversation_read($1)`, [conversation]);
      const unread = await db.query<{ unread_count: number }>(`select unread_count from line_conversations where id = $1`, [conversation]);
      expect(unread.rows[0].unread_count).toBe(0);
      const reply = await db.query<{ body: string; status: string; direction: string }>(`select body, status, direction from line_messages where id = $1`, [queued.rows[0].queue_line_reply]);
      expect(reply.rows[0]).toEqual({ body: "ยินดีให้บริการค่ะ", status: "pending", direction: "outbound" });
    });
    const claimed = await db.query<{ id: string; to_line_user_id: string; body: string; lease_token: string }>(`select id, to_line_user_id, body, lease_token from claim_line_replies(20)`);
    expect(claimed.rows).toMatchObject([{ id: expect.any(String), to_line_user_id: LINE_USER, body: "ยินดีให้บริการค่ะ" }]);
    await db.query(`select finish_line_reply($1, $2, 'sent', null)`, [claimed.rows[0].id, claimed.rows[0].lease_token]);
    const delivered = await db.query<{ status: string }>(`select status from line_messages where id = $1`, [claimed.rows[0].id]);
    expect(delivered.rows[0].status).toBe("sent");
  });

  it("does not treat an inbound message as proof that the customer follows the OA", async () => {
    const user = "U99999999999999999999999999999999";
    const timestamp = Date.now();
    await db.query(`select process_line_webhook_event($1, $2, 'event-unfriended-message', 'message', 'สวัสดี', 'line-message-unfriended', $3)`, [SALON, user, timestamp]);
    const status = await db.query<{ id: string; is_following: boolean; last_customer_message_at: string }>(`select id, is_following, last_customer_message_at from line_conversations where shop_id = $1 and line_user_id = $2`, [SALON, user]);
    expect(status.rows[0].is_following).toBe(false);
    expect(Date.parse(status.rows[0].last_customer_message_at)).toBeGreaterThan(timestamp - 1000);
    let queued = "";
    let canReply = false;
    await asUser(db, OWNER_SALON, async () => {
      canReply = (await db.query<{ can_reply_line_conversation: boolean }>(`select can_reply_line_conversation($1)`, [status.rows[0].id])).rows[0].can_reply_line_conversation;
      queued = (await db.query<{ queue_line_reply: string }>(`select queue_line_reply($1, 'ตอบภายในเจ็ดวัน')`, [status.rows[0].id])).rows[0].queue_line_reply;
    });
    expect(canReply).toBe(true);
    await db.query(`update line_conversations set last_customer_message_at = now() - interval '8 days' where shop_id = $1 and line_user_id = $2`, [SALON, user]);
    const claimed = await db.query<{ id: string }>(`select id from claim_line_replies(100)`);
    expect(claimed.rows.map((row) => row.id)).not.toContain(queued);
    const reply = await db.query<{ status: string; last_error: string }>(`select status, last_error from line_messages where id = $1`, [queued]);
    expect(reply.rows[0]).toEqual({ status: "failed", last_error: "customer reply window expired" });
    await asUser(db, OWNER_SALON, async () => {
      const eligibility = await db.query<{ can_reply_line_conversation: boolean }>(`select can_reply_line_conversation($1)`, [status.rows[0].id]);
      expect(eligibility.rows[0].can_reply_line_conversation).toBe(false);
      await expect(db.query(`select queue_line_reply($1, 'เลยกำหนดแล้ว')`, [status.rows[0].id])).rejects.toMatchObject({ code: "P0002" });
    });
    await db.query(`select process_line_webhook_event($1, $2, 'event-follow-after-window', 'follow', null, null, $3)`, [SALON, user, timestamp + 1000]);
    await asUser(db, OWNER_SALON, async () => {
      expect((await db.query<{ can_reply_line_conversation: boolean }>(`select can_reply_line_conversation($1)`, [status.rows[0].id])).rows[0].can_reply_line_conversation).toBe(true);
      await expect(db.query(`select queue_line_reply($1, 'ลูกค้าเพิ่มเพื่อนแล้ว')`, [status.rows[0].id])).resolves.toBeDefined();
    });
  });

  it("does not queue replies after the customer blocks the OA", async () => {
    const timestamp = Date.now();
    const staleTimestamp = timestamp - 8 * 24 * 60 * 60 * 1000;
    await db.query(`update line_conversations set last_customer_message_at = now() - interval '8 days' where id = $1`, [conversation]);
    await db.query(`select process_line_webhook_event($1, $2, 'event-2', 'unfollow', null, null, $3)`, [SALON, LINE_USER, timestamp + 1000]);
    await db.query(`select process_line_webhook_event($1, $2, 'event-late-message', 'message', 'ข้อความที่ส่งซ้ำ', 'line-message-late', $3)`, [SALON, LINE_USER, staleTimestamp]);
    const status = await db.query<{ is_following: boolean }>(`select is_following from line_conversations where id = $1`, [conversation]);
    expect(status.rows[0].is_following).toBe(false);
    await asUser(db, OWNER_SALON, async () => {
      await expect(db.query(`select queue_line_reply($1, 'hello')`, [conversation])).rejects.toMatchObject({ code: "P0002" });
    });
  });

  it("ignores delayed follow events that arrive after a newer unfollow event", async () => {
    const user = "Ueeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
    await db.query(`select process_line_webhook_event($1, $2, 'event-follow-new', 'follow', null, null, 2000)`, [SALON, user]);
    await db.query(`select process_line_webhook_event($1, $2, 'event-unfollow-new', 'unfollow', null, null, 3000)`, [SALON, user]);
    await db.query(`select process_line_webhook_event($1, $2, 'event-follow-delayed', 'follow', null, null, 2500)`, [SALON, user]);
    const delayed = await db.query<{ is_following: boolean }>(`select is_following from line_conversations where shop_id = $1 and line_user_id = $2`, [SALON, user]);
    expect(delayed.rows[0].is_following).toBe(false);
    await db.query(`select process_line_webhook_event($1, $2, 'event-follow-latest', 'follow', null, null, 4000)`, [SALON, user]);
    const latest = await db.query<{ is_following: boolean }>(`select is_following from line_conversations where shop_id = $1 and line_user_id = $2`, [SALON, user]);
    expect(latest.rows[0].is_following).toBe(true);

    const messageUser = "Uffffffffffffffffffffffffffffffff";
    const messageTimestamp = Date.now();
    await db.query(`select process_line_webhook_event($1, $2, 'event-follow-before-message', 'follow', null, null, $3)`, [SALON, messageUser, messageTimestamp]);
    await db.query(`select process_line_webhook_event($1, $2, 'event-message-new', 'message', 'สวัสดี', 'line-message-new', $3)`, [SALON, messageUser, messageTimestamp + 2000]);
    await db.query(`select process_line_webhook_event($1, $2, 'event-unfollow-delayed', 'unfollow', null, null, $3)`, [SALON, messageUser, messageTimestamp + 1000]);
    const messageStatus = await db.query<{ is_following: boolean }>(`select is_following from line_conversations where shop_id = $1 and line_user_id = $2`, [SALON, messageUser]);
    expect(messageStatus.rows[0].is_following).toBe(false);
  });

  it("deletes chat history after 180 days", async () => {
    const user = "Ucccccccccccccccccccccccccccccccc";
    await db.query(`select process_line_webhook_event($1, $2, 'event-old', 'message', 'ข้อความเก่า', 'line-message-old', 1000)`, [SALON, user]);
    const old = await db.query<{ id: string }>(`select id from line_conversations where shop_id = $1 and line_user_id = $2`, [SALON, user]);
    await db.query(`update line_conversations set created_at = now() - interval '181 days', last_message_at = now() - interval '181 days' where id = $1`, [old.rows[0].id]);
    await db.query(`update line_messages set created_at = now() - interval '181 days' where conversation_id = $1`, [old.rows[0].id]);
    await db.query(`insert into line_unsent_message_ids (shop_id, line_user_id, line_message_id, created_at) values ($1, $2, 'line-message-unsent-old', now() - interval '181 days')`, [SALON, user]);
    const purged = await db.query<{ purge_line_inbox_messages: number }>(`select purge_line_inbox_messages()`);
    expect(purged.rows[0].purge_line_inbox_messages).toBe(1);
    expect((await db.query(`select id from line_conversations where id = $1`, [old.rows[0].id])).rows).toHaveLength(0);
    expect((await db.query(`select line_message_id from line_unsent_message_ids where line_message_id = 'line-message-unsent-old'`)).rows).toHaveLength(0);
  });
});
