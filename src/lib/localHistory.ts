import { normalizePathKey } from "./paths";
import { estimateUtf8Bytes } from "./largeFile";

export type LocalSnapshotReason = "save" | "autosave" | "before-clean" | "before-reload" | "restore";

export interface LocalHistoryEntry {
  id: string;
  fileKey: string;
  filePath: string;
  createdAt: number;
  reason: LocalSnapshotReason;
  byteSize: number;
  content: string;
}

const DB_NAME = "folio_local_history_v1";
const STORE_NAME = "snapshots";
const MAX_SNAPSHOTS_PER_FILE = 20;
const MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024; // 2 MB cap per snapshot

// In-memory fallback for environments without IndexedDB (jsdom tests / restricted webviews)
const memoryStore = new Map<string, LocalHistoryEntry[]>();

function hasIndexedDb(): boolean {
  try {
    return typeof indexedDB !== "undefined" && indexedDB !== null;
  } catch {
    return false;
  }
}

// Cached single IndexedDB connection so repeated snapshots never leak open IDB handles
let cachedDbPromise: Promise<IDBDatabase> | null = null;

function openHistoryDb(): Promise<IDBDatabase> {
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("by_file", "fileKey", { unique: false });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        cachedDbPromise = null;
      };
      db.onclose = () => {
        cachedDbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      cachedDbPromise = null;
      reject(req.error ?? new Error("Failed to open IndexedDB"));
    };
  });
  return cachedDbPromise;
}

async function listFromIdb(fileKey: string): Promise<LocalHistoryEntry[]> {
  const db = await openHistoryDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const index = tx.objectStore(STORE_NAME).index("by_file");
    const req = index.getAll(fileKey);
    req.onsuccess = () => {
      const rows = (req.result as LocalHistoryEntry[] | undefined) ?? [];
      rows.sort((a, b) => b.createdAt - a.createdAt);
      resolve(rows);
    };
    req.onerror = () => reject(req.error ?? new Error("Failed to read snapshots"));
  });
}

export async function listLocalSnapshots(filePath: string): Promise<LocalHistoryEntry[]> {
  const fileKey = normalizePathKey(filePath);
  if (!fileKey) return [];
  if (hasIndexedDb()) {
    try {
      return await listFromIdb(fileKey);
    } catch {
      // Fall back cleanly to in-memory store
    }
  }
  return [...(memoryStore.get(fileKey) ?? [])].sort((a, b) => b.createdAt - a.createdAt);
}

export async function recordLocalSnapshot(
  filePath: string,
  content: string,
  reason: LocalSnapshotReason = "save",
): Promise<LocalHistoryEntry | null> {
  const fileKey = normalizePathKey(filePath);
  if (!fileKey) return null;
  const byteSize = estimateUtf8Bytes(content);
  if (byteSize > MAX_SNAPSHOT_BYTES) return null;

  const existing = await listLocalSnapshots(filePath);
  if (existing.length > 0 && existing[0].content === content) {
    return existing[0];
  }

  const entry: LocalHistoryEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    fileKey,
    filePath,
    createdAt: Date.now(),
    reason,
    byteSize,
    content,
  };

  if (hasIndexedDb()) {
    try {
      const db = await openHistoryDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const store = tx.objectStore(STORE_NAME);
        store.put(entry);
        const overflow = existing.slice(MAX_SNAPSHOTS_PER_FILE - 1);
        for (const stale of overflow) {
          store.delete(stale.id);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("Failed to store snapshot"));
      });
      return entry;
    } catch {
      // Fall back cleanly to memory
    }
  }

  const next = [entry, ...existing].slice(0, MAX_SNAPSHOTS_PER_FILE);
  memoryStore.set(fileKey, next);
  return entry;
}

export async function deleteLocalSnapshot(filePath: string, snapshotId: string): Promise<void> {
  const fileKey = normalizePathKey(filePath);
  if (hasIndexedDb()) {
    try {
      const db = await openHistoryDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(snapshotId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("Failed to delete snapshot"));
      });
      return;
    } catch {
      // Fallback
    }
  }
  const list = memoryStore.get(fileKey) ?? [];
  memoryStore.set(
    fileKey,
    list.filter((item) => item.id !== snapshotId),
  );
}

export async function clearLocalSnapshots(filePath: string): Promise<void> {
  const fileKey = normalizePathKey(filePath);
  if (hasIndexedDb()) {
    try {
      const existing = await listFromIdb(fileKey);
      const db = await openHistoryDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const store = tx.objectStore(STORE_NAME);
        for (const item of existing) store.delete(item.id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("Failed to clear snapshots"));
      });
      return;
    } catch {
      // Fallback
    }
  }
  memoryStore.delete(fileKey);
}

export function __resetMemoryLocalHistoryForTests(): void {
  memoryStore.clear();
}
