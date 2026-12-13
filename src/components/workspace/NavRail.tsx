"use client";

import * as React from "react";
import { Layers, Plus } from "@/components/ui/icons";
import { useStudioStore } from "@/store/useStudioStore";
import { NavRailTableList } from "@/components/workspace/NavRailTableList";
import { navItemsFor } from "@/components/workspace/nav-items";
import { fill, UI_TEXT } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useMediaQuery } from "@/lib/hooks/use-media-query";

export function NavRail() {
  const view = useStudioStore((state) => state.view);
  const setView = useStudioStore((state) => state.setView);
  const collapsed = useStudioStore((state) => state.navCollapsed);
  const setCollapsed = useStudioStore((state) => state.setNavCollapsed);
  const tables = useStudioStore((state) => state.tables);
  const rowCounts = useStudioStore((state) => state.rowCounts);
  const routes = useStudioStore((state) => state.routes);
  const policies = useStudioStore((state) => state.policies);
  const actors = useStudioStore((state) => state.actors);
  const setSelectedTableId = useStudioStore((state) => state.setSelectedTableId);
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language];

  const counts: Record<string, number> = {
    er: tables.length,
    api: routes.length,
    rbac: actors.length,
    data: Object.values(rowCounts).reduce((sum, count) => sum + count, 0),
  };

  // Tablets get the compact icon rail by default; users can still expand it.
  // Re-applies when a foldable folds/unfolds across the breakpoint too.
  const compact = useMediaQuery("(max-width: 1023px)");
  React.useEffect(() => {
    if (compact) setCollapsed(true);
  }, [compact, setCollapsed]);

  return (
    <TooltipProvider delayDuration={250}>
      <aside
        className={cn(
          "hidden shrink-0 flex-col border-r border-border bg-surface-sunken/40 transition-[width] duration-200 md:flex",
          collapsed ? "w-[64px] 3xl:w-[76px]" : "w-[220px] 3xl:w-[248px] 4xl:w-[272px]",
        )}
      >
        <nav aria-label="Studios" className="flex flex-col gap-1 p-2">
          {navItemsFor(language).map((item) => {
            const active = view === item.id;
            const button = (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "focus-ring group flex h-10 w-full items-center gap-2.5 rounded-md px-2.5 text-left transition-colors coarse:h-11",
                  active
                    ? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.04)] ring-1 ring-border"
                    : "text-muted-foreground hover:bg-card/70 hover:text-foreground",
                  collapsed && "justify-center px-0",
                )}
              >
                <span
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-[6px] transition-colors",
                    active ? "bg-primary-soft text-primary-soft-foreground" : "text-muted-foreground",
                  )}
                >
                  <item.icon className="size-4" />
                </span>
                {collapsed ? null : (
                  <>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-medium leading-4">
                        {item.label}
                      </span>
                      <span className="block truncate text-[9.5px] leading-3.5 text-muted-foreground">
                        {item.description}
                      </span>
                    </span>
                    <span className="font-mono text-[9px] text-muted-foreground/70">{counts[item.id] ?? 0}</span>
                  </>
                )}
              </button>
            );

            if (!collapsed) return button;
            return (
              <Tooltip key={item.id}>
                <TooltipTrigger asChild>{button}</TooltipTrigger>
                <TooltipContent side="right">
                  {item.label} <span className="ml-1 text-muted-foreground">{item.kbd}</span>
                </TooltipContent>
              </Tooltip>
            );
          })}
        </nav>

        <div className="mx-2 h-px bg-border" />

        {collapsed ? (
          <div className="flex flex-1 flex-col items-center gap-1.5 pt-3">
            {tables.slice(0, 8).map((table) => (
              <Tooltip key={table.id}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTableId(table.id);
                      setView("er");
                    }}
                    className="focus-ring flex size-8 items-center justify-center rounded-md font-mono text-[9px] font-semibold uppercase text-muted-foreground transition-colors hover:bg-card hover:text-foreground coarse:size-10 3xl:size-10"
                  >
                    {table.name.slice(0, 2)}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right">
                  {table.name} · {rowCounts[table.name] ?? 0} rows
                </TooltipContent>
              </Tooltip>
            ))}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center justify-between px-3.5 pb-1 pt-3">
              <span className="flex items-center gap-1.5 text-[9.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                <Layers className="size-3" />
                Tables
                <span className="font-mono text-[9px] font-normal tracking-normal">{tables.length}</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setView("er");
                  window.setTimeout(() => {
                    window.dispatchEvent(new CustomEvent("backend-studio:new-table"));
                  }, 120);
                }}
                aria-label="Create table"
                className="focus-ring flex size-5.5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                <Plus className="size-3.5" />
              </button>
            </div>
            <NavRailTableList />
          </div>
        )}

        {collapsed ? null : (
          <div className="border-t border-border px-3 py-2">
            <p className="truncate text-[10px] font-medium text-foreground">CourseHub &amp; Orders</p>
            <p className="truncate font-mono text-[9px] text-muted-foreground">
              {fill(t.studios.api.routesCount, { n: routes.length })} · {fill(t.studios.rbac.rulesCount, { n: Object.keys(policies).length })}
            </p>
          </div>
        )}
      </aside>
    </TooltipProvider>
  );
}
