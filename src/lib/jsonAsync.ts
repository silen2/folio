import { parseJsonFlexible } from "./jsonFormats";

type ParsedJsonFlexible = ReturnType<typeof parseJsonFlexible>;

const JSON_WORKER_THRESHOLD = 400 * 1024;

let jsonWorkerInstance: Worker | null = null;
let jsonWorkerFailed = false;
let nextRequestId = 1;

const pendingRequests = new Map<
  number,
  {
    resolve: (result: ParsedJsonFlexible) => void;
    reject: (reason: unknown) => void;
  }
>();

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
      pendingRequests.delete(id);
      if (ok && parsed) entry.resolve(parsed);
      else entry.reject(new Error(error ?? "Worker JSON parse error"));
    };
    const rejectAllAndDisable = (err: unknown) => {
      jsonWorkerFailed = true;
      worker.terminate();
      jsonWorkerInstance = null;
      for (const [, entry] of pendingRequests) {
        entry.reject(err);
      }
      pendingRequests.clear();
    };
    worker.onerror = rejectAllAndDisable;
    worker.onmessageerror = rejectAllAndDisable;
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
    pendingRequests.set(id, { resolve, reject });
    try {
      worker.postMessage({ id, text, filePath });
    } catch (err) {
      pendingRequests.delete(id);
      reject(err);
    }
  }).catch(() => parseJsonFlexible(text, filePath));
}
