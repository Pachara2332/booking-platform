# Mobile Usability Pass Design

## Intent

Make the shop owner's daily work and the customer's booking flow clearer and easier to use on a phone. The current brand palette, data model, booking rules, and server actions stay in place.

## Evidence

- At a 390px viewport, the shop navigation has nine links and 992px of horizontal content.
- The staff page is 3,687px tall in the demo because every person shows a 781px weekly schedule editor.
- The shop calendar has a 480px minimum width, forcing horizontal scrolling; booking details follow the full calendar.
- The customer footer summarizes service, staff, and time but not price or deposit until confirmation.

## Goals

- Make every shop navigation destination reachable without searching a long horizontal strip.
- Let owners see and open an appointment from a phone without panning across staff columns.
- Keep weekly hours available while collapsed by default for each staff member.
- Keep the current booking price and any deposit visible as the customer moves through the steps.
- Preserve desktop calendar behavior, booking rules, payment amounts, and existing data.

## Non-goals

- Rebrand or redesign every route.
- Change booking, payment, or authorization rules.
- Add external APIs, images, or new dependencies.
- Change desktop scheduling behavior beyond shared clarity improvements.

## Approaches

1. **Targeted responsive task flow (chosen):** adapt the existing navigation, shop calendar, weekly-hours editor, and booking footer at phone breakpoints. This addresses the measured friction with a smaller change and preserves existing behavior.
2. **Full visual redesign:** rebuild the owner and customer shells and components across routes. This could create more visual consistency but expands scope and makes it harder to isolate usability gains.

## Design Calls

- Use grouped mobile navigation so daily work and store settings are both visible and all routes remain one tap away.
- Keep the desktop staff-column calendar; use a chronological booking list on narrow screens and expose the selected booking details next to the selected item.
- Wrap each staff weekly-hours editor in a native disclosure. Show the current schedule mode in the closed summary.
- Keep the four customer steps, but add a compact price/deposit summary to the sticky footer at each step.
- The agent chose a targeted mobile pass because the measured problems are responsive layout and information order, not missing booking capabilities.

## Acceptance

- At 390px, all owner routes can be reached from the menu without horizontal navigation scrolling.
- The shop calendar shows readable chronological appointments without horizontal scrolling, and selecting one exposes its actions without traversing the full day grid.
- Each staff schedule editor starts collapsed and clearly indicates whether it uses shop hours or its own weekly hours.
- The customer footer displays price and required deposit/payment amount throughout the booking steps.
- `npm run typecheck`, `npx eslint .`, and `npm test` pass; owner and customer screens are visually reviewed at phone width.
