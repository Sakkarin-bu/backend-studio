import type { QueryResult } from "@/types/studio";

type WorkerPayload =
  | { kind: "init"; bytes?: ArrayBuffer | null }
  | { kind: "exec"; sql: string; bind?: unknown[] }
  | { kind: "execScript"; sql: string }
  | { kind: "migrate"; statements: string[] }
  | { kind: "export" }
  | { kind: "import"; bytes: ArrayBuffer }
  | { kind: "reset" }
  | { kind: "close" }
  | { kind: "ping" };

interface WorkerResponse {
  id: number;
  ok: boolean;
  result?: unknown;
  error?: string;
}

export interface SqliteBootInfo {
  size: number;
  foreignKeys: number;
  version: string;
}

class SqliteClient {
  private worker: Worker | null = null;
  private pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (reason: Error) => void; timer: number }
  >();
  private sequence = 0;
  private boot: Promise<SqliteBootInfo> | null = null;

  private ensureWorker(): Worker {
    if (typeof window === "undefined") {
      throw new Error("SQLite WASM can only run in the browser.");
    }
    if (this.worker) return this.worker;
    const worker = new Worker(new URL("../../workers/sqlite.worker.ts", import.meta.url), {
      type: "module",
      name: "backend-studio-sqlite",
    });
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const response = event.data;
      const pending = this.pending.get(response.id);
      if (!pending) return;
      window.clearTimeout(pending.timer);
      this.pending.delete(response.id);
      if (response.ok) pending.resolve(response.result);
      else pending.reject(new Error(response.error ?? "SQLite worker error"));
    };
    worker.onerror = (event) => {
      const error = new Error(event.message || "SQLite worker crashed");
      for (const pending of this.pending.values()) {
        window.clearTimeout(pending.timer);
        pending.reject(error);
      }
      this.pending.clear();
      this.worker = null;
      this.boot = null;
    };
    this.worker = worker;
    return worker;
  }

  private call<T>(payload: WorkerPayload, timeoutMs = 30_000): Promise<T> {
    const worker = this.ensureWorker();
    const id = ++this.sequence;
    return new Promise<T>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("SQLite worker timed out."));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
        timer,
      });
      worker.postMessage({ id, payload });
    });
  }

  init(bytes?: Uint8Array): Promise<SqliteBootInfo> {
    if (!this.boot) {
      const copy = bytes && bytes.byteLength > 0 ? bytes.slice().buffer : null;
      this.boot = this.call<SqliteBootInfo>({ kind: "init", bytes: copy }, 60_000).catch((error) => {
        this.boot = null;
        throw error;
      });
    }
    return this.boot;
  }

  exec(sql: string, bind: unknown[] = []): Promise<QueryResult> {
    return this.call<QueryResult>({ kind: "exec", sql, bind }, 60_000);
  }

  execScript(sql: string): Promise<QueryResult> {
    return this.call<QueryResult>({ kind: "execScript", sql }, 60_000);
  }

  migrate(statements: string[]): Promise<QueryResult> {
    return this.call<QueryResult>({ kind: "migrate", statements }, 60_000);
  }

  async exportDb(): Promise<Uint8Array> {
    const result = await this.call<{ bytes: Uint8Array; size: number }>({ kind: "export" }, 60_000);
    return result.bytes;
  }

  async importDb(bytes: Uint8Array): Promise<number> {
    const result = await this.call<{ size: number }>(
      { kind: "import", bytes: bytes.slice().buffer },
      60_000,
    );
    return result.size;
  }

  async reset(): Promise<number> {
    const result = await this.call<{ size: number }>({ kind: "reset" }, 60_000);
    this.boot = Promise.resolve({ size: result.size, foreignKeys: 1, version: "reset" });
    return result.size;
  }

  async ping(): Promise<boolean> {
    const result = await this.call<{ pong: boolean; ready: boolean }>({ kind: "ping" });
    return result.ready;
  }

  async close(): Promise<void> {
    if (!this.worker) return;
    try {
      await this.call({ kind: "close" });
    } finally {
      this.worker.terminate();
      this.worker = null;
      this.boot = null;
    }
  }
}

export const sqlite = new SqliteClient();
