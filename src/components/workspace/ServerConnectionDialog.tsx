"use client";

import * as React from "react";
import { CheckCircle2, Loader2, TriangleAlert } from "@/components/ui/icons";
import type { ServerConnectionProfile, ServerDriverKind } from "@/types/studio";
import { useStudioStore } from "@/store/useStudioStore";
import { encodeConnectionHeader } from "@/lib/db/client-db";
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
import { fill, UI_TEXT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const DRIVER_OPTIONS: { value: ServerDriverKind; label: string; placeholder: string }[] = [
  { value: "libsql-http", label: "Turso / libSQL (HTTP)", placeholder: "libsql://your-db.turso.io" },
  { value: "sqlite-file", label: "SQLite file (server)", placeholder: "./data.db" },
  { value: "postgres", label: "PostgreSQL (Supabase/Neon)", placeholder: "postgresql://user:pass@host:5432/db" },
  { value: "mysql", label: "MySQL / MariaDB", placeholder: "mysql://user:pass@host:3306/db" },
];

function urlLooksValid(driver: ServerDriverKind, url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (driver === "postgres") return /^postgres(ql)?:\/\//i.test(trimmed);
  if (driver === "mysql") return /^mysql:\/\//i.test(trimmed);
  if (driver === "libsql-http") return /^(libsql|https?):\/\//i.test(trimmed);
  return true;
}

export function ServerConnectionDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].serverMode;
  const profile = useStudioStore((state) => state.serverConnection);
  const serverUrl = useStudioStore((state) => state.serverUrl);
  const setServerConnection = useStudioStore((state) => state.setServerConnection);

  const [driver, setDriver] = React.useState<ServerDriverKind>("postgres");
  const [url, setUrl] = React.useState("");
  const [authToken, setAuthToken] = React.useState("");
  const [testing, setTesting] = React.useState(false);
  const [testResult, setTestResult] = React.useState<string | null>(null);
  const [testOk, setTestOk] = React.useState<boolean | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setDriver(profile?.driver ?? "postgres");
    setUrl(profile?.url ?? "");
    setAuthToken(profile?.authToken ?? "");
    setTestResult(null);
    setTestOk(null);
  }, [open, profile]);

  const draft: ServerConnectionProfile = {
    driver,
    url: url.trim(),
    ...(authToken.trim() ? { authToken: authToken.trim() } : {}),
  };

  async function testConnection() {
    if (!urlLooksValid(driver, draft.url)) {
      setTestOk(false);
      setTestResult(fill(t.connUrlInvalid, { driver }));
      return;
    }
    setTesting(true);
    setTestResult(null);
    setTestOk(null);
    try {
      const base = serverUrl.replace(/\/+$/, "");
      const response = await fetch(`${base}/api/health`, {
        credentials: "include",
        headers: { "x-bs-connection": encodeConnectionHeader(draft) },
      });
      const body = (await response.json().catch(() => ({}))) as { ok?: boolean; driver?: string; error?: string };
      if (response.ok && body.ok) {
        setTestOk(true);
        setTestResult(`OK · ${body.driver || driver}`);
      } else {
        setTestOk(false);
        setTestResult(body.error || `HTTP ${response.status}`);
      }
    } catch (error) {
      setTestOk(false);
      setTestResult(error instanceof Error ? error.message : String(error));
    } finally {
      setTesting(false);
    }
  }

  function save() {
    if (!draft.url) return;
    if (!urlLooksValid(driver, draft.url)) {
      setTestOk(false);
      setTestResult(fill(t.connUrlInvalid, { driver }));
      return;
    }
    setServerConnection(draft);
    setTestOk(true);
    setTestResult(t.connectionSaved);
    window.setTimeout(() => onOpenChange(false), 900);
  }

  const placeholder = DRIVER_OPTIONS.find((option) => option.value === driver)?.placeholder ?? "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t.connectionTitle}</DialogTitle>
          <DialogDescription>{t.connectionDesc}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 px-5 py-4">
          <label className="block space-y-1">
            <span className="text-[10px] font-medium text-muted-foreground">{t.driverLabel}</span>
            <Select value={driver} onValueChange={(value) => setDriver(value as ServerDriverKind)}>
              <SelectTrigger className="h-9 text-[12px]" aria-label={t.driverLabel}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DRIVER_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value} className="text-[12px]">
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="block space-y-1">
            <span className="text-[10px] font-medium text-muted-foreground">{t.urlLabel}</span>
            <Input
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder={placeholder}
              className="h-9 font-mono text-[11px]"
              aria-label={t.urlLabel}
            />
            <span className="block font-mono text-[9px] leading-relaxed text-muted-foreground">
              {t.connectionUrlHint}
            </span>
          </label>
          <label className="block space-y-1">
            <span className="text-[10px] font-medium text-muted-foreground">{t.tokenLabel}</span>
            <Input
              type="password"
              value={authToken}
              onChange={(event) => setAuthToken(event.target.value)}
              autoComplete="off"
              className="h-9 font-mono text-[11px]"
              aria-label={t.tokenLabel}
            />
          </label>
          <p className="flex items-start gap-1.5 rounded border border-warning/40 bg-warning-soft/40 px-2 py-1.5 text-[10px] leading-relaxed text-warning">
            <TriangleAlert className="mt-0.5 size-3 shrink-0" />
            {t.connectionStoredHint}
          </p>
          {profile && (draft.driver !== profile.driver || draft.url !== profile.url) ? (
            <p className="rounded border border-border bg-surface-sunken/60 px-2 py-1.5 text-[10px] leading-relaxed text-muted-foreground">
              {t.connectionSwitchHint}
            </p>
          ) : null}
          {testResult ? (
            <p
              className={cn(
                "flex items-center gap-1.5 break-words rounded border px-2 py-1.5 font-mono text-[10px]",
                testOk
                  ? "border-success/40 bg-success-soft/50 text-success"
                  : "border-danger/40 bg-danger-soft/50 text-danger",
              )}
            >
              {testOk ? <CheckCircle2 className="size-3.5 shrink-0" /> : <TriangleAlert className="size-3.5 shrink-0" />}
              {testResult}
            </p>
          ) : null}
        </div>
        <DialogFooter className="flex-wrap gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setServerConnection(null);
              onOpenChange(false);
            }}
          >
            {t.clearConnection}
          </Button>
          <span className="flex-1" />
          <Button variant="outline" size="sm" onClick={() => void testConnection()} disabled={testing || !draft.url}>
            {testing ? <Loader2 className="animate-spin" /> : null}
            {t.testConnection}
          </Button>
          <Button size="sm" onClick={save} disabled={!draft.url}>
            {t.saveConnection}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
