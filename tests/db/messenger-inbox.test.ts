import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, BARBER, createDb, FOOD, SALON } from "./harness";

const OWNER_SALON = "acacacac-0000-4000-8000-000000000001";
const OWNER_BARBER = "acacacac-0000-4000-8000-000000000002";
const KITCHEN_SALON = "acacacac-0000-4000-8000-000000000003";
const PSID = "2345678901234567";
const APP_SECRET = "0123456789abcdef0123456789abcdef";
const TOKEN = "EAAB-page-token-for-test-0000000000";

let db: PGlite;
let conversation: string;

function now() {
  return Date.now();
}

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${OWNER_SALON}'), ('${OWNER_BARBER}'), ('${KITCHEN_SALON}');
    insert into shop_members (shop_id, user_id, role) values
      ('${SALON}', '${OWNER_SALON}', 'owner'),
      ('${BARBER}', '${OWNER_BARBER}', 'owner'),
      ('${SALON}', '${KITCHEN_SALON}', 'kitchen');
  `);
  await db.query(`select configure_messenger_channel($1, '100200300400', $2, $3)`, [SALON, TOKEN, APP_SECRET]);
  await db.query(`select process_messenger_event($1, $2, 'm_initial', 'สวัสดี', $3)`, [SALON, PSID, now()]);
  const result = await db.query<{ id: string }>(`select id from messenger_conversations where shop_id = $1 and psid = $2`, [SALON, PSID]);
  conversation = result.rows[0].id;
});

describe("Messenger channel settings", () => {
  it("stores the page token and app secret in Vault", async () => {
    const token = await db.query<{ messenger_delivery_token: string }>(`select messenger_delivery_token($1)`, [SALON]);
    const secret = await db.query<{ messenger_app_secret: string }>(`select messenger_app_secret($1)`, [SALON]);
    expect(token.rows[0].messenger_delivery_token).toBe(TOKEN);
    expect(secret.rows[0].messenger_app_secret).toBe(APP_SECRET);
    const shop = await db.query<{ messenger_page_id: string }>(`select messenger_page_id from shops where id = $1`, [SALON]);
    expect(shop.rows[0].messenger_page_id).toBe("100200300400");
  });

  it("keeps stored secrets when the same page is saved without them", async () => {
    await db.query(`select configure_messenger_channel($1, '100200300400', null, null)`, [SALON]);
    const token = await db.query<{ messenger_delivery_token: string }>(`select messenger_delivery_token($1)`, [SALON]);
    expect(token.rows[0].messenger_delivery_token).toBe(TOKEN);
  });

  it("requires new secrets when the page changes", async () => {
    await expect(db.query(`select configure_messenger_channel($1, '999888777666', null, null)`, [SALON])).rejects.toMatchObject({ code: "22023" });
  });

  it("rejects invalid settings", async () => {
    await expect(db.query(`select configure_messenger_channel($1, 'not-a-page', $2, $3)`, [BARBER, TOKEN, APP_SECRET])).rejects.toMatchObject({ code: "22023" });
    await expect(db.query(`select configure_messenger_channel($1, '555666777888', $2, 'short')`, [BARBER, TOKEN])).rejects.toMatchObject({ code: "22023" });
  });

  it("refuses to connect one page to two shops", async () => {
    await expect(db.query(`select configure_messenger_channel($1, '100200300400', $2, $3)`, [BARBER, TOKEN, APP_SECRET])).rejects.toMatchObject({ code: "23505" });
  });

  it("does not let signed-in users call service functions", async () => {
    await asUser(db, OWNER_SALON, async () => {
      await expect(db.query(`select messenger_delivery_token($1)`, [SALON])).rejects.toMatchObject({ code: "42501" });
      await expect(db.query(`select messenger_app_secret($1)`, [SALON])).rejects.toMatchObject({ code: "42501" });
      await expect(db.query(`select configure_messenger_channel($1, '100200300400', null, null)`, [SALON])).rejects.toMatchObject({ code: "42501" });
      await expect(db.query(`select process_messenger_event($1, $2, 'm_forged', 'x', $3)`, [SALON, PSID, now()])).rejects.toMatchObject({ code: "42501" });
      await expect(db.query(`select purge_messenger_inbox_messages()`)).rejects.toMatchObject({ code: "42501" });
    });
  });
});

describe("Messenger inbox events", () => {
  it("stores a message once per mid", async () => {
    const psid = "3456789012345678";
    const first = await db.query<{ process_messenger_event: boolean }>(`select process_messenger_event($1, $2, 'm_dup', 'hello', $3)`, [SALON, psid, now()]);
    const second = await db.query<{ process_messenger_event: boolean }>(`select process_messenger_event($1, $2, 'm_dup', 'hello', $3)`, [SALON, psid, now()]);
    expect(first.rows[0].process_messenger_event).toBe(true);
    expect(second.rows[0].process_messenger_event).toBe(false);
    const rows = await db.query<{ unread_count: number; count: number }>(`
      select c.unread_count, (select count(*)::int from messenger_messages m where m.conversation_id = c.id) as count
      from messenger_conversations c where c.shop_id = $1 and c.psid = $2`, [SALON, psid]);
    expect(rows.rows[0]).toMatchObject({ unread_count: 1, count: 1 });
  });

  it("opens the reply window without a stored message when there is no mid", async () => {
    const psid = "4567890123456789";
    const result = await db.query<{ process_messenger_event: boolean }>(`select process_messenger_event($1, $2, null, null, $3)`, [SALON, psid, now()]);
    expect(result.rows[0].process_messenger_event).toBe(false);
    const row = await db.query<{ last_customer_message_at: string | null; unread_count: number }>(`select last_customer_message_at, unread_count from messenger_conversations where shop_id = $1 and psid = $2`, [SALON, psid]);
    expect(row.rows[0].last_customer_message_at).not.toBeNull();
    expect(row.rows[0].unread_count).toBe(0);
  });

  it("rejects malformed events", async () => {
    await expect(db.query(`select process_messenger_event($1, 'U123', 'm_bad', 'x', $2)`, [SALON, now()])).rejects.toMatchObject({ code: "22023" });
    await expect(db.query(`select process_messenger_event($1, $2, 'm_bad', null, $3)`, [SALON, PSID, now()])).rejects.toMatchObject({ code: "22023" });
    await expect(db.query(`select process_messenger_event($1, $2, null, 'x', $3)`, [SALON, PSID, now()])).rejects.toMatchObject({ code: "22023" });
  });
});

describe("Messenger replies", () => {
  it("lets shop staff read and reply inside 24 hours only", async () => {
    let messageId = "";
    await asUser(db, OWNER_SALON, async () => {
      const allowed = await db.query<{ can_reply_messenger_conversation: boolean }>(`select can_reply_messenger_conversation($1)`, [conversation]);
      expect(allowed.rows[0].can_reply_messenger_conversation).toBe(true);
      const queued = await db.query<{ queue_messenger_reply: string }>(`select queue_messenger_reply($1, ' ตอบกลับ ')`, [conversation]);
      messageId = queued.rows[0].queue_messenger_reply;
      await expect(db.query(`select queue_messenger_reply($1, $2)`, [conversation, "ก".repeat(2001)])).rejects.toMatchObject({ code: "22023" });
    });
    const stored = await db.query<{ body: string; status: string }>(`select body, status from messenger_messages where id = $1`, [messageId]);
    expect(stored.rows[0]).toMatchObject({ body: "ตอบกลับ", status: "pending" });
    await db.query(`delete from messenger_messages where id = $1`, [messageId]);
  });

  it("refuses replies after the 24-hour window and fails queued ones on claim", async () => {
    const psid = "5678901234567890";
    await db.query(`select process_messenger_event($1, $2, 'm_old', 'old', $3)`, [SALON, psid, now()]);
    const row = await db.query<{ id: string }>(`select id from messenger_conversations where shop_id = $1 and psid = $2`, [SALON, psid]);
    const id = row.rows[0].id;
    let messageId = "";
    await asUser(db, OWNER_SALON, async () => {
      const queued = await db.query<{ queue_messenger_reply: string }>(`select queue_messenger_reply($1, 'later')`, [id]);
      messageId = queued.rows[0].queue_messenger_reply;
    });
    await db.query(`update messenger_conversations set last_customer_message_at = now() - interval '25 hours' where id = $1`, [id]);
    await asUser(db, OWNER_SALON, async () => {
      await expect(db.query(`select queue_messenger_reply($1, 'too late')`, [id])).rejects.toMatchObject({ code: "P0002" });
    });
    const claimed = await db.query<{ id: string }>(`select * from claim_messenger_replies(20)`);
    expect(claimed.rows.map((r) => r.id)).not.toContain(messageId);
    const failed = await db.query<{ status: string; last_error: string }>(`select status, last_error from messenger_messages where id = $1`, [messageId]);
    expect(failed.rows[0]).toMatchObject({ status: "failed", last_error: "customer reply window expired" });
  });

  it("keeps other shops and the kitchen out", async () => {
    await asUser(db, OWNER_BARBER, async () => {
      expect((await db.query(`select id from messenger_conversations where id = $1`, [conversation])).rows).toHaveLength(0);
      expect((await db.query(`select id from messenger_messages where conversation_id = $1`, [conversation])).rows).toHaveLength(0);
      await expect(db.query(`select queue_messenger_reply($1, 'x')`, [conversation])).rejects.toMatchObject({ code: "P0002" });
    });
    await asUser(db, KITCHEN_SALON, async () => {
      expect((await db.query(`select id from messenger_conversations where id = $1`, [conversation])).rows).toHaveLength(0);
      await expect(db.query(`select queue_messenger_reply($1, 'x')`, [conversation])).rejects.toMatchObject({ code: "P0002" });
    });
  });

  it("claims a reply once for immediate delivery and records the result", async () => {
    let messageId = "";
    await asUser(db, OWNER_SALON, async () => {
      const queued = await db.query<{ queue_messenger_reply: string }>(`select queue_messenger_reply($1, 'now')`, [conversation]);
      messageId = queued.rows[0].queue_messenger_reply;
      await expect(db.query(`select * from claim_messenger_reply_now($1, $2)`, [SALON, messageId])).rejects.toMatchObject({ code: "42501" });
    });
    expect((await db.query(`select * from claim_messenger_reply_now($1, $2)`, [FOOD, messageId])).rows).toHaveLength(0);
    const claimed = await db.query<{ id: string; to_psid: string; lease_token: string }>(`select * from claim_messenger_reply_now($1, $2)`, [SALON, messageId]);
    expect(claimed.rows).toHaveLength(1);
    expect(claimed.rows[0].to_psid).toBe(PSID);
    expect((await db.query(`select * from claim_messenger_reply_now($1, $2)`, [SALON, messageId])).rows).toHaveLength(0);
    await db.query(`select finish_messenger_reply($1, $2, 'sent', null)`, [messageId, claimed.rows[0].lease_token]);
    const sent = await db.query<{ status: string; sent_at: string | null }>(`select status, sent_at from messenger_messages where id = $1`, [messageId]);
    expect(sent.rows[0].status).toBe("sent");
    expect(sent.rows[0].sent_at).not.toBeNull();
  });

  it("retries with backoff and gives up after eight attempts", async () => {
    let messageId = "";
    await asUser(db, OWNER_SALON, async () => {
      const queued = await db.query<{ queue_messenger_reply: string }>(`select queue_messenger_reply($1, 'retry')`, [conversation]);
      messageId = queued.rows[0].queue_messenger_reply;
    });
    const claimed = await db.query<{ lease_token: string }>(`select * from claim_messenger_reply_now($1, $2)`, [SALON, messageId]);
    await db.query(`select finish_messenger_reply($1, $2, 'retry', 'Messenger HTTP 500')`, [messageId, claimed.rows[0].lease_token]);
    const pending = await db.query<{ status: string; future: boolean }>(`select status, next_attempt_at > now() as future from messenger_messages where id = $1`, [messageId]);
    expect(pending.rows[0]).toMatchObject({ status: "pending", future: true });
    await db.query(`update messenger_messages set attempts = 8, next_attempt_at = now() where id = $1`, [messageId]);
    await db.query(`select * from claim_messenger_replies(20)`);
    const failed = await db.query<{ status: string }>(`select status from messenger_messages where id = $1`, [messageId]);
    expect(failed.rows[0].status).toBe("failed");
  });

  it("marks a conversation read only for the current snapshot", async () => {
    const psid = "6789012345678901";
    await db.query(`select process_messenger_event($1, $2, 'm_read', 'read me', $3)`, [SALON, psid, now()]);
    const first = await db.query<{ id: string; last_message_at: string }>(`select id, last_message_at from messenger_conversations where shop_id = $1 and psid = $2`, [SALON, psid]);
    await db.query(`update messenger_conversations set last_message_at = last_message_at + interval '1 second' where id = $1`, [first.rows[0].id]);
    await asUser(db, OWNER_SALON, async () => {
      await db.query(`select mark_messenger_conversation_read_if_current($1, $2)`, [first.rows[0].id, first.rows[0].last_message_at]);
      expect((await db.query<{ unread_count: number }>(`select unread_count from messenger_conversations where id = $1`, [first.rows[0].id])).rows[0].unread_count).toBe(1);
      const current = await db.query<{ last_message_at: string }>(`select last_message_at from messenger_conversations where id = $1`, [first.rows[0].id]);
      await db.query(`select mark_messenger_conversation_read_if_current($1, $2)`, [first.rows[0].id, current.rows[0].last_message_at]);
      expect((await db.query<{ unread_count: number }>(`select unread_count from messenger_conversations where id = $1`, [first.rows[0].id])).rows[0].unread_count).toBe(0);
    });
    await asUser(db, OWNER_BARBER, async () => {
      await db.query(`update messenger_conversations set unread_count = 5 where id = $1`, [first.rows[0].id]);
    });
    expect((await db.query<{ unread_count: number }>(`select unread_count from messenger_conversations where id = $1`, [first.rows[0].id])).rows[0].unread_count).toBe(0);
  });

  it("purges messages older than 180 days", async () => {
    const psid = "7890123456789012";
    await db.query(`select process_messenger_event($1, $2, 'm_purge', 'old', $3)`, [SALON, psid, now()]);
    await db.exec(`
      update messenger_messages set created_at = now() - interval '181 days' where mid = 'm_purge';
      update messenger_conversations set created_at = now() - interval '181 days', updated_at = now() - interval '181 days', last_message_at = now() - interval '181 days' where psid = '${psid}';
    `);
    const removed = await db.query<{ purge_messenger_inbox_messages: number }>(`select purge_messenger_inbox_messages()`);
    expect(removed.rows[0].purge_messenger_inbox_messages).toBeGreaterThanOrEqual(1);
    expect((await db.query(`select id from messenger_messages where mid = 'm_purge'`)).rows).toHaveLength(0);
    expect((await db.query(`select id from messenger_conversations where psid = $1`, [psid])).rows).toHaveLength(0);
  });
});

describe("shop chat metrics", () => {
  it("counts customers, new chats, inbound messages and unread per channel for shop staff only", async () => {
    const shopB = BARBER;
    await db.query(`select process_messenger_event($1, '8901234567890123', 'm_metric_1', 'a', $2)`, [shopB, now()]);
    await db.query(`select process_messenger_event($1, '8901234567890123', 'm_metric_2', 'b', $2)`, [shopB, now()]);
    await db.query(`select process_messenger_event($1, '9012345678901234', 'm_metric_3', 'c', $2)`, [shopB, now()]);
    await db.query(`select process_line_webhook_event($1, 'Ubbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'line-metric', 'message', 'hi', 'line-metric-msg', $2)`, [shopB, now()]);
    const range = [shopB, new Date(Date.now() - 3600_000).toISOString(), new Date(Date.now() + 3600_000).toISOString()];
    await asUser(db, OWNER_BARBER, async () => {
      const rows = await db.query<{ channel: string; customer_count: number; new_conversation_count: number; inbound_count: number; unread_count: number }>(`select * from shop_chat_metrics($1, $2, $3) order by channel`, range);
      expect(rows.rows).toEqual([
        { channel: "line", customer_count: 1, new_conversation_count: 1, inbound_count: 1, unread_count: 1 },
        { channel: "messenger", customer_count: 2, new_conversation_count: 2, inbound_count: 3, unread_count: 3 },
      ]);
    });
    await asUser(db, OWNER_SALON, async () => {
      expect((await db.query(`select * from shop_chat_metrics($1, $2, $3)`, range)).rows).toHaveLength(0);
    });
    await asUser(db, null, async () => {
      await expect(db.query(`select * from shop_chat_metrics($1, $2, $3)`, range)).rejects.toMatchObject({ code: "42501" });
    });
  });
});

