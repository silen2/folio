import { formatJsonWithDetectedIndent } from "./jsonTools";
import {
  detectJsonDialectCore,
  type JsonDialect,
  parseJsonLossless,
  stringifyJsonLossless,
  stripJsoncCommentsAndTrailingCommas,
} from "./jsonShared";

export { stripJsoncCommentsAndTrailingCommas };
export type { JsonDialect };

export interface JsonlLineError {
  line: number;
  message: string;
  preview: string;
}

export type FlexibleJsonParseResult =
  | {
      ok: true;
      dialect: JsonDialect;
      data: unknown;
      lineCount?: number;
      invalidLines?: JsonlLineError[];
    }
  | {
      ok: false;
      dialect: JsonDialect;
      error: string;
      invalidLines?: JsonlLineError[];
    };

// stripJsoncCommentsAndTrailingCommas is re-exported from ./jsonShared above.

export function parseJsonlDocument(text: string): {
  records: unknown[];
  lineCount: number;
  invalidLines: JsonlLineError[];
} {
  const lines = text.split(/\r?\n/);
  const records: unknown[] = [];
  const invalidLines: JsonlLineError[] = [];
  let nonEmptyCount = 0;

  for (let idx = 0; idx < lines.length; idx += 1) {
    const trimmed = lines[idx].trim();
    if (!trimmed) continue;
    nonEmptyCount += 1;
    try {
      records.push(parseJsonLossless(trimmed));
    } catch (err) {
      invalidLines.push({
        line: idx + 1,
        message: err instanceof Error ? err.message : String(err),
        preview: trimmed.length > 80 ? `${trimmed.slice(0, 80)}…` : trimmed,
      });
    }
  }

  return { records, lineCount: nonEmptyCount, invalidLines };
}

export function detectJsonDialect(filePath?: string, text?: string): JsonDialect {
  return detectJsonDialectCore(filePath, text);
}

export function parseJsonFlexible(text: string, filePath?: string): FlexibleJsonParseResult {
  const dialect = detectJsonDialect(filePath, text);
  if (dialect === "jsonl") {
    const { records, lineCount, invalidLines } = parseJsonlDocument(text);
    if (records.length === 0 && invalidLines.length > 0) {
      return {
        ok: false,
        dialect: "jsonl",
        error: `Line ${invalidLines[0].line}: ${invalidLines[0].message}`,
        invalidLines,
      };
    }
    return {
      ok: true,
      dialect: "jsonl",
      data: records,
      lineCount,
      invalidLines,
    };
  }

  if (dialect === "jsonc") {
    try {
      const stripped = stripJsoncCommentsAndTrailingCommas(text);
      return {
        ok: true,
        dialect: "jsonc",
        data: parseJsonLossless(stripped),
      };
    } catch (err) {
      return {
        ok: false,
        dialect: "jsonc",
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  try {
    return {
      ok: true,
      dialect: "json",
      data: parseJsonLossless(text),
    };
  } catch (err) {
    return {
      ok: false,
      dialect: "json",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function serializeJsonlDocument(records: readonly unknown[], eol = "\n"): string {
  return records.map((item) => stringifyJsonLossless(item)).join(eol);
}

export function serializeJsonFlexible(
  originalText: string,
  nextData: unknown,
  dialect: JsonDialect,
): string {
  if (dialect === "jsonl" && Array.isArray(nextData)) {
    const eol = originalText.includes("\r\n") ? "\r\n" : "\n";
    const trailingEol = /\r?\n$/.test(originalText) ? eol : "";
    return `${serializeJsonlDocument(nextData, eol)}${trailingEol}`;
  }
  return formatJsonWithDetectedIndent(originalText, nextData);
}
