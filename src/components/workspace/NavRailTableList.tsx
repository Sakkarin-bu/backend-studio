"use client";

import * as React from "react";
import { Search, Table2 } from "@/components/ui/icons";
import { useStudioStore } from "@/store/useStudioStore";
import { cn } from "@/lib/utils";

export function NavRailTableList() {
  const tables = useStudioStore((state) => state.tables);
  const rowCounts = useStudioStore((state) => state.rowCounts);
  const selectedTableId = useStudioStore((state) => state.selectedTableId);
  const setSelectedTableId = useStudioStore((state) => state.setSelectedTableId);
  const setView = useStudioStore((state) => state.setView);
  const [query, setQuery] = React.useState("");

  const filtered = tables.filter((table) =>
    query.trim() ? table.name.toLowerCase().includes(query.trim().toLowerCase()) : true,
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative px-2 pb-1.5">
        <Search className="pointer-events-none absolute left-4 top-1/2 size-3 -translate-y-1/2 text-muted-foreground" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter tables"
          aria-label="Filter tables"
          className="h-7 w-full rounded-md border border-border bg-card pl-7 pr-2 text-[11px] text-foreground outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-ring"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {filtered.map((table) => {
          const selected = table.id === selectedTableId;
          return (
            <button
              key={table.id}
              type="button"
              onClick={() => {
                setSelectedTableId(table.id);
                setView("er");
              }}
              className={cn(
                "group flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors",
                selected ? "bg-card text-foreground ring-1 ring-border" : "text-muted-foreground hover:bg-card/70 hover:text-foreground",
              )}
            >
              <Table2
                className={cn(
                  "size-3.5 shrink-0",
                  selected ? "text-primary" : "text-muted-foreground/70",
                )}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-[11px] font-medium leading-4">
                  {table.name}
                </span>
                <span className="block truncate text-[9px] leading-3 text-muted-foreground">
                  {table.columns.length} cols
                  {table.ownerColumn ? ` · owner ${table.ownerColumn}` : ""}
                </span>
              </span>
              <span className="shrink-0 rounded-full bg-surface-sunken px-1.5 py-px font-mono text-[9px] tabular text-muted-foreground ring-1 ring-border/60">
                {rowCounts[table.name] ?? 0}
              </span>
            </button>
          );
        })}
        {filtered.length === 0 ? (
          <p className="px-2 py-4 text-center text-[10.5px] text-muted-foreground">No tables match.</p>
        ) : null}
      </div>
    </div>
  );
}
