"use client";

import * as React from "react";
import {
  ChevronLeft,
  Copy,
  Maximize2,
  Monitor,
  Plus,
  RefreshCw,
  Smartphone,
  Trash2,
} from "@/components/ui/icons";
import type { MiniAppProject } from "@/types/studio";
import { useStudioStore } from "@/store/useStudioStore";
import { loadSession, saveSession, type MiniSession } from "@/components/miniapp/MiniApp";
import { CodeEditor } from "@/components/common/CodeEditor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fill, UI_TEXT, type Lang } from "@/lib/i18n";
import {
  BLANK_MINIAPP_HTML,
  MINIAPP_SNIPPET_CRUD,
  MINIAPP_SNIPPET_LOGIN,
  MINIAPP_SNIPPET_REGISTER,
  MINIAPP_SNIPPET_ROLE,
} from "@/lib/miniapp/template";
import { makeId, nowIso } from "@/lib/utils";
import { cn } from "@/lib/utils";

/**
 * Bridge prelude injected ahead of user code inside the sandboxed preview
 * iframe. It rewrites fetch('/mock-api…') into postMessage calls the parent
 * executes (with the shared session token), and exposes window.App.
 */
const PRELUDE = `<script>
window.__bsPending = {};
window.__bsSeq = 0;
window.__bsRealFetch = window.fetch.bind(window);
window.addEventListener('message', function (e) {
  var d = e.data;
  if (!d || typeof d !== 'object') return;
  if (d.type === 'bs-fetch-result' || d.type === 'bs-session-result') {
    var p = window.__bsPending[d.id];
    if (p) { delete window.__bsPending[d.id]; p(d); }
  }
});
function bsCall(payload) {
  return new Promise(function (resolve) {
    var id = ++window.__bsSeq;
    window.__bsPending[id] = resolve;
    payload.id = id;
    window.parent.postMessage(payload, '*');
  });
}
window.fetch = function (input, init) {
  var url = typeof input === 'string' ? input : ((input && input.url) || '');
  if (String(url).indexOf('/mock-api') === -1) return window.__bsRealFetch(input, init);
  var method = (init && init.method) || (typeof input !== 'string' && input && input.method) || 'GET';
  var body = init && init.body != null ? String(init.body) : undefined;
  var headers = {};
  try { headers = Object.fromEntries(new Headers(init && init.headers ? init.headers : undefined).entries()); } catch (e) {}
  return bsCall({ type: 'bs-fetch', url: String(url), init: { method: method, body: body, headers: headers } })
    .then(function (d) {
      return new Response(d.bodyText || '', { status: d.status || 0, headers: { 'content-type': 'application/json' } });
    });
};
window.App = {
  request: async function (method, path, body) {
    var res = await fetch('/mock-api' + path, {
      method: method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    var data = null;
    try { data = await res.json(); } catch (e) {}
    if (!res.ok) {
      var err = new Error((data && data.error && data.error.message) || ('HTTP ' + res.status));
      err.status = res.status;
      err.body = data;
      throw err;
    }
    return data;
  },
  get: function (p) { return window.App.request('GET', p); },
  post: function (p, b) { return window.App.request('POST', p, b); },
  patch: function (p, b) { return window.App.request('PATCH', p, b); },
  put: function (p, b) { return window.App.request('PUT', p, b); },
  del: function (p) { return window.App.request('DELETE', p); },
  login: function (email, password) { return window.App.post('/auth/login', { email: email, password: password }); },
  register: function (payload) { return window.App.post('/auth/register', payload); },
  me: async function () {
    var d = await bsCall({ type: 'bs-me' });
    return (d && d.user) || null;
  },
  logout: async function () {
    var d = await bsCall({ type: 'bs-logout' });
    return Boolean(d && d.ok);
  },
};
</script>`;

export function MiniAppBuilder() {
  const language = useStudioStore((state) => state.language as Lang);
  const t = UI_TEXT[language].miniapp;
  const miniApps = useStudioStore((state) => state.miniApps);
  const upsertMiniApp = useStudioStore((state) => state.upsertMiniApp);
  const deleteMiniApp = useStudioStore((state) => state.deleteMiniApp);

  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [mobilePane, setMobilePane] = React.useState<"edit" | "preview">("edit");
  const [viewport, setViewport] = React.useState<"desktop" | "mobile">("desktop");
  const [fullPreview, setFullPreview] = React.useState(false);
  const [refreshTick, setRefreshTick] = React.useState(0);
  const [previewHtml, setPreviewHtml] = React.useState("");

  const iframeRef = React.useRef<HTMLIFrameElement>(null);
  const [session, setSession] = React.useState<MiniSession | null>(() => loadSession());
  const sessionRef = React.useRef<MiniSession | null>(session);
  sessionRef.current = session;

  const project: MiniAppProject | null =
    miniApps.find((candidate) => candidate.id === selectedId) ?? miniApps[0] ?? null;

  React.useEffect(() => {
    setConfirmDelete(false);
  }, [project?.id]);

  // Debounced preview sync (immediate when switching project).
  React.useEffect(() => {
    setPreviewHtml(project?.html ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id]);
  React.useEffect(() => {
    const timer = window.setTimeout(() => setPreviewHtml(project?.html ?? ""), 600);
    return () => window.clearTimeout(timer);
  }, [project?.html]);

  function applySession(next: MiniSession | null) {
    sessionRef.current = next;
    saveSession(next);
    setSession(next);
  }

  async function refreshStoredSession(): Promise<MiniSession | null> {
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

  async function ensureSessionUser(): Promise<MiniSession["user"] | null> {
    const current = sessionRef.current;
    if (!current) return null;
    if (current.expiresAt > Math.floor(Date.now() / 1000)) return current.user;
    const refreshed = await refreshStoredSession();
    if (!refreshed) applySession(null);
    return refreshed?.user ?? null;
  }

  async function parentFetch(
    path: string,
    init: { method?: string; body?: string; headers?: Record<string, string> },
    retried = false,
  ): Promise<{ status: number; bodyText: string }> {
    const token = sessionRef.current?.accessToken;
    let response: Response;
    try {
      response = await fetch(path, {
        method: init.method || "GET",
        headers: {
          ...(init.headers || {}),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        ...(init.body !== undefined ? { body: init.body } : {}),
      });
    } catch {
      return { status: 0, bodyText: "" };
    }
    const bodyText = await response.text().catch(() => "");
    if (response.ok && (path.includes("/auth/login") || path.includes("/auth/refresh"))) {
      try {
        const body = JSON.parse(bodyText) as any;
        if (typeof body.accessToken === "string" && typeof body.refreshToken === "string" && body.user) {
          applySession({
            accessToken: body.accessToken,
            refreshToken: body.refreshToken,
            user: body.user,
            expiresAt: Math.floor(Date.now() / 1000) + (typeof body.expiresIn === "number" ? body.expiresIn : 900),
          });
        }
      } catch {
        // Non-JSON auth response — nothing to capture.
      }
    }
    if (response.status === 401 && sessionRef.current && !retried && !path.includes("/auth/")) {
      const refreshed = await refreshStoredSession();
      if (refreshed) return parentFetch(path, init, true);
      applySession(null);
    }
    return { status: response.status, bodyText };
  }

  // Bridge: preview iframe (opaque origin) <-> this page (SW-controlled).
  React.useEffect(() => {
    async function onMessage(event: MessageEvent) {
      const data = event.data as any;
      if (!data || typeof data !== "object") return;
      const target = iframeRef.current?.contentWindow;
      if (!target || event.source !== target) return;
      if (data.type === "bs-me") {
        const user = await ensureSessionUser();
        target.postMessage({ type: "bs-session-result", id: data.id, user }, "*");
        return;
      }
      if (data.type === "bs-logout") {
        const current = sessionRef.current;
        if (current) {
          await fetch("/mock-api/auth/logout", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ refreshToken: current.refreshToken }),
          }).catch(() => undefined);
        }
        applySession(null);
        target.postMessage({ type: "bs-session-result", id: data.id, user: null, ok: true }, "*");
        return;
      }
      if (data.type !== "bs-fetch") return;
      const url = String(data.url || "");
      const path = url.includes("/mock-api") ? url.slice(url.indexOf("/mock-api")) : url;
      const result = await parentFetch(path, data.init || {});
      target.postMessage(
        { type: "bs-fetch-result", id: data.id, status: result.status, bodyText: result.bodyText },
        "*",
      );
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
    // Bridge reads refs/session helpers only; registered once while mounted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function update(patch: Partial<MiniAppProject>) {
    if (!project) return;
    upsertMiniApp({ ...project, ...patch, updatedAt: nowIso() });
  }

  function createApp() {
    const created: MiniAppProject = {
      id: makeId("miniapp"),
      name: t.newApp,
      html: BLANK_MINIAPP_HTML,
      updatedAt: nowIso(),
    };
    upsertMiniApp(created);
    setSelectedId(created.id);
    setMobilePane("edit");
  }

  function duplicateApp() {
    if (!project) return;
    const copy: MiniAppProject = {
      ...project,
      id: makeId("miniapp"),
      name: `${project.name} — ${t.duplicateApp}`,
      updatedAt: nowIso(),
    };
    upsertMiniApp(copy);
    setSelectedId(copy.id);
  }

  function insertSnippet(snippet: string) {
    if (!project) return;
    update({ html: `${project.html}\n${snippet}` });
  }

  const previewDoc = project
    ? `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${PRELUDE}</head><body style="margin:0">${previewHtml}<!--refresh:${refreshTick}--></body></html>`
    : "";

  const previewFrame = project ? (
    <div className="flex min-h-0 flex-1 items-stretch justify-center overflow-auto bg-surface-sunken/60 p-2">
      <div
        className="overflow-hidden rounded-lg border border-border bg-white shadow-sm transition-[width] duration-200"
        style={{ width: viewport === "mobile" ? "min(390px, 100%)" : "100%", minHeight: 280 }}
      >
        <iframe
          ref={iframeRef}
          title={t.preview}
          srcDoc={previewDoc}
          sandbox="allow-scripts allow-modals"
          className="h-full min-h-[280px] w-full bg-white"
        />
      </div>
    </div>
  ) : null;

  if (fullPreview && project) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex h-10 shrink-0 items-center gap-1.5 border-b border-border px-2">
          <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-[11px]" onClick={() => setFullPreview(false)}>
            <ChevronLeft className="size-3.5" />
            {t.backToEditor}
          </Button>
          <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-foreground">{project.name}</span>
          <Button variant="ghost" size="icon-sm" className="size-7" aria-label={t.refreshPreview} onClick={() => setRefreshTick((tick) => tick + 1)}>
            <RefreshCw className="size-3.5" />
          </Button>
          <div className="flex items-center gap-0.5 rounded-md border border-border bg-surface-sunken p-0.5">
            <Button
              size="sm"
              variant={viewport === "desktop" ? "default" : "ghost"}
              className="h-6 w-7 px-0"
              aria-label={t.desktopView}
              onClick={() => setViewport("desktop")}
            >
              <Monitor className="size-3.5" />
            </Button>
            <Button
              size="sm"
              variant={viewport === "mobile" ? "default" : "ghost"}
              className="h-6 w-7 px-0"
              aria-label={t.mobileView}
              onClick={() => setViewport("mobile")}
            >
              <Smartphone className="size-3.5" />
            </Button>
          </div>
        </div>
        {previewFrame}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-2 py-1.5">
        <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-[10px]" onClick={createApp}>
          <Plus className="size-3.5" />
          {t.newApp}
        </Button>
        <Button size="sm" variant="ghost" className="h-7 gap-1 px-2 text-[10px]" disabled={!project} onClick={duplicateApp}>
          <Copy className="size-3.5" />
          <span className="hidden sm:inline">{t.duplicateApp}</span>
        </Button>
        <Button
          size="sm"
          variant={confirmDelete ? "destructive" : "ghost"}
          className="h-7 gap-1 px-2 text-[10px]"
          disabled={!project}
          onClick={() => {
            if (!project) return;
            if (!confirmDelete) {
              setConfirmDelete(true);
              return;
            }
            deleteMiniApp(project.id);
            setConfirmDelete(false);
          }}
        >
          <Trash2 className="size-3.5" />
          <span className="hidden sm:inline">{t.deleteApp}</span>
        </Button>
        {project ? (
          <span className="ml-auto hidden font-mono text-[9px] text-muted-foreground md:inline">
            {fill(t.savedAt, { time: new Date(project.updatedAt).toLocaleTimeString() })}
          </span>
        ) : null}
        <div className="flex items-center gap-0.5 rounded-md border border-border bg-surface-sunken p-0.5 lg:hidden">
          <Button
            size="sm"
            variant={mobilePane === "edit" ? "default" : "ghost"}
            className="h-6 px-2.5 text-[10px]"
            onClick={() => setMobilePane("edit")}
          >
            {t.editCode}
          </Button>
          <Button
            size="sm"
            variant={mobilePane === "preview" ? "default" : "ghost"}
            className="h-6 px-2.5 text-[10px]"
            onClick={() => setMobilePane("preview")}
          >
            {t.preview}
          </Button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <aside className="shrink-0 border-b border-border bg-surface-sunken/40 lg:flex lg:w-48 lg:flex-col lg:border-b-0 lg:border-r xl:w-56">
          <div className="flex gap-1 overflow-x-auto p-2 lg:flex-col lg:overflow-visible">
            {miniApps.length === 0 ? (
              <p className="px-1 py-2 text-[10px] leading-relaxed text-muted-foreground">{t.noApps}</p>
            ) : (
              miniApps.map((candidate) => (
                <button
                  key={candidate.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(candidate.id);
                    setMobilePane("edit");
                  }}
                  className={cn(
                    "focus-ring flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-2 text-left transition-colors lg:w-full",
                    project?.id === candidate.id
                      ? "border-primary/40 bg-primary-soft/60"
                      : "border-transparent hover:bg-accent",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-foreground">{candidate.name}</span>
                </button>
              ))
            )}
          </div>
        </aside>

        {project ? (
          <>
            <section
              className={cn(
                "min-h-0 min-w-0 flex-1 flex-col lg:flex",
                mobilePane === "preview" ? "hidden" : "flex",
              )}
            >
              <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-2 py-1.5">
                <Input
                  value={project.name}
                  onChange={(event) => update({ name: event.target.value })}
                  placeholder={t.appNamePh}
                  className="h-8 min-w-[140px] flex-1 text-[12px] font-medium sm:max-w-[240px]"
                  aria-label={t.appNamePh}
                />
                <Badge variant="outline" className="font-mono text-[8.5px]">
                  HTML + JS
                </Badge>
              </div>
              <div className="flex flex-wrap gap-1 border-b border-border px-2 py-1.5">
                <Button size="sm" variant="soft" className="h-7 px-2 text-[10px]" onClick={() => insertSnippet(MINIAPP_SNIPPET_LOGIN)}>
                  + {t.insertLogin}
                </Button>
                <Button size="sm" variant="soft" className="h-7 px-2 text-[10px]" onClick={() => insertSnippet(MINIAPP_SNIPPET_REGISTER)}>
                  + {t.insertRegister}
                </Button>
                <Button size="sm" variant="soft" className="h-7 px-2 text-[10px]" onClick={() => insertSnippet(MINIAPP_SNIPPET_CRUD)}>
                  + {t.insertCrud}
                </Button>
                <Button size="sm" variant="soft" className="h-7 px-2 text-[10px]" onClick={() => insertSnippet(MINIAPP_SNIPPET_ROLE)}>
                  + {t.insertRole}
                </Button>
                <span className="ml-auto flex items-center gap-1">
                  <Button variant="ghost" size="icon-sm" className="size-7" aria-label={t.refreshPreview} onClick={() => setRefreshTick((tick) => tick + 1)}>
                    <RefreshCw className="size-3.5" />
                  </Button>
                  <span className="hidden items-center gap-0.5 rounded-md border border-border bg-surface-sunken p-0.5 sm:flex">
                    <Button
                      size="sm"
                      variant={viewport === "desktop" ? "default" : "ghost"}
                      className="h-6 w-7 px-0"
                      aria-label={t.desktopView}
                      onClick={() => setViewport("desktop")}
                    >
                      <Monitor className="size-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant={viewport === "mobile" ? "default" : "ghost"}
                      className="h-6 w-7 px-0"
                      aria-label={t.mobileView}
                      onClick={() => setViewport("mobile")}
                    >
                      <Smartphone className="size-3.5" />
                    </Button>
                  </span>
                  <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-[10px]" onClick={() => setFullPreview(true)}>
                    <Maximize2 className="size-3.5" />
                    <span className="hidden sm:inline">{t.fullPreview}</span>
                  </Button>
                </span>
              </div>
              <div className="min-h-0 flex-1 overflow-auto p-2">
                <CodeEditor
                  value={project.html}
                  onChange={(value) => update({ html: value })}
                  language="text"
                  height="auto"
                  minHeight="320px"
                  ariaLabel={t.editCode}
                />
              </div>
            </section>

            <section
              className={cn(
                "min-h-0 min-w-0 flex-1 flex-col border-border lg:flex lg:border-l",
                mobilePane === "edit" ? "hidden" : "flex",
              )}
            >
              <div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-border px-2">
                <span className="text-[11px] font-semibold text-foreground">{t.preview}</span>
                {session ? (
                  <Badge variant="success" className="font-mono text-[8.5px]">
                    {session.user.role}
                  </Badge>
                ) : (
                  <Badge variant="muted" className="font-mono text-[8.5px]">
                    guest
                  </Badge>
                )}
                <span className="ml-auto flex items-center gap-1">
                  <Button variant="ghost" size="icon-sm" className="size-7" aria-label={t.refreshPreview} onClick={() => setRefreshTick((tick) => tick + 1)}>
                    <RefreshCw className="size-3.5" />
                  </Button>
                  <span className="hidden items-center gap-0.5 rounded-md border border-border bg-surface-sunken p-0.5 sm:flex">
                    <Button
                      size="sm"
                      variant={viewport === "desktop" ? "default" : "ghost"}
                      className="h-6 w-7 px-0"
                      aria-label={t.desktopView}
                      onClick={() => setViewport("desktop")}
                    >
                      <Monitor className="size-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant={viewport === "mobile" ? "default" : "ghost"}
                      className="h-6 w-7 px-0"
                      aria-label={t.mobileView}
                      onClick={() => setViewport("mobile")}
                    >
                      <Smartphone className="size-3.5" />
                    </Button>
                  </span>
                  <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-[10px]" onClick={() => setFullPreview(true)}>
                    <Maximize2 className="size-3.5" />
                    <span className="hidden sm:inline">{t.fullPreview}</span>
                  </Button>
                </span>
              </div>
              {previewFrame}
            </section>
          </>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-[11px] text-muted-foreground">{t.noApps}</p>
            <Button size="sm" variant="outline" className="h-8 gap-1.5 text-[11px]" onClick={createApp}>
              <Plus />
              {t.newApp}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
