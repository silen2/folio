import type { CsvTable, Locale } from "../types/workspace";
import { parseCsvTable } from "./csv";

export const CSV_WORKER_THRESHOLD_BYTES = 200 * 1024; // 200 KB

let workerInstance: Worker | null = null;
let workerFailed = false;
let reqSeq = 0;

function getCsvWorker(): Worker | null {
  if (workerFailed || typeof Worker === "undefined") return null;
  if (workerInstance) return workerInstance;
  try {
    workerInstance = new Worker(new URL("../workers/csvWorker.ts", import.meta.url), {
      type: "module",
    });
    return workerInstance;
  } catch {
    workerFailed = true;
    return null;
  }
}

export async function parseCsvTableAsync(
  content: string,
  hasHeader = true,
  locale: Locale = "zh-CN",
  delimiterOverride?: string,
): Promise<CsvTable> {
  if (content.length < CSV_WORKER_THRESHOLD_BYTES) {
    return parseCsvTable(content, hasHeader, locale, delimiterOverride);
  }
  const worker = getCsvWorker();
  if (!worker) {
    return parseCsvTable(content, hasHeader, locale, delimiterOverride);
  }

  const id = ++reqSeq;
  return new Promise<CsvTable>((resolve) => {
    const handleMessage = (
      event: MessageEvent<{ id: number; ok: boolean; table?: CsvTable; error?: string }>,
    ) => {
      if (event.data?.id !== id) return;
      cleanup();
      if (event.data.ok && event.data.table) {
        resolve(event.data.table);
      } else {
        resolve(parseCsvTable(content, hasHeader, locale, delimiterOverride));
      }
    };
    const handleError = () => {
      cleanup();
      workerFailed = true;
      try {
        worker.terminate();
      } catch {
        // ignore termination error
      }
      if (workerInstance === worker) {
        workerInstance = null;
      }
      resolve(parseCsvTable(content, hasHeader, locale, delimiterOverride));
    };
    const cleanup = () => {
      worker.removeEventListener("message", handleMessage);
      worker.removeEventListener("error", handleError);
    };

    worker.addEventListener("message", handleMessage);
    worker.addEventListener("error", handleError);
    worker.postMessage({
      id,
      content,
      hasHeader,
      locale,
      delimiterOverride,
    });
  });
}
