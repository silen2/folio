import type { CsvTable, Locale } from "../types/workspace";
import { parseCsvTable } from "./csv";

export const CSV_WORKER_THRESHOLD_BYTES = 200 * 1024; // 200 KB
const CSV_WORKER_TIMEOUT_MS = 15_000;

let workerInstance: Worker | null = null;
let workerFailed = false;
let reqSeq = 0;

interface PendingCsvRequest {
  id: number;
  payload: {
    content: string;
    hasHeader: boolean;
    locale: Locale;
    delimiterOverride?: string;
  };
  resolve: (table: CsvTable) => void;
  reject: (reason: unknown) => void;
  fallback: () => CsvTable;
  timer: ReturnType<typeof setTimeout>;
}

const pendingRequests = new Map<number, PendingCsvRequest>();

function settleWithFallback(entry: PendingCsvRequest): void {
  clearTimeout(entry.timer);
  try {
    entry.resolve(entry.fallback());
  } catch (err) {
    entry.reject(err);
  }
}

function terminateCsvWorkerInstance(): void {
  const stale = workerInstance;
  workerInstance = null;
  if (!stale) return;
  stale.onmessage = null;
  stale.onerror = null;
  stale.onmessageerror = null;
  try {
    stale.terminate();
  } catch {
    // ignore termination error
  }
}

function resetHungCsvWorker(permanentFailure: boolean, reason?: Error): void {
  if (permanentFailure) {
    workerFailed = true;
  }
  terminateCsvWorkerInstance();
  const queued = [...pendingRequests.values()];
  pendingRequests.clear();
  for (const entry of queued) {
    clearTimeout(entry.timer);
    if (reason) {
      entry.reject(reason);
    } else {
      settleWithFallback(entry);
    }
  }
}

function recoverTimedOutCsvRequest(timedOutId: number): void {
  const timedOut = pendingRequests.get(timedOutId);
  if (!timedOut) return;
  pendingRequests.delete(timedOutId);
  clearTimeout(timedOut.timer);
  terminateCsvWorkerInstance();
  timedOut.reject(new CsvWorkerTimeoutError());

  // Re-dispatch any remaining queued requests on a fresh worker so one hung tab never blanks other tabs
  if (pendingRequests.size === 0) return;
  const freshWorker = getCsvWorker();
  const survivors = [...pendingRequests.values()];
  for (const entry of survivors) {
    clearTimeout(entry.timer);
    if (!freshWorker) {
      pendingRequests.delete(entry.id);
      settleWithFallback(entry);
      continue;
    }
    entry.timer = setTimeout(() => {
      recoverTimedOutCsvRequest(entry.id);
    }, CSV_WORKER_TIMEOUT_MS);
    try {
      freshWorker.postMessage({ id: entry.id, ...entry.payload });
    } catch {
      pendingRequests.delete(entry.id);
      settleWithFallback(entry);
    }
  }
}

function getCsvWorker(): Worker | null {
  if (workerFailed || typeof Worker === "undefined") return null;
  if (workerInstance) return workerInstance;
  try {
    const worker = new Worker(new URL("../workers/csvWorker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (
      event: MessageEvent<{ id: number; ok: boolean; table?: CsvTable; error?: string }>,
    ) => {
      if (workerInstance !== worker || !event.data) return;
      const { id, ok, table } = event.data;
      const entry = pendingRequests.get(id);
      if (!entry) return;
      clearTimeout(entry.timer);
      pendingRequests.delete(id);
      if (ok && table) {
        entry.resolve(table);
      } else {
        settleWithFallback(entry);
      }
    };
    const failAllAndDisable = () => {
      if (workerInstance !== worker) return;
      resetHungCsvWorker(true);
    };
    worker.onerror = failAllAndDisable;
    worker.onmessageerror = failAllAndDisable;
    workerInstance = worker;
    return worker;
  } catch {
    workerFailed = true;
    return null;
  }
}

export class CsvWorkerTimeoutError extends Error {
  constructor() {
    super("Worker CSV parse timed out");
    this.name = "CsvWorkerTimeoutError";
  }
}

export async function parseCsvTableAsync(
  content: string,
  hasHeader = true,
  locale: Locale = "zh-CN",
  delimiterOverride?: string,
): Promise<CsvTable> {
  const fallback = () => parseCsvTable(content, hasHeader, locale, delimiterOverride);
  if (content.length < CSV_WORKER_THRESHOLD_BYTES) {
    return fallback();
  }
  const worker = getCsvWorker();
  if (!worker) {
    return fallback();
  }

  const id = ++reqSeq;
  const payload = { content, hasHeader, locale, delimiterOverride };
  return new Promise<CsvTable>((resolve, reject) => {
    const timer = setTimeout(() => {
      recoverTimedOutCsvRequest(id);
    }, CSV_WORKER_TIMEOUT_MS);
    pendingRequests.set(id, { id, payload, resolve, reject, fallback, timer });
    try {
      worker.postMessage({ id, ...payload });
    } catch {
      const entry = pendingRequests.get(id);
      pendingRequests.delete(id);
      if (entry) {
        settleWithFallback(entry);
      }
    }
  });
}
