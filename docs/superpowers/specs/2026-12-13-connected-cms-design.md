# Connected CMS Mode — Design (Phase 6)

Date: 2026-12-13
Status: Direction approved by owner — hybrid: real server mode (option A) **plus** the existing local WASM simulation mode kept intact. MiniApp (auto-generated app + builder) is removed entirely.

## Intent

Backend Studio becomes a system design tool whose designs can run for real:

- **Local mode (existing, unchanged):** SQLite WASM in the tab, IndexedDB persistence, simulated actors/JWT/Phase-1 auth lifecycle. Default for existing workspaces; used for offline play and tests.
- **Server mode (new):** the same studio backed by a real Next.js server. The website itself requires a real login (admin gate). Tables/columns designed in the UI are created in a real database; a public REST API serves the designed routes (`/{table}`, `/{table}/{id}`, nested, filters) on the deployment hostname (e.g. `your-app.vercel.app/users`) with the same JWT/RBAC/validation engine, now executing server-side. The API test runner and scenarios target the real API in this mode.

## Deployment model

- Next.js API route handlers are the server. One implementation serves both local self-hosting (`npm run build && npm start` on any Node machine) and Vercel.
- Database driver: **libSQL** (`@libsql/client`) — one adapter covers a local file (`file:data.db`, self-host) and remote Turso (`libsql://…` + auth token, Vercel-friendly). Postgres/Supabase adapters are future additions behind the same interface; not in Phase 6 scope.
- **Vercel caveat (documented, accepted by owner):** without `LIBSQL_URL`, the server falls back to a local file under `/tmp`, which survives only while the instance is warm — fine for testing, data may vanish on cold start. Production on Vercel should set `LIBSQL_URL`/`LIBSQL_AUTH_TOKEN` (Turso) and `AUTH_SECRET`.
- Cross-origin server URLs are supported (`serverUrl` setting, `credentials: "include"`); same-origin (default, empty string) needs no CORS. Public data API sends permissive CORS headers for token-authenticated clients.

## Data model

Two layers, both in the connected database in server mode; IndexedDB remains the local-mode store and acts as a cache in server mode.

System tables (server DB):
- `_bs_meta(key, value, updated_at)` — workspace design JSON (`WorkspaceMeta` minus runtime-only fields), the server-mode source of truth.
- `_bs_users(id, email unique, name, password_hash, role, created_at, disabled_at)` — real login accounts. Passwords hashed with the existing PBKDF2 format.
- `_bs_sessions(id=jti, user_id, expires_at, revoked_at, created_at)` — revocable admin sessions.
- `_bs_api_tokens(id, name, token_hash, role, created_at, last_used_at, revoked_at)` — Phase 6.4 external API tokens.

User tables are physical tables in the same database, created/altered from the design by DDL sync (Phase 6.2). The existing executor (`executeMockRequest`) runs unchanged server-side over an `ExecutorDb` adapter implemented for libSQL — JWT verification, RBAC policies, validation, hashing, fault injection (`latencyMs` server-side), and the Phase-1 `/auth/*` lifecycle against the `users` convention all carry over.

Admin authentication (studio gate):
- Registration is open **only until the first admin exists**; afterwards only a logged-in admin can create accounts (`POST /api/auth/register` enforces this).
- Login sets an httpOnly `bs_auth` cookie (HS256 JWT, `jti` session row, 7-day expiry). Secret from `AUTH_SECRET` env, else generated once and stored in `_bs_meta`.
- `GET /api/auth/me` drives the client gate; `POST /api/auth/logout` revokes the session.

Meta sync:
- Entering server mode fetches `/api/admin/meta`; missing → current local meta is pushed (first-connect migration). Afterwards saves go to both IndexedDB (cache) and the server (debounced PUT). Switching back to local mode keeps editing the cached copy.

## API surface (server mode)

| Path | Auth | Purpose |
|---|---|---|
| `GET /api/health` | public | liveness + driver info |
| `GET /api/auth/status` | public | `{ hasAdmin }` for first-run gate |
| `POST /api/auth/register` | first-admin or admin | create account |
| `POST /api/auth/login` · `/logout` · `GET /me` | admin session | studio gate |
| `GET/PUT /api/admin/meta` | admin | design persistence |
| `POST /api/admin/exec` | admin | structured internal ops (DDL sync, SQL console, grid writes) — Phase 6.2 |
| `ANY /{designed-route}` (root catch-all) | per policy (Bearer JWT / API token / guest) | public CMS API reusing the executor |

## Removal of MiniApp

Delete `src/components/miniapp/*`, `src/lib/miniapp/template.ts`, TopBar "Open app", `miniAppOpen` state/overlay, `miniapp` i18n keys, `WorkspaceMeta.miniApps` (normalized away), and the seeded-miniapp engine check. Historical spec/plan docs remain as record.

## Phased rollout

- **6.1 Server skeleton:** libSQL adapter + system tables, real admin auth + gate, meta sync, mode switch in TopBar, MiniApp removal. Local mode untouched and still default.
- **6.2 Physical tables + data operations:** DDL sync on meta save (create/add-column), Grid/ER/SQL-console operations via admin exec in server mode.
- **6.3 Real-API testing:** Runner + Scenarios target the server in server mode (root-level designed paths, cookie or Bearer), SQL console via admin exec.
- **6.4 External API hardening:** API tokens issue/revoke UI, auth rate limiting, CORS handling, deploy documentation (local file vs Turso env), README update.

## Verification

Per phase: `npm run verify` (existing engine suite must stay green — local mode unchanged), `typecheck`, production webpack build, prod smoke (`/`, `/api/health`, `/api/auth/status`, `/sqlite3.wasm`). Server auth/meta flows additionally checked with curl against the built server (register first admin → 403 on second public register → login → meta round-trip). No browser E2E available in this environment.
