"use client";

import * as React from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  EyeOff,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sprout,
  Trash2,
  TriangleAlert,
} from "@/components/ui/icons";
import type { ColumnSchema, TableSchema } from "@/types/studio";
import { useStudioStore } from "@/store/useStudioStore";
import { dbExec } from "@/lib/db/client-db";
import { childForeignKeys, primaryKeyOf } from "@/lib/db/schema-compiler";
import { downloadText, quoteIdent } from "@/lib/utils";
import { parseCsv, parseJsonRows, toCsv } from "@/lib/db/csv";
import { Panel, PanelHeader } from "@/components/common/Panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";
import { fill, UI_TEXT } from "@/lib/i18n";

type Row = Record<string, unknown>;

const PAGE_SIZES = [10, 25, 50, 100];

function formatCell(value: unknown): { text: string; tone: string } {
  if (value === null || value === undefined) return { text: "NULL", tone: "italic text-muted-foreground/70" };
  if (value instanceof Uint8Array) {
    return { text: `<blob ${value.byteLength} bytes>`, tone: "text-info" };
  }
  if (typeof value === "boolean") {
    return { text: value ? "true" : "false", tone: value ? "text-success" : "text-muted-foreground" };
  }
  if (typeof value === "object") {
    return { text: JSON.stringify(value), tone: "text-warning" };
  }
  if (typeof value === "number") return { text: String(value), tone: "text-info tabular-nums" };
  return { text: String(value), tone: "" };
}

function DeleteRowDialog({
  table,
  row,
  onOpenChange,
  onDeleted,
}: {
  table: TableSchema;
  row: Row | null;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
}) {
  const tables = useStudioStore((state) => state.tables);
  const deleteRow = useStudioStore((state) => state.deleteRow);
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].deleteRow;
  const [deleting, setDeleting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const pk = primaryKeyOf(table);
  const pkValue = pk && row ? row[pk.name] : null;
  const children = React.useMemo(() => childForeignKeys(tables, table.name), [tables, table.name]);

  React.useEffect(() => {
    if (!row) {
      setError(null);
      setDeleting(false);
    }
  }, [row]);

  async function confirm() {
    if (!row || !pk) return;
    setDeleting(true);
    setError(null);
    const result = await deleteRow(table.name, row[pk.name]);
    setDeleting(false);
    if (result) {
      setError(result);
    } else {
      onOpenChange(false);
      onDeleted();
    }
  }

  return (
    <Dialog open={Boolean(row)} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Trash2 className="size-4 text-danger" />
            {fill(t.title, { table: table.name })}
          </DialogTitle>
          <DialogDescription>
            {t.desc}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2.5 px-5 py-4">
          <div className="rounded border border-border bg-surface-sunken/60 px-2.5 py-2 font-mono text-[10px]">
            {pk ? (
              <>
                <span className="text-muted-foreground">{pk.name} = </span>
                <span className="text-foreground">{String(pkValue)}</span>
              </>
            ) : (
              <span className="text-danger">{t.noPk}</span>
            )}
          </div>

          {children.length > 0 ? (
            <div className="space-y-1.5 rounded border border-warning/35 bg-warning-soft/35 p-2.5">
              <p className="flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-warning-soft-foreground">
                <TriangleAlert className="size-3" />
                {t.referencing}
              </p>
              {children.map((child) => (
                <div
                  key={`${child.table.id}-${child.column.id}`}
                  className="flex items-center gap-1.5 font-mono text-[9.5px]"
                >
                  <span className="truncate">
                    {child.table.name}.{child.column.name}
                  </span>
                  <Badge
                    variant={
                      child.column.foreignKey?.onDelete === "RESTRICT" ||
                      child.column.foreignKey?.onDelete === "NO ACTION"
                        ? "danger"
                        : child.column.foreignKey?.onDelete === "SET NULL"
                          ? "info"
                          : "warning"
                    }
                    className="ml-auto px-1.5 py-0 text-[8px]"
                  >
                    {child.column.foreignKey?.onDelete}
                  </Badge>
                </div>
              ))}
              <p className="pt-0.5 text-[9px] leading-relaxed text-warning-soft-foreground">
                {t.referencingNote}
              </p>
            </div>
          ) : (
            <p className="text-[9.5px] leading-relaxed text-muted-foreground">
              {fill(t.noneReferencing, { table: table.name })}
            </p>
          )}

          {error ? (
            <p className="rounded border border-danger/30 bg-danger-soft/45 px-2 py-1.5 font-mono text-[9px] leading-relaxed text-danger-soft-foreground">
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            {UI_TEXT[language].common.cancel}
          </Button>
          <Button
            variant="destructive"
            size="sm"
            onClick={() => void confirm()}
            disabled={deleting || !pk || !row}
          >
            {deleting ? <Loader2 className="animate-spin" /> : <Trash2 />}
            {t.deleteRowBtn}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const NONE_VALUE = "__none";

interface FkOption {
  value: string;
  label: string;
}

function isRequiredColumn(column: ColumnSchema): boolean {
  if (column.primaryKey && column.autoIncrement) return false;
  if (column.transform === "uuid" || column.transform === "now") return false;
  if (column.default !== null) return false;
  return column.primaryKey || column.notNull || Boolean(column.validation.required);
}

function placeholderFor(column: ColumnSchema): string {
  if (column.primaryKey && column.autoIncrement) return "Auto-generated by SQLite";
  if (column.default) return `default: ${column.default}`;
  switch (column.type) {
    case "INTEGER":
      return "123";
    case "REAL":
      return "19.99";
    case "DATETIME":
      return "2026-01-01 12:00:00";
    case "JSON":
      return '{"key": "value"}';
    case "BLOB":
      return "text value";
    default:
      if (column.validation.email) return "name@host.dev";
      if (column.validation.url) return "https://example.com";
      return column.name;
  }
}

/**
 * Manual single-row insert form for the selected table — typed by hand, one
 * row at a time. Distinct from "Seed 3" (generated rows) and from POSTing via
 * the API runner: values go straight through the same validation pipeline
 * and land in SQLite immediately.
 */
function AddRowDialog({
  table,
  row = null,
  open,
  onOpenChange,
  onInserted,
}: {
  table: TableSchema;
  row?: Row | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onInserted: () => void;
}) {
  const insertRow = useStudioStore((state) => state.insertRow);
  const updateRow = useStudioStore((state) => state.updateRow);
  const language = useStudioStore((state) => state.language);
  const editing = Boolean(row);
  const t = UI_TEXT[language].addRow;
  const te = UI_TEXT[language].editRow;
  const [values, setValues] = React.useState<Record<string, string>>({});
  const [fkOptions, setFkOptions] = React.useState<Record<string, FkOption[]>>({});
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    const initial: Record<string, string> = {};
    if (row) {
      for (const column of table.columns) {
        const value = row[column.name];
        if (value === null || value === undefined) continue;
        if (value instanceof Uint8Array) continue;
        initial[column.id] =
          typeof value === "object" ? JSON.stringify(value) : typeof value === "boolean" ? String(value) : String(value);
      }
    }
    setValues(initial);
    setError(null);
    setSaving(false);
    setFkOptions({});
    let alive = true;
    void (async () => {
      const allTables = useStudioStore.getState().tables;
      const entries: [string, FkOption[]][] = [];
      for (const column of table.columns) {
        const fk = column.foreignKey;
        if (!fk) continue;
        const parent = allTables.find((candidate) => candidate.name === fk.table);
        const parentPk = parent ? primaryKeyOf(parent) : null;
        if (!parent || !parentPk) {
          entries.push([column.id, []]);
          continue;
        }
        const display =
          parent.columns.find(
            (candidate) => candidate.name !== parentPk.name && ["email", "title", "name"].includes(candidate.name),
          ) ?? parent.columns.find((candidate) => candidate.name !== parentPk.name && candidate.type === "TEXT");
        const selectColumns =
          display && display.name !== parentPk.name ? [parentPk.name, display.name] : [parentPk.name];
        try {
          const result = await dbExec(
            `SELECT ${selectColumns.map(quoteIdent).join(", ")} FROM ${quoteIdent(parent.name)} ORDER BY ${quoteIdent(parentPk.name)} LIMIT 200`,
          );
          entries.push([
            column.id,
            result.rows.map((row) => ({
              value: String(row[parentPk.name]),
              label:
                display && display.name !== parentPk.name
                  ? `${String(row[parentPk.name])} · ${String(row[display.name] ?? "")}`
                  : String(row[parentPk.name]),
            })),
          ]);
        } catch {
          entries.push([column.id, []]);
        }
      }
      if (alive) setFkOptions(Object.fromEntries(entries));
    })();
    return () => {
      alive = false;
    };
  }, [open, table, row]);

  function setValue(columnId: string, value: string) {
    setValues((current) => ({ ...current, [columnId]: value }));
    setError(null);
  }

  async function submit() {
    const payload: Record<string, unknown> = {};
    for (const column of table.columns) {
      if (column.primaryKey && column.autoIncrement) continue;
      if (editing && column.primaryKey) continue;
      const raw = values[column.id];
      if (raw === undefined || raw === NONE_VALUE) continue;
      const text = raw.trim();
      if (!text) {
        // Editing a text column to empty is an intentional clear; other types
        // treat empty as "leave unchanged".
        if (editing && (column.type === "TEXT" || column.type === "DATETIME")) {
          payload[column.name] = "";
        }
        continue;
      }
      // The validator coerces numeric/boolean/JSON strings by column type.
      payload[column.name] = text;
    }
    setSaving(true);
    setError(null);
    const result =
      editing && row
        ? await updateRow(table.name, row[primaryKeyOf(table)?.name ?? ""], payload)
        : await insertRow(table.name, payload);
    setSaving(false);
    if (result) {
      setError(result);
      return;
    }
    onOpenChange(false);
    onInserted();
  }

  function controlFor(column: ColumnSchema) {
    const required = isRequiredColumn(column);
    const value = values[column.id] ?? "";
    const inputClass = "h-8 text-[11px]";

    if (column.primaryKey && (column.autoIncrement || editing)) {
      return (
        <Input
          value={value}
          readOnly
          disabled
          placeholder={column.autoIncrement ? t.autoGenerated : te.immutablePk}
          className={inputClass}
          aria-label={`${column.name} (read-only)`}
        />
      );
    }

    const enumValues = column.validation.enumValues ?? [];
    if (enumValues.length > 0) {
      return (
        <Select value={value || undefined} onValueChange={(next) => setValue(column.id, next)}>
          <SelectTrigger className="h-8 px-2 font-mono text-[10.5px]" aria-label={column.name}>
            <SelectValue placeholder={placeholderFor(column)} />
          </SelectTrigger>
          <SelectContent>
            {!required ? (
              <SelectItem value={NONE_VALUE} className="font-mono text-[10.5px]">
                {t.defaultNull}
              </SelectItem>
            ) : null}
            {enumValues.map((entry) => (
              <SelectItem key={entry} value={entry} className="font-mono text-[10.5px]">
                {entry}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    }

    if (column.foreignKey) {
      const options = fkOptions[column.id];
      if (options === undefined) {
        return <Input disabled placeholder={t.loadingRows} className={inputClass} aria-label={`${column.name} (loading)`} />;
      }
      if (options.length === 0) {
        return (
          <Input
            disabled
            placeholder={fill(t.noParentRows, { table: column.foreignKey.table })}
            className={inputClass}
            aria-label={`${column.name} (no parent rows)`}
          />
        );
      }
      return (
        <Select value={value || undefined} onValueChange={(next) => setValue(column.id, next)}>
          <SelectTrigger className="h-8 px-2 font-mono text-[10.5px]" aria-label={column.name}>
            <SelectValue placeholder={`→ ${column.foreignKey.table}.${column.foreignKey.column}`} />
          </SelectTrigger>
          <SelectContent>
            {!required ? (
              <SelectItem value={NONE_VALUE} className="font-mono text-[10.5px]">
                {t.defaultNull}
              </SelectItem>
            ) : null}
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value} className="font-mono text-[10.5px]">
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    }

    if (column.type === "BOOLEAN") {
      return (
        <Select value={value || undefined} onValueChange={(next) => setValue(column.id, next)}>
          <SelectTrigger className="h-8 px-2 font-mono text-[10.5px]" aria-label={column.name}>
            <SelectValue placeholder={placeholderFor(column) || "true / false"} />
          </SelectTrigger>
          <SelectContent>
            {!required ? (
              <SelectItem value={NONE_VALUE} className="font-mono text-[10.5px]">
                {t.defaultNull}
              </SelectItem>
            ) : null}
            <SelectItem value="true" className="font-mono text-[10.5px]">
              true
            </SelectItem>
            <SelectItem value="false" className="font-mono text-[10.5px]">
              false
            </SelectItem>
          </SelectContent>
        </Select>
      );
    }

    return (
      <Input
        value={value}
        onChange={(event) => setValue(column.id, event.target.value)}
        placeholder={placeholderFor(column)}
        inputMode={column.type === "INTEGER" || column.type === "REAL" ? "decimal" : undefined}
        type={column.validation.email ? "email" : column.validation.url ? "url" : "text"}
        className={inputClass}
        aria-label={column.name}
      />
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {editing ? <Pencil className="size-4 text-primary" /> : <Plus className="size-4 text-primary" />}
            {editing ? te.title : t.title} <span className="font-mono">{table.name}</span>
          </DialogTitle>
          <DialogDescription>{editing ? te.desc : t.desc}</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {table.columns.map((column) => {
              const required = isRequiredColumn(column);
              return (
                <label key={column.id} className="block min-w-0 space-y-1">
                  <span className="flex items-baseline gap-1.5 font-mono text-[9px]">
                    <span className="truncate font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                      {column.name}
                      {required ? <span className="text-danger"> *</span> : null}
                    </span>
                    <span className="ml-auto shrink-0 uppercase tracking-normal text-muted-foreground/60">
                      {column.type}
                      {column.hidden ? " · hidden" : ""}
                      {column.foreignKey ? ` → ${column.foreignKey.table}` : ""}
                    </span>
                  </span>
                  {controlFor(column)}
                </label>
              );
            })}
          </div>
          {error ? (
            <p className="mt-3 rounded border border-danger/30 bg-danger-soft/45 px-2.5 py-2 font-mono text-[9.5px] leading-relaxed text-danger-soft-foreground">
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button size="sm" onClick={() => void submit()} disabled={saving}>
            {saving ? <Loader2 className="animate-spin" /> : editing ? <Pencil /> : <Plus />}
            {editing ? te.saveRow : t.insertRow}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DataGrid({ table }: { table: TableSchema | null }) {
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].grid;
  const dataRevision = useStudioStore((state) => state.dataRevision);
  const seedRows = useStudioStore((state) => state.seedRows);
  const importRows = useStudioStore((state) => state.importRows);
  const syncServerSchema = useStudioStore((state) => state.syncServerSchema);
  const importDatabaseFile = useStudioStore((state) => state.importDatabaseFile);
  const exportDatabaseFile = useStudioStore((state) => state.exportDatabaseFile);
  const refreshRowCounts = useStudioStore((state) => state.refreshRowCounts);

  const [rows, setRows] = React.useState<Row[]>([]);
  const [total, setTotal] = React.useState(0);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(25);
  const [sortColumn, setSortColumn] = React.useState<string | null>(null);
  const [sortDir, setSortDir] = React.useState<"ASC" | "DESC">("ASC");
  const [filterColumn, setFilterColumn] = React.useState("none");
  const [filterValue, setFilterValue] = React.useState("");
  const [search, setSearch] = React.useState("");
  const [deleteTarget, setDeleteTarget] = React.useState<Row | null>(null);
  const [editTarget, setEditTarget] = React.useState<Row | null>(null);
  const [addOpen, setAddOpen] = React.useState(false);
  const [seeding, setSeeding] = React.useState(false);
  const [fetchTick, setFetchTick] = React.useState(0);

  const pk = table ? primaryKeyOf(table) : null;

  const rowsInputRef = React.useRef<HTMLInputElement>(null);
  const dbInputRef = React.useRef<HTMLInputElement>(null);

  async function handleRowsFile(file: File) {
    if (!table) return;
    try {
      const text = await file.text();
      const parsed = /\.json$/i.test(file.name) ? parseJsonRows(text) : parseCsv(text);
      const error = await importRows(table.name, parsed);
      if (error) setError(error);
      else setFetchTick((tick) => tick + 1);
    } catch (fileError) {
      setError(fileError instanceof Error ? fileError.message : String(fileError));
    }
  }

  async function handleDbFile(file: File) {
    const error = await importDatabaseFile(file);
    if (error) setError(error);
    else setFetchTick((tick) => tick + 1);
  }

  async function handleExportCsv() {
    if (!table) return;
    const result = await dbExec(`SELECT * FROM ${quoteIdent(table.name)}`);
    downloadText(`${table.name}.csv`, `\uFEFF${toCsv(table.columns.map((column) => column.name), result.rows)}`);
  }

  React.useEffect(() => {
    setPage(1);
    setSortColumn(null);
    setSortDir("ASC");
    setFilterColumn("none");
    setFilterValue("");
    setSearch("");
  }, [table?.id]);

  React.useEffect(() => {
    if (!table) {
      setRows([]);
      setTotal(0);
      return undefined;
    }
    let alive = true;
    const run = async () => {
      setLoading(true);
      setError(null);
      const clauses: string[] = [];
      const bind: unknown[] = [];
      if (filterColumn !== "none" && filterValue.trim()) {
        clauses.push(`CAST(${quoteIdent(filterColumn)} AS TEXT) LIKE ?`);
        bind.push(`%${filterValue.trim()}%`);
      }
      if (search.trim()) {
        const textColumns = table.columns.filter((column) =>
          ["TEXT", "DATETIME", "JSON"].includes(column.type),
        );
        if (textColumns.length > 0) {
          clauses.push(`(${textColumns.map((column) => `CAST(${quoteIdent(column.name)} AS TEXT) LIKE ?`).join(" OR ")})`);
          for (const _column of textColumns) bind.push(`%${search.trim()}%`);
        }
      }
      const where = clauses.length ? ` WHERE ${clauses.join(" AND ")}` : "";
      const orderBy =
        sortColumn ?? (pk ? pk.name : table.columns[0]?.name ?? "rowid");
      const direction = sortColumn || pk ? sortDir : "ASC";
      try {
        const count = await dbExec(
          `SELECT COUNT(*) AS total FROM ${quoteIdent(table.name)}${where}`,
          bind,
        );
        const result = await dbExec(
          `SELECT * FROM ${quoteIdent(table.name)}${where} ORDER BY ${quoteIdent(
            orderBy,
          )} ${direction} LIMIT ? OFFSET ?`,
          [...bind, pageSize, (page - 1) * pageSize],
        );
        if (!alive) return;
        setRows(result.rows);
        setTotal(Number(count.rows[0]?.total ?? 0));
        setError(null);
      } catch (caught) {
        if (!alive) return;
        setRows([]);
        setTotal(0);
        setError(caught instanceof Error ? caught.message : String(caught));
      } finally {
        if (alive) setLoading(false);
      }
    };
    void run();
    return () => {
      alive = false;
    };
  }, [table, dataRevision, page, pageSize, sortColumn, sortDir, filterColumn, filterValue, search, pk, fetchTick]);

  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  React.useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);

  function toggleSort(name: string) {
    if (sortColumn === name) {
      setSortDir((current) => (current === "ASC" ? "DESC" : "ASC"));
    } else {
      setSortColumn(name);
      setSortDir("ASC");
    }
    setPage(1);
  }

  async function seed() {
    if (!table) return;
    setSeeding(true);
    const result = await seedRows(table.name, 3);
    setSeeding(false);
    if (result) {
      toast(t.seedFailed, { description: result, variant: "error" });
      return;
    }
    toast(t.seededTitle, {
      description: fill(t.seededBody, { table: table.name }),
      variant: "success",
    });
    setFetchTick((tick) => tick + 1);
    await refreshRowCounts();
  }

  if (!table) {
    return (
      <Panel className="border-dashed bg-surface-sunken/20">
        <PanelHeader dense icon={<Database />} title={t.liveData} />
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-10 text-center">
          <div className="flex size-10 items-center justify-center rounded-lg border border-border bg-surface-sunken text-muted-foreground">
            <Database className="size-4.5" />
          </div>
          <p className="text-[12px] font-medium text-foreground">{t.noTableTitle}</p>
          <p className="max-w-[34ch] text-[11px] leading-relaxed text-muted-foreground">{t.noTableBody}</p>
        </div>
      </Panel>
    );
  }

  return (
    <>
      <Panel className="h-full min-h-0">
        <PanelHeader
          icon={<Database />}
          title={
            <span className="font-mono">
              {table.name}
              <span className="ml-1.5 text-muted-foreground">· {total} {t.rowsCount}</span>
            </span>
          }
          description={`${table.columns.length} columns · ${
            pk ? `pk ${pk.name}` : "no primary key"
          } · foreign_keys ON`}
          actions={
            <>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="h-6 gap-1 px-1.5 text-[9.5px]">
                    <ArrowUpDown className="size-3" />
                    {t.importExport}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => rowsInputRef.current?.click()}>
                    {t.importRows}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void handleExportCsv()}>{t.exportCsv}</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => void exportDatabaseFile()}>{t.exportDb}</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => dbInputRef.current?.click()}>{t.importDb}</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Button
                variant="ghost"
                size="icon-sm"
                className="size-6 text-muted-foreground"
                aria-label={t.refreshRows}
                onClick={() => {
                  setFetchTick((tick) => tick + 1);
                  void syncServerSchema();
                }}
              >
                <RefreshCw className={cn("size-3", loading && "animate-spin")} />
              </Button>
              <Button
                size="sm"
                className="h-6 gap-1 px-1.5 text-[9.5px]"
                onClick={() => setAddOpen(true)}
              >
                <Plus className="size-3" />
                {t.addRow}
              </Button>
              <Button
                variant="soft"
                size="sm"
                className="h-6 gap-1 px-1.5 text-[9.5px]"
                disabled={seeding}
                onClick={() => void seed()}
              >
                {seeding ? <Loader2 className="animate-spin" /> : <Sprout className="size-3" />}
                {t.seed3}
              </Button>
            </>
          }
        />

        <div className="flex flex-wrap items-center gap-1.5 border-b border-border p-2">
          <div className="relative min-w-[130px] flex-1">
            <Search className="pointer-events-none absolute left-2 top-1/2 size-3 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder={t.searchPh}
              className="h-7 pl-7 text-[10.5px]"
              aria-label={t.searchAria}
            />
          </div>
          <Select
            value={filterColumn}
            onValueChange={(value) => {
              setFilterColumn(value);
              setPage(1);
            }}
          >
            <SelectTrigger className="h-7 w-[124px] px-2 font-mono text-[9.5px]" aria-label="Filter column">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none" className="font-mono text-[10px]">
                no filter
              </SelectItem>
              {table.columns.map((column) => (
                <SelectItem key={column.id} value={column.name} className="font-mono text-[10px]">
                  {column.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            value={filterValue}
            onChange={(event) => {
              setFilterValue(event.target.value);
              setPage(1);
            }}
            placeholder={t.filterValuePh}
            disabled={filterColumn === "none"}
            className="h-7 w-[120px] text-[10px]"
            aria-label={t.filterValueAria}
          />
          <Select
            value={String(pageSize)}
            onValueChange={(value) => {
              setPageSize(Number(value));
              setPage(1);
            }}
          >
            <SelectTrigger className="h-7 w-[76px] px-2 font-mono text-[9.5px]" aria-label={t.pageSizeAria}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PAGE_SIZES.map((size) => (
                <SelectItem key={size} value={String(size)} className="font-mono text-[10px]">
                  {size} / page
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="min-h-0 flex-1 overflow-auto">
          {error ? (
            <div className="p-3">
              <p className="rounded border border-danger/30 bg-danger-soft/40 px-2.5 py-2 font-mono text-[10px] leading-relaxed text-danger-soft-foreground">
                {error}
              </p>
            </div>
          ) : rows.length === 0 && !loading ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 px-6 py-10 text-center">
              <p className="text-[11.5px] font-medium text-foreground">{t.noRowsTitle}</p>
              <p className="text-[10px] text-muted-foreground">{t.noRowsBody}</p>
            </div>
          ) : (
            <table className="w-full border-collapse text-left">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th className="w-8 border-b border-r border-border bg-card px-1 py-1.5 text-center font-mono text-[8.5px] font-medium text-muted-foreground">
                    #
                  </th>
                  {table.columns.map((column) => {
                    const active = sortColumn === column.name;
                    return (
                      <th
                        key={column.id}
                        className="border-b border-border bg-card px-2 py-1.5 text-left"
                      >
                        <button
                          type="button"
                          onClick={() => toggleSort(column.name)}
                          className="focus-ring inline-flex items-center gap-1 font-mono text-[9.5px] font-semibold text-foreground"
                          title={`Sort by ${column.name}`}
                        >
                          {column.primaryKey ? <KeyRound className="size-2.5 text-warning" /> : null}
                          {column.name}
                          {column.hidden ? <EyeOff className="size-2.5 text-muted-foreground" /> : null}
                          {active ? (
                            sortDir === "ASC" ? (
                              <ArrowUp className="size-2.5 text-primary" />
                            ) : (
                              <ArrowDown className="size-2.5 text-primary" />
                            )
                          ) : (
                            <ArrowUpDown className="size-2.5 text-muted-foreground/45" />
                          )}
                        </button>
                        <span className="block font-mono text-[7.5px] uppercase tracking-wide text-muted-foreground">
                          {column.type}
                          {column.notNull ? " · not null" : ""}
                          {column.unique ? " · unique" : ""}
                        </span>
                      </th>
                    );
                  })}
                  <th className="w-14 border-b border-l border-border bg-card px-1 py-1.5" />
                </tr>
              </thead>
              <tbody>
                {loading && rows.length === 0 ? (
                  <tr>
                    <td colSpan={table.columns.length + 2} className="px-3 py-10 text-center">
                      <Loader2 className="mx-auto size-4 animate-spin text-muted-foreground" />
                    </td>
                  </tr>
                ) : (
                  rows.map((row, index) => (
                    <tr key={pk ? String(row[pk.name]) : index} className="even:bg-surface-sunken/25">
                      <td className="border-b border-r border-border px-1 py-1 text-center font-mono text-[8.5px] text-muted-foreground/70">
                        {(page - 1) * pageSize + index + 1}
                      </td>
                      {table.columns.map((column) => {
                        const cell = formatCell(row[column.name]);
                        return (
                          <td key={column.id} className="max-w-[240px] border-b border-border px-2 py-1">
                            <span
                              className={cn("block truncate font-mono text-[10px]", cell.tone)}
                              title={cell.text}
                            >
                              {cell.text}
                            </span>
                          </td>
                        );
                      })}
                      <td className="border-b border-l border-border px-1 py-1 text-center">
                        <div className="flex items-center justify-center gap-0.5">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="size-5 text-muted-foreground hover:text-primary"
                            aria-label={fill(t.editRowAria, { pk: pk ? String(row[pk.name]) : String(index + 1) })}
                            disabled={!pk}
                            onClick={() => setEditTarget(row)}
                          >
                            <Pencil className="size-3" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="size-5 text-muted-foreground hover:text-danger"
                            aria-label={fill(t.deleteRowAria, { pk: pk ? String(row[pk.name]) : String(index + 1) })}
                            disabled={!pk}
                            onClick={() => setDeleteTarget(row)}
                          >
                            <Trash2 className="size-3" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5 border-t border-border px-2 py-1.5">
          <span className="font-mono text-[9px] text-muted-foreground">
            {total === 0 ? `0 ${t.rowsCount}` : `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} ${t.ofWord} ${total}`}
          </span>
          <div className="ml-auto flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-6"
              aria-label={t.previousPage}
              disabled={page <= 1}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              <ChevronLeft className="size-3.5" />
            </Button>
            <span className="min-w-12 text-center font-mono text-[9px] text-muted-foreground">
              {page} / {pageCount}
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-6"
              aria-label={t.nextPage}
              disabled={page >= pageCount}
              onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
            >
              <ChevronRight className="size-3.5" />
            </Button>
          </div>
        </div>
      </Panel>

      <DeleteRowDialog
        table={table}
        row={deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        onDeleted={() => setFetchTick((tick) => tick + 1)}
      />

      <input
        ref={rowsInputRef}
        type="file"
        accept=".csv,.json,text/csv,application/json"
        className="hidden"
        aria-label={t.importRows}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void handleRowsFile(file);
        }}
      />
      <input
        ref={dbInputRef}
        type="file"
        accept=".sqlite,.db,application/vnd.sqlite3,application/x-sqlite3"
        className="hidden"
        aria-label={t.importDb}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void handleDbFile(file);
        }}
      />

      <AddRowDialog
        table={table}
        row={editTarget}
        open={addOpen || Boolean(editTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setAddOpen(false);
            setEditTarget(null);
          }
        }}
        onInserted={() => setFetchTick((tick) => tick + 1)}
      />
    </>
  );
}
