# Customer Data Export Design

## Intent

Let a customer download a copy of the information held for them by one shop, supporting the pre-pilot personal-data access workflow without exposing another shop's data or internal staff notes.

## Current State

Customers can view recent bookings and orders at `/s/{slug}/me`. Their identity is established by the signed guest cookie or a server-verified LIFF ID token, and `customer_identities` maps linked identities to a shop-local customer. There is no self-service export.

## Approaches

1. **Read tables directly in a route.** Smallest application code, but bypasses the project's rule that customer data operations use narrowly scoped, server-only database functions.
2. **Shop-scoped export RPC called only by service role.** The database resolves the current identity, scopes every record to that shop/customer, and returns an explicit allowlist of fields. The route adds short-lived URLs for the customer's own reference photos and returns a no-store JSON download. This is the selected approach because access control and included fields stay together at the data boundary.
3. **Create a permanent export-request workflow.** Adds queue, staff review, and audit UI. Not needed for the immediate self-service copy and increases setup work for a small pilot.

## Goals

- Export the current customer's profile, bookings and haircut requests, reference-photo links, orders and items, payments, waitlist entries, reviews, and related LINE message history when a verified LINE identity is linked.
- Keep every query scoped to the current shop and resolved customer.
- Include only customer-facing data; exclude staff notes, object paths, provider payloads, credentials, and raw slip images.
- Limit downloads and use private, expiring URLs for reference photos.
- Keep normal booking and membership flows independent of export availability.

## Non-Goals

- Delete or anonymize customer records.
- Export platform authentication secrets, internal staff notes, raw LINE user IDs, or raw payment slips.
- Claim that the export workflow alone satisfies every legal obligation; shop-specific controller details and retention policies remain operational setup.

## Constraints

- Use the existing Next.js 16 route, signed guest cookie, server-verified LIFF token, Supabase service client, and rate-limit RPC.
- Add an append-only migration with PGlite coverage for the export function and its execution grants.
- No comments in code, no new dependency, and no direct customer table access from the browser.
- Use the shop URL to scope the export; the signed/verified identity must resolve to a customer in that shop.

## Data Shape

Return a versioned JSON document containing shop name/slug; customer display name, phone and consent metadata; booking dates/status/service/staff, price/deposit, and customer request; signed reference-photo URLs; order totals, notes and item snapshots; payment status and amounts without slip/provider internals; waitlist dates; reviews; and text LINE conversations tied to the customer's linked LINE identity. Omit staff-only customer notes and raw identifiers.

## Success Checks

- A customer gets only their own data from the current shop, including linked identities, and receives no account-existence details when identity resolution fails.
- Anonymous SQL roles cannot execute the RPC; service role can.
- Rate limits reject repeated downloads; responses are marked private/no-store.
- `npm run typecheck`, `npx eslint`, `npm test`, and `git diff --check` pass.
- Live Supabase Auth, LINE OA delivery, and hosting configuration remain separate pilot checks.
