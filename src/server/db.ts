import { createClient as createLibsqlHttpClient, type Client as LibsqlClient } from "@libsql/client/http";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { Pool as PgPool, type PoolClient } from "pg";
import mysql from "mysql2/promise";
import type { QueryResult, ServerDriverKind } from "@/types/studio";
import type { ExecutorDb } from "@/lib/engine/request-executor";

/**
 * Server database layer. One `ServerDb` interface (the executor's
 * `ExecutorDb` plus introspection) over four real backends:
 * - `libsql-http`  — Turso / remote libSQL over HTTP (works on Vercel)
 * - `sqlite-file`  — local SQLite file via node:sqlite (self-hosted Node)
 * - `postgres`     — Supabase / Neon / any Postgres via DATABASE_URL
 * - `mysql`        — MySQL / MariaDB via DATABASE_URL
 * Selection: DATABASE_DRIVER override, else LIBSQL_URL (http/libsql/file),
 * else DATABASE_URL scheme, else a local data.db (or /tmp on Vercel).
 */

export type { ServerDriverKind };
export type ServerDialect = "sqlite" | "postgres" | "mysql";

export interface ServerDb extends ExecutorDb {
  driver: ServerDriverKind;
  dialect: ServerDialect;
  execBatch(statements: { sql: string; bind?: unknown[] }[]): Promise<QueryResult>;
  listColumns(table: string): Promise<string[]>;
  listTables(): Promise<string[]>;
}

const emptyResult = (): QueryResult => ({ columns: [], rows: [], changes: 0, lastInsertRowid: 0, durationMs: 0 });

function normalizeValue(value: unknown): unknown {
  if (typeof value === "bigint") {
    return value >= BigInt(Number.MIN_SAFE_INTEGER) && value <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(value)
      : value.toString();
  }
  if (value instanceof Date) return value.toISOString();
  return value;
}

function toRowObject(columns: string[], values: unknown[]): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  columns.forEach((column, index) => {
    row[column] = normalizeValue(values[index]);
  });
  return row;
}

// --- libSQL over HTTP --------------------------------------------------------

class LibsqlHttpDb implements ServerDb {
  readonly driver = "libsql-http" as const;
  readonly dialect = "sqlite" as const;
  constructor(private readonly client: LibsqlClient) {}

  async exec(sql: string, bind: unknown[] = []): Promise<QueryResult> {
    const result = await this.client.execute({ sql, args: bind as never });
    const columns = result.columns;
    return {
      columns,
      rows: result.rows.map((row) => toRowObject(columns, columns.map((c) => row[c]))),
      changes: Number(result.rowsAffected ?? 0),
      lastInsertRowid: Number(result.lastInsertRowid ?? 0),
      durationMs: 0,
    };
  }

  async execScript(sql: string): Promise<QueryResult> {
    await this.client.executeMultiple(sql);
    return emptyResult();
  }

  async execBatch(statements: { sql: string; bind?: unknown[] }[]): Promise<QueryResult> {
    if (statements.length === 0) return emptyResult();
    const results = await this.client.batch(
      statements.map((s) => ({ sql: s.sql, args: (s.bind || []) as never })),
      "write",
    );
    const last = results[results.length - 1];
    if (!last) return emptyResult();
    const columns = last.columns;
    return {
      columns,
      rows: last.rows.map((row) => toRowObject(columns, columns.map((c) => row[c]))),
      changes: Number(last.rowsAffected ?? 0),
      lastInsertRowid: Number(last.lastInsertRowid ?? 0),
      durationMs: 0,
    };
  }

  async listColumns(table: string): Promise<string[]> {
    const tableName = String(table).replace(/'/g, "''");
    const result = await this.client.execute(`PRAGMA table_info('${tableName}')`);
    return result.rows.map((row) => String(row.name));
  }

  async listTables(): Promise<string[]> {
    const result = await this.client.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    );
    return result.rows.map((row) => String(row.name));
  }
}

// --- Local SQLite file (node:sqlite) -----------------------------------------

class SqliteFileDb implements ServerDb {
  readonly driver = "sqlite-file" as const;
  readonly dialect = "sqlite" as const;
  private readonly db: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path) || ".", { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA foreign_keys = ON;");
  }

  async exec(sql: string, bind: unknown[] = []): Promise<QueryResult> {
    const started = Date.now();
    const stmt = this.db.prepare(sql);
    if (/^\s*(select|pragma|with|explain)/i.test(sql)) {
      const columns = stmt.columns().map((c) => c.name);
      const raw = stmt.all(...(bind as never[])) as Record<string, unknown>[];
      return {
        columns,
        rows: raw.map((row) => toRowObject(columns, columns.map((c) => row[c]))),
        changes: 0,
        lastInsertRowid: 0,
        durationMs: Date.now() - started,
      };
    }
    const info = stmt.run(...(bind as never[]));
    return {
      columns: [],
      rows: [],
      changes: Number(info.changes),
      lastInsertRowid: Number(info.lastInsertRowid),
      durationMs: Date.now() - started,
    };
  }

  async execScript(sql: string): Promise<QueryResult> {
    this.db.exec(sql);
    return emptyResult();
  }

  async execBatch(statements: { sql: string; bind?: unknown[] }[]): Promise<QueryResult> {
    this.db.exec("BEGIN;");
    try {
      let last: QueryResult = emptyResult();
      for (const statement of statements) {
        last = await this.exec(statement.sql, statement.bind || []);
      }
      this.db.exec("COMMIT;");
      return last;
    } catch (error) {
      try {
        this.db.exec("ROLLBACK;");
      } catch {
        // ignore rollback failures
      }
      throw error;
    }
  }

  async listColumns(table: string): Promise<string[]> {
    const rows = this.db
      .prepare(`PRAGMA table_info('${String(table).replace(/'/g, "''")}')`)
      .all() as { name: string }[];
    return rows.map((row) => row.name);
  }

  async listTables(): Promise<string[]> {
    const rows = this.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all() as { name: string }[];
    return rows.map((row) => row.name);
  }
}

// --- Postgres (Supabase / Neon / local) ---------------------------------------

function toPgPlaceholders(sql: string): string {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

class PostgresDb implements ServerDb {
  readonly driver = "postgres" as const;
  readonly dialect = "postgres" as const;
  private readonly pool: PgPool;
  constructor(connectionString: string) {
    this.pool = new PgPool({ connectionString, max: 5 });
  }

  private async execOnClient(client: PoolClient, sql: string, bind: unknown[]): Promise<QueryResult> {
    const started = Date.now();
    const text = toPgPlaceholders(sql);
    const result = await client.query({ text, values: bind as unknown[] });
    const columns = (result.fields || []).map((field) => field.name);
    let lastInsertRowid = 0;
    if (/^\s*insert\b/i.test(sql) && !/returning/i.test(sql)) {
      try {
        const last = await client.query("SELECT lastval() AS v");
        lastInsertRowid = Number((last.rows[0] as { v?: unknown })?.v ?? 0) || 0;
      } catch {
        lastInsertRowid = 0;
      }
    }
    return {
      columns,
      rows: (result.rows as Record<string, unknown>[]).map((row) =>
        toRowObject(columns, columns.map((c) => row[c])),
      ),
      changes: result.rowCount ?? 0,
      lastInsertRowid,
      durationMs: Date.now() - started,
    };
  }

  async exec(sql: string, bind: unknown[] = []): Promise<QueryResult> {
    const client: PoolClient = await this.pool.connect();
    try {
      return await this.execOnClient(client, sql, bind);
    } finally {
      client.release();
    }
  }

  async execScript(sql: string): Promise<QueryResult> {
    await this.pool.query(sql);
    return emptyResult();
  }

  async execBatch(statements: { sql: string; bind?: unknown[] }[]): Promise<QueryResult> {
    const client: PoolClient = await this.pool.connect();
    try {
      await client.query("BEGIN");
      let last: QueryResult = emptyResult();
      for (const statement of statements) {
        last = await this.execOnClient(client, statement.sql, statement.bind || []);
      }
      await client.query("COMMIT");
      return last;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async listColumns(table: string): Promise<string[]> {
    const result = await this.pool.query(
      "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position",
      [table],
    );
    return result.rows.map((row) => String((row as { column_name: string }).column_name));
  }

  async listTables(): Promise<string[]> {
    const result = await this.pool.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name",
    );
    return result.rows.map((row) => String((row as { table_name: string }).table_name));
  }
}

// --- MySQL / MariaDB -----------------------------------------------------------

function toMysqlIdentifiers(sql: string): string {
  // Executor-generated SQL double-quotes identifiers; MySQL needs backticks.
  return sql.replace(/"([^"\n]+)"/g, "`$1`");
}

class MysqlDb implements ServerDb {
  readonly driver = "mysql" as const;
  readonly dialect = "mysql" as const;
  private readonly pool: mysql.Pool;
  constructor(connectionString: string) {
    this.pool = mysql.createPool({ uri: connectionString, multipleStatements: true, connectionLimit: 5 });
  }

  async exec(sql: string, bind: unknown[] = []): Promise<QueryResult> {
    const started = Date.now();
    const [result, fields] = await this.pool.query({
      sql: toMysqlIdentifiers(sql),
      values: bind as never[],
    });
    if (Array.isArray(result)) {
      const columns = (fields as { name: string }[] | undefined)?.map((f) => f.name) ??
        Object.keys((result[0] as object | undefined) || {});
      return {
        columns,
        rows: (result as Record<string, unknown>[]).map((row) =>
          toRowObject(columns, columns.map((c) => row[c])),
        ),
        changes: 0,
        lastInsertRowid: 0,
        durationMs: Date.now() - started,
      };
    }
    const packet = result as mysql.OkPacket;
    return {
      columns: [],
      rows: [],
      changes: packet.affectedRows ?? 0,
      lastInsertRowid: Number(packet.insertId ?? 0),
      durationMs: Date.now() - started,
    };
  }

  async execScript(sql: string): Promise<QueryResult> {
    await this.pool.query(toMysqlIdentifiers(sql));
    return emptyResult();
  }

  async execBatch(statements: { sql: string; bind?: unknown[] }[]): Promise<QueryResult> {
    if (statements.length === 0) return emptyResult();
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      let last: QueryResult = emptyResult();
      for (const statement of statements) {
        const [result, fields] = await conn.query({
          sql: toMysqlIdentifiers(statement.sql),
          values: (statement.bind || []) as never[],
        });
        if (Array.isArray(result)) {
          const columns =
            (fields as { name: string }[] | undefined)?.map((f) => f.name) ??
            Object.keys((result[0] as object | undefined) || {});
          last = {
            columns,
            rows: (result as Record<string, unknown>[]).map((row) =>
              toRowObject(columns, columns.map((c) => row[c])),
            ),
            changes: 0,
            lastInsertRowid: 0,
            durationMs: 0,
          };
        } else {
          const packet = result as mysql.OkPacket;
          last = {
            columns: [],
            rows: [],
            changes: packet.affectedRows ?? 0,
            lastInsertRowid: Number(packet.insertId ?? 0),
            durationMs: 0,
          };
        }
      }
      await conn.commit();
      return last;
    } catch (error) {
      await conn.rollback().catch(() => undefined);
      throw error;
    } finally {
      conn.release();
    }
  }

  async listColumns(table: string): Promise<string[]> {
    const [rows] = await this.pool.query(
      "SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION",
      [table],
    );
    return (rows as { name: string }[]).map((row) => row.name);
  }

  async listTables(): Promise<string[]> {
    const [rows] = await this.pool.query(
      "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME",
    );
    return (rows as { name: string }[]).map((row) => row.name);
  }
}

// --- Factory -------------------------------------------------------------------

export interface ResolvedConfig {
  driver: ServerDriverKind;
  url: string;
  authToken?: string;
}

function resolveConfig(): ResolvedConfig {
  const forced = process.env.DATABASE_DRIVER;
  const libsqlUrl = process.env.LIBSQL_URL;
  const databaseUrl = process.env.DATABASE_URL;
  const libsqlToken = process.env.LIBSQL_AUTH_TOKEN;

  if (forced === "postgres") return { driver: "postgres", url: databaseUrl || libsqlUrl || "" };
  if (forced === "mysql") return { driver: "mysql", url: databaseUrl || libsqlUrl || "" };
  if (forced === "libsql-http") return { driver: "libsql-http", url: normalizeLibsqlUrl(libsqlUrl || databaseUrl || ""), authToken: libsqlToken };
  if (forced === "sqlite-file") return { driver: "sqlite-file", url: sqliteFilePath(libsqlUrl) };

  if (libsqlUrl) {
    if (/^(https?|libsql):\/\//i.test(libsqlUrl)) {
      return { driver: "libsql-http", url: normalizeLibsqlUrl(libsqlUrl), authToken: libsqlToken };
    }
    return { driver: "sqlite-file", url: sqliteFilePath(libsqlUrl) };
  }
  if (databaseUrl) {
    if (/^postgres(ql)?:\/\//i.test(databaseUrl)) return { driver: "postgres", url: databaseUrl };
    if (/^mysql:\/\//i.test(databaseUrl)) return { driver: "mysql", url: databaseUrl };
    if (/^(https?|libsql):\/\//i.test(databaseUrl)) {
      return { driver: "libsql-http", url: normalizeLibsqlUrl(databaseUrl), authToken: libsqlToken };
    }
    if (databaseUrl.startsWith("file:")) return { driver: "sqlite-file", url: sqliteFilePath(databaseUrl) };
  }
  return { driver: "sqlite-file", url: sqliteFilePath(undefined) };
}

function normalizeLibsqlUrl(url: string): string {
  return url.replace(/^libsql:\/\//i, "https://");
}

function sqliteFilePath(explicit: string | undefined): string {
  if (explicit?.startsWith("file:")) {
    const path = explicit.slice("file:".length);
    return path.startsWith("//") ? path.slice(2) : path;
  }
  return process.env.VERCEL ? "/tmp/backend-studio.db" : "./data.db";
}

let cachedDb: ServerDb | null = null;
let cachedConfig: ResolvedConfig | null = null;

export function getServerDbConfig(): ResolvedConfig {
  if (!cachedConfig) cachedConfig = resolveConfig();
  return cachedConfig;
}

export function createServerDb(config: ResolvedConfig): ServerDb {
  switch (config.driver) {
    case "postgres":
      return new PostgresDb(config.url);
    case "mysql":
      return new MysqlDb(config.url);
    case "libsql-http":
      return new LibsqlHttpDb(
        createLibsqlHttpClient({ url: normalizeLibsqlUrl(config.url), authToken: config.authToken }),
      );
    default: {
      const path = config.url.startsWith("file:") ? config.url.slice("file:".length) : config.url;
      return new SqliteFileDb(path || "./data.db");
    }
  }
}

export function getServerDb(): ServerDb {
  if (cachedDb) return cachedDb;
  cachedDb = createServerDb(getServerDbConfig());
  return cachedDb;
}

export function resetServerDbForTests(): void {
  cachedDb = null;
  cachedConfig = null;
}

// --- System tables + meta record ------------------------------------------------

function idColumnDef(dialect: ServerDialect): string {
  if (dialect === "postgres") return "integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY";
  if (dialect === "mysql") return "INT AUTO_INCREMENT PRIMARY KEY";
  return "INTEGER PRIMARY KEY AUTOINCREMENT";
}

export async function ensureSystemTables(db: ServerDb): Promise<void> {
  const idType = idColumnDef(db.dialect);
  await db.exec(
    `CREATE TABLE IF NOT EXISTS "_bs_meta" ("key" VARCHAR(191) PRIMARY KEY, "value" TEXT, "updated_at" VARCHAR(40))`,
  );
  await db.exec(
    `CREATE TABLE IF NOT EXISTS "_bs_users" ("id" ${idType}, "email" VARCHAR(320) NOT NULL UNIQUE, "name" VARCHAR(200), "password_hash" TEXT NOT NULL, "role" VARCHAR(40) NOT NULL, "created_at" VARCHAR(40) NOT NULL, "disabled_at" VARCHAR(40))`,
  );
  await db.exec(
    `CREATE TABLE IF NOT EXISTS "_bs_sessions" ("id" VARCHAR(191) PRIMARY KEY, "user_id" VARCHAR(64) NOT NULL, "expires_at" VARCHAR(40) NOT NULL, "revoked_at" VARCHAR(40), "created_at" VARCHAR(40) NOT NULL)`,
  );
  await db.exec(
    `CREATE TABLE IF NOT EXISTS "_bs_api_tokens" ("id" VARCHAR(191) PRIMARY KEY, "name" VARCHAR(200), "token_hash" VARCHAR(128) NOT NULL, "role" VARCHAR(40) NOT NULL, "user_id" VARCHAR(64), "created_at" VARCHAR(40) NOT NULL, "last_used_at" VARCHAR(40), "revoked_at" VARCHAR(40))`,
  );
}

export async function getMetaRecord<T>(db: ServerDb, key: string): Promise<T | null> {
  await ensureSystemTables(db);
  const result = await db.exec(`SELECT "value" FROM "_bs_meta" WHERE "key" = ?`, [key]);
  const raw = result.rows[0]?.value;
  if (typeof raw !== "string" || !raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function putMetaRecord(db: ServerDb, key: string, value: unknown): Promise<void> {
  await ensureSystemTables(db);
  const now = new Date().toISOString();
  const serialized = JSON.stringify(value);
  const existing = await db.exec(`SELECT "key" FROM "_bs_meta" WHERE "key" = ?`, [key]);
  if (existing.rows[0]) {
    await db.exec(`UPDATE "_bs_meta" SET "value" = ?, "updated_at" = ? WHERE "key" = ?`, [serialized, now, key]);
  } else {
    await db.exec(`INSERT INTO "_bs_meta" ("key", "value", "updated_at") VALUES (?, ?, ?)`, [key, serialized, now]);
  }
}
