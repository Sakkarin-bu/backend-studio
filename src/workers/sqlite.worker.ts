/// <reference lib="webworker" />
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import type { Database, Sqlite3Static } from "@sqlite.org/sqlite-wasm";
import type { QueryResult } from "../types/studio";

type SqliteInit = (options?: {
  locateFile?: (path: string) => string;
  print?: (message: string) => void;
  printErr?: (message: string) => void;
}) => Promise<Sqlite3Static>;

type WorkerPayload =
  | { kind: "init"; bytes?: ArrayBuffer | null }
  | { kind: "exec"; sql: string; bind?: unknown[] }
  | { kind: "execScript"; sql: string }
  | { kind: "migrate"; statements: string[] }
  | { kind: "export" }
  | { kind: "import"; bytes: ArrayBuffer }
  | { kind: "reset" }
  | { kind: "close" }
  | { kind: "ping" };

interface WorkerRequest {
  id: number;
  payload: WorkerPayload;
}

interface WorkerSuccess {
  id: number;
  ok: true;
  result: unknown;
}

interface WorkerFailure {
  id: number;
  ok: false;
  error: string;
}

let sqlite3: Sqlite3Static | null = null;
let db: Database | null = null;
let bootPromise: Promise<void> | null = null;

self.addEventListener("unhandledrejection", (event) => {
  console.error("[sqlite.worker] unhandled rejection", event.reason);
});

async function boot(): Promise<void> {
  if (sqlite3 && db) return;
  if (bootPromise) return bootPromise;
  bootPromise = (async () => {
    const init = sqlite3InitModule as unknown as SqliteInit;
    sqlite3 = await init({
      locateFile: (path) => new URL(path, self.location.origin).href,
      print: () => undefined,
      printErr: (message) => console.warn("[sqlite.wasm]", message),
    });
    db = new sqlite3.oo1.DB(":memory:");
    enforcePragmas();
  })();
  return bootPromise;
}

function requireDb(): Database {
  if (!db) throw new Error("SQLite database is not initialized.");
  return db;
}

function enforcePragmas(): void {
  const database = requireDb();
  database.exec("PRAGMA foreign_keys = ON;");
  database.exec("PRAGMA journal_mode = MEMORY;");
  database.exec("PRAGMA temp_store = MEMORY;");
  // Verify enforcement, not just intent.
  const check = database.exec({
    sql: "PRAGMA foreign_keys;",
    rowMode: "object",
    returnValue: "resultRows",
  }) as Record<string, unknown>[];
  const enabled = Number(check[0]?.foreign_keys ?? 0);
  if (enabled !== 1) throw new Error("SQLite refused to enable PRAGMA foreign_keys.");
}

function importBytes(bytes: Uint8Array): void {
  if (!sqlite3) throw new Error("SQLite WASM is not initialized.");
  if (db) {
    db.close();
    db = null;
  }
  db = new sqlite3.oo1.DB(":memory:");
  if (bytes.byteLength > 0) {
    const dbPointer = db.pointer;
    if (dbPointer === undefined) throw new Error("SQLite database pointer is unavailable.");
    const pointer = sqlite3.wasm.allocFromTypedArray(bytes);
    const flags =
      sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE |
      sqlite3.capi.SQLITE_DESERIALIZE_RESIZEABLE;
    const rc = sqlite3.capi.sqlite3_deserialize(
      dbPointer,
      "main",
      pointer,
      bytes.byteLength,
      bytes.byteLength,
      flags,
    );
    if (rc !== sqlite3.capi.SQLITE_OK) {
      throw new Error(`sqlite3_deserialize failed with code ${rc}`);
    }
  }
  enforcePragmas();
  // sqlite3_deserialize happily accepts arbitrary bytes; force a read so a
  // corrupt/truncated export fails here (SQLITE_NOTADB) instead of on the
  // first user query with a fresh-looking empty database.
  requireDb().exec("SELECT count(*) FROM sqlite_master;");
}

function exportBytes(): Uint8Array {
  if (!sqlite3) throw new Error("SQLite WASM is not initialized.");
  return sqlite3.capi.sqlite3_js_db_export(requireDb());
}

function execOne(sql: string, bind: unknown[] = []): QueryResult {
  const database = requireDb();
  const startedAt = performance.now();
  const stmt = database.prepare(sql);
  const rows: Record<string, unknown>[] = [];
  let columns: string[] = [];
  let changes = 0;
  let lastInsertRowid = 0;
  try {
    if (bind.length > 0) stmt.bind(bind as never);
    try {
      columns = stmt.getColumnNames();
    } catch {
      columns = [];
    }
    while (stmt.step()) {
      const row: Record<string, unknown> = {};
      for (let index = 0; index < columns.length; index += 1) {
        row[columns[index]] = stmt.get(index);
      }
      rows.push(row);
    }
    changes = Number(database.changes());
    lastInsertRowid = Number(sqlite3?.capi.sqlite3_last_insert_rowid(database) ?? 0);
  } finally {
    stmt.finalize();
  }
  return {
    columns: columns.length ? columns : rows[0] ? Object.keys(rows[0]) : [],
    rows,
    changes,
    lastInsertRowid,
    durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
  };
}

function execScript(sql: string): QueryResult {
  const database = requireDb();
  const startedAt = performance.now();
  database.exec(sql);
  return {
    columns: [],
    rows: [],
    changes: Number(database.changes()),
    lastInsertRowid: Number(sqlite3?.capi.sqlite3_last_insert_rowid(database) ?? 0),
    durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
  };
}

function migrate(statements: string[]): QueryResult {
  const database = requireDb();
  const startedAt = performance.now();
  database.exec("PRAGMA foreign_keys = OFF;");
  try {
    database.exec("BEGIN IMMEDIATE;");
    for (const statement of statements) database.exec(statement);
    const violations = database.exec({
      sql: "PRAGMA foreign_key_check;",
      rowMode: "object",
      returnValue: "resultRows",
    }) as Record<string, unknown>[];
    if (violations.length > 0) {
      throw new Error(
        `Migration rejected: ${violations.length} foreign key violation(s) would be introduced.`,
      );
    }
    database.exec("COMMIT;");
  } catch (error) {
    try {
      database.exec("ROLLBACK;");
    } catch {
      /* no active transaction */
    }
    throw error;
  } finally {
    database.exec("PRAGMA foreign_keys = ON;");
  }
  const check = database.exec({
    sql: "PRAGMA foreign_keys;",
    rowMode: "object",
    returnValue: "resultRows",
  }) as Record<string, unknown>[];
  if (Number(check[0]?.foreign_keys ?? 0) !== 1) {
    throw new Error("Foreign key enforcement was lost after migration.");
  }
  return {
    columns: [],
    rows: [],
    changes: Number(database.changes()),
    lastInsertRowid: Number(sqlite3?.capi.sqlite3_last_insert_rowid(database) ?? 0),
    durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
  };
}

async function handle(payload: WorkerPayload): Promise<{
  value: unknown;
  transfer?: Transferable[];
}> {
  switch (payload.kind) {
    case "init": {
      await boot();
      if (payload.bytes && payload.bytes.byteLength > 0) {
        importBytes(new Uint8Array(payload.bytes));
      } else {
        enforcePragmas();
      }
      return {
        value: {
          size: exportBytes().byteLength,
          foreignKeys: 1,
          version: sqlite3?.version?.libVersion ?? "unknown",
        },
      };
    }
    case "exec":
      await boot();
      return { value: execOne(payload.sql, payload.bind ?? []) };
    case "execScript":
      await boot();
      return { value: execScript(payload.sql) };
    case "migrate":
      await boot();
      return { value: migrate(payload.statements) };
    case "export": {
      await boot();
      const bytes = exportBytes();
      return { value: { bytes, size: bytes.byteLength }, transfer: [bytes.buffer as ArrayBuffer] };
    }
    case "import": {
      await boot();
      importBytes(new Uint8Array(payload.bytes));
      return { value: { size: exportBytes().byteLength } };
    }
    case "reset": {
      await boot();
      if (db) db.close();
      if (!sqlite3) throw new Error("SQLite WASM is not initialized.");
      db = new sqlite3.oo1.DB(":memory:");
      enforcePragmas();
      return { value: { size: exportBytes().byteLength } };
    }
    case "close": {
      if (db) db.close();
      db = null;
      return { value: { closed: true } };
    }
    case "ping":
      return { value: { pong: true, ready: Boolean(db) } };
    default:
      throw new Error("Unknown worker payload.");
  }
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, payload } = event.data;
  try {
    const { value, transfer } = await handle(payload);
    const response: WorkerSuccess = { id, ok: true, result: value };
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(response, transfer ?? []);
  } catch (error) {
    const response: WorkerFailure = {
      id,
      ok: false,
      error: error instanceof Error ? `${error.message}` : String(error),
    };
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(response);
  }
};

export {};
