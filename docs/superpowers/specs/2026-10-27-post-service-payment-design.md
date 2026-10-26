# Post-service payment design

## Intent

Let a salon or barber collect the unpaid service balance through the existing customer website after the shop marks an appointment complete. The same owner or barber can complete the appointment; no separate cashier workflow is introduced.

## Goals

- Keep the existing upfront deposit and food prepayment flows.
- Let the customer confirm the service is complete from their appointment page; shop staff can still complete it from the existing schedule.
- Calculate balance from the appointment price minus payments the shop has confirmed.
- Show due and pending-review state in the customer's appointment list.
- Reuse the existing QR, slip upload/OCR, and owner review flow.
- Prevent duplicate pending balance payments and do not mistake a completed service payment for a late deposit refund.

## Non-goals

- No bank connection or automated proof that money entered the account.
- No split tender, partial payment, refunds, invoice accounting, or new cashier role.
- No changes to food order payment behavior.

## Approach

Use the existing `payments` table and mark each row as `deposit`, `balance`, or `order`. A service-complete appointment becomes eligible for one pending balance payment whose expected amount is the service price minus verified payments. The customer starts that payment from `/s/{slug}/me`; the existing shop QR and slip review are reused. The shop continues to use its existing booking status control.

## Decisions

- Either the customer can confirm completion for their own arrived booking, or shop staff can complete it from the existing schedule; no extra shop role or billing step is introduced.
- QR/OCR data is a customer claim only. Shop review is still required before revenue is counted as received.
- A fixed uploaded QR remains usable but the customer must transfer the displayed amount; PromptPay ID generates an amount-specific QR.
- Food payments continue unchanged.

## Constraints

- Add an append-only migration with PGlite coverage.
- Store money as integer satang.
- No code comments; no dev server or build while the user's server is running.
- Verify typecheck, ESLint, tests; browser appearance is not claimed without visual inspection.
