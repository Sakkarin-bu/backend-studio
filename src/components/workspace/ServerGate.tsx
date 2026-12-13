"use client";

import * as React from "react";
import { Boxes, Loader2, Lock, RefreshCw, Settings2, TriangleAlert } from "@/components/ui/icons";
import { useStudioStore } from "@/store/useStudioStore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { UI_TEXT } from "@/lib/i18n";
import { ServerConnectionDialog } from "@/components/workspace/ServerConnectionDialog";

/**
 * Full-screen gate for server mode: the studio only opens after a real admin
 * login. Before the first admin exists, registration creates the owner.
 */
export function ServerGate() {
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].serverMode;
  const status = useStudioStore((state) => state.serverAuthStatus);
  const hasAdmin = useStudioStore((state) => state.serverHasAdmin);
  const serverUrl = useStudioStore((state) => state.serverUrl);
  const serverLogin = useStudioStore((state) => state.serverLogin);
  const serverRegister = useStudioStore((state) => state.serverRegister);
  const refreshServerAuth = useStudioStore((state) => state.refreshServerAuth);
  const setRuntimeMode = useStudioStore((state) => state.setRuntimeMode);
  const setServerUrl = useStudioStore((state) => state.setServerUrl);

  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [urlDraft, setUrlDraft] = React.useState(serverUrl);
  const [connOpen, setConnOpen] = React.useState(false);

  const registering = status === "guest" && !hasAdmin;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const failure = registering
      ? await serverRegister(name.trim(), email.trim(), password)
      : await serverLogin(email.trim(), password);
    setBusy(false);
    if (failure) setError(failure);
  }

  return (
    <div className="grid-dots flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-8">
      <div className="w-full max-w-sm space-y-4">
        <div className="text-center">
          <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[#46a381] to-[#2f7a5c] text-white shadow-[0_16px_40px_-16px_rgba(58,143,110,0.8)]">
            <Boxes className="size-6" />
          </div>
          <h1 className="text-[17px] font-semibold text-foreground">
            {registering ? t.registerTitle : t.gateTitle}
          </h1>
          <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
            {registering ? t.registerDesc : t.gateDesc}
          </p>
        </div>

        {status === "unavailable" ? (
          <div className="space-y-3 rounded-xl border border-warning/40 bg-warning-soft/40 p-4">
            <p className="flex items-center gap-2 text-[12px] font-medium text-foreground">
              <TriangleAlert className="size-4 text-warning" />
              {t.unavailableTitle}
            </p>
            <p className="text-[11px] leading-relaxed text-muted-foreground">{t.unavailableDesc}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" className="gap-1.5" onClick={() => void refreshServerAuth()}>
                <RefreshCw className="size-3.5" />
                {t.retry}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setRuntimeMode("local")}>
                {t.switchToLocal}
              </Button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(event) => void submit(event)}
            className="space-y-2.5 rounded-xl border border-border bg-card p-4 shadow-sm"
          >
            {registering ? (
              <label className="block space-y-1">
                <span className="text-[10px] font-medium text-muted-foreground">{t.name}</span>
                <Input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  autoComplete="name"
                  className="h-9 text-[12px]"
                  aria-label={t.name}
                />
              </label>
            ) : null}
            <label className="block space-y-1">
              <span className="text-[10px] font-medium text-muted-foreground">{t.email}</span>
              <Input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="username"
                required
                className="h-9 text-[12px]"
                aria-label={t.email}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[10px] font-medium text-muted-foreground">{t.password}</span>
              <Input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete={registering ? "new-password" : "current-password"}
                required
                minLength={8}
                className="h-9 text-[12px]"
                aria-label={t.password}
              />
            </label>
            {error ? (
              <p className="break-words rounded border border-danger/35 bg-danger-soft/50 px-2 py-1.5 text-[10.5px] text-danger">
                {error}
              </p>
            ) : null}
            <Button type="submit" className="h-9 w-full gap-1.5 text-[12px]" disabled={busy || status === "unknown"}>
              {busy ? <Loader2 className="animate-spin" /> : <Lock className="size-3.5" />}
              {registering ? t.registerBtn : t.loginBtn}
            </Button>
          </form>
        )}

        <label className="block space-y-1">
          <span className="text-[10px] font-medium text-muted-foreground">{t.serverOriginLabel}</span>
          <Input
            value={urlDraft}
            onChange={(event) => setUrlDraft(event.target.value)}
            onBlur={() => {
              if (urlDraft.trim() !== serverUrl) {
                setServerUrl(urlDraft.trim());
                void refreshServerAuth();
              }
            }}
            placeholder="https://your-server.example"
            className="h-8 font-mono text-[11px]"
            aria-label={`${t.modeServer} URL`}
          />
        </label>
        <Button variant="outline" className="w-full gap-1.5" onClick={() => setConnOpen(true)}>
          <Settings2 className="size-3.5" />
          {t.connectionBtn}
        </Button>
      </div>
      <ServerConnectionDialog open={connOpen} onOpenChange={setConnOpen} />
    </div>
  );
}
