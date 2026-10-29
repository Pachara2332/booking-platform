<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Booking Platform — project rules for agents

**Before anything else read `CLAUDE.md`: mandatory review-before-commit, feature branch → PR into `develop` only. It applies to every AI tool and model.**

Multi-shop SaaS (salon, barber, pre-order food) on Next.js 16 + Supabase. Read `docs/PLAN.md` (architecture, decisions, §10 pre-pilot list), `README.md` (setup, commands) and `docs/TESTING.md` (manual checklist) before changing anything.

## Hard rules
- No code comments of any kind, no commented-out code. Reasons go in commit/PR text.
- Match the surrounding file style; never run a formatter over whole files.
- Never `git commit`, `git push`, or open PRs without the user's explicit OK, and only via a feature branch + PR into `develop` after a self-review with zero must-fix (see `CLAUDE.md`). For this repo, Git author must be `Phachara.won <mrpacharawongsasri@gmail.com>` so Vercel can attribute Preview commits to the owner's GitHub account; use `git -c user.name=... -c user.email=...`, never edit git config. Confirm the email is verified in GitHub and check Vercel Preview status after pushing; see `CLAUDE.md`.
- Never start `npm run dev`/`next dev` or other long-running processes; the user runs their own server on :3000.
- Never run `next build` while the user's dev server is running (shared `.next` corrupts its assets). Verify with `npm run typecheck`, `npx eslint`, `npm test`; build only when the user has stopped the server.
- Never connect to the real Supabase database (not even read-only). Give the user SQL or scripts to run.
- Install packages with `npm install --legacy-peer-deps` (npm 10 bug with vitest otherwise).
- Keep scope narrow; propose wider refactors as options first.

## Data and security model
- Money is integer satang everywhere.
- Every tenant table has `shop_id`; RLS on all tables. Back-office users use the cookie-session client (`src/lib/supabase/server.ts`) so RLS applies.
- Customers never touch tables directly: customer actions are server actions that call `security definer` RPCs with the service-role client (`src/lib/supabase/admin.ts`, server-only). Those RPCs revoke execute from `public, anon, authenticated` and re-validate everything (hours, slot grid, horizon, capacity, per-customer cap, ownership).
- Double booking is prevented by the `bookings_no_overlap` exclusion constraint; status changes are guarded by transition triggers; member column edits by `guard_member_updates`.
- Migrations are append-only: never edit a pushed migration, add a new timestamped file in `supabase/migrations/`. Every DB change needs tests in `tests/db/` (PGlite harness stubs Supabase `auth`/`storage`).
- Customer identity is a signed guest cookie (`src/lib/customer.ts`) until LIFF replaces it.
- Slip verification goes through `src/lib/slip` (provider adapter); `mock` is refused in production.

## Next.js 16 notes
- Middleware is `src/proxy.ts`. `cacheComponents` is on: pages reading cookies/params use `export const instant = false`, and data helpers call `await connection()` before anything time-dependent.
- Read `node_modules/next/dist/docs/` before using an API you are unsure about.

## Done means
`npm run typecheck`, `npx eslint`, `npm test` all pass, new logic has tests, UI changes are checked in a browser at phone width (or reported as not visually verified).
