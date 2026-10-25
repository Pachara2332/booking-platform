# Pilot UX, LINE Inbox, and Customer Continuity Implementation Plan

> **For agentic workers:** Execute this plan in the current session using the existing repository workflow. Each independently reviewable deliverable gets its own feature branch and PR into `develop`.

**Goal:** Make the salon/barber pilot easier to set up and use, enable each shop to reply to its LINE OA chats, and give customers safe continuity between LIFF and browser using verified phone numbers.

**Architecture:** Deliver merchant navigation, typography, and service-management improvements first. Add an isolated LINE inbox with shop-specific webhook verification, durable inbound message storage, and push replies so staff can respond after LINE reply-token expiry. Add phone verification and customer identity linking as a separate migration-backed change, preserving shop isolation and refusing ambiguous account merges.

**Tech Stack:** Next.js 16 App Router, TypeScript, Supabase Postgres/RLS/Vault, PGlite migration tests, Supabase Auth phone OTP, LINE Messaging API.

**Spec:** User request in this conversation; repository constraints in `CLAUDE.md`, `AGENTS.md`, and `docs/PLAN.md`.

## Global Constraints

- Feature branches start from the latest `origin/develop`; each PR targets `develop`.
- No code comments; migrations are append-only and every database change has tests in `tests/db/`.
- Run `npm run typecheck`, `npx eslint`, and `npm test` before commit.
- Preserve tenant isolation; never trust LINE user IDs supplied by the browser; verify ID tokens and webhook signatures server-side.
- Phone numbers are linked only after OTP verification; never merge ambiguous or cross-shop identities.
- Do not start a dev server or run `next build` while the user's server may be using `.next`.
- Keep setup minimal and disclose integrations that require shop/provider configuration before production use.

## Review Focus

- Duplicate LINE webhook delivery must not duplicate a conversation message or trigger duplicate effects.
- Each shop's channel secret/token and messages must remain isolated from other shops.
- Delayed owner replies cannot rely on short-lived LINE reply tokens.
- Unverified, shared, or conflicting phone numbers must never cause booking/order history to be exposed or merged.
- Service deletion must preserve historical bookings and financial snapshots.

---

## Delivery 1 — Merchant UX and Service Management

Files: `src/app/dashboard/[slug]/services/page.tsx`, `service-item.tsx`, `forms.tsx`, `actions.ts`, shared form styles and tests.

- Increase shared form labels and control sizes so shop setup is easier to read and use on touch screens.
- Make salon/barber service cards easier to add, edit, deactivate, and remove. Use deactivation for services referenced by historical bookings; allow hard deletion only when unreferenced.
- Verify the service page in the already-running browser; do not start another server.
- Run typecheck, lint, and tests; self-review and ship as a focused PR.

## Delivery 2 — Per-Shop LINE Inbox

Files: new append-only migration and `tests/db/` coverage; `src/app/api/line/...`; `src/lib/line/...`; dashboard inbox pages/actions/components; relevant tests.

- Group the mobile settings menu visibly and place inbox beside daily work, with large tap targets across phone, tablet, and desktop.
- Add one inbox connection per shop, backed by that shop's Messaging API channel. Store channel secret and access token in Vault; expose neither to the browser.
- Register a shop-addressable webhook endpoint, verify the raw-body `X-Line-Signature` against the shop's channel secret, and deduplicate webhook event IDs.
- Persist supported text messages and conversation metadata under RLS. Do not store unsupported attachments unless a later product decision and retention policy require them.
- Staff reply through a server action. Persist outgoing messages and deliver through LINE push API so replies remain possible after the original webhook's short-lived reply token expires.
- Surface connection state, unread conversations, customer identity (only when linked to this shop), and clear send failures. Keep booking and checkout independent of LINE availability.
- Test signature rejection, idempotency, tenant isolation, role access, and send failure behavior.

## Delivery 3 — Verified Phone Continuity

Files: new migration and PGlite tests; customer/auth server actions and UI in LIFF/browser; relevant validation and unit tests; setup documentation.

- Add phone OTP using Supabase Auth with a configured SMS provider; users can browse and book without joining the membership flow.
- Store normalized verified phone separately from unverified booking contact details.
- After proving both the current LINE/guest identity and phone OTP, link a unique customer record within the current shop and preserve related bookings/orders/waitlist/reviews.
- On collision or multiple candidate identities, refuse automatic merge and provide a privacy-preserving recovery path; never reveal whether another person uses the phone number.
- Do not enable production OTP until an SMS provider, rate limits, CAPTCHA, and consent text are configured.
- Test verified-only linking, collisions, replay/expiry handling, shop scope, and history preservation.

## Completion

Complete each delivery as a separate PR after verification and self-review. Do not merge PRs. Report visual verification limits and any external setup required for live LINE/SMS operation.
