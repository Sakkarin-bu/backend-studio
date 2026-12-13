# Mini App Builder — Design (Phase 5)

Date: 2026-12-13
Status: Approved by owner ("ทำ phase 5 ต่อเลย คืออัพเกรด miniapp")
Parent: `2026-12-13-mini-frontend-design.md` (Phase 3 auto-generated app)

## Intent

Phase 3's mini-app is a read-only generated viewer. The owner wants to **author their own mini frontend**: write/edit HTML+JS (layout, texts, forms), call the mock API with ordinary `fetch('/mock-api/…')` or a small `App` helper, include login/register and CRUD flows, validate on the client, and render differently per auth state/role (guest vs user vs admin). Projects persist in the workspace meta (IndexedDB) so they survive reloads. A seeded shop-demo template proves the model end-to-end (guest → login/register → user browses products → admin manages them).

## Architecture

- **Projects:** `MiniAppProject { id, name, html, updatedAt }` in `WorkspaceMeta.miniApps`, CRUD via store actions (`upsertMiniApp`, `deleteMiniApp`), autosaved on every edit through the existing debounced meta persistence.
- **Preview:** sandboxed `<iframe sandbox="allow-scripts allow-modals" srcDoc>` (opaque origin — no access to studio DOM/storage). A prelude script injected ahead of user code:
  - overrides `window.fetch` for `/mock-api/…` URLs into `postMessage` requests to the parent;
  - exposes `window.App` = `{ request/get/post/put/patch/del, login, register, me, logout }`.
- **Parent bridge:** the builder listens for `bs-fetch` / `bs-me` / `bs-logout` messages, executes them against `/mock-api` from the (service-worker-controlled) parent page with the shared mini-app session token (same `sessionStorage` key as Phase 3, so login carries across auto-app and builder), captures tokens from `/auth/login|refresh` successes, and performs the single transparent refresh-retry on 401. This makes user code feel exactly like a deployed SPA talking to a backend.
- **Views:** MiniApp overlay gains tabs **Auto app | App builder**. Builder = project list + editor/preview split (stacked Edit/Preview tabs on small screens), desktop/mobile preview widths, and a **full-preview** mode that hides the studio builder chrome and gives the iframe the whole overlay. Snippet buttons append starter blocks (login form, register form, CRUD grid, role gate) to the code.
- **Seeded template:** "Shop demo" project using the starter `courses` table as products: guest sees login/register; any logged-in user browses products; admin additionally gets create/delete controls — demonstrating role-conditional rendering with real API calls.

## Non-goals

Drag-and-drop component canvas (code-first instead), JSX/React authoring, multi-file projects, publishing/hosting the generated app outside the tab, code execution outside the sandbox.

## Verification

Engine check: seeded workspace meta carries a valid `miniApps` sample. UI verified by typecheck + full verify + production build + smoke test. Interactive iframe/postMessage flows cannot be E2E-tested in this environment (no browser), same limitation as SW interception before.
