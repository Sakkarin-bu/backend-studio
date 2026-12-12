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
