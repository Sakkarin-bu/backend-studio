# Backend Studio

A local-first SQLite workbench with a stateful mock API, real JWTs, and an RBAC matrix. Everything runs in the browser tab: SQLite WASM executes real SQL, PATCH/PUT/DELETE mutate a real database, and the current state persists to IndexedDB.

## Run it

```bash
npm install          # also copies sqlite3.wasm into public/
npm run dev          # Turbopack dev server
npm run dev:webpack  # fallback for platforms without Turbopack native bindings
npm run build:webpack && npm start
```

> On Android/Termux (arm64) the native Turbopack binding is unavailable, so use the `:webpack` variants. Plain `npm run build` requires a platform Turbopack supports.

## Verify it

```bash
npm run typecheck    # strict TypeScript, no emit
npm run test:engine  # 45+ engine checks against real sqlite-wasm in Node
npm run test:sqlite  # export/deserialize + migration-transaction smoke test
npm run verify       # all of the above
```

`test:engine` seeds the CourseHub workspace and exercises JWT expiry/tampering, guest 401 vs authenticated 403, IDOR, OWN_ONLY scoping (including `?include=`), validation 422, PUT vs PATCH, conflicts 409, cascade/RESTRICT, fault injection, DDL round-trips, and the exporters.

## Studios

- **ER & Schema** — React Flow canvas, column editor, relationship builder, rebuild-based SQLite migrations.
- **API & Request Runner** — route CRUD generator, request templates, pagination/filter/sort/include, response Body/Headers/SQL/Steps.
- **RBAC & Security Matrix** — click-to-cycle role × table × action policies, actor management, JWT inspector, IDOR probe. The built-in **Full Access (bypass)** actor needs no token and no role: the executor treats it as ALLOW_ALL on every table (it is intentionally not part of the policy matrix).
- **Live Data & SQL Console** — paginated grid with FK-aware deletes, row seeding, raw SQL with result grid and history.

## Architecture

| Layer | Path | Notes |
| --- | --- | --- |
| UI shell | `src/components/workspace` | 52px top bar, collapsible rail, trace drawer, responsive sheets |
| Studios | `src/components/studios` | Four workspaces with resizable `SplitPane` layouts |
| State | `src/store/useStudioStore.ts` | zustand store, debounced meta + binary persistence, traces |
| Engine | `src/lib/engine` | request executor, RBAC evaluator, validator, sample payloads |
| SQLite | `src/workers/sqlite.worker.ts` | in-memory DB in a module worker, `foreign_keys = ON` verified |
| Persistence | `src/lib/db` | IndexedDB meta, snapshots, and WAL-free DB exports |
| Mock transport | `src/lib/engine/sw-bridge.ts`, `public/mock-sw.js` | BroadcastChannel bridge with direct-executor fallback |

The service worker intercepts `/mock-api/*`; if it is not controlling the page, requests run directly through the same executor instead of being stubbed.

## Server mode (real backend)

Switch **Local → Server** in the top bar. The same studio then runs against a real
Next.js server (`src/app/api/*` + a root catch-all for the designed routes):

- **First run:** open the deployed site, register — the first account becomes the
  admin/owner. Afterwards registration is admin-only; sign-in uses an httpOnly
  session cookie (revocable server-side).
- **Design meta** (tables, routes, policies) is stored server-side and mirrored
  into IndexedDB as a cache; entering server mode loads the server copy (or
  pushes the local design on first connect). Saving the design also syncs
  physical DDL to the connected database.
- **Public API:** designed routes are served at the deployment hostname
  (`/users`, `/users/:id`, filters, nested lists…) by the same executor
  (JWT + RBAC + validation + hashing). External apps authenticate with a
  Bearer JWT from `/auth/login` (app users in your `users` table) or an API
  token issued in **RBAC & Security → API tokens** (`Authorization: Bearer bsat_…`).
- **Databases:** one adapter interface behind `src/server/db.ts` —
  local SQLite file via `node:sqlite` (default `./data.db`, `/tmp` on Vercel),
  Turso/libSQL over HTTP (`LIBSQL_URL` + `LIBSQL_AUTH_TOKEN`), Postgres
  (`DATABASE_URL=postgresql://…`, e.g. Supabase/Neon pooler URL), or MySQL
  (`DATABASE_URL=mysql://…`). Set `DATABASE_DRIVER` (`libsql-http` |
  `sqlite-file` | `postgres` | `mysql`) to override auto-detection.
- **Connecting from the UI:** in Server mode, open **Connection** (top bar, or
  the gate screen before sign-in) and enter the driver + URL (+ token) —
  e.g. a Supabase Postgres connection string. The profile is saved in this
  browser's IndexedDB, applied immediately, and sent with admin requests as
  an `x-bs-connection` header; it overrides the env config for studio calls
  (external API callers still use the deployment env profile). Treat the
  saved credentials like a vault key: only on trusted devices. Your admin
  session token is kept in `localStorage`, so you stay signed in across
  reloads and new tabs until logout or expiry (7 days).

On Vercel, set `LIBSQL_URL`/`LIBSQL_AUTH_TOKEN` (Turso) and `AUTH_SECRET` for
durable data; the `/tmp` file fallback is for testing only and may reset when
the instance recycles. Local mode (SQLite WASM entirely in the tab) remains
available offline and is the default for existing workspaces.
