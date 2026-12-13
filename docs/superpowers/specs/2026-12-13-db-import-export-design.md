# Database Import/Export — Design (Phase 4, final phase of direction B)

Date: 2026-12-13
Status: Approved direction (owner: "ต่อเลยครับ เฟส 4")
Parent: `2026-12-13-auth-lifecycle-design.md` (direction B, Phase 4)

## Intent

Completing the executable-prototype loop: a designed system must be portable. Users can export the live SQLite database as a real `.sqlite` file, import one back (with schema heal + rollback safety), import rows into a table from CSV/JSON through the same validation pipeline as manual/API inserts, and export a table as CSV.

## Behavior

- **Export database:** `sqlite.exportDb()` bytes downloaded as `backend-studio.sqlite` (anchor-in-DOM + deferred revoke, same pattern as `downloadText`).
- **Import database:** file bytes go through the worker's deserialize+probe. Before touching anything the store captures the workspace and takes an automatic backup (destructive-action invariant). On failure the worker has already replaced its handle, so the store re-imports the captured bytes (rollback) and reports the error — the user never loses the working database to a bad file. On success: schema-sync heals meta from the imported DB, row counts/token refresh, undo entry pushed.
- **Import rows:** CSV (header row, quoted fields, CRLF, BOM) or JSON array. Every row runs `prepareRecord(..., "create")` first; the first invalid row aborts the whole import with its row number — no partial writes. Valid rows insert in one transaction (`BEGIN`/`COMMIT`/`ROLLBACK` like seeding). Empty cells are omitted so defaults/transforms apply.
- **Export table CSV:** all rows of the selected table, column order from schema, standard quoting, UTF-8 BOM for spreadsheet Thai text.

## UI

One "Import / export" dropdown in the DataGrid header (keeps the toolbar uncrowded): Import rows (CSV/JSON) · Export table CSV · Export database (.sqlite) · Import database (.sqlite). Hidden file inputs reset after each pick. Errors surface inline in the grid; successes toast.

## Non-goals

Merging two databases, importing into a *new* named workspace, upsert semantics (PK conflicts abort with the row number), streaming/large-file handling beyond demo scale.

## Verification

Pure parser/serializer checks in `engine-check.mts`. Store actions verified by typecheck + full verify + build + smoke (no browser here for file-picker E2E).
