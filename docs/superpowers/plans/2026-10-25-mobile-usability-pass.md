# Mobile Usability Pass Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Improve the owner’s daily work and customer booking experience at phone width without changing booking rules.

**Architecture:** Keep current server actions and data. Add responsive navigation and an agenda presentation for narrow screens, collapse per-staff schedule editors, and extend the existing customer footer summary.

**Tech Stack:** Next.js 16, React, Tailwind CSS, Supabase data already loaded by the pages.

**Spec:** [2026-10-25-mobile-usability-pass-design.md](../specs/2026-10-25-mobile-usability-pass-design.md)

## Global Constraints

- Preserve the current brand palette, server actions, booking rules, payments, and data model.
- Keep desktop calendar behavior.
- No new dependencies or external API calls.
- No code comments or full-file formatting.
- Do not run `next build` while the user's dev server is active.
- Verify owner and customer screens at phone width; run the project typecheck, lint, and tests.

## Review Focus

- Narrow screens must retain access to all owner routes without hidden horizontal links.
- Agenda rendering must preserve booking order, status, and selection actions.
- Disclosure state must not discard a staff member's schedule values.
- Deposit-enabled and no-deposit shops must show the correct amount in the sticky summary.
- Desktop layout must continue using the existing staff-column calendar.

---

### Task 1: Mobile shop navigation

**Files:** `src/app/dashboard/[slug]/nav.tsx`

- [x] Replace the nine-link mobile scroller with compact daily links and a grouped settings selector.
- [x] Keep active route labels visible and route selection client-side using Next navigation.
- [x] Check every shop route remains reachable at 390px.

### Task 2: Staff schedule and owner agenda

**Files:** `src/app/dashboard/[slug]/staff/page.tsx`, `src/app/dashboard/[slug]/staff/staff-hours-form.tsx`, `src/app/dashboard/[slug]/bookings/schedule.tsx`

- [x] Put each weekly-hours editor in a closed-by-default native disclosure that reports its active mode.
- [x] Add a narrow-screen chronological agenda with booking cards and inline selected-booking actions.
- [x] Keep the current staff-column calendar for desktop and use it from the `lg` breakpoint.
- [x] Visually check agenda selection and action availability without submitting a booking change.

### Task 3: Customer booking amount summary

**Files:** `src/app/s/[slug]/booking-flow.tsx`

- [x] Add price and any required deposit/remaining balance to the sticky footer summary.
- [x] Keep the existing four-step progression and final contact/consent form.
- [x] Visually check the no-deposit demo summary. No deposit-enabled demo configuration was available to inspect.

### Task 4: Verify and review

**Files:** `docs/TESTING.md`

- [x] Add a concise manual checklist for owner navigation, agenda, weekly-hours disclosure, and customer price visibility.
- [x] Run `npm run typecheck`, `npx eslint .`, `npm test`, and `git diff --check`.
- [x] Review all changed files for regressions, security, comments, and scope.
