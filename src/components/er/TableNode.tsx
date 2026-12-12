"use client";

import * as React from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { EyeOff, KeyRound, Link2, Table2 } from "@/components/ui/icons";
import type { TableSchema } from "@/types/studio";
import { cn } from "@/lib/utils";

export interface TableNodeData extends Record<string, unknown> {
  table: TableSchema;
  rowCount: number;
}

export type TableFlowNode = Node<TableNodeData, "table">;

function TypeChip({ type }: { type: string }) {
  return (
    <span className="shrink-0 font-mono text-[8.5px] uppercase tracking-[0.04em] text-muted-foreground/80">
      {type}
    </span>
  );
}

export const TableNode = React.memo(function TableNode({ data, selected }: NodeProps<TableFlowNode>) {
  const { table, rowCount } = data;
  const hasOwner = Boolean(table.ownerColumn);

  return (
    <div
      className={cn(
        "w-[252px] overflow-hidden rounded-lg border bg-card text-card-foreground shadow-[0_2px_4px_rgba(10,20,16,0.05)] transition-[border-color,box-shadow]",
        selected
          ? "border-primary/70 shadow-[0_0_0_1px_var(--primary),0_10px_30px_-12px_rgba(58,143,110,0.45)]"
          : "border-border hover:border-border-strong",
      )}
    >
      <Handle
        type="target"
        position={Position.Left}
        id="in"
        className="!left-[-5px] !size-2.5 !border-2 !border-card !bg-primary/60 hover:!bg-primary"
      />
      <Handle
        type="source"
        position={Position.Right}
        id="out"
        className="!right-[-5px] !size-2.5 !border-2 !border-card !bg-primary hover:!bg-primary"
      />

      <header className="flex items-center gap-2 border-b border-border bg-surface-sunken/70 px-2.5 py-1.5">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-[4px] bg-primary-soft text-primary-soft-foreground">
          <Table2 className="size-3" />
        </span>
        <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] font-semibold text-foreground">
          {table.name}
        </span>
        <span className="shrink-0 rounded-full bg-card px-1.5 py-px font-mono text-[8.5px] tabular text-muted-foreground ring-1 ring-border">
          {rowCount}
        </span>
      </header>

      {hasOwner ? (
        <div className="flex items-center gap-1 border-b border-border/70 bg-warning-soft/30 px-2.5 py-0.5 text-[8px] font-medium uppercase tracking-[0.08em] text-warning-soft-foreground">
          <KeyRound className="size-2.5" />
          owner: {table.ownerColumn}
        </div>
      ) : null}

      <ul className="py-1">
        {table.columns.map((column) => {
          const foreign = Boolean(column.foreignKey);
          return (
            <li
              key={column.id}
              className={cn(
                "group flex h-[22px] items-center gap-1.5 px-2.5",
                column.hidden && "opacity-55",
              )}
            >
              <span className="flex w-7 shrink-0 items-center gap-0.5">
                {column.primaryKey ? (
                  <span
                    title="Primary key"
                    className="flex size-3.5 items-center justify-center rounded-[3px] bg-warning-soft font-mono text-[7px] font-bold text-warning-soft-foreground"
                  >
                    PK
                  </span>
                ) : null}
                {foreign ? (
                  <span
                    title={`FK → ${column.foreignKey?.table}.${column.foreignKey?.column} (${column.foreignKey?.onDelete})`}
                    className="flex size-3.5 items-center justify-center rounded-[3px] bg-info-soft text-info-soft-foreground"
                  >
                    <Link2 className="size-2.5" />
                  </span>
                ) : null}
                {!column.primaryKey && !foreign ? (
                  <span className="size-3.5 rounded-[3px] bg-border/40" />
                ) : null}
              </span>
              <span
                className={cn(
                  "min-w-0 flex-1 truncate font-mono text-[10px] leading-none",
                  column.primaryKey ? "font-semibold text-foreground" : "text-foreground/85",
                )}
              >
                {column.name}
              </span>
              {column.hidden ? <EyeOff className="size-2.5 shrink-0 text-muted-foreground/70" /> : null}
              {!column.notNull ? (
                <span className="shrink-0 font-mono text-[8px] text-muted-foreground/50">null</span>
              ) : null}
              <TypeChip type={column.type} />
            </li>
          );
        })}
      </ul>
      <footer className="flex items-center justify-between border-t border-border bg-surface-sunken/40 px-2.5 py-1 text-[8px] text-muted-foreground">
        <span className="font-mono">{table.columns.length} columns</span>
        <span className="truncate font-mono">
          {table.columns.filter((column) => column.foreignKey).length} FK
          {hasOwner ? " · ownable" : ""}
        </span>
      </footer>
    </div>
  );
});
