# Mini App Builder Implementation Plan (Phase 5)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Author-made mini frontends (HTML/JS) with live sandboxed preview, real mock-API calls, shared auth session, role-conditional templates, persisted as workspace projects.

**Architecture:** Sandboxed iframe `srcDoc` = injected bridge prelude + user HTML. Parent builder component proxies fetch via postMessage to the SW-controlled page (with shared session token + one refresh-retry), so user `fetch('/mock-api/…')` and `App.*` helpers work like a deployed SPA. Projects persist in `WorkspaceMeta.miniApps`.

**Spec:** `docs/superpowers/specs/2026-12-13-miniapp-builder-design.md`

## Global Constraints

- User code runs ONLY inside the sandboxed iframe (opaque origin). Never eval in the parent document.
- Parent bridge must ignore messages that aren't its own protocol (`bs-fetch`, `bs-me`, `bs-logout`) and reply only to the preview iframe's `contentWindow`.
- Autosave on edit (existing 350 ms meta debounce); projects survive reload via IndexedDB meta.
- i18n parity en/th. No new dependencies.

### Task 1: Project type, store persistence, seeded shop template

**Files:**
- Modify: `src/types/studio.ts` — `MiniAppProject`, `WorkspaceMeta.miniApps`.
- Create: `src/lib/miniapp/template.ts` — `STARTER_MINIAPP_HTML` (shop demo), `BLANK_MINIAPP_HTML`, `MINIAPP_SNIPPETS` (login/register/crud/role blocks).
- Modify: `src/store/useStudioStore.ts` — state `miniApps`, actions `upsertMiniApp`, `deleteMiniApp`; meta plumbing (normalize/current/restore/reset).
- Modify: `src/lib/starter/coursehub-seed.ts` — seed one "Shop demo" project from `STARTER_MINIAPP_HTML`.
- Test: `scripts/engine-check.mts` — seed meta contains exactly one miniApp whose html includes `/auth/login` and `App.me`.

- [ ] Step 1: failing check → red. Step 2: implement. Step 3: typecheck + engine green. Step 4: commit.

### Task 2: Builder UI + bridge + tabs in MiniApp overlay

**Files:**
- Create: `src/components/miniapp/MiniAppBuilder.tsx` — project list/editor/preview/full-preview, snippet inserters, viewport toggle, bridge listener, prelude composition.
- Modify: `src/components/miniapp/MiniApp.tsx` — header tabs (Auto app | App builder); builder replaces body when active (auth gate only applies to Auto view; builder preview handles its own auth via bridge).
- Modify: `src/lib/i18n.ts` — `miniapp` keys: `autoTab, builderTab, newApp, duplicateApp, appNamePh, preview, editCode, fullPreview, backToEditor, refreshPreview, desktopView, mobileView, insertLogin, insertRegister, insertCrud, insertRole, savedAt, untitledApp, noApps` (en+th).

- [ ] Step 1: implement builder (iframe srcDoc debounce 600 ms + manual refresh nonce; bridge with shared sessionStorage key `backend-studio-miniapp-session`, one refresh-retry on 401, token capture on auth success; editor via existing `CodeEditor`).
- [ ] Step 2: `npm run verify` green. Step 3: commit.

### Task 3: Build, smoke, push

- [ ] Build PASS; smoke 200/wasm/sw; stop server; push; report how to use the builder (with the shop demo walkthrough).

## Self-Review

- Spec coverage: projects+persistence ✓ T1, sandbox+prelude+App helper ✓ T2, parent bridge session/refresh ✓ T2, tabs/full-preview/snippets/viewport ✓ T2, seed template ✓ T1.
- Review Focus: (1) opaque-origin iframe must never touch localStorage — session lives parent-side only, `App.me()` round-trips. (2) Bridge replies must target the iframe `contentWindow` (not '*') where possible and ignore foreign messages. (3) Rapid typing reload churn → 600 ms debounce + manual refresh. (4) User HTML with `</script>` inside template literals in our own seed — the seed is a TS string, not inline HTML, so only preview composition must be careful: prelude is separate `<script>` before user content. (5) Old workspaces: `miniApps` defaults `[]` in normalizeMeta.
