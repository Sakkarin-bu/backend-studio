# API Test Scenarios — Design (Phase 2)

Date: 2026-12-13
Status: Approved direction (owner: "ต่อ เฟส 2")
Parent: `2026-12-13-auth-lifecycle-design.md` (direction B, Phase 2)

## Intent

Phase 1 made auth behave like a real backend. Phase 2 makes API testing behave like the market tools (Postman/Bruno collections) **without** a JavaScript sandbox: a scenario is an ordered list of steps; each step sends a real request through the existing executor (traces, SQL log, and RBAC all apply), then checks declarative assertions and may extract values into variables for later steps. Workspaces persist scenarios and variables in meta, so a suite survives reload like the rest of the design.

## Model (`src/types/studio.ts`)

```ts
type ScenarioAuthMode = "actor" | "none" | "session" | "variable";
interface ScenarioAssertion { id: string; type: "status" | "field" | "header"; path: string; op: "eq" | "neq" | "exists" | "contains" | "gt" | "lt"; expected: string }
interface ScenarioExtraction { id: string; varName: string; source: "body" | "header"; path: string }
interface ScenarioStep { id: string; name: string; method: HttpMethod; path: string; body: string; auth: ScenarioAuthMode; tokenVar: string; assertions: ScenarioAssertion[]; extractions: ScenarioExtraction[] }
interface TestScenario { id: string; name: string; stopOnFailure: boolean; steps: ScenarioStep[] }
```

`WorkspaceMeta` gains `scenarios: TestScenario[]` and `variables: Record<string, string>`.

## Runner semantics

- Sequential execution via the store's `sendApiRequest` (so SW bridge, traces, and undo capture work unchanged). `sendApiRequest` gains an optional `bearerToken?: string | null`: `undefined` = current actor behavior, `null` = force no Authorization header, string = use that token.
- Step auth: `actor` = default; `none` = no header; `session` = Phase-1 `authSession.accessToken` (step fails with a clear error when nobody is signed in); `variable` = `vars[tokenVar]` as Bearer.
- Templating: `{{name}}` in path and body (and tokenVar lookup) is replaced from run variables; workspace variables are the base layer, extracted values override them for the rest of the run. Referencing an undefined variable fails the step before sending.
- Body: empty string → no body; otherwise the rendered string is JSON.parsed (parse failure fails the step with the parser message).
- Extractions run after every response (even failed assertions): body dot-paths (`data.0.id` supported) or headers; missing paths leave the variable unset and are reported on the step result.
- Assertions: `status` compares the HTTP status; `field` resolves a dot-path into the response body; `header` resolves a case-insensitive header name. Ops: eq/neq (string-coerced compare), exists, contains, gt/lt (numeric). Each assertion returns a human-readable message with the actual value.
- `stopOnFailure` stops the run; remaining steps report `skipped`. The last run result is kept in memory (`lastScenarioRun`) for the results view; every step also lands in the request trace drawer via the existing recording path.

## UI

New mode in ApiStudio: header toggle **Request runner | Scenarios**. `ScenariosPanel` = scenario list + variables editor (left) and step editor + results (main). Editing is immediate (store-backed). The starter workspace ships one sample scenario ("Auth + create + read back") proving login → token extraction → authorized create → read-back assertion.

## Non-goals

JavaScript test scripts/sandbox, environment profiles (workspace variables only), loops/conditions between steps, data-driven runs, CLI/Newman-style external execution, scheduling.

## Verification

Pure-logic checks in `engine-check.mts` for templating, path resolution, and every assertion op/header case; plus a simulated end-to-end sequence driven through `executeMockRequest` (login → extract → create → assert) using the same pure helpers the store runner uses. Then `npm run verify`, build, smoke, push.
