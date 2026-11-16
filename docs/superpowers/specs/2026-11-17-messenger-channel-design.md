# Facebook Messenger Channel Design

Status: approved by owner in chat on 2026-11-17 ("ร้านใช้แอปตัวเอง").
Research notes with Meta doc URLs were gathered on the same day from developers.facebook.com (Graph API v27.0).

## Intent

Let a shop connect its own Facebook Page so customers who message the Page show up in the back-office chat, get automatic shop cards from the bot, and see a tappable menu, the same way LINE OA works today. The owner is building this ahead of demand: no shop has asked yet.

## Goals

- Owner connects one Facebook Page per shop from the back office.
- Customer messages to the Page appear in the shop chat, with replies queued and retried like LINE replies.
- Persistent Menu with Get Started and three buttons per shop type, reusing the LINE Rich Menu labels: booking opens the shop page, "ดูบริการ" and "ติดต่อร้าน" make the bot reply with a shop card.
- Same data rules as LINE: secrets in Vault, webhook signature checked before anything else, RLS by `shop_id`, 180-day message retention.

## Non-goals

- Booking or order notifications through Messenger. Message tags `CONFIRMED_EVENT_UPDATE`, `POST_PURCHASE_UPDATE`, `ACCOUNT_UPDATE` return error 100 since 2026-04-27; the replacement is Utility templates with their own permission and approval.
- Linking a Messenger sender (PSID) to a customer record. Messenger has no LIFF; it would need `m.me?ref=` links.
- Human Agent tag (7-day manual reply window).
- A platform-level Meta app with a "Connect Page" login button.
- Showing replies the shop sends from Meta Business Suite (`message_echoes`).
- Media download. Attachments show as a label, like LINE.

## Anti-goals

- Changing how LINE behaves. LINE code is touched only to share two helpers.
- Storing a Page token, app secret or verify token in plain columns, code or logs.

## Constraints from Meta

- Webhook GET handshake: `hub.mode=subscribe`, `hub.verify_token`, reply with `hub.challenge`.
- Webhook POST: `X-Hub-Signature-256: sha256=<hex HMAC-SHA256 of raw body with the app secret>`. Respond 200 fast; after one hour of failures Meta unsubscribes the app from the Page.
- Events can repeat and arrive out of order: dedupe by `mid`, order by `timestamp`.
- Shops may reply only within 24 hours of the customer's last message, postback or Get Started.
- Persistent Menu needs Get Started set first; Page-level menu changes can take up to 24 hours to appear; Messenger Profile API allows 10 calls per 10 minutes per Page.
- Sender names and pictures need the Business Asset User Profile Access feature; without it the API returns nothing, so the chat falls back to "ลูกค้า Messenger".
- Using an app only with the business's own Page does not need App Review according to the Messenger overview page, while the webhooks page says customers' messages need Advanced Access. The docs disagree; a real Page test is required before a shop relies on it.

## Approaches

1. **Messenger module beside LINE (chosen).** New tables, RPCs and routes mirroring LINE; the chat page gets a LINE | Messenger switch. LINE keeps working untouched.
2. **One multi-channel inbox.** Generalise `line_conversations` and `line_messages` into channel-neutral tables. Cleaner long term, but rewrites working LINE code and migrations for a channel nobody uses yet.

Connection model, chosen by the owner:

1. **Each shop uses its own Meta app (chosen).** The owner pastes Page ID, app secret and Page access token, like LINE channel credentials. No platform business verification needed; harder for shop owners, and the App Review question above stays open.
2. **Platform Meta app.** One app secret in env, a single webhook routed by Page ID, and a Facebook Login for Business button. Needs the platform's Business Verification and App Review.

## Design

### Database (one new migration, tests in `tests/db/messenger-inbox.test.ts`)

- `shops`: `messenger_page_id` (digits, unique when set), `messenger_token_secret_id`, `messenger_app_secret_secret_id` (Vault ids).
- `messenger_conversations` (`shop_id`, `psid`, `unread_count`, `last_customer_message_at`, `last_message_at`, `last_message_preview`) and `messenger_messages` (inbound/outbound, `mid` unique per shop, reply queue columns, `is_read`), same shape and RLS as the LINE tables, owner and staff read only.
- Service-role RPCs: `configure_messenger_channel`, `messenger_app_secret`, `messenger_delivery_token`, `process_messenger_event` (returns whether a new message was stored), `claim_messenger_replies`, `claim_messenger_reply_now`, `finish_messenger_reply`, `purge_messenger_inbox_messages`.
- Authenticated RPCs: `can_reply_messenger_conversation` (24-hour window), `queue_messenger_reply`, `mark_messenger_conversation_read_if_current`.

### Webhook `/api/messenger/webhook/[slug]`

- GET: compare `hub.verify_token` with the shop's verify token, which is derived as HMAC of the shop id with its app secret, so nothing extra is stored.
- POST: size limit, load the shop's app secret, verify the signature, then parse. Only entries whose `id` equals the shop's Page ID count. Text, attachments (as a label), quick replies and postbacks are stored. Echoes are ignored.
- Bot: postback `SERVICES`/`CONTACT`/`GET_STARTED`, or the text "ดูบริการ"/"ติดต่อร้าน", replies with a button template card built from the same shop data as the LINE card. It replies only when the event was newly stored, so redelivery does not send twice. Bot send failures do not fail the webhook, to avoid Meta unsubscribing the Page.

### Back office

- `/dashboard/[slug]/messenger` (owner only): form for Page ID, app secret, Page token; the token is checked against Graph `/me` with `appsecret_proof`, so a wrong secret or a token for another Page is rejected. Shows the webhook URL and verify token. "เผยแพร่เมนู" subscribes the Page to `messages,messaging_postbacks` and sets Get Started plus the Persistent Menu.
- `/dashboard/[slug]/inbox?channel=messenger`: the existing chat view with a LINE | Messenger switch; Messenger replies are allowed within 24 hours.
- Nav: chat item renamed "แชทลูกค้า", new settings item "Messenger".

### Worker

The existing one-minute cron also sends queued Messenger replies and purges Messenger messages older than 180 days.

## Builder's calls

- Graph API version pinned to `v27.0` in one constant.
- Outbound text capped at 2,000 characters (Messenger limit); inbound stored up to 5,000.
- Delivery outcomes: HTTP 2xx sent; 429, 5xx, Graph codes 4, 613 or network errors retry; anything else fails.
- Postbacks without a `mid` only reopen the reply window; the bot replies only to events it could store, so it never answers the same event twice.
- Menu taps are stored as "กดเมนู: <title>" and count as unread, so staff see what the customer asked for.
- The chat counts card is hidden instead of failing the page if the metrics RPC errors.
- Food shops have no owner overview, so the same counts for today also sit above the chat for owners.

