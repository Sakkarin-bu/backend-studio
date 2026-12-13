"use client";

import * as React from "react";
import { Check, Copy, KeyRound, Loader2, Plus } from "@/components/ui/icons";
import { useStudioStore } from "@/store/useStudioStore";
import { serverFetch } from "@/lib/db/client-db";
import { Panel, PanelHeader } from "@/components/common/Panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { UI_TEXT } from "@/lib/i18n";

interface TokenRow {
  id: string;
  name: string | null;
  role: string;
  user_id: string | null;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

/** Server-mode only: issue/revoke Bearer tokens for external API clients. */
export function ApiTokensCard() {
  const language = useStudioStore((state) => state.language);
  const runtimeMode = useStudioStore((state) => state.runtimeMode);
  const t = UI_TEXT[language].serverMode;
  const [tokens, setTokens] = React.useState<TokenRow[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [name, setName] = React.useState("");
  const [role, setRole] = React.useState("user");
  const [freshToken, setFreshToken] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await serverFetch("/api/admin/tokens");
      const body = (await res.json().catch(() => ({}))) as { tokens?: TokenRow[]; error?: { message?: string } };
      if (!res.ok) throw new Error(body.error?.message ?? `HTTP ${res.status}`);
      setTokens(body.tokens ?? []);
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : String(loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (runtimeMode === "server") void load();
  }, [runtimeMode, load]);

  if (runtimeMode !== "server") return null;

  async function issue() {
    setError(null);
    const res = await serverFetch("/api/admin/tokens", {
      method: "POST",
      body: JSON.stringify({ name: name || "API token", role }),
    }).catch(() => null);
    if (!res) {
      setError("Server unreachable");
      return;
    }
    const body = (await res.json().catch(() => ({}))) as { token?: string; error?: { message?: string } };
    if (!res.ok || typeof body.token !== "string") {
      setError(body.error?.message ?? `HTTP ${res.status}`);
      return;
    }
    setFreshToken(body.token);
    setCopied(false);
    setName("");
    void load();
  }

  async function revoke(id: string) {
    await serverFetch(`/api/admin/tokens/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => undefined);
    void load();
  }

  return (
    <Panel>
      <PanelHeader
        dense
        icon={<KeyRound />}
        title={t.apiTokensTitle}
        description={t.apiTokensDesc}
        actions={
          <Badge variant="outline" className="font-mono">
            Bearer bsat_
          </Badge>
        }
      />
      <div className="space-y-2 p-2.5">
        <div className="flex flex-wrap gap-1.5">
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t.apiTokenName}
            className="h-7 min-w-[120px] flex-1 text-[11px]"
            aria-label={t.apiTokenName}
          />
          <Select value={role} onValueChange={setRole}>
            <SelectTrigger className="h-7 w-[112px] text-[10.5px]" aria-label={t.apiTokenRole}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="user" className="text-[10.5px]">user</SelectItem>
              <SelectItem value="moderator" className="text-[10.5px]">moderator</SelectItem>
              <SelectItem value="admin" className="text-[10.5px]">admin</SelectItem>
            </SelectContent>
          </Select>
          <Button size="sm" className="h-7 gap-1 px-2 text-[10px]" onClick={() => void issue()}>
            <Plus className="size-3.5" />
            {t.issueToken}
          </Button>
        </div>

        {freshToken ? (
          <div className="space-y-1 rounded-md border border-success/40 bg-success-soft/50 p-2">
            <p className="text-[9.5px] text-foreground">{t.tokenCreatedHint}</p>
            <div className="flex items-center gap-1">
              <code className="min-w-0 flex-1 truncate font-mono text-[10px] text-foreground">{freshToken}</code>
              <Button
                size="icon-sm"
                variant="outline"
                className="size-6 shrink-0"
                aria-label={t.issueToken}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(freshToken);
                    setCopied(true);
                  } catch {
                    setCopied(false);
                  }
                }}
              >
                {copied ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
              </Button>
            </div>
          </div>
        ) : null}

        {error ? <p className="break-words text-[10px] text-danger">{error}</p> : null}

        {loading ? (
          <p className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
            <Loader2 className="animate-spin" />
          </p>
        ) : tokens.length === 0 ? (
          <p className="text-[10px] text-muted-foreground">{t.noTokens}</p>
        ) : (
          <div className="space-y-1">
            {tokens.map((token) => (
              <div
                key={token.id}
                className="flex items-center gap-2 rounded border border-border bg-surface-sunken/50 px-2 py-1.5"
              >
                <span className="min-w-0 flex-1 truncate text-[10.5px] font-medium text-foreground">
                  {token.name || token.id}
                </span>
                <Badge variant={token.revoked_at ? "muted" : "success"} className="px-1.5 py-0 font-mono text-[8.5px]">
                  {token.role}
                </Badge>
                <span className="hidden font-mono text-[8.5px] text-muted-foreground sm:inline">
                  {new Date(token.created_at).toLocaleDateString()}
                </span>
                {!token.revoked_at ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-6 px-1.5 text-[9px] text-danger hover:text-danger"
                    onClick={() => void revoke(token.id)}
                  >
                    {t.revokeToken}
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>
    </Panel>
  );
}
