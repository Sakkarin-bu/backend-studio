"use client";

import * as React from "react";
import {
  ChevronRight,
  CircleSlash,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
} from "@/components/ui/icons";
import type { ApiRoute, HttpMethod, RouteKind } from "@/types/studio";
import { useStudioStore } from "@/store/useStudioStore";
import { MethodBadge } from "@/components/common/Badges";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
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
import { UI_TEXT } from "@/lib/i18n";

const METHODS: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const KINDS: RouteKind[] = ["list", "find", "create", "replace", "patch", "delete", "nested-list"];

const KIND_LABEL: Record<RouteKind, string> = {
  list: "list",
  find: "find one",
  create: "create",
  replace: "replace",
  patch: "patch",
  delete: "delete",
  "nested-list": "nested",
};

function AddRouteDialog({
  open,
  onOpenChange,
  defaultTable,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultTable: string;
}) {
  const tables = useStudioStore((state) => state.tables);
  const addRoute = useStudioStore((state) => state.addRoute);
  const setSelectedRouteId = useStudioStore((state) => state.setSelectedRouteId);

  const [method, setMethod] = React.useState<HttpMethod>("POST");
  const [table, setTable] = React.useState(defaultTable);
  const [kind, setKind] = React.useState<RouteKind>("create");
  const [path, setPath] = React.useState(`/${defaultTable}`);

  React.useEffect(() => {
    if (!open) return;
    setTable(defaultTable);
    setPath(`/${defaultTable}`);
    setMethod("POST");
    setKind("create");
  }, [open, defaultTable]);

  function submit() {
    if (!path.trim() || !table) return;
    const id = addRoute({
      method,
      path: path.trim(),
      table,
      kind,
      parentTable: null,
      parentForeignKey: null,
      hiddenFields: [],
      latencyMs: 45,
      fault: "none",
      enabled: true,
    });
    setSelectedRouteId(id);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Add endpoint</DialogTitle>
          <DialogDescription>
            A route maps an HTTP method and path template onto a table operation.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 px-5 py-4">
          <div className="grid grid-cols-[110px_1fr] gap-2">
            <label className="space-y-1">
              <span className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Method</span>
              <Select value={method} onValueChange={(value) => setMethod(value as HttpMethod)}>
                <SelectTrigger className="h-8 font-mono text-[10px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {METHODS.map((item) => (
                    <SelectItem key={item} value={item} className="font-mono text-[11px]">
                      {item}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className="space-y-1">
              <span className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Path</span>
              <Input
                value={path}
                onChange={(event) => setPath(event.target.value)}
                className="h-8 font-mono text-[11px]"
                placeholder="/courses/:id"
              />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Table</span>
              <Select value={table} onValueChange={(value) => setTable(value)}>
                <SelectTrigger className="h-8 font-mono text-[10px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {tables.map((item) => (
                    <SelectItem key={item.id} value={item.name} className="font-mono text-[11px]">
                      {item.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className="space-y-1">
              <span className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Kind</span>
              <Select value={kind} onValueChange={(value) => setKind(value as RouteKind)}>
                <SelectTrigger className="h-8 font-mono text-[10px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {KINDS.map((item) => (
                    <SelectItem key={item} value={item} className="font-mono text-[11px]">
                      {item}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button size="sm" onClick={submit} disabled={!tables.length}>
            <Plus />
            Add endpoint
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ApiRouteList({
  selectedRouteId,
  onSelect,
  className,
}: {
  selectedRouteId: string | null;
  onSelect: (id: string) => void;
  className?: string;
}) {
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].routeList;
  const routes = useStudioStore((state) => state.routes);
  const tables = useStudioStore((state) => state.tables);
  const updateRoute = useStudioStore((state) => state.updateRoute);
  const removeRoute = useStudioStore((state) => state.removeRoute);
  const generateCrud = useStudioStore((state) => state.generateCrud);
  const selectedTableId = useStudioStore((state) => state.selectedTableId);

  const [query, setQuery] = React.useState("");
  const [addOpen, setAddOpen] = React.useState(false);
  const [expanded, setExpanded] = React.useState<Record<string, boolean>>({});

  const selectedTable = tables.find((table) => table.id === selectedTableId) ?? tables[0] ?? null;
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = routes.filter((route) =>
    normalizedQuery
      ? route.path.toLowerCase().includes(normalizedQuery) ||
        route.method.toLowerCase().includes(normalizedQuery) ||
        route.table.toLowerCase().includes(normalizedQuery)
      : true,
  );

  const grouped = new Map<string, ApiRoute[]>();
  for (const route of filtered) {
    const bucket = grouped.get(route.table) ?? [];
    bucket.push(route);
    grouped.set(route.table, bucket);
  }
  const groups = [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b));

  return (
    <div className={cn("flex min-h-0 min-w-0 flex-col border-border bg-surface-sunken/25", className)}>
      <div className="shrink-0 space-y-2 border-b border-border p-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            Endpoints · {routes.length}
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 gap-1 px-1.5 text-[9.5px]"
            onClick={() => setAddOpen(true)}
            disabled={!tables.length}
          >
            <Plus className="size-3" />
            Add
          </Button>
        </div>
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter method, path, table"
          className="h-7 text-[10.5px]"
          aria-label="Filter endpoints"
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {groups.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-3 py-8 text-center">
            <CircleSlash className="size-5 text-muted-foreground" />
            <p className="text-[11px] text-muted-foreground">
              {routes.length === 0 ? t.emptyNone : t.emptyFiltered}
            </p>
          </div>
        ) : (
          groups.map(([tableName, tableRoutes]) => {
            const isOpen = expanded[tableName] !== false;
            return (
              <div key={tableName} className="mb-1.5">
                <button
                  type="button"
                  onClick={() => setExpanded((current) => ({ ...current, [tableName]: !isOpen }))}
                  className="focus-ring flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left"
                >
                  <ChevronRight
                    className={cn("size-3 text-muted-foreground transition-transform", isOpen && "rotate-90")}
                  />
                  <span className="truncate font-mono text-[10px] font-semibold text-foreground">{tableName}</span>
                  <span className="ml-auto font-mono text-[8.5px] text-muted-foreground">{tableRoutes.length}</span>
                </button>
                {isOpen ? (
                  <div className="mt-0.5 space-y-0.5">
                    {tableRoutes.map((route) => {
                      const active = route.id === selectedRouteId;
                      return (
                        <div
                          key={route.id}
                          className={cn(
                            "group flex items-center gap-1.5 rounded-md border px-1.5 py-1 transition-colors",
                            active
                              ? "border-border bg-card shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                              : "border-transparent hover:bg-card/70",
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => onSelect(route.id)}
                            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                          >
                            <MethodBadge method={route.method} />
                            <span
                              className={cn(
                                "min-w-0 flex-1 truncate font-mono text-[10px]",
                                route.enabled ? "text-foreground" : "text-muted-foreground line-through",
                              )}
                            >
                              {route.path.replace(/^\//, "")}
                            </span>
                          </button>
                          {!route.enabled ? (
                            <span className="shrink-0 font-mono text-[8px] uppercase text-muted-foreground">off</span>
                          ) : route.fault !== "none" ? (
                            <Badge variant="danger" className="px-1 py-0 text-[8px]">
                              {route.fault}
                            </Badge>
                          ) : route.kind === "nested-list" ? (
                            <Badge variant="muted" className="px-1 py-0 text-[8px]">
                              {KIND_LABEL[route.kind]}
                            </Badge>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => updateRoute(route.id, { enabled: !route.enabled })}
                            aria-label={route.enabled ? "Disable endpoint" : "Enable endpoint"}
                            title={route.enabled ? "Disable endpoint" : "Enable endpoint"}
                            className={cn(
                              "focus-ring size-2 shrink-0 rounded-full transition-colors",
                              route.enabled ? "bg-success" : "bg-border-strong",
                            )}
                          />
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>

      <div className="shrink-0 space-y-1 border-t border-border p-2">
        <Button
          variant="soft"
          size="sm"
          className="h-7 w-full gap-1.5 text-[10px]"
          disabled={!selectedTable}
          onClick={() => {
            if (selectedTable) {
              const added = generateCrud(selectedTable.id);
              const next = useStudioStore.getState().routes.find((route) => route.table === selectedTable.name);
              if (next) onSelect(next.id);
              if (added === 0) {
                // eslint-disable-next-line no-console
                console.info("All CRUD routes already exist");
              }
            }
          }}
        >
          <Wand2 className="size-3" />
          Generate CRUD{selectedTable ? ` · ${selectedTable.name}` : ""}
        </Button>
        <p className="flex items-center gap-1 px-0.5 text-[8.5px] text-muted-foreground">
          <Sparkles className="size-2.5" />
          {t.nestedNote}
        </p>
      </div>

      <AddRouteDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        defaultTable={selectedTable?.name ?? tables[0]?.name ?? ""}
      />
    </div>
  );
}
