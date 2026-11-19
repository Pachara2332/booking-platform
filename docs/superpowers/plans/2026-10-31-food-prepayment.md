# Food Order Prepayment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Require full prepayment before food orders are approved and sent to the kitchen.

**Architecture:** Keep the current pending-payment hold, QR, slip upload, and shop review flow. Force food orders to use `prepaid` in the customer action and enforce that policy in a new append-only database migration. Disable the customer submit action when the shop has not enabled online payments.

**Tech Stack:** Next.js 16, TypeScript, Supabase Postgres, PGlite, Vitest.

**Spec:** User-approved flow: choose items and pickup slot, pay full total by QR, submit slip for shop review, and send to kitchen only after approval. Existing salon/barber payment behavior stays unchanged.

## Global Constraints

- Money remains integer satang.
- Database migrations are append-only.
- Every database behavior change gets a PGlite test.
- Do not connect to the real Supabase database.
- Do not add code comments.
- Do not commit, push, or open a PR without the user's explicit approval.

## Review Focus

- A client cannot bypass payment by submitting `payMethod: "shop"`.
- Food shops without online-payment setup cannot create orders.
- Paid orders enter the kitchen only after the existing review flow verifies payment.
- Salon and barber flows remain unchanged.
- Expired payment holds release capacity through existing expiry behavior.

---

### Task 1: Enforce mandatory prepayment in the database

**Files:**
- Create a timestamped SQL migration replacing `create_order` with guards requiring `p_pay_method = 'prepaid'` and `shops.deposits_enabled = true`.
- Modify `tests/db/schema.test.ts` to assert pay-at-shop and unconfigured-shop orders are rejected, while prepaid orders remain pending payment.

- [x] Add the failing PGlite cases and run the focused DB test.
- [x] Add the minimal migration and run the focused DB test again.

### Task 2: Force prepaid checkout in the customer flow

**Files:**
- Modify `src/app/s/[slug]/order-flow.tsx` to remove the pay-at-shop choice, use prepaid for submission, and explain when the shop has not configured online payments.
- Modify `src/app/s/[slug]/actions.ts` to validate payment readiness and pass `prepaid` regardless of client input.
- Modify `docs/PLAN.md` and `docs/TESTING.md` to describe the new policy.

- [x] Check in the customer flow that a pending order opens payment for its full total.
- [x] Run focused checks, then typecheck, lint, and the full test suite.
- [x] Review the full diff for payment, expiration, and unrelated-flow regressions.
