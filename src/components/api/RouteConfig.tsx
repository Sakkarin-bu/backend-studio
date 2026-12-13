"use client";

import * as React from "react";
import {
  AlertTriangle,
  Check,
  Clock3,
  EyeOff,
  Link2,
  Settings2,
  ShieldCheck,
  Trash2,
} from "@/components/ui/icons";
import type { ApiRoute, FaultInjection, HttpMethod, PolicyAction, RouteKind } from "@/types/studio";
import { useStudioStore } from "@/store/useStudioStore";
import { getPolicy, isBypassActor } from "@/lib/engine/rbac-evaluator";
import { Panel, PanelHeader } from "@/components/common/Panel";
import { MethodBadge } from "@/components/common/Badges";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { fill, UI_TEXT } from "@/lib/i18n";

const METHODS: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const KINDS: RouteKind[] = ["list", "find", "create", "replace", "patch", "delete", "nested-list"];
const FAULTS: FaultInjection[] = ["none", "429", "500", "503"];

const ACTION_FOR_KIND: Record<RouteKind, PolicyAction> = {
  list: "read",
  find: "read",
  "nested-list": "read",
  create: "create",
  replace: "update",
  patch: "update",
  delete: "delete",
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="block text-[8.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
        {label}
      </span>
      {children}
    </label>
  );
}

export function RouteConfig({ route }: { route: ApiRoute | null }) {
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].routeConfig;
  const tables = useStudioStore((state) => state.tables);
  const policies = useStudioStore((state) => state.policies);
  const actors = useStudioStore((state) => state.actors);
  const activeActorId = useStudioStore((state) => state.activeActorId);
  const updateRoute = useStudioStore((state) => state.updateRoute);
  const removeRoute = useStudioStore((state) => state.removeRoute);
  const setSelectedRouteId = useStudioStore((state) => state.setSelectedRouteId);

  const [confirmDelete, setConfirmDelete] = React.useState(false);

  if (!route) {
    return (
      <Panel className="border-dashed bg-surface-sunken/20">
        <PanelHeader dense title={t.endpointConfig} icon={<Settings2 />} />
        <p className="px-3 py-8 text-center text-[11px] text-muted-foreground">{t.noRouteBody}</p>
      </Panel>
    );
  }

  const table = tables.find((candidate) => candidate.name === route.table) ?? null;
  const action = ACTION_FOR_KIND[route.kind];
  const activeActor = actors.find((actor) => actor.id === activeActorId) ?? null;
  const bypass = isBypassActor(activeActor);
  const effect = bypass ? "ALLOW_ALL" : activeActor && table ? getPolicy(policies, activeActor.role, table.name, action) : "DENY";
  const parentTables = tables.filter((candidate) => candidate.name !== route.table);
  const parentColumns = table?.columns.filter((column) => column.foreignKey) ?? [];

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 overflow-y-auto p-2 3xl:p-3">
      <Panel className="shrink-0">
        <PanelHeader
          dense
          icon={<Settings2 />}
          title={
            <span className="flex items-center gap-1.5">
              <MethodBadge method={route.method} />
              <span className="truncate font-mono">{route.path}</span>
            </span>
          }
          actions={<Switch checked={route.enabled} onCheckedChange={(checked) => updateRoute(route.id, { enabled: checked })} aria-label="Endpoint enabled" />}
        />
        <div className="space-y-2.5 p-2.5">
          <div className="grid grid-cols-[96px_1fr] gap-1.5">
            <Field label="method">
              <Select
                value={route.method}
                onValueChange={(value) => updateRoute(route.id, { method: value as HttpMethod })}
              >
                <SelectTrigger className="h-8 px-2 font-mono text-[10px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {METHODS.map((method) => (
                    <SelectItem key={method} value={method} className="font-mono text-[11px]">
                      {method}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="path template">
              <Input
                value={route.path}
                onChange={(event) => {
                  const next = event.target.value;
                  updateRoute(route.id, { path: next.startsWith("/") ? next : `/${next}` });
                }}
                className="h-8 font-mono text-[10.5px]"
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <Field label="target table">
              <Select
                value={route.table}
                onValueChange={(value) =>
                  updateRoute(route.id, { table: value, parentTable: null, parentForeignKey: null })
                }
              >
                <SelectTrigger className="h-8 px-2 font-mono text-[10px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {tables.map((candidate) => (
                    <SelectItem key={candidate.id} value={candidate.name} className="font-mono text-[11px]">
                      {candidate.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="route kind">
              <Select
                value={route.kind}
                onValueChange={(value) => updateRoute(route.id, { kind: value as RouteKind })}
              >
                <SelectTrigger className="h-8 px-2 font-mono text-[10px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {KINDS.map((kind) => (
                    <SelectItem key={kind} value={kind} className="font-mono text-[11px]">
                      {kind}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          {route.kind === "nested-list" ? (
            <div className="space-y-2 rounded-md border border-info/30 bg-info-soft/25 p-2">
              <p className="flex items-center gap-1 text-[8.5px] font-semibold uppercase tracking-[0.08em] text-info-soft-foreground">
                <Link2 className="size-2.5" />
                Parent binding
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                <Field label="parent table">
                  <Select
                    value={route.parentTable ?? "none"}
                    onValueChange={(value) =>
                      updateRoute(route.id, { parentTable: value === "none" ? null : value })
                    }
                  >
                    <SelectTrigger className="h-7 px-2 font-mono text-[9.5px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none" className="font-mono text-[10px]">
                        none
                      </SelectItem>
                      {parentTables.map((candidate) => (
                        <SelectItem key={candidate.id} value={candidate.name} className="font-mono text-[10px]">
                          {candidate.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="foreign key">
                  <Select
                    value={route.parentForeignKey ?? "none"}
                    onValueChange={(value) =>
                      updateRoute(route.id, { parentForeignKey: value === "none" ? null : value })
                    }
                  >
                    <SelectTrigger className="h-7 px-2 font-mono text-[9.5px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none" className="font-mono text-[10px]">
                        none
                      </SelectItem>
                      {parentColumns.map((column) => (
                        <SelectItem key={column.id} value={column.name} className="font-mono text-[10px]">
                          {column.name} → {column.foreignKey?.table}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
            </div>
          ) : null}
        </div>
      </Panel>

      <Panel className="shrink-0">
        <PanelHeader dense icon={<Clock3 />} title={t.trafficFaults} />
        <div className="space-y-2.5 p-2.5">
          <Field label={`latency · ${route.latencyMs}ms`}>
            <input
              type="range"
              min={0}
              max={1200}
              step={5}
              value={route.latencyMs}
              onChange={(event) => updateRoute(route.id, { latencyMs: Number(event.target.value) })}
              className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-border accent-[var(--primary)]"
              aria-label="Simulated latency in milliseconds"
            />
          </Field>
          <div className="grid grid-cols-2 gap-1.5">
            <Field label="fault injection">
              <Select
                value={route.fault}
                onValueChange={(value) => updateRoute(route.id, { fault: value as FaultInjection })}
              >
                <SelectTrigger className="h-8 px-2 font-mono text-[10px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FAULTS.map((fault) => (
                    <SelectItem key={fault} value={fault} className="font-mono text-[11px]">
                      {fault === "none" ? "none" : `simulate ${fault}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="detail">
              <div className="flex h-8 items-center rounded-md border border-border bg-surface-sunken px-2 font-mono text-[9.5px] text-muted-foreground">
                {route.fault === "none" ? t.healthyPath : `x-fault-injected: ${route.fault}`}
              </div>
            </Field>
          </div>
          {route.fault !== "none" ? (
            <p className="flex items-start gap-1.5 rounded border border-warning/40 bg-warning-soft/40 px-2 py-1.5 text-[9.5px] leading-relaxed text-warning-soft-foreground">
              <AlertTriangle className="mt-0.5 size-3 shrink-0" />
              {fill(t.faultNote, { fault: route.fault })}
            </p>
          ) : null}
        </div>
      </Panel>

      <Panel className="shrink-0">
        <PanelHeader dense icon={<ShieldCheck />} title={t.effectivePolicy} />
        <div className="space-y-2 p-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="outline" className="font-mono">
              {activeActor?.role ?? "guest"} × {table?.name ?? route.table} × {action}
            </Badge>
            <Badge variant={effect === "DENY" ? "danger" : effect === "OWN_ONLY" ? "warning" : "success"}>
              {bypass ? "BYPASS · ALLOW_ALL" : effect}
            </Badge>
          </div>
          <p className="text-[9.5px] leading-relaxed text-muted-foreground">
            {bypass
              ? language === "th"
                ? "Full Access เปิดอยู่: ไม่ต้องใช้ token ไม่ต้องตรวจ role — endpoint นี้ (และทุกตาราง) เปิดเต็มที่ รวมถึงแถวของคนอื่นด้วย"
                : "Full Access is active: no token and no role check — this endpoint (and every other table) is fully open, including other owners' rows."
              : effect === "DENY"
                ? t.policyDeny
                : effect === "OWN_ONLY"
                  ? fill(t.policyOwn, {
                      owner: table?.ownerColumn
                        ? `"${table.ownerColumn}"`
                        : language === "th"
                          ? "คอลัมน์เจ้าของที่หายไป"
                          : "a missing owner column",
                    })
                  : t.policyAllow}
          </p>
        </div>
      </Panel>

      <Panel className="shrink-0">
        <PanelHeader dense icon={<EyeOff />} title={`${t.responseShaping} · ${route.hiddenFields.length}`} />
        <div className="space-y-1 p-2">
          <p className="px-1 pb-1 text-[9px] leading-relaxed text-muted-foreground">{t.shapingNote}</p>
          <div className="grid max-h-40 grid-cols-2 gap-1 overflow-y-auto">
            {(table?.columns ?? []).map((column) => {
              const active = route.hiddenFields.includes(column.name);
              return (
                <button
                  key={column.id}
                  type="button"
                  onClick={() =>
                    updateRoute(route.id, {
                      hiddenFields: active
                        ? route.hiddenFields.filter((field) => field !== column.name)
                        : [...route.hiddenFields, column.name],
                    })
                  }
                  className={cn(
                    "focus-ring flex h-6 items-center gap-1.5 rounded border px-1.5 text-left font-mono text-[9px] transition-colors",
                    active
                      ? "border-primary/35 bg-primary-soft/50 text-primary-soft-foreground"
                      : "border-border bg-transparent text-muted-foreground hover:bg-secondary",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-3 shrink-0 items-center justify-center rounded-[2px] border",
                      active ? "border-primary bg-primary text-primary-foreground" : "border-border-strong",
                    )}
                  >
                    {active ? <Check className="size-2.5" /> : null}
                  </span>
                  <span className="truncate">{column.name}</span>
                  {column.hidden ? <span className="ml-auto text-[7.5px] uppercase">auto</span> : null}
                </button>
              );
            })}
          </div>
        </div>
      </Panel>

      <Panel className="shrink-0 border-danger/25">
        <div className="p-2">
          {confirmDelete ? (
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 text-[9.5px] leading-relaxed">
                {fill(t.deleteConfirm, { method: route.method, path: route.path })}
              </p>
              <Button
                variant="destructive"
                size="sm"
                className="h-6 px-2 text-[9.5px]"
                onClick={() => {
                  removeRoute(route.id);
                  setSelectedRouteId(null);
                  setConfirmDelete(false);
                }}
              >
                Delete
              </Button>
              <Button variant="ghost" size="sm" className="h-6 px-1.5 text-[9.5px]" onClick={() => setConfirmDelete(false)}>
                No
              </Button>
            </div>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 w-full gap-1.5 text-[9.5px] text-danger"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="size-3" />
              {t.deleteEndpoint}
            </Button>
          )}
        </div>
      </Panel>
    </div>
  );
}
