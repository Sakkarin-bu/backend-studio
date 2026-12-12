import * as React from "react";
import { cn } from "@/lib/utils";

export function StudioHeader({
  icon,
  title,
  description,
  actions,
  meta,
  className,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  actions?: React.ReactNode;
  meta?: React.ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "flex min-h-[54px] shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-background px-3 py-2 sm:px-4",
        className,
      )}
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-soft-foreground ring-1 ring-primary/15 [&_svg]:size-4">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-[14px] font-semibold tracking-[-0.015em] text-foreground">{title}</h1>
        <p className="hidden truncate text-[10.5px] leading-4 text-muted-foreground sm:block">{description}</p>
      </div>
      {meta ? <div className="flex flex-wrap items-center gap-1.5">{meta}</div> : null}
      {actions ? <div className="flex flex-wrap items-center gap-1.5">{actions}</div> : null}
    </header>
  );
}
