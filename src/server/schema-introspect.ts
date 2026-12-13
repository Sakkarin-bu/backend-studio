import type { DbTableInfo } from "@/lib/db/schema-sync";
import { quoteIdent } from "@/lib/utils";
import type { ServerDb } from "@/server/db";

/**
 * Physical schema introspection for the connected database, in the exact
 * `DbTableInfo` shape the client's schema-sync already consumes. System
 * tables (_bs_*, _auth_*, sqlite_*) are excluded. This lets tables created
 * directly in Supabase/a DB console appear in the studio design.
 */

const SYSTEM_PREFIXES = ["_bs_", "_auth_"];

export async function listPhysicalSchema(db: ServerDb): Promise<DbTableInfo[]> {
  const names = (await db.listTables()).filter(
    (name) =>
      !SYSTEM_PREFIXES.some((prefix) => name.startsWith(prefix)) && !name.startsWith("sqlite_"),
  );
  const out: DbTableInfo[] = [];
  for (const table of names) {
    try {
      out.push(await introspectTable(db, table));
    } catch {
      // Skip tables we cannot introspect rather than failing the whole sync.
    }
  }
  return out;
}

async function introspectTable(db: ServerDb, table: string): Promise<DbTableInfo> {
  if (db.dialect === "postgres") return introspectPostgres(db, table);
  if (db.dialect === "mysql") return introspectMysql(db, table);
  return introspectSqlite(db, table);
}

async function introspectSqlite(db: ServerDb, table: string): Promise<DbTableInfo> {
  const literal = `'${table.replace(/'/g, "''")}'`;
  const columnsResult = await db.exec(`PRAGMA table_info(${literal})`);
  const fkResult = await db.exec(`PRAGMA foreign_key_list(${literal})`);
  const indexResult = await db.exec(`PRAGMA index_list(${literal})`);
  const uniqueColumns: string[] = [];
  for (const index of indexResult.rows) {
    if (Number(index.unique ?? 0) !== 1) continue;
    const infoResult = await db.exec(`PRAGMA index_info(${quoteIdent(String(index.name))})`);
    if (infoResult.rows.length === 1) uniqueColumns.push(String(infoResult.rows[0].name));
  }
  return {
    name: table,
    columns: columnsResult.rows.map((column) => ({
      name: String(column.name),
      type: String(column.type ?? ""),
      notNull: Number(column.notnull ?? 0) === 1,
      defaultValue:
        column.dflt_value === null || column.dflt_value === undefined ? null : String(column.dflt_value),
      pk: Number(column.pk ?? 0),
    })),
    foreignKeys: fkResult.rows.map((fk) => ({
      from: String(fk.from),
      toTable: String(fk.table),
      toColumn: String(fk.to ?? "id"),
      onDelete: String(fk.on_delete ?? "NO ACTION"),
    })),
    uniqueColumns,
  };
}

async function introspectPostgres(db: ServerDb, table: string): Promise<DbTableInfo> {
  const columnsResult = await db.exec(
    `SELECT column_name AS name, data_type AS type, is_nullable, column_default AS dflt FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ? ORDER BY ordinal_position`,
    [table],
  );
  const pkResult = await db.exec(
    `SELECT kcu.column_name AS name FROM information_schema.table_constraints tc JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_schema = 'public' AND tc.table_name = ? ORDER BY kcu.ordinal_position`,
    [table],
  );
  const pkOrder = new Map(pkResult.rows.map((row, index) => [String(row.name), index + 1]));
  const fkResult = await db.exec(
    `SELECT kcu.column_name AS "from", ccu.table_name AS to_table, ccu.column_name AS to_col, rc.delete_rule AS on_delete FROM information_schema.table_constraints tc JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema JOIN information_schema.referential_constraints rc ON rc.constraint_name = tc.constraint_name WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public' AND tc.table_name = ?`,
    [table],
  );
  const uniqueResult = await db.exec(
    `SELECT a.attname AS name FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey) WHERE i.indrelid = ?::regclass AND i.indisunique AND cardinality(i.indkey) = 1`,
    [table],
  ).catch(() => ({ rows: [] as Record<string, unknown>[] }));
  return {
    name: table,
    columns: columnsResult.rows.map((column) => ({
      name: String(column.name),
      type: String(column.type ?? ""),
      notNull: String(column.is_nullable) === "NO",
      defaultValue:
        column.dflt === null || column.dflt === undefined ? null : String(column.dflt),
      pk: pkOrder.get(String(column.name)) ?? 0,
    })),
    foreignKeys: fkResult.rows.map((fk) => ({
      from: String(fk.from),
      toTable: String(fk.to_table),
      toColumn: String(fk.to_col ?? "id"),
      onDelete: String(fk.on_delete ?? "NO ACTION"),
    })),
    uniqueColumns: uniqueResult.rows.map((row) => String(row.name)),
  };
}

async function introspectMysql(db: ServerDb, table: string): Promise<DbTableInfo> {
  const columnsResult = await db.exec(
    `SELECT COLUMN_NAME AS name, COLUMN_TYPE AS type, IS_NULLABLE AS nullable, COLUMN_DEFAULT AS dflt, COLUMN_KEY AS colkey FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION`,
    [table],
  );
  let pkCounter = 0;
  const columns = columnsResult.rows.map((column) => {
    const isPk = String(column.colkey) === "PRI";
    return {
      name: String(column.name),
      type: String(column.type ?? ""),
      notNull: String(column.nullable).toUpperCase() === "NO",
      defaultValue:
        column.dflt === null || column.dflt === undefined ? null : String(column.dflt),
      pk: isPk ? ++pkCounter : 0,
    };
  });
  const fkResult = await db.exec(
    `SELECT kcu.COLUMN_NAME AS \`from\`, kcu.REFERENCED_TABLE_NAME AS to_table, kcu.REFERENCED_COLUMN_NAME AS to_col, rc.DELETE_RULE AS on_delete FROM information_schema.KEY_COLUMN_USAGE kcu JOIN information_schema.REFERENTIAL_CONSTRAINTS rc ON rc.CONSTRAINT_NAME = kcu.CONSTRAINT_NAME AND rc.CONSTRAINT_SCHEMA = kcu.CONSTRAINT_SCHEMA WHERE kcu.TABLE_SCHEMA = DATABASE() AND kcu.TABLE_NAME = ? AND kcu.REFERENCED_TABLE_NAME IS NOT NULL`,
    [table],
  );
  const uniqueResult = await db.exec(
    `SELECT COLUMN_NAME AS name, INDEX_NAME AS idx FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND NON_UNIQUE = 0`,
    [table],
  );
  const byIndex = new Map<string, string[]>();
  for (const row of uniqueResult.rows) {
    const idx = String(row.idx);
    byIndex.set(idx, [...(byIndex.get(idx) ?? []), String(row.name)]);
  }
  const uniqueColumns = [...byIndex.values()].filter((cols) => cols.length === 1).map((cols) => cols[0] as string);
  return {
    name: table,
    columns,
    foreignKeys: fkResult.rows.map((fk) => ({
      from: String(fk.from),
      toTable: String(fk.to_table),
      toColumn: String(fk.to_col ?? "id"),
      onDelete: String(fk.on_delete ?? "NO ACTION"),
    })),
    uniqueColumns,
  };
}
