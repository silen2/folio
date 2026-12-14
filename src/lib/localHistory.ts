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
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(DB_NAME, 1);
    } catch (err) {
      cachedDbPromise = null;
      reject(err);
      return;
    }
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
    req.onblocked = () => {
      cachedDbPromise = null;
      reject(new Error("IndexedDB open blocked"));
    };
  });
  return cachedDbPromise;
}

let snapshotSeq = 0;

function compareSnapshotsDesc(a: LocalHistoryEntry, b: LocalHistoryEntry): number {
  if (b.createdAt !== a.createdAt) return b.createdAt - a.createdAt;
  return b.id.localeCompare(a.id);
}

async function listFromIdb(fileKey: string): Promise<LocalHistoryEntry[]> {
  const db = await openHistoryDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const index = tx.objectStore(STORE_NAME).index("by_file");
    const req = index.getAll(fileKey);
    req.onsuccess = () => {
      const rows = (req.result as LocalHistoryEntry[] | undefined) ?? [];
      rows.sort(compareSnapshotsDesc);
      resolve(rows);
    };
    req.onerror = () => reject(req.error ?? new Error("Failed to read snapshots"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB read transaction aborted"));
  });
}

function mergeSnapshots(
  primary: LocalHistoryEntry[],
  fallback: LocalHistoryEntry[],
): LocalHistoryEntry[] {
  if (fallback.length === 0) return primary;
  if (primary.length === 0) {
    return [...fallback].sort(compareSnapshotsDesc);
  }
  const byId = new Map<string, LocalHistoryEntry>();
  for (const item of primary) byId.set(item.id, item);
  for (const item of fallback) {
    if (!byId.has(item.id)) byId.set(item.id, item);
  }
  return [...byId.values()]
    .sort(compareSnapshotsDesc)
    .slice(0, MAX_SNAPSHOTS_PER_FILE);
}

export async function listLocalSnapshots(filePath: string): Promise<LocalHistoryEntry[]> {
  const fileKey = normalizePathKey(filePath);
  if (!fileKey) return [];
  const memRows = memoryStore.get(fileKey) ?? [];
  if (hasIndexedDb()) {
    try {
      const idbRows = await listFromIdb(fileKey);
      return mergeSnapshots(idbRows, memRows);
    } catch {
      // Fall back cleanly to in-memory store
    }
  }
  return [...memRows].sort(compareSnapshotsDesc);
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

  const now = Date.now();
  snapshotSeq = (snapshotSeq + 1) % 1_000_000;
  const seqPad = String(snapshotSeq).padStart(6, "0");
  const entry: LocalHistoryEntry = {
    id: `${now}-${seqPad}-${Math.random().toString(36).slice(2, 8)}`,
    fileKey,
    filePath,
    createdAt: now,
    reason,
    byteSize,
    content,
  };

  if (hasIndexedDb()) {
    try {
      const db = await openHistoryDb();
      const overflow = existing.slice(MAX_SNAPSHOTS_PER_FILE - 1);
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const store = tx.objectStore(STORE_NAME);
        store.put(entry);
        for (const stale of overflow) {
          store.delete(stale.id);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("Failed to store snapshot"));
        tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write transaction aborted"));
      });
      // Also evict any stale entries from the fallback memoryStore so they cannot leak indefinitely
      if (overflow.length > 0 && memoryStore.has(fileKey)) {
        const dropIds = new Set(overflow.map((item) => item.id));
        const kept = (memoryStore.get(fileKey) ?? []).filter((item) => !dropIds.has(item.id));
        if (kept.length === 0) memoryStore.delete(fileKey);
        else memoryStore.set(fileKey, kept);
      }
      return entry;
    } catch {
      // Fall back cleanly to memory (merged on subsequent listLocalSnapshots reads)
    }
  }

  const next = [entry, ...existing].slice(0, MAX_SNAPSHOTS_PER_FILE);
  memoryStore.set(fileKey, next);
  return entry;
}

export async function deleteLocalSnapshot(filePath: string, snapshotId: string): Promise<void> {
  const fileKey = normalizePathKey(filePath);
  const memList = memoryStore.get(fileKey);
  if (memList) {
    const filtered = memList.filter((item) => item.id !== snapshotId);
    if (filtered.length > 0) memoryStore.set(fileKey, filtered);
    else memoryStore.delete(fileKey);
  }
  if (hasIndexedDb()) {
    try {
      const db = await openHistoryDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(snapshotId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("Failed to delete snapshot"));
        tx.onabort = () => reject(tx.error ?? new Error("IndexedDB delete transaction aborted"));
      });
    } catch {
      // Memory fallback already updated above
    }
  }
}

export async function clearLocalSnapshots(filePath: string): Promise<void> {
  const fileKey = normalizePathKey(filePath);
  memoryStore.delete(fileKey);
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
        tx.onabort = () => reject(tx.error ?? new Error("IndexedDB clear transaction aborted"));
      });
    } catch {
      // Memory fallback already cleared above
    }
  }
}

export function __resetMemoryLocalHistoryForTests(): void {
  memoryStore.clear();
}
