import type { Locale } from "../types/workspace";
import { parseCsvTable } from "../lib/csv";

interface CsvWorkerRequest {
  id: number;
  content: string;
  hasHeader: boolean;
  locale: Locale;
  delimiterOverride?: string;
}

self.onmessage = (event: MessageEvent<CsvWorkerRequest>) => {
  const { id, content, hasHeader, locale, delimiterOverride } = event.data;
  try {
    const table = parseCsvTable(content, hasHeader, locale, delimiterOverride);
    self.postMessage({ id, ok: true, table });
  } catch (error) {
    self.postMessage({ id, ok: false, error: String(error) });
  }
};
