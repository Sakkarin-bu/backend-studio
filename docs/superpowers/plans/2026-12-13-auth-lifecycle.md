# Auth Lifecycle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Real register/login/refresh/logout lifecycle against the workspace `users` table — rotating refresh tokens, revocable access JWTs, and lockout — driven from a new RBAC-studio panel.

**Architecture:** New `src/lib/engine/auth-service.ts` owns all auth logic (settings resolution, system tables, endpoint handlers) and is called by `request-executor.ts` whenever the path starts with `/auth/`, before table-route matching. Sessions live in a real SQLite system table `_auth_sessions`; access tokens carry `jti = session id` so the existing JWT→actor resolution gains a revocation check with zero changes to RBAC semantics.

**Tech Stack:** TypeScript strict, SQLite WASM (worker), WebCrypto (HMAC-SHA256 JWT, PBKDF2), zustand store, i18n en/th, `scripts/engine-check.mts` suite.

**Spec:** `docs/superpowers/specs/2026-12-13-auth-lifecycle-design.md`

## Global Constraints

- Build/test with webpack variants only (`npm run build:webpack`, `npm run verify`) — plain `next build` fails on this ARM platform.
- Backward compatibility: bypass actor, actor switching, lab token modes, and all existing engine checks remain green.
- Every new UI string exists in both `en` and `th` (`src/lib/i18n.ts`); `UI_TEXT.th` mirrors `en` or typecheck fails.
- Tables prefixed `_auth_` must never appear in studio schema (excluded in `syncTablesFromDb` and in the store's `introspectDbTables` query).
- No new dependencies. `PRAGMA foreign_keys = ON` behavior untouched.
- Purpose framing (owner, 2026-12-13): Backend Studio designs a full system realistically **without deploying anything real** — behavior must be real, infrastructure stays simulated.

## Review Focus

1. Custom users tables: password column named `password` (not `password_hash`), missing `role`/`name` columns — login must still work with role=`user`, name=email prefix.
2. Workspace with no `users` table (or no email/password column): auth endpoints answer `503 auth_not_configured`, never throw.
3. Refresh-token reuse after rotation: second use of the old token revokes **all** sessions of that user (`401 token_reuse_detected`).
4. `_auth_sessions` dropped via SQL console while a `jti` access token is in flight: request answers `401 session_revoked`, not a 500.
5. Register with `role: "admin"` from a non-privileged caller: created row has role `user` (no self-promotion).

---

## File Structure

- Modify: `src/types/studio.ts` — `AuthSettings`, `AuthSessionState`, `WorkspaceMeta.authSettings`, `JwtClaims.jti?`.
- Modify: `src/lib/crypto/hash-engine.ts` — add `verifyPassword`.
- Create: `src/lib/engine/auth-service.ts` — settings resolution, system-table DDL, endpoint handlers.
- Modify: `src/lib/engine/request-executor.ts` — `/auth/*` intercept, `ExecutorContext.authSettings`, `jti` revocation check, 423 status text.
- Modify: `src/lib/db/schema-sync.ts` — filter `_auth_*` out of introspected tables.
- Modify: `src/store/useStudioStore.ts` — `authSettings` + `authSession` state, login/refresh/logout actions, meta plumbing, context builder.
- Modify: `src/lib/starter/coursehub-seed.ts` — seed meta gains default `authSettings`.
- Create: `src/components/rbac/AuthLifecycleCard.tsx` — panel UI.
- Modify: `src/components/studios/RbacStudio.tsx` — mount the panel.
- Modify: `src/lib/i18n.ts` — `authPanel` strings en+th.
- Modify: `scripts/engine-check.mts` — auth checks section.

### Task 1: Password verification + JWT `jti` claim type

**Files:**
- Modify: `src/lib/crypto/hash-engine.ts`
- Modify: `src/types/studio.ts` (`JwtClaims` gains `jti?: string`)
- Test: `scripts/engine-check.mts`

**Interfaces:**
- Produces: `verifyPassword(password: string, stored: string): Promise<boolean>` — accepts `pbkdf2$iterations$saltHex$hashHex` (recompute via existing `pbkdf2Hash(password, iterations, saltHex)`, compare full string) or a bare SHA-256 hex (compare `sha256Hex(password)`); anything else → `false`.

- [ ] **Step 1: Write failing checks**

```ts
check("password verify accepts correct", await verifyPassword("hunter2-rocks", await pbkdf2Hash("hunter2-rocks")));
check("password verify rejects wrong", !(await verifyPassword("nope-nope", await pbkdf2Hash("hunter2-rocks"))));
check("password verify accepts sha256 fallback", await verifyPassword("hunter2-rocks", await sha256Hex("hunter2-rocks")));
check("password verify rejects garbage stored", !(await verifyPassword("hunter2-rocks", "not-a-hash")));
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:engine`
Expected: FAIL — `verifyPassword is not a function` (import it from `@/lib/crypto/hash-engine`).

- [ ] **Step 3: Implement `verifyPassword` + `jti?: string` on `JwtClaims`**

Parse `stored.split("$")`; if `[0] === "pbkdf2"` and 4 parts, recompute and compare; else if `/^[0-9a-f]{64}$/i` compare sha256 hex (case-insensitive); else `false`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:engine` — Expected: PASS (4 new checks green, rest unchanged).

- [ ] **Step 5: Commit**

```bash
git add src/lib/crypto/hash-engine.ts src/types/studio.ts scripts/engine-check.mts
git commit -m "feat(auth): verify stored password hashes (pbkdf2 + sha256 fallback)"
```

### Task 2: Auth settings types, defaults, and system-table invisibility

**Files:**
- Modify: `src/types/studio.ts` — add:

```ts
export interface AuthSettings {
  jwtSecret: string;
  accessTtlSec: number;
  refreshTtlSec: number;
  lockoutThreshold: number;
  lockoutMinutes: number;
}
export interface AuthSessionUser { id: number; email: string; role: string; name: string }
export interface AuthSessionState {
  accessToken: string;
  refreshToken: string;
  user: AuthSessionUser;
  expiresAt: number; // epoch seconds (access exp)
}
```
  and `authSettings: AuthSettings` on `WorkspaceMeta`.
- Create: `src/lib/engine/auth-service.ts` (settings part only this task)
- Modify: `src/lib/db/schema-sync.ts` (`syncTablesFromDb` filters out names starting `_auth_`)
- Modify: `src/store/useStudioStore.ts` (`introspectDbTables` SQL gains `AND name NOT LIKE '_auth_%'`; `normalizeMeta` resolves settings)
- Modify: `src/lib/starter/coursehub-seed.ts` (seed meta literal gains `authSettings`)

**Interfaces:**
- Produces: `DEFAULT_AUTH_SETTINGS: AuthSettings` = `{ jwtSecret: "backend-studio-demo-secret-v1", accessTtlSec: 900, refreshTtlSec: 604800, lockoutThreshold: 5, lockoutMinutes: 15 }`
- Produces: `resolveAuthSettings(raw?: Partial<AuthSettings> | null): AuthSettings` — merges over defaults, clamps `accessTtlSec` 60..86400, `refreshTtlSec` 300..2592000, `lockoutThreshold` 1..20, `lockoutMinutes` 1..1440, falls back to default secret when empty.

- [ ] **Step 1: Write failing check** — in `engine-check.mts`, add a `syncTablesFromDb` case: infos containing `{ name: "_auth_sessions", ... }` never appear in `synced.tables` and `_auth_sessions` is not in `addedNames`.
- [ ] **Step 2: Run test to verify it fails** — `npm run test:engine` → FAIL (system table leaks into synced schema).
- [ ] **Step 3: Implement** types, `DEFAULT_AUTH_SETTINGS`, `resolveAuthSettings`, sync filter, introspection SQL exclusion, `normalizeMeta` line `authSettings: resolveAuthSettings(meta.authSettings)`, seed literal.
- [ ] **Step 4: Run test** — `npm run test:engine && npx tsc --noEmit` → PASS.
- [ ] **Step 5: Commit** — `feat(auth): per-workspace auth settings + hide _auth_ system tables`

### Task 3: Auth endpoints in the executor

**Files:**
- Modify: `src/lib/engine/auth-service.ts` (handlers)
- Modify: `src/lib/engine/request-executor.ts`
- Test: `scripts/engine-check.mts` (new "auth lifecycle" section; context builder gains `authSettings: { ...DEFAULT_AUTH_SETTINGS, lockoutThreshold: 3, accessTtlSec: 900 }`)

**Interfaces:**
- Consumes: `resolveAuthSettings`, `verifyPassword`, `prepareRecord`, `primaryKeyOf` (schema-compiler), `quoteIdent`, `makeId`, `signJwt`, `randomHex`, `sha256Hex`.
- Produces:

```ts
export type SqlRun = (sql: string, bind?: unknown[]) => Promise<QueryResult>;
export type AuthStep = (phase: TraceStep["phase"], message: string, status?: TraceStep["status"], detail?: string) => void;
export interface AuthRequestInput {
  method: HttpMethod; action: "register" | "login" | "refresh" | "logout";
  body: unknown; tables: TableSchema[]; settings: AuthSettings;
  callerRole: string | null; run: SqlRun; step: AuthStep;
}
export interface AuthOutcome { status: number; body: unknown; mutated: boolean }
export function handleAuthRequest(input: AuthRequestInput): Promise<AuthOutcome>
export function ensureAuthTables(run: SqlRun): Promise<void>
```

`ensureAuthTables` runs:
```sql
CREATE TABLE IF NOT EXISTS "_auth_sessions" ("id" TEXT PRIMARY KEY, "user_id" INTEGER NOT NULL, "refresh_hash" TEXT NOT NULL, "access_jti" TEXT NOT NULL, "expires_at" TEXT NOT NULL, "revoked_at" TEXT, "replaced_by" TEXT, "created_at" TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS "_auth_attempts" ("email" TEXT PRIMARY KEY, "failures" INTEGER NOT NULL, "locked_until" TEXT, "updated_at" TEXT NOT NULL);
```

- [ ] **Step 1: Write failing checks** (in `engine-check.mts`, after the bypass section; tokens via `call("POST", "/auth/...")`):

```ts
const reg = await call("POST", "/auth/register", { body: { email: "new@x.dev", password: "hunter2-rocks", role: "admin" } });
check("register creates user", reg.status === 201, reg.status);
// DB row: password_hash starts with pbkdf2$, role === "user" (escalation blocked)
check("register duplicate 409", (await call("POST", "/auth/register", { body: { email: "new@x.dev", password: "hunter2-rocks" } })).status === 409);
const badLogin = await call("POST", "/auth/login", { body: { email: "new@x.dev", password: "wrong-password" } });
check("login wrong password 401", badLogin.status === 401 && codeOf(badLogin) === "invalid_credentials", badLogin.status);
const ghostLogin = await call("POST", "/auth/login", { body: { email: "ghost@x.dev", password: "whatever-123" } });
check("login unknown email same 401", ghostLogin.status === 401 && codeOf(ghostLogin) === "invalid_credentials", ghostLogin.status);
const login = await call("POST", "/auth/login", { body: { email: "new@x.dev", password: "hunter2-rocks" } });
check("login issues tokens", login.status === 200 && typeof bodyOf(login).accessToken === "string", login.status);
const me = await call("GET", "/users?limit=1", { token: bodyOf(login).accessToken });
check("login access token authenticates", me.status === 200, me.status);
```

Then lockout (`lockoutThreshold: 3`): 3 bad logins → next attempt `423 account_locked` even with correct password. Refresh rotation: `POST /auth/refresh { refreshToken }` → new pair; reusing the **old** refresh → `401 token_reuse_detected`; the new access token then confirms theft-revocation: after a fresh login + logout, using its access token on `GET /users` → `401 session_revoked`.

Edge checks (Review Focus 2 and 4): a second context whose tables exclude `users` → `POST /auth/login` answers `503` with code `auth_not_configured`; after `DROP TABLE _auth_sessions` via the adapter, a previously issued login access token on `GET /users` answers `401 session_revoked` (not 500).

- [ ] **Step 2: Run tests to verify they fail** — `npm run test:engine` → FAIL (`route_not_found` 404 on `/auth/*`).
- [ ] **Step 3: Implement `handleAuthRequest`** per spec (register via `prepareRecord` + forced role unless `callerRole === "admin"`; login with generic 401 + attempts bookkeeping; refresh rotation/reuse; logout revoke). Insert errors use the standard `{ error: { code, message, details } }` body shape so `finish()` wrapping in the executor yields the same envelope as table routes.
- [ ] **Step 4: Wire the executor**

In `executeMockRequest`, after the `step("http", ...)` line and before `matchRoute(...)`:

```ts
if (pathname.startsWith("/auth/")) {
  const action = pathname.slice("/auth/".length);
  if (method !== "POST") return fail(405, "method_not_allowed", `${method} is not allowed on ${pathname}.`);
  if (action !== "register" && action !== "login" && action !== "refresh" && action !== "logout") {
    return fail(404, "route_not_found", `No auth endpoint matches ${pathname}.`);
  }
  let callerRole: string | null = null;
  if (isBypassActor(context.activeActor)) callerRole = "admin";
  else {
    const header = headerValue(request.headers, "authorization");
    const token = header?.replace(/^Bearer\s+/i, "").trim();
    if (token) {
      const v = await verifyJwt(token, resolveAuthSettings(context.authSettings).jwtSecret);
      if (v.valid && v.payload) callerRole = v.payload.role;
    }
  }
  const settings = resolveAuthSettings(context.authSettings);
  const outcome = await handleAuthRequest({ method, action, body: request.body, tables: context.tables, settings, callerRole, run, step });
  return finish(outcome.status, outcome.body, {}, { mutated: outcome.mutated });
}
```

Also: add `authSettings?: Partial<AuthSettings>` to `ExecutorContext`; verify lab/actor tokens with `settings.jwtSecret` instead of the constant (default keeps behavior identical); add `423: "Locked"` to `STATUS_TEXT`; in the bearer branch after `authenticated = true`, when `claims.jti` exists, `SELECT revoked_at FROM "_auth_sessions" WHERE id = ?` via `run` inside try/catch — revoked or query-error → `fail(401, "session_revoked", ...)` (table missing = sessions gone = revoked).

- [ ] **Step 5: Run tests** — `npm run test:engine && npm run test:sqlite && npx tsc --noEmit` → PASS.
- [ ] **Step 6: Commit** — `feat(auth): register/login/refresh/logout with rotating refresh tokens and lockout`

### Task 4: Store actions + RBAC panel UI

**Files:**
- Modify: `src/store/useStudioStore.ts`
- Create: `src/components/rbac/AuthLifecycleCard.tsx`
- Modify: `src/components/studios/RbacStudio.tsx`
- Modify: `src/lib/i18n.ts` — `authPanel` block (en+th): `title, desc, emailLabel, passwordLabel, loginBtn, refreshBtn, logoutBtn, loggedInAs, sessionNone, accessExpiresIn, settingsTitle, accessTtlMin (label "Access TTL (min)"), refreshTtlDays, lockoutThreshold, lockoutMinutes, loginOk, sessionEnded, tokenRevokedNote`

**Interfaces:**
- Produces state: `authSettings: AuthSettings`, `authSession: AuthSessionState | null`.
- Produces actions: `setAuthSettings(patch: Partial<AuthSettings>)`, `loginWithPassword(email: string, password: string): Promise<string | null>`, `refreshAuthSession(): Promise<string | null>`, `logoutAuthSession(): Promise<void>` (error-returning actions resolve `null` on success, message string on failure — same convention as `insertRow`).
- Consumes: `sendApiRequest({ method, path, body })`; `buildContextWithCapture` must pass `authSettings: state.authSettings`; `currentMeta(state)` must include `authSettings`; `restoreWorkspaceData`/reset set `authSession: null` and normalized settings.

- [ ] **Step 1: Typecheck-driven failing state** — add store fields/actions first with `// TODO` bodies returning `"not implemented"`, run `npx tsc --noEmit` → PASS compile but panel not yet built (compile is the gate here; behavior gates in Task 5 manual smoke).
- [ ] **Step 2: Implement store actions** — login posts `{ email, password }` to `/auth/login`; on 200 stores `{ accessToken, refreshToken, user, expiresAt }` from the body and toasts `loginOk`; refresh posts current `refreshToken`, replaces session, clears on failure; logout posts then clears. `setAuthSettings` merges + clamps via `resolveAuthSettings` and schedules the existing meta debounce save.
- [ ] **Step 3: Build `AuthLifecycleCard`** — form (email/password inputs), buttons Login/Refresh/Logout (disabled appropriately), session readout (`loggedInAs` + user email/role + `accessExpiresIn` computed from `authSession.expiresAt` vs now, ticking once per second), settings number inputs (access TTL shown in minutes, refresh in days — convert on change), `sessionNone` hint when logged out. Mount in `RbacStudio` next to `TokenInspector`.
- [ ] **Step 4: i18n** — add `authPanel` to both `en` and `th` (mirror all keys; Thai for sentences/buttons, loanwords kept per house style).
- [ ] **Step 5: Run gates** — `npm run verify` PASS; `npm run build:webpack` PASS.
- [ ] **Step 6: Commit** — `feat(auth): lifecycle panel in RBAC studio with per-workspace settings`

### Task 5: Full verification + smoke + push

- [ ] **Step 1:** `npm run verify` — typecheck + engine + sqlite all PASS (expected noise: one `SQLITE_CONSTRAINT_FOREIGNKEY` warning).
- [ ] **Step 2:** `npm run build:webpack` PASS.
- [ ] **Step 3:** Prod smoke: start on a free port, curl `/` (200), `/sqlite3.wasm` (`application/wasm`), `/mock-sw.js` (200); stop via pid file in `/data/data/com.termux/files/usr/tmp/opencode/`.
- [ ] **Step 4:** Commit any leftover fixes, then `git push` (branch `main`, remote `origin`); report in Thai with what shipped and what's next (Phase 2 scenarios).

## Self-Review

- **Spec coverage:** register/login/refresh/logout ✓ Task 3; rotating refresh + reuse revocation ✓ Task 3; jti revocation ✓ Task 3 Step 4; lockout ✓ Task 3; settings + defaults + secret ✓ Tasks 2–4; `_auth_` invisibility ✓ Task 2; panel UI ✓ Task 4; backward compat ✓ Tasks 1/3 (lab tokens untouched, secret default identical); tests for every spec behavior ✓ Task 3 Step 1 + Task 5.
- **Step scan:** each step is one action with a checkable result; code steps pin names/signatures/values from the spec; test steps carry exact assertions.
- **Type consistency:** `AuthSettings`, `AuthSessionState`, `verifyPassword`, `handleAuthRequest`/`AuthRequestInput`/`AuthOutcome`, `resolveAuthSettings`, `ensureAuthTables` used identically across tasks.
- **Review Focus:** items 1–2 covered by convention-resolution + `auth_not_configured` in Task 3 (add one engine check: context without `users` table → login 503); item 3 Task 3 Step 1 reuse check; item 4 Task 3 Step 4 try/catch + manual curl in Task 5 smoke is insufficient — add engine check dropping `_auth_sessions` then reusing a jti token expecting 401 (fold into Task 3 Step 1 list before implementing); item 5 Task 3 Step 1 role-escalation check.
- **Proportion:** plan is shorter than the code it describes; no full function bodies except the two DDL statements and the executor intercept block, which pin behavior signatures cannot.
