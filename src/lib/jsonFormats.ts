import { isJsoncPath, isJsonlPath } from "./paths";
import { formatJsonWithDetectedIndent } from "./jsonTools";
import {
  hasJsoncCommentOutsideString,
  isKnownJsoncFilePath,
  parseJsonLossless,
  stringifyJsonLossless,
  stripJsoncCommentsAndTrailingCommas,
} from "./jsonShared";

export { stripJsoncCommentsAndTrailingCommas };

export type JsonDialect = "json" | "jsonl" | "jsonc";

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
  if (filePath && isJsonlPath(filePath)) return "jsonl";
  if (filePath && (isJsoncPath(filePath) || isKnownJsoncFilePath(filePath))) return "jsonc";
  if (!text || !text.trim()) return "json";

  try {
    JSON.parse(text);
    return "json";
  } catch {
    // Only fall back to JSONC when actual comments exist outside strings (aligned with diagnoseJsonSyntax & isValidJson)
    if (hasJsoncCommentOutsideString(text)) {
      try {
        JSON.parse(stripJsoncCommentsAndTrailingCommas(text));
        return "jsonc";
      } catch {
        // Continue to JSONL check
      }
    }
    // Check if 2+ lines parse individually as JSON records (excluding wrapped broken JSON arrays/objects)
    const nonEmpty = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (nonEmpty.length >= 2) {
      const firstLine = nonEmpty[0];
      const lastLine = nonEmpty[nonEmpty.length - 1];
      const looksLikeWrappedContainer =
        (firstLine === "[" && lastLine === "]") || (firstLine === "{" && lastLine === "}");
      if (!looksLikeWrappedContainer) {
        let firstLineValid = false;
        let validCount = 0;
        const sampleLimit = Math.min(nonEmpty.length, 10);
        for (let i = 0; i < sampleLimit; i += 1) {
          try {
            const val = JSON.parse(nonEmpty[i]);
            if (val !== undefined) {
              if (i === 0) firstLineValid = true;
              validCount += 1;
            }
          } catch {
            // ignore
          }
        }
        if (firstLineValid && validCount >= Math.max(2, Math.ceil(sampleLimit * 0.7))) {
          return "jsonl";
        }
      }
    }
  }
  return "json";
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
