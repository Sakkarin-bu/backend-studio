"use client";

import * as React from "react";
import {
  AlertTriangle,
  Bug,
  CheckCircle2,
  ChevronRight,
  Loader2,
  Lock,
  PlayCircle,
  ShieldAlert,
  ShieldCheck,
} from "@/components/ui/icons";
import { useStudioStore } from "@/store/useStudioStore";
import { Panel, PanelHeader } from "@/components/common/Panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { UI_TEXT } from "@/lib/i18n";

export function IdorCard({ compact = false }: { compact?: boolean }) {
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].idor;
  const runIdorProbe = useStudioStore((state) => state.runIdorProbe);
  const lastIdorResult = useStudioStore((state) => state.lastIdorResult);
  const actors = useStudioStore((state) => state.actors);
  const [running, setRunning] = React.useState(false);
  const [open, setOpen] = React.useState(false);

  const victim = lastIdorResult
    ? actors.find((actor) => String(actor.userId) === String(lastIdorResult.ownerId)) ?? null
    : null;

  async function run() {
    setRunning(true);
    try {
      const result = await runIdorProbe();
      if (result) setOpen(true);
    } finally {
      setRunning(false);
    }
  }

  return (
    <>
      <Panel>
        <PanelHeader
          dense
          icon={<Bug />}
          title="IDOR probe"
          description={t.desc}
          actions={
            <Badge variant="outline" className="font-mono">
              PATCH /courses/:id
            </Badge>
          }
        />
        <div className="space-y-2 p-2.5">
          <p className="text-[9.5px] leading-relaxed text-muted-foreground">{t.intro}</p>

          <div className="rounded border border-border bg-surface-sunken px-2 py-1.5 font-mono text-[9px] leading-relaxed text-muted-foreground">
            <span className="text-warning">PATCH</span> /mock-api/courses/&lt;someone-elses-id&gt;
            <br />
            <span className="text-muted-foreground">body:</span> {"{ title: \"IDOR probe …\" }"}
          </div>

          <Button
            size="sm"
            variant={compact ? "soft" : "default"}
            className="h-7 w-full gap-1.5 text-[10px]"
            onClick={() => void run()}
            disabled={running}
          >
            {running ? <Loader2 className="animate-spin" /> : <PlayCircle />}
            {running ? "Running probe" : lastIdorResult ? "Run probe again" : "Run IDOR probe"}
          </Button>

          {lastIdorResult ? (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className={cn(
                "focus-ring w-full rounded-md border px-2 py-1.5 text-left transition-colors",
                lastIdorResult.safe
                  ? "border-success/35 bg-success-soft/45 hover:bg-success-soft/65"
                  : "border-danger/35 bg-danger-soft/45 hover:bg-danger-soft/65",
              )}
            >
              <span className="flex items-center gap-1.5">
                {lastIdorResult.safe ? (
                  <ShieldCheck className="size-3 text-success" />
                ) : (
                  <ShieldAlert className="size-3 text-danger" />
                )}
                <span className="text-[10px] font-semibold text-foreground">
                  {lastIdorResult.safe ? t.blockedOk : t.vulnerable}
                </span>
                <Badge
                  variant={lastIdorResult.safe ? "success" : "danger"}
                  className="ml-auto px-1.5 py-0 font-mono text-[8.5px]"
                >
                  {lastIdorResult.status}
                </Badge>
                <ChevronRight className="size-3 text-muted-foreground" />
              </span>
              <span className="mt-0.5 block text-[9px] leading-relaxed text-muted-foreground">
                {lastIdorResult.message}
              </span>
            </button>
          ) : (
            <p className="flex items-center gap-1 text-[9px] text-muted-foreground">
              <Lock className="size-2.5" />
              {t.noProbe}
            </p>
          )}
        </div>
      </Panel>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {lastIdorResult?.safe ? (
                <ShieldCheck className="size-4 text-success" />
              ) : (
                <ShieldAlert className="size-4 text-danger" />
              )}
              {lastIdorResult?.safe ? t.safeTitle : t.unsafeTitle}
            </DialogTitle>
            <DialogDescription>{lastIdorResult?.safe ? t.safeDesc : t.unsafeDesc}</DialogDescription>
          </DialogHeader>

          {lastIdorResult ? (
            <div className="space-y-3 px-5 py-4">
              <div
                className={cn(
                  "rounded-md border px-3 py-2",
                  lastIdorResult.safe
                    ? "border-success/35 bg-success-soft/40"
                    : "border-danger/35 bg-danger-soft/40",
                )}
              >
                <p className="text-[11px] font-medium text-foreground">{lastIdorResult.message}</p>
                <p className="mt-1 font-mono text-[9px] text-muted-foreground">
                  HTTP {lastIdorResult.status} · {new Date(lastIdorResult.at).toLocaleTimeString()}
                </p>
              </div>

              <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1.5 font-mono text-[10px]">
                <dt className="text-muted-foreground">table</dt>
                <dd>{lastIdorResult.table}</dd>
                <dt className="text-muted-foreground">record id</dt>
                <dd>{String(lastIdorResult.recordId)}</dd>
                <dt className="text-muted-foreground">owner id</dt>
                <dd>
                  {String(lastIdorResult.ownerId)}
                  {victim ? ` · ${victim.name}` : ""}
                </dd>
                <dt className="text-muted-foreground">actor</dt>
                <dd>
                  {lastIdorResult.actorName} · {lastIdorResult.actorRole}
                </dd>
              </dl>

              <div className="space-y-1.5 rounded-md border border-border bg-surface-sunken/50 p-2.5">
                <p className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                  {t.chainTitle}
                </p>
                {[
                  t.chain1,
                  t.chain2,
                  t.chain3,
                  lastIdorResult.safe ? t.chainSafe : t.chainUnsafe,
                ].map((line, index) => (
                  <p key={line} className="flex items-start gap-1.5 text-[9.5px] leading-relaxed">
                    <span className="mt-0.5 flex size-3.5 shrink-0 items-center justify-center rounded-full bg-card font-mono text-[7.5px] text-muted-foreground">
                      {index + 1}
                    </span>
                    <span className={cn(index === 3 && !lastIdorResult.safe && "text-danger")}>{line}</span>
                  </p>
                ))}
              </div>

              <p className="flex items-start gap-1.5 rounded border border-border bg-card px-2 py-1.5 text-[9.5px] leading-relaxed text-muted-foreground">
                <AlertTriangle className="mt-0.5 size-3 shrink-0 text-warning" />
                {t.foot}
              </p>
            </div>
          ) : null}

          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
              {UI_TEXT[language].common.close}
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setOpen(false);
                void run();
              }}
              disabled={running}
            >
              {running ? <Loader2 className="animate-spin" /> : <PlayCircle />}
              Run again
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
