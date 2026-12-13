# Generated Mini-Frontend Implementation Plan (Phase 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A generated, full-screen CRUD mini-app driven by the live schema/routes and the Phase-1 auth lifecycle.

**Architecture:** `MiniApp` overlay component mounted by `WorkspaceApp` over the (hidden, still-mounted) studio shell. All traffic is plain `fetch('/mock-api…')` so the service worker + executor pipeline is the real one; session tokens live in `sessionStorage` with a single transparent refresh-retry on 401.

**Spec:** `docs/superpowers/specs/2026-12-13-mini-frontend-design.md`

## Global Constraints

- Studio shell must stay mounted while the overlay is open (keep-alive drafts survive).
- No router changes; overlay is store-flag driven (`miniAppOpen`).
- i18n parity en/th for every new string (`miniapp` block + `topbar.openMiniApp`).
- Generated forms never send auto-increment PKs or server-generated (`now`/`uuid`) fields on create, and never the PK on edit.

### Task 1: Flag, spec export, entry button, i18n

**Files:**
- Modify: `src/store/useStudioStore.ts` — state `miniAppOpen: boolean` (init false), action `setMiniAppOpen(open: boolean)`.
- Modify: `src/lib/engine/auth-service.ts` — export `resolveUsersSpec` (keep internal `UsersSpec` type exported too).
- Modify: `src/components/workspace/TopBar.tsx` — "Open app" button (Monitor icon) before Export, calls `setMiniAppOpen(true)`.
- Modify: `src/lib/i18n.ts` — `topbar.openMiniApp`, `miniapp` block (keys in Task 2 list) en+th.
- Test: `scripts/engine-check.mts` — `resolveUsersSpec(meta.tables)` non-null with `passwordColumn.name === "password_hash"`; filtered no-users tables → null.

- [ ] Step 1: failing engine check (TS import error) → run `npm run test:engine` red.
- [ ] Step 2: implement flag/export/button/strings; `npx tsc --noEmit` green (MiniApp not mounted yet).
- [ ] Step 3: commit `feat(miniapp): overlay flag, users-spec export, TopBar entry`

### Task 2: MiniApp component + mount

**Files:**
- Create: `src/components/miniapp/MiniApp.tsx`
- Modify: `src/components/workspace/WorkspaceApp.tsx` — render `<MiniApp />` fixed overlay when `miniAppOpen`; add `hidden` to the existing root shell div while open.

**Interfaces (internal):**
- `MiniSession { accessToken, refreshToken, user: {id,email,role,name}, expiresAt }` in sessionStorage key `backend-studio-miniapp-session`.
- `apiFetch(path, init?)` → `{ status, body }`; attaches Bearer when session exists; on 401 (non-auth path) attempts one `/auth/refresh`, retries once, else clears session and flips to login view with `sessionExpired` notice.
- Route helpers: list route = enabled `GET` without `:` param; detail/create/update/delete by method+table; `:param` segments replaced with the row pk value.

- [ ] Step 1: implement login gate (or guest mode), table sidebar, list/detail/form views, two-step delete, FK/enum selects, error surfacing.
- [ ] Step 2: mount overlay; `npm run verify` green.
- [ ] Step 3: commit `feat(miniapp): generated CRUD app with real auth lifecycle`

### Task 3: Build, smoke, push

- [ ] `npm run build:webpack` PASS; prod smoke 200/wasm/sw; stop server; push; report (incl. Phase 4 candidate: DB import/export).

## Self-Review

- Spec coverage: entry ✓ T1, overlay+keep-alive ✓ T2, auth gate+refresh-retry+guest ✓ T2, generated forms incl. FK/enum/hidden rules ✓ T2, delete arm ✓ T2, verification ✓ T1/T3.
- Review Focus: (1) SW not yet controlling first load → fetch may 404 HTML; parser must fail soft with loadFailed text, never throw render. (2) 401 loop: refresh-retry exactly once, guard with a retried flag. (3) PK param name not literally `id`: replace any `:param` segment. (4) Editing a row must not send the PK or password_hash back unless changed — password field only rendered on create (hidden columns skipped on edit). (5) Tables with routes but no list route: excluded from sidebar (no dead buttons).
