import Papa from "papaparse";
import type { JsonTransform } from "../types/workspace";
import {
  minifyAndEscapeJson,
  repairDirtyJson,
  smartUnescapeJson,
  sortJsonKeysDeep,
} from "./jsonTools";

export function transformJson(content: string, action: JsonTransform): string {
  if (action === "validate") {
    JSON.parse(content);
    return content;
  }
  if (action === "format") return JSON.stringify(JSON.parse(content), null, 2);
  if (action === "minify") return JSON.stringify(JSON.parse(content));
  if (action === "escape") return JSON.stringify(content).slice(1, -1);
  if (action === "sortKeys") return sortJsonKeysDeep(content);
  if (action === "smartUnescape") return smartUnescapeJson(content).result;
  if (action === "minifyEscape") return minifyAndEscapeJson(content);
  if (action === "repair") return repairDirtyJson(content);
  return JSON.parse(`"${content}"`) as string;
}

export function prettyJsonOrRaw(content: string): string {
  try {
    return JSON.stringify(JSON.parse(content), null, 2);
  } catch {
    return content;
  }
}

export function isValidJson(content: string): boolean {
  if (!content.trim()) return true;
  try {
    JSON.parse(content);
    return true;
  } catch {
    return false;
  }
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return val !== null && typeof val === "object" && !Array.isArray(val);
}

function formatCsvCell(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
}

export function jsonToCsv(content: string): { csv: string; rowCount: number; colCount: number } {
  const parsed: unknown = JSON.parse(content);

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
    throw new Error("JSON 内容为空或无法转换为表格行。");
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
      throw new Error("JSON 对象不包含可导出的字段。");
    }
    const matrix = [
      columns,
      ...records.map((row) => columns.map((col) => formatCsvCell(row[col]))),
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

export interface JsonPathResult {
  active: boolean;
  found: boolean;
  value?: unknown;
  error?: string;
}

export function evaluateJsonPath(data: unknown, expression: string): JsonPathResult {
  const trimmed = expression.trim();
  if (!trimmed.startsWith("$.") && !trimmed.startsWith("$[") && trimmed !== "$") {
    return { active: false, found: false };
  }
  if (trimmed === "$") {
    return { active: true, found: true, value: data };
  }

  const tokenPattern = /\.([A-Za-z0-9_$\-\u4e00-\u9fa5]+)|\[(\*|\d+|"[^"]*"|'[^']*')\]/g;
  type Segment = { kind: "key"; key: string } | { kind: "index"; index: number } | { kind: "wildcard" };
  const segments: Segment[] = [];
  let cursor = 1; // skip leading '$'
  let match: RegExpExecArray | null;
  tokenPattern.lastIndex = 1;

  while ((match = tokenPattern.exec(trimmed)) !== null) {
    if (match.index !== cursor) {
      return { active: true, found: false, error: "JSONPath 语法无效" };
    }
    if (match[1] !== undefined) {
      segments.push({ kind: "key", key: match[1] });
    } else if (match[2] === "*") {
      segments.push({ kind: "wildcard" });
    } else if (/^\d+$/.test(match[2])) {
      segments.push({ kind: "index", index: Number.parseInt(match[2], 10) });
    } else {
      segments.push({ kind: "key", key: match[2].slice(1, -1) });
    }
    cursor = match.index + match[0].length;
  }

  if (cursor !== trimmed.length || segments.length === 0) {
    return { active: true, found: false, error: "JSONPath 语法无效" };
  }

  let current: unknown[] = [data];
  let usedWildcard = false;

  for (const seg of segments) {
    const next: unknown[] = [];
    for (const node of current) {
      if (seg.kind === "wildcard") {
        usedWildcard = true;
        if (Array.isArray(node)) next.push(...node);
        else if (isPlainRecord(node)) next.push(...Object.values(node));
      } else if (seg.kind === "index") {
        if (Array.isArray(node) && seg.index >= 0 && seg.index < node.length) {
          next.push(node[seg.index]);
        }
      } else if (isPlainRecord(node) && Object.prototype.hasOwnProperty.call(node, seg.key)) {
        next.push(node[seg.key]);
      }
    }
    current = next;
    if (current.length === 0) {
      return { active: true, found: false };
    }
  }

  return {
    active: true,
    found: true,
    value: usedWildcard ? current : current[0],
  };
}
