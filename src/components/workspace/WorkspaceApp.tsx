"use client";

import * as React from "react";
import { AlertTriangle, Boxes, Loader2, RefreshCw } from "@/components/ui/icons";
import { useStudioStore } from "@/store/useStudioStore";
import { TopBar } from "@/components/workspace/TopBar";
import { NavRail } from "@/components/workspace/NavRail";
import { BottomNav } from "@/components/workspace/BottomNav";
import { TraceDrawer } from "@/components/workspace/TraceDrawer";
import { ExportDialog } from "@/components/dialogs/ExportDialog";
import { SnapshotDialog } from "@/components/dialogs/SnapshotDialog";
import { ErStudio } from "@/components/studios/ErStudio";
import { ApiStudio } from "@/components/studios/ApiStudio";
import { RbacStudio } from "@/components/studios/RbacStudio";
import { DataStudio } from "@/components/studios/DataStudio";
import { Button } from "@/components/ui/button";
import { NAV_ITEMS, navItemsFor } from "@/components/workspace/nav-items";
import { detectLanguage, UI_TEXT } from "@/lib/i18n";
import { StudioBoundary } from "@/components/common/StudioBoundary";
import { ServerGate } from "@/components/workspace/ServerGate";
import { clearWorkspace } from "@/lib/db/indexeddb-store";

function BootScreen({ error, onRetry }: { error: string | null; onRetry: () => void }) {
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].boot;
  const [step, setStep] = React.useState(0);
  const [confirmFresh, setConfirmFresh] = React.useState(false);
  const [resetting, setResetting] = React.useState(false);

  async function startFresh() {
    if (!confirmFresh) {
      setConfirmFresh(true);
      return;
    }
    setResetting(true);
    try {
      // Drop the saved blob + metadata; a reload then seeds the starter
      // workspace. This is the only escape from a boot loop.
      await clearWorkspace();
    } finally {
      window.location.reload();
    }
  }

  React.useEffect(() => {
    if (error) return;
    const timer = window.setInterval(() => {
      setStep((current) => (current + 1) % t.steps.length);
    }, 1400);
    return () => window.clearInterval(timer);
  }, [error]);

  return (
    <div className="grid-dots relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-background px-6">
      <div className="pointer-events-none absolute -top-32 left-1/2 size-[520px] -translate-x-1/2 rounded-full bg-primary/10 blur-3xl" />
      <div className="relative w-full max-w-md">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="relative flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#46a381] to-[#2f7a5c] text-white shadow-[0_20px_50px_-20px_rgba(58,143,110,0.75)]">
            <Boxes className="size-7" />
            <span className="absolute -right-1 -top-1 size-3 rounded-full border-2 border-background bg-success" />
          </div>
          <h1 className="mt-4 text-[22px] font-semibold tracking-[-0.03em] text-foreground">Backend Studio</h1>
          <p className="mt-1.5 max-w-sm text-[12px] leading-relaxed text-muted-foreground">{t.subtitle}</p>
        </div>

        {error ? (
          <div className="rounded-xl border border-danger/40 bg-danger-soft/40 p-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-danger" />
              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] font-medium text-foreground">{t.failedTitle}</p>
                <p className="mt-1 break-words font-mono text-[10.5px] leading-relaxed text-muted-foreground">
                  {error}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Button variant="outline" size="sm" onClick={onRetry} disabled={resetting}>
                    <RefreshCw />
                    {t.retry}
                  </Button>
                  <Button
                    variant={confirmFresh ? "destructive" : "ghost"}
                    size="sm"
                    onClick={() => void startFresh()}
                    disabled={resetting}
                  >
                    {resetting ? <Loader2 className="animate-spin" /> : null}
                    {t.startFresh}
                  </Button>
                </div>
                <p className="mt-2 text-[10.5px] leading-relaxed text-muted-foreground">
                  {t.startFreshHint}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-1.5">
            {t.steps.map((item, index) => {
              const done = index < step;
              const active = index === step;
              return (
                <div
                  key={item.label}
                  className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 transition-colors ${
                    active
                      ? "border-primary/35 bg-primary-soft/30"
                      : done
                        ? "border-border bg-card/60"
                        : "border-transparent bg-transparent opacity-55"
                  }`}
                >
                  <span
                    className={`flex size-5 shrink-0 items-center justify-center rounded-full ${
                      done
                        ? "bg-success-soft text-success-soft-foreground"
                        : active
                          ? "bg-primary-soft text-primary-soft-foreground"
                          : "bg-secondary text-muted-foreground"
                    }`}
                  >
                    {active ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : done ? (
                      <span className="text-[9px] font-bold">✓</span>
                    ) : (
                      <span className="font-mono text-[8.5px]">{index + 1}</span>
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11.5px] font-medium text-foreground">{item.label}</p>
                    <p className="truncate font-mono text-[9.5px] text-muted-foreground">{item.detail}</p>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <p className="mt-6 text-center font-mono text-[9.5px] leading-relaxed text-muted-foreground">{t.foot}</p>
      </div>
    </div>
  );
}

export function WorkspaceApp() {
  const initialized = useStudioStore((state) => state.initialized);
  const bootError = useStudioStore((state) => state.bootError);
  const initialize = useStudioStore((state) => state.initialize);
  const language = useStudioStore((state) => state.language);
  const view = useStudioStore((state) => state.view);
  const setView = useStudioStore((state) => state.setView);
  const runtimeMode = useStudioStore((state) => state.runtimeMode);
  const serverAuthStatus = useStudioStore((state) => state.serverAuthStatus);

  const [exportOpen, setExportOpen] = React.useState(false);
  const [snapshotsOpen, setSnapshotsOpen] = React.useState(false);
  // Studios mount lazily on first visit, then stay mounted (keep-alive):
  // boot paints only the ER studio instead of all four workspaces at once.
  const [visitedViews, setVisitedViews] = React.useState<Record<string, boolean>>({ er: true });

  React.useEffect(() => {
    void initialize();
  }, [initialize]);

  // First paint uses English; apply the detected/stored language right away.
  React.useEffect(() => {
    useStudioStore.getState().setLanguage(detectLanguage());
  }, []);

  React.useEffect(() => {
    setVisitedViews((current) => (current[view] ? current : { ...current, [view]: true }));
  }, [view]);

  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const editable =
        target &&
        (target.closest("input, textarea, select, [contenteditable=true], .cm-editor") ||
          target.getAttribute("role") === "textbox");
      if (event.ctrlKey || event.metaKey) {
        const key = event.key.toLowerCase();
        if (!editable && (key === "z" || key === "y")) {
          event.preventDefault();
          if (key === "y" || event.shiftKey) {
            void useStudioStore.getState().redo();
          } else {
            void useStudioStore.getState().undo();
          }
        }
        return;
      }
      if (editable) return;
      const match = NAV_ITEMS.find((item) => item.kbd === event.key);
      if (match) {
        event.preventDefault();
        setView(match.id);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setView]);

  React.useEffect(() => {
    function flush() {
      void useStudioStore.getState().flushPersistence();
    }
    function onVisibility() {
      if (document.visibilityState === "hidden") flush();
    }
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  if (!initialized) {
    return (
      <BootScreen error={bootError} onRetry={() => window.location.reload()} />
    );
  }

  if (runtimeMode === "server" && serverAuthStatus === "unknown") {
    return <BootScreen error={null} onRetry={() => window.location.reload()} />;
  }
  if (runtimeMode === "server" && serverAuthStatus !== "authed") {
    return <ServerGate />;
  }

  return (
    <>
    <div className="hinge-safe relative flex h-dvh flex-col overflow-hidden bg-background">
      <TopBar onOpenExport={() => setExportOpen(true)} onOpenSnapshots={() => setSnapshotsOpen(true)} />
      <div className="flex min-h-0 flex-1">
        <NavRail />
        <main
          className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden pb-[52px] md:pb-0"
          aria-label={navItemsFor(language).find((item) => item.id === view)?.label}
        >
          {/* Studios stay mounted once visited (keep-alive) so switching tabs
              never unmounts a workspace: request drafts, last responses, SQL
              text, grid paging, and editor drafts all survive a round trip.
              Inactive studios are display:none, which also removes them from
              tab order. Unvisited studios are not mounted at all (boot cost). */}
          {visitedViews.er ? (
            <div
              aria-hidden={view !== "er"}
              className={view === "er" ? "flex min-h-0 min-w-0 flex-1 flex-col" : "hidden"}
            >
              <StudioBoundary name="ER & Schema">
                <ErStudio />
              </StudioBoundary>
            </div>
          ) : null}
          {visitedViews.api ? (
            <div
              aria-hidden={view !== "api"}
              className={view === "api" ? "flex min-h-0 min-w-0 flex-1 flex-col" : "hidden"}
            >
              <StudioBoundary name="API & Requests">
                <ApiStudio />
              </StudioBoundary>
            </div>
          ) : null}
          {visitedViews.rbac ? (
            <div
              aria-hidden={view !== "rbac"}
              className={view === "rbac" ? "flex min-h-0 min-w-0 flex-1 flex-col" : "hidden"}
            >
              <StudioBoundary name="RBAC & Security">
                <RbacStudio />
              </StudioBoundary>
            </div>
          ) : null}
          {visitedViews.data ? (
            <div
              aria-hidden={view !== "data"}
              className={view === "data" ? "flex min-h-0 min-w-0 flex-1 flex-col" : "hidden"}
            >
              <StudioBoundary name="Live Data & SQL">
                <DataStudio />
              </StudioBoundary>
            </div>
          ) : null}
        </main>
      </div>
      <BottomNav />
      <TraceDrawer />
      <ExportDialog open={exportOpen} onOpenChange={setExportOpen} />
      <SnapshotDialog open={snapshotsOpen} onOpenChange={setSnapshotsOpen} />
    </div>
    </>
  );
}
