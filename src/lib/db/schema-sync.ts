import type { ColumnSchema, ReferentialAction, SqlType, TableSchema } from "@/types/studio";
import { makeId } from "@/lib/utils";

/** Column facts introspected from SQLite via PRAGMA table_info. */
export interface DbColumnInfo {
  name: string;
  type: string;
  notNull: boolean;
  defaultValue: string | null;
  pk: number;
}

export interface DbFkInfo {
  from: string;
  toTable: string;
  toColumn: string;
  onDelete: string;
}

export interface DbTableInfo {
  name: string;
  columns: DbColumnInfo[];
  foreignKeys: DbFkInfo[];
  /** Column names covered by a single-column UNIQUE index. */
  uniqueColumns: string[];
}

const OWNER_COLUMN_CANDIDATES = ["owner_id", "user_id", "buyer_id", "created_by"];

export function sqlTypeForDeclared(declared: string): SqlType {
  const upper = declared.toUpperCase();
  if (upper.includes("BOOL")) return "BOOLEAN";
  if (upper.includes("INT")) return "INTEGER";
  if (upper.includes("CHAR") || upper.includes("CLOB") || upper.includes("TEXT")) return "TEXT";
  if (upper.includes("DATE") || upper.includes("TIME")) return "DATETIME";
  if (upper.includes("JSON")) return "JSON";
  if (upper.includes("REAL") || upper.includes("FLOA") || upper.includes("DOUB") || upper.includes("DEC") || upper.includes("NUM")) {
    return "REAL";
  }
  if (upper.includes("BLOB")) return "BLOB";
  return "TEXT";
}

function referentialAction(raw: string): ReferentialAction {
  const upper = raw.toUpperCase();
  if (upper === "CASCADE" || upper === "RESTRICT" || upper === "SET NULL") return upper;
  return "NO ACTION";
}

function blankColumn(init: Partial<ColumnSchema> & { name: string }): ColumnSchema {
  return {
    id: init.id ?? makeId("col"),
    name: init.name,
    type: init.type ?? "TEXT",
    primaryKey: init.primaryKey ?? false,
    autoIncrement: init.autoIncrement ?? false,
    notNull: init.notNull ?? false,
    unique: init.unique ?? false,
    default: init.default ?? null,
    foreignKey: init.foreignKey ?? null,
    validation: init.validation ?? {},
    transform: init.transform ?? "none",
    hash: init.hash ?? "none",
    hidden: init.hidden ?? false,
  };
}

function signatureOf(tables: TableSchema[]): string {
  return JSON.stringify(
    tables.map((table) => [
      table.name,
      table.columns.map((column) => [
        column.name,
        column.type,
        column.primaryKey ? 1 : 0,
        column.notNull ? 1 : 0,
        column.unique ? 1 : 0,
        column.default,
        column.foreignKey ? `${column.foreignKey.table}.${column.foreignKey.column}:${column.foreignKey.onDelete}` : null,
      ]),
    ]),
  );
}

/**
 * Reconcile studio schema metadata with what SQLite actually contains after
 * raw SQL ran. Existing tables keep their rich metadata (validation,
 * transforms, hashing, hidden flags, canvas position) for columns that
 * still exist; new DB tables/columns get inferred metadata; dropped ones
 * disappear. This is what lets hand-written SQL (CREATE/ALTER/DROP) and the
 * visual editor share one schema.
 */
export function syncTablesFromDb(
  existing: TableSchema[],
  dbTables: DbTableInfo[],
): { tables: TableSchema[]; addedNames: string[]; removedNames: string[]; changed: boolean } {
  // System tables (_auth_sessions, _auth_attempts) are real SQLite tables but
  // deliberately invisible to the studio schema.
  const visibleDbTables = dbTables.filter((table) => !table.name.startsWith("_auth_"));
  const existingByName = new Map(existing.map((table) => [table.name, table]));
  const dbNames = new Set(visibleDbTables.map((table) => table.name));
  const addedNames: string[] = [];
  const removedNames = existing.filter((table) => !dbNames.has(table.name)).map((table) => table.name);
  let nextPositionIndex = existing.length;

  const tables = visibleDbTables.map((dbTable) => {
    const prior = existingByName.get(dbTable.name);
    const fkByFrom = new Map(dbTable.foreignKeys.map((fk) => [fk.from, fk]));
    const pkCount = dbTable.columns.filter((column) => column.pk > 0).length;

    const columns: ColumnSchema[] = dbTable.columns.map((dbColumn) => {
      const priorColumn = prior?.columns.find((column) => column.name === dbColumn.name);
      const fk = fkByFrom.get(dbColumn.name);
      const inferredFk = fk
        ? { table: fk.toTable, column: fk.toColumn || "id", onDelete: referentialAction(fk.onDelete) }
        : null;
      if (!priorColumn) {
        return blankColumn({
          name: dbColumn.name,
          type: sqlTypeForDeclared(dbColumn.type),
          primaryKey: dbColumn.pk > 0,
          autoIncrement: dbColumn.pk > 0 && pkCount === 1 && sqlTypeForDeclared(dbColumn.type) === "INTEGER",
          notNull: dbColumn.notNull || dbColumn.pk > 0,
          unique: dbTable.uniqueColumns.includes(dbColumn.name),
          default: dbColumn.defaultValue,
          foreignKey: inferredFk,
        });
      }
      return {
        ...priorColumn,
        // Keep the studio type: SQLite DDL loses distinctions (BOOLEAN is
        // stored as INTEGER), and ALTER COLUMN TYPE does not really exist.
        type: priorColumn.type,
        primaryKey: dbColumn.pk > 0,
        notNull: dbColumn.notNull || dbColumn.pk > 0,
        unique: priorColumn.unique || dbTable.uniqueColumns.includes(dbColumn.name),
        default: dbColumn.defaultValue ?? priorColumn.default,
        foreignKey: inferredFk ?? null,
      };
    });

    if (!prior) addedNames.push(dbTable.name);
    const ownerColumn =
      prior?.ownerColumn && columns.some((column) => column.name === prior.ownerColumn)
        ? prior.ownerColumn
        : columns.find((column) => OWNER_COLUMN_CANDIDATES.includes(column.name))?.name ?? null;
    const position = prior?.position ?? {
      x: 80 + (nextPositionIndex % 3) * 360,
      y: 80 + Math.floor(nextPositionIndex / 3) * 360,
    };
    if (!prior) nextPositionIndex += 1;

    return blankTableLike(prior, {
      id: prior?.id ?? makeId("tbl"),
      name: dbTable.name,
      columns,
      position,
      ownerColumn,
    });
  });

  return {
    tables,
    addedNames,
    removedNames,
    changed: signatureOf(tables) !== signatureOf(existing),
  };
}

function blankTableLike(prior: TableSchema | undefined, next: TableSchema): TableSchema {
  return prior ? { ...prior, ...next, id: prior.id } : next;
}
