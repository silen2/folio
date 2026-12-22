import Papa from "papaparse";
import type { JsonTransform } from "../types/workspace";
import { tLib } from "./i18n";
import {
  minifyAndEscapeJson,
  repairDirtyJson,
  smartUnescapeJson,
  sortJsonKeysDeep,
} from "./jsonTools";
import {
  isPlainRecord,
  isValidJson,
  parseJsonLossless,
  stringifyJsonLossless,
  stripJsoncCommentsAndTrailingCommas,
  unwrapRawBigIntSentinel,
} from "./jsonShared";

export { isValidJson };
import {
  detectJsonDialect,
  parseJsonFlexible,
  parseJsonlDocument,
  serializeJsonlDocument,
} from "./jsonFormats";

export function transformJson(content: string, action: JsonTransform, filePath?: string): string {
  const dialect = detectJsonDialect(filePath, content);
  if (action === "validate") {
    if (dialect === "jsonl") {
      const parsed = parseJsonlDocument(content);
      if (parsed.invalidLines.length > 0) {
        const first = parsed.invalidLines[0];
        throw new Error(`Line ${first.line}: ${first.message}`);
      }
      return content;
    }
    const source = dialect === "jsonc" ? stripJsoncCommentsAndTrailingCommas(content) : content;
    JSON.parse(source);
    return content;
  }
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const trailingEol = /\r?\n$/.test(content) ? eol : "";
  const applyLineEnding = (formatted: string): string => {
    const normalized = eol === "\r\n" ? formatted.replace(/\r?\n/g, "\r\n") : formatted;
    return `${normalized}${trailingEol}`;
  };

  if (action === "format") {
    if (dialect === "jsonl") {
      const parsed = parseJsonlDocument(content);
      if (parsed.invalidLines.length > 0) {
        const first = parsed.invalidLines[0];
        throw new Error(`Line ${first.line}: ${first.message}`);
      }
      return `${serializeJsonlDocument(parsed.records, eol)}${trailingEol}`;
    }
    const source = dialect === "jsonc" ? stripJsoncCommentsAndTrailingCommas(content) : content;
    return applyLineEnding(stringifyJsonLossless(parseJsonLossless(source), 2));
  }
  if (action === "minify") {
    if (dialect === "jsonl") {
      const parsed = parseJsonlDocument(content);
      if (parsed.invalidLines.length > 0) {
        const first = parsed.invalidLines[0];
        throw new Error(`Line ${first.line}: ${first.message}`);
      }
      return `${serializeJsonlDocument(parsed.records, eol)}${trailingEol}`;
    }
    const source = dialect === "jsonc" ? stripJsoncCommentsAndTrailingCommas(content) : content;
    return `${stringifyJsonLossless(parseJsonLossless(source))}${trailingEol}`;
  }
  if (action === "escape") return JSON.stringify(content).slice(1, -1);
  if (action === "sortKeys") {
    if (dialect === "jsonl") {
      const parsed = parseJsonlDocument(content);
      if (parsed.invalidLines.length > 0) {
        const first = parsed.invalidLines[0];
        throw new Error(`Line ${first.line}: ${first.message}`);
      }
      return `${parsed.records
        .map((rec) =>
          stringifyJsonLossless(
            parseJsonLossless(sortJsonKeysDeep(stringifyJsonLossless(rec))),
          ),
        )
        .join(eol)}${trailingEol}`;
    }
    const source = dialect === "jsonc" ? stripJsoncCommentsAndTrailingCommas(content) : content;
    return applyLineEnding(sortJsonKeysDeep(source));
  }
  if (action === "smartUnescape") return applyLineEnding(smartUnescapeJson(content).result);
  if (action === "minifyEscape") {
    if (dialect === "jsonl") {
      const parsed = parseJsonlDocument(content);
      if (parsed.invalidLines.length > 0) {
        const first = parsed.invalidLines[0];
        throw new Error(`Line ${first.line}: ${first.message}`);
      }
      const minified = serializeJsonlDocument(parsed.records, eol);
      return JSON.stringify(minified).slice(1, -1);
    }
    const source = dialect === "jsonc" ? stripJsoncCommentsAndTrailingCommas(content) : content;
    return minifyAndEscapeJson(source);
  }
  if (action === "repair") return applyLineEnding(repairDirtyJson(content));
  const unescapeInput = content.replace(/(?:\r?\n)+$/, "").replace(/\r/g, "\\r").replace(/\n/g, "\\n");
  return JSON.parse(`"${unescapeInput}"`) as string;
}

export function prettyJsonOrRaw(content: string): string {
  try {
    return stringifyJsonLossless(parseJsonLossless(content), 2);
  } catch {
    return content;
  }
}

// isValidJson is re-exported from ./jsonShared above.

// isPlainRecord imported from ./jsonShared

function formatCsvCell(val: unknown): string {
  if (val === null || val === undefined) return "";
  const rawBigInt = unwrapRawBigIntSentinel(val);
  if (rawBigInt !== null) return rawBigInt;
  if (typeof val === "object") return stringifyJsonLossless(val);
  return String(val);
}

export function jsonToCsv(
  content: string,
  filePath?: string,
): { csv: string; rowCount: number; colCount: number } {
  const flexible = parseJsonFlexible(content, filePath);
  if (!flexible.ok) {
    throw new Error(flexible.error ?? "Invalid JSON");
  }
  if (flexible.invalidLines && flexible.invalidLines.length > 0) {
    const first = flexible.invalidLines[0];
    throw new Error(`Line ${first.line}: ${first.message}`);
  }
  const parsed: unknown = flexible.data;

  let records: unknown[] | null = null;
  if (Array.isArray(parsed)) {
    records = parsed;
  } else if (isPlainRecord(parsed)) {
    // If the root object wraps a primary array of objects (e.g. { data: [...] }), extract it.
    const nestedArray = Object.values(parsed).find(
      (entry) => Array.isArray(entry) && entry.length > 0 && entry.every(isPlainRecord),
    );
    records = Array.isArray(nestedArray) ? nestedArray : [parsed];
  }

  if (!records || records.length === 0) {
    throw new Error(tLib("JSON 内容为空或无法转换为表格行。"));
  }

  if (records.every(isPlainRecord)) {
    const columns: string[] = [];
    const seen = new Set<string>();
    for (const row of records) {
      for (const key of Object.keys(row)) {
        if (!seen.has(key)) {
          seen.add(key);
          columns.push(key);
        }
      }
    }
    if (columns.length === 0) {
      throw new Error(tLib("JSON 对象不包含可导出的字段。"));
    }
    const matrix = [
      columns,
      ...records.map((row) =>
        columns.map((col) =>
          formatCsvCell(Object.prototype.hasOwnProperty.call(row, col) ? row[col] : undefined),
        ),
      ),
    ];
    return {
      csv: Papa.unparse(matrix),
      rowCount: records.length,
      colCount: columns.length,
    };
  }

  const matrix = [["value"], ...records.map((item) => [formatCsvCell(item)])];
  return {
    csv: Papa.unparse(matrix),
    rowCount: records.length,
    colCount: 1,
  };
}

export {
  evaluateJsonPath,
  isMultiMatchJsonPath,
  type JsonPathResult,
} from "./jsonPath";
