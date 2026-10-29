# Admin and Food Dashboard UX Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Improve shop discovery for platform administrators and give food shop owners a clear, role-safe period summary of online payments and customers.

**Architecture:** Keep shop filtering in the existing server-rendered `/admin` page. Reuse the existing `shop_payment_metrics` RPC and `ShopMetrics` UI for food shops; pass the dashboard base path into the shared component so period links stay on the correct page. No database schema changes.

**Tech Stack:** Next.js 16 App Router, TypeScript, Supabase RLS/RPC, existing Tailwind UI.

**Spec:** `docs/superpowers/specs/2026-10-28-admin-and-food-dashboard-design.md`

## Global Constraints

- Keep financial figures in integer satang and use the existing RPC.
- Only owner and platform admin roles may see shop metrics; kitchen and staff users must not see them.
- Keep all data scoped to the current shop through the authenticated Supabase client and existing RPC authorization.
- Do not add a database migration, dependency, or code comments.
- Do not imply that online confirmed payments represent all shop revenue; cash/off-system transactions are excluded.

## Review Focus

- Search text containing SQL/PostgREST punctuation must remain a literal local string filter; do not interpolate it into a raw PostgREST filter expression.
- Invalid type/status query parameters must fall back to “all” without breaking the page.
- Search results must not change the all-shop totals shown above the list.
- Period selectors on food dashboard must keep the user on `/dashboard/<slug>/kitchen`.
- Kitchen/staff roles must not render payment or customer metrics.

---

### Task 1: Super Admin shop discovery

**Files:**
- Modify: `src/app/admin/page.tsx`

**Interfaces:**
- Consume the current page `searchParams` for `q`, `type`, and `status`.
- Keep the existing shop query and summary counts; derive filtered results in memory.

- [x] Add a GET search/filter form for shop name or slug, shop type, and active status; include a reset link and matching-result count.
- [x] Render matching shops while keeping summary cards based on the full shop list.
- [ ] Manually inspect the empty-result state, reset behavior, and narrow-screen wrapping.

### Task 2: Clear shared payment metrics

**Files:**
- Modify: `src/app/dashboard/[slug]/metrics.tsx`
- Modify: `src/app/dashboard/[slug]/page.tsx`

**Interfaces:**
- Extend `ShopMetrics` with a required `basePath: string` prop.
- Pass `/dashboard/${slug}` from the salon/barber overview.

- [x] Use `basePath` for period and payment links.
- [x] Label confirmed amounts as online payments verified in the system and identify the verification date basis.
- [x] State that cash and off-system transactions are excluded; keep pending transfers visually separate.
- [ ] Manually inspect copy and navigation at phone width.

### Task 3: Food owner metrics

**Files:**
- Modify: `src/app/dashboard/[slug]/kitchen/page.tsx`
- Reuse: `src/app/dashboard/[slug]/metrics.tsx`

**Interfaces:**
- Read the existing `period` query parameter and normalize it to `DashboardPeriod`.
- Call `shop_payment_metrics` with shop-local period boundaries, matching the salon/barber overview.
- Render `ShopMetrics` only when role is `owner` or `platform_admin`, with base path `/dashboard/${slug}/kitchen`.

- [x] Add owner/platform-admin period summary to the kitchen page while leaving order data and kitchen-only UI intact.
- [x] Show a summary loading error without blocking the kitchen board.
- [ ] Manually inspect the period selector and role-specific rendering.

### Final review

- [x] Review the full diff against the approved spec, especially shop scoping and role visibility.
- [x] Run `npm run typecheck` and `npx eslint`; do not run `next build` while the user's dev server may be running.
- [ ] Do not claim the UI is visually verified unless inspected in a browser at phone width.
