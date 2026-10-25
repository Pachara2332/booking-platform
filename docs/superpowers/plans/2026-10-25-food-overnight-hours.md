# Food overnight hours implementation plan

## Task 1: Schedule model and tests

- Add `is_24_hours` to opening-hour query/action types and the owner form for food shops only.
- Allow close-before-open for food overnight windows; require the explicit flag for equal times; keep salon/barber same-day validation.
- Add PGlite migration and tests for daily/overnight/all-day schedule persistence and non-food rejection.
- Extend `availableStarts` and unit tests for overnight and all-day windows.

## Task 2: Public pickup window and database enforcement

- Build food pickup slots across the previous/current/next local schedule dates, capped at the next rolling 24 hours.
- Include schedule-date closures and capacity; label slots by pickup local date.
- Update `check_pickup` in a new migration to validate overnight/all-day windows, lead time, closure ownership, and interval grid.
- Add PGlite tests for accepted cross-midnight/all-day pickup and rejected invalid/closed/late times.

## Task 3: Customer selection UX

- Group slots by today/tomorrow in the order flow, expose a day switch, and select the first day that has available slots.
- Add component tests for today-only, tomorrow-only, and both-day availability if the existing test harness supports the flow.
- Inspect owner hours and customer ordering at desktop and phone widths using the existing server.

## Task 4: Verification and delivery

- Run typecheck, ESLint, unit tests, PGlite DB tests, and diff checks.
- Review all changes against the design with no must-fix findings.
- Apply only the new migration to the authorized dev Supabase project; verify the migration list.
- Commit, push, and open a PR to `develop` under the user's standing authorization.
