# Generated Mini-Frontend — Design (Phase 3)

Date: 2026-12-13
Status: Approved direction (owner: "ต่อ เฟส 3")
Parent: `2026-12-13-auth-lifecycle-design.md` (direction B, Phase 3)

## Intent

Close the loop: a system design in Backend Studio should be *usable*, not just testable. Phase 3 generates a small CRUD frontend from the current schema + routes and opens it full-screen. It talks to `/mock-api/*` through the service worker exactly like a real deployed frontend would — including the Phase-1 auth lifecycle — so token expiry, logout revocation, and RBAC denials are experienced from the consumer's side.

## Experience

- **Entry:** "Open app" button in the TopBar (`miniAppOpen` store flag).
- **Shell:** full-screen overlay; the studio shell stays mounted underneath (hidden) so drafts/keep-alive state survives closing the app.
- **Auth gate:** when the workspace follows the `users` convention (Phase-1 spec, now exported as `resolveUsersSpec`), the app opens on a login screen posting to `/auth/login`. Tokens + expiry live in `sessionStorage` under `backend-studio-miniapp-session` (per-tab, like a real SPA). On 401 the app transparently tries one refresh; failure returns to the login screen with a session-expired notice. Workspaces without a users table run in labeled guest mode.
- **Tables:** sidebar lists tables that have an enabled list route. Views: list (rows clickable) → detail → create/edit form; delete is a two-step arm-then-confirm on list rows and detail.
- **Forms are generated from columns:** server-generated fields (auto-increment pk, `now`/`uuid` transforms) are omitted; hidden columns omitted except password fields on create; enum validations become selects; foreign keys become selects populated from the parent table's list route; types map to number/boolean/JSON inputs. Submit converts values by column type and surfaces server validation/HTTP errors verbatim.

## Non-goals

Routing/deep links, pagination UI (first 100 rows), file uploads, rich editors, theming beyond the studio tokens, generated code export (the app is live-only).

## Verification

Engine check that the exported `resolveUsersSpec` matches the seed workspace (and rejects a users-less workspace). UI verified by typecheck + production build + smoke test; interactive flows (SW interception) cannot be E2E-tested in this environment.
