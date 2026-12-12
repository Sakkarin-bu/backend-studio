"use client";

import * as React from "react";
import { Info, ShieldCheck } from "@/components/ui/icons";
import type { PolicyAction, PolicyEffect } from "@/types/studio";
import { useStudioStore } from "@/store/useStudioStore";
import { BYPASS_ROLE, POLICY_ACTIONS, getPolicy } from "@/lib/engine/rbac-evaluator";
import { UI_TEXT } from "@/lib/i18n";
import { Panel, PanelHeader } from "@/components/common/Panel";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

const EFFECT_CYCLE: Record<PolicyEffect, PolicyEffect> = {
  DENY: "ALLOW_ALL",
  ALLOW_ALL: "OWN_ONLY",
  OWN_ONLY: "DENY",
};

const EFFECT_STYLE: Record<PolicyEffect, string> = {
  DENY: "border-danger/30 bg-danger-soft text-danger-soft-foreground",
  ALLOW_ALL: "border-success/30 bg-success-soft text-success-soft-foreground",
  OWN_ONLY: "border-warning/35 bg-warning-soft text-warning-soft-foreground",
};

const EFFECT_LABEL: Record<PolicyEffect, string> = {
  DENY: "D",
  ALLOW_ALL: "A",
  OWN_ONLY: "O",
};

const EFFECT_NAME: Record<PolicyEffect, string> = {
  DENY: "Deny",
  ALLOW_ALL: "Allow all",
  OWN_ONLY: "Own rows only",
};

const ACTION_LABEL: Record<PolicyAction, string> = {
  create: "C",
  read: "R",
  update: "U",
  delete: "D",
};

const ACTION_TITLE: Record<PolicyAction, string> = {
  create: "Create",
  read: "Read",
  update: "Update",
  delete: "Delete",
};

function CellButton({
  role,
  table,
  action,
  effect,
  onChange,
}: {
  role: string;
  table: string;
  action: PolicyAction;
  effect: PolicyEffect;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onChange}
      title={`${role} · ${table} · ${ACTION_TITLE[action]} → ${EFFECT_NAME[effect]} (click to cycle)`}
      aria-label={`${role} ${table} ${action}: ${EFFECT_NAME[effect]}. Click to cycle.`}
      className={cn(
        "focus-ring inline-flex h-6 min-w-7 items-center justify-center rounded border font-mono text-[9.5px] font-bold transition-transform hover:scale-[1.06] active:scale-95",
        EFFECT_STYLE[effect],
      )}
    >
      {EFFECT_LABEL[effect]}
    </button>
  );
}

function Legend() {
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].policyMatrix;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[9px] text-muted-foreground">
      {(["DENY", "ALLOW_ALL", "OWN_ONLY"] as PolicyEffect[]).map((effect) => (
        <span key={effect} className="inline-flex items-center gap-1.5">
          <span
            className={cn(
              "inline-flex size-4 items-center justify-center rounded border font-mono text-[8px] font-bold",
              EFFECT_STYLE[effect],
            )}
          >
            {EFFECT_LABEL[effect]}
          </span>
          {EFFECT_NAME[effect]}
        </span>
      ))}
      <span className="ml-auto hidden items-center gap-1 sm:inline-flex">
        <Info className="size-2.5" />
        {t.hint}
      </span>
    </div>
  );
}

function MatrixTable({
  roles,
  tables,
  compactTable,
}: {
  roles: string[];
  tables: { name: string }[];
  compactTable?: string;
}) {
  const policies = useStudioStore((state) => state.policies);
  const setPolicy = useStudioStore((state) => state.setPolicy);

  const visible = compactTable ? tables.filter((table) => table.name === compactTable) : tables;

  function cycle(role: string, table: string, action: PolicyAction) {
    const current = getPolicy(policies, role, table, action);
    setPolicy(role, table, action, EFFECT_CYCLE[current]);
  }

  return (
    <div className="overflow-auto">
      <table className="w-full border-collapse text-left">
        <thead>
          <tr>
            <th
              rowSpan={2}
              className="sticky left-0 z-10 border-b border-r border-border bg-card px-2 py-1.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-muted-foreground"
            >
              Role
            </th>
            {visible.map((table) => (
              <th
                key={table.name}
                colSpan={POLICY_ACTIONS.length}
                className="border-b border-l border-border bg-surface-sunken/60 px-2 py-1 text-center font-mono text-[9.5px] font-semibold text-foreground"
              >
                {table.name}
              </th>
            ))}
          </tr>
          <tr>
            {visible.map((table) =>
              POLICY_ACTIONS.map((action, index) => (
                <th
                  key={`${table.name}-${action}`}
                  className={cn(
                    "border-b border-border bg-surface-sunken/30 px-1 py-1 text-center font-mono text-[8px] font-medium uppercase text-muted-foreground",
                    index === 0 && "border-l",
                  )}
                  title={ACTION_TITLE[action]}
                >
                  {ACTION_LABEL[action]}
                </th>
              )),
            )}
          </tr>
        </thead>
        <tbody>
          {roles.map((role) => (
            <tr key={role} className="even:bg-surface-sunken/20">
              <th className="sticky left-0 z-10 border-b border-r border-border bg-card px-2 py-1 text-[10px] font-medium">
                <span className="font-mono">{role}</span>
              </th>
              {visible.map((table) =>
                POLICY_ACTIONS.map((action, index) => {
                  const effect = getPolicy(policies, role, table.name, action);
                  return (
                    <td
                      key={`${role}-${table.name}-${action}`}
                      className={cn("border-b border-border px-1 py-1 text-center", index === 0 && "border-l")}
                    >
                      <CellButton
                        role={role}
                        table={table.name}
                        action={action}
                        effect={effect}
                        onChange={() => cycle(role, table.name, action)}
                      />
                    </td>
                  );
                }),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PolicyMatrix({ compact = false }: { compact?: boolean }) {
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].policyMatrix;
  const tables = useStudioStore((state) => state.tables);
  const actors = useStudioStore((state) => state.actors);
  const policies = useStudioStore((state) => state.policies);
  const [focusTable, setFocusTable] = React.useState<string>("all");

  const roles = React.useMemo(() => {
    const set = new Set<string>(["admin", "moderator", "user", "guest"]);
    for (const actor of actors) {
      if (actor.role !== BYPASS_ROLE) set.add(actor.role);
    }
    return Array.from(set).sort((a, b) => {
      const order = ["admin", "moderator", "user", "guest"];
      const ai = order.indexOf(a);
      const bi = order.indexOf(b);
      if (ai === -1 && bi === -1) return a.localeCompare(b);
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    });
  }, [actors]);

  const effectCounts = React.useMemo(() => {
    let allow = 0;
    let own = 0;
    let deny = 0;
    for (const role of roles) {
      for (const table of tables) {
        for (const action of POLICY_ACTIONS) {
          const effect = getPolicy(policies, role, table.name, action);
          if (effect === "ALLOW_ALL") allow += 1;
          else if (effect === "OWN_ONLY") own += 1;
          else deny += 1;
        }
      }
    }
    return { allow, own, deny };
  }, [roles, tables, policies]);

  return (
    <Panel className="min-h-0">
      <PanelHeader
        icon={<ShieldCheck />}
        title="Policy matrix"
        description={`${roles.length} roles × ${tables.length} tables × ${POLICY_ACTIONS.length} actions = ${roles.length * tables.length * POLICY_ACTIONS.length} rules`}
        actions={
          <div className="hidden items-center gap-1 md:flex">
            <Badge variant="success" className="font-mono">
              {effectCounts.allow} allow
            </Badge>
            <Badge variant="warning" className="font-mono">
              {effectCounts.own} own
            </Badge>
            <Badge variant="danger" className="font-mono">
              {effectCounts.deny} deny
            </Badge>
          </div>
        }
      />
      {compact ? (
        <div className="shrink-0 border-b border-border p-2">
          <Select value={focusTable} onValueChange={setFocusTable}>
            <SelectTrigger className="h-8 font-mono text-[10.5px]" aria-label="Table to show in matrix">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="font-mono text-[11px]">
                all tables
              </SelectItem>
              {tables.map((table) => (
                <SelectItem key={table.id} value={table.name} className="font-mono text-[11px]">
                  {table.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-auto">
        {tables.length === 0 ? (
          <p className="px-3 py-10 text-center text-[11px] text-muted-foreground">
            {t.empty}
          </p>
        ) : (
          <MatrixTable
            roles={roles}
            tables={tables.map((table) => ({ name: table.name }))}
            compactTable={compact && focusTable !== "all" ? focusTable : undefined}
          />
        )}
      </div>
      <Legend />
    </Panel>
  );
}
