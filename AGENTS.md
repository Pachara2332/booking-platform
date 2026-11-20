<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Booking Platform — project rules for agents

**Before anything else read `CLAUDE.md`: mandatory review-before-commit, feature branch → PR into `develop` only. It applies to every AI tool and model.**

Multi-shop SaaS (salon, barber, pre-order food) on Next.js 16 + Supabase. Read `docs/PLAN.md` (architecture, decisions, §10 pre-pilot list), `README.md` (setup, commands) and `docs/TESTING.md` (manual checklist) before changing anything.

## Project map (read before any task, including questions)

Three audiences, three entry points. Find which one a request touches before reading code.

| Audience | Routes | Auth | Data access |
|---|---|---|---|
| Customer | `src/app/s/[slug]` (shop page, booking/order flow), `src/app/s/[slug]/me` (my bookings, phone OTP membership, data export, delete) | signed guest cookie or LINE LIFF (`src/lib/customer.ts`), optional phone OTP | server actions in `src/app/s/[slug]/actions.ts`, `pay-actions.ts` call `security definer` RPCs via `supabaseAdmin()` |
| Shop back office | `src/app/dashboard/[slug]/*` | Supabase login, `getShopAccess(slug)` in `src/lib/auth.ts` | cookie-session client, RLS applies; owner-only checks via `canManageShop()` in `src/lib/shop-access.ts` |
| Platform admin | `src/app/admin` (create shop, shop brand color, auth log) | `requireAdmin()` | `platform_admins` table; `is_member()` in SQL also lets platform admins act on any shop |

Roles: shop members are `owner`, `staff`, `kitchen`; `platform_admin` is resolved separately. Shop types: `salon`, `barber`, `food`, `event` (`ShopType` in `src/lib/auth.ts`, `isAppointmentShop()` in `src/lib/shop-access.ts` is true only for salon/barber); food shops take pre-orders with queue numbers, salon/barber take timed bookings with staff, event shops are organizers (no fixed opening hours) that publish events, each with its own venue and zones (tables, seats per table, optional deposit through the normal payment/slip flow, optional booking open/close times `booking_opens_at`/`booking_closes_at` enforced by the `event_reservations_booking_window` trigger; before opening customers see the event but cannot book) and customers reserve one table per event; staff assign a table number and check guests in.

### `src/app`
- `s/[slug]/page.tsx` customer shop page; `booking-flow.tsx` (salon/barber), `order-flow.tsx` (food), event shops list events on `page.tsx` and each event books on `e/[eventId]/page.tsx` with `event-flow.tsx` (3 steps: zone, people, contact; helpers in `event-shared.tsx`), `event-ticket.tsx` (e-ticket with check-in QR, built by `src/lib/event-ticket.ts`), `payment-panel.tsx` (deposit, slip upload), `liff-gate.tsx` (LINE LIFF login).
- `dashboard/[slug]/` one folder per back-office page. `page.tsx` owner overview. Salon/barber: `bookings` (schedule, walk-in), `staff` (stylists/barbers and their hours), `services`. Food: `kitchen` (live order screen), `menu`, `pickup` (pickup time slots). Services and menu items can carry an owner-uploaded photo (`photo_path`, public `item-photos` bucket, `ItemPhotoForm` in `forms.tsx`, `uploadItemPhoto`/`removeItemPhoto` in `actions.ts`) shown on the customer rows. Event: `events` (create/edit events with poster and zones, per-event summary from `src/lib/event-summary.ts` shown by `events/summary.tsx`, reservation list with table number, check-in and owner-only change history per event from `audit_log` (`event_reservations_audit` trigger records who changed status, table, zone, party size, check-ins and walk-ins; wording in `src/lib/event-audit.ts`), the selected event is split into tabs via `?tab=`: `door` (default: summary, ticket view, walk-in, tables, waitlist), `list` (reservations, CSV, server-side `?q=` search and `?status=` filter) and `settings` (owner only: history, discount codes, zones, edit, cancel), helpers in `events/view.ts`, `events/share-event-link.tsx` copies or shares the customer event URL; discount codes per event (`event_discount_codes`, percent or baht, optional max uses and expiry; applied inside `create_event_reservation` via `event_discount_for`, previewed with `preview_event_discount`; the reservation keeps `discount_code_id` and `discount_satang`, `deposit_satang` is the net amount), waitlist for full zones (`notify_event_waitlist(zone)` is the one notify loop, run on reservation cancellation, zone capacity growth and a notified customer leaving; skipped after booking closes; customers see and leave their queue on `s/[slug]/me` via `me/waitlist.tsx` and `leaveWaitlist` → `leave_event_waitlist`; `event_waitlist`, `join_event_waitlist` RPC from `joinWaitlist` in `s/[slug]/actions.ts`; a cancellation notifies the first waiting customers whose party fits via `event_waitlist_open`; staff see the queue on the events page), staff move a reservation to another zone or party size at the same price (`staff_update_event_reservation`), changing the event date notifies booked customers and moves reminders (`events_rescheduled` trigger), one active reservation per phone per event (`event_reservations_per_phone`), `cancel_event` refuses started events and notifies unpaid holds, walk-in at the door (`create_event_walk_in`, inserted as arrived, allowed after booking closes), table overview with duplicate table warnings, CSV download of the reservation list (`events/export/route.ts`, money column for owners only, formula-safe via `src/lib/csv.ts`), "ดูตั๋ว" which shows the guest's e-ticket with QR via `?ticket=<reservation id>` for confirmed or checked-in reservations; `events/actions.ts`), `check-in` (door check-in: in-page camera QR scanner `check-in/scanner.tsx` using the installed `@zxing/browser`, code parsing in `src/lib/ticket-scan.ts`, or search by ticket code, customer name or phone digits; checks in part of a party via `check_in_event_reservation` with `arrived_count`, warns when a ticket was checked in seconds ago; the ticket QR opens this page). `setup` is salon/barber only. All types: `settings` (shop info, logo, banner, payment QR, LIFF), `hours`, `team` (back-office accounts), `setup` (first-run checklist), `line` (LINE OA channel + Rich Menu), `messenger` (Facebook Page connection + Persistent Menu), `inbox` (LINE and Messenger chat, `?channel=messenger`). `chat-metrics.tsx` chat counts on the owner overview and inbox. Shared: `layout.tsx` + `nav.tsx` (shell), `actions.ts` (shop settings, staff, hours), `ops-actions.ts` (booking/order status, walk-in, reschedule), `forms.tsx`.
- `admin/` platform admin. Shop list shows this month's bookings and estimated platform fee per shop (`admin_shop_usage`, `src/lib/billing.ts`). `shops/[id]` shop detail: platform billing plan (`admin_set_shop_billing`, trial, monthly, per booking or both; fees in satang on `shops`, only service role may change them; no automatic charging yet), slug and active status (`admin_update_shop` RPC, audit logged; owners cannot change them; old slugs go to `shop_slug_redirects` and `redirectMovedShop()` in `src/lib/shop-redirect.ts` sends `/s/<old>/...` and `/dashboard/<old>/...` to the new slug, keeping the rest of the path from the `x-pathname` header set by `src/proxy.ts`), link to the shop settings page for name/logo/banner, and brand color (`admin_set_shop_theme` RPC, stored in `shops.theme`, only service role may change it; customer pages read it via `brandColor()` in `src/lib/format.ts`). `admins/` list, add (username or email, account created with a temporary password) and remove platform admins (`admin_*_platform_admin` RPCs; cannot remove yourself or the last admin). `login/` (with remember-me checkbox), `account/password/` and `account/profile/` (display name and avatar in Supabase Auth user metadata, avatar files in the public `account-avatars` bucket) staff auth. `src/components/account-menu.tsx` is the top-right profile menu of both shells.
- `privacy/` back-office privacy notice; `terms/` draft terms of service for shops (reads `privacyEnv()`, text mirrored in `docs/TERMS-DRAFT.md`, keep both in sync); `s/[slug]/privacy` customer privacy notice per shop (both read `privacyEnv()`); `s/[slug]/forget-device.tsx` "not me" button clearing the guest and saved-contact cookies.
- `api/customer/phone-otp` customer OTP send/verify; `api/customer/data-export` PDPA export.
- `api/auth/send-sms` Supabase Send SMS hook to ThaiBulkSMS (Standard Webhooks signature).
- `api/messenger/webhook/[slug]` per-shop Messenger webhook (GET verify token, POST `X-Hub-Signature-256` with the shop app secret; `referral`/`postback.referral` with a signed ref links the PSID to a customer).
- `api/messenger/link/[slug]` signs a 30 minute ref for the current customer and redirects to `m.me/<page>`; shown on `s/[slug]/me` by `me/messenger-opt-in.tsx` when the shop has a page and `MESSENGER_LINK_SECRET` is set.
- `api/line/webhook/[slug]` per-shop LINE webhook (signature per channel); `api/line/session` LIFF session; `api/line/shop-logo/[slug]` LINE-compatible shop logo.
- `src/instrumentation.ts`, `src/instrumentation-client.ts`, `src/lib/sentry.ts`, `src/app/global-error.tsx`: Sentry error tracking, off unless `SENTRY_DSN`/`NEXT_PUBLIC_SENTRY_DSN` is set; `scrubEvent` strips cookies, headers, bodies, query strings and phone numbers.
- `api/health` public uptime check, polled every 30 minutes by `.github/workflows/uptime.yml` on `main` (DB answers, no LINE notification stuck over 15 minutes), 503 otherwise.
- `api/cron/line-notifications` the one minute worker, called by Supabase `pg_cron` + `pg_net` through `invoke_notification_worker()` once the Vault secrets `notification_worker_url` and `notification_worker_secret` exist (see README): LINE outbox, LINE and Messenger replies, photo/slip cleanup, inbox purge, auth event purge, customer anonymization. Needs `CRON_SECRET`.

### `src/lib`
- `auth.ts` (user, admin, `getShopAccess`), `shop-access.ts` (role checks), `customer.ts` (guest/LINE identity), `accounts.ts` (staff account provisioning), `login-id.ts` (username login: a username maps to `<username>@users.queuedesk.invalid` in Supabase Auth, real emails still work; `loginName()` shows it back).
- `supabase/server.ts` (cookie client, RLS), `supabase/admin.ts` (service role, server-only), `supabase/browser.ts`; `supabase/cookies.ts` remember-me flag and 12h idle cookie options shared by all three cookie writers (server client, `src/proxy.ts`, browser client).
- `safe-next.ts` post-login redirect target (rejects external URLs and `/login` loops).
- `booking/availability.ts` slot generation; `booking/reference-photo*` hair reference photos and retention.
- `line/` channel token check, shop notices to the shop's LINE (`line_notify_user_id`: new booking/order/reservation, and `shop_payment_review` when a customer sends a slip), LIFF id token, outbox push, webhook signature, inbox profile lookup (`profile.ts`), shop information cards (`shop-cards.ts`, `shop-card-reply.ts`), Rich Menu config (`rich-menu.ts`, three fixed buttons per shop type, images in `public/rich-menu/`) and LINE API calls (`rich-menu-api.ts`).
- `messenger/` webhook signature and verify token, Graph API client (`graph.ts`, pinned `v27.0`), shop cards and Persistent Menu, reply queue and customer notification delivery (`outbox.ts`, reuses the LINE message text; `messenger_notifications` table, sent only inside the 24 hour window), opt-in ref token (`link-token.ts`).
- `slip/` + `payments/` payment slip provider (manual review) and slip retention. `promptpay.ts` QR payload.
- `money.ts` satang helpers, `phone.ts` E.164 normalize, `rate-limit.ts` per-action limits, `action.ts` (`ActionState`, `dbErrorMessage`), `validation.ts`, `read-body.ts` (size-limited webhook body), `format.ts` (`BRAND` colors), `branding.ts`, `env.ts`, `standard-webhook.ts`.
- `src/components/` shared UI: `form.tsx` (Field, SubmitButton, FormMessage, `Select` the one dropdown for back office and admin: native `<select>` styled with the `brand` token, so a future per-shop theme only has to change this component; never hand-style a raw `<select>`), `icons.tsx`, `customer.tsx`, `brand.tsx`, `shell.tsx` (back-office and admin page frame: slate top bar, white nav panel, canvas content panel).

### Database
- `supabase/migrations/` append-only, timestamped; business rules live in SQL (`security definer` RPCs, triggers, `bookings_no_overlap` exclusion constraint, RLS on every tenant table keyed by `shop_id`).
- `tests/db/*.test.ts` run migrations in PGlite (`tests/db/harness.ts` stubs `auth`/`storage`); every DB change gets a test here.
- `supabase/seed.sql` sample shops; `scripts/load-test-event.mjs` concurrent event reservation load test (dev project only, cleans up after itself); `scripts/create-admin.mjs`, `scripts/seed-demo.mjs` (demo salon, barber, food and the `demo-nr-sports` event organizer; `--nr-poster=<file>` uploads its Match Day poster).

### Where to change what
- New customer-facing write: SQL RPC in a new migration + test in `tests/db`, then a server action in `src/app/s/[slug]` calling it with `supabaseAdmin()`.
- New back-office write: server action in the page folder using `getShopAccess()` + `access.supabase` (RLS), role check with `canManageShop()` when owner-only.
- External integrations (LINE, SMS, slips) keep secrets in env or Supabase Vault, never in code or logs; webhooks verify signatures first.
- Docs: `README.md` (setup, env, operations), `docs/PLAN.md` (architecture, decisions, §10 pre-pilot list), `docs/TESTING.md` (manual checklist), `docs/RUNBOOK.md` (production incidents), `docs/SHOP-GUIDE.md` (shop owner onboarding per shop type, uses the exact back-office labels), `docs/TERMS-DRAFT.md` (terms text for legal review, same as `src/app/terms`). Update them when behavior or setup changes.

## Hard rules
- No code comments of any kind, no commented-out code. Reasons go in commit/PR text.
- Match the surrounding file style; never run a formatter over whole files.
- Never `git commit`, `git push`, or open PRs without the user's explicit OK, and only via a feature branch + PR into `develop` after a self-review with zero must-fix (see `CLAUDE.md`). For this repo, Git author must be `Phachara.won <mrpacharawongsasri@gmail.com>` so Vercel can attribute Preview commits to the owner's GitHub account; use `git -c user.name=... -c user.email=...`, never edit git config. Confirm the email is verified in GitHub and check Vercel Preview status after pushing; see `CLAUDE.md`.
- Never start `npm run dev`/`next dev` or other long-running processes; the user runs their own server on :3000.
- Never run `next build` while the user's dev server is running (shared `.next` corrupts its assets). Verify with `npm run typecheck`, `npx eslint`, `npm test`; build only when the user has stopped the server.
- Never connect to the real Supabase database (not even read-only). Give the user SQL or scripts to run.
- Install packages with `npm install --legacy-peer-deps` (npm 10 bug with vitest otherwise).
- Keep scope narrow; propose wider refactors as options first.

## Data and security model
- Money is integer satang everywhere.
- Every tenant table has `shop_id`; RLS on all tables. Back-office users use the cookie-session client (`src/lib/supabase/server.ts`) so RLS applies.
- Customers never touch tables directly: customer actions are server actions that call `security definer` RPCs with the service-role client (`src/lib/supabase/admin.ts`, server-only). Those RPCs revoke execute from `public, anon, authenticated` and re-validate everything (hours, slot grid, horizon, capacity, per-customer cap, ownership).
- Double booking is prevented by the `bookings_no_overlap` exclusion constraint; status changes are guarded by transition triggers; member column edits by `guard_member_updates`.
- Migrations are append-only: never edit a pushed migration, add a new timestamped file in `supabase/migrations/`. Every DB change needs tests in `tests/db/` (PGlite harness stubs Supabase `auth`/`storage`).
- Customer identity is a signed guest cookie (`src/lib/customer.ts`) until LIFF replaces it.
- Slip verification goes through `src/lib/slip` (provider adapter); `mock` is refused in production.

## Next.js 16 notes
- Middleware is `src/proxy.ts`. `cacheComponents` is on: pages reading cookies/params use `export const instant = false`, and data helpers call `await connection()` before anything time-dependent.
- Read `node_modules/next/dist/docs/` before using an API you are unsure about.

## Done means
`npm run typecheck`, `npx eslint`, `npm test` all pass, new logic has tests, UI changes are checked in a browser at phone width (or reported as not visually verified).
