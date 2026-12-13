"use client";

import * as React from "react";
import { ShieldHalf } from "@/components/ui/icons";
import { useStudioStore } from "@/store/useStudioStore";
import { rolesFromActors } from "@/lib/engine/rbac-evaluator";
import { StudioHeader } from "@/components/common/StudioHeader";
import { SplitPane } from "@/components/common/SplitPane";
import { PolicyMatrix } from "@/components/rbac/PolicyMatrix";
import { TokenInspector } from "@/components/rbac/TokenInspector";
import { AuthLifecycleCard } from "@/components/rbac/AuthLifecycleCard";
import { ApiTokensCard } from "@/components/rbac/ApiTokensCard";
import { IdorCard } from "@/components/rbac/IdorCard";
import { Badge } from "@/components/ui/badge";
import { fill, UI_TEXT } from "@/lib/i18n";
import { useCompactLayout } from "@/lib/hooks/use-media-query";

export function RbacStudio() {
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].studios.rbac;
  const tables = useStudioStore((state) => state.tables);
  const actors = useStudioStore((state) => state.actors);
  const tokenMode = useStudioStore((state) => state.tokenMode);
  const policies = useStudioStore((state) => state.policies);

  const roles = React.useMemo(() => rolesFromActors(actors), [actors]);
  const rules = Object.keys(policies).length;

  // One layout tree at a time (the previous CSS-dual-render mounted the
  // matrix, token inspector, and IDOR card twice).
  const compact = useCompactLayout();

  return (
    <div className="flex h-full min-h-0 flex-col">
      <StudioHeader
        icon={<ShieldHalf />}
        title={t.title}
        description={t.desc}
        meta={
          <div className="hidden items-center gap-1.5 lg:flex">
            <Badge variant="muted" className="font-mono">
              {fill(t.rolesCount, { n: roles.length })}
            </Badge>
            <Badge variant="muted" className="font-mono">
              {fill(t.rulesCount, { n: rules })}
            </Badge>
            <Badge
              variant={tokenMode === "valid" ? "success" : tokenMode === "expired" ? "warning" : "danger"}
              className="font-mono"
            >
              {fill(t.tokenMode, { mode: tokenMode })}
            </Badge>
          </div>
        }
      />

      {compact ? (
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2 sm:p-3 3xl:p-4">
          <TokenInspector />
          <AuthLifecycleCard />
          <ApiTokensCard />
          <PolicyMatrix compact />
          <IdorCard compact />
          <PolicyNotes tables={tables.length} actors={actors.length} />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 gap-2 p-2 2xl:gap-3 2xl:p-3 3xl:p-4">
          <SplitPane
            initial={64}
            min={44}
            max={78}
            secondMaxPx={560}
            dividerLabel="Resize security side panel"
            first={<PolicyMatrix />}
            second={
              <div className="flex h-full min-h-0 flex-col gap-2 overflow-y-auto">
                <TokenInspector />
                <AuthLifecycleCard />
                <ApiTokensCard />
                <IdorCard />
                <PolicyNotes tables={tables.length} actors={actors.length} />
              </div>
            }
          />
        </div>
      )}
    </div>
  );
}

function PolicyNotes({ tables, actors }: { tables: number; actors: number }) {
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].rbac;
  const items = [
    { code: "401", tone: "info" as const, title: t.notes401, body: t.notes401Body },
    { code: "403", tone: "warning" as const, title: t.notes403, body: t.notes403Body },
    { code: "200", tone: "success" as const, title: t.notes200, body: t.notes200Body },
  ];

  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
        {t.statusTitle}
      </p>
      <div className="mt-2 space-y-1.5">
        {items.map((item) => (
          <div key={item.code} className="flex items-start gap-2">
            <Badge variant={item.tone} className="mt-0.5 font-mono">
              {item.code}
            </Badge>
            <div className="min-w-0">
              <p className="text-[10px] font-medium text-foreground">{item.title}</p>
              <p className="text-[9.5px] leading-relaxed text-muted-foreground">{item.body}</p>
            </div>
          </div>
        ))}
      </div>
      <p className="mt-2.5 border-t border-border pt-2 text-[9px] leading-relaxed text-muted-foreground">
        {fill(t.notesFoot, { tables, actors })}
      </p>
      <p className="mt-1.5 text-[9px] leading-relaxed text-muted-foreground">{t.notesBypass}</p>
    </div>
  );
}
