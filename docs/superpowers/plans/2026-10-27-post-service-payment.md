# Post-service payment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Let customers pay a salon/barber booking balance after the shop marks service complete.

**Architecture:** Extend existing payment rows with a purpose, create a locked server-only balance-payment RPC, and reuse the existing QR/slip/review panel from the customer appointment list. Existing shop roles and booking completion action remain unchanged.

**Tech Stack:** Next.js 16 server actions, Supabase PostgreSQL RPC/migrations, PGlite, Vitest.

**Spec:** `docs/superpowers/specs/2026-10-27-post-service-payment-design.md`

## Global Constraints

- Money remains integer satang.
- Migrations are append-only and tested in `tests/db/`.
- Customer actions validate customer ownership in security-definer RPCs.
- Shop only confirms a slip after verifying the bank transaction.
- Do not start a dev server or run `next build` while the user's server is running.

## Review Focus

- Concurrent balance starts must return one pending payment.
- Deposit credit must be subtracted only after payment is verified.
- Completed service balance confirmation must not move the appointment to refund-pending.
- A different customer must not open or submit a balance payment.
- A customer can only mark their own arrived appointment complete; not-arrived appointments remain unchanged.
- Existing food prepayment and expired deposit refunds must remain unchanged.

---

### Task 1: Database balance-payment rules

**Files:** Create timestamped migration; modify `tests/db/payments.test.ts`.

- [ ] Add failing PGlite tests for balance amount, duplicate start, unauthorized customer, outstanding deposit, completed-payment confirmation, and completed-payment provider verification.
- [ ] Run DB payment tests and confirm the new cases fail for missing purpose/RPC/incorrect refund routing.
- [ ] Add `payments.purpose`, backfill existing rows, update `begin_payment`, add `begin_balance_payment`, and update both slip-confirmation RPCs to leave a completed service completed after balance payment.
- [ ] Run DB tests and confirm balance-specific and existing refund/prepayment cases pass.

### Task 2: Customer balance and payment panel

**Files:** Modify `src/app/s/[slug]/me/page.tsx`, `src/app/s/[slug]/me/lists.tsx`, `src/app/s/[slug]/pay-actions.ts`, `src/app/s/[slug]/payment-panel.tsx`.

- [ ] Extend `/me` booking data with verified paid amount, due amount, and balance-review state.
- [ ] Add balance start to the existing payment action and payment panel.
- [ ] Show total, paid, due, and a pay/review/settled state on completed bookings; keep the shop's completion action as-is.
- [ ] Verify QR amount, slip review, identity checks, and no-due cases with focused tests.

### Task 3: Shop payment labels and verification

**Files:** Modify shop payment page/table and relevant tests.

- [ ] Include payment purpose in shop payment rows and label deposit, service balance, and food order.
- [ ] Ensure review and metrics still count verified payments once and show balance payments distinctly.
- [ ] Run `npm run typecheck`, `npx eslint`, and `npm test`; inspect the final diff for money/status/security issues.
