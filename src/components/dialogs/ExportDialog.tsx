"use client";

import * as React from "react";
import { Check, Copy, Download, FileCode2, PackageCheck } from "@/components/ui/icons";
import type { ExportBundle } from "@/types/studio";
import { generateExportBundle } from "@/lib/exporter/generators";
import { useStudioStore } from "@/store/useStudioStore";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CodeEditor } from "@/components/common/CodeEditor";
import { copyText, downloadText } from "@/lib/utils";
import { toast } from "@/lib/toast";
import { fill, UI_TEXT } from "@/lib/i18n";

const ARTIFACTS: { key: keyof ExportBundle; label: string; filename: string; language: "sql" | "json" | "text"; note: string }[] = [
  { key: "sqlite", label: "SQLite DDL", filename: "schema.sqlite.sql", language: "sql", note: "PRAGMA + CREATE TABLE" },
  { key: "postgres", label: "Postgres DDL", filename: "schema.postgres.sql", language: "sql", note: "Identity + timestamptz" },
  { key: "openapi", label: "OpenAPI 3.1", filename: "openapi.json", language: "json", note: "Routes, schemas, security" },
  { key: "curl", label: "cURL", filename: "requests.sh", language: "text", note: "Runnable JWT request" },
  { key: "fetch", label: "TS fetch", filename: "client.ts", language: "text", note: "Typed fetch helper" },
  { key: "middleware", label: "Zod + RBAC", filename: "rbac-middleware.ts", language: "text", note: "Express middleware" },
];

export function ExportDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].exportDialog;
  const tables = useStudioStore((state) => state.tables);
  const routes = useStudioStore((state) => state.routes);
  const policies = useStudioStore((state) => state.policies);
  const actors = useStudioStore((state) => state.actors);
  const activeActorId = useStudioStore((state) => state.activeActorId);
  const activeToken = useStudioStore((state) => state.activeToken);
  const selectedRouteId = useStudioStore((state) => state.selectedRouteId);

  const [tab, setTab] = React.useState<keyof ExportBundle>("sqlite");
  const [copied, setCopied] = React.useState<string | null>(null);

  const activeActor = actors.find((actor) => actor.id === activeActorId) ?? null;
  const sampleRoute = routes.find((route) => route.id === selectedRouteId) ?? null;

  const bundle = React.useMemo(
    () => generateExportBundle({ tables, routes, policies, activeActor, token: activeToken, sampleRoute }),
    [tables, routes, policies, activeActor, activeToken, sampleRoute],
  );

  const artifact = ARTIFACTS.find((candidate) => candidate.key === tab) ?? ARTIFACTS[0];

  async function onCopy() {
    const ok = await copyText(bundle[tab]);
    setCopied(ok ? tab : null);
    toast(ok ? "Copied to clipboard" : "Clipboard unavailable", {
      description: ok ? artifact.label : "Select the code and copy it manually.",
      variant: ok ? "success" : "error",
    });
    if (ok) window.setTimeout(() => setCopied(null), 1600);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="h-[min(86dvh,820px)] max-w-[min(96vw,1100px)] 4xl:max-w-[min(96vw,1400px)]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PackageCheck className="size-4 text-primary" />
            {t.title}
          </DialogTitle>
          <DialogDescription>{t.desc}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-5 py-2.5">
          <Badge variant="muted">{fill(UI_TEXT[language].studios.er.tables, { n: tables.length })}</Badge>
          <Badge variant="muted">{routes.length} routes</Badge>
          <Badge variant="muted">{Object.keys(policies).length} policies</Badge>
          <Badge variant="primary">
            {activeActor ? `${activeActor.name} · ${activeActor.role}` : "anonymous"}
          </Badge>
          <span className="ml-auto font-mono text-[9.5px] text-muted-foreground">{t.artifacts[artifact.key].note}</span>
        </div>

        <Tabs
          value={tab}
          onValueChange={(value) => setTab(value as keyof ExportBundle)}
          className="flex min-h-0 min-w-0 flex-1 flex-col gap-0"
        >
          <div className="shrink-0 overflow-x-auto border-b border-border px-4 py-2">
            <TabsList className="h-8 w-max bg-transparent p-0">
              {ARTIFACTS.map((item) => (
                <TabsTrigger key={item.key} value={item.key} className="h-7 px-2.5 text-[11px]">
                  {t.artifacts[item.key].label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          {ARTIFACTS.map((item) => (
            <TabsContent
              key={item.key}
              value={item.key}
              className="mt-0 flex min-h-0 min-w-0 flex-1 flex-col overflow-auto p-3 data-[state=inactive]:hidden"
            >
              <CodeEditor
                value={bundle[item.key]}
                language={item.language}
                readOnly
                height="auto"
                minHeight="0px"
                className="shrink-0"
                ariaLabel={`${t.artifacts[item.key].label} export`}
              />
            </TabsContent>
          ))}
        </Tabs>

        <DialogFooter className="justify-between">
          <span className="hidden items-center gap-1.5 font-mono text-[9.5px] text-muted-foreground sm:flex">
            <FileCode2 className="size-3.5" />
            {bundle[tab].split("\n").length} lines
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => void onCopy()}>
              {copied === tab ? <Check className="text-success" /> : <Copy />}
              {copied === tab ? t.copied : "Copy"}
            </Button>
            <Button
              size="sm"
              onClick={() => {
                downloadText(artifact.filename, bundle[tab]);
                toast("Download started", { description: artifact.filename, variant: "success" });
              }}
            >
              <Download />
              {t.download}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
