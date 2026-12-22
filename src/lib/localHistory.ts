import { isSameOrDescendantPath, normalizePathKey, rewriteMovedPath } from "./paths";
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
const MAX_MEMORY_FALLBACK_FILES = 25;
const MAX_GLOBAL_IDB_SNAPSHOTS = 400;

// In-memory fallback for environments without IndexedDB (jsdom tests / restricted webviews)
const memoryStore = new Map<string, LocalHistoryEntry[]>();

function setMemoryStoreCapped(fileKey: string, entries: LocalHistoryEntry[]): void {
  if (memoryStore.has(fileKey)) {
    memoryStore.delete(fileKey);
  }
  memoryStore.set(fileKey, entries.slice(0, MAX_SNAPSHOTS_PER_FILE));
  while (memoryStore.size > MAX_MEMORY_FALLBACK_FILES) {
    const oldestKey = memoryStore.keys().next().value;
    if (oldestKey === undefined) break;
    memoryStore.delete(oldestKey);
  }
}

function hasIndexedDb(): boolean {
  try {
    return typeof indexedDB !== "undefined" && indexedDB !== null;
  } catch {
    return false;
  }
}

// Cached single IndexedDB connection so repeated snapshots never leak open IDB handles
let cachedDbPromise: Promise<IDBDatabase> | null = null;

function invalidateHistoryDb(db?: IDBDatabase): void {
  cachedDbPromise = null;
  if (db) {
    try {
      db.close();
    } catch {
      // ignore close errors on already-closed handles
    }
  }
}

function openHistoryDb(): Promise<IDBDatabase> {
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(DB_NAME, 2);
    } catch (err) {
      cachedDbPromise = null;
      reject(err);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      const store = db.objectStoreNames.contains(STORE_NAME)
        ? req.transaction?.objectStore(STORE_NAME)
        : db.createObjectStore(STORE_NAME, { keyPath: "id" });
      if (store) {
        if (!store.indexNames.contains("by_file")) {
          store.createIndex("by_file", "fileKey", { unique: false });
        }
        if (!store.indexNames.contains("by_created")) {
          store.createIndex("by_created", "createdAt", { unique: false });
        }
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
  let tx: IDBTransaction;
  try {
    tx = db.transaction(STORE_NAME, "readonly");
  } catch (err) {
    invalidateHistoryDb(db);
    throw err;
  }
  return new Promise((resolve, reject) => {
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
    let db: IDBDatabase | undefined;
    try {
      db = await openHistoryDb();
      // Perform dedup, insert, per-file cap, and global cap atomically in a single readwrite transaction
      const outcome = await new Promise<{
        saved: LocalHistoryEntry;
        droppedIds: string[];
      }>((resolve, reject) => {
        let tx: IDBTransaction;
        try {
          tx = db!.transaction(STORE_NAME, "readwrite");
        } catch (err) {
          invalidateHistoryDb(db);
          reject(err);
          return;
        }
        const store = tx.objectStore(STORE_NAME);
        const byFileReq = store.index("by_file").getAll(fileKey);
        let resultEntry: LocalHistoryEntry = entry;
        const droppedIds: string[] = [];

        byFileReq.onsuccess = () => {
          const rows = ((byFileReq.result as LocalHistoryEntry[] | undefined) ?? []).sort(
            compareSnapshotsDesc,
          );
          if (rows.length > 0 && rows[0].content === content) {
            resultEntry = rows[0];
            return;
          }
          store.put(entry);
          const perFileOverflow = rows.slice(MAX_SNAPSHOTS_PER_FILE - 1);
          for (const stale of perFileOverflow) {
            store.delete(stale.id);
            droppedIds.push(stale.id);
          }

          // Enforce global cross-file snapshot budget via count() + by_created key cursor
          // so we never deserialize all snapshot bodies into RAM on every save.
          const countReq = store.count();
          countReq.onsuccess = () => {
            const totalCount = countReq.result ?? 0;
            let overflow = totalCount - MAX_GLOBAL_IDB_SNAPSHOTS;
            if (overflow <= 0) return;
            const keyCursorReq = store.indexNames.contains("by_created")
              ? store.index("by_created").openKeyCursor(null, "next")
              : store.openKeyCursor(null, "next");
            keyCursorReq.onsuccess = () => {
              const cursor = keyCursorReq.result;
              if (!cursor || overflow <= 0) return;
              const pk = String(cursor.primaryKey);
              if (pk !== entry.id) {
                store.delete(cursor.primaryKey);
                droppedIds.push(pk);
                overflow -= 1;
              }
              cursor.continue();
            };
          };
        };
        byFileReq.onerror = () => reject(byFileReq.error ?? new Error("Failed to read snapshots"));
        tx.oncomplete = () => resolve({ saved: resultEntry, droppedIds });
        tx.onerror = () => reject(tx.error ?? new Error("Failed to store snapshot"));
        tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write transaction aborted"));
      });
      if (outcome.droppedIds.length > 0 && memoryStore.has(fileKey)) {
        const dropIds = new Set(outcome.droppedIds);
        const kept = (memoryStore.get(fileKey) ?? []).filter((item) => !dropIds.has(item.id));
        if (kept.length === 0) memoryStore.delete(fileKey);
        else setMemoryStoreCapped(fileKey, kept);
      }
      return outcome.saved;
    } catch {
      // Fall back cleanly to memory (merged on subsequent listLocalSnapshots reads)
    }
  }

  // Only keep unsaved-to-IDB entries in memoryStore; listLocalSnapshots merges IDB + memory rows
  const prevMem = memoryStore.get(fileKey) ?? [];
  if (prevMem.length > 0 && prevMem[0].content === content) {
    return prevMem[0];
  }
  setMemoryStoreCapped(fileKey, [entry, ...prevMem]);
  return entry;
}

export async function migrateLocalHistoryPaths(
  oldPath: string,
  newPath: string,
  isDir: boolean,
): Promise<void> {
  // Migrate in-memory store entries
  const updates: Array<{ oldKey: string; newKey: string; entries: LocalHistoryEntry[] }> = [];
  for (const [key, list] of memoryStore.entries()) {
    const samplePath = list[0]?.filePath ?? key;
    if (!isSameOrDescendantPath(oldPath, samplePath, isDir)) continue;
    const migrated = list.map((item) => {
      const nextFilePath = rewriteMovedPath(item.filePath, oldPath, newPath, isDir);
      return { ...item, filePath: nextFilePath, fileKey: normalizePathKey(nextFilePath) };
    });
    const newKey = migrated[0]?.fileKey;
    if (newKey) updates.push({ oldKey: key, newKey, entries: migrated });
  }
  for (const u of updates) {
    memoryStore.delete(u.oldKey);
    const merged = mergeSnapshots(u.entries, memoryStore.get(u.newKey) ?? []);
    setMemoryStoreCapped(u.newKey, merged);
  }

  if (!hasIndexedDb()) return;
  try {
    const db = await openHistoryDb();
    await new Promise<void>((resolve, reject) => {
      let tx: IDBTransaction;
      try {
        tx = db.transaction(STORE_NAME, "readwrite");
      } catch (err) {
        invalidateHistoryDb(db);
        reject(err);
        return;
      }
      const store = tx.objectStore(STORE_NAME);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        const item = cursor.value as LocalHistoryEntry;
        if (isSameOrDescendantPath(oldPath, item.filePath, isDir)) {
          const nextFilePath = rewriteMovedPath(item.filePath, oldPath, newPath, isDir);
          cursor.update({ ...item, filePath: nextFilePath, fileKey: normalizePathKey(nextFilePath) });
        }
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to migrate snapshots"));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB migrate transaction aborted"));
    });
  } catch {
    // Ignore IDB errors; memory fallback already migrated
  }
}

export async function deleteLocalHistoryPaths(targetPath: string, isDir: boolean): Promise<void> {
  for (const [key, list] of [...memoryStore.entries()]) {
    const samplePath = list[0]?.filePath ?? key;
    if (isSameOrDescendantPath(targetPath, samplePath, isDir)) {
      memoryStore.delete(key);
    }
  }
  if (!hasIndexedDb()) return;
  try {
    const db = await openHistoryDb();
    await new Promise<void>((resolve, reject) => {
      let tx: IDBTransaction;
      try {
        tx = db.transaction(STORE_NAME, "readwrite");
      } catch (err) {
        invalidateHistoryDb(db);
        reject(err);
        return;
      }
      const store = tx.objectStore(STORE_NAME);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        const item = cursor.value as LocalHistoryEntry;
        if (isSameOrDescendantPath(targetPath, item.filePath, isDir)) {
          cursor.delete();
        }
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to prune snapshots"));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB prune transaction aborted"));
    });
  } catch {
    // Ignore IDB errors
  }
}

export async function deleteLocalSnapshot(filePath: string, snapshotId: string): Promise<void> {
  const fileKey = normalizePathKey(filePath);
  const memList = memoryStore.get(fileKey);
  if (memList) {
    const filtered = memList.filter((item) => item.id !== snapshotId);
    if (filtered.length > 0) setMemoryStoreCapped(fileKey, filtered);
    else memoryStore.delete(fileKey);
  }
  if (hasIndexedDb()) {
    try {
      const db = await openHistoryDb();
      await new Promise<void>((resolve, reject) => {
        let tx: IDBTransaction;
        try {
          tx = db.transaction(STORE_NAME, "readwrite");
        } catch (err) {
          invalidateHistoryDb(db);
          reject(err);
          return;
        }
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
        let tx: IDBTransaction;
        try {
          tx = db.transaction(STORE_NAME, "readwrite");
        } catch (err) {
          invalidateHistoryDb(db);
          reject(err);
          return;
        }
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
