# Backend Studio — agent notes

Local-first SQLite workbench (Next 16 App Router, TS strict, Tailwind 4, zustand).
Everything runs in the browser tab: real SQLite WASM, a stateful mock API, JWT/RBAC,
and IndexedDB persistence. Git repo: public `Sakkarin-bu/backend-studio` on GitHub (branch `main`, remote `origin`).

## Commands (read this first)

This dev environment is Android/Termux arm64: **Turbopack is unavailable** — plain
`npm run dev` / `npm run build` fail. Always use the webpack variants:

```bash
npm install                 # postinstall copies sqlite3.wasm → public/
npm run dev:webpack         # dev server
npm run build:webpack       # production build (also type-checks)
npm start -- -p 3000        # production server
npm run verify              # typecheck + engine + sqlite runtime (run before finishing)
npm run test:engine         # single suite: scripts/engine-check.mts (~70 checks)
npm run test:sqlite         # scripts/sqlite-runtime-check.mts only
```

- Shell is **fish**: no `$?` (use `$status`), no unquoted `$var` assignments. Wrap
  compound commands in `bash -c '...'`. Prefer the `/data/data/com.termux/files/usr/tmp/opencode`
  dir over `/tmp` for scratch/log/pid files (e.g. `next-3000.pid` holds the prod server pid).
- If `public/sqlite3.wasm` is missing, run `node scripts/copy-sqlite-wasm.mjs`.
- `npm run build` may rewrite `tsconfig.json` (adds `.next/dev/types/**`) — harmless.
- Smoke test: start prod server on a free port, curl `/`, `/sqlite3.wasm`
  (`application/wasm`), `/mock-sw.js`; kill via the pid file. Rebuild **while a prod
  server is running → restart it afterwards** or it serves stale chunks.
- No browser/Playwright in this environment: SW interception, drag/resize, and touch
  scrolling cannot be E2E-tested here. Verify via typecheck + suites + build + curl.

## Architecture map

| Area | Entry point | Notes |
| --- | --- | --- |
| App shell | `src/app/layout.tsx`, `src/components/workspace/WorkspaceApp.tsx` | Boot gate (waits for `initialized`), visited-lazy keep-alive studios |
| State hub | `src/store/useStudioStore.ts` (~1900 lines) | zustand; persistence, undo/backups, schema sync, traces all live here |
| Request engine | `src/lib/engine/request-executor.ts` | JWT → RBAC → validation → SQL pipeline; `ExecutorContext` in same file |
| RBAC | `src/lib/engine/rbac-evaluator.ts` | `authorize()`, `getPolicy()`, bypass short-circuits |
| Validation | `src/lib/engine/validator.ts` | `prepareRecord()` — Zod coercion, transforms, hashing (shared by API + manual insert) |
| SQLite worker | `src/workers/sqlite.worker.ts`, client `src/lib/db/sqlite-client.ts` | Singleton `sqlite` export: `exec` / `execScript` / `migrate` / `exportDb` / `importDb` |
| Schema compile | `src/lib/db/schema-compiler.ts` | DDL generation + table-rebuild migration plans |
| SQL→schema sync | `src/lib/db/schema-sync.ts` | Pure merge fn (unit-tested); store introspects via PRAGMAs |
| MySQL shim | `src/lib/db/mysql-compat.ts` | Dialect translation + statement splitting for the SQL console |
| Persistence | `src/lib/db/indexeddb-store.ts` | IDB **v3**: `meta`, `snapshots`, `backups`, `history` stores |
| Mock transport | `src/lib/engine/sw-bridge.ts`, `public/mock-sw.js` | BroadcastChannel; direct-executor fallback |
| Seed | `src/lib/starter/coursehub-seed.ts` | `starterTables/Routes/Actors`, `seedStarterWorkspace`, `seedShowcaseRows` |
| i18n | `src/lib/i18n.ts` | `UI_TEXT.en` is the shape; `th` must mirror it (TS enforces) |
| Icons | `src/components/ui/icons.tsx` | Hugeicons adapter — see Icons below |
| Types | `src/types/studio.ts` | Single source for schema/route/actor/response types |

## Invariants & gotchas (learned the hard way)

- **SQLite**: in-memory DB in a worker; `PRAGMA foreign_keys = ON` always (console
  rejects attempts to turn it off). Persistence = `sqlite3_js_db_export` bytes +
  workspace meta in IndexedDB, debounced (meta 350ms, DB 500ms chained).
- **Mock API is browser-only by design**: the service worker intercepts `/mock-api/*`
  only from same-origin pages it controls. External curl/Postman gets the Next 404 —
  that is correct, do not "fix" it by adding a server route unless asked. Multi-tab:
  each tab has its own DB; a broadcast request may execute in several tabs.
- **Bypass actor**: role `bypass` (`actor_bypass`, "Full Access") needs no token and
  skips policy/ownership checks entirely; it is deliberately **not** a matrix role
  (`rolesFromActors` and `PolicyMatrix` exclude it). It is also the forced starting
  actor on every load (`normalizeMeta`), fresh seed, and reset. Fault injection and
  schema-hidden columns still apply to it.
- **Schema edits**: UI changes go through table-rebuild migrations keyed by stable
  column IDs (`schema-compiler.ts`); renaming/dropping a referenced key column is
  blocked. Raw SQL (console) is reconciled by `schema-sync.ts`: existing UI metadata
  (validation/transform/hash/hidden/position) survives for surviving columns — never
  overwrite an existing column's `type` from PRAGMA (BOOLEAN is stored as INTEGER).
  `runSql` also translates MySQL-isms and runs multi-statement scripts.
- **Undo/backups**: `captureWorkspace()` + `pushUndo()` (cap 30, persisted to IDB
  `history` so Undo survives refresh) and `takeBackup()` (IDB `backups`, cap 20,
  survives reset). Capture **only around discrete mutations**, never keystrokes or
  reads — `pushUndo` skips unchanged states. `clearBackups` is permanent (no undo).
  Destructive actions auto-backup first (drop/migration/clear-all/reset/SQL-DDL).
- **Keep-alive studios**: `WorkspaceApp` mounts each studio lazily on first visit,
  then keeps it mounted (`hidden` when inactive). Switching back to conditional
  unmount loses runner drafts, SQL text, grid paging, and editor drafts.
- **RequestRunner**: drafts (incl. last response) persist per route in the store
  (`runnerDrafts`, memory-only). `ApiStudio` keys it by `route.id` **only** — adding
  method/path to the key remounts and wipes typing. External-target mode
  (`store.externalTarget`, memory-only) sends real fetches; the mock JWT is never
  sent externally (only the user-pasted token, `Bearer` auto-added/stripped).
- **Icons — do not import from `lucide-react`** (still in deps but unused). Import from
  `@/components/ui/icons`: lucide-compatible names backed by `@hugeicons/*` (stroke
  1.75). Adding an icon = add one mapping line there; verify the export name exists in
  `node_modules/@hugeicons/core-free-icons/dist/types/`.
- **Fonts**: Ubuntu (latin) + Sarabun (thai) + JetBrains Mono via next/font variable
  classes **on `<body>`**. Never declare an intermediate CSS variable on `:root`
  referencing `--font-*` — it resolves at `:root` where those vars don't exist and
  the whole stack becomes invalid (this exact bug nuked all sans text once).
  Reference `--font-ubuntu`/`--font-sarabun` directly in `@theme --font-sans` and the
  body rule. Mono stack = JetBrains → Sarabun → system, so Thai inside mono elements
  falls back to Sarabun while Latin stays JetBrains.
- **Layout/scroll chains**: every flex ancestor of a scroll region needs
  `min-h-0` **and** `min-w-0`, and `flex-1` only works if the parent is actually
  `display:flex`. `Panel` needs `h-full` inside DataStudio panes. CodeMirror
  scrolling: editable fixed-height editors rely on `.cm-scroller`
  (`overflow-x/y:auto` set in `globals.css`); read-only/tall code (Export) uses
  `height="auto"` inside an `overflow-auto` viewport instead. SQL Console editor
  viewport is `h-[clamp(140px,36dvh,340px)]` (bounded, scrolls inside beyond that).
- **Sheets/dialogs**: `SheetContent`/`DialogContent` render a close X by default —
  never `showClose={false}` on a full-width mobile sheet (no overlay visible to tap).
  Sole exception: ErStudio mobile sheet, whose `TableEditor` owns its close button.
- **i18n**: add new strings as keys in **both** `en` and `th`. Style rule: translate
  explanatory sentences, general words/buttons/statuses to Thai; keep English for
  loanwords (token, Download, Run, Loading, snapshot, trace) and dev terms (policy,
  workspace, schema, endpoint, route, migration). Store toasts go through
  `toastText()`; actor descriptions localize via `actorDescription()` by actor id.
  Detection: stored pref → browser `th` → `Asia/Bangkok` tz → `en`.

## Testing quirks

- `npm run verify` = `typecheck && test:engine && test:sqlite`, in that order.
- `test:engine` runs real sqlite-wasm in Node against an adapter — it imports
  store-independent modules only (engine, validator, schema-sync, mysql-compat,
  exporters). Store actions (undo/backups/worker paths) are **not** covered there.
- Expected noise: `SQLITE_CONSTRAINT_FOREIGNKEY` warning from an intentional
  FK-rejection assertion — not a failure.
- `README.md`'s architecture table lags newer features (undo, backups, i18n,
  hugeicons, schema sync) — trust `package.json` and the code over it.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
