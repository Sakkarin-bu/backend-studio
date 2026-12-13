# Connected CMS Mode Implementation Plan (Phase 6)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Real server mode (admin login gate, server-persisted design meta, public designed-route API over libSQL) alongside the unchanged local WASM mode; MiniApp removed.

**Architecture:** New `src/server/` modules (libSQL singleton + `ExecutorDb` adapter, auth helpers, meta store) consumed by Next route handlers under `src/app/api/*` plus a root catch-all for designed routes. Client gains `runtimeMode`/`serverUrl` in meta; server meta sync is debounced beside the existing IndexedDB save. Local mode code paths are not modified except meta normalization.

**Tech Stack:** Next 16 route handlers (Node runtime), `@libsql/client`, existing executor/validator/RBAC pure modules reused server-side, zustand, i18n en/th.

**Spec:** `docs/superpowers/specs/2026-12-13-connected-cms-design.md`

## Global Constraints

- Local mode is the default and must remain byte-for-byte behaviorally unchanged; existing engine checks stay green every phase.
- MiniApp is deleted entirely (components, template lib, TopBar entry, overlay, i18n keys, seed project, engine check).
- Secrets never reach the client bundle: `AUTH_SECRET`, `LIBSQL_AUTH_TOKEN` are server-only env reads. Admin session is an httpOnly cookie.
- Registration endpoint: open only while no admin exists; afterwards admin-only.
- All SQL values parameterized; identifiers only from validated meta (existing `quoteIdent` usage). Admin exec (6.2) is admin-session-only.
- Every stored meta save in server mode goes to IndexedDB cache **and** `PUT /api/admin/meta` (debounced, errors surface in `lastSaveError`).
- i18n parity: gate/mode strings in en+th (`serverMode` block).

## Review Focus

1. First-run race: two simultaneous first registrations — unique email constraint + has-admin check inside the insert path; loser gets 403/409, never a second admin.
2. Cookie session revocation: logout revokes `jti` row; `/api/auth/me` and admin routes must reject revoked sessions (not just bad signatures).
3. Meta push on first connect must not clobber a server meta that already exists (GET first; only PUT when 404).
4. Catch-all route must not swallow `/`, static assets (`/sqlite3.wasm`, `/mock-sw.js`, `/_next/*`) or `/api/*`; verify with curl smoke in 6.1.
5. Switching local→server→local must not lose unsaved IDB state: mode is part of meta; local boot path identical to today.

---

### Phase 6.1 — Server skeleton, real admin auth, meta sync, mode switch, MiniApp removal

**Files:**
- Install: `@libsql/client`
- Create: `src/server/db.ts` — singleton client from env (`LIBSQL_URL`/`LIBSQL_AUTH_TOKEN`; default `file:/tmp/backend-studio.db` when `VERCEL` env set, else `file:./data.db`), `getServerDb(): ExecutorDb` adapter mapping libSQL results to `QueryResult`, `ensureSystemTables()`, `getMetaRecord()/putMetaRecord()`.
- Create: `src/server/auth.ts` — password hash/verify (reuse `pbkdf2Hash`/`verifyPassword`), JWT sign/verify (reuse `signJwt`/`verifyJwt`, secret from `AUTH_SECRET` or `_bs_meta['auth_secret']` generated once), cookie parse/set/clear, `requireAdmin(request)`, session create/revoke.
- Create routes: `src/app/api/health/route.ts`, `src/app/api/auth/status/route.ts`, `.../register/route.ts`, `.../login/route.ts`, `.../logout/route.ts`, `.../me/route.ts`, `src/app/api/admin/meta/route.ts` (GET/PUT), `src/app/[...path]/route.ts` (designed-route catch-all → `executeMockRequest` with server adapter + stored meta; 404 JSON when no meta yet).
- Modify: `src/types/studio.ts` — `WorkspaceMeta.runtimeMode: "local" | "server"`, `serverUrl: string`; remove `MiniAppProject`/`miniApps`.
- Modify: `src/store/useStudioStore.ts` — state `runtimeMode`, `serverUrl`, `serverUser`, `serverAuthStatus: "unknown"|"guest"|"authed"|"unavailable"`; actions `setRuntimeMode`, `setServerUrl`, `refreshServerAuth`, `serverLogin`, `serverRegister`, `serverLogout`, `pushMetaToServer`; meta plumbing (normalize/current/restore/reset/seed defaults `local`/`""`); `initialize()` in server mode fetches meta (push on 404); save paths also PUT meta when server+authed; delete all miniapp state/actions.
- Modify: `src/components/workspace/WorkspaceApp.tsx` — remove MiniApp overlay branch; add server gate screen when `runtimeMode==="server"` and not authed (login form, or register form when `hasAdmin===false`).
- Modify: `src/components/workspace/TopBar.tsx` — remove Open app button; add Local/Server segmented switch + server status dot.
- Delete: `src/components/miniapp/*`, `src/lib/miniapp/template.ts`; remove `miniapp` i18n block + `topbar.openMiniApp`; add `serverMode` i18n block (gate strings, mode labels).
- Modify: `src/lib/starter/coursehub-seed.ts` — drop `miniApps` sample; add `runtimeMode: "local"`, `serverUrl: ""`.
- Modify: `scripts/engine-check.mts` — remove seeded-miniapp check.

- [ ] Step 1: install `@libsql/client`; grep-verify no other consumer of removed exports (`rg "miniapp|MiniApp|miniApps" src` clean after edits).
- [ ] Step 2: server modules + routes; adapter unit sanity via curl in Step 6.
- [ ] Step 3: client mode/gate/meta sync; MiniApp deletion.
- [ ] Step 4: `npm run verify` green (local mode unchanged).
- [ ] Step 5: `npm run build:webpack` PASS (route handlers typecheck; ensure catch-all doesn't break static prerender of `/`).
- [ ] Step 6: prod smoke + curl auth flow: `/api/health` 200 → `status.hasAdmin=false` → register admin 201 → second public register 403 → login cookie → `/api/auth/me` 200 → `PUT /api/admin/meta` → GET round-trip → logout → `/me` 401. Stop server.
- [ ] Step 7: commit per logical chunk (server, client, removal) + push.

### Phase 6.2 — Physical tables + data operations in server mode

- DDL sync: on server meta save, diff design tables vs physical (`_bs` excluded): `CREATE TABLE` missing (reuse `buildCreateTable`), `ALTER TABLE ADD COLUMN` missing columns; renames/drops via rebuild plan executed server-side through admin exec.
- Store: in server mode, ER draft apply / create/drop table / grid CRUD / SQL console route through `POST /api/admin/exec` (admin cookie) instead of the local worker; local mode unchanged.
- Grid reads in server mode via admin exec `SELECT` (studio is admin) — public reads still go through the catch-all with policies.
- Gates: verify + build + curl create-table → insert via public API → read back.

### Phase 6.3 — Runner + Scenarios against the real API

- `sendApiRequest` branches by mode: server mode → `fetch(serverUrl + path)` with `credentials:"include"` same-origin (Bearer override still honored), response normalized to `MockApiResponse`.
- SQL console in server mode posts to admin exec and renders results; local mode unchanged.
- Scenario sample unchanged (uses `/auth/login` root path → catch-all executor in server mode when a `users` table exists).
- Gates: verify + build + curl runner-equivalent flows.

### Phase 6.4 — API tokens, hardening, deploy docs

- `_bs_api_tokens` + admin endpoints (issue/list/revoke), RBAC studio panel for tokens; catch-all accepts `Authorization: Bearer <api-token>` mapped to its role.
- Auth endpoints: simple in-memory rate limit (5/min/IP on login/register) for the single-instance test deployment.
- Public API CORS headers on catch-all responses + `OPTIONS` handling.
- README: local self-host (`data.db`), Vercel env (`LIBSQL_URL` Turso, `AUTH_SECRET`), first-admin flow, endpoint map.

## Self-Review

- Spec coverage: hybrid modes ✓ 6.1, libSQL adapter ✓ 6.1, admin auth/gate ✓ 6.1, meta sync + IDB cache ✓ 6.1, physical DDL + data ops ✓ 6.2, runner/scenarios/SQL console ✓ 6.3, tokens/hardening/docs ✓ 6.4, MiniApp removal ✓ 6.1.
- Review Focus: (1) register race → unique constraint + re-check in tx; (2) revocation checked in `requireAdmin`; (3) GET-before-PUT on first connect; (4) catch-all vs static smoke list in 6.1 Step 6; (5) local default preserved by meta normalization.
- Proportion: 6.1 is the large slice (server skeleton); 6.2–6.4 are incremental and each leaves a working system.
