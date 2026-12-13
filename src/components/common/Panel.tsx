import * as React from "react";
import { cn } from "@/lib/utils";

export function Panel({
  className,
  children,
  ...props
}: React.ComponentProps<"section">) {
  return (
    <section
      className={cn(
        "flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-card",
        className,
      )}
      {...props}
    >
      {children}
    </section>
  );
}

export function PanelHeader({
  title,
  description,
  icon,
  actions,
  className,
  dense,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  dense?: boolean;
}) {
  return (
    <header
      className={cn(
        "flex shrink-0 items-center gap-2.5 border-b border-border px-3",
        dense ? "h-10 short:h-8" : "min-h-12 py-2 short:min-h-10 short:py-1",
        className,
      )}
    >
      {icon ? <span className="text-muted-foreground [&_svg]:size-4">{icon}</span> : null}
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-[12px] font-semibold tracking-[-0.005em] text-foreground 3xl:text-[14px]">
          {title}
        </h2>
        {description ? (
          <p className="truncate text-[10.5px] leading-4 text-muted-foreground 3xl:text-[11.5px]">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-1.5">{actions}</div> : null}
    </header>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center",
        className,
      )}
    >
      {icon ? (
        <div className="flex size-10 items-center justify-center rounded-lg border border-border bg-surface-sunken text-muted-foreground [&_svg]:size-4.5">
          {icon}
        </div>
      ) : null}
      <div className="space-y-1">
        <p className="text-[13px] font-medium text-foreground">{title}</p>
        {description ? (
          <p className="mx-auto max-w-[34ch] text-[11.5px] leading-relaxed text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {action}
    </div>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone = "default",
  className,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: "default" | "success" | "warning" | "danger" | "info";
  className?: string;
}) {
  const toneClass =
    tone === "success"
      ? "text-success"
      : tone === "warning"
        ? "text-warning"
        : tone === "danger"
          ? "text-danger"
          : tone === "info"
            ? "text-info"
            : "text-foreground";
  return (
    <div className={cn("min-w-0 rounded-md border border-border bg-card px-3 py-2", className)}>
      <p className="text-[9.5px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
        {label}
      </p>
      <p className={cn("mt-0.5 truncate font-mono text-[13px] font-semibold tabular", toneClass)}>
        {value}
      </p>
      {hint ? <p className="mt-0.5 truncate text-[10px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex h-4.5 min-w-4.5 items-center justify-center rounded border border-border bg-surface-sunken px-1 font-mono text-[9.5px] font-medium text-muted-foreground">
      {children}
    </kbd>
  );
}
