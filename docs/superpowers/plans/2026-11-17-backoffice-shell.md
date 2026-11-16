# Back-office Shell and Tokens Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the shop back office and the platform admin the new slate shell with floating panels and the new colour tokens, without changing any behaviour.

**Architecture:** New theme tokens in `globals.css`, with the existing `brand` token trio repointed so current `bg-brand`/`text-brand` classes recolour on their own. One shared `Shell` component owns the page frame (top bar on slate, white navigation panel, canvas content panel); the dashboard layout and a new `AdminShell` both render through it. Page contents are untouched in this plan.

**Tech Stack:** Next.js 16 (App Router, `cacheComponents`), React 19, Tailwind CSS 4 (`@theme` in CSS), Vitest with `renderToStaticMarkup` (no DOM environment).

**Spec:** `docs/superpowers/specs/2026-11-16-backoffice-ui-redesign-design.md`. This plan implements rollout step 1 only. Steps 2 to 6 get their own plans.

## Global Constraints

- Read `CLAUDE.md` and `AGENTS.md` first. Read the relevant guide in `node_modules/next/dist/docs/` before using a Next.js API you are unsure about.
- No code comments of any kind, no commented-out code.
- Match the style of each file. Never run a formatter over a whole file.
- No behaviour change: server actions, queries, redirects and role checks are not edited. Navigation items, their order, their `href`s and who sees them stay exactly as they are.
- No new dependencies. No changes under `src/app/s`. No changes to `src/components/form.tsx`, `brand.tsx`, `customer.tsx`.
- Never start `npm run dev`, `next dev` or `next build`. The owner runs the dev server on port 3000.
- Never connect to the real Supabase database.
- Token values, copied from the spec: shell `#53627D`, shell-raised `#65748F`, canvas `#F3F5F9`, line `#DDE3EC`, perforation `#CDD5E1`, ink `#1F2A3D`, muted `#55627A`, primary `#2B63E3`, primary-strong `#1D4FC4`, primary-soft `#E6EDFB`, attention `#B3331C`, ok-soft `#E3F4EC`, ok-ink `#0F5C3F`.
- Radii: floating panel 14px, ticket 12px, control 10px. No shadows on panels.
- Touch targets at least 44px (`min-h-11`). Keyboard focus stays visible on the slate background.
- Commits: every commit step means: run `npm run typecheck`, `npx eslint`, `npm test`; review the diff for must-fix items as `CLAUDE.md` section 2 describes; ask the owner in chat and wait for a yes; then commit with `git -c user.name=Phachara.won -c user.email=mrpacharawongsasri@gmail.com commit ...`. Never push or open a PR without a separate yes.

## Before Task 1

The working tree on `feature/per-menu-food-options` holds unfinished, uncommitted work. Do not carry it onto the new branch.

- [ ] Ask the owner to commit or stash that work. Stop until they confirm.
- [ ] `git fetch origin && git switch develop && git pull --ff-only && git switch -c feature/backoffice-shell`
- [ ] Confirm `git status --short` lists only untracked files, and that the spec and this plan are among them.

## Review Focus

1. A `kitchen` or `staff` account must see exactly the navigation items it sees today. Pinned by the role tests in Task 3.
2. Customer pages must not shift colour beyond the one accepted exception (`src/app/s/[slug]/me/phone-membership.tsx`). Pinned by the guard test in Task 1.
3. A platform admin inside a shop must still be able to get back to `/admin` at every width. Pinned by a test in Task 3.
4. The current page must still be announced: exactly one navigation link per variant carries `aria-current="page"`. Pinned by a test in Task 3.
5. A long shop name must not push the top bar wider than a 390px screen. No unit test can measure this; it is a named browser check in Task 5.

## File Structure

| File | Responsibility |
|---|---|
| `src/app/globals.css` (modify) | Theme tokens |
| `src/app/globals.test.ts` (create) | Token values, contrast, customer-page guard |
| `src/components/shell.tsx` (create) | Page frame: top bar slot, navigation panel slot, content panel |
| `src/components/shell.test.tsx` (create) | Landmarks and slots |
| `src/app/dashboard/[slug]/layout.tsx` (modify) | Fill the shell for a shop |
| `src/app/dashboard/[slug]/nav.tsx` (modify) | Restyle only |
| `src/app/dashboard/[slug]/layout.test.tsx` (create) | Role visibility, admin link, current page |
| `src/components/admin-header.tsx` (modify) | Becomes `AdminShell` |
| `src/components/admin-header.test.tsx` (create) | Admin navigation and chip |
| `src/app/admin/page.tsx`, `src/app/admin/auth-log/page.tsx` (modify) | Swap the outer wrapper for `AdminShell` |
| `AGENTS.md` (modify) | Project map entry for `shell.tsx` |

---

### Task 1: Theme tokens

**Files:**
- Modify: `src/app/globals.css`
- Create: `src/app/globals.test.ts`

**Interfaces:**
- Produces Tailwind utilities used by later tasks: colours `shell`, `shell-raised`, `canvas`, `line`, `perforation`, `ink`, `muted`, `attention`, `ok-soft`, `ok-ink`, and the existing `brand`, `brand-strong`, `brand-soft` with new values; radii `rounded-panel` (14px), `rounded-ticket` (12px), `rounded-control` (10px).

- [ ] **Step 1: Write the failing test** in `src/app/globals.test.ts`

Read `src/app/globals.css` with `node:fs` and parse `--color-<name>: <hex>;` declarations into a map. Tests:

```ts
const EXPECTED = {
  shell: "#53627d", "shell-raised": "#65748f", canvas: "#f3f5f9", line: "#dde3ec", perforation: "#cdd5e1",
  ink: "#1f2a3d", muted: "#55627a", brand: "#2b63e3", "brand-strong": "#1d4fc4", "brand-soft": "#e6edfb",
  attention: "#b3331c", "ok-soft": "#e3f4ec", "ok-ink": "#0f5c3f",
};

it("defines every spec colour token", () => {
  for (const [name, hex] of Object.entries(EXPECTED)) expect(tokens[name]?.toLowerCase()).toBe(hex);
});

it("keeps text pairings at 4.5:1 or better", () => {
  const pairs = [
    ["#ffffff", "shell"], ["#ffffff", "shell-raised"], ["#ffffff", "brand"], ["#ffffff", "attention"],
    ["ink", "#ffffff"], ["ink", "canvas"], ["muted", "#ffffff"], ["muted", "canvas"],
    ["brand-strong", "brand-soft"], ["ok-ink", "ok-soft"], ["attention", "#ffffff"], ["brand", "canvas"],
  ];
  for (const [fg, bg] of pairs) expect(contrast(resolve(fg), resolve(bg))).toBeGreaterThanOrEqual(4.5);
});

it("defines the three radii", () => {
  expect(css).toMatch(/--radius-panel:\s*14px/);
  expect(css).toMatch(/--radius-ticket:\s*12px/);
  expect(css).toMatch(/--radius-control:\s*10px/);
});

it("keeps the platform brand token out of customer pages", () => {
  expect(filesUsingBrandToken("src/app/s")).toEqual(["src/app/s/[slug]/me/phone-membership.tsx"]);
});
```

`contrast(a, b)` is the WCAG 2 relative-luminance ratio. `resolve(x)` returns `x` when it starts with `#`, else `tokens[x]`. `filesUsingBrandToken(dir)` walks the directory and returns, sorted, the files whose text matches `/\b(?:bg|text|border|ring|outline|accent|fill|stroke|from|via|to|divide|decoration)-brand\b/`. All three helpers live in the test file.

- [ ] **Step 2: Run it and see it fail**

Run: `npx vitest run src/app/globals.test.ts`
Expected: the token, pairing and radius tests fail; the customer guard passes.

- [ ] **Step 3: Edit the `@theme inline` block in `src/app/globals.css`**

Change `--color-brand`, `--color-brand-strong`, `--color-brand-soft` to the new values and add the other ten colours and the three radii. Leave `--background`, `--foreground`, the `body` rule, the `[data-merchant-ui]` rules and `::selection` as they are.

- [ ] **Step 4: Run the test and see it pass**

Run: `npx vitest run src/app/globals.test.ts`
Expected: 4 passed.

- [ ] **Step 5: Commit** (see Global Constraints)

Message: `feat: add back-office colour and radius tokens`

---

### Task 2: Shell component

**Files:**
- Create: `src/components/shell.tsx`
- Create: `src/components/shell.test.tsx`
- Modify: `AGENTS.md` (the `src/components/` line in the project map: add `shell.tsx` (back-office and admin page frame))

**Interfaces:**
- Consumes: Task 1 utilities.
- Produces: `export function Shell({ top, nav, merchant, children }: { top: ReactNode; nav: ReactNode; merchant?: boolean; children: ReactNode })`. A server component with no hooks.

Layout decisions the markup must satisfy:
- Root: `min-h-dvh`, fills the body flex column, background `shell`, 8px gutter on all sides below `lg`, 10px from `lg`. When `merchant` is true the root carries the `data-merchant-ui` attribute; otherwise the attribute is absent.
- `top` renders inside a `<header>` directly on the shell with white text.
- `nav` renders inside an `<aside>`: white, `rounded-panel`, no shadow.
- `children` render inside `<main>`: background `canvas`, `rounded-panel`, `min-w-0`. Inside it one container: `mx-auto w-full max-w-5xl p-4 sm:p-6`. Callers supply their own grid.
- From `lg`: a two-column grid, `16rem` then `minmax(0, 1fr)`, with the header spanning both columns. The aside is sticky below the gutter and scrolls on its own when taller than the viewport.
- Below `lg`: header and aside stack above `main` inside one wrapper that is `sticky top-0 z-20` with the shell background, so the navigation stays reachable as it does today. That wrapper is `lg:contents` so it disappears from layout at `lg`.

- [ ] **Step 1: Write the failing test** in `src/components/shell.test.tsx`

```tsx
const html = (merchant?: boolean) => renderToStaticMarkup(
  createElement(Shell, { top: createElement("span", null, "TOP"), nav: createElement("span", null, "NAV"), merchant }, createElement("p", null, "BODY")),
);

it("puts each slot in its landmark", () => {
  const out = html();
  expect(out).toMatch(/<header[^>]*>.*TOP.*<\/header>/s);
  expect(out).toMatch(/<aside[^>]*>.*NAV.*<\/aside>/s);
  expect(out).toMatch(/<main[^>]*>.*BODY.*<\/main>/s);
  expect(out.match(/<main/g)).toHaveLength(1);
});

it("marks merchant text sizing only when asked", () => {
  expect(html(true)).toContain("data-merchant-ui");
  expect(html()).not.toContain("data-merchant-ui");
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `npx vitest run src/components/shell.test.tsx`
Expected: FAIL, module `./shell` not found.

- [ ] **Step 3: Implement `Shell` in `src/components/shell.tsx`** to the interface and layout decisions above.

- [ ] **Step 4: Run the test and see it pass**

Run: `npx vitest run src/components/shell.test.tsx`
Expected: 2 passed.

- [ ] **Step 5: Add the `shell.tsx` entry to the project map in `AGENTS.md`**

- [ ] **Step 6: Commit**

Message: `feat: add shared back-office shell frame`

---

### Task 3: Shop back-office layout and navigation

**Files:**
- Modify: `src/app/dashboard/[slug]/layout.tsx`
- Modify: `src/app/dashboard/[slug]/nav.tsx`
- Create: `src/app/dashboard/[slug]/layout.test.tsx`

**Interfaces:**
- Consumes: `Shell` from Task 2.
- Produces: nothing new. `Nav` keeps its signature `Nav({ items }: { items: NavItem[] })` and `NavItem` type.

What stays byte-for-byte: `generateMetadata`, the `items` arrays, the `visible` filter, `ROLE_LABEL`, `TYPE_LABEL`, `export const instant = false`.

- [ ] **Step 1: Write the failing test** in `src/app/dashboard/[slug]/layout.test.tsx`

Follow the mocking style of `src/app/dashboard/[slug]/page.test.tsx`. Mock `server-only`, `next/link` (plain `<a>` that forwards `href` and `aria-current`), `next/image` (plain `<img>`), `next/navigation` (`usePathname` returns a value held in hoisted state), `@/app/login/actions` (`signOut` as a noop), and `@/lib/auth` so `getShopAccess` returns `{ shop, role, user: { email: "owner@example.test" }, isPlatformAdmin, supabase }` with `shop = { id: "shop-1", slug: "shop", type, name: "ร้านตัวอย่าง", logo_path: null }`, where `role`, `type` and `isPlatformAdmin` come from hoisted state.

Render with `renderToStaticMarkup(await ShopLayout({ params: Promise.resolve({ slug: "shop" }), children: createElement("p", null, "PAGE") }))`.

```tsx
it("shows an owner every item of a salon", async () => {
  const out = await render({ role: "owner", type: "salon" });
  for (const label of ["ภาพรวมร้าน", "ตารางนัด", "แชท LINE", "การชำระเงิน", "ข้อมูลร้าน", "แจ้งเตือน LINE", "เวลาเปิด", "ช่าง", "บริการ", "ทีมงาน"]) expect(out).toContain(label);
  expect(out).toContain("PAGE");
});

it("shows staff only daily work", async () => {
  const out = await render({ role: "staff", type: "salon" });
  expect(out).toContain("ตารางนัด");
  expect(out).not.toContain("ภาพรวมร้าน");
  expect(out).not.toContain("ข้อมูลร้าน");
  expect(out).not.toContain("ทีมงาน");
});

it("hides payments and LINE chat from kitchen", async () => {
  const out = await render({ role: "kitchen", type: "food" });
  expect(out).toContain("หน้าจอครัว");
  expect(out).not.toContain("การชำระเงิน");
  expect(out).not.toContain("แชท LINE");
  expect(out).not.toContain("เวลารับ");
});

it("gives a platform admin a way back to the admin centre", async () => {
  const out = await render({ role: "platform_admin", type: "salon", isPlatformAdmin: true });
  expect(out).toContain('href="/admin"');
});

it("links to the customer shop and keeps sign-out", async () => {
  const out = await render({ role: "owner", type: "salon" });
  expect(out).toContain('href="/s/shop"');
  expect(out).toContain('href="/account/password"');
  expect(out).toContain("ออกจากระบบ");
});

it("marks only the current page", async () => {
  const out = await render({ role: "owner", type: "salon", path: "/dashboard/shop/bookings" });
  const current = [...out.matchAll(/<a[^>]*aria-current="page"[^>]*>(.*?)<\/a>/gs)].map((m) => m[1]);
  expect(current.length).toBeGreaterThan(0);
  for (const inner of current) expect(inner).toContain("ตารางนัด");
});
```

`platform_admin` must behave as it does today in `canManageShop`; do not mock `@/lib/shop-access`.

- [ ] **Step 2: Run it against the current layout**

Run: `npx vitest run "src/app/dashboard/[slug]/layout.test.tsx"`
Expected: all 6 pass against the unchanged layout. This is deliberate: these tests pin today's behaviour before the rewrite. If one fails, fix the test's mocks, not the layout.

- [ ] **Step 3: Rewrite the JSX of `ShopLayout` to render through `Shell` with `merchant`**

- `top`: left group holds the `BrandMark` link (`/admin` for platform admins, else `/dashboard`) and a shop chip on `shell-raised` with `rounded-control`: optional logo, shop name in bold, then type and role. The chip is `min-w-0` and the name truncates. Right group: from `lg`, three white text links: `ดูหน้าร้านลูกค้า` (opens `/s/{slug}` in a new tab), `เปลี่ยนรหัสผ่าน`, and the `signOut` form button `ออกจากระบบ`. Below `lg`, the same three as the existing 44px icon buttons with their current `aria-label`s, plus the existing `/admin` icon link for platform admins. White icons and text; hover and focus-visible use `shell-raised`.
- `nav`: `<Nav items={visible} />` once, followed from `lg` by the user email in `muted`, truncated, pinned to the bottom of the panel.
- `children`: `<div className="grid content-start gap-4">{props.children}</div>`.

- [ ] **Step 4: Restyle `nav.tsx`** (class strings only; structure, `details` disclosure, `aria-*` and logic unchanged)

| Element | New treatment |
|---|---|
| Desktop item, current | `bg-brand-soft`, `text-brand-strong`, bold, `rounded-control` |
| Desktop item, other | `text-ink`, hover `bg-canvas`, `rounded-control` |
| Desktop group label | `text-muted`, medium weight, no uppercase, no letter-spacing |
| Mobile daily item, current | `bg-brand-soft`, `text-brand-strong`, bold |
| Mobile daily item, other | `border border-line`, white, `text-ink` |
| Mobile settings `details` | `border-line`; current item as desktop current |

Remove the `-mx-4 px-4` bleed on the mobile wrapper: the white panel now supplies the padding.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run "src/app/dashboard/[slug]"`
Expected: `layout.test.tsx` 6 passed and the existing `page.test.tsx` still passes.

- [ ] **Step 6: Commit**

Message: `feat: move shop back office onto the new shell`

---

### Task 4: Platform admin shell

**Files:**
- Modify: `src/components/admin-header.tsx`
- Create: `src/components/admin-header.test.tsx`
- Modify: `src/app/admin/page.tsx` (outer wrapper only)
- Modify: `src/app/admin/auth-log/page.tsx` (outer wrapper only)

**Interfaces:**
- Consumes: `Shell` from Task 2.
- Produces: `export function AdminShell({ active, children }: { active: "shops" | "log"; children: ReactNode })`. The `AdminHeader` export is removed; both callers move to `AdminShell` in this task.

- [ ] **Step 1: Write the failing test** in `src/components/admin-header.test.tsx`

Mock `next/link`, `next/image`, `@/app/login/actions`.

```tsx
it("frames admin pages with both destinations and marks the current one", () => {
  const out = renderToStaticMarkup(createElement(AdminShell, { active: "log" }, createElement("p", null, "PAGE")));
  expect(out).toContain("Super admin");
  expect(out).toContain('href="/admin"');
  expect(out).toContain('href="/admin/auth-log"');
  expect(out).toContain('href="/account/password"');
  expect(out).toContain("ออกจากระบบ");
  expect(out).toContain("PAGE");
  const current = [...out.matchAll(/<a[^>]*aria-current="page"[^>]*>(.*?)<\/a>/gs)].map((m) => m[1]);
  expect(current).toHaveLength(1);
  expect(current[0]).toContain("ประวัติเข้าระบบ");
});

it("does not apply merchant text sizing", () => {
  expect(renderToStaticMarkup(createElement(AdminShell, { active: "shops" }, null))).not.toContain("data-merchant-ui");
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `npx vitest run src/components/admin-header.test.tsx`
Expected: FAIL, `AdminShell` is not exported.

- [ ] **Step 3: Replace `AdminHeader` with `AdminShell`**

- `top`: `BrandMark` link to `/admin`, a `Super admin` chip on `shell-raised`, then on the right `เปลี่ยนรหัสผ่าน` and the `signOut` button `ออกจากระบบ` as white text links with 44px height.
- `nav`: one `<nav>` element, responsive, not a separate mobile and desktop copy. Two links with their current icons, `ร้านทั้งหมด` to `/admin` and `ประวัติเข้าระบบ` to `/admin/auth-log`, styled like the desktop navigation items of Task 3. The active one carries `aria-current="page"`. Below `lg` the two sit side by side.
- No `merchant` flag.

- [ ] **Step 4: Update the two admin pages**

In each page replace the outer `<div className="flex min-h-dvh flex-1 flex-col">`, the `<AdminHeader ... />` line and the `<main className="mx-auto grid w-full max-w-5xl gap-N p-4 sm:p-6">` element with `<AdminShell active="...">` wrapping `<div className="grid gap-N">`, keeping each page's own gap (`gap-6` for shops, `gap-4` for the log). Nothing inside changes.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run src/components src/app/admin`
Expected: `admin-header.test.tsx` 2 passed, `shell.test.tsx` and `src/app/admin/actions.test.ts` still pass.

- [ ] **Step 6: Commit**

Message: `feat: move platform admin onto the new shell`

---

### Task 5: Whole-branch verification

**Files:** none, unless a check fails.

- [ ] **Step 1: Run the three project checks**

Run: `npm run typecheck && npx eslint && npm test`
Expected: all three exit 0.

- [ ] **Step 2: Confirm no stale references**

Run: `grep -rn "AdminHeader" src` and `grep -rn "4f46e5\|4338ca\|eef2ff" src/app/globals.css`
Expected: no output from either.

- [ ] **Step 3: Browser check on the owner's dev server**

Run `lsof -i :3000`. If nothing is listening, ask the owner to start their dev server; do not start one. Use test credentials from the project's seed or example config, or ask the owner to sign in.

At 390px, 768px and 1280px, on `/dashboard/<slug>`, `/dashboard/<slug>/bookings`, `/admin` and `/admin/auth-log`, confirm:
- slate shell visible as a gutter, white navigation panel, canvas content panel, no shadows on the panels
- no horizontal scrolling, including with a shop whose name is longer than 40 characters
- every navigation item reachable, the current one highlighted in soft blue
- Tab key shows a visible focus ring on the white links of the top bar
- `/s/<slug>` and `/s/<slug>/me` look as they did before, apart from the checkbox tint and input focus ring on the phone membership form

- [ ] **Step 4: Report**

State which widths and pages were checked by eye and which were not. Anything not checked is reported as not visually verified.

- [ ] **Step 5: Ask the owner whether to push and open a PR into `develop`**

PR body follows `CLAUDE.md` section 3: summary, files changed, review result, check results, no migration, and what was not tested.

## Out of this plan

- Ticket, receipt strip, stamp, status pill (rollout step 2, with the overview page).
- Navigation count badges (need a new query; see the spec's "Not designed yet").
- Login, password and shop-picker pages (rollout step 6). The login page keeps its indigo gradient until then.
- Any page content inside the content panel.
