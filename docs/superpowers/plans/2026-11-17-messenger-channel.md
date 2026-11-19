# Messenger Channel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Shops connect their own Facebook Page so Messenger chats land in the back-office chat, the bot replies with shop cards, and a Persistent Menu is published.

**Architecture:** A Messenger module beside LINE: new migration with tables and RPCs mirroring the LINE inbox, `src/lib/messenger/*` for signature, Graph calls, cards and reply delivery, a per-slug webhook, an owner settings page, and a LINE | Messenger switch on the chat page. The existing cron also drains Messenger replies.

**Tech Stack:** Next.js 16 route handlers and server actions, Supabase Postgres (Vault, RLS, security definer RPCs), PGlite + Vitest.

**Spec:** `docs/superpowers/specs/2026-11-17-messenger-channel-design.md`

## Global Constraints

- No code comments; match file style; no formatter over whole files.
- Money untouched. Secrets only in Vault; never logged or returned to the client.
- Signature check before parsing the webhook body.
- Graph API base `https://graph.facebook.com/v27.0`.
- Reply window 24 hours from `last_customer_message_at`. Outbound text max 2,000 chars, inbound max 5,000.
- Retention 180 days. Delivery attempts max 8 with the LINE backoff.
- Page ID and PSID: digits only, 5 to 30 chars.

## Review Focus

- Redelivered webhook with the same `mid`: stored once, bot replies once. Test in Task 1 (`process_messenger_event` returns false the second time) and Task 3.
- Entry for another Page ID signed with the same app secret: ignored. Test in Task 3.
- Echo events (`message.is_echo`) or sender equal to the Page: ignored. Test in Task 3.
- Reply attempted after 24 hours: `queue_messenger_reply` refuses, queued rows fail in the claim. Test in Task 1.
- Staff of another shop or kitchen role: cannot read or reply. Test in Task 1.

---

### Task 1: Migration and DB tests

**Files:** Create `supabase/migrations/20261117100000_messenger_inbox.sql`, `tests/db/messenger-inbox.test.ts`.

**Produces (RPC signatures):**
- `configure_messenger_channel(p_shop uuid, p_page_id text, p_token text, p_app_secret text) returns void` service_role; nulls keep stored secrets unless the Page ID changed.
- `messenger_app_secret(p_shop uuid) returns text`, `messenger_delivery_token(p_shop uuid) returns text` service_role, active shops only.
- `process_messenger_event(p_shop uuid, p_psid text, p_mid text, p_body text, p_event_timestamp bigint) returns boolean` service_role; `p_mid` null means window touch only.
- `can_reply_messenger_conversation(p_conversation uuid) returns boolean`, `queue_messenger_reply(p_conversation uuid, p_body text) returns uuid`, `mark_messenger_conversation_read_if_current(p_conversation uuid, p_last_message_at timestamptz) returns void` authenticated.
- `claim_messenger_replies(p_limit int)`, `claim_messenger_reply_now(p_shop uuid, p_id uuid)` returning `(id, shop_id, to_psid, body, lease_token)`; `finish_messenger_reply(p_id, p_lease, p_outcome, p_error)`; `purge_messenger_inbox_messages() returns int` service_role.

- [ ] Tests: configure stores Vault secrets and rejects bad Page ID and duplicate Page ID across shops (23505); event dedupe by `mid`; window touch without `mid`; owner can queue within 24h, refused after; other shop owner and kitchen cannot select or queue; claim fails expired window rows; claim-now single claim; mark read with stale snapshot; purge removes 181-day-old rows; functions not executable by anon/authenticated where service-only.
- [ ] Run `npx vitest run tests/db/messenger-inbox.test.ts`, expect fail, write migration, expect pass.

### Task 2: Lib

**Files:** Create `src/lib/messenger/signature.ts`, `graph.ts`, `cards.ts`, `menu.ts`, `reply.ts`, `outbox.ts` with tests for the first four; create `src/lib/read-body.ts`; modify `src/lib/line/shop-card-reply.ts` to export `loadShopCard(shopId, kind)` and use it; modify `src/app/api/line/webhook/[slug]/route.ts` to import `readBody`.

**Produces:**
- `verifyMessengerSignature(body: string, header: string | null, appSecret: string): boolean`, `messengerVerifyToken(appSecret: string, shopId: string): string`, `safeEqual(a: string, b: string): boolean`.
- `GRAPH_URL`, `sendMessenger(token, appSecret, psid, message, idempotencyKey?)` returning `{ outcome: "sent" | "retry" | "failed"; error: string | null }`, `verifyPageToken(token, appSecret, pageId): Promise<boolean>`, `subscribePage(token, appSecret, pageId)`, `setMessengerProfile(token, appSecret, profile)`, `getMessengerProfile(token, appSecret, psid)` returning `{ name, pictureUrl } | null`.
- `buildMessengerShopCard(kind, shop, items, hours, shopUrl)` returning a button template message, text max 640.
- `messengerProfile(type: ShopType, shopUrl: string)` using `richMenuConfig(type)` labels, payloads `GET_STARTED`, `SERVICES`, `CONTACT`.
- `replyMessengerShopCard(shopId, psid, kind)`, `processMessengerReplies()`, `deliverQueuedMessengerReply(shopId, messageId)`.

### Task 3: Webhook

**Files:** Create `src/app/api/messenger/webhook/[slug]/route.ts` and `route.test.ts`.

- [ ] Tests: GET returns challenge for the right token, 403 otherwise; POST 401 on bad signature without calling the event RPC; text stored and SERVICES postback triggers one card reply; other Page entry ignored; echo ignored; duplicate (RPC returns false) no reply; bot failure still 200.

### Task 4: Settings page and actions

**Files:** Create `src/app/dashboard/[slug]/messenger/{page,form,actions,loading}.tsx|ts`, `actions.test.ts`; modify `layout.tsx` nav.

- `updateMessengerChannel`, `publishMessengerMenu` owner only; `sendMessengerReply`, `markMessengerConversationRead` owner and staff.
- [ ] Tests: staff refused; token check failure message; duplicate Page message; publish calls subscribe then profile.

### Task 5: Chat switch and cron

**Files:** Modify `src/app/dashboard/[slug]/inbox/{page,view}.tsx`, `src/app/api/cron/line-notifications/route.ts` (+ test).

- `?channel=messenger` loads Messenger rows; view takes `channel` and picks actions, realtime tables, copy.
- Cron adds `processMessengerReplies()` and `purge_messenger_inbox_messages`.

### Task 6: Docs, review, checks

- Update `AGENTS.md` project map, `docs/PLAN.md` §10, `docs/TESTING.md`, `README.md` if setup changes.
- Self-review diff, `npm run typecheck`, `npx eslint`, `npm test`, browser check at phone width on the owner's :3000 if running, commit.
