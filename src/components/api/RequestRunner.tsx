"use client";

import * as React from "react";
import {
  ArrowUpRight,
  Braces,
  CirclePlay,
  ChevronDown,
  Eraser,
  FileJson2,
  Globe,
  ListTree,
  Loader2,
  Radio,
  Send,
  Sparkles,
  TerminalSquare,
  Wand2,
} from "@/components/ui/icons";
import type { ApiRoute, HttpMethod, MockApiResponse } from "@/types/studio";
import { useStudioStore } from "@/store/useStudioStore";
import { samplePayload } from "@/lib/engine/sample-payload";
import { MethodBadge, StatusBadge } from "@/components/common/Badges";
import { CodeEditor } from "@/components/common/CodeEditor";
import { EmptyState, Panel, PanelHeader } from "@/components/common/Panel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn, makeId, nowIso, truncate } from "@/lib/utils";
import { fill, UI_TEXT } from "@/lib/i18n";
import { toast } from "@/lib/toast";

const BODY_METHODS = new Set(["POST", "PUT", "PATCH"]);

const METHODS: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

// Same palette as MethodBadge, with a border so the active method reads as a
// pressed button at a glance.
const METHOD_ACTIVE_STYLES: Record<HttpMethod, string> = {
  GET: "border-info/50 bg-info-soft text-info-soft-foreground",
  POST: "border-success/50 bg-success-soft text-success-soft-foreground",
  PUT: "border-warning/50 bg-warning-soft text-warning-soft-foreground",
  PATCH: "border-primary/50 bg-primary-soft text-primary-soft-foreground",
  DELETE: "border-danger/50 bg-danger-soft text-danger-soft-foreground",
};

const METHOD_DOT_STYLES: Record<HttpMethod, string> = {
  GET: "bg-info",
  POST: "bg-success",
  PUT: "bg-warning",
  PATCH: "bg-primary",
  DELETE: "bg-danger",
};

const METHOD_TEXT_STYLES: Record<HttpMethod, string> = {
  GET: "text-info-soft-foreground",
  POST: "text-success-soft-foreground",
  PUT: "text-warning-soft-foreground",
  PATCH: "text-primary-soft-foreground",
  DELETE: "text-danger-soft-foreground",
};

function initialBody(route: ApiRoute, table: { name: string } | null): string {
  const tables = useStudioStore.getState().tables;
  const schema = tables.find((candidate) => candidate.name === table?.name);
  if (!schema) return "";
  if (route.kind === "create") return JSON.stringify(samplePayload(schema, "create"), null, 2);
  if (route.kind === "replace") return JSON.stringify(samplePayload(schema, "replace"), null, 2);
  if (route.kind === "patch") return JSON.stringify(samplePayload(schema, "patch"), null, 2);
  return "";
}

function RunnerResponse({
  response,
  requestMethod,
  onClear,
}: {
  response: MockApiResponse | null;
  requestMethod: HttpMethod;
  onClear: () => void;
}) {
  const setTraceOpen = useStudioStore((state) => state.setTraceOpen);
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].runner;
  const [tab, setTab] = React.useState<"body" | "headers" | "sql" | "steps">("body");

  if (!response) {
    return (
      <Panel className="flex-1 border-dashed bg-surface-sunken/20">
        <EmptyState
          icon={<Radio />}
          title={t.noResponseTitle}
          description={t.noResponseBody}
        />
      </Panel>
    );
  }

  const body = response.body as Record<string, unknown> | null;
  const rows = Array.isArray((body as { data?: unknown })?.data)
    ? ((body as { data: unknown[] }).data)
    : null;

  return (
    <Panel className="min-h-0 flex-1">
      <PanelHeader
        dense
        title={
          <span className="flex items-center gap-1.5">
            <MethodBadge method={requestMethod} />
            {t.response}
            <StatusBadge status={response.status} />
          </span>
        }
        description={
          <span className="font-mono">
            {response.statusText} · {response.durationMs}ms · {response.transport} · {response.sql.length} SQL
          </span>
        }
        actions={
          <Button
            variant="ghost"
            size="sm"
            className="h-6 gap-1 px-1.5 text-[9.5px] text-muted-foreground"
            onClick={() => setTraceOpen(true)}
          >
            <ListTree className="size-3" />
            {t.trace}
          </Button>
        }
      />
      <div className="flex shrink-0 gap-1 border-b border-border px-2 py-1.5">
        {[
          { id: "body" as const, label: rows ? `${t.body} · ${rows.length} ${t.rowsSuffix}` : t.body, icon: Braces },
          { id: "headers" as const, label: t.headers, icon: FileJson2 },
          { id: "sql" as const, label: `${t.sql} · ${response.sql.length}`, icon: TerminalSquare },
          { id: "steps" as const, label: `${t.steps} · ${response.trace.length}`, icon: ListTree },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={cn(
              "focus-ring inline-flex h-6 items-center gap-1 rounded px-2 text-[9.5px] font-medium transition-colors",
              tab === item.id
                ? "bg-primary-soft text-primary-soft-foreground"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
          >
            <item.icon className="size-3" />
            {item.label}
          </button>
        ))}
        <Button
          variant="ghost"
          size="icon-sm"
          className="ml-auto size-6 text-muted-foreground"
          aria-label={t.clearResponse}
          onClick={onClear}
        >
          <Eraser className="size-3" />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto bg-surface-sunken/30">
        {tab === "body" ? (
          <pre className="min-h-full overflow-auto p-3 font-mono text-[10.5px] leading-[1.65] text-foreground">
            {JSON.stringify(response.body, null, 2)}
          </pre>
        ) : null}
        {tab === "headers" ? (
          <table className="w-full border-collapse text-left font-mono text-[10px]">
            <tbody>
              {Object.entries(response.headers).map(([key, value]) => (
                <tr key={key} className="border-b border-border/60">
                  <td className="w-[42%] px-3 py-1.5 align-top text-muted-foreground">{key}</td>
                  <td className="break-all px-3 py-1.5 text-foreground">{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        {tab === "sql" ? (
          <div className="space-y-2 p-2.5">
            {response.sql.length === 0 ? (
              <p className="py-6 text-center text-[10.5px] text-muted-foreground">{t.noSql}</p>
            ) : (
              response.sql.map((sql, index) => (
                <pre
                  key={`${index}-${sql.slice(0, 20)}`}
                  className="overflow-x-auto rounded border border-border bg-card px-2 py-1.5 font-mono text-[10px] leading-relaxed"
                >
                  {sql}
                </pre>
              ))
            )}
          </div>
        ) : null}
        {tab === "steps" ? (
          <ol className="space-y-1.5 p-2.5">
            {response.trace.map((step) => (
              <li key={step.id} className="rounded border border-border bg-card px-2 py-1.5">
                <div className="flex items-center gap-1.5">
                  <Badge
                    variant={
                      step.status === "error"
                        ? "danger"
                        : step.phase === "sql"
                          ? "success"
                          : step.phase === "rbac"
                            ? "primary"
                            : step.phase === "auth"
                              ? "info"
                              : "muted"
                    }
                    className="px-1 py-0 font-mono text-[8px] uppercase"
                  >
                    {step.phase}
                  </Badge>
                  <span className={cn("text-[10px] leading-relaxed", step.status === "error" && "text-danger")}>
                    {step.message}
                  </span>
                </div>
                {step.detail ? (
                  <p className="mt-0.5 break-words font-mono text-[9px] text-muted-foreground">{step.detail}</p>
                ) : null}
              </li>
            ))}
          </ol>
        ) : null}
      </div>
    </Panel>
  );
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="block text-[8px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
      {children}
    </span>
  );
}

/** Users paste the bare token; strip an optional pasted "Bearer " prefix and re-add it. */
function toBearerHeader(value: string): string {
  const token = value.trim().replace(/^Bearer\s+/i, "").trim();
  return token ? `Bearer ${token}` : "";
}

function joinUrl(baseUrl: string, pathWithQuery: string): string {
  const base = baseUrl.replace(/\/+$/, "");
  return `${base}${pathWithQuery.startsWith("/") ? pathWithQuery : `/${pathWithQuery}`}`;
}

const LOCALHOST_PRESETS = ["http://localhost:4000", "http://localhost:8000", "http://localhost:8080", "http://localhost:3000"];

/**
 * Picks a real backend for the runner. Default stays the local mock; once a
 * base URL is set here, Send fetches that server for real (subject to its
 * CORS policy). Memory-only — reload returns to the local mock.
 */
function ExternalTargetDialog({
  open,
  onOpenChange,
  onApplyRoute,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onApplyRoute: (route: string) => void;
}) {
  const externalTarget = useStudioStore((state) => state.externalTarget);
  const setExternalTarget = useStudioStore((state) => state.setExternalTarget);
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].external;

  const [baseUrl, setBaseUrl] = React.useState("");
  const [authorization, setAuthorization] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setBaseUrl(externalTarget?.baseUrl ?? "");
    setAuthorization(externalTarget?.authorization ?? "");
    setError(null);
  }, [open, externalTarget]);

  function save() {
    const trimmed = baseUrl.trim();
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      setError(t.invalidUrl);
      return;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      setError(t.invalidProtocol);
      return;
    }
    // Auto-detect: a pasted full URL splits at the origin — the remainder
    // (path + query) becomes the runner route, so nothing is lost. A plain
    // base URL resets the runner route to "/" with GET selected.
    const detectedRoute =
      parsed.pathname && parsed.pathname !== "/" ? `${parsed.pathname}${parsed.search}` : null;
    setExternalTarget({
      baseUrl: parsed.origin,
      authorization: authorization.trim().replace(/^Bearer\s+/i, "").trim(),
    });
    onApplyRoute(detectedRoute ?? "/");
    onOpenChange(false);
    toast(detectedRoute ? t.detectedTitle : t.setTitle, {
      description: detectedRoute
        ? fill(t.detectedBody, { origin: parsed.origin, route: detectedRoute })
        : fill(t.setBody, { origin: parsed.origin }),
      variant: "success",
    });
  }

  function useLocalMock() {
    setExternalTarget(null);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Globe className="size-4 text-info" />
            {t.title}
          </DialogTitle>
          <DialogDescription>{t.desc}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 px-5 py-4">
          <label className="block space-y-1">
            <span className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">{t.baseUrl}</span>
            <Input
              value={baseUrl}
              onChange={(event) => {
                setBaseUrl(event.target.value);
                setError(null);
              }}
              placeholder="https://api.example.com"
              className="h-8 font-mono text-[11px]"
              aria-label="External base URL"
            />
          </label>
          <p className="text-[9.5px] leading-relaxed text-muted-foreground">{t.baseHint}</p>

          <div className="flex flex-wrap gap-1">
            {LOCALHOST_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setBaseUrl(preset);
                  setError(null);
                }}
                className={cn(
                  "focus-ring h-6 rounded border px-2 font-mono text-[9px] transition-colors",
                  baseUrl === preset
                    ? "border-info/40 bg-info-soft/50 text-info-soft-foreground"
                    : "border-border text-muted-foreground hover:bg-secondary hover:text-foreground",
                )}
              >
                {preset}
              </button>
            ))}
          </div>

          <label className="block space-y-1">
            <span className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
              {t.authLabel} <span className="normal-case">{t.authOptional}</span>
            </span>
            <Input
              value={authorization}
              onChange={(event) => setAuthorization(event.target.value)}
              placeholder={t.authPlaceholder}
              className="h-8 font-mono text-[11px]"
              aria-label="External Authorization header"
            />
          </label>
          <p className="text-[9.5px] leading-relaxed text-muted-foreground">{t.authNote}</p>

          {error ? (
            <p className="rounded border border-danger/30 bg-danger-soft/45 px-2.5 py-2 font-mono text-[9.5px] leading-relaxed text-danger-soft-foreground">
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter>
          {externalTarget ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={useLocalMock}
              title="Stop sending externally and go back to the local mock API"
            >
              {t.useLocalMock}
            </Button>
          ) : null}
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            {UI_TEXT[language].common.cancel}
          </Button>
          <Button size="sm" onClick={save}>
            <Globe />
            {t.useTarget}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RequestRunner({ route }: { route: ApiRoute | null }) {
  const tables = useStudioStore((state) => state.tables);
  const sendApiRequest = useStudioStore((state) => state.sendApiRequest);
  const recordApiResult = useStudioStore((state) => state.recordApiResult);
  const setRunnerDraft = useStudioStore((state) => state.setRunnerDraft);
  const externalTarget = useStudioStore((state) => state.externalTarget);
  const setExternalTarget = useStudioStore((state) => state.setExternalTarget);
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].runner;
  // Per-route draft lives in the store so typed ids/bodies and the last
  // response survive studio switches, route switches, and remounts.
  const draft = useStudioStore((state) => (route?.id ? state.runnerDrafts[route.id] : undefined));

  const table = route ? tables.find((candidate) => candidate.name === route.table) ?? null : null;
  const templateBody = route ? initialBody(route, table) : "";

  const [method, setMethod] = React.useState(draft?.method ?? route?.method ?? "GET");
  const [path, setPath] = React.useState(draft?.path ?? route?.path ?? "/courses");
  const [recordId, setRecordId] = React.useState(draft?.recordId ?? "1");
  const [body, setBody] = React.useState(draft?.body ?? templateBody);
  const [page, setPage] = React.useState(draft?.page ?? "1");
  const [limit, setLimit] = React.useState(draft?.limit ?? "10");
  const [sort, setSort] = React.useState(draft?.sort ?? "-id");
  const [search, setSearch] = React.useState(draft?.search ?? "");
  const [include, setInclude] = React.useState(draft?.include ?? "");
  const [filterColumn, setFilterColumn] = React.useState(draft?.filterColumn ?? "none");
  const [filterValue, setFilterValue] = React.useState(draft?.filterValue ?? "");
  const [response, setResponse] = React.useState<MockApiResponse | null>(draft?.response ?? null);
  const [sending, setSending] = React.useState(false);
  const [bodyError, setBodyError] = React.useState<string | null>(null);
  const [targetOpen, setTargetOpen] = React.useState(false);
  // Query controls start collapsed on small screens to save vertical space.
  const [queryOpen, setQueryOpen] = React.useState(() =>
    typeof window === "undefined" ? true : !window.matchMedia("(max-width: 1023px)").matches,
  );

  // Persist every keystroke/response back to the per-route draft.
  React.useEffect(() => {
    if (!route) return;
    setRunnerDraft(route.id, {
      method,
      path,
      recordId,
      body,
      page,
      limit,
      sort,
      search,
      include,
      filterColumn,
      filterValue,
      response,
    });
  }, [route, method, path, recordId, body, page, limit, sort, search, include, filterColumn, filterValue, response, setRunnerDraft]);

  // Follow config edits (method/path/kind/table) without wiping work the user
  // already typed in the runner. A route switch (different id) restores that
  // route's own draft instead of a fresh template.
  const bodyRef = React.useRef(body);
  React.useEffect(() => {
    bodyRef.current = body;
  }, [body]);
  const prevRouteRef = React.useRef({
    id: route?.id ?? null,
    method: route?.method,
    path: route?.path,
    kind: route?.kind,
    table: route?.table,
    sample: templateBody,
  });
  React.useEffect(() => {
    if (!route) return;
    const prev = prevRouteRef.current;
    if (prev.id !== route.id) {
      const stored = useStudioStore.getState().runnerDrafts[route.id];
      const freshTable = tables.find((candidate) => candidate.name === route.table) ?? null;
      const freshBody = stored?.body ?? initialBody(route, freshTable);
      setMethod(stored?.method ?? route.method);
      setPath(stored?.path ?? route.path);
      setRecordId(stored?.recordId ?? "1");
      setBody(freshBody);
      setPage(stored?.page ?? "1");
      setLimit(stored?.limit ?? "10");
      setSort(stored?.sort ?? "-id");
      setSearch(stored?.search ?? "");
      setInclude(stored?.include ?? "");
      setFilterColumn(stored?.filterColumn ?? "none");
      setFilterValue(stored?.filterValue ?? "");
      setResponse(stored?.response ?? null);
      setBodyError(null);
      prevRouteRef.current = {
        id: route.id,
        method: route.method,
        path: route.path,
        kind: route.kind,
        table: route.table,
        sample: freshBody,
      };
      return;
    }
    if (prev.method !== route.method) setMethod(route.method);
    if (prev.path !== route.path) setPath(route.path);
    if (prev.kind !== route.kind || prev.table !== route.table) {
      // Only regenerate the sample body when the user never touched it.
      if (bodyRef.current === prev.sample) {
        const freshTable = tables.find((candidate) => candidate.name === route.table) ?? null;
        const freshBody = initialBody(route, freshTable);
        setBody(freshBody);
        prevRouteRef.current = { ...prevRouteRef.current, sample: freshBody };
      }
    }
    prevRouteRef.current = {
      id: route.id,
      method: route.method,
      path: route.path,
      kind: route.kind,
      table: route.table,
      sample: prevRouteRef.current.sample,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route?.id, route?.method, route?.path, route?.kind, route?.table]);

  if (!route) {
    return (
      <Panel className="border-dashed bg-surface-sunken/20">
        <EmptyState
          icon={<ArrowUpRight />}
          title={t.selectEndpointTitle}
          description={t.selectEndpointBody}
        />
      </Panel>
    );
  }

  const hasId = /:id\b/.test(path);
  const isList = route.kind === "list" || route.kind === "nested-list";
  const canSendBody = BODY_METHODS.has(method);

  const resolvedPath = path.replace(/:id\b/g, encodeURIComponent(recordId.trim() || "1"));
  const params = new URLSearchParams();
  if (method === "GET" && isList) {
    if (page.trim()) params.set("page", page.trim());
    if (limit.trim()) params.set("limit", limit.trim());
    if (sort.trim()) params.set("sort", sort.trim());
    if (search.trim()) params.set("q", search.trim());
    if (include.trim()) params.set("include", include.trim());
    if (filterColumn !== "none" && filterValue.trim()) {
      params.set(`filter[${filterColumn}]`, filterValue.trim());
    }
  }
  const query = params.toString();
  const fullPath = `${resolvedPath}${query ? `?${query}` : ""}`;

  function applyExternalRoute(route: string) {
    // Confirming an external target starts the runner fresh: GET + the given
    // route (just "/" for a plain base URL, or the auto-detected route).
    setMethod("GET");
    setPath(route);
    setRecordId("1");
    setResponse(null);
  }

  async function sendExternal(parsed: unknown): Promise<MockApiResponse> {
    const target = externalTarget!;
    const url = joinUrl(target.baseUrl, fullPath);
    const headers: Record<string, string> = {};
    if (parsed !== undefined) headers["content-type"] = "application/json";
    const authorization = toBearerHeader(target.authorization);
    if (authorization) headers.authorization = authorization;
    const startedAt = performance.now();
    const traceStep = (message: string, status: "ok" | "error" | "info", detail?: string) => ({
      id: makeId("trace"),
      at: nowIso(),
      phase: "http" as const,
      message,
      detail,
      status,
    });
    try {
      const httpResponse = await fetch(url, {
        method,
        headers,
        ...(parsed === undefined ? {} : { body: JSON.stringify(parsed) }),
      });
      const text = await httpResponse.text();
      let body: unknown = text;
      if (text) {
        try {
          body = JSON.parse(text);
        } catch {
          body = text;
        }
      } else {
        body = null;
      }
      const headersObject: Record<string, string> = {};
      httpResponse.headers.forEach((value, key) => {
        headersObject[key] = value;
      });
      const durationMs = Math.round(performance.now() - startedAt);
      return {
        status: httpResponse.status,
        statusText: httpResponse.statusText || String(httpResponse.status),
        headers: headersObject,
        body,
        sql: [],
        trace: [
          traceStep(`${method} ${url}`, "ok", `external target · ${durationMs}ms`),
          traceStep(
            `${httpResponse.status} ${httpResponse.statusText || ""}`.trim(),
            httpResponse.status < 400 ? "ok" : "error",
            "response from the external server (local SQLite not involved)",
          ),
        ],
        durationMs,
        mutated: false,
        mocked: false,
        transport: "external",
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const durationMs = Math.round(performance.now() - startedAt);
      return {
        status: 502,
        statusText: "Bad Gateway",
        headers: {},
        body: {
          error: {
            code: "fetch_failed",
            message: `Could not reach ${url}. Check the server is running there and allows CORS from this origin. (${message})`,
          },
        },
        sql: [],
        trace: [traceStep(`${method} ${url}`, "error", message)],
        durationMs,
        mutated: false,
        mocked: false,
        transport: "external",
      };
    }
  }

  async function send() {
    let parsed: unknown = undefined;
    if (canSendBody && body.trim()) {
      try {
        parsed = JSON.parse(body);
        setBodyError(null);
      } catch (error) {
        setBodyError(error instanceof Error ? error.message : "Invalid JSON body");
        toast(t.invalidJson, { description: t.invalidJsonBody, variant: "error" });
        return;
      }
    }
    setSending(true);
    try {
      if (externalTarget) {
        const result = await sendExternal(parsed);
        recordApiResult(result, {
          method: method as ApiRoute["method"],
          path: fullPath,
          headers: {
            ...(parsed === undefined ? {} : { "content-type": "application/json" }),
            ...(toBearerHeader(externalTarget.authorization)
              ? { authorization: toBearerHeader(externalTarget.authorization) }
              : {}),
          },
          body: parsed,
        });
        setResponse(result);
      } else {
        const result = await sendApiRequest({ method: method as ApiRoute["method"], path: fullPath, body: parsed });
        setResponse(result);
      }
    } catch (error) {
      toast(t.requestFailed, {
        description: error instanceof Error ? error.message : String(error),
        variant: "error",
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 p-2 3xl:gap-3 3xl:p-3">
      <Panel className="max-h-[46%] shrink-0 overflow-y-auto lg:max-h-[54%]">
        <PanelHeader
          dense
          icon={<Send />}
          title={t.request}
          description={`${method} ${fullPath}`}
          actions={
            <Badge variant={method === "GET" ? "info" : method === "DELETE" ? "danger" : "primary"} className="font-mono">
              {route.kind}
            </Badge>
          }
        />
        <div className="space-y-2.5 p-2.5">
          <div
            className={cn(
              "flex flex-wrap items-center gap-1.5 rounded border px-2 py-1.5 text-[9.5px]",
              externalTarget
                ? "border-info/35 bg-info-soft/30 text-info-soft-foreground"
                : "border-border bg-surface-sunken text-muted-foreground",
            )}
          >
            <Globe className="size-3 shrink-0" />
            {externalTarget ? (
              <>
                <span className="shrink-0 font-semibold">{t.externalTarget}</span>
                <span className="min-w-0 truncate font-mono">{externalTarget.baseUrl}</span>
                <Button
                  variant="outline"
                  size="sm"
                  className="ml-auto h-6 shrink-0 gap-1.5 border-info/50 bg-info-soft/50 px-2.5 text-[10px] font-semibold text-info-soft-foreground hover:bg-info-soft hover:text-info-soft-foreground"
                  onClick={() => setTargetOpen(true)}
                >
                  <Globe className="size-3.5" />
                  {t.changeTarget}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-5 shrink-0 px-1.5 text-[9px]"
                  onClick={() => setExternalTarget(null)}
                  title="Stop sending externally and go back to the local mock API"
                >
                  {t.localMock}
                </Button>
              </>
            ) : (
              <>
                <span className="truncate">{t.localTarget}</span>
                <Button
                  variant="outline"
                  size="sm"
                  className="ml-auto h-6 shrink-0 gap-1.5 border-info/50 bg-info-soft/50 px-2.5 text-[10px] font-semibold text-info-soft-foreground hover:bg-info-soft hover:text-info-soft-foreground"
                  onClick={() => setTargetOpen(true)}
                >
                  <Globe className="size-3.5" />
                  {t.useExternal}
                </Button>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Select value={method} onValueChange={(value) => setMethod(value as HttpMethod)}>
              <SelectTrigger
                className={cn(
                  "h-8 w-[108px] shrink-0 px-2 font-mono text-[10px] font-bold",
                  METHOD_ACTIVE_STYLES[method],
                )}
                aria-label="HTTP method"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {METHODS.map((item) => (
                  <SelectItem key={item} value={item} className={cn("font-mono text-[11px] font-bold", METHOD_TEXT_STYLES[item])}>
                    <span className="flex items-center gap-2">
                      <span className={cn("size-2 shrink-0 rounded-full", METHOD_DOT_STYLES[item])} />
                      {item}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              value={path}
              onChange={(event) => setPath(event.target.value)}
              className="h-8 min-w-[130px] flex-1 font-mono text-[10.5px]"
              aria-label="Request path"
              placeholder="/courses/:id"
            />
            {hasId ? (
              <label className="flex shrink-0 flex-col gap-0.5">
                <FieldLabel>ID</FieldLabel>
                <Input
                  value={recordId}
                  onChange={(event) => setRecordId(event.target.value)}
                  className="h-8 w-16 px-2 font-mono text-[10.5px]"
                  aria-label="Path id"
                  placeholder="1"
                />
              </label>
            ) : null}
            <Button size="sm" className="h-8 shrink-0 gap-1.5" disabled={sending} onClick={() => void send()}>
              {sending ? <Loader2 className="animate-spin" /> : <CirclePlay />}
              {sending ? t.sending : t.send}
            </Button>
          </div>

          <div className="flex items-center gap-1.5 rounded border border-border bg-surface-sunken px-2 py-1 font-mono text-[9px] text-muted-foreground">
            <span className="text-primary">→</span>
            <span className="truncate">
              {externalTarget ? joinUrl(externalTarget.baseUrl, fullPath) : `/mock-api${fullPath}`}
            </span>
            <span className="ml-auto hidden shrink-0 sm:inline">
              {canSendBody ? "json" : "no body"}
            </span>
          </div>

          {method === "GET" && isList ? (
            <div className="space-y-1.5 rounded-md border border-border bg-surface-sunken/40 p-2">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setQueryOpen((open) => !open)}
                  aria-expanded={queryOpen}
                  className="focus-ring flex items-center gap-1 rounded text-[8.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground transition-colors hover:text-foreground"
                >
                  <ChevronDown className={cn("size-3 transition-transform", !queryOpen && "-rotate-90")} />
                  <Sparkles className="size-2.5" />
                  {t.queryTitle}
                </button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-5 px-1 text-[8.5px] text-muted-foreground"
                  onClick={() => {
                    setPage("1");
                    setLimit("10");
                    setSort("-id");
                    setSearch("");
                    setInclude("");
                    setFilterColumn("none");
                    setFilterValue("");
                  }}
                >
                  {t.reset}
                </Button>
              </div>
              {queryOpen ? (
                <div className="space-y-1.5">
                  <div className="grid grid-cols-3 gap-1.5">
                    <label className="block space-y-0.5">
                      <FieldLabel>{t.page}</FieldLabel>
                      <Input value={page} onChange={(event) => setPage(event.target.value)} className="h-7 font-mono text-[10px]" placeholder="1" aria-label="Page" />
                    </label>
                    <label className="block space-y-0.5">
                      <FieldLabel>{t.limit}</FieldLabel>
                      <Input value={limit} onChange={(event) => setLimit(event.target.value)} className="h-7 font-mono text-[10px]" placeholder="10" aria-label="Limit" />
                    </label>
                    <label className="block space-y-0.5">
                      <FieldLabel>{t.sort}</FieldLabel>
                      <Input value={sort} onChange={(event) => setSort(event.target.value)} className="h-7 font-mono text-[10px]" placeholder="-id" aria-label="Sort" />
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <label className="block space-y-0.5">
                      <FieldLabel>{t.search}</FieldLabel>
                      <Input value={search} onChange={(event) => setSearch(event.target.value)} className="h-7 text-[10px]" placeholder="q=search text" aria-label="Search" />
                    </label>
                    <label className="block space-y-0.5">
                      <FieldLabel>{t.include}</FieldLabel>
                      <Input value={include} onChange={(event) => setInclude(event.target.value)} className="h-7 font-mono text-[10px]" placeholder="lessons,owner" aria-label="Include relations" />
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <label className="block space-y-0.5">
                      <FieldLabel>{t.filterColumn}</FieldLabel>
                      <Select value={filterColumn} onValueChange={setFilterColumn}>
                        <SelectTrigger className="h-7 px-2 font-mono text-[9.5px]" aria-label="Filter column">
                          <SelectValue placeholder="filter column" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none" className="font-mono text-[10px]">
                            no filter
                          </SelectItem>
                          {(table?.columns ?? []).map((column) => (
                            <SelectItem key={column.id} value={column.name} className="font-mono text-[10px]">
                              filter[{column.name}]
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </label>
                    <label className="block space-y-0.5">
                      <FieldLabel>{t.filterValue}</FieldLabel>
                      <Input
                        value={filterValue}
                        onChange={(event) => setFilterValue(event.target.value)}
                        className="h-7 text-[10px]"
                        placeholder="value"
                        aria-label="Filter value"
                        disabled={filterColumn === "none"}
                      />
                    </label>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {canSendBody ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1 text-[8.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                  <FileJson2 className="size-2.5" />
                  {t.jsonBody}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-5 gap-1 px-1 text-[8.5px] text-muted-foreground"
                    onClick={() => setBody(initialBody(route, table))}
                  >
                    <Wand2 className="size-2.5" />
                    {t.sample}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-5 gap-1 px-1 text-[8.5px] text-muted-foreground"
                    onClick={() => {
                      try {
                        setBody(JSON.stringify(JSON.parse(body), null, 2));
                        setBodyError(null);
                      } catch {
                        setBodyError(t.formatInvalid);
                      }
                    }}
                  >
                    <Braces className="size-2.5" />
                    {t.format}
                  </Button>
                </div>
              </div>
              <div className="h-[142px] overflow-auto">
                <CodeEditor
                  value={body}
                  onChange={(value) => {
                    setBody(value);
                    setBodyError(null);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                      event.preventDefault();
                      if (!sending) void send();
                    }
                  }}
                  language="json"
                  height="auto"
                  minHeight="0px"
                  ariaLabel="JSON request body"
                />
              </div>
              {bodyError ? <p className="font-mono text-[9px] text-danger">{bodyError}</p> : null}
            </div>
          ) : (
            <p className="rounded border border-dashed border-border px-2 py-1.5 text-[9.5px] text-muted-foreground">
              {method} {t.noBody}
            </p>
          )}
        </div>
      </Panel>

      <RunnerResponse response={response} requestMethod={method} onClear={() => setResponse(null)} />

      <ExternalTargetDialog open={targetOpen} onOpenChange={setTargetOpen} onApplyRoute={applyExternalRoute} />
    </div>
  );
}
