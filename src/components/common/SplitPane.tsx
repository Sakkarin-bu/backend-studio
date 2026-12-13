"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export interface SplitPaneProps {
  first: React.ReactNode;
  second: React.ReactNode;
  direction?: "horizontal" | "vertical";
  initial?: number;
  min?: number;
  max?: number;
  className?: string;
  dividerLabel?: string;
  secondClassName?: string;
  firstClassName?: string;
}

/**
 * Lightweight pointer-driven split. Percentage is clamped so neither pane can
 * collapse to zero, and the divider is keyboard operable.
 */
export function SplitPane({
  first,
  second,
  direction = "horizontal",
  initial = 50,
  min = 20,
  max = 80,
  className,
  dividerLabel = "Resize panes",
  firstClassName,
  secondClassName,
}: SplitPaneProps) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [percent, setPercent] = React.useState(initial);
  const [dragging, setDragging] = React.useState(false);

  const applyFromEvent = React.useCallback(
    (clientX: number, clientY: number) => {
      const element = containerRef.current;
      if (!element) return;
      const rect = element.getBoundingClientRect();
      const raw =
        direction === "horizontal"
          ? ((clientX - rect.left) / rect.width) * 100
          : ((clientY - rect.top) / rect.height) * 100;
      setPercent(Math.min(max, Math.max(min, raw)));
    },
    [direction, max, min],
  );

  React.useEffect(() => {
    if (!dragging) return;
    const move = (event: PointerEvent) => {
      event.preventDefault();
      applyFromEvent(event.clientX, event.clientY);
    };
    const stop = () => setDragging(false);
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    document.body.style.cursor = direction === "horizontal" ? "col-resize" : "row-resize";
    document.body.style.userSelect = "none";
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [dragging, direction, applyFromEvent]);

  function onKeyDown(event: React.KeyboardEvent) {
    const step = event.shiftKey ? 10 : 3;
    const decrease =
      direction === "horizontal" ? event.key === "ArrowLeft" : event.key === "ArrowUp";
    const increase =
      direction === "horizontal" ? event.key === "ArrowRight" : event.key === "ArrowDown";
    if (!decrease && !increase) return;
    event.preventDefault();
    setPercent((current) =>
      Math.min(max, Math.max(min, current + (increase ? step : -step))),
    );
  }

  return (
    <div
      ref={containerRef}
      className={cn(
        "flex min-h-0 min-w-0 flex-1 overflow-hidden",
        direction === "horizontal" ? "flex-row" : "flex-col",
        dragging && "select-none",
        className,
      )}
    >
      <div
        className={cn("flex min-h-0 min-w-0 flex-col overflow-hidden", firstClassName)}
        style={{ flexBasis: `${percent}%`, flexGrow: 0, flexShrink: 0 }}
      >
        {first}
      </div>
      <div
        role="separator"
        aria-orientation={direction === "horizontal" ? "vertical" : "horizontal"}
        aria-label={dividerLabel}
        aria-valuenow={Math.round(percent)}
        aria-valuemin={min}
        aria-valuemax={max}
        tabIndex={0}
        onPointerDown={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDoubleClick={() => setPercent(initial)}
        onKeyDown={onKeyDown}
        className={cn(
          "group relative z-10 flex shrink-0 items-center justify-center bg-border transition-colors hover:bg-primary/40 focus-visible:bg-primary/40 focus-visible:outline-none",
          direction === "horizontal" ? "w-px cursor-col-resize coarse:w-3" : "h-px cursor-row-resize coarse:h-3",
        )}
      >
        <span
          className={cn(
            "absolute rounded-full bg-border-strong transition-colors group-hover:bg-primary",
            direction === "horizontal" ? "h-8 w-[3px]" : "h-[3px] w-8",
            dragging && "bg-primary",
          )}
        />
        <span className="sr-only">{dividerLabel}</span>
      </div>
      <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden", secondClassName)}>
        {second}
      </div>
    </div>
  );
}
