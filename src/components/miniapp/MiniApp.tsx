"use client";

import * as React from "react";
import {
  Boxes,
  ChevronLeft,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
} from "@/components/ui/icons";
import type { ApiRoute, ColumnSchema, TableSchema } from "@/types/studio";
import { useStudioStore } from "@/store/useStudioStore";
import { resolveUsersSpec } from "@/lib/engine/auth-service";
import { primaryKeyOf } from "@/lib/db/schema-compiler";
import { MiniAppBuilder } from "@/components/miniapp/MiniAppBuilder";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { fill, UI_TEXT, type Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Row = Record<string, unknown>;

export interface MiniSession {
  accessToken: string;
  refreshToken: string;
  user: { id: number; email: string; role: string; name: string };
  expiresAt: number;
}

type ApiFetch = (
  path: string,
  init?: { method?: string; body?: unknown },
  retried?: boolean,
) => Promise<{ status: number; body: any }>;

export const SESSION_KEY = "backend-studio-miniapp-session";

export function loadSession(): MiniSession | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MiniSession;
    return parsed.accessToken && parsed.refreshToken ? parsed : null;
  } catch {
    return null;
  }
}

export function saveSession(session: MiniSession | null): void {
  try {
    if (session) window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else window.sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // sessionStorage unavailable — session simply won't persist across reloads.
  }
}

function listRouteFor(routes: ApiRoute[], tableName: string): ApiRoute | undefined {
  return routes.find(
    (route) => route.enabled && route.table === tableName && route.method === "GET" && !route.path.includes(":"),
  );
}
function detailRouteFor(routes: ApiRoute[], tableName: string): ApiRoute | undefined {
  return routes.find(
    (route) => route.enabled && route.table === tableName && route.method === "GET" && route.path.includes(":"),
  );
}
function createRouteFor(routes: ApiRoute[], tableName: string): ApiRoute | undefined {
  return routes.find((route) => route.enabled && route.table === tableName && route.method === "POST");
}
function updateRouteFor(routes: ApiRoute[], tableName: string): ApiRoute | undefined {
  return (
    routes.find((route) => route.enabled && route.table === tableName && route.method === "PATCH") ??
    routes.find((route) => route.enabled && route.table === tableName && route.method === "PUT")
  );
}
function deleteRouteFor(routes: ApiRoute[], tableName: string): ApiRoute | undefined {
  return routes.find((route) => route.enabled && route.table === tableName && route.method === "DELETE");
}

function fillPath(path: string, value: unknown): string {
  return path.replace(/:[^/]+/g, encodeURIComponent(String(value)));
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  if (value instanceof Uint8Array) return `<blob ${value.byteLength}>`;
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function errorMessage(body: any, fallback: string): string {
  const message = body?.error?.message;
  if (typeof message === "string" && message) return message;
  const detail = body?.error?.details?.[0]?.message;
  return typeof detail === "string" && detail ? detail : fallback;
}

function stripQuotes(value: string): string {
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  return value;
}

/** Columns the generated form may edit: no server-generated fields, no hidden ones (except passwords on create). */
function formColumns(table: TableSchema, mode: "create" | "edit"): ColumnSchema[] {
  return table.columns.filter((column) => {
    if (column.primaryKey && (column.autoIncrement || mode === "edit")) return false;
    if (column.transform === "now" || column.transform === "uuid") return false;
    if (column.hidden && !(mode === "create" && column.name.toLowerCase().includes("password"))) return false;
    return true;
  });
}

interface RecordFormProps {
  table: TableSchema;
  tables: TableSchema[];
  routes: ApiRoute[];
  mode: "create" | "edit";
  initial: Row | null;
  apiFetch: ApiFetch;
  t: (typeof UI_TEXT)["en"]["miniapp"];
  onDone: () => void;
  onCancel: () => void;
}

function RecordForm({ table, tables, routes, mode, initial, apiFetch, t, onDone, onCancel }: RecordFormProps) {
  const fields = React.useMemo(() => formColumns(table, mode), [table, mode]);
  const pk = primaryKeyOf(table);
  const [values, setValues] = React.useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const column of fields) {
      const raw = initial?.[column.name];
      if (raw !== null && raw !== undefined && !(raw instanceof Uint8Array)) {
        init[column.name] = typeof raw === "object" ? JSON.stringify(raw) : String(raw);
      } else if (mode === "create" && column.default !== null) {
        init[column.name] = stripQuotes(String(column.default));
      }
    }
    return init;
  });
  const [fkOptions, setFkOptions] = React.useState<Record<string, { value: string; label: string }[]>>({});
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    let alive = true;
    void (async () => {
      const entries: [string, { value: string; label: string }[]][] = [];
      for (const column of fields) {
        const fk = column.foreignKey;
        if (!fk) continue;
        const parent = tables.find((candidate) => candidate.name === fk.table);
        const parentRoute = parent ? listRouteFor(routes, parent.name) : undefined;
        const parentPk = parent ? primaryKeyOf(parent) : null;
        if (!parent || !parentRoute || !parentPk) {
          entries.push([column.name, []]);
          continue;
        }
        const res = await apiFetch(`${parentRoute.path}${parentRoute.path.includes("?") ? "" : "?limit=200"}`);
        const rows: Row[] = Array.isArray(res.body?.data) ? res.body.data : [];
        const display =
          parent.columns.find(
            (candidate) =>
              candidate.name !== parentPk.name && ["email", "title", "name"].includes(candidate.name),
          ) ?? parent.columns.find((candidate) => candidate.name !== parentPk.name && candidate.type === "TEXT");
        entries.push([
          column.name,
          rows.map((row) => ({
            value: String(row[parentPk.name]),
            label:
              display && display.name !== parentPk.name
                ? `${String(row[parentPk.name])} · ${String(row[display.name] ?? "")}`
                : String(row[parentPk.name]),
          })),
        ]);
      }
      if (alive) setFkOptions(Object.fromEntries(entries));
    })();
    return () => {
      alive = false;
    };
    // apiFetch identity changes per render; fields/table identity are the real inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fields, table, tables, routes]);

  function setValue(name: string, value: string) {
    setValues((prev) => ({ ...prev, [name]: value }));
  }

  async function submit() {
    const route = mode === "create" ? createRouteFor(routes, table.name) : updateRouteFor(routes, table.name);
    if (!route) return;
    const payload: Record<string, unknown> = {};
    for (const column of fields) {
      const raw = (values[column.name] ?? "").trim();
      if (!raw) continue;
      if (column.type === "INTEGER" || column.type === "REAL") {
        const num = Number(raw);
        payload[column.name] = Number.isFinite(num) ? num : raw;
      } else if (column.type === "BOOLEAN") {
        payload[column.name] = raw === "1" || raw === "true" ? 1 : 0;
      } else if (column.type === "JSON") {
        try {
          payload[column.name] = JSON.parse(raw) as unknown;
        } catch {
          payload[column.name] = raw;
        }
      } else {
        payload[column.name] = raw;
      }
    }
    const path =
      mode === "create" ? route.path : fillPath(route.path, initial?.[pk?.name ?? "id"]);
    setSaving(true);
    setError(null);
    const res = await apiFetch(path, { method: route.method, body: payload });
    setSaving(false);
    if (res.status >= 200 && res.status < 300) {
      onDone();
      return;
    }
    setError(errorMessage(res.body, `HTTP ${res.status}`));
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map((column) => {
          const value = values[column.name] ?? "";
          const enumValues = column.validation.enumValues ?? [];
          return (
            <label key={column.id} className="block space-y-1">
              <span className="text-[10px] font-medium text-muted-foreground">
                {column.name}
                {column.notNull || column.validation.required ? " *" : ""}
                <span className="ml-1 font-mono text-[8.5px] uppercase text-muted-foreground/60">{column.type}</span>
              </span>
              {enumValues.length > 0 ? (
                <Select value={value || undefined} onValueChange={(next) => setValue(column.name, next)}>
                  <SelectTrigger className="h-8 text-[11px]" aria-label={column.name}>
                    <SelectValue placeholder={column.name} />
                  </SelectTrigger>
                  <SelectContent>
                    {enumValues.map((entry) => (
                      <SelectItem key={entry} value={entry} className="text-[11px]">
                        {entry}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : column.foreignKey ? (
                <Select value={value || undefined} onValueChange={(next) => setValue(column.name, next)}>
                  <SelectTrigger className="h-8 text-[11px]" aria-label={column.name}>
                    <SelectValue placeholder={column.foreignKey.table} />
                  </SelectTrigger>
                  <SelectContent>
                    {(fkOptions[column.name] ?? []).map((option) => (
                      <SelectItem key={option.value} value={option.value} className="text-[11px]">
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : column.type === "BOOLEAN" ? (
                <Select value={value || undefined} onValueChange={(next) => setValue(column.name, next)}>
                  <SelectTrigger className="h-8 text-[11px]" aria-label={column.name}>
                    <SelectValue placeholder={column.name} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1" className="text-[11px]">true</SelectItem>
                    <SelectItem value="0" className="text-[11px]">false</SelectItem>
                  </SelectContent>
                </Select>
              ) : column.type === "JSON" ? (
                <textarea
                  value={value}
                  onChange={(event) => setValue(column.name, event.target.value)}
                  rows={3}
                  className="w-full rounded-md border border-border bg-card px-2 py-1.5 font-mono text-[11px] text-foreground outline-none focus:border-primary/60"
                  aria-label={column.name}
                />
              ) : (
                <Input
                  type={
                    column.name.toLowerCase().includes("password")
                      ? "password"
                      : column.type === "INTEGER" || column.type === "REAL"
                        ? "number"
                        : "text"
                  }
                  step={column.type === "REAL" ? "any" : undefined}
                  value={value}
                  onChange={(event) => setValue(column.name, event.target.value)}
                  placeholder={column.default !== null ? `default: ${column.default}` : column.name}
                  className="h-8 text-[11px]"
                  aria-label={column.name}
                />
              )}
            </label>
          );
        })}
      </div>
      {error ? (
        <p className="break-words rounded border border-danger/35 bg-danger-soft/50 px-2 py-1.5 text-[10.5px] text-danger">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button size="sm" className="h-8 gap-1.5 text-[11px]" onClick={() => void submit()} disabled={saving}>
          {saving ? <Loader2 className="animate-spin" /> : null}
          {t.save}
        </Button>
        <Button size="sm" variant="outline" className="h-8 text-[11px]" onClick={onCancel} disabled={saving}>
          {t.cancel}
        </Button>
      </div>
    </div>
  );
}

type ViewState =
  | { kind: "list" }
  | { kind: "detail"; row: Row }
  | { kind: "form"; mode: "create" | "edit"; row: Row | null };

export function MiniApp() {
  const language = useStudioStore((state) => state.language as Lang);
  const t = UI_TEXT[language].miniapp;
  const tables = useStudioStore((state) => state.tables);
  const routes = useStudioStore((state) => state.routes);
  const setMiniAppOpen = useStudioStore((state) => state.setMiniAppOpen);

  const authRequired = React.useMemo(() => resolveUsersSpec(tables) !== null, [tables]);
  const [session, setSession] = React.useState<MiniSession | null>(() => loadSession());
  const [tab, setTab] = React.useState<"auto" | "builder">("auto");
  const sessionRef = React.useRef<MiniSession | null>(session);
  sessionRef.current = session;
  const [authNotice, setAuthNotice] = React.useState<string | null>(null);
  const [loginEmail, setLoginEmail] = React.useState("");
  const [loginPassword, setLoginPassword] = React.useState("");
  const [loginBusy, setLoginBusy] = React.useState(false);
  const [loginError, setLoginError] = React.useState<string | null>(null);

  const listableTables = React.useMemo(
    () => tables.filter((table) => listRouteFor(routes, table.name)),
    [tables, routes],
  );
  const [selectedTableId, setSelectedTableId] = React.useState<string | null>(null);
  const table: TableSchema | null =
    tables.find((candidate) => candidate.id === selectedTableId) ?? listableTables[0] ?? null;

  const [view, setView] = React.useState<ViewState>({ kind: "list" });
  const [rows, setRows] = React.useState<Row[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [fetchTick, setFetchTick] = React.useState(0);
  const [armedDelete, setArmedDelete] = React.useState<string | null>(null);

  const pk = table ? primaryKeyOf(table) : null;
  const createRoute = table ? createRouteFor(routes, table.name) : undefined;
  const updateRoute = table ? updateRouteFor(routes, table.name) : undefined;
  const deleteRoute = table ? deleteRouteFor(routes, table.name) : undefined;

  function applySession(next: MiniSession | null) {
    sessionRef.current = next;
    saveSession(next);
    setSession(next);
  }

  async function refreshSession(): Promise<MiniSession | null> {
    const current = sessionRef.current;
    if (!current) return null;
    const response = await fetch("/mock-api/auth/refresh", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refreshToken: current.refreshToken }),
    }).catch(() => null);
    if (!response || !response.ok) return null;
    const body = (await response.json().catch(() => ({}))) as any;
    if (typeof body.accessToken !== "string" || typeof body.refreshToken !== "string" || !body.user) return null;
    const next: MiniSession = {
      accessToken: body.accessToken,
      refreshToken: body.refreshToken,
      user: body.user,
      expiresAt: Math.floor(Date.now() / 1000) + (typeof body.expiresIn === "number" ? body.expiresIn : 900),
    };
    applySession(next);
    return next;
  }

  const apiFetch: ApiFetch = async (path, init = {}, retried = false) => {
    const token = sessionRef.current?.accessToken;
    let response: Response;
    try {
      response = await fetch(`/mock-api${path}`, {
        method: init.method ?? "GET",
        headers: {
          "content-type": "application/json",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      });
    } catch {
      return { status: 0, body: { error: { message: "Network error" } } };
    }
    const body = (await response.json().catch(() => null)) as any;
    if (response.status === 401 && sessionRef.current && !retried && !path.startsWith("/auth/")) {
      const refreshed = await refreshSession();
      if (refreshed) return apiFetch(path, init, true);
      applySession(null);
      setAuthNotice(t.sessionExpired);
      return { status: response.status, body };
    }
    return { status: response.status, body };
  };

  // Expired token restored from sessionStorage: refresh once on mount.
  React.useEffect(() => {
    const stored = loadSession();
    if (stored && stored.expiresAt <= Math.floor(Date.now() / 1000)) {
      void refreshSession().then((next) => {
        if (!next) applySession(null);
      });
    }
    // Mount-only check; refreshSession reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function login() {
    setLoginBusy(true);
    setLoginError(null);
    const response = await fetch("/mock-api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: loginEmail.trim(), password: loginPassword }),
    }).catch(() => null);
    setLoginBusy(false);
    if (!response) {
      setLoginError(t.loadFailed);
      return;
    }
    const body = (await response.json().catch(() => ({}))) as any;
    if (!response.ok || typeof body.accessToken !== "string") {
      setLoginError(errorMessage(body, `HTTP ${response.status}`));
      return;
    }
    applySession({
      accessToken: body.accessToken,
      refreshToken: body.refreshToken,
      user: body.user,
      expiresAt: Math.floor(Date.now() / 1000) + (typeof body.expiresIn === "number" ? body.expiresIn : 900),
    });
    setAuthNotice(null);
    setLoginPassword("");
  }

  async function logout() {
    const current = sessionRef.current;
    if (current) {
      await fetch("/mock-api/auth/logout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ refreshToken: current.refreshToken }),
      }).catch(() => undefined);
    }
    applySession(null);
    setView({ kind: "list" });
  }

  // List loading (also the reload trigger after mutations via fetchTick).
  React.useEffect(() => {
    if (view.kind !== "list" || !table) return;
    const route = listRouteFor(routes, table.name);
    if (!route) {
      setRows([]);
      return;
    }
    let alive = true;
    setLoading(true);
    setLoadError(null);
    void (async () => {
      const res = await apiFetch(`${route.path}${route.path.includes("?") ? "" : "?limit=100"}`);
      if (!alive) return;
      if (Array.isArray(res.body?.data)) {
        setRows(res.body.data);
        setLoadError(null);
      } else {
        setRows([]);
        setLoadError(errorMessage(res.body, t.loadFailed));
      }
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
    // apiFetch reads refs only; table/view/session drives reloads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table?.id, view.kind, fetchTick, session?.accessToken]);

  function selectTable(id: string) {
    setSelectedTableId(id);
    setView({ kind: "list" });
    setArmedDelete(null);
  }

  async function openDetail(row: Row) {
    setArmedDelete(null);
    if (!table || !pk) {
      setView({ kind: "detail", row });
      return;
    }
    const route = detailRouteFor(routes, table.name);
    if (!route) {
      setView({ kind: "detail", row });
      return;
    }
    const res = await apiFetch(fillPath(route.path, row[pk.name]));
    if (res.body?.data && typeof res.body.data === "object") {
      setView({ kind: "detail", row: res.body.data });
    } else if (res.status === 0 || res.status >= 400) {
      setLoadError(errorMessage(res.body, t.loadFailed));
      setView({ kind: "detail", row });
    } else {
      setView({ kind: "detail", row });
    }
  }

  async function removeRow(row: Row) {
    if (!table || !pk || !deleteRoute) return;
    const key = String(row[pk.name]);
    if (armedDelete !== key) {
      setArmedDelete(key);
      return;
    }
    setArmedDelete(null);
    const res = await apiFetch(fillPath(deleteRoute.path, row[pk.name]), { method: "DELETE" });
    if (res.status >= 200 && res.status < 300) {
      if (view.kind === "detail") setView({ kind: "list" });
      else setFetchTick((tick) => tick + 1);
    } else {
      setLoadError(errorMessage(res.body, `HTTP ${res.status}`));
    }
  }

  const header = (
    <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-card px-3">
      <div className="flex size-7 items-center justify-center rounded-md bg-gradient-to-br from-[#46a381] to-[#2f7a5c] text-white">
        <Boxes className="size-4" />
      </div>
      <span className="hidden text-[12px] font-semibold text-foreground sm:inline">{t.title}</span>
      <div className="flex items-center gap-0.5 rounded-md border border-border bg-surface-sunken p-0.5">
        <Button
          size="sm"
          variant={tab === "auto" ? "default" : "ghost"}
          className="h-6 px-2 text-[10px]"
          onClick={() => setTab("auto")}
        >
          {t.autoTab}
        </Button>
        <Button
          size="sm"
          variant={tab === "builder" ? "default" : "ghost"}
          className="h-6 px-2 text-[10px]"
          onClick={() => setTab("builder")}
        >
          {t.builderTab}
        </Button>
      </div>
      <div className="ml-auto flex items-center gap-1.5">
        {authRequired && session ? (
          <>
            <Badge variant="success" className="hidden gap-1 sm:inline-flex">
              <ShieldCheck className="size-3" />
              {fill(t.signedInAs, { name: session.user.name })}
            </Badge>
            <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-[10px]" onClick={() => void logout()}>
              <LogOut />
              <span className="hidden sm:inline">{t.logoutBtn}</span>
            </Button>
          </>
        ) : (
          <Badge variant="muted" className="hidden sm:inline-flex">
            {t.guestMode}
          </Badge>
        )}
        <Button
          variant="outline"
          size="sm"
          className="h-7 gap-1.5 text-[10px]"
          onClick={() => setMiniAppOpen(false)}
        >
          <ChevronLeft />
          <span className="hidden sm:inline">{t.backToStudio}</span>
        </Button>
      </div>
    </div>
  );

  if (tab !== "builder" && authRequired && !session) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col bg-background">
        {header}
        <div className="flex min-h-0 flex-1 items-center justify-center px-4">
          <div className="w-full max-w-sm space-y-3 rounded-xl border border-border bg-card p-5 shadow-lg">
            <div className="space-y-1 text-center">
              <p className="flex items-center justify-center gap-1.5 text-[15px] font-semibold text-foreground">
                <Lock className="size-4 text-primary" />
                {t.loginTitle}
              </p>
              <p className="text-[11px] text-muted-foreground">{t.loginDesc}</p>
            </div>
            {authNotice ? (
              <p className="rounded border border-warning/40 bg-warning-soft/50 px-2 py-1.5 text-center text-[10.5px] text-warning">
                {authNotice}
              </p>
            ) : null}
            <form
              className="space-y-2"
              onSubmit={(event) => {
                event.preventDefault();
                void login();
              }}
            >
              <label className="block space-y-1">
                <span className="text-[10px] font-medium text-muted-foreground">{t.email}</span>
                <Input
                  type="email"
                  autoComplete="username"
                  value={loginEmail}
                  onChange={(event) => setLoginEmail(event.target.value)}
                  placeholder="alice@coursehub.dev"
                  className="h-8 text-[12px]"
                  aria-label={t.email}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[10px] font-medium text-muted-foreground">{t.password}</span>
                <Input
                  type="password"
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={(event) => setLoginPassword(event.target.value)}
                  className="h-8 text-[12px]"
                  aria-label={t.password}
                />
              </label>
              {loginError ? (
                <p className="break-words rounded border border-danger/35 bg-danger-soft/50 px-2 py-1.5 text-[10.5px] text-danger">
                  {loginError}
                </p>
              ) : null}
              <Button type="submit" className="h-8 w-full gap-1.5 text-[11px]" disabled={loginBusy || !loginEmail.trim() || !loginPassword}>
                {loginBusy ? <Loader2 className="animate-spin" /> : <LogIn />}
                {t.loginBtn}
              </Button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  const visibleColumns = table ? table.columns.filter((column) => !column.hidden) : [];

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-background">
      {header}
      {tab === "builder" ? (
        <div className="min-h-0 flex-1">
          <MiniAppBuilder />
        </div>
      ) : (
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <aside className="shrink-0 border-b border-border bg-surface-sunken/40 md:flex md:w-52 md:flex-col md:border-b-0 md:border-r xl:w-60">
          <p className="hidden px-3 pb-1 pt-2.5 text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-foreground md:block">
            {t.selectTable}
          </p>
          <div className="flex gap-1 overflow-x-auto p-2 md:flex-col md:overflow-visible">
            {listableTables.map((candidate) => (
              <button
                key={candidate.id}
                type="button"
                onClick={() => selectTable(candidate.id)}
                className={cn(
                  "focus-ring shrink-0 rounded-md border px-2.5 py-1.5 text-left font-mono text-[11px] transition-colors md:w-full",
                  table?.id === candidate.id
                    ? "border-primary/40 bg-primary-soft/60 text-foreground"
                    : "border-transparent text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                {candidate.name}
              </button>
            ))}
          </div>
        </aside>

        <main className="min-h-0 min-w-0 flex-1 overflow-y-auto p-3">
          {!table ? (
            <p className="py-10 text-center text-[11px] text-muted-foreground">{t.noRoutesForTable}</p>
          ) : view.kind === "form" ? (
            <div className="mx-auto max-w-2xl space-y-3">
              <p className="text-[13px] font-semibold text-foreground">
                {view.mode === "create"
                  ? fill(t.createTitle, { table: table.name })
                  : fill(t.editTitle, { table: table.name })}
              </p>
              <RecordForm
                table={table}
                tables={tables}
                routes={routes}
                mode={view.mode}
                initial={view.row}
                apiFetch={apiFetch}
                t={t}
                onDone={() => {
                  if (view.mode === "edit" && view.row) setView({ kind: "detail", row: view.row });
                  else setView({ kind: "list" });
                  setFetchTick((tick) => tick + 1);
                }}
                onCancel={() => {
                  if (view.mode === "edit" && view.row) setView({ kind: "detail", row: view.row });
                  else setView({ kind: "list" });
                }}
              />
            </div>
          ) : view.kind === "detail" ? (
            <div className="mx-auto max-w-2xl space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="ghost" size="sm" className="h-7 gap-1 px-1.5 text-[11px]" onClick={() => setView({ kind: "list" })}>
                  <ChevronLeft className="size-3.5" />
                  {table.name}
                </Button>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {pk ? formatCell(view.row[pk.name]) : ""}
                </span>
                <div className="ml-auto flex gap-1.5">
                  {updateRoute ? (
                    <Button variant="outline" size="sm" className="h-7 gap-1.5 text-[11px]" onClick={() => setView({ kind: "form", mode: "edit", row: view.row })}>
                      <Pencil />
                      {t.edit}
                    </Button>
                  ) : null}
                  {deleteRoute ? (
                    <Button
                      variant={armedDelete === String(view.row[pk?.name ?? ""]) ? "destructive" : "outline"}
                      size="sm"
                      className="h-7 gap-1.5 text-[11px]"
                      onClick={() => void removeRow(view.row)}
                    >
                      <Trash2 />
                      {armedDelete === String(view.row[pk?.name ?? ""]) ? t.confirmDelete : t.delete}
                    </Button>
                  ) : null}
                </div>
              </div>
              {loadError ? (
                <p className="break-words rounded border border-danger/35 bg-danger-soft/50 px-2 py-1.5 text-[10.5px] text-danger">{loadError}</p>
              ) : null}
              <dl className="overflow-hidden rounded-lg border border-border">
                {visibleColumns.map((column, index) => (
                  <div
                    key={column.id}
                    className={cn("grid grid-cols-[140px_1fr] gap-3 px-3 py-2 text-[11px]", index % 2 === 0 && "bg-surface-sunken/40")}
                  >
                    <dt className="font-mono text-muted-foreground">{column.name}</dt>
                    <dd className="break-words font-mono text-foreground">{formatCell(view.row[column.name])}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <p className="font-mono text-[13px] font-semibold text-foreground">{table.name}</p>
                <Badge variant="muted" className="font-mono text-[9px]">
                  {rows.length}
                </Badge>
                {createRoute ? (
                  <Button size="sm" variant="outline" className="ml-auto h-7 gap-1.5 text-[11px]" onClick={() => setView({ kind: "form", mode: "create", row: null })}>
                    <Plus />
                    {t.newRecord}
                  </Button>
                ) : null}
              </div>
              {loadError ? (
                <p className="break-words rounded border border-danger/35 bg-danger-soft/50 px-2 py-1.5 text-[10.5px] text-danger">{loadError}</p>
              ) : null}
              {loading ? (
                <p className="flex items-center gap-1.5 py-8 text-[11px] text-muted-foreground">
                  <Loader2 className="animate-spin" />
                  {t.loading}
                </p>
              ) : rows.length === 0 && !loadError ? (
                <p className="py-8 text-center text-[11px] text-muted-foreground">{t.noRecords}</p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full border-collapse text-[11px]">
                    <thead>
                      <tr className="bg-surface-sunken/60">
                        {visibleColumns.map((column) => (
                          <th key={column.id} className="whitespace-nowrap px-2.5 py-2 text-left font-mono text-[10px] font-medium text-muted-foreground">
                            {column.name}
                          </th>
                        ))}
                        <th className="w-16 px-2 py-2" />
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => {
                        const rowKey = pk ? String(row[pk.name]) : "";
                        return (
                          <tr key={rowKey} className="border-t border-border transition-colors hover:bg-accent/50">
                            {visibleColumns.map((column) => (
                              <td key={column.id} className="max-w-[220px] truncate px-2.5 py-1.5 font-mono text-foreground">
                                <button
                                  type="button"
                                  className="focus-ring block max-w-full truncate text-left"
                                  onClick={() => void openDetail(row)}
                                >
                                  {formatCell(row[column.name])}
                                </button>
                              </td>
                            ))}
                            <td className="whitespace-nowrap px-2 py-1.5 text-right">
                              <span className="inline-flex gap-0.5">
                                {updateRoute ? (
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    className="size-6 text-muted-foreground hover:text-primary"
                                    aria-label={t.edit}
                                    onClick={() => setView({ kind: "form", mode: "edit", row })}
                                  >
                                    <Pencil className="size-3" />
                                  </Button>
                                ) : null}
                                {deleteRoute ? (
                                  <Button
                                    variant={armedDelete === rowKey ? "destructive" : "ghost"}
                                    size="icon-sm"
                                    className={cn("size-6 text-muted-foreground", armedDelete === rowKey ? "" : "hover:text-danger")}
                                    aria-label={armedDelete === rowKey ? t.confirmDelete : t.delete}
                                    onClick={() => void removeRow(row)}
                                  >
                                    <Trash2 className="size-3" />
                                  </Button>
                                ) : null}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </main>
      </div>
      )}
    </div>
  );
}
