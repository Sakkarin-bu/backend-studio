import { buildCreateTable, columnDefinition } from "@/lib/db/schema-compiler";
import { quoteIdent } from "@/lib/utils";
import type { TableSchema } from "@/types/studio";
import type { ServerDb } from "@/server/db";

/**
 * Additive-first DDL sync: design meta is the source of truth, the physical
 * database is converged toward it (create missing tables, add missing
 * columns, drop columns removed from the design). Table drops/renames are
 * deliberately NOT applied automatically — they stay visible as skipped
 * entries instead of silently destroying data. Renames in the UI therefore
 * surface as a new table plus the old one left behind until an admin drops
 * it via the SQL console.
 */
export interface DdlSyncSummary {
  created: string[];
  addedColumns: string[];
  droppedColumns: string[];
  skipped: string[];
}

export async function syncDdl(db: ServerDb, tables: TableSchema[]): Promise<DdlSyncSummary> {
  const summary: DdlSyncSummary = { created: [], addedColumns: [], droppedColumns: [], skipped: [] };
  const physicalTables = new Set(await db.listTables());
  for (const table of tables) {
    if (table.name.startsWith("_bs_")) continue;
    try {
      if (!physicalTables.has(table.name)) {
        await db.exec(buildCreateTable(table, db.dialect));
        summary.created.push(table.name);
        continue;
      }
      const existing = await db.listColumns(table.name);
      const designNames = table.columns.map((column) => column.name);
      for (const column of table.columns) {
        if (!existing.includes(column.name)) {
          await db.exec(
            `ALTER TABLE ${quoteIdent(table.name)} ADD COLUMN ${columnDefinition(column, db.dialect, false)}`,
          );
          summary.addedColumns.push(`${table.name}.${column.name}`);
          existing.push(column.name);
        }
      }
      const pkNames = new Set(table.columns.filter((c) => c.primaryKey).map((c) => c.name));
      for (const columnName of existing) {
        if (!designNames.includes(columnName) && !pkNames.has(columnName)) {
          await db.exec(`ALTER TABLE ${quoteIdent(table.name)} DROP COLUMN ${quoteIdent(columnName)}`);
          summary.droppedColumns.push(`${table.name}.${columnName}`);
        }
      }
    } catch (error) {
      summary.skipped.push(`${table.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return summary;
}
