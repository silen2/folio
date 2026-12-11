import { parseJsonFlexible } from "../lib/jsonFormats";

interface ParseJsonWorkerRequest {
  id: number;
  text: string;
  filePath?: string;
}

self.onmessage = (event: MessageEvent<ParseJsonWorkerRequest>) => {
  const { id, text, filePath } = event.data;
  try {
    const parsed = parseJsonFlexible(text, filePath);
    self.postMessage({ id, ok: true, parsed });
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
