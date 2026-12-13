import type { AuthSettings, QueryResult, TracePhase, TraceStep } from "@/types/studio";

/**
 * Auth lifecycle service: register / login / refresh / logout against the
 * workspace's `users` table, with rotating refresh tokens, revocable access
 * JWTs, and brute-force lockout. Pure logic over an injected SQL runner so
 * the executor stays a thin router and Node tests can drive it directly.
 */

export const DEFAULT_AUTH_SETTINGS: AuthSettings = {
  jwtSecret: "backend-studio-demo-secret-v1",
  accessTtlSec: 900,
  refreshTtlSec: 604800,
  lockoutThreshold: 5,
  lockoutMinutes: 15,
};

function clampInt(value: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** Merge partial/loose settings over defaults, clamping every numeric knob. */
export function resolveAuthSettings(raw?: Partial<AuthSettings> | null): AuthSettings {
  return {
    jwtSecret: raw?.jwtSecret?.trim() ? raw.jwtSecret : DEFAULT_AUTH_SETTINGS.jwtSecret,
    accessTtlSec: clampInt(raw?.accessTtlSec, 60, 86400, DEFAULT_AUTH_SETTINGS.accessTtlSec),
    refreshTtlSec: clampInt(raw?.refreshTtlSec, 300, 2592000, DEFAULT_AUTH_SETTINGS.refreshTtlSec),
    lockoutThreshold: clampInt(raw?.lockoutThreshold, 1, 20, DEFAULT_AUTH_SETTINGS.lockoutThreshold),
    lockoutMinutes: clampInt(raw?.lockoutMinutes, 1, 1440, DEFAULT_AUTH_SETTINGS.lockoutMinutes),
  };
}

export type SqlRun = (sql: string, bind?: unknown[]) => Promise<QueryResult>;

export type AuthStep = (
  phase: TracePhase,
  message: string,
  status?: TraceStep["status"],
  detail?: string,
) => void;
