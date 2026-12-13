export type SqlType =
  | "INTEGER"
  | "TEXT"
  | "REAL"
  | "BLOB"
  | "BOOLEAN"
  | "DATETIME"
  | "JSON";

export type ReferentialAction = "CASCADE" | "RESTRICT" | "SET NULL" | "NO ACTION";

export type TransformKind =
  | "none"
  | "trim"
  | "lowercase"
  | "uppercase"
  | "slugify"
  | "uuid"
  | "now";

export type HashKind = "none" | "sha256" | "sha512" | "pbkdf2";

export type PolicyEffect = "DENY" | "ALLOW_ALL" | "OWN_ONLY";
export type PolicyAction = "create" | "read" | "update" | "delete";
export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface ColumnValidation {
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  email?: boolean;
  url?: boolean;
  regex?: string;
  enumValues?: string[];
}

export interface ForeignKeyRef {
  table: string;
  column: string;
  onDelete: ReferentialAction;
}

export interface ColumnSchema {
  id: string;
  name: string;
  type: SqlType;
  primaryKey: boolean;
  autoIncrement: boolean;
  notNull: boolean;
  unique: boolean;
  default: string | null;
  foreignKey: ForeignKeyRef | null;
  validation: ColumnValidation;
  transform: TransformKind;
  hash: HashKind;
  hidden: boolean;
}

export interface TableSchema {
  id: string;
  name: string;
  columns: ColumnSchema[];
  position: { x: number; y: number };
  ownerColumn: string | null;
}

export type RouteKind =
  | "list"
  | "find"
  | "create"
  | "replace"
  | "patch"
  | "delete"
  | "nested-list";

export type FaultInjection = "none" | "429" | "500" | "503";

export interface ApiRoute {
  id: string;
  method: HttpMethod;
  path: string;
  table: string;
  kind: RouteKind;
  parentTable: string | null;
  parentForeignKey: string | null;
  hiddenFields: string[];
  latencyMs: number;
  fault: FaultInjection;
  enabled: boolean;
}

export interface Actor {
  id: string;
  name: string;
  userId: number;
  role: string;
  email: string;
  description: string;
  builtIn: boolean;
}

export type TokenMode = "valid" | "expired" | "tampered";

/** Per-workspace auth policy for the auth lifecycle endpoints. */
export interface AuthSettings {
  jwtSecret: string;
  accessTtlSec: number;
  refreshTtlSec: number;
  lockoutThreshold: number;
  lockoutMinutes: number;
}

export interface AuthSessionUser {
  id: number;
  email: string;
  role: string;
  name: string;
}

/** Client-side session issued by POST /auth/login (memory-only in the store). */
export interface AuthSessionState {
  accessToken: string;
  refreshToken: string;
  user: AuthSessionUser;
  /** Access-token expiry, epoch seconds. */
  expiresAt: number;
}

// --- API test scenarios (Phase 2) ------------------------------------------

export type ScenarioAuthMode = "actor" | "none" | "session" | "variable";

export type ScenarioAssertionType = "status" | "field" | "header";
export type ScenarioAssertionOp = "eq" | "neq" | "exists" | "contains" | "gt" | "lt";

export interface ScenarioAssertion {
  id: string;
  type: ScenarioAssertionType;
  /** Dot-path into the response body (field) or header name (header); unused for status. */
  path: string;
  op: ScenarioAssertionOp;
  expected: string;
}

export interface ScenarioExtraction {
  id: string;
  varName: string;
  source: "body" | "header";
  path: string;
}

export interface ScenarioStep {
  id: string;
  name: string;
  method: HttpMethod;
  path: string;
  /** JSON text template; empty means no body. */
  body: string;
  auth: ScenarioAuthMode;
  /** Variable holding the Bearer token when auth === "variable". */
  tokenVar: string;
  assertions: ScenarioAssertion[];
  extractions: ScenarioExtraction[];
}

export interface TestScenario {
  id: string;
  name: string;
  stopOnFailure: boolean;
  steps: ScenarioStep[];
}

export interface AssertionResult {
  assertionId: string;
  passed: boolean;
  message: string;
  actual: string;
}

export interface StepRunResult {
  stepId: string;
  name: string;
  status: number | null;
  /** null means skipped (never sent). */
  passed: boolean | null;
  error?: string;
  notes?: string[];
  assertions: AssertionResult[];
}

export interface ScenarioRunResult {
  scenarioId: string;
  startedAt: string;
  finishedAt: string;
  passedCount: number;
  failedCount: number;
  skippedCount: number;
  steps: StepRunResult[];
}

export interface ServerUser {
  id: number;
  email: string;
  name: string;
  role: string;
}

export type ServerDriverKind = "libsql-http" | "sqlite-file" | "postgres" | "mysql";

/** UI-managed connection profile (persisted in IndexedDB meta). */
export interface ServerConnectionProfile {
  driver: ServerDriverKind;
  url: string;
  authToken?: string;
}

export interface WorkspaceMeta {
  version: number;
  tables: TableSchema[];
  routes: ApiRoute[];
  policies: Record<string, PolicyEffect>;
  actors: Actor[];
  activeActorId: string;
  tokenMode: TokenMode;
  authSettings: AuthSettings;
  scenarios: TestScenario[];
  variables: Record<string, string>;
  /** "local" = SQLite WASM in the tab; "server" = connected real backend. */
  runtimeMode: "local" | "server";
  /** Empty means same origin as the studio; otherwise the CMS server origin. */
  serverUrl: string;
  /** Optional UI-managed DB connection (overrides env config when present). */
  serverConnection: ServerConnectionProfile | null;
  createdAt: string;
  updatedAt: string;
}

export type PolicyMap = Record<string, PolicyEffect>;

export type TracePhase =
  | "http"
  | "auth"
  | "rbac"
  | "validation"
  | "transform"
  | "hash"
  | "sql"
  | "persist"
  | "result"
  | "error";

export interface TraceStep {
  id: string;
  at: string;
  phase: TracePhase;
  message: string;
  detail?: string;
  status: "ok" | "error" | "info";
}

export interface TraceEntry {
  id: string;
  at: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  actorName: string;
  actorRole: string;
  steps: TraceStep[];
  sql: string[];
  requestBody: unknown;
  responseBody: unknown;
}

export interface QueryResult {
  columns: string[];
  rows: Record<string, unknown>[];
  changes: number;
  lastInsertRowid: number;
  durationMs: number;
}

export interface SnapshotMeta {
  id: string;
  name: string;
  createdAt: string;
  size: number;
  tableCount: number;
  rowCount: number;
}

export interface StoredSnapshot extends SnapshotMeta {
  bytes: Uint8Array;
  workspace: WorkspaceMeta;
}

/** In-memory point-in-time capture used by the undo/redo stacks. */
export interface WorkspaceSnapshotData {
  bytes: Uint8Array;
  meta: WorkspaceMeta;
}

/**
 * An undo step stores only the state *before* the mutation. The state to
 * redo to is captured from the live workspace at undo time, which halves the
 * bytes kept on the stacks (and persisted to IndexedDB).
 */
export interface UndoEntry {
  id: string;
  label: string;
  at: string;
  before: WorkspaceSnapshotData;
}

/** A redo step is a snapshot captured when the matching undo ran. */
export interface RedoEntry {
  id: string;
  label: string;
  at: string;
  snapshot: WorkspaceSnapshotData;
}

export interface BackupMeta {
  id: string;
  label: string;
  at: string;
  size: number;
  tableCount: number;
  rowCount: number;
}

/** Persistent safety capture (IndexedDB), taken before destructive actions. */
export interface StoredBackup extends BackupMeta {
  bytes: Uint8Array;
  workspace: WorkspaceMeta;
}

export interface MockApiRequest {
  method: HttpMethod;
  path: string;
  headers?: Record<string, string>;
  body?: unknown;
}

export interface MockApiResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: unknown;
  sql: string[];
  trace: TraceStep[];
  durationMs: number;
  mutated: boolean;
  mocked: boolean;
  transport: "service-worker" | "direct" | "external";
}

/**
 * Optional real-backend target for the request runner. When set, Send leaves
 * the app and fetches `${baseUrl}${path}` for real instead of executing the
 * local SQLite mock. Kept in memory only — never persisted.
 */
export interface ExternalApiTarget {
  baseUrl: string;
  authorization: string;
}

/**
 * Ephemeral per-route request-runner draft (kept in memory only, never
 * persisted). Survives studio switches, route switches, and remounts so a
 * typed id/body and the last response are never lost mid-task.
 */
export interface RunnerDraft {
  method: HttpMethod;
  path: string;
  recordId: string;
  body: string;
  page: string;
  limit: string;
  sort: string;
  search: string;
  include: string;
  filterColumn: string;
  filterValue: string;
  response: MockApiResponse | null;
}

export interface JwtClaims {
  sub: string;
  id: number;
  name: string;
  role: string;
  email: string;
  iat: number;
  exp: number;
  iss: string;
  /** Session id for tokens issued by the auth lifecycle; absent on lab tokens. */
  jti?: string;
}

export interface JwtVerification {
  valid: boolean;
  payload: JwtClaims | null;
  error?: "missing" | "expired" | "signature" | "malformed";
}

export interface HydratedRecord extends Record<string, unknown> {
  __included?: Record<string, unknown>;
}

export interface ExportBundle {
  sqlite: string;
  postgres: string;
  openapi: string;
  curl: string;
  fetch: string;
  middleware: string;
}

export type StudioView = "er" | "api" | "rbac" | "data";

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant: "default" | "success" | "error";
}
