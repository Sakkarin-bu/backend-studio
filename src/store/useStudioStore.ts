import { create } from "zustand";
import type {
  Actor,
  ApiRoute,
  BackupMeta,
  ColumnSchema,
  HttpMethod,
  MockApiRequest,
  MockApiResponse,
  PolicyAction,
  PolicyEffect,
  ExternalApiTarget,
  QueryResult,
  RunnerDraft,
  SnapshotMeta,
  TableSchema,
  StoredBackup,
  TokenMode,
  AuthSettings,
  AuthSessionState,
  TestScenario,
  ServerConnectionProfile,
  ServerUser,
  ScenarioRunResult,
  StepRunResult,
  TraceEntry,
  TraceStep,
  RedoEntry,
  UndoEntry,
  WorkspaceMeta,
  WorkspaceSnapshotData,
} from "@/types/studio";
import { sqlite } from "@/lib/db/sqlite-client";
import { dbExec, dbExecBatch, dbExecScript, dbMigrate, encodeConnectionHeader } from "@/lib/db/client-db";
import {
  clearBackups as clearBackupsRecord,
  clearWorkspace,
  deleteBackup as deleteBackupRecord,
  deleteSnapshot as deleteSnapshotRecord,
  getBackup,
  getSnapshot,
  listBackups,
  listSnapshots,
  loadDatabaseBytes,
  loadHistory,
  loadWorkspaceMeta,
  saveBackup as saveBackupRecord,
  saveDatabaseBytes,
  saveHistory,
  saveSnapshot as saveSnapshotRecord,
  saveWorkspaceMeta,
} from "@/lib/db/indexeddb-store";
import { syncTablesFromDb, type DbTableInfo } from "@/lib/db/schema-sync";
import { firstKeyword, splitSqlStatements, translateMysqlToSqlite } from "@/lib/db/mysql-compat";
import {
  buildCreateTable,
  buildDatabaseDDL,
  buildRebuildPlan,
  buildRenameTable,
  childForeignKeys,
  primaryKeyOf,
  validateTableSchema,
} from "@/lib/db/schema-compiler";
import {
  buildDefaultPolicies,
  BYPASS_ROLE,
  isBypassActor,
  mergePolicies,
  policyKey,
} from "@/lib/engine/rbac-evaluator";
import { createActorToken, decodeJwt } from "@/lib/crypto/hash-engine";
import { DEFAULT_AUTH_SETTINGS, resolveAuthSettings } from "@/lib/engine/auth-service";
import { evaluateAssertion, extractValue, renderTemplate, templateVars } from "@/lib/engine/scenario";
import { prepareRecord } from "@/lib/engine/validator";
import { samplePayload } from "@/lib/engine/sample-payload";
import {
  executeDirectRequest,
  isServiceWorkerControlled,
  prepareServiceWorker,
  startMockBridge,
  takeCachedResponse,
  type ServiceWorkerStatus,
} from "@/lib/engine/sw-bridge";
import {
  seedShowcaseRows,
  seedStarterWorkspace,
  starterActors,
  starterRoutes,
  starterTables,
} from "@/lib/starter/coursehub-seed";
import { downloadBytes, makeId, nowIso, quoteIdent, toNumber } from "@/lib/utils";
import { toast } from "@/lib/toast";
import { fill, LANGUAGE_STORAGE_KEY, UI_TEXT, type Lang } from "@/lib/i18n";

const WORKSPACE_VERSION = 1;

export type IdorVerdict = "safe" | "unsafe" | "inconclusive";

export interface IdorProbeResult {
  status: number;
  safe: boolean;
  verdict: IdorVerdict;
  table: string;
  recordId: unknown;
  ownerId: unknown;
  actorName: string;
  actorRole: string;
  message: string;
  at: string;
}

export interface SqlRunResult {
  result?: QueryResult;
  error?: string;
}

interface StudioStore {
  initialized: boolean;
  booting: boolean;
  bootError: string | null;
  view: "er" | "api" | "rbac" | "data";
  tables: TableSchema[];
  routes: ApiRoute[];
  policies: Record<string, PolicyEffect>;
  actors: Actor[];
  activeActorId: string;
  tokenMode: TokenMode;
  authSettings: AuthSettings;
  scenarios: TestScenario[];
  variables: Record<string, string>;
  lastScenarioRun: ScenarioRunResult | null;
  scenarioRunning: boolean;
  runtimeMode: "local" | "server";
  serverUrl: string;
  serverUser: ServerUser | null;
  serverAuthStatus: "unknown" | "guest" | "authed" | "unavailable";
  serverHasAdmin: boolean;
  setRuntimeMode: (mode: "local" | "server") => void;
  setServerUrl: (url: string) => void;
  serverConnection: ServerConnectionProfile | null;
  setServerConnection: (profile: ServerConnectionProfile | null) => void;
  refreshServerAuth: () => Promise<void>;
  serverLogin: (email: string, password: string) => Promise<string | null>;
  serverRegister: (name: string, email: string, password: string) => Promise<string | null>;
  serverLogout: () => Promise<void>;
  connectServerMeta: () => Promise<void>;
  syncServerSchema: () => Promise<boolean>;
  upsertScenario: (scenario: TestScenario) => void;
  deleteScenario: (id: string) => void;
  setWorkspaceVariable: (key: string, value: string) => void;
  deleteWorkspaceVariable: (key: string) => void;
  runScenario: (id: string) => Promise<ScenarioRunResult | null>;
  exportDatabaseFile: () => Promise<void>;
  importDatabaseFile: (file: File) => Promise<string | null>;
  importRows: (tableName: string, rows: Record<string, unknown>[]) => Promise<string | null>;
  authSession: AuthSessionState | null;
  setAuthSettings: (patch: Partial<AuthSettings>) => void;
  loginWithPassword: (email: string, password: string) => Promise<string | null>;
  refreshAuthSession: () => Promise<string | null>;
  logoutAuthSession: () => Promise<void>;
  activeToken: string | null;
  tokenError: string | null;
  rowCounts: Record<string, number>;
  traces: TraceEntry[];
  traceOpen: boolean;
  snapshots: SnapshotMeta[];
  dbSize: number;
  lastSavedAt: string | null;
  lastSaveError: string | null;
  workspaceCreatedAt: string;
  dbRevision: number;
  dataRevision: number;
  selectedTableId: string | null;
  selectedRouteId: string | null;
  swStatus: ServiceWorkerStatus;
  navCollapsed: boolean;
  lastApiResponse: MockApiResponse | null;
  lastIdorResult: IdorProbeResult | null;
  runnerDrafts: Record<string, RunnerDraft>;
  externalTarget: ExternalApiTarget | null;
  language: Lang;

  initialize: () => Promise<void>;
  generateToken: () => Promise<string | null>;
  setView: (view: StudioStore["view"]) => void;
  setSelectedTableId: (id: string | null) => void;
  setSelectedRouteId: (id: string | null) => void;
  setTraceOpen: (open: boolean) => void;
  setNavCollapsed: (collapsed: boolean) => void;
  clearTraces: () => void;
  setActiveActor: (id: string) => Promise<void>;
  setTokenMode: (mode: TokenMode) => Promise<void>;
  addActor: (input: Omit<Actor, "id" | "builtIn">) => Promise<void>;
  removeActor: (id: string) => void;
  setPolicy: (role: string, table: string, action: PolicyAction, effect: PolicyEffect) => void;
  generateCrud: (tableId: string) => number;
  addRoute: (route: Omit<ApiRoute, "id">) => string;
  updateRoute: (id: string, patch: Partial<ApiRoute>) => void;
  removeRoute: (id: string) => void;
  applyTableDraft: (original: TableSchema | null, draft: TableSchema) => Promise<string | null>;
  dropTable: (tableId: string) => Promise<string | null>;
  addRelationship: (
    childTableId: string,
    childColumnId: string,
    parentTable: string,
    parentColumn: string,
    onDelete: "CASCADE" | "RESTRICT" | "SET NULL" | "NO ACTION",
  ) => Promise<string | null>;
  setTablePosition: (id: string, position: { x: number; y: number }) => void;
  refreshRowCounts: () => Promise<void>;
  seedRows: (tableName: string, count?: number) => Promise<string | null>;
  insertRow: (tableName: string, values: Record<string, unknown>) => Promise<string | null>;
  updateRow: (tableName: string, pkValue: unknown, values: Record<string, unknown>) => Promise<string | null>;
  clearAllData: () => Promise<string | null>;
  clearEverything: () => Promise<string | null>;
  undoStack: UndoEntry[];
  redoStack: RedoEntry[];
  backups: BackupMeta[];
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  flushPersistence: () => Promise<void>;
  refreshBackups: () => Promise<void>;
  backupNow: () => Promise<void>;
  restoreBackup: (id: string) => Promise<void>;
  deleteBackup: (id: string) => Promise<void>;
  clearBackups: () => Promise<void>;
  deleteRow: (tableName: string, pkValue: unknown) => Promise<string | null>;
  runSql: (sql: string) => Promise<SqlRunResult>;
  saveSnapshot: (name: string) => Promise<void>;
  restoreSnapshot: (id: string) => Promise<void>;
  deleteSnapshot: (id: string) => Promise<void>;
  refreshSnapshots: () => Promise<void>;
  resetWorkspace: () => Promise<void>;
  setRunnerDraft: (routeId: string, patch: Partial<RunnerDraft>) => void;
  setExternalTarget: (target: ExternalApiTarget | null) => void;
  setLanguage: (language: Lang) => void;
  sendApiRequest: (input: { method: HttpMethod; path: string; body?: unknown; bearerToken?: string | null }) => Promise<MockApiResponse>;
  recordApiResult: (response: MockApiResponse, request: MockApiRequest) => void;
  runIdorProbe: () => Promise<IdorProbeResult | null>;
}

let initializePromise: Promise<void> | null = null;
let metaSaveTimer: number | null = null;
let serverMetaTimer: number | null = null;
let dbSaveTimer: number | null = null;
let dbSaveChain: Promise<void> = Promise.resolve();
let persistenceEpoch = 0;

function currentMeta(state: StudioStore): WorkspaceMeta {
  return {
    version: WORKSPACE_VERSION,
    tables: state.tables,
    routes: state.routes,
    policies: state.policies,
    actors: state.actors,
    activeActorId: state.activeActorId,
    tokenMode: state.tokenMode,
    authSettings: state.authSettings,
    scenarios: state.scenarios,
    variables: state.variables,
    runtimeMode: state.runtimeMode,
    serverUrl: state.serverUrl,
    serverConnection: state.serverConnection,
    createdAt: state.workspaceCreatedAt,
    updatedAt: nowIso(),
  };
}

function scheduleMetaSave(): void {
  if (typeof window === "undefined") return;
  if (metaSaveTimer) window.clearTimeout(metaSaveTimer);
  metaSaveTimer = window.setTimeout(() => {
    metaSaveTimer = null;
    const state = useStudioStore.getState();
    if (!state.initialized) return;
    void saveWorkspaceMeta(currentMeta(state))
      .then(() => {
        if (state.runtimeMode === "server") scheduleServerMetaSave();
      })
      .catch((error) => {
        useStudioStore.setState({
          lastSaveError: error instanceof Error ? error.message : String(error),
        });
      });
  }, 350);
}

function scheduleServerMetaSave(): void {
  if (typeof window === "undefined") return;
  if (serverMetaTimer) window.clearTimeout(serverMetaTimer);
  serverMetaTimer = window.setTimeout(() => {
    serverMetaTimer = null;
    void pushMetaToServer().catch((error) => {
      useStudioStore.setState({
        lastSaveError: error instanceof Error ? error.message : String(error),
      });
    });
  }, 600);
}

async function pushMetaToServer(): Promise<void> {
  const state = useStudioStore.getState();
  if (state.runtimeMode !== "server" || state.serverAuthStatus !== "authed") return;
  const response = await serverFetch("/api/admin/meta", {
    method: "PUT",
    body: JSON.stringify({ meta: currentMeta(state) }),
  });
  if (!response.ok) throw new Error(`Server meta save failed (${response.status})`);
  const sync = await serverFetch("/api/admin/sync-ddl", {
    method: "POST",
    body: JSON.stringify({ tables: currentMeta(state).tables }),
  });
  if (!sync.ok) throw new Error(`Server DDL sync failed (${sync.status})`);
}

async function serverFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const state = useStudioStore.getState();
  const base = state.serverUrl.replace(/\/+$/, "");
  let token: string | null = null;
  try {
    token = (window.localStorage.getItem("bs-server-token") || window.sessionStorage.getItem("bs-server-token"));
  } catch {
    token = null;
  }
  return fetch(`${base}${path}`, {
    credentials: "include",
    ...init,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(state.serverConnection
        ? { "x-bs-connection": encodeConnectionHeader(state.serverConnection) }
        : {}),
      ...((init.headers as Record<string, string> | undefined) || {}),
    },
  });
}

function scheduleDbSave(delay = 500): void {
  if (typeof window === "undefined") return;
  if (dbSaveTimer) window.clearTimeout(dbSaveTimer);
  const epoch = persistenceEpoch;
  dbSaveTimer = window.setTimeout(() => {
    dbSaveTimer = null;
    dbSaveChain = dbSaveChain
      .then(async () => {
        if (epoch !== persistenceEpoch) return;
        const state = useStudioStore.getState();
        if (!state.initialized) return;
        const bytes = await sqlite.exportDb();
        if (epoch !== persistenceEpoch) return;
        await saveDatabaseBytes(bytes);
        useStudioStore.setState({
          dbSize: bytes.byteLength,
          lastSavedAt: nowIso(),
          lastSaveError: null,
        });
      })
      .catch((error) => {
        useStudioStore.setState({
          lastSaveError: error instanceof Error ? error.message : String(error),
        });
      });
  }, delay);
}

function invalidatePersistence(): void {
  persistenceEpoch += 1;
  if (dbSaveTimer) {
    window.clearTimeout(dbSaveTimer);
    dbSaveTimer = null;
  }
  if (metaSaveTimer) {
    window.clearTimeout(metaSaveTimer);
    metaSaveTimer = null;
  }
}

function normalizeTable(table: TableSchema): TableSchema {
  return {
    ...table,
    position: table.position ?? { x: 80, y: 80 },
    ownerColumn: table.ownerColumn ?? null,
    columns: (table.columns ?? []).map((column) => ({
      ...column,
      primaryKey: Boolean(column.primaryKey),
      autoIncrement: Boolean(column.autoIncrement),
      notNull: Boolean(column.notNull),
      unique: Boolean(column.unique),
      default: column.default ?? null,
      foreignKey: column.foreignKey ?? null,
      validation: column.validation ?? {},
      transform: column.transform ?? "none",
      hash: column.hash ?? "none",
      hidden: Boolean(column.hidden),
    })),
  };
}

function normalizeMeta(meta: WorkspaceMeta): WorkspaceMeta {
  const tables = (meta.tables ?? []).map(normalizeTable);
  const actors = meta.actors?.length ? [...meta.actors] : starterActors();
  // Workspaces saved before the bypass actor existed get it migrated in
  // (right after the guest), so returning users gain Full Access too.
  if (!actors.some((actor) => actor.id === "actor_bypass" || actor.role === BYPASS_ROLE)) {
    const bypass = starterActors().find((actor) => actor.role === BYPASS_ROLE);
    if (bypass) actors.splice(Math.min(1, actors.length), 0, bypass);
  }
  // The app always starts as Full Access (bypass); switching actor is a
  // per-session choice that a reload deliberately resets to the default.
  const bypassActor = actors.find((actor) => actor.role === BYPASS_ROLE || actor.id === "actor_bypass");
  const activeActorId =
    bypassActor?.id ??
    (actors.some((actor) => actor.id === meta.activeActorId)
      ? meta.activeActorId
      : actors[0]?.id ?? "actor_alice");
  const routes = (meta.routes ?? []).map((route) => ({
    ...route,
    hiddenFields: route.hiddenFields ?? [],
    latencyMs: route.latencyMs ?? 45,
    fault: route.fault ?? "none",
    enabled: route.enabled ?? true,
    parentTable: route.parentTable ?? null,
    parentForeignKey: route.parentForeignKey ?? null,
  }));
  const scenarios: TestScenario[] = (Array.isArray(meta.scenarios) ? meta.scenarios : [])
    .filter((scenario): scenario is TestScenario => !!scenario && typeof scenario === "object" && typeof scenario.name === "string")
    .map((scenario) => ({
      ...scenario,
      stopOnFailure: scenario.stopOnFailure ?? true,
      steps: (scenario.steps ?? []).map((step) => ({
        ...step,
        auth: step.auth ?? "actor",
        tokenVar: step.tokenVar ?? "",
        body: step.body ?? "",
        assertions: step.assertions ?? [],
        extractions: step.extractions ?? [],
      })),
    }));
  const variables: Record<string, string> = {};
  if (meta.variables && typeof meta.variables === "object") {
    for (const [key, value] of Object.entries(meta.variables)) {
      if (typeof value === "string") variables[key] = value;
    }
  }
  const runtimeMode: WorkspaceMeta["runtimeMode"] = meta.runtimeMode === "server" ? "server" : "local";
  const serverUrl = typeof meta.serverUrl === "string" ? meta.serverUrl : "";
  const serverConnection: ServerConnectionProfile | null = (() => {
    const raw = meta.serverConnection as Partial<ServerConnectionProfile> | null | undefined;
    if (
      raw &&
      typeof raw === "object" &&
      typeof raw.url === "string" &&
      raw.url.trim() &&
      (raw.driver === "libsql-http" || raw.driver === "sqlite-file" || raw.driver === "postgres" || raw.driver === "mysql")
    ) {
      return {
        driver: raw.driver,
        url: raw.url,
        ...(typeof raw.authToken === "string" && raw.authToken ? { authToken: raw.authToken } : {}),
      };
    }
    return null;
  })();
  return {
    version: WORKSPACE_VERSION,
    tables,
    routes,
    policies: mergePolicies(buildDefaultPolicies(tables), meta.policies),
    actors,
    activeActorId,
    tokenMode: meta.tokenMode === "expired" || meta.tokenMode === "tampered" ? meta.tokenMode : "valid",
    authSettings: resolveAuthSettings(meta.authSettings),
    scenarios,
    variables,
    runtimeMode,
    serverUrl,
    serverConnection,
    createdAt: meta.createdAt ?? nowIso(),
    updatedAt: meta.updatedAt ?? nowIso(),
  };
}

function ddlSignature(table: TableSchema): string {
  return JSON.stringify(
    table.columns.map((column) => [
      column.id,
      column.name,
      column.type,
      column.primaryKey,
      column.autoIncrement,
      column.notNull,
      column.unique,
      column.default,
      column.foreignKey,
    ]),
  );
}

function replacePathSegment(path: string, oldName: string, newName: string): string {
  return path
    .split("/")
    .map((segment) => (segment === oldName ? newName : segment))
    .join("/");
}

/** First-open route: a GET list endpoint, so the runner defaults to GET. */
function preferredRouteId(routes: ApiRoute[]): string | null {
  return (
    routes.find((route) => route.id === "courses_list")?.id ??
    routes.find((route) => route.method === "GET" && route.kind === "list")?.id ??
    routes.find((route) => route.method === "GET")?.id ??
    routes[0]?.id ??
    null
  );
}

function buildContext() {
  const state = useStudioStore.getState();
  return {
    db: sqlite,
    tables: state.tables,
    routes: state.routes,
    policies: state.policies,
    actors: state.actors,
    activeActor: state.actors.find((candidate) => candidate.id === state.activeActorId) ?? null,
    authSettings: state.authSettings,
  };
}

/** Parses a login/refresh response body into a session, or an error message. */
function authSessionFromResponse(
  response: MockApiResponse,
): { session: AuthSessionState } | { error: string } {
  const body = (response.body ?? {}) as {
    accessToken?: unknown;
    refreshToken?: unknown;
    expiresIn?: unknown;
    user?: AuthSessionState["user"];
    error?: { message?: unknown };
  };
  if (
    response.status === 200 &&
    typeof body.accessToken === "string" &&
    typeof body.refreshToken === "string" &&
    body.user
  ) {
    return {
      session: {
        accessToken: body.accessToken,
        refreshToken: body.refreshToken,
        user: body.user,
        expiresAt:
          Math.floor(Date.now() / 1000) +
          (typeof body.expiresIn === "number" ? body.expiresIn : 900),
      },
    };
  }
  const message = body.error?.message;
  return { error: typeof message === "string" ? message : `Auth failed (${response.status}).` };
}

function toastText() {
  return UI_TEXT[useStudioStore.getState().language].toasts;
}

// --- Undo/redo + persistent backups ---------------------------------------
// Every capture is a (DB bytes + workspace meta) pair. Capturing costs one
// exportDb (a few ms at demo scale) and only happens around discrete
// mutations — never on reads/keystrokes — so the app stays fast.

const UNDO_LIMIT = 30;
const BACKUP_LIMIT = 20;

async function captureWorkspace(): Promise<WorkspaceSnapshotData> {
  const state = useStudioStore.getState();
  return { bytes: await sqlite.exportDb(), meta: currentMeta(state) };
}

function bytesFingerprint(bytes: Uint8Array): string {
  const step = Math.max(1, Math.floor(bytes.byteLength / 65536));
  let hash = 5381;
  for (let i = 0; i < bytes.byteLength; i += step) {
    hash = ((hash << 5) + hash + bytes[i]) >>> 0;
  }
  return `${bytes.byteLength}:${hash}`;
}

function sameWorkspace(a: WorkspaceSnapshotData, b: WorkspaceSnapshotData): boolean {
  if (bytesFingerprint(a.bytes) !== bytesFingerprint(b.bytes)) return false;
  return (
    JSON.stringify({ ...a.meta, updatedAt: "" }) === JSON.stringify({ ...b.meta, updatedAt: "" })
  );
}

async function pushUndo(label: string, before: WorkspaceSnapshotData): Promise<void> {
  try {
    const after = await captureWorkspace();
    if (sameWorkspace(before, after)) return;
    // Only the pre-mutation state is stored; the redo state is captured live
    // when undo runs. That halves the bytes on the undo stack.
    const entry: UndoEntry = { id: makeId("undo"), label, at: nowIso(), before };
    useStudioStore.setState((state) => ({
      undoStack: [...state.undoStack, entry].slice(-UNDO_LIMIT),
      redoStack: [],
    }));
    persistHistory();
  } catch {
    // Undo bookkeeping must never break the action it guards.
  }
}

/** Undo/redo stacks persist in IndexedDB so they survive a page refresh. */
function persistHistory(): void {
  const state = useStudioStore.getState();
  void saveHistory(state.undoStack, state.redoStack).catch((error) => {
    // Quota or unavailable storage: history stays session-only, but say so
    // instead of silently promising a persisted Undo.
    useStudioStore.setState({
      lastSaveError: `Undo history not persisted: ${
        error instanceof Error ? error.message : String(error)
      }`,
    });
  });
}

function validSnapshot(candidate: unknown): candidate is WorkspaceSnapshotData {
  return (
    !!candidate &&
    typeof candidate === "object" &&
    "bytes" in candidate &&
    "meta" in candidate &&
    Array.isArray((candidate as WorkspaceSnapshotData).meta?.tables)
  );
}

function validUndoEntry(candidate: unknown): candidate is UndoEntry {
  if (!candidate || typeof candidate !== "object") return false;
  return validSnapshot((candidate as UndoEntry).before);
}

function validRedoEntry(candidate: unknown): candidate is RedoEntry {
  if (!candidate || typeof candidate !== "object") return false;
  const entry = candidate as RedoEntry & { after?: WorkspaceSnapshotData };
  // Accept the legacy shape (redo entries used to carry `after`) so history
  // saved by an older build still redoes after the upgrade.
  return validSnapshot(entry.snapshot) || validSnapshot(entry.after);
}

function normalizeLoadedBytes(bytes: unknown): Uint8Array {
  if (bytes instanceof Uint8Array) return bytes;
  if (bytes instanceof ArrayBuffer) return new Uint8Array(bytes);
  return new Uint8Array((bytes as ArrayLike<number>) ?? []);
}

async function restoreWorkspaceData(snap: WorkspaceSnapshotData): Promise<void> {
  invalidatePersistence();
  await sqlite.importDb(snap.bytes);
  const meta = normalizeMeta(snap.meta);
  const state = useStudioStore.getState();
  const activeActorId = meta.actors.some((actor) => actor.id === snap.meta.activeActorId)
    ? snap.meta.activeActorId
    : meta.activeActorId;
  useStudioStore.setState({
    tables: meta.tables,
    routes: meta.routes,
    policies: meta.policies,
    actors: meta.actors,
    activeActorId,
    tokenMode: meta.tokenMode,
    authSettings: meta.authSettings,
    scenarios: meta.scenarios,
    variables: meta.variables,
    runtimeMode: meta.runtimeMode,
    serverUrl: meta.serverUrl,
    serverConnection: meta.serverConnection,
    lastScenarioRun: null,
    scenarioRunning: false,
    workspaceCreatedAt: meta.createdAt,
    runnerDrafts: Object.fromEntries(
      Object.entries(state.runnerDrafts).filter(([routeId]) =>
        meta.routes.some((route) => route.id === routeId),
      ),
    ),
    selectedTableId: meta.tables.some((table) => table.id === state.selectedTableId)
      ? state.selectedTableId
      : meta.tables[0]?.id ?? null,
    selectedRouteId: meta.routes.some((route) => route.id === state.selectedRouteId)
      ? state.selectedRouteId
      : preferredRouteId(meta.routes),
    lastApiResponse: null,
    lastIdorResult: null,
    authSession: null,
    dbSize: snap.bytes.byteLength,
    lastSavedAt: nowIso(),
    dbRevision: state.dbRevision + 1,
    dataRevision: state.dataRevision + 1,
  });
  await useStudioStore.getState().generateToken();
  await useStudioStore.getState().refreshRowCounts();
  await saveWorkspaceMeta(currentMeta(useStudioStore.getState()));
  await saveDatabaseBytes(snap.bytes);
}

async function takeBackup(label: string): Promise<void> {
  try {
    const state = useStudioStore.getState();
    if (state.tables.length === 0) return;
    const bytes = await sqlite.exportDb();
    const entry: StoredBackup = {
      id: makeId("backup"),
      label,
      at: nowIso(),
      size: bytes.byteLength,
      tableCount: state.tables.length,
      rowCount: Object.values(state.rowCounts).reduce((sum, count) => sum + count, 0),
      bytes,
      workspace: currentMeta(state),
    };
    await saveBackupRecord(entry);
    const all = await listBackups();
    for (const stale of all.slice(BACKUP_LIMIT)) {
      await deleteBackupRecord(stale.id);
    }
    await useStudioStore.getState().refreshBackups();
  } catch {
    // Best-effort safety net: never block the destructive action itself.
  }
}

// --- SQL -> schema sync ----------------------------------------------------

async function introspectDbTables(): Promise<DbTableInfo[]> {
  const tablesResult = await dbExec(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_auth_%' ORDER BY name",
  );
  const infos: DbTableInfo[] = [];
  for (const row of tablesResult.rows) {
    const name = String(row.name);
    const literal = `'${name.replaceAll("'", "''")}'`;
    const columnsResult = await dbExec(`PRAGMA table_info(${literal})`);
    const fkResult = await dbExec(`PRAGMA foreign_key_list(${literal})`);
    const indexResult = await dbExec(`PRAGMA index_list(${literal})`);
    const uniqueColumns: string[] = [];
    for (const index of indexResult.rows) {
      if (Number(index.unique ?? 0) !== 1) continue;
      const infoResult = await dbExec(`PRAGMA index_info(${quoteIdent(String(index.name))})`);
      if (infoResult.rows.length === 1) uniqueColumns.push(String(infoResult.rows[0].name));
    }
    infos.push({
      name,
      columns: columnsResult.rows.map((column) => ({
        name: String(column.name),
        type: String(column.type ?? ""),
        notNull: Number(column.notnull ?? 0) === 1,
        defaultValue: column.dflt_value === null || column.dflt_value === undefined ? null : String(column.dflt_value),
        pk: Number(column.pk ?? 0),
      })),
      foreignKeys: fkResult.rows.map((fk) => ({
        from: String(fk.from),
        toTable: String(fk.table),
        toColumn: String(fk.to ?? "id"),
        onDelete: String(fk.on_delete ?? "NO ACTION"),
      })),
      uniqueColumns,
    });
  }
  return infos;
}

function applySchemaSync(dbTables: DbTableInfo[]): boolean {
  const state = useStudioStore.getState();
  const { tables, addedNames, removedNames, changed } = syncTablesFromDb(state.tables, dbTables);
  if (!changed) return false;
  const addedTables = tables.filter((table) => addedNames.includes(table.name));
  const routes = [
    ...state.routes.filter(
      (route) =>
        !removedNames.includes(route.table) &&
        !(route.parentTable && removedNames.includes(route.parentTable)),
    ),
    ...starterRoutes(addedTables).filter(
      (route) => !state.routes.some((candidate) => candidate.id === route.id),
    ),
  ];
  const policies = mergePolicies(buildDefaultPolicies(tables), state.policies);
  for (const name of removedNames) {
    for (const key of Object.keys(policies)) {
      if (key.split("::")[1] === name) delete policies[key];
    }
  }
  useStudioStore.setState({
    tables,
    routes,
    policies,
    selectedTableId: tables.some((table) => table.id === state.selectedTableId)
      ? state.selectedTableId
      : tables[0]?.id ?? null,
    selectedRouteId: routes.some((route) => route.id === state.selectedRouteId)
      ? state.selectedRouteId
      : preferredRouteId(routes),
    runnerDrafts: Object.fromEntries(
      Object.entries(state.runnerDrafts).filter(([routeId]) =>
        routes.some((route) => route.id === routeId),
      ),
    ),
  });
  scheduleMetaSave();
  if (addedNames.length > 0 || removedNames.length > 0) {
    toast(toastText().schemaSynced, {
      description: [
        ...addedNames.map((name) => `+${name}`),
        ...removedNames.map((name) => `−${name}`),
      ].join("  "),
      variant: "success",
    });
  }
  return true;
}

async function syncSchemaFromDb(): Promise<boolean> {
  try {
    const state = useStudioStore.getState();
    if (!state.initialized) return false;
    // Server mode: design meta is authoritative (synced + DDL-applied server-side).
    if (state.runtimeMode === "server") return false;
    const dbTables = await introspectDbTables();
    return applySchemaSync(dbTables);
  } catch {
    return false;
  }
}

// API executions capture their pre-state in the context provider (invoked by
// both the SW bridge and the direct executor right before execution), and
// recordApiResult turns it into an undo entry when the request mutated.
let pendingApiBefore: WorkspaceSnapshotData | null = null;
async function buildContextWithCapture() {
  pendingApiBefore = await captureWorkspace().catch(() => null);
  return buildContext();
}

function traceForSql(sql: string, status: "ok" | "error", message: string, detail?: string): TraceEntry {
  const step: TraceStep = {
    id: makeId("trace"),
    at: nowIso(),
    phase: "sql",
    message: sql,
    detail,
    status,
  };
  return {
    id: makeId("trace"),
    at: nowIso(),
    method: "SQL",
    path: message,
    status: status === "ok" ? 200 : 500,
    durationMs: 0,
    actorName: "Data Studio",
    actorRole: "local",
    steps: [step],
    sql: [sql],
    requestBody: null,
    responseBody: null,
  };
}

function pushTrace(entry: TraceEntry): void {
  useStudioStore.setState((state) => ({
    traces: [entry, ...state.traces].slice(0, 80),
  }));
}

async function rowCountsFor(tables: TableSchema[]): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  await Promise.all(
    tables.map(async (table) => {
      try {
        const result = await dbExec(`SELECT COUNT(*) AS count FROM ${quoteIdent(table.name)}`);
        counts[table.name] = toNumber(result.rows[0]?.count);
      } catch {
        counts[table.name] = 0;
      }
    }),
  );
  return counts;
}

export const useStudioStore = create<StudioStore>((set, get) => ({
  initialized: false,
  booting: false,
  bootError: null,
  view: "er",
  tables: [],
  routes: [],
  policies: {},
  actors: [],
  activeActorId: "actor_bypass",
  tokenMode: "valid",
  authSettings: { ...DEFAULT_AUTH_SETTINGS },
  scenarios: [],
  variables: {},
  lastScenarioRun: null,
  scenarioRunning: false,
  runtimeMode: "local",
  serverUrl: "",
  serverConnection: null,
  serverUser: null,
  serverAuthStatus: "unknown",
  serverHasAdmin: false,
  authSession: null,
  activeToken: null,
  tokenError: null,
  rowCounts: {},
  traces: [],
  traceOpen: false,
  snapshots: [],
  dbSize: 0,
  lastSavedAt: null,
  lastSaveError: null,
  workspaceCreatedAt: nowIso(),
  dbRevision: 0,
  dataRevision: 0,
  selectedTableId: "tbl_users",
  selectedRouteId: "courses_list",
  swStatus: { supported: true, registered: false, controlled: false },
  navCollapsed: false,
  lastApiResponse: null,
  lastIdorResult: null,
  runnerDrafts: {},
  externalTarget: null,
  language: "en",
  undoStack: [],
  redoStack: [],
  backups: [],

  initialize: async () => {
    if (initializePromise) return initializePromise;
    initializePromise = (async () => {
      set({ booting: true, bootError: null });
      const swPromise = prepareServiceWorker();
      try {
        const savedMeta = await loadWorkspaceMeta();
        const savedBytes = await loadDatabaseBytes();
        const hadSavedWorkspace = Boolean(savedMeta && savedBytes && savedBytes.byteLength > 0);
        let useSaved = hadSavedWorkspace;

        if (hadSavedWorkspace && savedBytes) {
          try {
            await sqlite.init(savedBytes);
          } catch {
            // A corrupt or truncated blob (tab killed mid-write) must not brick
            // boot: drop it, seed a clean starter workspace, and overwrite the
            // bad bytes below. The upsert path saves fresh bytes after seeding.
            useSaved = false;
            await sqlite.reset();
          }
        } else {
          await sqlite.init();
        }

        let meta: WorkspaceMeta;
        let migratedShowcase = false;
        if (useSaved && savedMeta) {
          meta = normalizeMeta(savedMeta);
          // Workspaces saved before the showcase gallery existed gain the
          // table for real: schema in meta, DDL in SQLite, demo rows, routes,
          // and any policy keys the saved workspace never had.
          // Length guard: a deliberately blanked workspace (0 tables) must
          // never resurrect the showcase table on reload.
          // Only migrate into a CourseHub-shaped workspace: showcase rows
          // reference users/courses, so a workspace where either was deleted
          // must skip the migration instead of failing to boot.
          const hasCoreTables =
            savedMeta.tables?.some((table) => table.name === "users") &&
            savedMeta.tables?.some((table) => table.name === "courses");
          if (
            savedMeta.tables &&
            savedMeta.tables.length > 0 &&
            hasCoreTables &&
            !savedMeta.tables.some((table) => table.name === "showcase")
          ) {
            const showcase = starterTables().find((table) => table.name === "showcase");
            if (showcase) {
              try {
                await dbExecScript(buildDatabaseDDL([showcase], "sqlite"));
                await seedShowcaseRows(sqlite);
                const existingRouteIds = new Set(meta.routes.map((route) => route.id));
                const savedPolicies = savedMeta.policies ?? {};
                const policies = { ...meta.policies };
                for (const [key, effect] of Object.entries(buildDefaultPolicies([showcase]))) {
                  if (!(key in savedPolicies)) policies[key] = effect;
                }
                const demoOverrides: [string, PolicyEffect][] = [
                  [policyKey("guest", "showcase", "read"), "ALLOW_ALL"],
                  [policyKey("user", "showcase", "read"), "ALLOW_ALL"],
                  [policyKey("user", "showcase", "create"), "ALLOW_ALL"],
                  [policyKey("user", "showcase", "update"), "OWN_ONLY"],
                  [policyKey("user", "showcase", "delete"), "OWN_ONLY"],
                ];
                for (const [key, effect] of demoOverrides) {
                  if (!(key in savedPolicies)) policies[key] = effect;
                }
                meta = {
                  ...meta,
                  tables: [...meta.tables, showcase],
                  routes: [
                    ...meta.routes,
                    ...starterRoutes([showcase]).filter((route) => !existingRouteIds.has(route.id)),
                  ],
                  policies,
                };
                migratedShowcase = true;
              } catch {
                // Never brick boot on a migration: drop the partial table
                // and continue with the workspace exactly as saved.
                try {
                  await dbExecScript(`DROP TABLE IF EXISTS ${quoteIdent("showcase")};`);
                } catch {
                  // Best effort cleanup.
                }
              }
            }
          }
        } else {
          // A stale binary without metadata (or vice versa) must not leak into
          // the starter workspace.
          if (savedBytes) await sqlite.reset();
          meta = await seedStarterWorkspace(sqlite);
          await saveWorkspaceMeta(meta);
          const seededBytes = await sqlite.exportDb();
          await saveDatabaseBytes(seededBytes);
          set({ dbSize: seededBytes.byteLength, lastSavedAt: nowIso() });
        }

        set({
          tables: meta.tables,
          routes: meta.routes,
          policies: meta.policies,
          actors: meta.actors,
          activeActorId: meta.activeActorId,
          tokenMode: meta.tokenMode,
          runtimeMode: meta.runtimeMode,
          serverUrl: meta.serverUrl,
          serverConnection: meta.serverConnection,
          workspaceCreatedAt: meta.createdAt,
          initialized: true,
          booting: false,
          selectedRouteId: preferredRouteId(meta.routes),
          selectedTableId: meta.tables.find((table) => table.name === "users")?.id ?? meta.tables[0]?.id ?? null,
        });

        if (meta.runtimeMode === "server") {
          await get().refreshServerAuth();
          if (get().serverAuthStatus === "authed") await get().connectServerMeta();
        }

        const bytes = await sqlite.exportDb();
        set({ dbSize: bytes.byteLength, lastSavedAt: nowIso() });
        if (migratedShowcase) {
          await saveDatabaseBytes(bytes);
          await saveWorkspaceMeta(meta);
        }
        await get().generateToken();
        // Heal any tables created by raw SQL in earlier sessions into the
        // studio schema, then load the persistent backup list.
        await syncSchemaFromDb();
        await get().refreshRowCounts();
        await get().refreshSnapshots();
        await get().refreshBackups();
        try {
          const hist = await loadHistory();
          const fixUndo = (list: UndoEntry[]) =>
            list
              .filter(validUndoEntry)
              .map((entry) => ({
                ...entry,
                before: { ...entry.before, bytes: normalizeLoadedBytes(entry.before.bytes) },
              }));
          const fixRedo = (list: RedoEntry[]) =>
            list.filter(validRedoEntry).map((entry) => {
              const snap =
                entry.snapshot ??
                (entry as unknown as { after: WorkspaceSnapshotData }).after;
              return {
                ...entry,
                snapshot: { ...snap, bytes: normalizeLoadedBytes(snap.bytes) },
              };
            });
          set({
            undoStack: fixUndo(hist.undo).slice(-UNDO_LIMIT),
            redoStack: fixRedo(hist.redo),
          });
        } catch {
          // No readable history yet — start with empty stacks.
        }

        startMockBridge(
          buildContextWithCapture,
          (response, request) => useStudioStore.getState().recordApiResult(response, request),
        );

        const swStatus = await swPromise;
        set({ swStatus });
      } catch (error) {
        initializePromise = null;
        set({
          booting: false,
          bootError: error instanceof Error ? error.message : String(error),
        });
      }
    })();
    return initializePromise;
  },

  generateToken: async () => {
    const { actors, activeActorId, tokenMode } = get();
    const actor = actors.find((candidate) => candidate.id === activeActorId);
    // Guest and the bypass actor never carry a token: bypass needs none.
    if (!actor || actor.role === "guest" || isBypassActor(actor)) {
      set({ activeToken: null, tokenError: null });
      return null;
    }
    try {
      const token = await createActorToken(actor, tokenMode);
      set({ activeToken: token, tokenError: null });
      return token;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      set({ activeToken: null, tokenError: message });
      return null;
    }
  },

  setView: (view) => set({ view }),
  setSelectedTableId: (selectedTableId) => set({ selectedTableId }),
  setSelectedRouteId: (selectedRouteId) => set({ selectedRouteId }),
  setTraceOpen: (traceOpen) => set({ traceOpen }),
  setNavCollapsed: (navCollapsed) => set({ navCollapsed }),
  clearTraces: () => set({ traces: [] }),

  setActiveActor: async (id) => {
    const { actors } = get();
    const actor = actors.find((candidate) => candidate.id === id);
    if (!actor) return;
    set({ activeActorId: id });
    await get().generateToken();
    scheduleMetaSave();
  },

  setTokenMode: async (tokenMode) => {
    set({ tokenMode });
    await get().generateToken();
    scheduleMetaSave();
  },

  setAuthSettings: (patch) => {
    set((state) => ({ authSettings: resolveAuthSettings({ ...state.authSettings, ...patch }) }));
    scheduleMetaSave();
  },

  loginWithPassword: async (email, password) => {
    const response = await get().sendApiRequest({
      method: "POST",
      path: "/auth/login",
      body: { email, password },
    });
    const parsed = authSessionFromResponse(response);
    if ("error" in parsed) return parsed.error;
    set({ authSession: parsed.session });
    return null;
  },

  refreshAuthSession: async () => {
    const session = get().authSession;
    if (!session) return "No active session.";
    const response = await get().sendApiRequest({
      method: "POST",
      path: "/auth/refresh",
      body: { refreshToken: session.refreshToken },
    });
    const parsed = authSessionFromResponse(response);
    if ("error" in parsed) {
      set({ authSession: null });
      return parsed.error;
    }
    set({ authSession: parsed.session });
    return null;
  },

  logoutAuthSession: async () => {
    const session = get().authSession;
    if (session) {
      await get()
        .sendApiRequest({
          method: "POST",
          path: "/auth/logout",
          body: { refreshToken: session.refreshToken },
        })
        .catch(() => undefined);
    }
    set({ authSession: null });
  },

  upsertScenario: (scenario) => {
    set((state) => ({
      scenarios: state.scenarios.some((candidate) => candidate.id === scenario.id)
        ? state.scenarios.map((candidate) => (candidate.id === scenario.id ? scenario : candidate))
        : [...state.scenarios, scenario],
    }));
    scheduleMetaSave();
  },

  deleteScenario: (id) => {
    set((state) => ({
      scenarios: state.scenarios.filter((candidate) => candidate.id !== id),
      lastScenarioRun: state.lastScenarioRun?.scenarioId === id ? null : state.lastScenarioRun,
    }));
    scheduleMetaSave();
  },

  setWorkspaceVariable: (key, value) => {
    const trimmed = key.trim();
    if (!trimmed) return;
    set((state) => {
      const variables = { ...state.variables };
      if (value === "") delete variables[trimmed];
      else variables[trimmed] = value;
      return { variables };
    });
    scheduleMetaSave();
  },

  deleteWorkspaceVariable: (key) => {
    set((state) => {
      if (!(key in state.variables)) return state;
      const variables = { ...state.variables };
      delete variables[key];
      return { variables };
    });
    scheduleMetaSave();
  },

  runScenario: async (id) => {
    if (get().scenarioRunning) return null;
    const scenario = get().scenarios.find((candidate) => candidate.id === id);
    if (!scenario) return null;
    set({ scenarioRunning: true });
    const startedAt = nowIso();
    const vars: Record<string, string> = { ...get().variables };
    const stepResults: StepRunResult[] = [];
    let stopped = false;

    const failStep = (step: TestScenario["steps"][number], error: string): StepRunResult => ({
      stepId: step.id,
      name: step.name,
      status: null,
      passed: false,
      error,
      assertions: [],
    });

    for (const step of scenario.steps) {
      if (stopped) {
        stepResults.push({ stepId: step.id, name: step.name, status: null, passed: null, assertions: [] });
        continue;
      }
      const referenced = [...templateVars(step.path), ...templateVars(step.body)];
      const missing = [...new Set(referenced)].filter((name) => !(name in vars));
      if (missing.length > 0) {
        stepResults.push(failStep(step, `Undefined variable(s): ${missing.join(", ")}`));
        if (scenario.stopOnFailure) stopped = true;
        continue;
      }

      let bearerToken: string | null | undefined = undefined;
      let stepError: string | undefined;
      if (step.auth === "none") {
        bearerToken = null;
      } else if (step.auth === "session") {
        const token = get().authSession?.accessToken;
        if (!token) stepError = "No auth session — sign in in the RBAC studio first.";
        else bearerToken = token;
      } else if (step.auth === "variable") {
        const token = vars[step.tokenVar];
        if (!token) stepError = `Variable "${step.tokenVar}" has no token value.`;
        else bearerToken = token;
      }

      let parsedBody: unknown = undefined;
      const renderedBody = renderTemplate(step.body, vars);
      if (!stepError && renderedBody.trim()) {
        try {
          parsedBody = JSON.parse(renderedBody) as unknown;
        } catch (error) {
          stepError = error instanceof Error ? error.message : "Invalid JSON body";
        }
      }
      if (stepError) {
        stepResults.push(failStep(step, stepError));
        if (scenario.stopOnFailure) stopped = true;
        continue;
      }

      let response: MockApiResponse;
      try {
        response = await get().sendApiRequest({
          method: step.method,
          path: renderTemplate(step.path, vars),
          body: parsedBody,
          bearerToken,
        });
      } catch (error) {
        stepResults.push(failStep(step, error instanceof Error ? error.message : String(error)));
        if (scenario.stopOnFailure) stopped = true;
        continue;
      }

      const ctx = { status: response.status, body: response.body, headers: response.headers };
      const notes: string[] = [];
      for (const extraction of step.extractions) {
        const value = extractValue(extraction, ctx);
        if (value === undefined) {
          notes.push(`Extraction "${extraction.varName}" found nothing at ${extraction.source} ${extraction.path}`);
        } else {
          vars[extraction.varName] = value;
        }
      }
      const assertions = step.assertions.map((assertion) => evaluateAssertion(assertion, ctx));
      const passed = assertions.every((assertion) => assertion.passed);
      stepResults.push({
        stepId: step.id,
        name: step.name,
        status: response.status,
        passed,
        ...(notes.length ? { notes } : {}),
        assertions,
      });
      if (!passed && scenario.stopOnFailure) stopped = true;
    }

    const result: ScenarioRunResult = {
      scenarioId: id,
      startedAt,
      finishedAt: nowIso(),
      passedCount: stepResults.filter((step) => step.passed === true).length,
      failedCount: stepResults.filter((step) => step.passed === false).length,
      skippedCount: stepResults.filter((step) => step.passed === null).length,
      steps: stepResults,
    };
    set({ lastScenarioRun: result, scenarioRunning: false });
    return result;
  },

  setRuntimeMode: (mode) => {
    set({ runtimeMode: mode, ...(mode === "server" ? { serverAuthStatus: "unknown" as const } : {}) });
    scheduleMetaSave();
    if (mode === "server") {
      void get()
        .refreshServerAuth()
        .then(() => {
          if (get().serverAuthStatus === "authed") void get().connectServerMeta();
        });
    }
  },

  setServerUrl: (url) => {
    set({ serverUrl: url.trim() });
    scheduleMetaSave();
  },

  setServerConnection: (profile) => {
    set({ serverConnection: profile });
    scheduleMetaSave();
    if (profile) {
      void get()
        .refreshServerAuth()
        .then(() => {
          if (get().serverAuthStatus === "authed") void get().connectServerMeta();
        });
    }
  },

  refreshServerAuth: async () => {
    try {
      const me = await serverFetch("/api/auth/me");
      if (me.ok) {
        const body = (await me.json().catch(() => ({}))) as { user?: ServerUser };
        if (body.user) {
          set({ serverUser: body.user, serverAuthStatus: "authed", serverHasAdmin: true });
          return;
        }
      }
      // A token minted by a different database (user switched connections)
      // is rejected here — drop it so it cannot shadow the cookie login.
      try {
        window.localStorage.removeItem("bs-server-token");
        window.sessionStorage.removeItem("bs-server-token");
      } catch {
        // ignore
      }
      set({ serverUser: null, serverAuthStatus: "guest" });
      const status = await serverFetch("/api/auth/status").catch(() => null);
      if (status?.ok) {
        const body = (await status.json().catch(() => ({}))) as { hasAdmin?: boolean };
        set({ serverHasAdmin: Boolean(body.hasAdmin) });
      }
    } catch {
      set({ serverUser: null, serverAuthStatus: "unavailable" });
    }
  },

  serverLogin: async (email, password) => {
    const response = await serverFetch("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }).catch(() => null);
    if (!response) return "Server unreachable";
    const body = (await response.json().catch(() => ({}))) as {
      user?: ServerUser;
      accessToken?: string;
      error?: { message?: string };
    };
    if (!response.ok || !body.user) {
      if (response.status === 401) {
        const status = await serverFetch("/api/auth/status").catch(() => null);
        const statusBody = status?.ok
          ? ((await status.json().catch(() => ({}))) as { hasAdmin?: boolean })
          : null;
        if (statusBody && statusBody.hasAdmin === false) {
          set({ serverHasAdmin: false });
          return "No admin account exists in this database yet — register first, then sign in.";
        }
      }
      return body.error?.message ?? `Login failed (${response.status})`;
    }
    if (typeof body.accessToken === "string") {
      try {
        window.localStorage.setItem("bs-server-token", body.accessToken);
      } catch {
        // sessionStorage unavailable — cookie auth still works same-origin.
      }
    }
    set({ serverUser: body.user, serverAuthStatus: "authed", serverHasAdmin: true });
    // Pull the server-side design immediately so the studio (ER graph etc.)
    // shows the connected workspace, not the stale local cache.
    await get().connectServerMeta();
    return null;
  },

  serverRegister: async (name, email, password) => {
    const response = await serverFetch("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    }).catch(() => null);
    if (!response) return "Server unreachable";
    const body = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
    if (!response.ok) return body.error?.message ?? `Registration failed (${response.status})`;
    return get().serverLogin(email, password);
  },

  serverLogout: async () => {
    await serverFetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    try {
      window.localStorage.removeItem("bs-server-token");
      window.sessionStorage.removeItem("bs-server-token");
    } catch {
      // ignore
    }
    set({ serverUser: null, serverAuthStatus: "guest" });
  },

  connectServerMeta: async () => {
    if (get().runtimeMode !== "server") return;
    try {
      const response = await serverFetch("/api/admin/meta");
      if (response.status === 404) {
        await pushMetaToServer();
        await get().syncServerSchema();
        return;
      }
      if (!response.ok) return;
      const body = (await response.json().catch(() => null)) as { meta?: WorkspaceMeta } | null;
      if (!body?.meta || !Array.isArray(body.meta.tables)) return;
      const meta = normalizeMeta(body.meta);
      set({
        tables: meta.tables,
        routes: meta.routes,
        policies: meta.policies,
        actors: meta.actors,
        tokenMode: meta.tokenMode,
        authSettings: meta.authSettings,
        scenarios: meta.scenarios,
        variables: meta.variables,
        selectedTableId: meta.tables.some((table) => table.id === get().selectedTableId)
          ? get().selectedTableId
          : meta.tables[0]?.id ?? null,
        selectedRouteId: meta.routes.some((route) => route.id === get().selectedRouteId)
          ? get().selectedRouteId
          : preferredRouteId(meta.routes),
      });
      await get().syncServerSchema();
    } catch (error) {
      // A failed meta sync must not bounce a signed-in admin back to the
      // gate — surface it as a save error and keep working from cache.
      set({
        lastSaveError: error instanceof Error ? error.message : String(error),
      });
    }
  },

  syncServerSchema: async () => {
    if (get().runtimeMode !== "server") return false;
    try {
      const response = await serverFetch("/api/admin/schema");
      if (!response.ok) return false;
      const body = (await response.json().catch(() => null)) as { tables?: DbTableInfo[] } | null;
      if (!body?.tables) return false;
      return applySchemaSync(body.tables);
    } catch {
      return false;
    }
  },

  exportDatabaseFile: async () => {
    const bytes = await sqlite.exportDb();
    downloadBytes("backend-studio.sqlite", bytes, "application/vnd.sqlite3");
  },

  importDatabaseFile: async (file) => {
    const before = await captureWorkspace().catch(() => null);
    if (before) await takeBackup(`Before database import ${new Date().toLocaleTimeString()}`);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (bytes.byteLength === 0) throw new Error("The selected file is empty.");
      await sqlite.importDb(bytes);
    } catch (error) {
      // The worker swaps its DB handle before probing, so a corrupt file
      // leaves it unusable — put the captured bytes back before reporting.
      if (before) await sqlite.importDb(before.bytes).catch(() => undefined);
      const message = error instanceof Error ? error.message : String(error);
      toast(toastText().dbImportFailed, { description: message, variant: "error" });
      return message;
    }
    await syncSchemaFromDb();
    await get().refreshRowCounts();
    await get().generateToken();
    set((previous) => ({
      dbRevision: previous.dbRevision + 1,
      dataRevision: previous.dataRevision + 1,
      authSession: null,
      lastScenarioRun: null,
    }));
    await get().flushPersistence().catch(() => undefined);
    toast(toastText().dbImported, { description: toastText().dbImportedDesc, variant: "success" });
    if (before) await pushUndo(toastText().dbImported, before);
    return null;
  },

  importRows: async (tableName, rows) => {
    const table = get().tables.find((candidate) => candidate.name === tableName);
    if (!table) return "Table not found.";
    if (rows.length === 0) return "No rows to import.";
    const undoBefore = await captureWorkspace().catch(() => null);
    try {
      // Validate everything first: one bad row aborts the import untouched.
      const statements: { sql: string; bind: unknown[] }[] = [];
      for (let index = 0; index < rows.length; index += 1) {
        const payload: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(rows[index] as Record<string, unknown>)) {
          if (value !== "") payload[key] = value;
        }
        const prepared = await prepareRecord(table, payload, "create");
        const issue = prepared.issues[0];
        if (issue) return `Row ${index + 1}: ${issue.message}`;
        const columns = Object.keys(prepared.values);
        statements.push(
          columns.length > 0
            ? {
                sql: `INSERT INTO ${quoteIdent(table.name)} (${columns.map(quoteIdent).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
                bind: columns.map((column) => prepared.values[column]),
              }
            : { sql: `INSERT INTO ${quoteIdent(table.name)} DEFAULT VALUES`, bind: [] },
        );
      }
      await dbExecBatch(statements);
      await get().refreshRowCounts();
      set((previous) => ({ dataRevision: previous.dataRevision + 1, dbRevision: previous.dbRevision + 1 }));
      scheduleDbSave();
      toast(toastText().rowsImported, {
        description: fill(toastText().rowsImportedDesc, { count: rows.length, table: table.name }),
        variant: "success",
      });
      if (undoBefore) await pushUndo(toastText().rowsImported, undoBefore);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  },

  addActor: async (input) => {
    const actor: Actor = {
      ...input,
      id: makeId("actor"),
      builtIn: false,
    };
    const undoBefore = await captureWorkspace().catch(() => null);
    set((state) => ({ actors: [...state.actors, actor], activeActorId: actor.id }));
    await get().generateToken();
    scheduleMetaSave();
    if (undoBefore) await pushUndo(toastText().actorAdded, undoBefore);
    toast(toastText().actorAdded, { description: fill(toastText().actorAddedDesc, { name: actor.name }), variant: "success" });
  },

  removeActor: (id) => {
    const beforePromise = captureWorkspace().catch(() => null);
    const { actors, activeActorId } = get();
    const actor = actors.find((candidate) => candidate.id === id);
    if (!actor || actor.builtIn) return;
    const nextActors = actors.filter((candidate) => candidate.id !== id);
    set({
      actors: nextActors,
      activeActorId:
        activeActorId === id
          ? nextActors.find((candidate) => candidate.role === BYPASS_ROLE)?.id ?? nextActors[0]?.id ?? "actor_bypass"
          : activeActorId,
    });
    void get().generateToken();
    scheduleMetaSave();
    void beforePromise.then((before) => {
      if (before) return pushUndo(toastText().actorRemoved, before);
    });
  },

  setPolicy: (role, table, action, effect) => {
    const beforePromise = captureWorkspace().catch(() => null);
    set((state) => ({
      policies: { ...state.policies, [policyKey(role, table, action)]: effect },
    }));
    scheduleMetaSave();
    void beforePromise.then((before) => {
      if (before) return pushUndo(`${role} × ${table} × ${action}`, before);
    });
  },

  generateCrud: (tableId) => {
    const state = get();
    const table = state.tables.find((candidate) => candidate.id === tableId);
    if (!table) return 0;
    const beforePromise = captureWorkspace().catch(() => null);
    let added = 0;
    const nextRoutes = [...state.routes];
    const definitions: {
      method: HttpMethod;
      path: string;
      kind: ApiRoute["kind"];
    }[] = [
      { method: "GET", path: `/${table.name}`, kind: "list" },
      { method: "GET", path: `/${table.name}/:id`, kind: "find" },
      { method: "POST", path: `/${table.name}`, kind: "create" },
      { method: "PUT", path: `/${table.name}/:id`, kind: "replace" },
      { method: "PATCH", path: `/${table.name}/:id`, kind: "patch" },
      { method: "DELETE", path: `/${table.name}/:id`, kind: "delete" },
    ];
    for (const definition of definitions) {
      if (
        nextRoutes.some(
          (route) =>
            route.table === table.name && route.method === definition.method && route.path === definition.path,
        )
      ) {
        continue;
      }
      nextRoutes.push({
        id: makeId("route"),
        table: table.name,
        parentTable: null,
        parentForeignKey: null,
        hiddenFields: [],
        latencyMs: 45,
        fault: "none",
        enabled: true,
        ...definition,
      });
      added += 1;
    }

    for (const link of childForeignKeys(state.tables, table.name)) {
      const path = `/${table.name}/:id/${link.table.name}`;
      if (!nextRoutes.some((route) => route.path === path)) {
        nextRoutes.push({
          id: makeId("route"),
          method: "GET",
          path,
          table: link.table.name,
          kind: "nested-list",
          parentTable: table.name,
          parentForeignKey: link.column.name,
          hiddenFields: [],
          latencyMs: 45,
          fault: "none",
          enabled: true,
        });
        added += 1;
      }
    }

    set({ routes: nextRoutes });
    scheduleMetaSave();
    void beforePromise.then((before) => {
      if (before) return pushUndo(toastText().crudGenerated, before);
    });
    if (added > 0) {
      toast(toastText().crudGenerated, {
        description: fill(toastText().crudDesc, { count: added, table: table.name }),
        variant: "success",
      });
    }
    return added;
  },

  addRoute: (route) => {
    const beforePromise = captureWorkspace().catch(() => null);
    const id = makeId("route");
    const normalizedPath = route.path.startsWith("/") ? route.path : `/${route.path}`;
    set((state) => ({
      routes: [...state.routes, { ...route, id, path: normalizedPath }],
    }));
    scheduleMetaSave();
    void beforePromise.then((before) => {
      if (before) return pushUndo(`${route.method} ${normalizedPath}`, before);
    });
    return id;
  },

  updateRoute: (id, patch) => {
    set((state) => ({
      routes: state.routes.map((route) => (route.id === id ? { ...route, ...patch } : route)),
    }));
    scheduleMetaSave();
  },

  removeRoute: (id) => {
    const beforePromise = captureWorkspace().catch(() => null);
    set((state) => {
      const runnerDrafts = { ...state.runnerDrafts };
      delete runnerDrafts[id];
      return {
        routes: state.routes.filter((route) => route.id !== id),
        runnerDrafts,
      };
    });
    scheduleMetaSave();
    toast(toastText().endpointRemoved);
    void beforePromise.then((before) => {
      if (before) return pushUndo(toastText().endpointRemoved, before);
    });
  },

  setExternalTarget: (target) => set({ externalTarget: target }),

  setLanguage: (language) => {
    set({ language });
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
    } catch {
      // Storage unavailable (private mode) — language still applies for the session.
    }
    if (typeof document !== "undefined") {
      document.documentElement.lang = language;
      document.documentElement.dataset.lang = language;
    }
  },

  setRunnerDraft: (routeId, patch) => {
    set((state) => ({
      runnerDrafts: {
        ...state.runnerDrafts,
        [routeId]: { ...(state.runnerDrafts[routeId] ?? ({} as RunnerDraft)), ...patch },
      },
    }));
  },

  applyTableDraft: async (original, draft) => {
    const state = get();
    const comparisonTables = state.tables.map((table) => (table.id === original?.id ? draft : table));
    const errors = validateTableSchema(draft, comparisonTables);
    if (errors.length > 0) {
      toast(toastText().schemaRejected, { description: errors[0], variant: "error" });
      return errors[0];
    }

    const undoBefore = await captureWorkspace().catch(() => null);
    try {
      let nextTables = state.tables;
      let nextPolicies = state.policies;
      let nextRoutes = state.routes;

      if (original) {
        await takeBackup(`Before migration: ${draft.name}`);
      }
      if (!original) {
        await dbExecScript(buildCreateTable(draft));
        nextTables = [...state.tables, draft];
        nextPolicies = mergePolicies(buildDefaultPolicies(nextTables), state.policies);
      } else {
        const renamed = original.name !== draft.name;
        const ddlChanged = ddlSignature(original) !== ddlSignature(draft);

        if (ddlChanged) {
          for (const link of childForeignKeys(state.tables, original.name)) {
            const referenced = original.columns.find(
              (column) => column.name === link.column.foreignKey?.column,
            );
            if (!referenced) continue;
            const next = draft.columns.find((column) => column.id === referenced.id);
            if (!next) {
              const message = `Cannot drop "${referenced.name}": ${link.table.name}.${link.column.name} references it.`;
              toast(toastText().schemaRejected, { description: message, variant: "error" });
              return message;
            }
            if (next.name !== referenced.name) {
              const message = `Cannot rename referenced key "${referenced.name}". Update the child relationship first.`;
              toast(toastText().schemaRejected, { description: message, variant: "error" });
              return message;
            }
          }
        }

        if (renamed) {
          await dbExec(buildRenameTable(original.name, draft.name));
        }
        if (ddlChanged) {
          const source = renamed ? { ...original, name: draft.name } : original;
          const plan = buildRebuildPlan(source, draft);
          try {
            await dbMigrate(plan.statements);
          } catch (error) {
            // The rename already committed on its own (SQLite needs it before
            // the rebuild so child FKs follow). If the rebuild rolls back, undo
            // the rename too or the DB would keep the new name while state
            // still holds the old schema.
            if (renamed) {
              await dbExec(buildRenameTable(draft.name, original.name)).catch(() => undefined);
            }
            throw error;
          }
        }

        nextTables = state.tables.map((table) => {
          if (table.id === original.id) return draft;
          return {
            ...table,
            columns: table.columns.map((column) =>
              column.foreignKey?.table === original.name
                ? { ...column, foreignKey: { ...column.foreignKey, table: draft.name } }
                : column,
            ),
          };
        });

        nextPolicies = state.policies;
        if (renamed) {
          nextPolicies = Object.fromEntries(
            Object.entries(state.policies).map(([key, effect]) => {
              const parts = key.split("::");
              if (parts[1] === original.name) parts[1] = draft.name;
              return [parts.join("::"), effect];
            }),
          );
        }
        nextPolicies = mergePolicies(buildDefaultPolicies(nextTables), nextPolicies);
        nextRoutes = state.routes.map((route) => ({
          ...route,
          table: route.table === original.name ? draft.name : route.table,
          parentTable: route.parentTable === original.name ? draft.name : route.parentTable,
          path: renamed ? replacePathSegment(route.path, original.name, draft.name) : route.path,
        }));
      }

      set((previous) => ({
        tables: nextTables,
        policies: nextPolicies,
        routes: nextRoutes,
        selectedTableId: draft.id,
        dbRevision: previous.dbRevision + 1,
        dataRevision: previous.dataRevision + 1,
      }));
      await get().refreshRowCounts();
      scheduleDbSave();
      scheduleMetaSave();
      toast(original ? toastText().schemaUpdated : toastText().tableCreated, {
        description: fill(toastText().schemaLiveDesc, { table: draft.name }),
        variant: "success",
      });
      if (undoBefore) {
        await pushUndo(original ? toastText().schemaUpdated : toastText().tableCreated, undoBefore);
      }
      return null;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      toast(toastText().migrationFailed, { description: message, variant: "error" });
      return message;
    }
  },

  dropTable: async (tableId) => {
    const state = get();
    const table = state.tables.find((candidate) => candidate.id === tableId);
    if (!table) return "Table not found.";
    const links = childForeignKeys(state.tables, table.name);
    if (links.length > 0) {
      const message = `${links
        .map((link) => `${link.table.name}.${link.column.name}`)
        .join(", ")} still reference ${table.name}. Remove those relationships first.`;
      toast(toastText().cannotDrop, { description: message, variant: "error" });
      return message;
    }
    const undoBefore = await captureWorkspace().catch(() => null);
    try {
      await takeBackup(`Before drop: ${table.name}`);
      await dbExecScript(`DROP TABLE ${quoteIdent(table.name)};`);
      const tables = state.tables.filter((candidate) => candidate.id !== tableId);
      const routes = state.routes.filter(
        (route) => route.table !== table.name && route.parentTable !== table.name,
      );
      const policies = Object.fromEntries(
        Object.entries(state.policies).filter(([key]) => key.split("::")[1] !== table.name),
      );
      set((previous) => ({
        tables,
        routes,
        policies,
        selectedTableId: tables[0]?.id ?? null,
        dbRevision: previous.dbRevision + 1,
        dataRevision: previous.dataRevision + 1,
      }));
      await get().refreshRowCounts();
      scheduleDbSave();
      scheduleMetaSave();
      toast(toastText().tableDropped, { description: fill(toastText().tableDroppedDesc, { table: table.name }), variant: "success" });
      if (undoBefore) await pushUndo(toastText().tableDropped, undoBefore);
      return null;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      toast(toastText().dropFailed, { description: message, variant: "error" });
      return message;
    }
  },

  addRelationship: async (childTableId, childColumnId, parentTable, parentColumn, onDelete) => {
    const state = get();
    const child = state.tables.find((candidate) => candidate.id === childTableId);
    const parent = state.tables.find((candidate) => candidate.name === parentTable);
    if (!child || !parent) return "Table not found.";
    if (!parent.columns.some((column) => column.name === parentColumn)) {
      return "Parent column not found.";
    }
    const column = child.columns.find((candidate) => candidate.id === childColumnId);
    if (!column) return "Child column not found.";
    if (onDelete === "SET NULL" && column.notNull) {
      return "SET NULL requires a nullable column.";
    }
    const draft: TableSchema = {
      ...child,
      columns: child.columns.map((candidate) =>
        candidate.id === childColumnId
          ? {
              ...candidate,
              foreignKey: { table: parentTable, column: parentColumn, onDelete },
            }
          : candidate,
      ),
    };
    return get().applyTableDraft(child, draft);
  },

  setTablePosition: (id, position) => {
    set((state) => ({
      tables: state.tables.map((table) => (table.id === id ? { ...table, position } : table)),
    }));
    scheduleMetaSave();
  },

  refreshRowCounts: async () => {
    const state = get();
    if (!state.initialized) return;
    const counts = await rowCountsFor(state.tables);
    set({ rowCounts: counts });
  },

  seedRows: async (tableName, count = 3) => {
    const state = get();
    const table = state.tables.find((candidate) => candidate.name === tableName);
    if (!table) return "Table not found.";
    const pk = primaryKeyOf(table);
    if (!pk) return "A primary key is required.";

    const undoBefore = await captureWorkspace().catch(() => null);
    try {
      // Build every row first (validation + parent lookups), then insert the
      // batch in one transaction. A mid-loop failure used to leave the already
      // inserted rows behind with no undo entry.
      const statements: { sql: string; bind: unknown[] }[] = [];
      for (let index = 0; index < count; index += 1) {
        const base = samplePayload(table, "create");
        for (const column of table.columns) {
          if (column.primaryKey && column.autoIncrement) continue;
          if (column.primaryKey && !column.autoIncrement) {
            if (column.transform === "uuid") continue;
            base[column.name] = `${table.name}_${Date.now()}_${index}`;
            continue;
          }
          if (column.foreignKey) {
            const parent = state.tables.find((candidate) => candidate.name === column.foreignKey?.table);
            if (!parent) continue;
            const parentPk = primaryKeyOf(parent);
            if (!parentPk) continue;
            const parentRows = await dbExec(
              `SELECT ${quoteIdent(parentPk.name)} AS id FROM ${quoteIdent(parent.name)} LIMIT 100`,
            );
            const ids = parentRows.rows.map((row) => row.id).filter((value) => value !== null);
            if (ids.length === 0) {
              return `Cannot seed ${table.name}: parent table ${parent.name} is empty.`;
            }
            if (column.foreignKey.onDelete === "SET NULL" && index % 4 === 0) {
              base[column.name] = null;
            } else {
              base[column.name] = ids[Math.floor(Math.random() * ids.length)];
            }
            continue;
          }
          if (column.unique) {
            const current = String(base[column.name] ?? "");
            base[column.name] =
              column.validation.email || current.includes("@")
                ? `seed.${Date.now()}.${index}@coursehub.dev`
                : `${current || column.name}-${Date.now()}-${index}`;
          }
          if (column.name === "title" || column.name === "name") {
            base[column.name] = `${String(base[column.name] ?? "Sample")} #${index + 1}`;
          }
        }

        const prepared = await prepareRecord(table, base, "create");
        if (prepared.issues.length > 0) {
          return prepared.issues[0]?.message ?? "Generated row failed validation.";
        }
        const columns = Object.keys(prepared.values);
        const sql = columns.length
          ? `INSERT INTO ${quoteIdent(table.name)} (${columns
              .map(quoteIdent)
              .join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`
          : `INSERT INTO ${quoteIdent(table.name)} DEFAULT VALUES`;
        statements.push({ sql, bind: columns.map((column) => prepared.values[column]) });
      }

      await dbExecBatch(statements);

      await get().refreshRowCounts();
      set((previous) => ({ dataRevision: previous.dataRevision + 1, dbRevision: previous.dbRevision + 1 }));
      scheduleDbSave();
      toast(toastText().rowsSeeded, {
        description: fill(toastText().seededDesc, { count, table: table.name }),
        variant: "success",
      });
      if (undoBefore) await pushUndo(toastText().rowsSeeded, undoBefore);
      return null;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      toast(toastText().seedFailed, { description: message, variant: "error" });
      return message;
    }
  },

  insertRow: async (tableName, values) => {
    const state = get();
    const table = state.tables.find((candidate) => candidate.name === tableName);
    if (!table) return "Table not found.";
    const undoBefore = await captureWorkspace().catch(() => null);
    try {
      // Same pipeline as an API create: Zod validation, type coercion,
      // transforms, and hashing — but driven by the manual data form.
      const prepared = await prepareRecord(table, values, "create");
      if (prepared.issues.length > 0) {
        return prepared.issues[0]?.message ?? "Row failed validation.";
      }
      const columns = Object.keys(prepared.values);
      const sql = columns.length
        ? `INSERT INTO ${quoteIdent(table.name)} (${columns
            .map(quoteIdent)
            .join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`
        : `INSERT INTO ${quoteIdent(table.name)} DEFAULT VALUES`;
      await dbExec(sql, columns.map((column) => prepared.values[column]));
      await get().refreshRowCounts();
      set((previous) => ({ dataRevision: previous.dataRevision + 1, dbRevision: previous.dbRevision + 1 }));
      scheduleDbSave();
      pushTrace(traceForSql(sql, "ok", `Inserted row into ${table.name}`));
      toast(toastText().rowAdded, { description: fill(toastText().rowAddedDesc, { table: table.name }), variant: "success" });
      if (undoBefore) await pushUndo(toastText().rowAdded, undoBefore);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  },

  updateRow: async (tableName, pkValue, values) => {
    const state = get();
    const table = state.tables.find((candidate) => candidate.name === tableName);
    if (!table) return "Table not found.";
    const pk = primaryKeyOf(table);
    if (!pk) return "A primary key is required.";
    const undoBefore = await captureWorkspace().catch(() => null);
    try {
      // Same validation/transform/hash pipeline as a PATCH from the API, but
      // driven by the manual edit form. Values equal to the stored row are not
      // re-hashed (see prepareRecord), so untouched hash columns stay intact.
      const lookup = await dbExec(
        `SELECT * FROM ${quoteIdent(table.name)} WHERE ${quoteIdent(pk.name)} = ? LIMIT 1`,
        [pkValue],
      );
      const existing = lookup.rows[0];
      if (!existing) return `${table.name} ${String(pkValue)} was not found.`;

      const payload: Record<string, unknown> = { ...values };
      delete payload[pk.name];
      const prepared = await prepareRecord(table, payload, "patch", existing);
      if (prepared.issues.length > 0) {
        return prepared.issues[0]?.message ?? "Row failed validation.";
      }
      const columns = Object.keys(prepared.values).filter((column) => column !== pk.name);
      if (columns.length === 0) return "No changes to save.";

      const sql = `UPDATE ${quoteIdent(table.name)} SET ${columns
        .map((column) => `${quoteIdent(column)} = ?`)
        .join(", ")} WHERE ${quoteIdent(pk.name)} = ?`;
      await dbExec(sql, [...columns.map((column) => prepared.values[column]), existing[pk.name]]);
      await get().refreshRowCounts();
      set((previous) => ({ dataRevision: previous.dataRevision + 1, dbRevision: previous.dbRevision + 1 }));
      scheduleDbSave();
      pushTrace(traceForSql(sql, "ok", `Updated a row in ${table.name}`));
      toast(toastText().rowUpdated, {
        description: fill(toastText().rowUpdatedDesc, { table: table.name }),
        variant: "success",
      });
      if (undoBefore) await pushUndo(toastText().rowUpdated, undoBefore);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  },

  clearAllData: async () => {
    const state = get();
    if (state.tables.length === 0) return "No tables to clear.";
    const deletes = state.tables.map((table) => `DELETE FROM ${quoteIdent(table.name)};`).join("\n");
    // FK enforcement would block parent-first deletes under RESTRICT, so the
    // wipe runs in one script with enforcement paused, then restored.
    const script = ["PRAGMA foreign_keys = OFF;", "BEGIN TRANSACTION;", deletes, "COMMIT;", "PRAGMA foreign_keys = ON;"].join("\n");
    const undoBefore = await captureWorkspace().catch(() => null);
    await takeBackup("Before clear rows");
    try {
      await dbExecScript(script);
    } catch (error) {
      try {
        await dbExecScript("ROLLBACK;");
      } catch {
        // No transaction was open — nothing to roll back.
      }
      try {
        await dbExec("PRAGMA foreign_keys = ON;");
      } catch {
        // Best effort: the next boot re-applies the pragma anyway.
      }
      return error instanceof Error ? error.message : String(error);
    }
    await get().refreshRowCounts();
    set((previous) => ({ dataRevision: previous.dataRevision + 1, dbRevision: previous.dbRevision + 1 }));
    scheduleDbSave();
    pushTrace(
      traceForSql(
        state.tables.map((table) => `DELETE FROM ${quoteIdent(table.name)}`).join("; "),
        "ok",
        `Cleared all rows from ${state.tables.length} table(s)`,
      ),
    );
    if (undoBefore) await pushUndo(UI_TEXT[get().language].dataStudio.rowsClearedTitle, undoBefore);
    return null;
  },

  clearEverything: async () => {
    const state = get();
    const drops = state.tables.map((table) => `DROP TABLE IF EXISTS ${quoteIdent(table.name)};`).join("\n");
    const script = [
      "PRAGMA foreign_keys = OFF;",
      ...(drops ? [drops] : []),
      "PRAGMA foreign_keys = ON;",
    ].join("\n");
    const undoBefore = await captureWorkspace().catch(() => null);
    await takeBackup("Before clear everything");
    try {
      await dbExecScript(script);
    } catch (error) {
      try {
        await dbExec("PRAGMA foreign_keys = ON;");
      } catch {
        // Best effort: the next boot re-applies the pragma anyway.
      }
      return error instanceof Error ? error.message : String(error);
    }
    await get().refreshRowCounts();
    set((previous) => ({
      tables: [],
      routes: [],
      policies: {},
      rowCounts: {},
      selectedTableId: null,
      selectedRouteId: null,
      runnerDrafts: {},
      lastApiResponse: null,
      lastIdorResult: null,
      dataRevision: previous.dataRevision + 1,
      dbRevision: previous.dbRevision + 1,
    }));
    scheduleMetaSave();
    scheduleDbSave();
    pushTrace(
      traceForSql(
        state.tables.map((table) => `DROP TABLE IF EXISTS ${quoteIdent(table.name)}`).join("; ") ||
          "DROP TABLE (workspace already empty)",
        "ok",
        "Cleared everything: all tables, routes, and policies removed",
      ),
    );
    if (undoBefore) await pushUndo(UI_TEXT[get().language].dataStudio.workspaceClearedTitle, undoBefore);
    return null;
  },

  deleteRow: async (tableName, pkValue) => {
    const state = get();
    const table = state.tables.find((candidate) => candidate.name === tableName);
    const pk = table ? primaryKeyOf(table) : null;
    if (!table || !pk) return "Table not found.";
    const sql = `DELETE FROM ${quoteIdent(table.name)} WHERE ${quoteIdent(pk.name)} = ?`;
    const undoBefore = await captureWorkspace().catch(() => null);
    try {
      await dbExec(sql, [pkValue]);
      await get().refreshRowCounts();
      set((previous) => ({ dataRevision: previous.dataRevision + 1, dbRevision: previous.dbRevision + 1 }));
      scheduleDbSave();
      pushTrace(traceForSql(sql, "ok", `Deleted ${table.name} ${String(pkValue)}`));
      toast(toastText().rowDeleted, {
        description: fill(toastText().rowDeletedDesc, { table: table.name, pk: String(pkValue) }),
        variant: "success",
      });
      if (undoBefore) await pushUndo(toastText().rowDeleted, undoBefore);
      return null;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      pushTrace(traceForSql(sql, "error", message));
      toast(toastText().deleteBlocked, { description: message, variant: "error" });
      return message;
    }
  },

  runSql: async (sql) => {
    const trimmed = sql.trim();
    if (!trimmed) return { error: "SQL is empty." };
    // Normalize comments, quoting and schema prefixes before the check so the
    // common bypass spellings (`PRAGMA "foreign_keys" = OFF`, `main.`, inline
    // comments) are rejected too.
    const pragmaProbe = trimmed
      .replace(/\/\*[\s\S]*?\*\//g, " ")
      .replace(/--[^\n]*/g, " ")
      .replace(/[`"']/g, "")
      .replace(/\bmain\./gi, "");
    if (/\bpragma\s+foreign_keys\s*=\s*(off|0|false)/i.test(pragmaProbe)) {
      await dbExec("PRAGMA foreign_keys = ON;");
      return { error: "Backend Studio keeps PRAGMA foreign_keys = ON. The request was reverted." };
    }
    const undoBefore = await captureWorkspace().catch(() => null);
    if (/(^|;)\s*(create|drop|alter)\b/i.test(trimmed)) {
      await takeBackup(`Before SQL DDL: ${trimmed.slice(0, 48)}`);
    }
    try {
      // Accept MySQL-flavoured SQL people paste from tutorials: translate the
      // dialect surface SQLite rejects (AUTO_INCREMENT, VARCHAR(n), ENUM...)
      // before executing, then run multi-statement scripts as one script.
      const translated = translateMysqlToSqlite(trimmed);
      const statements = splitSqlStatements(translated);
      let result: QueryResult;
      if (statements.length <= 1) {
        result = await dbExec(translated);
      } else {
        try {
          const scriptResult = await dbExecScript(translated);
          const last = statements[statements.length - 1];
          const lastKeyword = firstKeyword(last);
          result =
            lastKeyword === "SELECT" || lastKeyword === "WITH" || lastKeyword === "PRAGMA"
              ? await dbExec(last)
              : scriptResult;
        } finally {
          // The regex pre-check above cannot see every spelling (`PRAGMA
          // main.foreign_keys`, quoted identifiers, comments), so always
          // restore enforcement after a multi-statement script.
          await dbExec("PRAGMA foreign_keys = ON;").catch(() => undefined);
        }
      }
      const WRITE_KEYWORDS = new Set(["INSERT", "UPDATE", "DELETE", "CREATE", "DROP", "ALTER", "REPLACE", "VACUUM"]);
      const isWrite = statements.some((statement) => WRITE_KEYWORDS.has(firstKeyword(statement)));
      // Hand-written DDL/DML lands in the studio schema too (new tables get
      // inferred columns + CRUD routes; dropped ones disappear everywhere).
      const schemaSynced = await syncSchemaFromDb();
      if (isWrite || schemaSynced) {
        await get().refreshRowCounts();
        set((previous) => ({ dataRevision: previous.dataRevision + 1, dbRevision: previous.dbRevision + 1 }));
        scheduleDbSave();
      }
      if (undoBefore) await pushUndo(toastText().sqlChanged, undoBefore);
      pushTrace(
        traceForSql(
          trimmed,
          "ok",
          isWrite ? "Raw SQL mutation" : "Raw SQL query",
          `${result.rows.length} row(s) · ${result.durationMs}ms`,
        ),
      );
      return { result };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      pushTrace(traceForSql(trimmed, "error", message));
      return { error: message };
    }
  },

  saveSnapshot: async (name) => {
    const state = get();
    try {
      const bytes = await sqlite.exportDb();
      const rowCount = Object.values(state.rowCounts).reduce((sum, count) => sum + count, 0);
      const snapshot = {
        id: makeId("snap"),
        name: name.trim() || `Checkpoint ${new Date().toLocaleTimeString()}`,
        createdAt: nowIso(),
        size: bytes.byteLength,
        tableCount: state.tables.length,
        rowCount,
        bytes,
        workspace: currentMeta(state),
      };
      await saveSnapshotRecord(snapshot);
      await get().refreshSnapshots();
      toast(toastText().snapshotSaved, {
        description: `${snapshot.name} · ${(bytes.byteLength / 1024).toFixed(1)} KB`,
        variant: "success",
      });
    } catch (error) {
      toast(toastText().snapshotFailed, {
        description: error instanceof Error ? error.message : String(error),
        variant: "error",
      });
    }
  },

  restoreSnapshot: async (id) => {
    const snapshot = await getSnapshot(id);
    if (!snapshot) {
      toast(toastText().snapshotMissing, { variant: "error" });
      return;
    }
    const undoBefore = await captureWorkspace().catch(() => null);
    invalidatePersistence();
    try {
      // Same code path as undo/redo/backup restore: it prunes selections and
      // drafts and clears stale responses, which the old inline copy forgot.
      await restoreWorkspaceData({ bytes: snapshot.bytes, meta: snapshot.workspace });
      toast(toastText().snapshotRestored, {
        description: `${snapshot.name} · database + workspace metadata.`,
        variant: "success",
      });
      if (undoBefore) await pushUndo(toastText().snapshotRestored, undoBefore);
    } catch (error) {
      toast(toastText().restoreFailed, {
        description: error instanceof Error ? error.message : String(error),
        variant: "error",
      });
    }
  },

  deleteSnapshot: async (id) => {
    await deleteSnapshotRecord(id);
    await get().refreshSnapshots();
    toast(toastText().snapshotDeleted);
  },

  refreshSnapshots: async () => {
    try {
      set({ snapshots: await listSnapshots() });
    } catch {
      set({ snapshots: [] });
    }
  },

  resetWorkspace: async () => {
    const undoBefore = await captureWorkspace().catch(() => null);
    await takeBackup("Before reset");
    invalidatePersistence();
    try {
      await clearWorkspace();
      await sqlite.reset();
      const meta = await seedStarterWorkspace(sqlite);
      await saveWorkspaceMeta(meta);
      const bytes = await sqlite.exportDb();
      await saveDatabaseBytes(bytes);
      set({
        tables: meta.tables,
        routes: meta.routes,
        policies: meta.policies,
        actors: meta.actors,
        activeActorId: meta.activeActorId,
        tokenMode: meta.tokenMode,
        authSettings: resolveAuthSettings(meta.authSettings),
        scenarios: meta.scenarios ?? [],
        variables: meta.variables ?? {},
        runtimeMode: meta.runtimeMode ?? "local",
        serverUrl: meta.serverUrl ?? "",
        serverConnection: meta.serverConnection ?? null,
        workspaceCreatedAt: meta.createdAt,
        snapshots: [],
        traces: [],
        undoStack: [],
        redoStack: [],
        runnerDrafts: {},
        lastApiResponse: null,
        lastIdorResult: null,
        authSession: null,
        lastScenarioRun: null,
        scenarioRunning: false,
        dbSize: bytes.byteLength,
        lastSavedAt: nowIso(),
        lastSaveError: null,
        dbRevision: get().dbRevision + 1,
        dataRevision: get().dataRevision + 1,
        selectedTableId: meta.tables[0]?.id ?? null,
        selectedRouteId: preferredRouteId(meta.routes),
      });
      await get().generateToken();
      await get().refreshRowCounts();
      toast(toastText().workspaceReset, {
        description: toastText().workspaceResetDesc,
        variant: "success",
      });
      // The reset itself stays undoable: one Undo brings the old workspace back.
      if (undoBefore) await pushUndo(toastText().workspaceReset, undoBefore);
    } catch (error) {
      toast(toastText().resetFailed, {
        description: error instanceof Error ? error.message : String(error),
        variant: "error",
      });
    }
  },

  flushPersistence: async () => {
    // Called when the tab is hidden or about to unload: pending debounces may
    // never fire, so write metadata + the DB blob right now.
    if (!get().initialized) return;
    if (metaSaveTimer) {
      window.clearTimeout(metaSaveTimer);
      metaSaveTimer = null;
    }
    if (dbSaveTimer) {
      window.clearTimeout(dbSaveTimer);
      dbSaveTimer = null;
    }
    try {
      await saveWorkspaceMeta(currentMeta(get()));
      await dbSaveChain.catch(() => undefined);
      const bytes = await sqlite.exportDb();
      await saveDatabaseBytes(bytes);
      if (get().runtimeMode === "server") await pushMetaToServer();
      set({ dbSize: bytes.byteLength, lastSavedAt: nowIso(), lastSaveError: null });
    } catch (error) {
      set({ lastSaveError: error instanceof Error ? error.message : String(error) });
    }
  },

  undo: async () => {
    const entry = get().undoStack[get().undoStack.length - 1];
    if (!entry) return;
    try {
      // Capture the live state first so Redo can come back to it.
      const current = await captureWorkspace();
      await restoreWorkspaceData(entry.before);
      const redo: RedoEntry = {
        id: entry.id,
        label: entry.label,
        at: nowIso(),
        snapshot: current,
      };
      set((state) => ({
        undoStack: state.undoStack.slice(0, -1),
        redoStack: [...state.redoStack, redo],
      }));
      persistHistory();
      toast(toastText().undoDone, { description: entry.label, variant: "success" });
    } catch (error) {
      toast(toastText().undoFailed, {
        description: error instanceof Error ? error.message : String(error),
        variant: "error",
      });
    }
  },

  redo: async () => {
    const entry = get().redoStack[get().redoStack.length - 1];
    if (!entry) return;
    try {
      const current = await captureWorkspace();
      await restoreWorkspaceData(entry.snapshot);
      const undo: UndoEntry = {
        id: entry.id,
        label: entry.label,
        at: nowIso(),
        before: current,
      };
      set((state) => ({
        redoStack: state.redoStack.slice(0, -1),
        undoStack: [...state.undoStack, undo].slice(-UNDO_LIMIT),
      }));
      persistHistory();
      toast(toastText().redoDone, { description: entry.label, variant: "success" });
    } catch (error) {
      toast(toastText().redoFailed, {
        description: error instanceof Error ? error.message : String(error),
        variant: "error",
      });
    }
  },

  refreshBackups: async () => {
    try {
      set({ backups: await listBackups() });
    } catch {
      set({ backups: [] });
    }
  },

  backupNow: async () => {
    await takeBackup(`Manual backup ${new Date().toLocaleTimeString()}`);
    toast(toastText().backupDone, { variant: "success" });
  },

  restoreBackup: async (id) => {
    const backup = await getBackup(id);
    if (!backup) {
      toast(toastText().snapshotMissing, { variant: "error" });
      return;
    }
    const before = await captureWorkspace().catch(() => null);
    await takeBackup(`Before restore: ${backup.label}`);
    try {
      await restoreWorkspaceData({ bytes: backup.bytes, meta: backup.workspace });
      if (before) await pushUndo(toastText().backupRestored, before);
      toast(toastText().backupRestored, { description: backup.label, variant: "success" });
    } catch (error) {
      toast(toastText().restoreFailed, {
        description: error instanceof Error ? error.message : String(error),
        variant: "error",
      });
    }
  },

  deleteBackup: async (id) => {
    await deleteBackupRecord(id);
    await get().refreshBackups();
    toast(toastText().backupDeleted);
  },

  clearBackups: async () => {
    await clearBackupsRecord();
    set({ backups: [] });
    toast(toastText().backupsCleared);
  },

  sendApiRequest: async (input) => {
    const state = get();
    const activeActor = state.actors.find((candidate) => candidate.id === state.activeActorId);
    // bearerToken override (scenarios): undefined = actor behavior, null =
    // force anonymous, string = use as-is without minting a lab token.
    if (
      input.bearerToken === undefined &&
      state.activeActorId !== "actor_guest" &&
      !isBypassActor(activeActor) &&
      !state.activeToken
    ) {
      await get().generateToken();
    }
    const token = input.bearerToken !== undefined ? input.bearerToken : get().activeToken;
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (token) headers.authorization = `Bearer ${token}`;
    const path = input.path.startsWith("/") ? input.path : `/${input.path}`;
    const request: MockApiRequest = {
      method: input.method,
      path,
      headers,
      body: input.body,
    };

    if (state.runtimeMode === "server") {
      pendingApiBefore = await captureWorkspace().catch(() => null);
      const serverHeaders: Record<string, string> = { ...headers };
      if (input.bearerToken === undefined) {
        delete serverHeaders.authorization;
        try {
          const stored = (window.localStorage.getItem("bs-server-token") || window.sessionStorage.getItem("bs-server-token"));
          if (stored) serverHeaders.authorization = `Bearer ${stored}`;
        } catch {
          // sessionStorage unavailable — cookie auth still applies same-origin.
        }
      }
      const startedAt = performance.now();
      const fetchResponse = await serverFetch(`${path}${path.includes("?") ? "&" : "?"}__bs_envelope=1`, {
        method: input.method,
        headers: serverHeaders,
        ...(input.body === undefined ? {} : { body: JSON.stringify(input.body) }),
      }).catch(() => null);
      if (!fetchResponse) {
        const failed: MockApiResponse = {
          status: 504,
          statusText: "Gateway Timeout",
          headers: {},
          body: { error: { code: "server_unreachable", message: "Could not reach the connected server." } },
          sql: [],
          trace: [],
          durationMs: Math.round(performance.now() - startedAt),
          mutated: false,
          mocked: false,
          transport: "external",
        };
        get().recordApiResult(failed, request);
        return failed;
      }
      const rawBody = (await fetchResponse.json().catch(() => null)) as any;
      const responseHeaders: Record<string, string> = {};
      fetchResponse.headers.forEach((value, key) => {
        responseHeaders[key] = value;
      });
      const envelope = (
        rawBody && typeof rawBody === "object" && "__bs" in rawBody ? rawBody.__bs : {}
      ) as { trace?: MockApiResponse["trace"]; sql?: string[]; mutated?: boolean; durationMs?: number };
      const parsedBody = (rawBody && typeof rawBody === "object" && "__bs" in rawBody ? rawBody.data : rawBody) as unknown;
      const result: MockApiResponse = {
        status: fetchResponse.status,
        statusText: fetchResponse.statusText,
        headers: responseHeaders,
        body: parsedBody,
        sql: envelope.sql ?? [],
        trace: envelope.trace ?? [],
        durationMs: envelope.durationMs ?? Math.round((performance.now() - startedAt) * 10) / 10,
        mutated: envelope.mutated ?? false,
        mocked: false,
        transport: "external",
      };
      get().recordApiResult(result, request);
      return result;
    }

    const onComplete = (response: MockApiResponse, completed: MockApiRequest) =>
      get().recordApiResult(response, completed);

    if (isServiceWorkerControlled()) {
      try {
        const response = await fetch(`/mock-api${path}`, {
          method: input.method,
          headers,
          ...(input.body === undefined ? {} : { body: JSON.stringify(input.body) }),
        });
        const requestId = response.headers.get("x-mock-request-id");
        const cached = requestId ? takeCachedResponse(requestId) : null;
        if (cached) return cached;
        if (response.status === 504) {
          return executeDirectRequest(request, buildContextWithCapture, onComplete);
        }
        const parsed = (await response.json().catch(() => ({}))) as unknown;
        const headersObject: Record<string, string> = {};
        response.headers.forEach((value, key) => {
          headersObject[key] = value;
        });
        return {
          status: response.status,
          statusText: response.statusText,
          headers: headersObject,
          body: parsed,
          sql: [],
          trace: [],
          durationMs: toNumber(response.headers.get("x-mock-duration-ms")),
          mutated: false,
          mocked: true,
          transport: "service-worker",
        };
      } catch {
        return executeDirectRequest(request, buildContextWithCapture, onComplete);
      }
    }
    return executeDirectRequest(request, buildContextWithCapture, onComplete);
  },

  recordApiResult: (response, request) => {
    if (pendingApiBefore) {
      const before = pendingApiBefore;
      pendingApiBefore = null;
      if (response.mutated) {
        void pushUndo(`${request.method} ${request.path}`, before);
      }
    }
    const state = get();
    const actor = state.actors.find((candidate) => candidate.id === state.activeActorId);
    const persistStep: TraceStep | null = response.mutated
      ? {
          id: makeId("trace"),
          at: nowIso(),
          phase: "persist",
          message: "Debounced binary snapshot queued for IndexedDB",
          status: "ok",
        }
      : null;
    const entry: TraceEntry = {
      id: makeId("trace"),
      at: nowIso(),
      method: request.method,
      path: request.path,
      status: response.status,
      durationMs: response.durationMs,
      actorName: actor?.name ?? "Unknown actor",
      actorRole: response.headers["x-actor-role"] ?? actor?.role ?? "guest",
      steps: persistStep ? [...response.trace, persistStep] : response.trace,
      sql: response.sql,
      requestBody: request.body ?? null,
      responseBody: response.body,
    };
    set((previous) => ({
      traces: [entry, ...previous.traces].slice(0, 80),
      lastApiResponse: response,
      dbRevision: response.mutated ? previous.dbRevision + 1 : previous.dbRevision,
      dataRevision: response.mutated ? previous.dataRevision + 1 : previous.dataRevision,
    }));
    if (response.mutated) {
      void get().refreshRowCounts();
      scheduleDbSave();
    }
  },

  runIdorProbe: async () => {
    const state = get();
    let actor = state.actors.find((candidate) => candidate.id === state.activeActorId) ?? null;
    if (!actor || actor.role !== "user") {
      const replacement =
        state.actors.find((candidate) => candidate.id === "actor_bob") ??
        state.actors.find((candidate) => candidate.role === "user") ??
        null;
      if (!replacement) {
        toast(toastText().idorUnavailable, { description: toastText().idorNoUser, variant: "error" });
        return null;
      }
      await get().setActiveActor(replacement.id);
      actor = get().actors.find((candidate) => candidate.id === replacement.id) ?? replacement;
    }

    const table = get().tables.find((candidate) => candidate.name === "courses");
    if (!table || !table.ownerColumn) {
      toast(toastText().idorUnavailable, { description: toastText().idorNoOwner, variant: "error" });
      return null;
    }
    const pk = primaryKeyOf(table);
    if (!pk) {
      toast(toastText().idorUnavailable, { description: toastText().idorNoPk, variant: "error" });
      return null;
    }
    try {
      const result = await dbExec(
        `SELECT * FROM ${quoteIdent(table.name)} WHERE ${quoteIdent(
          table.ownerColumn,
        )} IS NOT NULL AND ${quoteIdent(table.ownerColumn)} != ? ORDER BY ${quoteIdent(
          pk.name,
        )} DESC LIMIT 1`,
        [actor.userId],
      );
      const record = result.rows[0];
      if (!record) {
        toast(toastText().idorSkipped, { description: toastText().idorNoRow });
        return null;
      }
      const id = record[pk.name];
      const ownerId = record[table.ownerColumn];
      // Use the real PATCH route for this table instead of assuming /courses.
      const patchRoute = get().routes.find(
        (route) => route.enabled && route.table === table.name && route.method === "PATCH",
      );
      if (!patchRoute) {
        toast(toastText().idorUnavailable, { description: toastText().idorNoPatch, variant: "error" });
        return null;
      }
      const path = patchRoute.path.replace(/:id\b/g, encodeURIComponent(String(id)));
      const response = await get().sendApiRequest({
        method: "PATCH",
        path,
        body: { title: `IDOR probe ${Date.now()}` },
      });
      const verdict: IdorVerdict =
        response.status === 401 || response.status === 403
          ? "safe"
          : response.status >= 200 && response.status < 300
            ? "unsafe"
            : "inconclusive";
      const safe = verdict === "safe";
      const probe: IdorProbeResult = {
        status: response.status,
        safe,
        verdict,
        table: table.name,
        recordId: id,
        ownerId,
        actorName: actor.name,
        actorRole: actor.role,
        message:
          verdict === "safe"
            ? `Safe: ${actor.name} was blocked from another user's ${table.name} row.`
            : verdict === "unsafe"
              ? `Unsafe: ${actor.name} mutated a ${table.name} row owned by user ${String(ownerId)}.`
              : `Inconclusive: ${patchRoute.method} ${patchRoute.path} answered ${response.status}, so no write was attempted.`,
        at: nowIso(),
      };
      set({ lastIdorResult: probe });
      toast(
        verdict === "safe"
          ? toastText().idorBlockedTitle
          : verdict === "unsafe"
            ? toastText().idorVulnTitle
            : toastText().idorInconclusiveTitle,
        {
          description: probe.message,
          variant: verdict === "safe" ? "success" : verdict === "unsafe" ? "error" : "default",
        },
      );
      return probe;
    } catch (error) {
      toast(toastText().idorFailed, {
        description: error instanceof Error ? error.message : String(error),
        variant: "error",
      });
      return null;
    }
  },
}));

export async function decodeActiveToken(token: string | null) {
  if (!token) return null;
  return decodeJwt(token);
}

export { starterTables };
