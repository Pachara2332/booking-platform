# Food overnight and 24-hour pickup hours

## Intent

Food shops need pickup slots after midnight and shops that operate continuously need valid slots throughout the day. The current flow only builds today's same-day slots and the database rejects intervals crossing midnight.

## Goals

- Let food shops mark each weekday as closed, scheduled, or open 24 hours.
- Treat a scheduled closing time earlier than opening as a window ending the next day.
- Show pickup slots in the next rolling 24 hours and label their local day as today or tomorrow.
- Enforce the same operating window, lead time, closure date, grid, and capacity in the database.

## Non-goals

- Change salon/barber appointment windows or staff shifts.
- Offer pickup dates beyond the next 24 hours.
- Change interval, lead-time, or capacity policy.

## Approaches

- Encode 24 hours as 00:00–23:59: rejected because valid late slots depend on interval length and closing boundary.
- Add an explicit 24-hour flag and interpret close-before-open as next-day close: chosen because the state is unambiguous and preserves the existing per-weekday schedule.
- Create a separate pickup calendar table: rejected because it duplicates the existing shop hours and closure settings.

## Design calls

- Add `opening_hours.is_24_hours`; an all-day window is 00:00 to next midnight. Equal start/end is otherwise invalid.
- Only food shops can save all-day or overnight hours in this change. Salon/barber booking remains same-day because staff shift rules need a separate change.
- Generate slots from the previous, current, and next local schedule dates, then retain starts from now through the next 24 hours. A slot after midnight belongs to the prior operating date for shop-closure checks.
- Keep database checks authoritative and run them for every order placement.

## Acceptance

- Food owners can save overnight and 24-hour weekday schedules; closed weekdays remain closed.
- Customer pages show available slots across midnight with day labels and automatically select a day that has slots.
- Full, closed, too-soon, out-of-window, or off-grid slots remain unavailable in both UI data and `create_order`.
- Existing same-day hours, bookings, and order capacity behavior remain intact.
