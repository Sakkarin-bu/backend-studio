# Database Import/Export Implementation Plan (Phase 4)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Export/import the SQLite file safely, import rows from CSV/JSON transactionally, export a table as CSV.

**Architecture:** New pure `src/lib/db/csv.ts` (parser + serializer, Node-testable). Store actions own the destructive semantics (backup → import → heal, rollback on failure; prepare-all-then-transaction for rows). DataGrid gains one dropdown + hidden file inputs.

**Spec:** `docs/superpowers/specs/2026-12-13-db-import-export-design.md`

## Global Constraints

- Destructive actions auto-backup first (existing invariant); import failure rolls back to the pre-import bytes.
- Row import is all-or-nothing: validate every row before `BEGIN`.
- i18n parity en/th. No new dependencies.

### Task 1: CSV/JSON helpers + downloadBytes + tests

**Files:**
- Create: `src/lib/db/csv.ts` — `parseCsv(text: string): Record<string, string>[]`, `toCsv(headers: string[], rows: Record<string, unknown>[]): string`, `parseJsonRows(text: string): Record<string, unknown>[]` (array, or `{data:[…]}`; throws `Error` with a plain message on malformed input).
- Modify: `src/lib/utils.ts` — `downloadBytes(filename, bytes, mime?)` mirroring `downloadText` anchor handling.
- Test: `scripts/engine-check.mts` — quoted commas, `""` escapes, CRLF, BOM, Thai cells; `toCsv` quoting round-trip via `parseCsv`; JSON array + `{data}` shapes; malformed JSON throws.

- [ ] Step 1: failing checks → red. Step 2: implement. Step 3: `npm run test:engine` green. Step 4: commit `feat(db): CSV/JSON row parsing + binary download helper`

### Task 2: Store actions

**Files:**
- Modify: `src/store/useStudioStore.ts`

**Interfaces:**
- `exportDatabaseFile(): Promise<void>` — bytes → `downloadBytes("backend-studio.sqlite", bytes, "application/vnd.sqlite3")`.
- `importDatabaseFile(file: File): Promise<string | null>` — capture + `takeBackup` first; `sqlite.importDb(bytes)`; on error re-import captured bytes and return the error message; on success `syncSchemaFromDb()`, `refreshRowCounts()`, `generateToken()`, revision bumps, `flushPersistence()`, `pushUndo(dbImported)`, success toast; returns `null`.
- `importRows(tableName: string, rows: Record<string, unknown>[]): Promise<string | null>` — per-row `prepareRecord(create)` (empty-string cells dropped); first issue → `` `Row ${i+1}: ${message}` `` with nothing written; else `BEGIN`/inserts/`COMMIT` (rollback on error), counts/revisions/save, toast `rowsImported`, undo entry; returns `null`.

- [ ] Step 1: implement; `npx tsc --noEmit` green. Step 2: commit `feat(db): database file import/export + transactional row import`

### Task 3: DataGrid dropdown UI + i18n

**Files:**
- Modify: `src/components/data/DataGrid.tsx` — header dropdown (Upload icon): Import rows / Export CSV / Export DB / Import DB; two hidden file inputs (rows `.csv,.json`; db `.sqlite`); handlers parse files, call store actions, surface errors inline, tick refetch on success.
- Modify: `src/lib/i18n.ts` — grid keys `importExport, importRows, exportCsv, exportDb, importDb`; toast keys `dbImported, dbImportedDesc, dbImportFailed, rowsImported, rowsImportedDesc` (en+th).

- [ ] Step 1: implement; `npm run verify` green. Step 2: commit `feat(db): import/export dropdown in data grid`

### Task 4: Build, smoke, push, wrap-up

- [ ] `npm run build:webpack` PASS; smoke 200/wasm/sw; stop server; push; final report: direction B roadmap complete (Phases 1–4), suggest optional polish backlog.

## Self-Review

- Spec coverage: export DB ✓ T2/T3, import DB + rollback + heal + backup ✓ T2, row import validate-all + transaction ✓ T2, CSV export ✓ T3, parser correctness ✓ T1.
- Review Focus: (1) corrupt .sqlite destroys worker handle before probe → rollback path T2 mandatory, test by typecheck reasoning + verify (no browser file E2E). (2) CSV with duplicate/unknown headers → unknown ignored, duplicate last-wins acceptable. (3) JSON rows with nested objects for JSON columns → prepareRecord handles. (4) Import DB whose tables differ → syncSchemaFromDb heals meta (existing boot logic reused). (5) Empty CSV (headers only) → importRows returns "No rows to import." message, no transaction.
