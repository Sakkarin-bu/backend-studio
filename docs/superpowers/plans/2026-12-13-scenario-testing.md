# API Test Scenarios Implementation Plan (Phase 2)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ordered, assertable API test scenarios with variables and extraction, runnable from a new Scenarios mode in API Studio.

**Architecture:** Pure helpers in `src/lib/engine/scenario.ts` (templating, dot-path, assertion evaluation) are shared by the store runner and Node engine checks. The store orchestrates sequential `sendApiRequest` calls; scenarios + workspace variables persist in `WorkspaceMeta`.

**Tech Stack:** TypeScript strict, zustand, existing executor/SW bridge, i18n en/th.

**Spec:** `docs/superpowers/specs/2026-12-13-scenario-testing-design.md`

## Global Constraints

- No JS sandbox/scripting anywhere. Assertions are declarative only.
- Extend `sendApiRequest` with optional `bearerToken` — default behavior byte-identical for existing callers (RequestRunner, IDOR probe).
- Phase-1 auth behavior unchanged; `session` step auth reads the existing `authSession`.
- i18n parity for every new string. Webpack build + `npm run verify` gates as usual.

## Review Focus

1. Undefined template variable in a step: step fails before sending, message names the variable — never silently sends `{{...}}` or empty path segments.
2. Extraction from a missing path: variable stays unset, step result notes it; dependent later step then fails cleanly via rule 1.
3. Auth `session`/`variable` with no token available: step fails with a named reason, run respects stopOnFailure.
4. Non-JSON response body (should not happen from our executor, but external-ish paths): field assertions fail with `actual=undefined`, no throw.
5. Older saved workspaces without `scenarios`/`variables` in meta: normalize to empty, boot unaffected.

---

### Task 1: Types + pure scenario helpers + engine tests

**Files:**
- Modify: `src/types/studio.ts` — add `ScenarioAuthMode`, `ScenarioAssertion`, `ScenarioExtraction`, `ScenarioStep`, `TestScenario`, `AssertionResult`, `StepRunResult`, `ScenarioRunResult`; `WorkspaceMeta.scenarios: TestScenario[]`, `WorkspaceMeta.variables: Record<string, string>`.
- Create: `src/lib/engine/scenario.ts`
- Test: `scripts/engine-check.mts`

**Interfaces:**
- Produces:
  - `renderTemplate(template: string, vars: Record<string, string>): string` — replaces `{{ name }}` (inner whitespace trimmed); unknown names → `""`.
  - `templateVars(template: string): string[]` — unique variable names referenced.
  - `getPathValue(source: unknown, path: string): unknown` — dot segments, numeric segments index arrays, `""` path returns source, missing → `undefined`.
  - `evaluateAssertion(assertion: ScenarioAssertion, ctx: { status: number; body: unknown; headers: Record<string, string> }): AssertionResult`
  - `extractValue(extraction: ScenarioExtraction, ctx): string | undefined` — objects JSON-stringified, primitives `String(...)`, missing path → `undefined`.

- [ ] **Step 1: Write failing checks** in engine-check (import from `@/lib/engine/scenario`):

```ts
check("scenario template renders", renderTemplate("/x/{{ id }}", { id: "7" }) === "/x/7");
check("scenario template vars listed", JSON.stringify(templateVars("/{{a}}/{{b}}/{{a}}")) === JSON.stringify(["a", "b"]));
check("scenario path resolves array index", getPathValue({ data: [{ id: 3 }] }, "data.0.id") === 3);
check("scenario path missing is undefined", getPathValue({ a: 1 }, "a.b.c") === undefined);
const ctx = { status: 201, body: { data: { title: "Hi", price: 42 } }, headers: { "x-actor-role": "user" } };
check("assert status eq", evaluateAssertion({ id: "1", type: "status", path: "", op: "eq", expected: "201" }, ctx).passed);
check("assert field eq", evaluateAssertion({ id: "2", type: "field", path: "data.title", op: "eq", expected: "Hi" }, ctx).passed);
check("assert field gt", evaluateAssertion({ id: "3", type: "field", path: "data.price", op: "gt", expected: "10" }, ctx).passed);
check("assert field contains", evaluateAssertion({ id: "4", type: "field", path: "data.title", op: "contains", expected: "H" }, ctx).passed);
check("assert field exists", evaluateAssertion({ id: "5", type: "field", path: "data.title", op: "exists", expected: "" }, ctx).passed);
check("assert field missing fails", !evaluateAssertion({ id: "6", type: "field", path: "data.nope", op: "exists", expected: "" }, ctx).passed);
check("assert header case-insensitive", evaluateAssertion({ id: "7", type: "header", path: "X-Actor-Role", op: "eq", expected: "user" }, ctx).passed);
check("assert failure message has actual", evaluateAssertion({ id: "8", type: "field", path: "data.price", op: "eq", expected: "1" }, ctx).message.includes("42"));
check("extract value stringifies", extractValue({ id: "e1", varName: "v", source: "body", path: "data.price" }, ctx) === "42");
check("extract missing undefined", extractValue({ id: "e2", varName: "v", source: "body", path: "nope" }, ctx) === undefined);
```

Plus a simulated flow: login via executor → extract `accessToken` → POST /courses with it → assert status 201 (proves helpers compose with the real engine).

- [ ] **Step 2: Run to verify fail** — `npm run test:engine` → module/export errors.
- [ ] **Step 3: Implement** types + `scenario.ts` per interfaces. Assertion messages: `` `${label} ${opText} ${expected} (got ${actual})` `` on failure, `` `${label} ok` `` style on success — exact wording free, must include actual on failure.
- [ ] **Step 4: Run** — `npm run test:engine && npx tsc --noEmit` PASS. (Meta literals in seed/store will fail typecheck until Task 2 — acceptable mid-plan; fix by adding `scenarios: [], variables: {}` placeholders in Task 2 before running tsc.)
- [ ] **Step 5: Commit** — `feat(scenarios): types + pure templating/assertion helpers`

### Task 2: Store — persistence, CRUD, variables, runner

**Files:**
- Modify: `src/store/useStudioStore.ts`
- Modify: `src/lib/starter/coursehub-seed.ts` (sample scenario + `variables: {}`)

**Interfaces:**
- State: `scenarios: TestScenario[]`, `variables: Record<string, string>`, `lastScenarioRun: ScenarioRunResult | null`, `scenarioRunning: boolean`.
- Actions: `upsertScenario(scenario: TestScenario)`, `deleteScenario(id: string)`, `setWorkspaceVariable(key: string, value: string)`, `deleteWorkspaceVariable(key: string)`, `runScenario(id: string): Promise<ScenarioRunResult | null>`.
- `sendApiRequest(input: { method; path; body?; bearerToken?: string | null })` — `undefined` default, `null` force-anonymous, string = Bearer override (skips lab token generation).

- [ ] **Step 1: Meta plumbing** — `normalizeMeta` (defaults + step sub-array defaults), `currentMeta`, seed literal, `restoreWorkspaceData` + reset setState (`scenarios`, `variables`, `lastScenarioRun: null`). Sample scenario in seed: login (none, extract `token`) → create course (variable `token`, assert 201, extract `courseId` from `data.id`) → read back (variable, assert 200 + `data.title` eq).
- [ ] **Step 2: `bearerToken` option** in `sendApiRequest` (skip `generateToken` when provided; header from the override only).
- [ ] **Step 3: CRUD + variables actions** — upsert by id (append if new), all mutations call `scheduleMetaSave()`; variables trimmed-key, empty key ignored, empty value deletes.
- [ ] **Step 4: `runScenario`** — guard re-entry (`scenarioRunning`); vars seed = `{ ...variables }`; per step: undefined-template-var check (`templateVars(path/body)`), auth resolution (`session` needs `authSession`, `variable` needs `vars[tokenVar]`), JSON.parse body, send, extractions, assertions; step error strings captured, never thrown; stopOnFailure breaks with remaining `skipped`; finish sets `lastScenarioRun` + `scenarioRunning: false`; return the result.
- [ ] **Step 5: Gates** — `npx tsc --noEmit && npm run test:engine` PASS.
- [ ] **Step 6: Commit** — `feat(scenarios): persisted scenarios/variables + sequential runner`

### Task 3: ScenariosPanel UI + ApiStudio mode toggle + i18n

**Files:**
- Create: `src/components/api/ScenariosPanel.tsx`
- Modify: `src/components/studios/ApiStudio.tsx` (mode state `runner | scenarios`; header toggle buttons in `actions` for both layouts; scenarios mode replaces the body)
- Modify: `src/lib/i18n.ts` — `scenarios` block en+th: `tabRunner, tabScenarios, title, newScenario, deleteScenario, addStep, addAssertion, addExtraction, runScenario, running, stopOnFailure, stepName, method, path, authMode, authActor, authNone, authSession, authVariable, tokenVar, body, assertions, extractions, source, variables, addVariable, noScenarios, noSteps, passed, failed, skipped, assertStatus, assertField, assertHeader, opEq, opNeq, opExists, opContains, opGt, opLt, deleteStep`

- [ ] **Step 1: Panel** — left column: scenario list (select, step count, delete), New button, variables editor (key/value rows + add). Main: name input, stop-on-failure checkbox, step cards (name/method/path/auth/tokenVar/body via `CodeEditor` json, assertions editor, extractions editor, move up/down/delete, add-step), Run button, results list (summary badges + per-step assertion messages). All edits dispatch `upsertScenario` with the next immutable scenario object.
- [ ] **Step 2: ApiStudio toggle** — `mode` useState; toggle segmented control (PlayCircle icon for Scenarios) rendered in header `actions` on compact and desktop; when `scenarios`, render `<ScenariosPanel />` full-area instead of runner/split.
- [ ] **Step 3: i18n** both languages.
- [ ] **Step 4: Gates** — `npm run verify` + `npm run build:webpack` PASS.
- [ ] **Step 5: Commit** — `feat(scenarios): panel UI with step editor, variables, and run results`

### Task 4: Smoke + push

- [ ] **Step 1:** Prod smoke (200 / wasm / sw), stop server.
- [ ] **Step 2:** Commit leftovers, `git push`, report in Thai; propose Phase 3 (mini-frontend).

## Self-Review

- Spec coverage: model ✓ T1, runner semantics (auth modes/template/extractions/assertions/stopOnFailure) ✓ T2, persistence + sample ✓ T2, UI ✓ T3, verification ✓ T1/T4.
- Review Focus: rule 1–3 are Step 4 of Task 2 + pure-helper tests Task 1; rule 4 via `getPathValue` undefined-safety tested Task 1; rule 5 via normalize defaults Task 2 Step 1 (add boot to smoke in Task 4 implicitly through build+200).
- Type consistency: names in Interfaces match across tasks; `bearerToken` semantics pinned once in Task 2.
- Proportion: helpers are small; the panel is the bulk and cannot be reduced without losing the editor.
