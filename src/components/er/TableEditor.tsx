"use client";

import * as React from "react";
import {
  AlertTriangle,
  ChevronDown,
  KeyRound,
  Link2,
  Plus,
  Save,
  Table2,
  Trash2,
  Unlink,
  X,
} from "@/components/ui/icons";
import type {
  ColumnSchema,
  ColumnValidation,
  HashKind,
  ReferentialAction,
  SqlType,
  TableSchema,
  TransformKind,
} from "@/types/studio";
import { useStudioStore } from "@/store/useStudioStore";
import { primaryKeyOf, validateTableSchema } from "@/lib/db/schema-compiler";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { cn, makeId } from "@/lib/utils";
import { fill, UI_TEXT } from "@/lib/i18n";

const TYPES: SqlType[] = ["INTEGER", "TEXT", "REAL", "BOOLEAN", "DATETIME", "JSON", "BLOB"];
const TRANSFORMS: TransformKind[] = ["none", "trim", "lowercase", "uppercase", "slugify", "uuid", "now"];
const HASHES: HashKind[] = ["none", "sha256", "sha512", "pbkdf2"];
const ACTIONS: ReferentialAction[] = ["CASCADE", "RESTRICT", "SET NULL", "NO ACTION"];

function cloneTable(table: TableSchema): TableSchema {
  return structuredClone(table);
}

export function blankTable(seed = 0): TableSchema {
  return {
    id: makeId("tbl"),
    name: "new_table",
    position: { x: 140 + (seed % 4) * 44, y: 120 + (seed % 5) * 42 },
    ownerColumn: null,
    columns: [
      {
        id: makeId("col"),
        name: "id",
        type: "INTEGER",
        primaryKey: true,
        autoIncrement: true,
        notNull: true,
        unique: false,
        default: null,
        foreignKey: null,
        validation: {},
        transform: "none",
        hash: "none",
        hidden: false,
      },
      {
        id: makeId("col"),
        name: "name",
        type: "TEXT",
        primaryKey: false,
        autoIncrement: false,
        notNull: true,
        unique: false,
        default: null,
        foreignKey: null,
        validation: { required: true, minLength: 2 },
        transform: "trim",
        hash: "none",
        hidden: false,
      },
      {
        id: makeId("col"),
        name: "created_at",
        type: "DATETIME",
        primaryKey: false,
        autoIncrement: false,
        notNull: true,
        unique: false,
        default: null,
        foreignKey: null,
        validation: {},
        transform: "now",
        hash: "none",
        hidden: false,
      },
    ],
  };
}

function ToggleChip({
  active,
  onClick,
  children,
  title,
  disabled,
  tone = "primary",
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  title?: string;
  disabled?: boolean;
  tone?: "primary" | "warning" | "muted" | "danger";
}) {
  const activeClass =
    tone === "warning"
      ? "border-warning/40 bg-warning-soft text-warning-soft-foreground"
      : tone === "danger"
        ? "border-danger/40 bg-danger-soft text-danger-soft-foreground"
        : tone === "muted"
          ? "border-border-strong bg-secondary text-secondary-foreground"
          : "border-primary/30 bg-primary-soft text-primary-soft-foreground";
  return (
    <button
      type="button"
      title={title}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "focus-ring h-5 rounded border px-1.5 font-mono text-[8.5px] font-semibold uppercase tracking-[0.06em] transition-colors disabled:cursor-not-allowed disabled:opacity-40",
        active ? activeClass : "border-border bg-transparent text-muted-foreground hover:bg-secondary",
      )}
    >
      {children}
    </button>
  );
}

function MiniField({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("block min-w-0 space-y-1", className)}>
      <span className="block text-[8.5px] font-semibold uppercase tracking-[0.09em] text-muted-foreground">
        {label}
      </span>
      {children}
    </label>
  );
}

function EnumField({
  value,
  onCommit,
}: {
  value: string[] | undefined;
  onCommit: (value: string[] | undefined) => void;
}) {
  const [text, setText] = React.useState((value ?? []).join(", "));

  React.useEffect(() => {
    setText((value ?? []).join(", "));
  }, [value]);

  function commit() {
    const parts = text
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    onCommit(parts.length ? parts : undefined);
  }

  return (
    <Input
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          commit();
          (event.target as HTMLInputElement).blur();
        }
      }}
      placeholder="draft, published, archived"
      className="h-7 font-mono text-[10px]"
    />
  );
}

function ColumnCard({
  column,
  table,
  tables,
  canRemove,
  onPatch,
  onRemove,
}: {
  column: ColumnSchema;
  table: TableSchema;
  tables: TableSchema[];
  canRemove: boolean;
  onPatch: (patch: Partial<ColumnSchema>) => void;
  onRemove: () => void;
}) {
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].tableEditor;
  const parent = column.foreignKey
    ? tables.find((candidate) => candidate.name === column.foreignKey?.table) ?? null
    : null;

  function patchValidation(patch: Partial<ColumnValidation>) {
    onPatch({ validation: { ...column.validation, ...patch } });
  }

  function numberValue(raw: string): number | undefined {
    if (raw.trim() === "") return undefined;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : undefined;
  }

  function setPrimaryKey(next: boolean) {
    onPatch({ primaryKey: next, autoIncrement: next ? column.autoIncrement : false });
  }

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex items-center gap-1.5 px-2 py-1.5">
        <Input
          value={column.name}
          onChange={(event) => onPatch({ name: event.target.value })}
          aria-label="Column name"
          className="h-7 min-w-0 flex-1 font-mono text-[11px]"
        />
        <Select
          value={column.type}
          onValueChange={(value) =>
            onPatch({
              type: value as SqlType,
              autoIncrement: value === "INTEGER" ? column.autoIncrement : false,
            })
          }
        >
          <SelectTrigger className="h-7 w-[98px] shrink-0 px-2 font-mono text-[9.5px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TYPES.map((type) => (
              <SelectItem key={type} value={type} className="font-mono text-[11px]">
                {type}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={!canRemove}
          onClick={onRemove}
          aria-label={`Remove column ${column.name}`}
          className="shrink-0 text-muted-foreground hover:text-danger disabled:opacity-30"
        >
          <Trash2 />
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-1 px-2 pb-1.5">
        <ToggleChip active={column.primaryKey} onClick={() => setPrimaryKey(!column.primaryKey)} title="Primary key" tone="warning">
          PK
        </ToggleChip>
        <ToggleChip
          active={column.autoIncrement}
          onClick={() => onPatch({ autoIncrement: !column.autoIncrement })}
          disabled={!column.primaryKey || column.type !== "INTEGER"}
          title="INTEGER PRIMARY KEY AUTOINCREMENT"
        >
          AI
        </ToggleChip>
        <ToggleChip
          active={column.notNull}
          onClick={() => {
            const next = !column.notNull;
            onPatch({
              notNull: next,
              foreignKey:
                next && column.foreignKey?.onDelete === "SET NULL"
                  ? { ...column.foreignKey, onDelete: "RESTRICT" }
                  : column.foreignKey,
            });
          }}
          title="NOT NULL"
        >
          NN
        </ToggleChip>
        <ToggleChip active={column.unique} onClick={() => onPatch({ unique: !column.unique })} title="UNIQUE">
          UQ
        </ToggleChip>
        <ToggleChip
          active={column.hidden}
          onClick={() => onPatch({ hidden: !column.hidden })}
          title="Strip from API responses"
          tone="muted"
        >
          HIDE
        </ToggleChip>
        {column.foreignKey ? (
          <Badge variant="info" className="ml-auto gap-1 px-1.5 font-mono text-[8px]">
            <Link2 className="size-2.5" />
            {column.foreignKey.table}.{column.foreignKey.column}
          </Badge>
        ) : null}
      </div>

      <div className="flex items-center gap-1.5 border-t border-border/70 px-2 py-1.5">
        <span className="shrink-0 text-[8px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          default
        </span>
        <input
          value={column.default ?? ""}
          onChange={(event) => onPatch({ default: event.target.value.trim() === "" ? null : event.target.value })}
          placeholder="none — raw SQL literal supported"
          aria-label={`Default for ${column.name}`}
          className="h-6 min-w-0 flex-1 rounded border border-border bg-surface-sunken px-1.5 font-mono text-[9.5px] text-foreground outline-none placeholder:text-muted-foreground/50 focus:border-ring"
        />
      </div>

      <details className="group border-t border-border/70">
        <summary className="flex cursor-pointer select-none items-center gap-1.5 px-2 py-1.5 text-[9px] font-medium text-muted-foreground transition-colors hover:bg-surface-sunken/60 hover:text-foreground">
          <ChevronDown className="size-3 transition-transform group-open:rotate-180" />
          Validation, transform, hash &amp; foreign key
          {column.transform !== "none" ? <Badge variant="muted" className="ml-1 px-1 text-[8px]">{column.transform}</Badge> : null}
          {column.hash !== "none" ? <Badge variant="info" className="px-1 text-[8px]">{column.hash}</Badge> : null}
        </summary>

        <div className="space-y-3 border-t border-border/70 bg-surface-sunken/35 px-2 py-2.5">
          <div className="flex flex-wrap items-center gap-1">
            <ToggleChip active={Boolean(column.validation.required)} onClick={() => patchValidation({ required: !column.validation.required })}>
              Required
            </ToggleChip>
            <ToggleChip active={Boolean(column.validation.email)} onClick={() => patchValidation({ email: !column.validation.email })}>
              Email
            </ToggleChip>
            <ToggleChip active={Boolean(column.validation.url)} onClick={() => patchValidation({ url: !column.validation.url })}>
              URL
            </ToggleChip>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <MiniField label="min length">
              <Input
                type="number"
                value={column.validation.minLength ?? ""}
                onChange={(event) => patchValidation({ minLength: numberValue(event.target.value) })}
                className="h-7 font-mono text-[10px]"
                placeholder="—"
              />
            </MiniField>
            <MiniField label="max length">
              <Input
                type="number"
                value={column.validation.maxLength ?? ""}
                onChange={(event) => patchValidation({ maxLength: numberValue(event.target.value) })}
                className="h-7 font-mono text-[10px]"
                placeholder="—"
              />
            </MiniField>
            <MiniField label="min value">
              <Input
                type="number"
                value={column.validation.min ?? ""}
                onChange={(event) => patchValidation({ min: numberValue(event.target.value) })}
                className="h-7 font-mono text-[10px]"
                placeholder="—"
              />
            </MiniField>
            <MiniField label="max value">
              <Input
                type="number"
                value={column.validation.max ?? ""}
                onChange={(event) => patchValidation({ max: numberValue(event.target.value) })}
                className="h-7 font-mono text-[10px]"
                placeholder="—"
              />
            </MiniField>
          </div>

          <MiniField label="regex pattern">
            <Input
              value={column.validation.regex ?? ""}
              onChange={(event) => patchValidation({ regex: event.target.value || undefined })}
              placeholder="^[a-z0-9-]+$"
              className="h-7 font-mono text-[10px]"
            />
          </MiniField>

          <MiniField label="enum values (comma separated)">
            <EnumField
              key={column.id}
              value={column.validation.enumValues}
              onCommit={(value) => patchValidation({ enumValues: value })}
            />
          </MiniField>

          <div className="grid grid-cols-2 gap-2">
            <MiniField label="transform">
              <Select value={column.transform} onValueChange={(value) => onPatch({ transform: value as TransformKind })}>
                <SelectTrigger className="h-7 px-2 font-mono text-[9.5px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TRANSFORMS.map((transform) => (
                    <SelectItem key={transform} value={transform} className="font-mono text-[11px]">
                      {transform}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </MiniField>
            <MiniField label="hash on write">
              <Select value={column.hash} onValueChange={(value) => onPatch({ hash: value as HashKind })}>
                <SelectTrigger className="h-7 px-2 font-mono text-[9.5px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {HASHES.map((hash) => (
                    <SelectItem key={hash} value={hash} className="font-mono text-[11px]">
                      {hash}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </MiniField>
          </div>

          <div className="space-y-2 rounded-md border border-border bg-card p-2">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1 text-[8.5px] font-semibold uppercase tracking-[0.09em] text-muted-foreground">
                <Link2 className="size-2.5" />
                Foreign key
              </span>
              {column.foreignKey ? (
                <button
                  type="button"
                  onClick={() => onPatch({ foreignKey: null })}
                  className="focus-ring inline-flex items-center gap-1 rounded px-1 py-0.5 text-[8.5px] text-muted-foreground transition-colors hover:bg-danger-soft hover:text-danger"
                >
                  <Unlink className="size-2.5" />
                  unlink
                </button>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <MiniField label="references table">
                <Select
                  value={column.foreignKey?.table ?? "none"}
                  onValueChange={(value) => {
                    if (value === "none") {
                      onPatch({ foreignKey: null });
                      return;
                    }
                    const nextParent = tables.find((candidate) => candidate.name === value);
                    const pk = nextParent ? primaryKeyOf(nextParent) : null;
                    onPatch({
                      foreignKey: {
                        table: value,
                        column: pk?.name ?? nextParent?.columns[0]?.name ?? "id",
                        onDelete: column.foreignKey?.onDelete ?? "CASCADE",
                      },
                    });
                  }}
                >
                  <SelectTrigger className="h-7 px-2 font-mono text-[9.5px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none" className="font-mono text-[11px]">
                      none
                    </SelectItem>
                    {tables.map((candidate) => (
                      <SelectItem key={candidate.id} value={candidate.name} className="font-mono text-[11px]">
                        {candidate.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </MiniField>
              <MiniField label="parent column">
                <Select
                  value={column.foreignKey?.column ?? "none"}
                  disabled={!parent}
                  onValueChange={(value) => {
                    if (!column.foreignKey || !parent) return;
                    if (value === column.foreignKey.column) return;
                    onPatch({ foreignKey: { ...column.foreignKey, column: value } });
                  }}
                >
                  <SelectTrigger className="h-7 px-2 font-mono text-[9.5px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none" className="font-mono text-[11px]" disabled>
                      none
                    </SelectItem>
                    {(parent?.columns ?? []).map((candidate) => (
                      <SelectItem key={candidate.id} value={candidate.name} className="font-mono text-[11px]">
                        {candidate.name}
                        {candidate.primaryKey ? " · PK" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </MiniField>
            </div>
            {column.foreignKey ? (
              <MiniField label="on delete">
                <Select
                  value={column.foreignKey.onDelete}
                  onValueChange={(value) =>
                    onPatch({ foreignKey: { ...column.foreignKey!, onDelete: value as ReferentialAction } })
                  }
                >
                  <SelectTrigger className="h-7 px-2 font-mono text-[9.5px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ACTIONS.map((action) => (
                      <SelectItem
                        key={action}
                        value={action}
                        disabled={action === "SET NULL" && column.notNull}
                        className="font-mono text-[11px]"
                      >
                        {action}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </MiniField>
            ) : null}
            <p className="font-mono text-[8.5px] leading-relaxed text-muted-foreground">
              {table.name}.{column.name}
              {column.foreignKey ? ` → ${column.foreignKey.table}.${column.foreignKey.column}` : ` ${t.relationNone}`}
            </p>
          </div>
        </div>
      </details>
    </div>
  );
}

export function TableEditor({
  creating = false,
  onCreated,
  onCancelNew,
  onClose,
}: {
  creating?: boolean;
  onCreated?: () => void;
  onCancelNew?: () => void;
  onClose?: () => void;
}) {
  const tables = useStudioStore((state) => state.tables);
  const selectedTableId = useStudioStore((state) => state.selectedTableId);
  const selectedTable = tables.find((table) => table.id === selectedTableId) ?? null;
  const applyTableDraft = useStudioStore((state) => state.applyTableDraft);
  const dropTable = useStudioStore((state) => state.dropTable);
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].tableEditor;

  const [draft, setDraft] = React.useState<TableSchema | null>(() =>
    creating ? blankTable(tables.length) : selectedTable ? cloneTable(selectedTable) : null,
  );
  const [saving, setSaving] = React.useState(false);
  const [confirmDrop, setConfirmDrop] = React.useState(false);

  React.useEffect(() => {
    if (creating) {
      setDraft(blankTable(tables.length));
      setConfirmDrop(false);
      return;
    }
    setDraft(selectedTable ? cloneTable(selectedTable) : null);
    setConfirmDrop(false);
    // Only resync when the edited table identity changes; data mutations must
    // never clobber unsaved schema edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creating, selectedTable?.id]);

  if (!draft) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2.5 p-8 text-center">
        <div className="flex size-10 items-center justify-center rounded-lg border border-border bg-surface-sunken text-muted-foreground">
          <Table2 className="size-4" />
        </div>
        <p className="text-[12.5px] font-medium text-foreground">{t.noTableSelected}</p>
        <p className="max-w-[30ch] text-[11px] leading-relaxed text-muted-foreground">{t.noTableBody}</p>
      </div>
    );
  }

  const comparison = tables.map((table) =>
    !creating && table.id === selectedTable?.id ? draft : table,
  );
  const errors = validateTableSchema(draft, comparison);
  const dirty = creating || (selectedTable ? JSON.stringify(draft) !== JSON.stringify(selectedTable) : false);

  function patchTable(patch: Partial<TableSchema>) {
    setDraft((current) => (current ? { ...current, ...patch } : current));
  }

  function patchColumn(id: string, patch: Partial<ColumnSchema>) {
    setDraft((current) => {
      if (!current) return current;
      return {
        ...current,
        ownerColumn:
          patch.name !== undefined && current.ownerColumn === current.columns.find((c) => c.id === id)?.name
            ? patch.name
            : current.ownerColumn,
        columns: current.columns.map((column) => {
          if (column.id !== id) {
            if (patch.primaryKey === true) return { ...column, primaryKey: false, autoIncrement: false };
            return column;
          }
          return { ...column, ...patch };
        }),
      };
    });
  }

  function addColumn() {
    setDraft((current) => {
      if (!current) return current;
      const names = new Set(current.columns.map((column) => column.name));
      let index = current.columns.length + 1;
      while (names.has(`column_${index}`)) index += 1;
      return {
        ...current,
        columns: [
          ...current.columns,
          {
            id: makeId("col"),
            name: `column_${index}`,
            type: "TEXT",
            primaryKey: false,
            autoIncrement: false,
            notNull: false,
            unique: false,
            default: null,
            foreignKey: null,
            validation: {},
            transform: "none",
            hash: "none",
            hidden: false,
          },
        ],
      };
    });
  }

  async function save() {
    if (!draft || errors.length > 0) return;
    setSaving(true);
    const error = await applyTableDraft(creating ? null : selectedTable, draft);
    setSaving(false);
    if (!error) {
      if (creating) onCreated?.();
      else setDraft(cloneTable(draft));
    }
  }

  async function drop() {
    if (!selectedTable) return;
    const error = await dropTable(selectedTable.id);
    if (!error) setConfirmDrop(false);
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2.5">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary-soft-foreground">
          <Table2 className="size-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h2 className="truncate text-[12.5px] font-semibold text-foreground">
              {creating ? t.newTable : draft.name}
            </h2>
            {dirty ? (
              <Badge variant="warning" className="px-1.5 text-[8.5px]">
                {t.unsaved}
              </Badge>
            ) : (
              <Badge variant="muted" className="px-1.5 text-[8.5px]">
                {t.synced}
              </Badge>
            )}
          </div>
          <p className="truncate font-mono text-[9px] text-muted-foreground">
            {creating ? t.draftNote : `${draft.columns.length} columns · ${draft.ownerColumn ? `owner ${draft.ownerColumn}` : "no owner"}`}
          </p>
        </div>
        {creating || onClose ? (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={creating ? onCancelNew : onClose}
            aria-label={creating ? t.cancelNew : t.closeEditor}
            title={creating ? t.cancelNew : t.closeEditor}
            className="size-8 shrink-0 border border-border bg-secondary/70 text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <X className="size-4" />
          </Button>
        ) : null}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="space-y-4 p-3">
          <section className="space-y-2">
            <MiniField label="table name">
              <Input
                value={draft.name}
                onChange={(event) => patchTable({ name: event.target.value })}
                className="h-8 font-mono text-[11.5px]"
                aria-label="Table name"
              />
            </MiniField>
            <MiniField label="ownership column · used by OWN_ONLY RBAC">
              <Select
                value={draft.ownerColumn ?? "none"}
                onValueChange={(value) => patchTable({ ownerColumn: value === "none" ? null : value })}
              >
                <SelectTrigger className="h-8 px-2 font-mono text-[10px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none" className="font-mono text-[11px]">
                    none
                  </SelectItem>
                  {draft.columns.map((column) => (
                    <SelectItem key={column.id} value={column.name} className="font-mono text-[11px]">
                      {column.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </MiniField>
            <p className="flex items-start gap-1.5 rounded-md border border-border bg-surface-sunken/50 px-2 py-1.5 text-[9px] leading-relaxed text-muted-foreground">
              <KeyRound className="mt-0.5 size-2.5 shrink-0" />
              {t.rebuildNote}
            </p>
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                Columns · {draft.columns.length}
              </span>
              <Button variant="outline" size="sm" className="h-6 gap-1 px-1.5 text-[9.5px]" onClick={addColumn}>
                <Plus className="size-3" />
                Add column
              </Button>
            </div>

            <div className="space-y-2">
              {draft.columns.map((column) => (
                <ColumnCard
                  key={column.id}
                  column={column}
                  table={draft}
                  tables={tables}
                  canRemove={draft.columns.length > 1}
                  onPatch={(patch) => patchColumn(column.id, patch)}
                  onRemove={() =>
                    setDraft((current) =>
                      current
                        ? {
                            ...current,
                            ownerColumn: current.ownerColumn === column.name ? null : current.ownerColumn,
                            columns: current.columns.filter((candidate) => candidate.id !== column.id),
                          }
                        : current,
                    )
                  }
                />
              ))}
            </div>
          </section>

          {errors.length > 0 ? (
            <div className="rounded-md border border-warning/40 bg-warning-soft/40 px-2.5 py-2">
              <p className="flex items-center gap-1.5 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-warning-soft-foreground">
                <AlertTriangle className="size-3" />
                {t.fixBefore}
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[10px] leading-relaxed text-warning-soft-foreground/90">
                {errors.slice(0, 4).map((error) => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {!creating && selectedTable ? (
            <section className="space-y-2 border-t border-border pt-3">
              <span className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                Danger zone
              </span>
              {confirmDrop ? (
                <div className="flex items-center gap-2 rounded-md border border-danger/30 bg-danger-soft/30 px-2 py-2">
                  <AlertTriangle className="size-3.5 shrink-0 text-danger" />
                  <p className="min-w-0 flex-1 text-[9.5px] leading-relaxed text-foreground">
                    {fill(t.dropConfirm, { table: selectedTable.name })}
                  </p>
                  <Button variant="destructive" size="sm" className="h-6 px-2 text-[9.5px]" onClick={() => void drop()}>
                    {t.dropBtn}
                  </Button>
                  <Button variant="ghost" size="sm" className="h-6 px-1.5 text-[9.5px]" onClick={() => setConfirmDrop(false)}>
                    No
                  </Button>
                </div>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 w-full gap-1.5 text-[9.5px] text-danger"
                  onClick={() => setConfirmDrop(true)}
                >
                  <Trash2 className="size-3" />
                  {t.dropTableBtn}
                </Button>
              )}
            </section>
          ) : null}
        </div>
      </div>

      <footer className="flex shrink-0 items-center gap-2 border-t border-border bg-surface-sunken/40 px-3 py-2">
        <Button
          variant="ghost"
          size="sm"
          disabled={!dirty || saving}
          onClick={() => {
            if (creating) onCancelNew?.();
            else setDraft(selectedTable ? cloneTable(selectedTable) : null);
          }}
        >
          {creating ? UI_TEXT[language].common.cancel : "Reset"}
        </Button>
        <div className="ml-auto flex items-center gap-2">
          <span className="hidden font-mono text-[9px] text-muted-foreground sm:inline">
            {dirty ? t.unsavedChanges : t.noChanges}
          </span>
          <Button size="sm" disabled={!dirty || saving || errors.length > 0} onClick={() => void save()}>
            <Save />
            {saving ? t.migrating : creating ? t.createTable : t.applyMigration}
          </Button>
        </div>
      </footer>
    </div>
  );
}
