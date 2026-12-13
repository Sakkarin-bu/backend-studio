# Auth Lifecycle — Design

Date: 2026-12-13
Status: Approved by owner ("เริ่มเลย", 2026-12-13)
Approach chosen: **B — executable full-system prototype with test scenarios** (over A: Postman clone; C: teaching lab)

## Intent and why

Backend Studio's purpose is to **design a complete system (DB + API + auth + frontend) realistically without deploying anything real**. Everything runs in the browser tab on real SQLite WASM; the mock transport executes against that database, so behavior — FK enforcement, validation, ownership scoping — is genuinely exercised rather than drawn.

Today authentication is the weakest realism link: actors are pre-made identities and tokens are minted client-side with a fixed secret (`createActorToken`). There is no credential check, no refresh/revocation lifecycle, and no lockout. Phase 1 closes that gap so the simulated system's auth behaves like a real one: register → login → refresh → logout, with theft detection and brute-force lockout.

## Goals

- Real credential flow against the workspace's `users` table: `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`.
- Short-lived access JWT + rotating opaque refresh token; refresh-token reuse revokes all of the user's sessions.
- Logout actually revokes: access tokens issued by login carry `jti` and are checked against the session store on every request.
- Brute-force lockout: N consecutive failures lock the account for a duration (423).
- Per-workspace settings (TTLs, lockout policy, JWT secret), editable from the RBAC studio.
- An "Auth lifecycle" panel in the RBAC studio to drive login/refresh/logout and see session state + expiry countdown.

## Non-goals (later phases)

- OAuth/social login, email verification, password-reset mail flow, MFA.
- API test scenarios with assertions/chaining (Phase 2), generated mini-frontend (Phase 3), DB file import/export (Phase 4).

## Constraints

- Browser-only: no server, no real network/TLS. Realism is behavioral, not infrastructural.
- Backward compatibility: bypass actor, actor switching, and lab token modes (valid/expired/tampered) keep working unchanged; existing engine checks stay green.
- i18n parity: every new UI string lands in both `en` and `th`.
- System tables are prefixed `_auth_` and must stay invisible to ER/schema-sync.

## Approach

Auth endpoints are handled by the executor before table-route matching (they are not table-bound `ApiRoute`s). Logic lives in a new focused module `src/lib/engine/auth-service.ts`; `request-executor.ts` intercepts `/auth/*`, computes the caller's role for the register privilege check, delegates, and wraps the result in the standard response envelope (trace, sql log, headers).

- **Users table convention:** table named `users`; email column `email`; password column first match of `password_hash`, `password`; optional `role`, `name`. Primary key via existing `primaryKeyOf`. If the convention isn't met, auth endpoints answer `503 auth_not_configured`.
- **Register:** payload is mapped (`password` → password column) and run through `prepareRecord(table, payload, "create")`, so transforms/hashing/validation are identical to a normal POST. `role` is forced to `"user"` unless the caller is privileged (verified admin JWT or bypass actor). Duplicate email → `409 email_taken`.
- **Login:** lookup by email, `verifyPassword` against the stored hash (pbkdf2 format `pbkdf2$iterations$salt$hex`; falls back to plain SHA-256 hex). Unknown email and wrong password return the same `401 invalid_credentials`. Success issues a session (below) and returns `{ accessToken, refreshToken, tokenType: "Bearer", expiresIn, user: { id, email, role, name } }`.
- **Sessions:** system table `_auth_sessions(id, user_id, refresh_hash, access_jti, expires_at, revoked_at, replaced_by, created_at)`, created lazily with `CREATE TABLE IF NOT EXISTS`. Refresh tokens are opaque (`randomHex(32)`), stored only as SHA-256 hashes. Access JWT = session id as `jti`, signed with the workspace secret, claims shaped exactly like today's actor tokens (`sub/id/name/role/email`) so RBAC resolution is unchanged.
- **Refresh rotation + theft detection:** presenting a valid refresh token revokes its session (`replaced_by` set) and issues a new pair. Presenting an already-rotated token revokes **all** sessions of that user and answers `401 token_reuse_detected`.
- **Access-token revocation check:** after JWT verification, if claims carry `jti`, the executor looks the session up; revoked → `401 session_revoked`. Lab-minted tokens have no `jti` and skip the check (unchanged behavior).
- **Lockout:** `_auth_attempts(email PRIMARY KEY, failures, locked_until, updated_at)`. At threshold (default 5) the account locks for `lockoutMinutes` (default 15) → `423 account_locked`. Successful login clears the counter.
- **Logout:** `POST /auth/logout` with `{ refreshToken }` revokes that session → `200 { ok: true }`.

## Settings

`AuthSettings` on `WorkspaceMeta` (normalized with defaults for older workspaces):

| Key | Default |
|---|---|
| `jwtSecret` | `backend-studio-demo-secret-v1` (current `MOCK_JWT_SECRET`) |
| `accessTtlSec` | 900 |
| `refreshTtlSec` | 604800 (7 days) |
| `lockoutThreshold` | 5 |
| `lockoutMinutes` | 15 |

`ExecutorContext` gains optional `authSettings`; engine tests may omit it (defaults apply). Changing the secret invalidates outstanding tokens, as in real systems.

## UI (Phase 1 slice)

New `AuthLifecycleCard` in the RBAC studio: email/password form, Login / Refresh / Logout actions, current-session readout (user, role, access expiry countdown decoded from the JWT), and numeric settings fields. Session state is memory-only in the store (`authSession`), set by login/refresh actions that call the executor through the existing `sendApiRequest`; it is not persisted to workspace meta. All strings via i18n (en+th).

## Calls made by the builder (correctable)

- Refresh tokens are opaque strings, not JWTs (rotation/revocation is the realistic part).
- Access TTL default 900s even though lab tokens stay 3600s — two token classes coexist during the transition.
- `_auth_` tables are real SQLite tables (export with the DB, survive reload), excluded from schema sync by name pattern.

## Verification

New section in `scripts/engine-check.mts`: register happy path + duplicate 409 + role-escalation blocked; login wrong password and unknown email both generic 401; login issues tokens that pass existing RBAC flow; lockout after threshold → 423; refresh rotation works and old-token reuse revokes everything; logout revokes access (`session_revoked`); custom short TTL produces an expired access token. Then `npm run verify`, `npm run build:webpack`, prod smoke test.
