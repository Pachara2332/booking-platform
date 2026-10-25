# Mobile Usability Pass Design

## Intent

Make customer booking phone-first, give owners a tablet-friendly task layout, and preserve a dense desktop workspace for wide screens. The current brand palette, data model, booking rules, and server actions stay in place.

## Evidence

- At a 390px viewport, the shop navigation has nine links and 992px of horizontal content.
- The staff page is 3,687px tall in the demo because every person shows a 781px weekly schedule editor.
- The shop calendar has a 480px minimum width, forcing horizontal scrolling; booking details follow the full calendar.
- The customer footer summarizes service, staff, and time but not price or deposit until confirmation.
- The customer date picker renders 31 day chips in one horizontal strip, with 3,639px of content at 390px wide and no month context.
- The customer confirmation step reaches 435px of document width at a 390px viewport because the step labels and summary rows exceed their grid track.
- At 1,024px, the owner shell switches to its sidebar and staff-column calendar; only 720px remains for the calendar and 300px detail panel, so staff columns are clipped inside a horizontal scroller.

## Goals

- Keep every owner route reachable on tablet and phone; use a task list and side detail panel on tablet, and the staff-column calendar on desktop.
- Keep customer date selection in a compact calendar with clear closed days and no long horizontal strip.
- Make completed booking steps easy to revisit without restarting the flow.
- Keep weekly hours available while collapsed by default for each staff member.
- Keep the current booking price and any deposit visible as the customer moves through the steps.
- Preserve booking rules, payment amounts, and existing data.

## Non-goals

- Rebrand or redesign every route.
- Change booking, payment, or authorization rules.
- Add external APIs, images, or new dependencies.
- Change desktop scheduling behavior beyond shared clarity improvements.

## Approaches

1. **Responsive task flow (chosen):** keep grouped owner navigation until wide desktop, show a two-pane appointment list/detail layout on tablets, and use the staff calendar on desktop. Give customers a month calendar and direct step navigation on mobile.
2. **Full visual redesign:** rebuild the owner and customer shells and components across routes. This could create more visual consistency but expands scope and makes it harder to isolate usability gains.

## Design Calls

- Keep grouped navigation until there is enough space for the owner sidebar.
- Use a chronological booking list with inline details on phones, a two-pane list and detail layout on tablets, and the staff-column calendar on wide screens.
- Wrap each staff weekly-hours editor in a native disclosure. Show the current schedule mode in the closed summary.
- Keep the four customer steps, make completed steps clickable, show dates in a month calendar, and keep a compact price/deposit summary in the sticky footer.
- The agent chose a targeted mobile pass because the measured problems are responsive layout and information order, not missing booking capabilities.

## Acceptance

- At phone and tablet widths, all owner routes are reachable without horizontal navigation scrolling.
- At tablet width, the appointment list and selected detail panel fit side by side; wide desktop keeps the staff-column calendar.
- Customer dates fit by month, clearly mark closed days, and allow completed steps to be revisited.
- Each staff schedule editor starts collapsed and clearly indicates whether it uses shop hours or its own weekly hours.
- The customer footer displays price and required deposit/payment amount throughout the booking steps.
- `npm run typecheck`, `npx eslint .`, and `npm test` pass; owner and customer screens are visually reviewed at phone width.
