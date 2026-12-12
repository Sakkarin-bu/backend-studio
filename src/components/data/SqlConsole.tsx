"use client";

import * as React from "react";
import {
  CheckCircle2,
  CircleAlert,
  Clock3,
  Database,
  Eraser,
  History,
  Loader2,
  Play,
  TerminalSquare,
} from "@/components/ui/icons";
import type { QueryResult, TableSchema } from "@/types/studio";
import { useStudioStore } from "@/store/useStudioStore";
import { quoteIdent } from "@/lib/utils";
import { CodeEditor } from "@/components/common/CodeEditor";
import { Panel, PanelHeader } from "@/components/common/Panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { UI_TEXT } from "@/lib/i18n";

function defaultQuery(table: TableSchema | null): string {
  if (!table) return "SELECT name, type FROM sqlite_master ORDER BY type, name;";
  return `SELECT * FROM ${quoteIdent(table.name)} ORDER BY ${
    table.columns.find((column) => column.primaryKey)?.name ?? table.columns[0]?.name ?? "rowid"
  } DESC\nLIMIT 25;`;
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  if (value instanceof Uint8Array) return `<blob ${value.byteLength}b>`;
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function quickQueries(table: TableSchema | null) {
  const base: { label: string; sql: string }[] = [
    { label: "tables", sql: "SELECT name, sql FROM sqlite_master WHERE type = 'table' ORDER BY name;" },
    { label: "foreign_keys", sql: "PRAGMA foreign_key_list('orders');" },
    { label: "indexes", sql: "SELECT name, tbl_name FROM sqlite_master WHERE type = 'index' ORDER BY tbl_name;" },
    { label: "integrity", sql: "PRAGMA foreign_key_check;" },
  ];
  if (!table) return base;
  const pk = table.columns.find((column) => column.primaryKey)?.name ?? table.columns[0]?.name ?? "rowid";
  return [
    { label: "select", sql: defaultQuery(table) },
    {
      label: "count",
      sql: `SELECT COUNT(*) AS rows FROM ${quoteIdent(table.name)};`,
    },
    {
      label: "delete demo",
      sql: `DELETE FROM ${quoteIdent(table.name)} WHERE ${quoteIdent(pk)} = -1;`,
    },
    ...base,
  ];
}

export function SqlConsole({ table }: { table: TableSchema | null }) {
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].sql;
  const runSql = useStudioStore((state) => state.runSql);
  const [sql, setSql] = React.useState(() => defaultQuery(table));
  const [result, setResult] = React.useState<QueryResult | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [running, setRunning] = React.useState(false);
  const [history, setHistory] = React.useState<string[]>([]);
  const runningRef = React.useRef(false);

  React.useEffect(() => {
    // A schema sync mid-run can change the selected table (e.g. a fresh
    // CREATE TABLE becomes selected); never wipe the in-flight result.
    if (runningRef.current) return;
    setSql(defaultQuery(table));
    setResult(null);
    setError(null);
  }, [table?.id]);

  const execute = React.useCallback(async () => {
    if (!sql.trim()) return;
    runningRef.current = true;
    setRunning(true);
    setError(null);
    const outcome = await runSql(sql);
    setRunning(false);
    runningRef.current = false;
    if (outcome.error) {
      setError(outcome.error);
      setResult(null);
    } else if (outcome.result) {
      setResult(outcome.result);
      setError(null);
      setHistory((current) => [sql.trim(), ...current.filter((item) => item !== sql.trim())].slice(0, 6));
    }
  }, [runSql, sql]);

  const secondary = quickQueries(table).slice(1);

  return (
    <Panel className="h-full min-h-0">
      <PanelHeader
        icon={<TerminalSquare />}
        title={t.title}
        description={t.desc}
        actions={
          <div className="flex items-center gap-1">
            {result ? (
              <Badge variant="success" className="gap-1 font-mono">
                <CheckCircle2 className="size-2.5" />
                {result.durationMs}ms
              </Badge>
            ) : null}
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-6 text-muted-foreground"
              aria-label={t.clear}
              onClick={() => {
                setSql("");
                setResult(null);
                setError(null);
              }}
            >
              <Eraser className="size-3" />
            </Button>
          </div>
        }
      />

      <div className="shrink-0 border-b border-border p-2">
        {/* Editor viewport: minimum 140px, scales with viewport height,
            capped at 340px — longer SQL scrolls inside this box. */}
        <div
          className="h-[clamp(140px,36dvh,340px)] overflow-auto rounded-md border border-border bg-surface-sunken/60"
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              void execute();
            }
          }}
        >
          <CodeEditor
            value={sql}
            onChange={setSql}
            language="sql"
            height="auto"
            minHeight="0px"
            className="rounded-none border-0 bg-transparent"
            ariaLabel="SQL query"
          />
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          <Button size="sm" className="h-7 gap-1.5 px-2.5 text-[10px]" disabled={running || !sql.trim()} onClick={() => void execute()}>
            {running ? <Loader2 className="animate-spin" /> : <Play />}
            {running ? "Running" : t.run}
          </Button>
          <span className="hidden font-mono text-[8.5px] text-muted-foreground sm:inline">⌘/Ctrl + Enter</span>
          <span className="mx-1 hidden h-3.5 w-px bg-border sm:block" />
          {secondary.slice(0, 3).map((query) => (
            <button
              key={query.label}
              type="button"
              onClick={() => {
                setSql(query.sql);
                setError(null);
              }}
              className="focus-ring rounded border border-border bg-surface-sunken px-1.5 py-0.5 font-mono text-[8.5px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              {query.label}
            </button>
          ))}
          <span className="ml-auto flex items-center gap-1 font-mono text-[8.5px] text-muted-foreground">
            <span className={cn("size-1.5 rounded-full", error ? "bg-danger" : "bg-success")} />
            {error ? t.error : result ? t.ok : t.ready}
          </span>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto bg-surface-sunken/25">
        {error ? (
          <div className="m-2 flex items-start gap-2 rounded border border-danger/30 bg-danger-soft/40 px-2.5 py-2">
            <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-danger" />
            <p className="break-words font-mono text-[9.5px] leading-relaxed text-danger-soft-foreground">
              {error}
            </p>
          </div>
        ) : !result ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 py-8 text-center">
            <div className="flex size-9 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground">
              <Database className="size-4" />
            </div>
            <p className="text-[11px] font-medium text-foreground">{t.runStatementTitle}</p>
            <p className="max-w-[36ch] text-[9.5px] leading-relaxed text-muted-foreground">{t.runStatementBody}</p>
          </div>
        ) : result.columns.length === 0 ? (
          <div className="p-3">
            <p className="flex items-center gap-1.5 text-[10.5px] text-muted-foreground">
              <CheckCircle2 className="size-3.5 text-success" />
              {t.statementExecuted}
            </p>
            <dl className="mt-2 grid grid-cols-2 gap-1.5 font-mono text-[9.5px]">
              <dt className="text-muted-foreground">changes</dt>
              <dd>{result.changes}</dd>
              <dt className="text-muted-foreground">last insert id</dt>
              <dd>{result.lastInsertRowid}</dd>
              <dt className="text-muted-foreground">duration</dt>
              <dd>{result.durationMs}ms</dd>
            </dl>
          </div>
        ) : (
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10">
              <tr>
                {result.columns.map((column) => (
                  <th
                    key={column}
                    className="border-b border-border bg-card px-2 py-1 font-mono text-[9px] font-semibold text-foreground"
                  >
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.rows.map((row, index) => (
                <tr key={index} className="even:bg-surface-sunken/25">
                  {result.columns.map((column) => {
                    const text = formatValue(row[column]);
                    return (
                      <td key={column} className="max-w-[260px] border-b border-border px-2 py-1">
                        <span
                          className={cn(
                            "block truncate font-mono text-[9.5px]",
                            text === "NULL" ? "italic text-muted-foreground/60" : "text-foreground",
                          )}
                          title={text}
                        >
                          {text}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-t border-border px-2 py-1.5">
        <span className="font-mono text-[8.5px] text-muted-foreground">
          {result ? `${result.rows.length} rows · ${result.columns.length} cols · ${result.durationMs}ms` : t.noResult}
        </span>
        {history.length > 0 ? (
          <div className="ml-auto flex min-w-0 items-center gap-1">
            <History className="size-2.5 shrink-0 text-muted-foreground" />
            {history.slice(0, 3).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setSql(item)}
                className="focus-ring max-w-[104px] truncate rounded border border-border px-1 py-0.5 font-mono text-[8px] text-muted-foreground hover:bg-secondary hover:text-foreground"
                title={item}
              >
                {item.replace(/\s+/g, " ").slice(0, 42)}
              </button>
            ))}
          </div>
        ) : (
          <span className="ml-auto flex items-center gap-1 font-mono text-[8.5px] text-muted-foreground">
            <Clock3 className="size-2.5" />
            {t.writesCounted}
          </span>
        )}
      </div>
    </Panel>
  );
}
