"use client";

import * as React from "react";
import { Check, ChevronsUpDown, KeyRound, ShieldCheck, UserRound, Users } from "@/components/ui/icons";
import { useStudioStore } from "@/store/useStudioStore";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { actorDescription, fill, UI_TEXT } from "@/lib/i18n";

const ROLE_TONE: Record<string, "primary" | "info" | "warning" | "danger" | "muted" | "success"> = {
  guest: "muted",
  user: "info",
  moderator: "warning",
  admin: "danger",
  bypass: "success",
};

export function ActorSwitcher({ compact = false }: { compact?: boolean }) {
  const actors = useStudioStore((state) => state.actors);
  const activeActorId = useStudioStore((state) => state.activeActorId);
  const setActiveActor = useStudioStore((state) => state.setActiveActor);
  const activeToken = useStudioStore((state) => state.activeToken);
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].actor;

  const active = actors.find((actor) => actor.id === activeActorId) ?? actors[0] ?? null;
  const initials = active
    ? active.name
        .split(/\s+/)
        .map((part) => part[0])
        .join("")
        .slice(0, 2)
        .toUpperCase()
    : "??";

  if (!active) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            "focus-ring group flex h-8 min-w-0 shrink items-center gap-2 rounded-md border border-border bg-card pl-1 pr-2 text-left transition-colors hover:border-border-strong hover:bg-secondary/50",
            compact ? "w-8 justify-center pl-0 pr-0" : "max-w-[15rem]",
          )}
          aria-label={fill(t.switchAria, { name: active.name })}
        >
          <span className="flex size-6 shrink-0 items-center justify-center rounded-[5px] bg-primary-soft font-mono text-[9px] font-bold text-primary-soft-foreground">
            {initials}
          </span>
          {compact ? null : (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[11.5px] font-medium leading-4 text-foreground">
                  {active.name}
                </span>
                <span className="block truncate font-mono text-[9px] uppercase tracking-[0.08em] leading-3 text-muted-foreground">
                  {active.role} · id {active.userId}
                </span>
              </span>
              <ChevronsUpDown className="size-3 shrink-0 text-muted-foreground" />
            </>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-[19rem]" align="end">
        <DropdownMenuLabel className="flex items-center justify-between">
          <span>{t.label}</span>
          <span className="font-mono text-[9px] normal-case tracking-normal text-muted-foreground">
            {active.role === "bypass" ? t.bypassNoToken : activeToken ? t.tokenAttached : t.noToken}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {actors.map((actor) => (
          <DropdownMenuItem
            key={actor.id}
            onSelect={() => void setActiveActor(actor.id)}
            className="items-start gap-2.5 py-2"
          >
            <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md bg-secondary font-mono text-[9.5px] font-bold text-secondary-foreground">
              {actor.name.slice(0, 2).toUpperCase()}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <span className="truncate text-[12.5px] font-medium text-foreground">{actor.name}</span>
                <Badge variant={ROLE_TONE[actor.role] ?? "muted"} className="px-1.5">
                  {actor.role}
                </Badge>
                {actor.id === activeActorId ? (
                  <Check className="ml-auto size-3.5 text-primary" />
                ) : null}
              </span>
              <span className="mt-0.5 block text-[10.5px] leading-4 text-muted-foreground">
                {actorDescription(actor, language)}
              </span>
            </span>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <div className="flex items-start gap-2 px-2 py-2 text-[10.5px] leading-relaxed text-muted-foreground">
          {active.role === "guest" ? (
            <UserRound className="mt-0.5 size-3.5 shrink-0" />
          ) : active.role === "bypass" ? (
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" />
          ) : (
            <KeyRound className="mt-0.5 size-3.5 shrink-0" />
          )}
          <span>
            {active.role === "guest"
              ? t.guestHint
              : active.role === "bypass"
                ? t.bypassHint
                : fill(t.tokenHint, { email: active.email })}
          </span>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="text-[11.5px]"
          onSelect={() => useStudioStore.getState().setView("rbac")}
        >
          <Users />
          {t.openLab}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
