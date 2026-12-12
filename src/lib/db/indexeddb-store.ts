import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { BackupMeta, SnapshotMeta, StoredBackup, StoredSnapshot, UndoEntry, WorkspaceMeta } from "@/types/studio";

interface BackendStudioDB extends DBSchema {
  meta: {
    key: string;
    value: WorkspaceMeta | Uint8Array | { seededAt: string; version: number };
  };
  snapshots: {
    key: string;
    value: StoredSnapshot;
    indexes: { "by-created": string };
  };
  backups: {
    key: string;
    value: StoredBackup;
    indexes: { "by-created": string };
  };
  history: {
    key: string;
    value: UndoEntry[];
  };
}

const DB_NAME = "backend-studio";
const DB_VERSION = 3;

let database: Promise<IDBPDatabase<BackendStudioDB>> | null = null;

function getDatabase(): Promise<IDBPDatabase<BackendStudioDB>> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is not available in this environment."));
  }
  if (!database) {
    database = openDB<BackendStudioDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
        if (!db.objectStoreNames.contains("snapshots")) {
          const store = db.createObjectStore("snapshots", { keyPath: "id" });
          store.createIndex("by-created", "createdAt");
        }
        if (!db.objectStoreNames.contains("backups")) {
          const store = db.createObjectStore("backups", { keyPath: "id" });
          store.createIndex("by-created", "at");
        }
        if (!db.objectStoreNames.contains("history")) {
          db.createObjectStore("history");
        }
      },
    });
  }
  return database;
}

export async function loadWorkspaceMeta(): Promise<WorkspaceMeta | null> {
  const db = await getDatabase();
  const value = await db.get("meta", "workspace");
  if (!value || value instanceof Uint8Array) return null;
  if (!("tables" in value) || !("routes" in value)) return null;
  return value as WorkspaceMeta;
}

export async function saveWorkspaceMeta(meta: WorkspaceMeta): Promise<void> {
  const db = await getDatabase();
  await db.put("meta", meta, "workspace");
}

export async function loadDatabaseBytes(): Promise<Uint8Array | null> {
  const db = await getDatabase();
  const value = await db.get("meta", "database");
  if (!value) return null;
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return null;
}

export async function saveDatabaseBytes(bytes: Uint8Array): Promise<void> {
  const db = await getDatabase();
  await db.put("meta", bytes, "database");
}

export async function markSeeded(): Promise<void> {
  const db = await getDatabase();
  await db.put("meta", { seededAt: new Date().toISOString(), version: 1 }, "seed");
}

export async function listSnapshots(): Promise<SnapshotMeta[]> {
  const db = await getDatabase();
  const all = await db.getAll("snapshots");
  return all
    .map(({ bytes: _bytes, workspace: _workspace, ...meta }) => meta)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export async function saveSnapshot(snapshot: StoredSnapshot): Promise<void> {
  const db = await getDatabase();
  await db.put("snapshots", snapshot);
}

export async function getSnapshot(id: string): Promise<StoredSnapshot | null> {
  const db = await getDatabase();
  return (await db.get("snapshots", id)) ?? null;
}

export async function deleteSnapshot(id: string): Promise<void> {
  const db = await getDatabase();
  await db.delete("snapshots", id);
}

export async function listBackups(): Promise<BackupMeta[]> {
  const db = await getDatabase();
  const all = await db.getAll("backups");
  return all
    .map(({ bytes: _bytes, workspace: _workspace, ...meta }) => meta)
    .sort((a, b) => (a.at < b.at ? 1 : -1));
}

export async function saveBackup(backup: StoredBackup): Promise<void> {
  const db = await getDatabase();
  await db.put("backups", backup);
}

export async function getBackup(id: string): Promise<StoredBackup | null> {
  const db = await getDatabase();
  return (await db.get("backups", id)) ?? null;
}

export async function deleteBackup(id: string): Promise<void> {
  const db = await getDatabase();
  await db.delete("backups", id);
}

export async function clearBackups(): Promise<void> {
  const db = await getDatabase();
  await db.clear("backups");
}

export async function loadHistory(): Promise<{ undo: UndoEntry[]; redo: UndoEntry[] }> {
  const db = await getDatabase();
  const [undo, redo] = await Promise.all([db.get("history", "undo"), db.get("history", "redo")]);
  return { undo: undo ?? [], redo: redo ?? [] };
}

export async function saveHistory(undo: UndoEntry[], redo: UndoEntry[]): Promise<void> {
  const db = await getDatabase();
  await db.put("history", undo, "undo");
  await db.put("history", redo, "redo");
}

export async function clearWorkspace(): Promise<void> {
  const db = await getDatabase();
  await db.clear("meta");
  await db.clear("snapshots");
  // Backups intentionally survive a workspace reset: they are the safety net
  // taken right before it. Only an explicit clearBackups() removes them.
}

export async function destroyWorkspace(): Promise<void> {
  if (database) {
    const resolved = await database;
    resolved.close();
    database = null;
  }
  await deleteDB(DB_NAME);
}
