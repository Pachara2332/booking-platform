# Customer Data Export Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give a customer a secure, shop-scoped JSON copy of their own data from `/s/{slug}/me`.

**Architecture:** A service-role-only database function resolves the shop-local customer from the verified guest/LINE identity and assembles an explicit field allowlist. A rate-limited route converts the payload into a no-store JSON attachment and signs private reference-photo links for a short period.

**Tech Stack:** Next.js 16 route handlers, Supabase Postgres, PGlite, Supabase Storage.

**Spec:** [2026-10-25-customer-data-export-design.md](../specs/2026-10-25-customer-data-export-design.md)

## Global Constraints

- Customer identity must come from the signed guest cookie or server-verified LIFF token.
- Every exported record must be scoped to the current shop and resolved customer.
- Database changes are append-only and have PGlite tests.
- No code comments, no new dependencies, and no direct browser access to customer tables.
- Run `npm run typecheck`, `npx eslint`, `npm test`, and `git diff --check` before commit.

## Review Focus

- Linked customer identities must not pull records across shops.
- A guessed slug or unrelated guest cookie must not reveal whether another customer exists.
- Staff-only customer notes, provider responses, storage paths, and slip contents must not appear in the export.
- Reference-photo links must be private, short-lived, and attached only to the customer's booking.
- Rate-limit failure must fail closed without breaking bookings or normal account pages.

---

### Task 1: Database export contract

**Files:**
- Create: `supabase/migrations/20261025160000_customer_data_export.sql`
- Create: `tests/db/customer-export.test.ts`

- [x] Add a failing PGlite test for shop/customer scoping, allowed export fields, and service-role-only execution.
- [x] Run `npm test -- tests/db/customer-export.test.ts` and confirm it fails for the missing function.
- [x] Add `export_customer_data(p_shop uuid, p_identity text) returns jsonb` with explicit field allowlists for customer, booking, order, payment, waitlist, review, reference-photo metadata, and linked LINE message data.
- [x] Revoke execute from `public`, `anon`, and `authenticated`; grant only to `service_role`.
- [x] Run the targeted DB test and confirm it passes.

### Task 2: Rate-limited export route

**Files:**
- Modify: `src/lib/customer.ts`
- Modify: `src/lib/rate-limit.ts`
- Create: `src/app/api/customer/data-export/route.ts`
- Create: `src/app/api/customer/data-export/route.test.ts`

- [x] Add failing route tests for a successful private download, missing identity, rate-limit rejection, and expiring reference-photo URLs.
- [x] Run the route test and confirm expected failures.
- [x] Resolve identity using the existing guest/LINE identity helper, call the export RPC, sign only the returned reference-photo paths, and return a versioned JSON attachment with `Cache-Control: private, no-store`.
- [x] Add a strict per-IP export limit and fail closed if the rate-limit RPC fails.
- [x] Run the route test and confirm it passes.

### Task 3: Customer access and gates

**Files:**
- Create: `src/app/s/[slug]/me/data-export.tsx`
- Modify: `src/app/s/[slug]/me/page.tsx`
- Modify: `README.md`
- Modify: `docs/TESTING.md`

- [x] Add a large, clear download action to `/s/{slug}/me` with a concise explanation of included data and the photo-link expiry.
- [x] Document the feature and add manual checks for guest scope, linked LINE scope, cross-shop isolation, rate limiting, and private photo links.
- [x] Run `npm run typecheck`, `npx eslint`, `npm test`, and `git diff --check`.
- [x] Review the full diff for must-fix and nit findings before commit.

### Dev migration

- [x] Confirmed the dry run would apply only `20261025160000_customer_data_export.sql`.
- [x] Applied the additive migration to the user-confirmed Supabase dev project.
- [x] Confirmed local and remote migration versions match and a second dry run is up to date.
