# Manual Slip Review and Shop Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let shops review slip submissions and see confirmed online receipts and customer counts by period.

**Architecture:** Read QR/OCR candidates in the customer browser and allow edits. Store claims separately from confirmed payment data; owners confirm/reject through a scoped server action and a new database function. Add period summaries to the owner dashboard.

**Tech Stack:** Next.js 16, TypeScript, Supabase/Postgres, PGlite, Vitest, ZXing browser decoder, Tesseract.js.

**Spec:** `docs/superpowers/specs/2026-10-26-manual-slip-review-dashboard-design.md`

## Global Constraints

- No code comments.
- Preserve existing automated provider behavior.
- Every database change uses a new migration and PGlite coverage.
- No database connection or live migration.
- Do not start the user's Next.js dev server.
- Verified revenue must come only from owner-confirmed payments; OCR output is untrusted.

## Review Focus

- Invalid, missing, or badly read OCR amount/reference remains editable and cannot confirm payment automatically.
- Reused transaction references cannot become verified twice.
- Other shops, staff without owner role, and customers cannot confirm/reject a payment.
- Confirmation after a hold expires follows refund-pending behavior instead of confirming a cancelled booking/order.
- Time-period boundaries use each shop's timezone, and claims awaiting review never appear in confirmed receipts.

---

### Task 1: Database storage and owner review transitions

**Files:**
- Create: `supabase/migrations/20261026110000_manual_slip_review.sql`
- Create: `supabase/migrations/20261027100000_shop_payment_qr_remove_easyslip.sql`
- Modify: `tests/db/payments.test.ts`
- Modify: `tests/db/slip-provider.test.ts`

- [x] Add failing PGlite tests for recording an unverified customer submission, tenant-safe owner confirmation/rejection, duplicate reference rejection, and expired holds.
- [x] Run focused payment database tests and confirm the new behavior fails before implementation.
- [x] Add separate claimed amount/reference and review timestamp fields; preserve existing verified fields and payment status.
- [x] Add shop-owned receiving QR storage, allow either QR or PromptPay for deposits, and remove the retired external provider credentials/functions.
- [x] Add service-role-only functions to record customer submission and perform owner-authorized confirm/reject transitions; keep late confirmation in refund-pending.
- [x] Run focused payment database tests and confirm they pass.

### Task 2: Customer slip reader and submission flow

**Files:**
- Modify: `src/app/s/[slug]/payment-panel.tsx`
- Modify: `src/app/s/[slug]/pay-actions.ts`
- Create: `src/lib/slip/reader.ts` and focused tests if the parsing logic can be isolated from browser APIs.
- Modify: `package.json` and lockfile only for dependencies used by this flow.

- [x] Add tests for QR/OCR candidate parsing and integer-satang conversion.
- [x] Implement browser-side QR/OCR prefill with editable amount/reference fields and clear pending-review state; keep processing failures recoverable.
- [x] Validate all fields on the server and persist them as unverified claims with the private image.
- [x] Verify an already-submitted payment survives page reload without creating another payment.
- [x] Run focused tests, typecheck, and lint.

### Task 3: Merchant review and confirmed payment display

**Files:**
- Modify: `src/app/dashboard/[slug]/payments/page.tsx`
- Modify: `src/app/dashboard/[slug]/payments/table.tsx`
- Modify: `src/app/dashboard/[slug]/payments/actions.ts`
- Modify: relevant dashboard payment action tests.

- [x] Add PGlite coverage proving only an authorized shop owner can confirm/reject within their shop.
- [x] Display the private slip, requested amount, claimed amount/reference, and pending-review state.
- [x] Add confirm/reject actions; confirmation records the shop-entered amount and unique reference, and rejection returns the payment to a resubmittable state.
- [x] Verify status, duplicate, and expired-hold behavior in PGlite; server actions return application error messages.

### Task 4: Owner period summary

**Files:**
- Create: `src/lib/dashboard-period.ts` and tests.
- Modify: `src/app/dashboard/[slug]/page.tsx`.

- [x] Add tests for calendar day/week/month/year boundaries; date range is converted with the shop timezone.
- [x] Show day/week/month/year summaries for confirmed online receipts, pending-review claims, and unique booking/order customers.
- [x] Keep access owner-only and preserve the existing setup readiness and daily overview behavior.
- [x] Verify pending claims are excluded from confirmed receipts and refunded payments are excluded by the aggregate query.

### Task 5: Final verification

- [x] Run `npm run typecheck`.
- [x] Run `npx eslint`.
- [x] Run `npm test`.
- [x] Run `git diff --check` and review the complete diff for security, tenant isolation, data loss, and secrets.
- [x] Report browser verification as unverified because the user's dev server is running on port 3000.
