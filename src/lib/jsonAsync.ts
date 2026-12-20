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

const pendingRequests = new Map<
  number,
  {
    resolve: (result: ParsedJsonFlexible) => void;
    reject: (reason: unknown) => void;
    timer: ReturnType<typeof setTimeout>;
  }
>();

function resetHungWorker(err: unknown, permanentFailure: boolean): void {
  if (permanentFailure) {
    jsonWorkerFailed = true;
  }
  if (jsonWorkerInstance) {
    try {
      jsonWorkerInstance.terminate();
    } catch {
      // Ignore termination errors
    }
    jsonWorkerInstance = null;
  }
  for (const [, entry] of pendingRequests) {
    clearTimeout(entry.timer);
    entry.reject(err);
  }
  pendingRequests.clear();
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
      if (!event.data) return;
      const { id, ok, parsed, error } = event.data;
      const entry = pendingRequests.get(id);
      if (!entry) return;
      clearTimeout(entry.timer);
      pendingRequests.delete(id);
      if (ok && parsed) entry.resolve(parsed);
      else entry.reject(new Error(error ?? "Worker JSON parse error"));
    };
    worker.onerror = (err) => resetHungWorker(err, true);
    worker.onmessageerror = (err) => resetHungWorker(err, true);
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
): Promise<ParsedJsonFlexible> {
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
      if (!pendingRequests.has(id)) return;
      // Terminate hung worker without permanently disabling future worker spawns
      resetHungWorker(new JsonWorkerTimeoutError(), false);
    }, JSON_WORKER_TIMEOUT_MS);
    pendingRequests.set(id, { resolve, reject, timer });
    try {
      worker.postMessage({ id, text, filePath });
    } catch (err) {
      clearTimeout(timer);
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
