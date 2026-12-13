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
  /**
   * Absolute ceiling (px) for the second pane on horizontal splits. Percent
   * geometry alone lets a side panel balloon on 2K/4K/TV widths (38% of a
   * 3840px viewport is ~1460px of editor nobody needs); past the cap the
   * panel stops growing and the first pane (canvas/main area) absorbs the
   * rest. Inert below the cap, where dragging tracks the pointer as before.
   */
  secondMaxPx?: number;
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
  secondMaxPx,
}: SplitPaneProps) {
  const capped = secondMaxPx !== undefined && direction === "horizontal";
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [percent, setPercent] = React.useState(initial);
  const [dragging, setDragging] = React.useState(false);

  const applyFromEvent = React.useCallback(
    (clientX: number, clientY: number) => {
      const element = containerRef.current;
      if (!element) return;
      const rect = element.getBoundingClientRect();
      if (capped) {
        // Geometry is driven from the right edge: the second pane may not
        // exceed its px cap, so past the cap the divider pins at the cap
        // boundary instead of leaving the pointer behind.
        const floor = Math.min(280, rect.width * 0.25);
        const secondPx = Math.min(secondMaxPx, Math.max(floor, rect.width - (clientX - rect.left)));
        setPercent(((rect.width - secondPx) / Math.max(rect.width, 1)) * 100);
        return;
      }
      const raw =
        direction === "horizontal"
          ? ((clientX - rect.left) / rect.width) * 100
          : ((clientY - rect.top) / rect.height) * 100;
      setPercent(Math.min(max, Math.max(min, raw)));
    },
    [direction, max, min, capped, secondMaxPx],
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
    if (capped) {
      const width = containerRef.current?.getBoundingClientRect().width ?? 0;
      if (width > 0) {
        const floor = Math.min(280, width * 0.25);
        const delta = event.shiftKey ? 48 : 12;
        const currentSecond = Math.min(secondMaxPx, ((100 - percent) / 100) * width);
        const nextSecond = Math.min(
          secondMaxPx,
          Math.max(floor, currentSecond + (increase ? -delta : delta)),
        );
        setPercent(((width - nextSecond) / width) * 100);
        return;
      }
    }
    setPercent((current) =>
      Math.min(max, Math.max(min, current + (increase ? step : -step))),
    );
  }

  return (
    <div
      ref={containerRef}
      className={cn(
        "min-h-0 min-w-0 flex-1 overflow-hidden",
        capped ? "grid" : "flex",
        !capped && (direction === "horizontal" ? "flex-row" : "flex-col"),
        dragging && "select-none",
        className,
      )}
      style={
        capped
          ? {
              gridTemplateColumns: `minmax(0, 1fr) 1px minmax(0, min(${100 - percent}%, ${secondMaxPx}px))`,
              gridTemplateRows: "minmax(0, 1fr)",
            }
          : undefined
      }
    >
      <div
        className={cn("flex min-h-0 min-w-0 flex-col overflow-hidden", capped && "h-full", firstClassName)}
        style={capped ? undefined : { flexBasis: `${percent}%`, flexGrow: 0, flexShrink: 0 }}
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
          capped && "justify-self-center",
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
      <div
        className={cn(
          "flex min-h-0 min-w-0 flex-col overflow-hidden",
          capped ? "h-full" : "flex-1",
          secondClassName,
        )}
      >
        {second}
      </div>
    </div>
  );
}
