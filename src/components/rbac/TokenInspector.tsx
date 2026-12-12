"use client";

import * as React from "react";
import {
  Check,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldQuestion,
  UserRound,
} from "@/components/ui/icons";
import type { JwtClaims, TokenMode } from "@/types/studio";
import { decodeActiveToken, useStudioStore } from "@/store/useStudioStore";
import { Panel, PanelHeader } from "@/components/common/Panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { isBypassActor } from "@/lib/engine/rbac-evaluator";
import { cn } from "@/lib/utils";
import { fill, UI_TEXT } from "@/lib/i18n";
import { toast } from "@/lib/toast";

const TOKEN_MODES: { id: TokenMode; label: string; hint: string }[] = [
  { id: "valid", label: "Valid", hint: "Correct HMAC signature and unexpired" },
  { id: "expired", label: "Expired", hint: "Signed correctly, but exp is in the past" },
  { id: "tampered", label: "Tampered", hint: "Signed with the wrong secret" },
];

const TOKEN_BADGE: Record<TokenMode, "success" | "warning" | "danger"> = {
  valid: "success",
  expired: "warning",
  tampered: "danger",
};

async function copyText(value: string, label: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast(`${label} copied`, { variant: "success" });
  } catch (error) {
    toast("Clipboard unavailable", {
      description: error instanceof Error ? error.message : String(error),
      variant: "error",
    });
  }
}

function AddActorDialog({
  open,
  onOpenChange,
  suggestedId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  suggestedId: number;
}) {
  const addActor = useStudioStore((state) => state.addActor);
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].rbac;
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [role, setRole] = React.useState("user");
  const [userId, setUserId] = React.useState(String(suggestedId));

  React.useEffect(() => {
    if (!open) return;
    setName("");
    setEmail("");
    setRole("user");
    setUserId(String(suggestedId));
  }, [open, suggestedId]);

  const parsedId = Number(userId);
  const valid =
    name.trim().length > 0 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) &&
    Number.isFinite(parsedId) &&
    parsedId > 0;

  async function submit() {
    if (!valid) return;
    await addActor({
      name: name.trim(),
      email: email.trim(),
      role,
      userId: parsedId,
      description: fill(UI_TEXT[useStudioStore.getState().language].toasts.actorCreatedDesc, { role }),
    });
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t.addActorTitle}</DialogTitle>
          <DialogDescription>{t.addActorDesc}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2.5 px-5 py-4">
          <label className="block space-y-1">
            <span className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
              {t.displayName}
            </span>
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="h-8 text-[11px]"
              placeholder="Dana"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
              {t.email}
            </span>
            <Input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="h-8 font-mono text-[10.5px]"
              placeholder="dana@coursehub.dev"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                {t.role}
              </span>
              <Select value={role} onValueChange={setRole}>
                <SelectTrigger className="h-8 font-mono text-[10.5px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {["admin", "moderator", "user", "guest"].map((item) => (
                    <SelectItem key={item} value={item} className="font-mono text-[11px]">
                      {item}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className="block space-y-1">
              <span className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                {t.userId}
              </span>
              <Input
                inputMode="numeric"
                value={userId}
                onChange={(event) => setUserId(event.target.value.replace(/[^0-9]/g, ""))}
                className="h-8 font-mono text-[10.5px]"
              />
            </label>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button size="sm" onClick={() => void submit()} disabled={!valid}>
            <Plus />
            {t.addActorTitle}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TokenInspector() {
  const actors = useStudioStore((state) => state.actors);
  const activeActorId = useStudioStore((state) => state.activeActorId);
  const setActiveActor = useStudioStore((state) => state.setActiveActor);
  const tokenMode = useStudioStore((state) => state.tokenMode);
  const setTokenMode = useStudioStore((state) => state.setTokenMode);
  const activeToken = useStudioStore((state) => state.activeToken);
  const tokenError = useStudioStore((state) => state.tokenError);
  const generateToken = useStudioStore((state) => state.generateToken);

  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].rbac;
  const [claims, setClaims] = React.useState<JwtClaims | null>(null);
  const [addOpen, setAddOpen] = React.useState(false);
  const [switching, setSwitching] = React.useState<string | null>(null);

  React.useEffect(() => {
    let alive = true;
    setClaims(null);
    if (!activeToken) return () => undefined;
    void decodeActiveToken(activeToken).then((decoded) => {
      if (alive) setClaims(decoded);
    });
    return () => {
      alive = false;
    };
  }, [activeToken]);

  const activeActor = actors.find((actor) => actor.id === activeActorId) ?? null;
  const suggestedId = actors.reduce((max, actor) => Math.max(max, actor.userId), 0) + 1;

  const expiry = claims?.exp ? new Date(claims.exp * 1000) : null;
  const expired = claims ? claims.exp * 1000 <= Date.now() : false;

  async function switchActor(id: string) {
    setSwitching(id);
    try {
      await setActiveActor(id);
    } finally {
      setSwitching(null);
    }
  }

  return (
    <div className="space-y-2">
      <Panel>
        <PanelHeader
          dense
          icon={<UserRound />}
          title={t.actors}
          description={fill(t.identities, { n: actors.length })}
          actions={
            <Button
              variant="ghost"
              size="sm"
              className="h-6 gap-1 px-1.5 text-[9.5px]"
              onClick={() => setAddOpen(true)}
            >
              <Plus className="size-3" />
              {t.add}
            </Button>
          }
        />
        <div className="max-h-52 divide-y divide-border overflow-y-auto">
          {actors.map((actor) => {
            const active = actor.id === activeActorId;
            return (
              <button
                key={actor.id}
                type="button"
                onClick={() => void switchActor(actor.id)}
                disabled={switching !== null}
                className={cn(
                  "focus-ring flex w-full items-center gap-2 px-2.5 py-1.5 text-left transition-colors",
                  active ? "bg-primary-soft/45" : "hover:bg-secondary/60",
                )}
              >
                <span
                  className={cn(
                    "flex size-6 shrink-0 items-center justify-center rounded-full text-[9.5px] font-semibold",
                    active
                      ? "bg-primary text-primary-foreground"
                      : "bg-surface-sunken text-muted-foreground",
                  )}
                >
                  {actor.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1">
                    <span className="truncate text-[11px] font-medium text-foreground">{actor.name}</span>
                    {actor.builtIn ? (
                      <span className="shrink-0 font-mono text-[7.5px] uppercase tracking-wide text-muted-foreground">
                        {t.builtIn}
                      </span>
                    ) : null}
                  </span>
                  <span className="block truncate font-mono text-[8.5px] text-muted-foreground">
                    {actor.email} · id {actor.userId}
                  </span>
                </span>
                <Badge
                  variant={actor.role === "admin" ? "danger" : actor.role === "moderator" ? "warning" : actor.role === "guest" ? "muted" : actor.role === "bypass" ? "success" : "info"}
                  className="px-1.5 py-0 text-[8px] font-mono"
                >
                  {actor.role}
                </Badge>
                {active ? <Check className="size-3 shrink-0 text-primary" /> : null}
              </button>
            );
          })}
        </div>
      </Panel>

      <Panel>
        <PanelHeader
          dense
          icon={<KeyRound />}
          title={t.jwtInspector}
          description={activeActor ? `${activeActor.name} · ${activeActor.role}` : "No actor"}
          actions={
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-6 text-muted-foreground"
              aria-label={t.regenerate}
              onClick={() => void generateToken()}
            >
              <RefreshCw className="size-3" />
            </Button>
          }
        />
        <div className="space-y-2 p-2.5">
          <div className="grid grid-cols-3 gap-1 rounded-md border border-border bg-surface-sunken p-0.5">
            {TOKEN_MODES.map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => void setTokenMode(mode.id)}
                title={mode.hint}
                className={cn(
                  "focus-ring h-6 rounded px-1 font-mono text-[9px] font-medium transition-colors",
                  tokenMode === mode.id
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {mode.id === "valid" ? t.valid : mode.id === "expired" ? t.expired : t.tampered}
              </button>
            ))}
          </div>

          {activeActor?.role === "guest" ? (
            <div className="flex items-start gap-1.5 rounded border border-border bg-surface-sunken/60 px-2 py-1.5">
              <ShieldQuestion className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
              <p className="text-[9.5px] leading-relaxed text-muted-foreground">{t.guestNote}</p>
            </div>
          ) : isBypassActor(activeActor) ? (
            <div className="flex items-start gap-1.5 rounded border border-success/35 bg-success-soft/40 px-2 py-1.5">
              <ShieldQuestion className="mt-0.5 size-3 shrink-0 text-success" />
              <p className="text-[9.5px] leading-relaxed text-muted-foreground">{t.bypassNote}</p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant={TOKEN_BADGE[tokenMode]} className="font-mono">
                  {tokenMode}
                </Badge>
                {claims ? (
                  <Badge variant={expired ? "danger" : "success"} className="font-mono">
                    {expired ? t.expired : t.unexpired}
                  </Badge>
                ) : null}
                <Badge variant="outline" className="font-mono">
                  HS256
                </Badge>
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto h-6 gap-1 px-1.5 text-[9px]"
                  disabled={!activeToken}
                  onClick={() => activeToken && void copyText(activeToken, "Token")}
                >
                  <Copy className="size-2.5" />
                  {t.copy}
                </Button>
              </div>

              {tokenError ? (
                <p className="rounded border border-danger/30 bg-danger-soft/40 px-2 py-1 font-mono text-[9px] text-danger-soft-foreground">
                  {tokenError}
                </p>
              ) : null}

              <div className="rounded border border-border bg-surface-sunken/40 p-1.5">
                <p className="break-all font-mono text-[8.5px] leading-relaxed text-muted-foreground">
                  {activeToken ?? t.noToken}
                </p>
              </div>

              <dl className="grid grid-cols-[62px_1fr] gap-x-2 gap-y-1 font-mono text-[9.5px]">
                {[
                  ["sub", claims?.sub ?? "—"],
                  ["role", claims?.role ?? "—"],
                  ["name", claims?.name ?? "—"],
                  ["email", claims?.email ?? "—"],
                  ["iss", claims?.iss ?? "—"],
                  ["iat", claims ? new Date(claims.iat * 1000).toLocaleTimeString() : "—"],
                  ["exp", expiry ? `${expiry.toLocaleTimeString()}${expired ? " (past)" : ""}` : "—"],
                ].map(([key, value]) => (
                  <React.Fragment key={key}>
                    <dt className="text-muted-foreground">{key}</dt>
                    <dd className="truncate text-foreground">{value}</dd>
                  </React.Fragment>
                ))}
              </dl>

              <p className="text-[9px] leading-relaxed text-muted-foreground">
                {tokenMode === "valid"
                  ? "Signature verifies against the local HMAC secret, so the request reaches RBAC and SQL."
                  : tokenMode === "expired"
                    ? "The API rejects the request at auth with 401 before any policy check."
                    : "A modified signature fails verification with 401, even though the claims look valid."}
              </p>
            </>
          )}
        </div>
      </Panel>

      <AddActorDialog open={addOpen} onOpenChange={setAddOpen} suggestedId={suggestedId} />
    </div>
  );
}
