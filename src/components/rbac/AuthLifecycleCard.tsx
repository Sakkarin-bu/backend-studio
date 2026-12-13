"use client";

import * as React from "react";
import {
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldCheck,
} from "@/components/ui/icons";
import { useStudioStore } from "@/store/useStudioStore";
import { Panel, PanelHeader } from "@/components/common/Panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fill, UI_TEXT } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

function formatCountdown(totalSeconds: number): string {
  const seconds = Math.max(0, totalSeconds);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(rest).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

const labelClass = "text-[9px] font-semibold uppercase tracking-[0.08em] text-muted-foreground";

export function AuthLifecycleCard() {
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].authPanel;
  const authSession = useStudioStore((state) => state.authSession);
  const authSettings = useStudioStore((state) => state.authSettings);
  const loginWithPassword = useStudioStore((state) => state.loginWithPassword);
  const refreshAuthSession = useStudioStore((state) => state.refreshAuthSession);
  const logoutAuthSession = useStudioStore((state) => state.logoutAuthSession);
  const setAuthSettings = useStudioStore((state) => state.setAuthSettings);

  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [nowSec, setNowSec] = React.useState(() => Math.floor(Date.now() / 1000));

  React.useEffect(() => {
    if (!authSession) return;
    const timer = window.setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [authSession]);

  async function login() {
    setBusy(true);
    setError(null);
    const failure = await loginWithPassword(email.trim(), password);
    setBusy(false);
    if (failure) {
      setError(failure);
      return;
    }
    setPassword("");
    toast(t.loginOk, {
      description: fill(t.loggedInAs, { name: email.trim() }),
      variant: "success",
    });
  }

  async function refresh() {
    setBusy(true);
    setError(null);
    const failure = await refreshAuthSession();
    setBusy(false);
    if (failure) setError(failure);
  }

  async function logout() {
    setBusy(true);
    setError(null);
    await logoutAuthSession();
    setBusy(false);
    toast(t.sessionEnded, { variant: "default" });
  }

  const remaining = authSession ? authSession.expiresAt - nowSec : 0;

  return (
    <Panel>
      <PanelHeader
        dense
        icon={<Lock />}
        title={t.title}
        description={t.desc}
        actions={
          <Badge variant="outline" className="font-mono">
            JWT + refresh
          </Badge>
        }
      />
      <div className="space-y-2.5 p-2.5">
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className={labelClass}>{t.emailLabel}</span>
            <Input
              type="email"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="alice@coursehub.dev"
              className="h-7 text-[11px]"
              aria-label={t.emailLabel}
            />
          </label>
          <label className="space-y-1">
            <span className={labelClass}>{t.passwordLabel}</span>
            <Input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !busy) void login();
              }}
              placeholder="••••••••"
              className="h-7 text-[11px]"
              aria-label={t.passwordLabel}
            />
          </label>
        </div>

        <div className="flex gap-1.5">
          <Button
            size="sm"
            className="h-7 flex-1 gap-1.5 text-[10px]"
            onClick={() => void login()}
            disabled={busy || !email.trim() || !password}
          >
            {busy ? <Loader2 className="animate-spin" /> : <LogIn />}
            {t.loginBtn}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-7 gap-1.5 text-[10px]"
            onClick={() => void refresh()}
            disabled={busy || !authSession}
          >
            <RefreshCw />
            {t.refreshBtn}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 gap-1.5 text-[10px] text-danger hover:text-danger"
            onClick={() => void logout()}
            disabled={busy || !authSession}
          >
            <LogOut />
            {t.logoutBtn}
          </Button>
        </div>

        {error ? (
          <p className="break-words rounded border border-danger/35 bg-danger-soft/45 px-2 py-1.5 text-[10px] leading-relaxed text-danger">
            {error}
          </p>
        ) : null}

        {authSession ? (
          <div className="rounded-md border border-success/35 bg-success-soft/45 px-2 py-1.5">
            <p className="flex items-center gap-1.5 text-[10.5px] font-semibold text-foreground">
              <ShieldCheck className="size-3 text-success" />
              {fill(t.loggedInAs, { name: authSession.user.name })}
              <Badge variant="success" className="ml-auto px-1.5 py-0 font-mono text-[8.5px]">
                {authSession.user.role}
              </Badge>
            </p>
            <p className="mt-0.5 font-mono text-[9px] text-muted-foreground">{authSession.user.email}</p>
            <p
              className={cn(
                "mt-0.5 font-mono text-[9px]",
                remaining <= 0 ? "text-danger" : "text-muted-foreground",
              )}
            >
              {remaining > 0
                ? fill(t.accessExpiresIn, { time: formatCountdown(remaining) })
                : t.expired}
            </p>
          </div>
        ) : (
          <p className="flex items-center gap-1 text-[9px] text-muted-foreground">
            <KeyRound className="size-2.5" />
            {t.sessionNone}
          </p>
        )}

        <div className="space-y-1.5 rounded-md border border-border bg-surface-sunken/50 p-2">
          <p className={labelClass}>{t.settingsTitle}</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="block text-[8.5px] text-muted-foreground">{t.accessTtlMin}</span>
              <Input
                type="number"
                min={1}
                max={1440}
                value={Math.round(authSettings.accessTtlSec / 60)}
                onChange={(event) => {
                  const minutes = Number(event.target.value);
                  if (Number.isFinite(minutes)) setAuthSettings({ accessTtlSec: minutes * 60 });
                }}
                className="h-6 font-mono text-[10.5px]"
                aria-label={t.accessTtlMin}
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[8.5px] text-muted-foreground">{t.refreshTtlDays}</span>
              <Input
                type="number"
                min={1}
                max={30}
                value={Math.round(authSettings.refreshTtlSec / 86400)}
                onChange={(event) => {
                  const days = Number(event.target.value);
                  if (Number.isFinite(days)) setAuthSettings({ refreshTtlSec: days * 86400 });
                }}
                className="h-6 font-mono text-[10.5px]"
                aria-label={t.refreshTtlDays}
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[8.5px] text-muted-foreground">{t.lockoutThreshold}</span>
              <Input
                type="number"
                min={1}
                max={20}
                value={authSettings.lockoutThreshold}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (Number.isFinite(value)) setAuthSettings({ lockoutThreshold: value });
                }}
                className="h-6 font-mono text-[10.5px]"
                aria-label={t.lockoutThreshold}
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[8.5px] text-muted-foreground">{t.lockoutMinutes}</span>
              <Input
                type="number"
                min={1}
                max={1440}
                value={authSettings.lockoutMinutes}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (Number.isFinite(value)) setAuthSettings({ lockoutMinutes: value });
                }}
                className="h-6 font-mono text-[10.5px]"
                aria-label={t.lockoutMinutes}
              />
            </label>
          </div>
        </div>

        <p className="text-[9px] leading-relaxed text-muted-foreground">{t.tokenRevokedNote}</p>
      </div>
    </Panel>
  );
}
