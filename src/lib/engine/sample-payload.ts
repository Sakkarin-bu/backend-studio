import type { ColumnSchema, TableSchema } from "@/types/studio";
import { humanize } from "@/lib/utils";
import type { MutationMode } from "@/lib/engine/validator";

function enumValue(column: ColumnSchema): string | null {
  const values = column.validation.enumValues;
  if (!values || values.length === 0) return null;
  return (
    values.find((value) => value === "published") ??
    values.find((value) => value === "paid") ??
    values.find((value) => value === "user") ??
    values[1] ??
    values[0] ??
    null
  );
}

function valueFor(column: ColumnSchema, table: TableSchema, index: number): unknown {
  const name = column.name.toLowerCase();
  const suffix = `${Date.now() % 100000}${index}`;

  if (column.foreignKey) {
    if (column.foreignKey.onDelete === "SET NULL" && index % 3 === 0) return null;
    if (name === "owner_id" || name === "buyer_id") return 1;
    return 1;
  }
  if (column.hash !== "none" || name.includes("password")) return "supersecret123";
  if (column.validation.email || name === "email") return `sample.${suffix}@coursehub.dev`;
  if (column.validation.url) return "https://example.com/resource";
  if (name === "role") return "user";
  if (name === "title") {
    const titles = [
      "Production APIs with Backend Studio",
      "Calm interfaces for complex systems",
      "WASM data layers in practice",
      "Designing safe ownership rules",
    ];
    return titles[index % titles.length];
  }
  if (name === "name") return `Sample ${humanize(table.name)} ${index + 1}`;
  if (name === "slug") return `sample-${table.name}-${suffix}`;
  if (name === "created_at" || name === "updated_at") return new Date().toISOString();
  if (name.includes("price") || name === "total" || name === "amount") {
    return Math.round((9.99 + index * 4.5) * 100) / 100;
  }
  if (name.includes("duration") || name.includes("minutes")) return 12 + index * 3;
  if (enumValue(column)) return enumValue(column);
  if (name === "status") return "draft";
  if (name.includes("owner") || name.endsWith("_id")) return 1;

  switch (column.type) {
    case "INTEGER":
      return 1 + index;
    case "REAL":
      return 19.99 + index;
    case "BOOLEAN":
      return true;
    case "DATETIME":
      return new Date().toISOString();
    case "JSON":
      return JSON.stringify({ sample: true, index });
    case "BLOB":
      return "c2FtcGxl";
    default:
      return `${humanize(column.name)} sample ${index + 1}`;
  }
}

export function samplePayload(
  table: TableSchema,
  mode: MutationMode,
): Record<string, unknown> {
  const output: Record<string, unknown> = {};

  if (mode === "patch") {
    const preferred = table.columns.filter(
      (column) =>
        !column.primaryKey &&
        !column.foreignKey &&
        (column.validation.required ||
          column.hash !== "none" ||
          ["title", "status", "price", "email", "name", "role"].includes(column.name)),
    );
    for (const column of preferred.slice(0, 3)) {
      output[column.name] = valueFor(column, table, 0);
    }
    if (Object.keys(output).length === 0) {
      const fallback = table.columns.find((column) => !column.primaryKey);
      if (fallback) output[fallback.name] = valueFor(fallback, table, 0);
    }
    return output;
  }

  for (const column of table.columns) {
    if (column.primaryKey && column.autoIncrement) continue;
    output[column.name] = valueFor(column, table, 0);
  }
  return output;
}
