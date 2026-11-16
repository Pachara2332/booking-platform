# Remember Me + PDPA Consent Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Back-office "remember me" with 12h idle expiry, login redirect when signed in, customer opt-in saved contact with masked phone and "not me", truthful consent text, and privacy notices.

**Architecture:** One cookie-options helper wraps every Supabase cookie write (server client, proxy, browser client). Customer saved contact is a per-shop httpOnly opt-in cookie; the server substitutes the stored phone so the full number never reaches the client. Privacy pages are server components reading operator details from env.

**Tech Stack:** Next.js 16 (proxy, server actions, cacheComponents), `@supabase/ssr` 0.12.7, vitest (node env, `renderToStaticMarkup`).

**Spec:** `docs/superpowers/specs/2026-11-17-remember-me-pdpa-design.md`

## Global Constraints

- No code comments, no commented-out code; match surrounding file style; never format whole files.
- No migration; no DB access; no dev server or `next build`.
- `REMEMBER_COOKIE = "remember_login"`, value `"0"` means do not remember, absent means remember; not httpOnly; 400 days.
- `IDLE_SECONDS = 12 * 60 * 60`.
- Customer opt-in cookie `remember_contact_<shopId>` = `"1"`, httpOnly, path `/`, sameSite lax, secure in production, 1 year.
- `CONSENT_VERSION = "2026-11-17"`.
- Env `PRIVACY_OPERATOR_NAME` (non-empty), `PRIVACY_CONTACT_EMAIL` (email); missing throws.
- Done: `npm run typecheck`, `npx eslint`, `npm test` pass.

## Review Focus

- Deleting a cookie (`maxAge: 0`) while not remembered must stay a delete, never become a 12h cookie — `authCookieOptions` test.
- `/login?next=/login` must not loop — `safeNext` test.
- A full phone number must never appear in props sent to customer flows — shop page test asserts absence.
- Customer whose stored phone is null (anonymized) with `useSavedPhone` gets a phone field error, not a crash — action test.
- Signed-in user opening `/login` keeps refreshed cookies on the redirect response — proxy test.

---

### Task 1: Back-office remember me and login redirect

**Files:**
- Create: `src/lib/supabase/cookies.ts`, `src/lib/supabase/cookies.test.ts`, `src/lib/safe-next.ts`, `src/lib/safe-next.test.ts`, `src/proxy.test.ts`
- Modify: `src/lib/supabase/server.ts`, `src/lib/supabase/browser.ts`, `src/proxy.ts`, `src/app/login/actions.ts`, `src/app/login/login-form.tsx`, `src/app/login/page.test.tsx`, `src/components/form.tsx`

**Interfaces:**
- Produces: `REMEMBER_COOKIE`, `IDLE_SECONDS`, `rememberFrom(value: string | undefined): boolean`, `authCookieOptions<T extends { maxAge?: number }>(options: T, remember: boolean): T` in `src/lib/supabase/cookies.ts`; `safeNext(value: unknown): string` in `src/lib/safe-next.ts`; `supabaseServer(remember?: boolean)`.

- [ ] Tests: `authCookieOptions` keeps options when remember, sets `maxAge` 43200 when not, keeps `maxAge: 0` and missing `maxAge`; `rememberFrom("0") === false`, `rememberFrom(undefined) === true`.
- [ ] Tests: `safeNext` returns `/dashboard` for `//evil`, `/\\evil`, `https://x`, `""`, `null`, `/login`, `/login?next=/a`, `/login/x`; keeps `/dashboard/a?x=1`.
- [ ] Tests (`src/proxy.test.ts`, mock `@supabase/ssr` `createServerClient` capturing the cookie adapter): `/login` with user redirects to `next`; with refresh cookies set during `getUser` they appear on the redirect; `/login` without user passes; `/dashboard` without user redirects to `/login?next=/dashboard`; with `remember_login=0` refreshed cookie gets `maxAge` 43200.
- [ ] Tests: login page test asserts form markup contains `name="remember"` checked and `/privacy` link (render real `LoginForm` via `renderToStaticMarkup`, mocking `./actions`).
- [ ] Implement. Proxy matcher adds `"/login"`. `signIn` reads `formData.get("remember") === "on"`, passes to `supabaseServer`, sets or deletes `REMEMBER_COOKIE`; `signOut` deletes it. Browser client passes `cookies.getAll/setAll` over `document.cookie`. `PasswordInput` listens to `input.form` submit and calls `flushSync(() => setShow(false))`.
- [ ] Run `npx vitest run src/lib/supabase src/lib/safe-next.test.ts src/proxy.test.ts src/app/login` — PASS.

### Task 2: Customer saved contact and forget device

**Files:**
- Modify: `src/lib/phone.ts`, `src/lib/phone.test.ts`, `src/lib/customer.ts`, `src/app/s/[slug]/actions.ts`, `src/app/s/[slug]/actions.test.ts`, `src/app/s/[slug]/page.tsx`, `src/app/s/[slug]/booking-flow.tsx`, `src/app/s/[slug]/order-flow.tsx`, `src/components/customer.tsx`, `src/app/s/[slug]/me/page.tsx`, `src/app/s/[slug]/me/phone-membership.tsx`, `src/app/s/[slug]/me/delete-account-action.ts`
- Create: `src/app/s/[slug]/forget-device.tsx` (client button used by `ContactFields` and `/me`), `src/components/customer.test.tsx`

**Interfaces:**
- Produces: `maskedPhone(value: string): string` in `src/lib/phone.ts`; `rememberContactCookie(shopId: string): string`, `savedContactFor(shopId: string): Promise<SavedContact | null>`, `type SavedContact = { name: string; phoneMasked: string; phoneVerified: boolean; canForget: boolean }` in `src/lib/customer.ts`; `forgetThisDevice(slug: string): Promise<Result>` in `src/app/s/[slug]/actions.ts`; `ContactFields` props add `slug: string`, `saved: SavedContact | null`, values add `remember: boolean`, `useSaved: boolean`.

- [ ] Tests: `maskedPhone("0990094187") === "••• ••• 4187"`.
- [ ] Tests (`src/lib/customer.test.ts`): `savedContactFor` returns null without opt-in cookie, null when customer has no phone, masked phone only (no full digits in JSON) when present, `canForget` false for LINE identity.
- [ ] Tests (`actions.test.ts`): `book` with `useSavedPhone=true` calls `upsertCustomer` with the stored phone; stored phone null returns `errors.phone`; `rememberContact=true` sets the cookie only after success, `false` deletes it; `placeOrder` same for `useSavedPhone`; `forgetThisDevice` deletes `guest` and `remember_contact_<shopId>`.
- [ ] Tests (`customer.test.tsx`): `ContactFields` with `saved` and `useSaved` renders name, masked phone, "เปลี่ยน", "ไม่ใช่ฉัน" only when `canForget`; consent label links to `/s/<slug>/privacy` with `target="_blank"`; remember checkbox unchecked when `remember` false.
- [ ] Implement per spec section 2; `ensureGuestId`'s cookie name constant reused for deletion.
- [ ] Run `npx vitest run src/lib/phone.test.ts src/lib/customer.test.ts src/app/s src/components/customer.test.tsx` — PASS.

### Task 3: Consent text and privacy pages

**Files:**
- Modify: `src/lib/env.ts`, `src/lib/customer.ts` (`CONSENT_VERSION`), `src/components/customer.tsx` (consent copy), `src/app/login/login-form.tsx` (privacy link), `.env.example`, `README.md`, `docs/TESTING.md`, `docs/PLAN.md`, `AGENTS.md`
- Create: `src/app/privacy/page.tsx`, `src/app/s/[slug]/privacy/page.tsx`, `src/app/privacy/page.test.tsx`, `src/app/s/[slug]/privacy/page.test.tsx`

**Interfaces:**
- Produces: `privacyEnv(): { PRIVACY_OPERATOR_NAME: string; PRIVACY_CONTACT_EMAIL: string }` in `src/lib/env.ts`.

- [ ] Tests: shop privacy page renders shop name, operator name, contact email, `CONSENT_VERSION`, mentions Supabase, Vercel, LINE, Meta, ThaiBulkSMS; throws when env missing; unknown slug calls `notFound`. Platform page renders operator name, email, `auth_events` data list, 12 ชั่วโมง and 400 วัน.
- [ ] Implement pages and env, copy from spec section 3 and `docs/PRIVACY-RETENTION-DRAFT.md`.
- [ ] Update docs listed above.
- [ ] Run `npm run typecheck && npx eslint && npm test` — PASS.
- [ ] Self-review diff (must-fix/nit), then commit with `git -c user.name=Phachara.won -c user.email=mrpacharawongsasri@gmail.com commit`.
