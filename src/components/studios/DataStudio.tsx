"use client";

import * as React from "react";
import { Database, Eraser, Loader2, Rows3, TerminalSquare } from "@/components/ui/icons";
import { useStudioStore } from "@/store/useStudioStore";
import { formatBytes, formatRelativeTime } from "@/lib/utils";
import { StudioHeader } from "@/components/common/StudioHeader";
import { SplitPane } from "@/components/common/SplitPane";
import { DataGrid } from "@/components/data/DataGrid";
import { SqlConsole } from "@/components/data/SqlConsole";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";
import { fill, UI_TEXT } from "@/lib/i18n";

export function DataStudio() {
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language];
  const tables = useStudioStore((state) => state.tables);
  const selectedTableId = useStudioStore((state) => state.selectedTableId);
  const setSelectedTableId = useStudioStore((state) => state.setSelectedTableId);
  const rowCounts = useStudioStore((state) => state.rowCounts);
  const dbSize = useStudioStore((state) => state.dbSize);
  const lastSavedAt = useStudioStore((state) => state.lastSavedAt);

  const [compact, setCompact] = React.useState(false);
  const [mobileTab, setMobileTab] = React.useState<"rows" | "sql">("rows");
  const [clearOpen, setClearOpen] = React.useState(false);

  React.useEffect(() => {
    const query = window.matchMedia("(max-width: 1023px)");
    const apply = () => setCompact(query.matches);
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);

  const table = tables.find((candidate) => candidate.id === selectedTableId) ?? tables[0] ?? null;
  const totalRows = Object.values(rowCounts).reduce((sum, count) => sum + count, 0);

  const selector = (
    <Select
      value={table?.id ?? "none"}
      onValueChange={(value) => setSelectedTableId(value === "none" ? null : value)}
    >
      <SelectTrigger
        className="h-8 w-[176px] font-mono text-[10px] sm:w-[208px]"
        aria-label="Select table"
      >
        <Database className="size-3.5 text-muted-foreground" />
        <SelectValue placeholder="Select table" />
      </SelectTrigger>
      <SelectContent>
        {tables.length === 0 ? (
          <SelectItem value="none" className="font-mono text-[11px]">
            no tables
          </SelectItem>
        ) : (
          tables.map((item) => (
            <SelectItem key={item.id} value={item.id} className="font-mono text-[11px]">
              {item.name} · {rowCounts[item.name] ?? 0}
            </SelectItem>
          ))
        )}
      </SelectContent>
    </Select>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <StudioHeader
        icon={<Database />}
        title={t.studios.data.title}
        description={t.studios.data.desc}
        meta={
          <div className="hidden items-center gap-1.5 lg:flex">
            <Badge variant="muted" className="font-mono">
              <Rows3 className="size-3" />
              {totalRows} {t.grid.rowsCount}
            </Badge>
            <Badge variant="muted" className="font-mono">
              {formatBytes(dbSize)}
            </Badge>
            <Badge variant={lastSavedAt ? "success" : "warning"} className="font-mono">
              {lastSavedAt ? `saved ${formatRelativeTime(lastSavedAt)}` : "unsaved"}
            </Badge>
          </div>
        }
        actions={
          <>
            {selector}
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 text-danger hover:text-danger"
              onClick={() => setClearOpen(true)}
              title="Delete every row from every table (schema, routes, and policies are kept)"
            >
              <Eraser className="size-3.5" />
              {t.studios.data.clearData}
            </Button>
          </>
        }
      />

      {compact ? (
        <div className="flex min-h-0 flex-1 flex-col p-2">
          <div className="mb-2 grid shrink-0 grid-cols-2 gap-1 rounded-md border border-border bg-surface-sunken p-0.5">
            {[
              { id: "rows" as const, label: t.studios.data.rowsTab, icon: Rows3 },
              { id: "sql" as const, label: t.studios.data.sqlTab, icon: TerminalSquare },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMobileTab(tab.id)}
                className={cn(
                  "focus-ring flex h-7 items-center justify-center gap-1.5 rounded font-mono text-[10px] transition-colors",
                  mobileTab === tab.id
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <tab.icon className="size-3" />
                {tab.label}
              </button>
            ))}
          </div>
          {/* Both panes stay mounted on mobile so typed SQL and grid paging
              survive switching between the Rows and SQL sub-tabs. */}
          <div className={mobileTab === "rows" ? "flex min-h-0 flex-1 flex-col" : "hidden"} aria-hidden={mobileTab !== "rows"}>
            <DataGrid key={table?.id ?? "none"} table={table} />
          </div>
          <div className={mobileTab === "sql" ? "flex min-h-0 flex-1 flex-col" : "hidden"} aria-hidden={mobileTab !== "sql"}>
            <SqlConsole table={table} />
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col p-2">
          <SplitPane
            direction="vertical"
            initial={55}
            min={28}
            max={80}
            dividerLabel="Resize data grid and SQL console"
            first={<DataGrid key={table?.id ?? "none"} table={table} />}
            second={<SqlConsole table={table} />}
          />
        </div>
      )}

      <ClearDataDialog open={clearOpen} onOpenChange={setClearOpen} />
    </div>
  );
}

/**
 * Two destructive levels:
 * 1. Clear rows only — every row from every table; schema/routes/policies stay.
 * 2. Clear everything — also drops all tables (starter tables included),
 *    routes, and policies, leaving a blank workspace.
 * Actors are kept either way. The starter example is never destroyed:
 * Snapshots & reset restores the exact first-open workspace.
 */
function ClearDataDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].dataStudio;
  const tables = useStudioStore((state) => state.tables);
  const routes = useStudioStore((state) => state.routes);
  const policies = useStudioStore((state) => state.policies);
  const rowCounts = useStudioStore((state) => state.rowCounts);
  const clearAllData = useStudioStore((state) => state.clearAllData);
  const clearEverything = useStudioStore((state) => state.clearEverything);

  const [busy, setBusy] = React.useState<"rows" | "everything" | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const total = tables.reduce((sum, table) => sum + (rowCounts[table.name] ?? 0), 0);
  const policyRules = Object.keys(policies).length;
  const nothingToClear = tables.length === 0 && routes.length === 0 && policyRules === 0;

  React.useEffect(() => {
    if (open) {
      setError(null);
      setBusy(null);
    }
  }, [open]);

  async function confirmRows() {
    setBusy("rows");
    setError(null);
    const result = await clearAllData();
    setBusy(null);
    if (result) {
      setError(result);
      return;
    }
    onOpenChange(false);
    toast(t.rowsClearedTitle, {
      description: t.rowsClearedBody,
      variant: "success",
    });
  }

  async function confirmEverything() {
    setBusy("everything");
    setError(null);
    const result = await clearEverything();
    setBusy(null);
    if (result) {
      setError(result);
      return;
    }
    onOpenChange(false);
    toast(t.workspaceClearedTitle, {
      description: t.workspaceClearedBody,
      variant: "success",
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Eraser className="size-4 text-danger" />
            {t.clearDialogTitle}
          </DialogTitle>
          <DialogDescription>{t.clearDialogDesc}</DialogDescription>
        </DialogHeader>

        <div className="space-y-2.5 px-5 py-4">
          <div className="max-h-44 space-y-1 overflow-y-auto rounded border border-border bg-surface-sunken/50 p-2.5">
            {tables.map((table) => {
              const count = rowCounts[table.name] ?? 0;
              return (
                <div key={table.id} className="flex items-center gap-2 font-mono text-[10px]">
                  <span className="truncate text-foreground">{table.name}</span>
                  <span className={cn("ml-auto tabular", count > 0 ? "text-danger" : "text-muted-foreground/60")}>
                    {count} {UI_TEXT[language].grid.rowsCount}
                  </span>
                </div>
              );
            })}
            {tables.length === 0 ? (
              <p className="py-2 text-center text-[10px] text-muted-foreground">{t.noTables}</p>
            ) : null}
          </div>

          <div className="space-y-1.5 rounded border border-border p-2.5">
            <p className="flex items-center justify-between gap-2 text-[10.5px]">
              <span className="font-medium text-foreground">{t.rowsOnlyTitle}</span>
              <Button
                variant="outline"
                size="sm"
                className="h-6 gap-1 px-2 text-[9.5px] text-danger hover:text-danger"
                onClick={() => void confirmRows()}
                disabled={busy !== null || total === 0}
              >
                {busy === "rows" ? <Loader2 className="animate-spin" /> : <Eraser className="size-3" />}
                {fill(t.rowsOnlyButton, { n: total.toLocaleString() })}
              </Button>
            </p>
            <p className="text-[9.5px] leading-relaxed text-muted-foreground">
              {fill(t.rowsOnlyBody, { routes: routes.length, rules: policyRules })}
            </p>
          </div>

          <div className="space-y-1.5 rounded border border-danger/35 bg-danger-soft/30 p-2.5">
            <p className="flex items-center justify-between gap-2 text-[10.5px]">
              <span className="font-medium text-danger-soft-foreground">{t.everythingTitle}</span>
              <Button
                variant="destructive"
                size="sm"
                className="h-6 gap-1 px-2 text-[9.5px]"
                onClick={() => void confirmEverything()}
                disabled={busy !== null || nothingToClear}
              >
                {busy === "everything" ? <Loader2 className="animate-spin" /> : <Eraser className="size-3" />}
                {t.everythingButton}
              </Button>
            </p>
            <p className="text-[9.5px] leading-relaxed text-muted-foreground">{t.everythingBody}</p>
          </div>

          {error ? (
            <p className="rounded border border-danger/30 bg-danger-soft/45 px-2.5 py-2 font-mono text-[9.5px] leading-relaxed text-danger-soft-foreground">
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            {UI_TEXT[language].common.cancel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
