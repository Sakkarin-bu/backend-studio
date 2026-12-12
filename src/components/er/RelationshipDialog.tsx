"use client";

import * as React from "react";
import { ArrowRight, Link2 } from "@/components/ui/icons";
import type { ReferentialAction } from "@/types/studio";
import { useStudioStore } from "@/store/useStudioStore";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { primaryKeyOf } from "@/lib/db/schema-compiler";

const ACTIONS: ReferentialAction[] = ["CASCADE", "RESTRICT", "SET NULL", "NO ACTION"];

export interface RelationshipDraft {
  childTableId: string;
  parentTableName: string;
}

export function RelationshipDialog({
  draft,
  onOpenChange,
}: {
  draft: RelationshipDraft | null;
  onOpenChange: (open: boolean) => void;
}) {
  const tables = useStudioStore((state) => state.tables);
  const addRelationship = useStudioStore((state) => state.addRelationship);

  const child = tables.find((table) => table.id === draft?.childTableId) ?? null;
  const parent = tables.find((table) => table.name === draft?.parentTableName) ?? null;

  const [childColumnId, setChildColumnId] = React.useState("");
  const [parentColumn, setParentColumn] = React.useState("");
  const [onDelete, setOnDelete] = React.useState<ReferentialAction>("CASCADE");
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!draft || !child || !parent) return;
    const existing = child.columns.find((column) => column.foreignKey?.table === parent.name);
    const parentPk = primaryKeyOf(parent);
    const candidate =
      existing ??
      child.columns.find((column) => !column.primaryKey && column.type === "INTEGER") ??
      child.columns.find((column) => !column.primaryKey) ??
      child.columns[0];
    setChildColumnId(candidate?.id ?? "");
    setParentColumn(existing?.foreignKey?.column ?? parentPk?.name ?? parent.columns[0]?.name ?? "");
    setOnDelete(existing?.foreignKey?.onDelete ?? "CASCADE");
  }, [draft, child, parent]);

  if (!draft || !child || !parent) return null;

  const childColumn = child.columns.find((column) => column.id === childColumnId) ?? null;
  const parentColumns = parent.columns;
  const setNullInvalid = Boolean(childColumn?.notNull) && onDelete === "SET NULL";

  async function submit() {
    if (!child || !parent || !childColumn) return;
    setBusy(true);
    const error = await addRelationship(child.id, childColumn.id, parent.name, parentColumn, onDelete);
    setBusy(false);
    if (!error) onOpenChange(false);
  }

  return (
    <Dialog open={Boolean(draft)} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Link2 className="size-4 text-primary" />
            Create relationship
          </DialogTitle>
          <DialogDescription>
            Adds a real SQLite FOREIGN KEY. The migration rebuilds {child.name} and keeps existing
            rows by column identity.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 px-5 py-4">
          <div className="flex items-center gap-2 rounded-lg border border-border bg-surface-sunken/50 px-3 py-2.5 font-mono text-[11px]">
            <Badge variant="info">{child.name}</Badge>
            <span className="text-muted-foreground">→</span>
            <Badge variant="warning">{parent.name}</Badge>
            <ArrowRight className="ml-auto size-3.5 text-muted-foreground" />
            <span className="text-[10px] text-muted-foreground">{onDelete}</span>
          </div>

          <div className="space-y-1.5">
            <label className="text-[9.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
              Child column · {child.name}
            </label>
            <Select value={childColumnId} onValueChange={setChildColumnId}>
              <SelectTrigger>
                <SelectValue placeholder="Choose column" />
              </SelectTrigger>
              <SelectContent>
                {child.columns.map((column) => (
                  <SelectItem key={column.id} value={column.id}>
                    <span className="font-mono">{column.name}</span>
                    <span className="ml-2 text-[10px] text-muted-foreground">{column.type}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <label className="text-[9.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
              Parent column · {parent.name}
            </label>
            <Select value={parentColumn} onValueChange={setParentColumn}>
              <SelectTrigger>
                <SelectValue placeholder="Choose column" />
              </SelectTrigger>
              <SelectContent>
                {parentColumns.map((column) => (
                  <SelectItem key={column.id} value={column.name}>
                    <span className="font-mono">{column.name}</span>
                    {column.primaryKey ? (
                      <span className="ml-2 text-[10px] text-warning">PK</span>
                    ) : null}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <label className="text-[9.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
              On delete
            </label>
            <Select value={onDelete} onValueChange={(value) => setOnDelete(value as ReferentialAction)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ACTIONS.map((action) => (
                  <SelectItem key={action} value={action} disabled={action === "SET NULL" && Boolean(childColumn?.notNull)}>
                    {action}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {setNullInvalid ? (
            <p className="rounded-md border border-warning/40 bg-warning-soft/50 px-3 py-2 text-[10.5px] leading-relaxed text-warning-soft-foreground">
              SET NULL requires {child.name}.{childColumn?.name} to be nullable. Toggle NOT NULL off
              in the column editor first.
            </p>
          ) : (
            <p className="rounded-md border border-border bg-surface-sunken/50 px-3 py-2 text-[10.5px] leading-relaxed text-muted-foreground">
              {onDelete === "CASCADE"
                ? `Deleting a ${parent.name} row will cascade-delete matching ${child.name} rows.`
                : onDelete === "RESTRICT"
                  ? `Deleting a referenced ${parent.name} row will be blocked by SQLite.`
                  : onDelete === "SET NULL"
                    ? `Deleting a ${parent.name} row will null out ${child.name}.${childColumn?.name}.`
                    : `No automatic action; foreign key checks still apply.`}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button size="sm" disabled={!childColumn || !parentColumn || setNullInvalid || busy} onClick={() => void submit()}>
            <Link2 />
            {busy ? "Migrating…" : "Add foreign key"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
