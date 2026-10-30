# Admin shop list UI design

## Intent

Make the platform admin shop list easier to scan and use on desktop, tablet, and phone without changing shop management behavior.

## Scope

- Keep the existing shop cards, GET filters, shop creation form, and three shop actions.
- Present shop type and active status as distinct, readable labels.
- Keep the shop name and public path easy to identify.
- Keep “Open back office” as the primary action; make the team and customer-page actions easy to reach on narrow screens.
- Preserve keyboard access, visible focus, and touch targets.

## Non-goals

- No changes to shop data, permissions, routes, filter semantics, or server queries.
- No table view or new admin features.

## Approaches

1. Keep cards and improve hierarchy and responsive action layout. Selected because the current page already uses cards and the shop count is small enough that scanability matters more than density.
2. Use a desktop table with cards on mobile. Not selected because it adds a second layout without improving the current small shop list enough to justify the extra complexity.

## Verification

Run typecheck and lint for changed files. Check the UI at phone width in an existing browser session if available; do not start a development server. Report if visual verification is unavailable.
