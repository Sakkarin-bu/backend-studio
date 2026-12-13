"use client";

import * as React from "react";
import { Braces, ListTree, PlayCircle, Send, Settings2 } from "@/components/ui/icons";
import { useStudioStore } from "@/store/useStudioStore";
import { StudioHeader } from "@/components/common/StudioHeader";
import { SplitPane } from "@/components/common/SplitPane";
import { ApiRouteList } from "@/components/api/ApiRouteList";
import { RequestRunner } from "@/components/api/RequestRunner";
import { ScenariosPanel } from "@/components/api/ScenariosPanel";
import { RouteConfig } from "@/components/api/RouteConfig";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { fill, UI_TEXT } from "@/lib/i18n";
import { useCompactLayout } from "@/lib/hooks/use-media-query";

export function ApiStudio() {
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].studios.api;
  const ts = UI_TEXT[language].scenarios;
  const routes = useStudioStore((state) => state.routes);
  const selectedRouteId = useStudioStore((state) => state.selectedRouteId);
  const setSelectedRouteId = useStudioStore((state) => state.setSelectedRouteId);
  const swStatus = useStudioStore((state) => state.swStatus);

  const compact = useCompactLayout();
  const [mode, setMode] = React.useState<"runner" | "scenarios">("runner");
  const [routesOpen, setRoutesOpen] = React.useState(false);
  const [configOpen, setConfigOpen] = React.useState(false);

  const route = routes.find((candidate) => candidate.id === selectedRouteId) ?? null;
  const enabledCount = routes.filter((candidate) => candidate.enabled).length;
  // Keyed by route identity only: editing method/path/kind in the config must
  // not remount (and wipe) the runner's typed id, body, and last response.
  const routeKey = route?.id ?? "none";

  function selectRoute(id: string) {
    setSelectedRouteId(id);
    setRoutesOpen(false);
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <StudioHeader
        icon={<Braces />}
        title={t.title}
        description={t.desc}
        meta={
          <div className="hidden items-center gap-1.5 lg:flex">
            <Badge variant="muted" className="font-mono">
              {fill(t.routesCount, { n: routes.length })}
            </Badge>
            <Badge variant="success" className="font-mono">
              {fill(t.enabledCount, { n: enabledCount })}
            </Badge>
            <Badge variant={swStatus.controlled ? "primary" : "warning"} className="font-mono">
              {swStatus.controlled ? t.swBridge : t.directExecutor}
            </Badge>
          </div>
        }
        actions={
          <div className="flex items-center gap-1.5">
            <div className="flex items-center gap-0.5 rounded-md border border-border bg-surface-sunken p-0.5">
              <Button
                size="sm"
                variant={mode === "runner" ? "default" : "ghost"}
                className="h-6 gap-1 px-2 text-[10px]"
                onClick={() => setMode("runner")}
              >
                <Send className="size-3" />
                <span className="hidden sm:inline">{ts.tabRunner}</span>
              </Button>
              <Button
                size="sm"
                variant={mode === "scenarios" ? "default" : "ghost"}
                className="h-6 gap-1 px-2 text-[10px]"
                onClick={() => setMode("scenarios")}
              >
                <PlayCircle className="size-3" />
                <span className="hidden sm:inline">{ts.tabScenarios}</span>
              </Button>
            </div>
            {compact && mode === "runner" ? (
              <>
                <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setRoutesOpen(true)}>
                  <ListTree />
                  {t.routesBtn}
                </Button>
                <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setConfigOpen(true)} disabled={!route}>
                  <Settings2 />
                  {t.configureBtn}
                </Button>
              </>
            ) : null}
          </div>
        }
      />

      {mode === "scenarios" ? (
        <div className="min-h-0 flex-1">
          <ScenariosPanel />
        </div>
      ) : compact ? (
        <>
          <div className="min-h-0 flex-1">
            <RequestRunner key={routeKey} route={route} />
          </div>
          <Sheet open={routesOpen} onOpenChange={setRoutesOpen}>
            <SheetContent side="left" className="w-full p-0 sm:max-w-[340px]">
              <SheetTitle className="sr-only">Endpoint list</SheetTitle>
              <SheetDescription className="sr-only">Choose an endpoint to run.</SheetDescription>
              <div className="flex h-11 shrink-0 items-center border-b border-border px-4 pr-12">
                <span className="text-[12px] font-semibold text-foreground">{t.endpoints}</span>
              </div>
              <div className="flex min-h-0 flex-1 flex-col">
                <ApiRouteList
                  selectedRouteId={selectedRouteId}
                  onSelect={selectRoute}
                  className="flex-1 border-r-0"
                />
              </div>
            </SheetContent>
          </Sheet>
          <Sheet open={configOpen} onOpenChange={setConfigOpen}>
            <SheetContent side="right" className="w-full p-0 sm:max-w-[380px]">
              <SheetTitle className="sr-only">Endpoint configuration</SheetTitle>
              <SheetDescription className="sr-only">
                Configure latency, faults, nested bindings, hidden fields, and deletion.
              </SheetDescription>
              <div className="flex h-11 shrink-0 items-center border-b border-border px-4 pr-12">
                <span className="text-[12px] font-semibold text-foreground">{t.configureEndpoint}</span>
              </div>
              <div className="flex min-h-0 flex-1 flex-col">
                <RouteConfig route={route} />
              </div>
            </SheetContent>
          </Sheet>
        </>
      ) : (
        <SplitPane
          initial={69}
          min={52}
          max={84}
          secondMaxPx={560}
          dividerLabel="Resize endpoint configuration"
          first={
            <div className="flex h-full min-h-0">
              <ApiRouteList
                selectedRouteId={selectedRouteId}
                onSelect={setSelectedRouteId}
                className="w-[216px] shrink-0 border-r xl:w-[272px] 3xl:w-[320px]"
              />
              <div className="min-w-0 flex-1">
                <RequestRunner key={routeKey} route={route} />
              </div>
            </div>
          }
          second={<RouteConfig key={route?.id ?? "none"} route={route} />}
        />
      )}
    </div>
  );
}
