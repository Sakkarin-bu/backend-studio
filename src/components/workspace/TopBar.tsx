"use client";

import * as React from "react";
import {
  Boxes,
  ChevronRight,
  Database,
  Download,
  History,
  LogOut,
  Settings2,
  MoreHorizontal,
  Monitor,
  PanelLeftClose,
  PanelLeftOpen,
  Redo2,
  ScrollText,
  Undo2,
} from "@/components/ui/icons";
import { useStudioStore } from "@/store/useStudioStore";
import { navItemFor } from "@/components/workspace/nav-items";
import { ThemeToggle } from "@/components/workspace/ThemeToggle";
import { ServerConnectionDialog } from "@/components/workspace/ServerConnectionDialog";
import { ActorSwitcher } from "@/components/workspace/ActorSwitcher";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatBytes, formatRelativeTime, cn } from "@/lib/utils";
import { fill, UI_TEXT } from "@/lib/i18n";

/**
 * On small screens Undo/Redo fold into this menu so the primary actions
 * (trace/history/export/language/theme/avatar) stay visible in the bar.
 */
function MobileMoreMenu({
  onOpenExport,
  onOpenSnapshots,
}: {
  onOpenExport: () => void;
  onOpenSnapshots: () => void;
}) {
  const language = useStudioStore((state) => state.language);
  const th = language === "th";
  const tb = UI_TEXT[language].topbar;
  const undoStack = useStudioStore((state) => state.undoStack);
  const redoStack = useStudioStore((state) => state.redoStack);
  const undoAction = useStudioStore((state) => state.undo);
  const redoAction = useStudioStore((state) => state.redo);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground md:hidden"
          aria-label={th ? "เพิ่มเติม" : "More"}
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem
          disabled={undoStack.length === 0}
          onSelect={() => void undoAction()}
        >
          <Undo2 />
          <span className="flex-1">{tb.undo}</span>
          {undoStack.length > 0 ? (
            <span className="max-w-24 truncate text-[9px] text-muted-foreground">
              {undoStack[undoStack.length - 1].label}
            </span>
          ) : null}
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={redoStack.length === 0}
          onSelect={() => void redoAction()}
        >
          <Redo2 />
          <span className="flex-1">{tb.redo}</span>
          {redoStack.length > 0 ? (
            <span className="max-w-24 truncate text-[9px] text-muted-foreground">
              {redoStack[redoStack.length - 1].label}
            </span>
          ) : null}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onOpenExport}>
          <Download />
          {tb.export}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onOpenSnapshots}>
          <History />
          {tb.snapshotsTitle}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function TopBar({
  onOpenExport,
  onOpenSnapshots,
}: {
  onOpenExport: () => void;
  onOpenSnapshots: () => void;
}) {
  const view = useStudioStore((state) => state.view);
  const swStatus = useStudioStore((state) => state.swStatus);
  const dbSize = useStudioStore((state) => state.dbSize);
  const lastSavedAt = useStudioStore((state) => state.lastSavedAt);
  const lastSaveError = useStudioStore((state) => state.lastSaveError);
  const traces = useStudioStore((state) => state.traces);
  const traceOpen = useStudioStore((state) => state.traceOpen);
  const setTraceOpen = useStudioStore((state) => state.setTraceOpen);
  const navCollapsed = useStudioStore((state) => state.navCollapsed);
  const setNavCollapsed = useStudioStore((state) => state.setNavCollapsed);

  const language = useStudioStore((state) => state.language);
  const setLanguage = useStudioStore((state) => state.setLanguage);
  const undoStack = useStudioStore((state) => state.undoStack);
  const redoStack = useStudioStore((state) => state.redoStack);
  const undoAction = useStudioStore((state) => state.undo);
  const redoAction = useStudioStore((state) => state.redo);
  const runtimeMode = useStudioStore((state) => state.runtimeMode);
  const setRuntimeMode = useStudioStore((state) => state.setRuntimeMode);
  const serverUser = useStudioStore((state) => state.serverUser);
  const serverLogout = useStudioStore((state) => state.serverLogout);
  const [connOpen, setConnOpen] = React.useState(false);
  const tb = UI_TEXT[language].topbar;
  const sm = UI_TEXT[language].serverMode;
  const studio = navItemFor(view, language);
  const errors = traces.filter((trace) => trace.status >= 400).length;
  const persistenceHealthy = !lastSaveError;

  const wasmTone = "bg-success";
  const swTone = swStatus.controlled
    ? "bg-success"
    : swStatus.registered
      ? "bg-warning"
      : swStatus.supported
        ? "bg-muted-foreground/50"
        : "bg-danger";
  const swLabel = swStatus.controlled
    ? "Service worker intercepting /mock-api/*"
    : swStatus.registered
      ? "Service worker registered, waiting for control"
      : swStatus.supported
        ? "Service worker unavailable — direct executor fallback"
        : "Service worker unsupported in this browser";

  return (
    <TooltipProvider delayDuration={250}>
      <header className="relative flex h-[52px] shrink-0 items-center gap-1.5 overflow-hidden border-b border-border bg-background/95 px-2 backdrop-blur supports-[backdrop-filter]:bg-background/85 short:h-[44px] sm:px-3 3xl:h-[56px] 3xl:px-5 md:grid md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:overflow-visible">
        <div className="relative z-20 flex h-full shrink-0 items-center gap-2 bg-background pr-2 shadow-[6px_0_10px_-6px_rgba(0,0,0,0.45)] md:bg-transparent md:pr-0 md:shadow-none">
          <div className="relative flex size-7 items-center justify-center rounded-[7px] bg-gradient-to-br from-[#46a381] to-[#2f7a5c] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.25)] 3xl:size-8">
            <Boxes className="size-4" />
          </div>
          <span className="hidden rounded border border-border bg-surface-sunken px-1 py-px font-mono text-[8.5px] uppercase tracking-[0.1em] text-muted-foreground sm:inline">
            local
          </span>
        <div className="mx-1 hidden h-6 w-px bg-border lg:block" />

        <div className="hidden min-w-0 items-center gap-1.5 lg:flex">
          <Badge variant="outline" className="gap-1 border-border/80 bg-card font-mono text-[9.5px]">
            <span className={cn("size-1.5 rounded-full", wasmTone)} />
            {tb.sqliteReady}
          </Badge>
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge variant="outline" className="gap-1 border-border/80 bg-card font-mono text-[9.5px]">
                <span className={cn("size-1.5 rounded-full", swTone)} />
                {swStatus.controlled ? tb.swActive : swStatus.registered ? tb.swRegistered : tb.swOff}
              </Badge>
            </TooltipTrigger>
            <TooltipContent side="bottom">{swLabel}</TooltipContent>
          </Tooltip>
          <span className="hidden font-mono text-[9.5px] text-muted-foreground xl:inline">
            {formatBytes(dbSize)}
          </span>
          <span
            className={cn(
              "hidden items-center gap-1 font-mono text-[9.5px] xl:flex",
              persistenceHealthy ? "text-muted-foreground" : "text-danger",
            )}
            title={lastSaveError ?? "Binary snapshots persist to IndexedDB"}
          >
            <span className={cn("size-1 rounded-full", persistenceHealthy ? "bg-success" : "bg-danger")} />
            {lastSaveError ? "save failed" : lastSavedAt ? `saved ${formatRelativeTime(lastSavedAt)}` : "idle"}
          </span>
        </div>
        </div>

        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:contents">
        <div className="flex shrink-0 items-center gap-1.5 justify-self-center">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={undoStack.length === 0}
                onClick={() => void undoAction()}
                className="shrink-0 text-muted-foreground"
                aria-label={tb.undo}
              >
                <Undo2 />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {undoStack.length > 0 ? `${tb.undo}: ${undoStack[undoStack.length - 1].label}` : tb.undo}
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={redoStack.length === 0}
                onClick={() => void redoAction()}
                className="shrink-0 text-muted-foreground"
                aria-label={tb.redo}
              >
                <Redo2 />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {redoStack.length > 0 ? `${tb.redo}: ${redoStack[redoStack.length - 1].label}` : tb.redo}
            </TooltipContent>
          </Tooltip>

          <div className="mx-0.5 hidden h-5 w-px bg-border md:block" />

          <div className="hidden items-center gap-1 text-[10.5px] text-muted-foreground md:flex">
            <studio.icon className="size-3.5" />
            <span className="font-medium text-foreground">{studio.label}</span>
            <ChevronRight className="size-3 text-muted-foreground/50 lg:hidden" />
          </div>

          <div className="mx-0.5 h-5 w-px bg-border" />

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={traceOpen ? "soft" : "ghost"}
                size="sm"
                onClick={() => setTraceOpen(!traceOpen)}
                className="relative gap-1.5 px-2 text-muted-foreground"
                aria-label={tb.traceTitle}
              >
                <ScrollText />
                <span className="text-[11px] font-medium">{tb.trace}</span>
                {traces.length > 0 ? (
                  <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-secondary px-1 font-mono text-[8.5px] tabular">
                    {traces.length}
                  </span>
                ) : null}
                {errors > 0 ? (
                  <span className="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-danger ring-2 ring-background" />
                ) : null}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {traces.length} request trace{traces.length === 1 ? "" : "s"} · {errors} failed
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={onOpenSnapshots}
                className="text-muted-foreground"
                aria-label={tb.snapshotsTitle}
              >
                <History />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">{tb.snapshotsTitle}</TooltipContent>
          </Tooltip>

          <div
            className="flex shrink-0 items-center gap-0.5 rounded-md border border-border bg-surface-sunken p-0.5"
            role="group"
            aria-label={`${sm.modeLocal} / ${sm.modeServer}`}
          >
            <Button
              size="sm"
              variant={runtimeMode === "local" ? "default" : "ghost"}
              className="h-6 gap-1 px-2 text-[10px]"
              onClick={() => setRuntimeMode("local")}
              aria-label={sm.modeLocal}
            >
              <Monitor className="size-3.5" />
              <span>{sm.modeLocal}</span>
            </Button>
            <Button
              size="sm"
              variant={runtimeMode === "server" ? "default" : "ghost"}
              className="h-6 gap-1 px-2 text-[10px]"
              onClick={() => setRuntimeMode("server")}
              aria-label={sm.modeServer}
            >
              <Database className="size-3.5" />
              <span>{sm.modeServer}</span>
            </Button>
          </div>

          {runtimeMode === "server" ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-[10px] text-muted-foreground"
              aria-label={sm.connectionBtn}
              onClick={() => setConnOpen(true)}
            >
              <Settings2 className="size-3.5" />
              {sm.connectionBtn}
            </Button>
          ) : null}

          {runtimeMode === "server" && serverUser ? (
            <>
              <span
                className="hidden max-w-[150px] truncate text-[10px] text-muted-foreground lg:inline"
                title={serverUser.email}
              >
                {fill(sm.signedInAs, { name: serverUser.name })}
              </span>
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground"
                aria-label={sm.logoutBtn}
                onClick={() => void serverLogout()}
              >
                <LogOut />
              </Button>
            </>
          ) : null}

          <Button
            variant="outline"
            size="sm"
            onClick={onOpenExport}
            className="gap-1.5 px-2.5"
            aria-label={tb.export}
          >
            <Download />
            <span className="text-[11px]">{tb.export}</span>
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => setLanguage(language === "en" ? "th" : "en")}
            className="h-8 px-2 font-mono text-[10px] font-bold text-muted-foreground"
            aria-label={tb.languageTitle}
            title={language === "en" ? "เปลี่ยนเป็นภาษาไทย" : "Switch to English"}
          >
            {language === "en" ? "ไทย" : "EN"}
          </Button>

          <ThemeToggle />

          <MobileMoreMenu onOpenExport={onOpenExport} onOpenSnapshots={onOpenSnapshots} />

        </div>

        <div className="flex shrink-0 items-center gap-1.5 justify-self-end">
          <div className="mx-0.5 h-5 w-px bg-border" />

          <ActorSwitcher />

            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setNavCollapsed(!navCollapsed)}
              aria-label={navCollapsed ? tb.navExpand : tb.navCollapse}
              className="shrink-0 text-muted-foreground"
            >
              {navCollapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            </Button>
        </div>
        </div>
      </header>
      <ServerConnectionDialog open={connOpen} onOpenChange={setConnOpen} />
    </TooltipProvider>
  );
}
