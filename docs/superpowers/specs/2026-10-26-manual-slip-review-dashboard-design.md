# Manual Slip Review and Shop Dashboard

## Intent

Let shops show their own receiving QR and review customer-uploaded payment slips. The system may read a candidate amount and transfer reference from the image or QR, but those values remain customer-provided evidence until a shop owner confirms them against the bank account.

## Goals

- Show the private slip image, requested amount, extracted or corrected amount, and transaction reference in the shop payment page.
- Let each shop upload a public receiving QR image or use PromptPay to generate an amount-specific QR; the uploaded image takes precedence.
- Keep OCR/QR processing in the browser; allow customers to correct unreadable fields.
- Keep uploaded claims separate from verified payment fields.
- Let an authorized shop owner confirm or reject a submission. Only confirmed payments affect the confirmed online-payment summary.
- Show confirmed online payments, submissions awaiting review, and unique customers for day, week, month, and year on the salon/barber owner dashboard.

## Non-goals

- Claim that OCR/QR decoding verifies a bank transfer.
- Connect to an external slip-verification provider or bank API.
- Count cash paid at the shop or full service value as online receipts.
- Replace the existing automated provider path when a production provider is configured.

## Approach

Use browser-side QR/OCR reading to prefill editable amount/reference fields. Save those fields as unverified submission data alongside the private slip and review timestamp. Keep payment status pending until an owner confirms or rejects it through a shop-scoped server action and database function. Confirmed values move into the existing verified-payment fields and use existing booking/order state transitions. Report only online payments, separating unreviewed claims from confirmed receipts.

## Constraints and risks

- QR layouts and OCR quality vary by bank, image quality, and browser; values must be editable and explicitly checked by the shop.
- The receipt image is not sent to the OCR library's service; OCR runs locally in the browser. OCR worker/language assets may be fetched by the browser from their configured static asset host.
- Uploaded receiving QR images are public so customers can load them; upload and deletion stay scoped to the owning shop.
- Expired booking/order holds must retain existing late-payment refund behavior.
- Use a new append-only migration and PGlite coverage; never apply to a live database from this task.
- Dashboard metrics are operational online-payment summaries, not accounting statements.
