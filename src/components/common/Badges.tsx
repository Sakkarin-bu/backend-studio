import * as React from "react";
import { cn } from "@/lib/utils";

const METHOD_STYLES: Record<string, string> = {
  GET: "border-transparent bg-info-soft text-info-soft-foreground",
  POST: "border-transparent bg-success-soft text-success-soft-foreground",
  PUT: "border-transparent bg-warning-soft text-warning-soft-foreground",
  PATCH: "border-transparent bg-primary-soft text-primary-soft-foreground",
  DELETE: "border-transparent bg-danger-soft text-danger-soft-foreground",
  SQL: "border-transparent bg-secondary text-secondary-foreground",
};

export function MethodBadge({
  method,
  className,
  size = "default",
}: {
  method: string;
  className?: string;
  size?: "default" | "lg";
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center justify-center rounded font-mono font-semibold uppercase tracking-[0.04em]",
        size === "lg" ? "h-6 min-w-[3.75rem] px-2 text-[10.5px]" : "h-5 min-w-[3rem] px-1.5 text-[9.5px]",
        METHOD_STYLES[method] ?? "border border-border bg-muted text-muted-foreground",
        className,
      )}
    >
      {method}
    </span>
  );
}

export function statusTone(status: number): "success" | "info" | "warning" | "danger" | "muted" {
  if (status >= 200 && status < 300) return "success";
  if (status >= 300 && status < 400) return "info";
  if (status === 401 || status === 403) return "danger";
  if (status === 409 || status === 422 || status === 429) return "warning";
  if (status >= 400) return "danger";
  return "muted";
}

const STATUS_STYLES: Record<string, string> = {
  success: "bg-success-soft text-success-soft-foreground border-transparent",
  info: "bg-info-soft text-info-soft-foreground border-transparent",
  warning: "bg-warning-soft text-warning-soft-foreground border-transparent",
  danger: "bg-danger-soft text-danger-soft-foreground border-transparent",
  muted: "bg-muted text-muted-foreground border-transparent",
};

export function StatusBadge({ status, className }: { status: number; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center gap-1 rounded border px-1.5 font-mono text-[10.5px] font-semibold tabular",
        STATUS_STYLES[statusTone(status)],
        className,
      )}
    >
      {status}
    </span>
  );
}
