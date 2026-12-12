"use client";

import * as React from "react";
import {
  ArrowRight,
  Braces,
  Clock3,
  Eraser,
  FileJson2,
  ListTree,
  ScrollText,
  TerminalSquare,
  UserRound,
} from "@/components/ui/icons";
import type { TraceEntry } from "@/types/studio";
import { useStudioStore } from "@/store/useStudioStore";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { MethodBadge, StatusBadge } from "@/components/common/Badges";
import { EmptyState } from "@/components/common/Panel";
import { formatRelativeTime, cn } from "@/lib/utils";
import { UI_TEXT } from "@/lib/i18n";

const PHASE_TONE: Record<string, "primary" | "info" | "warning" | "danger" | "success" | "muted"> = {
  http: "muted",
  auth: "info",
  rbac: "primary",
  validation: "warning",
  transform: "info",
  hash: "info",
  sql: "success",
  persist: "muted",
  result: "primary",
  error: "danger",
};

function JsonBlock({ value }: { value: unknown }) {
  if (value === null || value === undefined) {
    return <p className="px-3 py-2 font-mono text-[10.5px] text-muted-foreground">null</p>;
  }
  try {
    return (
      <pre className="max-h-64 overflow-auto px-3 py-2 font-mono text-[10.5px] leading-[1.65] text-foreground">
        {JSON.stringify(value, null, 2)}
      </pre>
    );
  } catch {
    return <p className="px-3 py-2 font-mono text-[10.5px] text-muted-foreground">Unserializable</p>;
  }
}

function TraceDetail({ entry }: { entry: TraceEntry }) {
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].trace;
  const [tab, setTab] = React.useState<"timeline" | "sql" | "payload">("timeline");
  const successful = entry.status < 400;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="shrink-0 border-b border-border px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <MethodBadge method={entry.method} size="lg" />
          <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-foreground">{entry.path}</code>
          <StatusBadge status={entry.status} />
          <Badge variant="muted" className="gap-1 font-mono tabular">
            <Clock3 className="size-2.5" />
            {entry.durationMs}ms
          </Badge>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <UserRound className="size-3" />
            {entry.actorName}
            <span className="font-mono uppercase tracking-[0.06em]">({entry.actorRole})</span>
          </span>
          <span>{formatRelativeTime(entry.at)}</span>
          <span className={cn("font-mono", successful ? "text-success" : "text-danger")}>
            {successful ? t.completed : t.failed}
          </span>
        </div>
      </div>

      <div className="flex shrink-0 gap-1 border-b border-border px-3 py-1.5">
        {[
          { id: "timeline" as const, label: `Steps ${entry.steps.length}`, icon: ListTree },
          { id: "sql" as const, label: `SQL ${entry.sql.length}`, icon: TerminalSquare },
          { id: "payload" as const, label: "Payloads", icon: FileJson2 },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={cn(
              "focus-ring inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[10.5px] font-medium transition-colors",
              tab === item.id
                ? "bg-primary-soft text-primary-soft-foreground"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
          >
            <item.icon className="size-3.5" />
            {item.label}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === "timeline" ? (
          <ol className="space-y-0 px-4 py-3">
            {entry.steps.map((step, index) => (
              <li key={step.id} className="relative flex gap-3 pb-3 last:pb-0">
                {index < entry.steps.length - 1 ? (
                  <span className="absolute left-[9px] top-5 h-[calc(100%-0.75rem)] w-px bg-border" />
                ) : null}
                <span
                  className={cn(
                    "relative mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full ring-2 ring-card",
                    step.status === "error"
                      ? "bg-danger-soft text-danger-soft-foreground"
                      : step.status === "ok"
                        ? "bg-success-soft text-success-soft-foreground"
                        : "bg-secondary text-muted-foreground",
                  )}
                >
                  <ArrowRight className="size-2.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={PHASE_TONE[step.phase] ?? "muted"} className="px-1.5 font-mono text-[8.5px] uppercase">
                      {step.phase}
                    </Badge>
                    <span
                      className={cn(
                        "text-[11.5px] leading-relaxed",
                        step.status === "error" ? "text-danger" : "text-foreground",
                      )}
                    >
                      {step.message}
                    </span>
                  </div>
                  {step.detail ? (
                    <p className="mt-1 whitespace-pre-wrap break-words rounded border border-border bg-surface-sunken px-2 py-1 font-mono text-[10px] leading-relaxed text-muted-foreground">
                      {step.detail}
                    </p>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        ) : null}

        {tab === "sql" ? (
          <div className="space-y-2 p-3">
            {entry.sql.length === 0 ? (
              <p className="py-6 text-center text-[11px] text-muted-foreground">
                No SQL executed — blocked before the database layer.
              </p>
            ) : (
              entry.sql.map((sql, index) => (
                <pre
                  key={`${entry.id}-sql-${index}`}
                  className="overflow-x-auto rounded-md border border-border bg-surface-sunken px-3 py-2 font-mono text-[10.5px] leading-relaxed text-foreground"
                >
                  {sql}
                </pre>
              ))
            )}
          </div>
        ) : null}

        {tab === "payload" ? (
          <div className="space-y-3 p-3">
            <div className="overflow-hidden rounded-md border border-border">
              <div className="flex items-center gap-1.5 border-b border-border bg-surface-sunken/60 px-3 py-1.5 text-[9.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                <Braces className="size-3" />
                Request body
              </div>
              <JsonBlock value={entry.requestBody} />
            </div>
            <div className="overflow-hidden rounded-md border border-border">
              <div className="flex items-center gap-1.5 border-b border-border bg-surface-sunken/60 px-3 py-1.5 text-[9.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                <ScrollText className="size-3" />
                Response body
              </div>
              <JsonBlock value={entry.responseBody} />
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function TraceDrawer() {
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].trace;
  const open = useStudioStore((state) => state.traceOpen);
  const setOpen = useStudioStore((state) => state.setTraceOpen);
  const traces = useStudioStore((state) => state.traces);
  const clearTraces = useStudioStore((state) => state.clearTraces);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setSelectedId((current) => {
      if (current && traces.some((trace) => trace.id === current)) return current;
      return traces[0]?.id ?? null;
    });
  }, [open, traces]);

  const selected = traces.find((trace) => trace.id === selectedId) ?? null;

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="right" className="w-full sm:max-w-[min(94vw,980px)]">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <ScrollText className="size-4 text-primary" />
            {t.title}
          </SheetTitle>
          <SheetDescription>{t.desc}</SheetDescription>
        </SheetHeader>

        {traces.length === 0 ? (
          <EmptyState
            icon={<ScrollText />}
            title={t.emptyTitle}
            description={t.emptyBody}
            className="min-h-0 flex-1"
          />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
            <div className="flex max-h-[34%] w-full shrink-0 flex-col border-b border-border bg-surface-sunken/30 sm:max-h-none sm:w-[228px] sm:border-b-0 sm:border-r">
              <div className="flex h-8 shrink-0 items-center justify-between px-3">
                <span className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  {traces.length} recent
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 gap-1 px-1.5 text-[9.5px] text-muted-foreground"
                  onClick={clearTraces}
                >
                  <Eraser className="size-3" />
                  {t.clear}
                </Button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
                {traces.map((trace) => (
                  <button
                    key={trace.id}
                    type="button"
                    onClick={() => setSelectedId(trace.id)}
                    className={cn(
                      "focus-ring mb-1 flex w-full flex-col gap-1 rounded-md border px-2 py-1.5 text-left transition-colors",
                      trace.id === selectedId
                        ? "border-border bg-card shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                        : "border-transparent hover:bg-card/70",
                    )}
                  >
                    <span className="flex w-full items-center gap-1.5">
                      <MethodBadge method={trace.method} />
                      <StatusBadge status={trace.status} className="ml-auto" />
                    </span>
                    <span className="w-full truncate font-mono text-[10.5px] text-foreground">{trace.path}</span>
                    <span className="flex w-full items-center justify-between font-mono text-[9px] text-muted-foreground">
                      <span className="truncate">{trace.actorName}</span>
                      <span className="tabular">{trace.durationMs}ms</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {selected ? (
              <TraceDetail key={selected.id} entry={selected} />
            ) : (
              <EmptyState
                icon={<ScrollText />}
                title={t.selectTitle}
                description={t.selectDesc}
                className="flex-1"
              />
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
