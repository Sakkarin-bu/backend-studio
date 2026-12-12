"use client";

import { useStudioStore } from "@/store/useStudioStore";
import { navItemsFor } from "@/components/workspace/nav-items";
import { cn } from "@/lib/utils";

export function BottomNav() {
  const view = useStudioStore((state) => state.view);
  const setView = useStudioStore((state) => state.setView);
  const traceOpen = useStudioStore((state) => state.traceOpen);
  const language = useStudioStore((state) => state.language);
  const traces = useStudioStore((state) => state.traces);

  return (
    <nav
      aria-label="Studios"
      className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      {navItemsFor(language).map((item) => {
        const active = view === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => setView(item.id)}
            aria-current={active ? "page" : undefined}
            className={cn(
              "focus-ring relative flex h-[52px] flex-col items-center justify-center gap-0.5 text-[9.5px] font-medium transition-colors",
              active ? "text-primary" : "text-muted-foreground",
            )}
          >
            {active ? (
              <span className="absolute inset-x-5 top-0 h-0.5 rounded-full bg-primary" />
            ) : null}
            <item.icon className="size-5" />
            {item.shortLabel}
            {item.id === "rbac" && !traceOpen && traces.some((trace) => trace.status >= 400) ? (
              <span className="absolute right-[calc(50%-16px)] top-2 size-1.5 rounded-full bg-danger" />
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}
