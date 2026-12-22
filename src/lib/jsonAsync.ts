import { detectJsonDialect, parseJsonFlexible } from "./jsonFormats";

type ParsedJsonFlexible = ReturnType<typeof parseJsonFlexible>;

const JSON_WORKER_THRESHOLD = 400 * 1024;
const JSON_WORKER_TIMEOUT_MS = 10_000;

class JsonWorkerTimeoutError extends Error {
  constructor() {
    super("Worker JSON parse timed out");
    this.name = "JsonWorkerTimeoutError";
  }
}

let jsonWorkerInstance: Worker | null = null;
let jsonWorkerFailed = false;
let nextRequestId = 1;

interface PendingWorkerRequest {
  text: string;
  filePath?: string;
  resolve: (result: ParsedJsonFlexible) => void;
  reject: (reason: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
  cleanupAbort?: () => void;
}

const pendingRequests = new Map<number, PendingWorkerRequest>();

function terminateWorkerInstance(): void {
  if (jsonWorkerInstance) {
    const oldWorker = jsonWorkerInstance;
    jsonWorkerInstance = null;
    oldWorker.onmessage = null;
    oldWorker.onerror = null;
    oldWorker.onmessageerror = null;
    try {
      oldWorker.terminate();
    } catch {
      // Ignore termination errors
    }
  }
}

function resetHungWorker(err: unknown, permanentFailure: boolean): void {
  if (permanentFailure) {
    jsonWorkerFailed = true;
  }
  terminateWorkerInstance();
  for (const [, entry] of pendingRequests) {
    clearTimeout(entry.timer);
    entry.cleanupAbort?.();
    entry.reject(err);
  }
  pendingRequests.clear();
}

function handleSingleRequestTimeout(timedOutId: number): void {
  const timedOut = pendingRequests.get(timedOutId);
  if (!timedOut) return;
  clearTimeout(timedOut.timer);
  timedOut.cleanupAbort?.();
  pendingRequests.delete(timedOutId);
  timedOut.reject(new JsonWorkerTimeoutError());

  // Terminate the hung worker and transparently replay any remaining live requests on a fresh worker
  terminateWorkerInstance();
  if (pendingRequests.size === 0) return;

  const freshWorker = getJsonWorker();
  const remaining = [...pendingRequests.entries()];
  for (const [reqId, entry] of remaining) {
    if (!pendingRequests.has(reqId)) continue;
    clearTimeout(entry.timer);
    if (!freshWorker) {
      entry.cleanupAbort?.();
      pendingRequests.delete(reqId);
      entry.reject(new Error("Worker unavailable after restart"));
      continue;
    }
    entry.timer = setTimeout(() => {
      handleSingleRequestTimeout(reqId);
    }, JSON_WORKER_TIMEOUT_MS);
    try {
      freshWorker.postMessage({ id: reqId, text: entry.text, filePath: entry.filePath });
    } catch (postErr) {
      clearTimeout(entry.timer);
      entry.cleanupAbort?.();
      pendingRequests.delete(reqId);
      entry.reject(postErr);
    }
  }
}

function getJsonWorker(): Worker | null {
  if (jsonWorkerFailed || typeof Worker === "undefined") return null;
  if (jsonWorkerInstance) return jsonWorkerInstance;
  try {
    const worker = new Worker(new URL("../workers/jsonWorker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (
      event: MessageEvent<{ id: number; ok: boolean; parsed?: ParsedJsonFlexible; error?: string }>,
    ) => {
      if (jsonWorkerInstance !== worker || !event.data) return;
      const { id, ok, parsed, error } = event.data;
      const entry = pendingRequests.get(id);
      if (!entry) return;
      clearTimeout(entry.timer);
      entry.cleanupAbort?.();
      pendingRequests.delete(id);
      if (ok && parsed) entry.resolve(parsed);
      else entry.reject(new Error(error ?? "Worker JSON parse error"));
    };
    worker.onerror = (err) => {
      if (jsonWorkerInstance !== worker) return;
      resetHungWorker(err, true);
    };
    worker.onmessageerror = (err) => {
      if (jsonWorkerInstance !== worker) return;
      resetHungWorker(err, true);
    };
    jsonWorkerInstance = worker;
    return worker;
  } catch {
    jsonWorkerFailed = true;
    return null;
  }
}

export async function parseJsonFlexibleAsync(
  text: string,
  filePath?: string,
  signal?: AbortSignal,
): Promise<ParsedJsonFlexible> {
  if (signal?.aborted) {
    return {
      ok: false,
      dialect: detectJsonDialect(filePath),
      error: "Aborted",
    };
  }
  if (text.length < JSON_WORKER_THRESHOLD) {
    return parseJsonFlexible(text, filePath);
  }
  const worker = getJsonWorker();
  if (!worker) {
    return parseJsonFlexible(text, filePath);
  }
  const id = nextRequestId++;
  return new Promise<ParsedJsonFlexible>((resolve, reject) => {
    const timer = setTimeout(() => {
      handleSingleRequestTimeout(id);
    }, JSON_WORKER_TIMEOUT_MS);

    let cleanupAbort: (() => void) | undefined;
    if (signal) {
      const onAbort = () => {
        const entry = pendingRequests.get(id);
        if (!entry) return;
        clearTimeout(entry.timer);
        pendingRequests.delete(id);
        resolve({
          ok: false,
          dialect: detectJsonDialect(filePath),
          error: "Aborted",
        });
      };
      signal.addEventListener("abort", onAbort, { once: true });
      cleanupAbort = () => signal.removeEventListener("abort", onAbort);
    }

    pendingRequests.set(id, { text, filePath, resolve, reject, timer, cleanupAbort });
    try {
      worker.postMessage({ id, text, filePath });
    } catch (err) {
      clearTimeout(timer);
      cleanupAbort?.();
      pendingRequests.delete(id);
      reject(err);
    }
  }).catch((err) => {
    // Never fall back to blocking the main UI thread on a worker timeout!
    if (err instanceof JsonWorkerTimeoutError) {
      return {
        ok: false,
        // Extension-only dialect check (no text arg -> never runs synchronous JSON.parse on UI thread)
        dialect: detectJsonDialect(filePath),
        error: err.message,
      };
    }
    return parseJsonFlexible(text, filePath);
  });
}
