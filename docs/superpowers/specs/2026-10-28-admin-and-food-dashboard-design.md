# Admin and food dashboard UX

## Intent

Help the platform administrator find and open the right shop quickly, and give food shop owners the same period summary already available to salon and barber owners. Make clear that displayed amounts only include online payments verified in the system.

## Goals

- Search shops by name or slug and filter by shop type and active status on `/admin`.
- Keep the existing overall shop totals independent of the current filters and show the filtered result count.
- Show the existing payment and customer metrics on the food kitchen page for shop owners and platform administrators only.
- Keep metric period links on the current dashboard route and explain the amount's scope.
- Reuse the existing `shop_payment_metrics` RPC and tenant authorization; add no tables, migrations, or new money calculations.

## Non-goals

- Include cash or payments the shop has not recorded in the system.
- Change the definition or calculation of revenue, pending payments, customers, or orders.
- Add setup readiness, LINE health, charts, exports, or platform-wide financial totals.
- Show owner metrics to staff or kitchen-only users.

## Approaches

- **Admin filters only:** smallest change, but leaves food owners without a period overview and does not clarify the meaning of online payment totals.
- **Admin filters, clarify payment labels, and reuse current metrics for food owners (selected):** serves all requested roles using existing data and authorization, with no schema change. It does not count cash or unrecorded payments.
- **Build a separate analytics model for all shop types:** enables broader reporting but needs new definitions, database work, and additional validation beyond the current request.

## Design

- Add a GET filter form to the Super Admin shop list for text search, type, and active status. Apply filters to the fetched shop list; keep the top-level shop totals based on all shops. Show how many results match and provide a clear reset action.
- Extend the existing `ShopMetrics` component with a dashboard base path so its period selectors work both on salon/barber overview and on the food kitchen page.
- On the food kitchen page, call the existing owner-authorized `shop_payment_metrics` RPC for the selected period and render `ShopMetrics` only for `owner` and `platform_admin` roles. Kitchen/staff users continue to see only operational information.
- Label the confirmed amount as online payments verified in the system, say it is based on verification date, and state that cash/off-system amounts are excluded. Continue to show pending transfers separately and not as confirmed revenue.
- Keep the metrics scoped to the authenticated shop; do not use the service-role client for shop metrics.

## Constraints and verification

- Preserve the existing dashboard period ranges and shop timezone handling.
- No database migration is expected because the existing RPC already handles payments and customers for both bookings and orders and checks shop membership/role.
- Run the repository's requested typecheck, lint, and tests after implementation if the user asks for verification; do not run a build while a local development server may be active.
- UI changes need a phone-width browser review before claiming visual verification; if unavailable, report that limitation.
