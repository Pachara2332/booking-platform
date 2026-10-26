# Merchant Setup Skeletons Implementation Plan

> **For agentic workers:** Implement natively in the current session. Track steps with checkboxes.

**Goal:** Show loading placeholders shaped like the salon/barber setup, services, staff, and opening-hours screens.

**Architecture:** Add route-level `loading.tsx` files using the existing `LoadingRegion` and `SkeletonBlock` components. Extend the manual responsive checklist for the four routes; do not change data loading or form behavior.

**Tech Stack:** Next.js App Router, React, Tailwind CSS.

**Spec:** UX issue #28 and the existing skeleton requirements in `docs/TESTING.md`.

## Global Constraints
- Keep `motion-safe:animate-pulse` behavior through the existing skeleton component.
- Do not start a dev server or claim visual verification without a browser check.
- No database migration.

## Review Focus
- Setup loading must not look like a ready checklist.
- Service list and add-service form placeholders must fit phone width without horizontal overflow.
- Staff skeleton must show both member form and collapsed weekly-hours section.
- Opening-hours skeleton must show seven weekday rows with two time fields.
- Reduced-motion behavior must remain inherited from `SkeletonBlock`.

---

### Task 1: Add merchant setup route skeletons

**Files:**
- Create: `src/app/dashboard/[slug]/setup/loading.tsx`
- Create: `src/app/dashboard/[slug]/services/loading.tsx`
- Create: `src/app/dashboard/[slug]/staff/loading.tsx`
- Create: `src/app/dashboard/[slug]/hours/loading.tsx`
- Modify: `docs/TESTING.md`

- [x] Match each loading state to the corresponding page structure using existing skeleton primitives.
- [x] Add responsive manual checks for setup, services, staff, and hours skeletons.
- [x] Run typecheck, lint, and tests; inspect diff and document browser verification status.
