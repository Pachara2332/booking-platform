# Back-office UI Redesign Design ("Ticket Desk")

Status: draft, waiting for owner approval. No code changed yet.

Mockups (private artifact, owner only): https://claude.ai/artifact/QpZzEjDy2cJsKgXGTuAmR7
The chosen board is "A บัตรคิว โทนฟ้าเทา". The other boards are rejected alternatives kept for comparison.

## Intent

The back office works but looks like any template: white `rounded-2xl shadow-sm` cards on a gray page with an indigo accent. The owner wants it prettier, pushed further, and recognisable as this product.

The customer shop page is out of scope: shop owners will style their own storefront. The platform's own identity therefore lives in the shop back office and the platform admin, and that is what this redesign covers.

## Current state

- Tailwind 4, IBM Plex Sans Thai, tokens in `src/app/globals.css`: `--background #f5f6fa`, `--color-brand #4f46e5`, `brand-strong`, `brand-soft`.
- The `brand` Tailwind token (`bg-brand`, `text-brand`, ...) is used only in `src/app/admin`, `src/app/dashboard` and `src/components`. Customer pages use the separate `var(--brand)` custom property fed from `BRAND` in `src/lib/format.ts`.
- No shared surface components. `rounded-2xl` appears about 105 times and `shadow-sm` about 88 times as inline classes.
- Shell: `src/app/dashboard/[slug]/layout.tsx` (white sidebar at `lg`, sticky header below it), `nav.tsx`, and `src/components/admin-header.tsx` for the platform admin.

## Goals

- One visual language for the shop back office (`/dashboard/[slug]/*`), the platform admin (`/admin`, `/admin/auth-log`), and the staff auth pages (`/login`, `/account/password`, `/dashboard`).
- A look a user can identify without seeing the logo.
- Calm enough to use all day on a shop tablet or laptop.
- Tokens and a few shared components, so later pages inherit the look instead of repeating class strings.

## Non-goals

- Customer pages under `src/app/s/[slug]`. They keep their current look until the owner-theming feature is designed separately.
- Owner-selectable storefront themes. `shops.theme` exists in the schema and is unused; using it is a separate feature.
- Any change to routes, navigation structure, data, server actions, RLS, or booking and payment rules.
- Dark mode.
- New dependencies or an icon library change.

## Anti-goals

- Decoration that slows down the daily tasks: checking slips, reading the schedule, running the kitchen screen.
- Ticket styling on everything. If every box is a ticket, the ticket stops meaning "a booking or an order".
- A second accent colour competing with the stamp.

## Approaches

Three directions were mocked on the same owner overview page with the same data.

1. **A, Ticket desk (chosen).** Bookings and orders are drawn as paper queue tickets with a perforation and punched notches; money totals sit on one receipt strip; things that need the owner get a rotated ink stamp. It comes from the product itself: the product is called Queue Desk and food orders already carry queue numbers. It extends naturally to the kitchen screen as a rail of order tickets.
2. **B, Shop sign.** Thick ink rules, huge display numerals (Chonburi), yellow fill for selection. Very recognisable, but loud for all-day use and a poor fit for salons.
3. **C, Lounge.** Soft tinted ground, large-radius white panels, serif headings, pill controls. Pleasant, but the closest to existing beauty and booking apps, so the weakest identity.

The owner picked A, then asked for a calmer tone taken from a reference screenshot: a muted slate-blue shell with white rounded panels floating on it, a blue primary colour, hairline borders instead of shadows. The owner also asked for the left navigation to sit on its own white panel instead of directly on the slate. The first version of A used a deep green sidebar on a gray-green desk; that palette is dropped.

The tone alone is common among work apps. The identity has to come from the ticket, the receipt strip and the stamp, so those three are the parts a builder must not simplify away.

## Design language

### Colour tokens

| Token | Value | Use |
|---|---|---|
| shell | `#53627D` | Page background behind the floating panels, top bar |
| shell-raised | `#65748F` | Chip on the shell (shop name) |
| panel | `#FFFFFF` | Navigation panel, tickets, receipt strip, form surfaces |
| canvas | `#F3F5F9` | Main content panel background |
| line | `#DDE3EC` | 1px borders on white surfaces |
| perforation | `#CDD5E1` | 2px dashed tear lines |
| ink | `#1F2A3D` | Text |
| muted | `#55627A` | Secondary text, group labels |
| primary | `#2B63E3` | Primary action, current selection |
| primary-strong | `#1D4FC4` | Hover on primary, text on primary-soft |
| primary-soft | `#E6EDFB` | Current navigation item background |
| attention | `#B3331C` | Stamp, count badge |
| ok-soft / ok-ink | `#E3F4EC` / `#0F5C3F` | Confirmed status pill |

Text on every pairing above meets 4.5:1. White text is allowed on shell, shell-raised, primary and attention only.

Existing amber, red and emerald message colours (`FormMessage`, warnings) stay as they are.

### Type

IBM Plex Sans Thai, unchanged, weights 400 to 700. The `[data-merchant-ui]` size bump in `globals.css` stays.

- Page title 28/700. Section title 21/700.
- Ticket time and receipt figures 34 to 36/700. These large numerals are part of the identity; do not shrink them to body size.
- Body 16, secondary 15, smallest 14.

### Shape

- Floating panels: radius 14px, no shadow. The shell shows as a 10px gutter around and between panels (8px on phones).
- Tickets, receipt strip, inputs' containers: radius 12px, 1px `line` border, no shadow.
- Buttons and navigation items: radius 10px, min height 44px.
- Status pills: fully rounded.

### Signature elements

**Ticket.** Represents exactly one booking or one order.
- Top stub: start time or queue number in the large numeral, status at the right.
- Tear line: 2px dashed `perforation`, with a half-circle notch punched into each side edge. The notch takes the colour of the surface behind the ticket.
- Body: customer name 18/600, then service, then staff.
- Used on: overview "next bookings", booking detail, kitchen order cards, payment review items. Not used for settings forms, tables, or navigation.

**Receipt strip.** One white surface divided into columns by vertical dashed `perforation` lines, replacing the row of separate metric cards. Columns wrap on narrow screens; the dashed divider then becomes horizontal.

**Stamp.** 2px `attention` border, `attention` text, 700 weight, radius 6px, rotated -6 degrees.
- Only for a state that needs someone to act: `pending_payment`, slips waiting for review.
- At most one stamp per ticket or receipt column.
- It must not overlap text at any width; reserve space for it.

**Statuses** differ in shape and lightness, not hue alone:

| Status | Treatment |
|---|---|
| Needs action (`pending_payment`, slip pending) | Stamp |
| Confirmed | `ok-soft` pill, `ok-ink` text |
| Arrived, in progress | `primary` filled pill, white text |
| Done, cancelled | Plain `muted` text |

## Shell

```
+------------------------------------------------------------+  shell #53627D
| Queue Desk  [ shop name  type role ]      view shop  logout |  top bar on shell
| +-----------+ +------------------------------------------+ |
| | daily     | | page title                    period tabs | |
| |  item     | | receipt strip                             | |
| |  item (2) | | tickets ...                               | |
| | settings  | |                                          | |
| |  item     | |                                          | |
| +-----------+ +------------------------------------------+ |
+------------------------------------------------------------+
   white panel     canvas panel #F3F5F9
```

- Top bar sits directly on the shell: brand, a shell-raised chip with shop name and role, then "view customer shop", "change password", "sign out" as white text links. Platform admins also get the link back to `/admin`.
- Navigation panel: white, radius 14. Same two groups and same items as today, decided by the same role logic in `layout.tsx`. Current item: `primary-soft` background, `primary-strong` text, 700. Count badges use `attention`.
- Content panel: `canvas`, radius 14, holds the page.
- Platform admin uses the same shell. Its navigation panel has the two existing items (all shops, sign-in log) and the top bar shows a "Super admin" chip instead of a shop chip.

### Below `lg`

The structure from the mobile usability pass stays: daily items as a two-column grid, settings inside a native `details` disclosure. Only the surfaces change: the top bar stays on the shell, the navigation block becomes one white panel, the content panel follows at full width. Nothing scrolls horizontally at 390px.

## Where the change lands

| File | Change |
|---|---|
| `src/app/globals.css` | Add the tokens above to `@theme`; point `--color-brand`, `brand-strong`, `brand-soft` at primary, primary-strong, primary-soft so existing `bg-brand` and `text-brand` classes recolour without edits; set the merchant background to shell |
| `src/components/` | New small components: panel surface, ticket (stub, tear line, body), receipt strip, stamp, status pill |
| `src/components/admin-header.tsx` | Becomes the admin shell |
| `src/components/form.tsx`, `brand.tsx` | Recolour through the repointed `brand` token in step 1; radius and border changes wait for the step that restyles the forms, because `inputClass` is also imported by one customer page |
| `src/app/dashboard/[slug]/layout.tsx`, `nav.tsx` | New shell |
| Each page under `src/app/dashboard/[slug]/*`, `src/app/admin/*`, `src/app/login`, `src/app/account/password`, `src/app/dashboard/page.tsx` | Swap inline card classes for the shared components |
| `AGENTS.md` project map | Mention the new shared components |

One customer file uses the platform `brand` token: `src/app/s/[slug]/me/phone-membership.tsx` (`accent-brand` on a checkbox, and `inputClass` from `src/components/form.tsx` for the input focus ring). After the repoint those two details turn from indigo to the new primary blue. This is accepted; nothing else on customer pages may change, and a test guards that no other file under `src/app/s` starts using the `brand` token.

The shell colour is applied on the shell wrapper, not on `body`, because `body` is shared with customer pages.

## Rollout

Each step is its own branch and PR into `develop`, and leaves the app fully usable.

1. Tokens and shell (`layout.tsx`, `nav.tsx`, `admin-header.tsx`, the wrappers of the two admin pages). Every page already picks up the shell and the new primary colour. Plan: `docs/superpowers/plans/2026-11-17-backoffice-shell.md`.
2. Ticket, receipt strip, stamp and status pill components, built together with their first consumers: owner overview and platform admin pages.
3. Daily work pages: bookings, payments, inbox.
4. Food pages: kitchen, menu, pickup.
5. Settings pages: settings, hours, staff, services, team, line, setup.
6. Login, password change, shop picker.

The branch `feature/per-menu-food-options` has unfinished work in the kitchen board. Step 4 starts only after that work is merged.

## Constraints

- No code comments. Match the style of each file; no whole-file formatting.
- No behaviour change: server actions, queries and role checks are not touched.
- Touch targets stay at least 44px; focus stays visible.
- Thai text needs line-height 1.4 or more so stacked marks are not clipped.

## Left to the builder

- Exact Tailwind class composition and component prop names.
- How the ticket notch is drawn (pseudo-element, mask, or positioned element), as long as it takes the colour of the surface behind it.
- Hover and pressed shades.
- How the schedule calendar on the bookings page adopts the look. The calendar grid itself stays a grid; ticket styling applies to the booking detail panel.

## Not designed yet

- Phone-width mockup of the back office.
- Platform admin mockup. It follows the shell and tokens above.
- Kitchen screen mockup.
- Count badges in the navigation (the "2" next to payments in the mockup). The navigation shows no counts today; adding them needs a new query per page load, so they are decided separately and are not part of rollout step 1.

## Acceptance

- All routes listed in Goals use the shell and tokens; no indigo `#4f46e5` remains in back-office or admin output.
- Customer pages under `/s/[slug]` look the same as before.
- Bookings and orders appear as tickets wherever a single booking or order is shown; stamps appear only on states that need action.
- At 390px, 768px and 1280px: no horizontal scrolling, no overlapping text, every navigation item reachable.
- `npm run typecheck`, `npx eslint`, `npm test` pass after every step.
- Each step is checked in a browser at phone width and desktop width, or reported as not visually verified.
