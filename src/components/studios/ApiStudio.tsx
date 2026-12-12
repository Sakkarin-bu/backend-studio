"use client";

import * as React from "react";
import { Braces, ListTree, Settings2 } from "@/components/ui/icons";
import { useStudioStore } from "@/store/useStudioStore";
import { StudioHeader } from "@/components/common/StudioHeader";
import { SplitPane } from "@/components/common/SplitPane";
import { ApiRouteList } from "@/components/api/ApiRouteList";
import { RequestRunner } from "@/components/api/RequestRunner";
import { RouteConfig } from "@/components/api/RouteConfig";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { fill, UI_TEXT } from "@/lib/i18n";

export function ApiStudio() {
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].studios.api;
  const routes = useStudioStore((state) => state.routes);
  const selectedRouteId = useStudioStore((state) => state.selectedRouteId);
  const setSelectedRouteId = useStudioStore((state) => state.setSelectedRouteId);
  const swStatus = useStudioStore((state) => state.swStatus);

  const [compact, setCompact] = React.useState(false);
  const [routesOpen, setRoutesOpen] = React.useState(false);
  const [configOpen, setConfigOpen] = React.useState(false);

  React.useEffect(() => {
    const query = window.matchMedia("(max-width: 1023px)");
    const apply = () => setCompact(query.matches);
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);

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
          compact ? (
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
          ) : null
        }
      />

      {compact ? (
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
          dividerLabel="Resize endpoint configuration"
          first={
            <div className="flex h-full min-h-0">
              <ApiRouteList
                selectedRouteId={selectedRouteId}
                onSelect={setSelectedRouteId}
                className="w-[216px] shrink-0 border-r xl:w-[272px]"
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
