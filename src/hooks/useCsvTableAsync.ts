import { useEffect, useMemo, useRef, useState } from "react";
import type { CsvTable, CsvViewMode, Locale } from "../types/workspace";
import { parseCsvTable } from "../lib/csv";
import {
  CSV_WORKER_THRESHOLD_BYTES,
  CsvWorkerTimeoutError,
  parseCsvTableAsync,
} from "../lib/csvAsync";

/**
 * Fast FNV-1a content fingerprint over the entire string (or strided samples for huge files)
 * so same-length edits in the middle of a large CSV ALWAYS invalidate the cache.
 */
function fastContentHash(text: string): number {
  let hash = 0x811c9dc5;
  const len = text.length;
  const step = len > 65536 ? Math.floor(len / 4096) : 1;
  for (let i = 0; i < len; i += step) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  // Always mix tail bytes for small edits near EOF
  const tailStart = Math.max(0, len - 64);
  for (let i = tailStart; i < len; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Single-slot optimistic cache populated by CsvEditor when mutating a large (>= 200 KB) table.
 * Eliminates the race window where rapid consecutive edits would otherwise clone a stale
 * Worker snapshot before the async re-parse completes.
 */
let optimisticCsvCache: {
  content: string;
  csvHasHeader: boolean;
  delimiterKey: string;
  locale: Locale;
  table: CsvTable;
} | null = null;

export function registerOptimisticCsvTable(
  content: string,
  table: CsvTable,
  options?: { csvHasHeader?: boolean; delimiterOverride?: string; locale?: Locale },
): void {
  optimisticCsvCache = {
    content,
    csvHasHeader: options?.csvHasHeader ?? true,
    delimiterKey: csvDelimiterKey(options?.delimiterOverride),
    locale: options?.locale ?? "zh-CN",
    table,
  };
}

/**
 * Parses CSV synchronously for small files (< 200 KB) and via Web Worker for large files.
 * Keeps the last valid parsed table mounted for the SAME document/sheet while the Worker
 * re-parses an edit so CsvEditor NEVER unmounts or flashes PlainTextEditor on cell edits,
 * and avoids scheduling Worker jobs when in raw Text mode.
 */
export function useCsvTableAsync(options: {
  isCsv: boolean;
  csvViewMode: CsvViewMode;
  docIdentity: string;
  content: string;
  csvHasHeader: boolean;
  locale: Locale;
  delimiterOverride?: string;
}): CsvTable | undefined {
  const {
    isCsv,
    csvViewMode,
    docIdentity,
    content,
    csvHasHeader,
    locale,
    delimiterOverride,
  } = options;

  const isLargeCsvForWorker = isCsv && content.length >= CSV_WORKER_THRESHOLD_BYTES;
  const shouldParseWorker = isLargeCsvForWorker && csvViewMode === "table";
  const currentDelimiterKey = csvDelimiterKey(delimiterOverride);

  const optimisticHit =
    isLargeCsvForWorker &&
    optimisticCsvCache &&
    optimisticCsvCache.content === content &&
    optimisticCsvCache.csvHasHeader === csvHasHeader &&
    optimisticCsvCache.delimiterKey === currentDelimiterKey &&
    optimisticCsvCache.locale === locale
      ? optimisticCsvCache.table
      : undefined;

  const syncCsvTable = useMemo<CsvTable | undefined>(
    () =>
      isCsv && !isLargeCsvForWorker
        ? parseCsvTable(content, csvHasHeader, locale, delimiterOverride)
        : undefined,
    [content, currentDelimiterKey, csvHasHeader, delimiterOverride, isCsv, isLargeCsvForWorker, locale],
  );

  const [workerCsvState, setWorkerCsvState] = useState<{
    docIdentity: string;
    key: string;
    sourceContent: string;
    table: CsvTable;
  } | null>(null);

  const workerCsvKey = useMemo(() => {
    if (!shouldParseWorker) return "";
    return `${docIdentity}::${csvHasHeader ? 1 : 0}::${currentDelimiterKey}::${locale}::${content.length}::${fastContentHash(content)}`;
  }, [content, csvHasHeader, currentDelimiterKey, docIdentity, locale, shouldParseWorker]);

  // Keep last resolved table for the active docIdentity so editing a >=200KB CSV doesn't unmount AG Grid
  const latestValidForDocRef = useRef<{
    docIdentity: string;
    sourceContent: string;
    csvHasHeader: boolean;
    delimiterKey: string;
    locale: Locale;
    table: CsvTable;
  } | null>(null);

  const textEditedDirtyRef = useRef(false);

  if (optimisticHit) {
    textEditedDirtyRef.current = false;
    latestValidForDocRef.current = {
      docIdentity,
      sourceContent: content,
      csvHasHeader,
      delimiterKey: currentDelimiterKey,
      locale,
      table: optimisticHit,
    };
  } else if (workerCsvState && workerCsvState.docIdentity === docIdentity && workerCsvState.key === workerCsvKey) {
    textEditedDirtyRef.current = false;
    latestValidForDocRef.current = {
      docIdentity,
      sourceContent: workerCsvState.sourceContent,
      csvHasHeader,
      delimiterKey: currentDelimiterKey,
      locale,
      table: workerCsvState.table,
    };
  } else if (latestValidForDocRef.current?.docIdentity !== docIdentity) {
    const prev = latestValidForDocRef.current;
    const prevFilePrefix = prev ? prev.docIdentity.split("::")[0] : "";
    const currFilePrefix = docIdentity.split("::")[0];
    // Preserve parsed table across an in-place `.xlsx` active-sheet rename (or identical-content duplicate)
    // so `CsvEditor` never unmounts and wipes `pendingRenamedSheetRef` / column widths / filters / undo stack.
    if (
      prev &&
      prevFilePrefix &&
      prevFilePrefix === currFilePrefix &&
      prev.sourceContent === content &&
      prev.csvHasHeader === csvHasHeader &&
      prev.delimiterKey === currentDelimiterKey &&
      prev.locale === locale
    ) {
      textEditedDirtyRef.current = false;
      latestValidForDocRef.current = {
        ...prev,
        docIdentity,
      };
    } else {
      textEditedDirtyRef.current = false;
      latestValidForDocRef.current = null;
    }
  }

  // Invalidate stale cached table immediately if content was edited in raw Text mode
  if (
    csvViewMode === "text" &&
    ((latestValidForDocRef.current && latestValidForDocRef.current.sourceContent !== content) ||
      (workerCsvState && workerCsvState.docIdentity === docIdentity && workerCsvState.sourceContent !== content))
  ) {
    textEditedDirtyRef.current = true;
    latestValidForDocRef.current = null;
  }

  useEffect(() => {
    if (!shouldParseWorker) {
      if (!isLargeCsvForWorker || textEditedDirtyRef.current) {
        setWorkerCsvState(null);
      }
      return;
    }
    if (optimisticHit) {
      setWorkerCsvState({
        docIdentity,
        key: workerCsvKey,
        sourceContent: content,
        table: optimisticHit,
      });
      return;
    }
    let cancelled = false;
    void parseCsvTableAsync(content, csvHasHeader, locale, delimiterOverride)
      .catch((err) => {
        // Never block the main UI thread with a synchronous full parse after a worker timeout!
        if (err instanceof CsvWorkerTimeoutError) {
          return {
            keys: [],
            headers: [],
            rows: [],
            delimiter: delimiterOverride || ",",
          } satisfies CsvTable;
        }
        return parseCsvTable(content, csvHasHeader, locale, delimiterOverride);
      })
      .then((parsed) => {
        if (!cancelled) {
          setWorkerCsvState({
            docIdentity,
            key: workerCsvKey,
            sourceContent: content,
            table: parsed,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    content,
    csvHasHeader,
    delimiterOverride,
    docIdentity,
    isLargeCsvForWorker,
    locale,
    optimisticHit,
    shouldParseWorker,
    workerCsvKey,
  ]);

  if (!isCsv) return undefined;
  if (!isLargeCsvForWorker) return syncCsvTable;
  if (optimisticHit) return optimisticHit;
  if (workerCsvState?.key === workerCsvKey) return workerCsvState.table;
  // Keep previous table mounted for the SAME document while worker finishes re-parsing an edit
  // (unless invalidated by raw Text mode edits so stale pre-text-edit rows never flash back)
  if (!textEditedDirtyRef.current && latestValidForDocRef.current?.docIdentity === docIdentity) {
    return latestValidForDocRef.current.table;
  }
  return undefined;
}

function csvDelimiterKey(delimiterOverride?: string): string {
  return delimiterOverride ?? "";
}
