import Papa from "papaparse";
import type { JsonTransform } from "../types/workspace";
import {
  minifyAndEscapeJson,
  repairDirtyJson,
  smartUnescapeJson,
  sortJsonKeysDeep,
} from "./jsonTools";
import {
  isPlainRecord,
  isValidJson,
  stripJsoncCommentsAndTrailingCommas,
} from "./jsonShared";

export { isValidJson };
import { detectJsonDialect, parseJsonlDocument, serializeJsonlDocument } from "./jsonFormats";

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
  if (action === "format") {
    if (dialect === "jsonl") {
      const parsed = parseJsonlDocument(content);
      if (parsed.invalidLines.length > 0) {
        const first = parsed.invalidLines[0];
        throw new Error(`Line ${first.line}: ${first.message}`);
      }
      return serializeJsonlDocument(parsed.records);
    }
    const source = dialect === "jsonc" ? stripJsoncCommentsAndTrailingCommas(content) : content;
    return JSON.stringify(JSON.parse(source), null, 2);
  }
  if (action === "minify") {
    if (dialect === "jsonl") {
      const parsed = parseJsonlDocument(content);
      if (parsed.invalidLines.length > 0) {
        const first = parsed.invalidLines[0];
        throw new Error(`Line ${first.line}: ${first.message}`);
      }
      return serializeJsonlDocument(parsed.records);
    }
    const source = dialect === "jsonc" ? stripJsoncCommentsAndTrailingCommas(content) : content;
    return JSON.stringify(JSON.parse(source));
  }
  if (action === "escape") return JSON.stringify(content).slice(1, -1);
  if (action === "sortKeys") {
    if (dialect === "jsonl") {
      const parsed = parseJsonlDocument(content);
      if (parsed.invalidLines.length > 0) {
        const first = parsed.invalidLines[0];
        throw new Error(`Line ${first.line}: ${first.message}`);
      }
      return parsed.records
        .map((rec) => JSON.stringify(JSON.parse(sortJsonKeysDeep(JSON.stringify(rec)))))
        .join("\n");
    }
    const source = dialect === "jsonc" ? stripJsoncCommentsAndTrailingCommas(content) : content;
    return sortJsonKeysDeep(source);
  }
  if (action === "smartUnescape") return smartUnescapeJson(content).result;
  if (action === "minifyEscape") {
    const source = dialect === "jsonc" ? stripJsoncCommentsAndTrailingCommas(content) : content;
    return minifyAndEscapeJson(source);
  }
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

// isValidJson is re-exported from ./jsonShared above.

// isPlainRecord imported from ./jsonShared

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
  matchCount?: number;
  isMulti?: boolean;
  error?: string;
}

type JsonPathSegment =
  | { kind: "key"; key: string }
  | { kind: "index"; index: number }
  | { kind: "wildcard" }
  | { kind: "recursive-key"; key: string }
  | { kind: "recursive-wildcard" }
  | { kind: "slice"; start?: number; end?: number; step: number }
  | { kind: "union"; items: Array<string | number> }
  | { kind: "filter"; expr: string };

function collectDescendants(node: unknown, out: unknown[]): void {
  out.push(node);
  if (Array.isArray(node)) {
    for (const item of node) collectDescendants(item, out);
  } else if (isPlainRecord(node)) {
    for (const val of Object.values(node)) collectDescendants(val, out);
  }
}

function readRelativePath(node: unknown, pathExpr: string): { exists: boolean; value: unknown } {
  const trimmed = pathExpr.trim();
  if (trimmed === "@") return { exists: true, value: node };
  if (!trimmed.startsWith("@.") && !trimmed.startsWith("@[")) {
    return { exists: false, value: undefined };
  }
  let cur: unknown = node;
  let pos = 1;
  const re = /\.([A-Za-z0-9_$\-\u4e00-\u9fa5]+)|\[(\d+|"[^"]*"|'[^']*')\]/g;
  re.lastIndex = 1;
  let m: RegExpExecArray | null;
  while ((m = re.exec(trimmed)) !== null) {
    if (m.index !== pos) return { exists: false, value: undefined };
    pos = m.index + m[0].length;
    if (m[1] !== undefined) {
      if (!isPlainRecord(cur) || !Object.prototype.hasOwnProperty.call(cur, m[1])) {
        return { exists: false, value: undefined };
      }
      cur = cur[m[1]];
    } else if (/^\d+$/.test(m[2])) {
      const idx = Number.parseInt(m[2], 10);
      if (!Array.isArray(cur) || idx < 0 || idx >= cur.length) {
        return { exists: false, value: undefined };
      }
      cur = cur[idx];
    } else {
      const key = m[2].slice(1, -1);
      if (!isPlainRecord(cur) || !Object.prototype.hasOwnProperty.call(cur, key)) {
        return { exists: false, value: undefined };
      }
      cur = cur[key];
    }
  }
  if (pos !== trimmed.length) return { exists: false, value: undefined };
  return { exists: true, value: cur };
}

function parseFilterLiteral(token: string): unknown {
  const t = token.trim();
  if ((t.startsWith("'") && t.endsWith("'")) || (t.startsWith('"') && t.endsWith('"'))) {
    return t.slice(1, -1);
  }
  if (t === "true") return true;
  if (t === "false") return false;
  if (t === "null") return null;
  if (/^-?\d+(?:\.\d+)?$/.test(t)) return Number(t);
  return t;
}

function splitTopLevelLogical(expr: string, op: "&&" | "||"): string[] {
  const parts: string[] = [];
  let depth = 0;
  let bracketDepth = 0;
  let quote: string | null = null;
  let inRegex = false;
  let inRegexClass = false;
  let start = 0;
  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i];
    if (inRegex) {
      if (ch === "\\" && i + 1 < expr.length) {
        i += 1;
        continue;
      }
      if (ch === "[") inRegexClass = true;
      else if (ch === "]" && inRegexClass) inRegexClass = false;
      else if (ch === "/" && !inRegexClass) inRegex = false;
      continue;
    }
    if (quote) {
      if (ch === "\\" && i + 1 < expr.length) {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    // Enter regex literal right after =~
    if (ch === "/" && /=~\s*$/.test(expr.slice(start, i))) {
      inRegex = true;
      inRegexClass = false;
      continue;
    }
    if (ch === "(") depth += 1;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === "[") bracketDepth += 1;
    else if (ch === "]") bracketDepth = Math.max(0, bracketDepth - 1);
    else if (depth === 0 && bracketDepth === 0 && expr.slice(i, i + 2) === op) {
      parts.push(expr.slice(start, i).trim());
      start = i + 2;
      i += 1;
    }
  }
  parts.push(expr.slice(start).trim());
  return parts;
}

function stripOuterParens(expr: string): string {
  let s = expr.trim();
  while (s.startsWith("(") && s.endsWith(")")) {
    let depth = 0;
    let quote: string | null = null;
    let inRegex = false;
    let inRegexClass = false;
    let wrapsWhole = true;
    for (let i = 0; i < s.length; i += 1) {
      const ch = s[i];
      if (inRegex) {
        if (ch === "\\" && i + 1 < s.length) {
          i += 1;
          continue;
        }
        if (ch === "[") inRegexClass = true;
        else if (ch === "]" && inRegexClass) inRegexClass = false;
        else if (ch === "/" && !inRegexClass) inRegex = false;
        continue;
      }
      if (quote) {
        if (ch === "\\") i += 1;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === "'" || ch === '"') {
        quote = ch;
        continue;
      }
      if (ch === "/" && /=~\s*$/.test(s.slice(0, i))) {
        inRegex = true;
        inRegexClass = false;
        continue;
      }
      if (ch === "(") depth += 1;
      else if (ch === ")") {
        depth -= 1;
        if (depth === 0 && i < s.length - 1) {
          wrapsWhole = false;
          break;
        }
      }
    }
    if (!wrapsWhole) break;
    s = s.slice(1, -1).trim();
  }
  return s;
}

function consumeLeadingRelativePath(expr: string): { pathExpr: string; rest: string } | null {
  if (!expr.startsWith("@")) return null;
  let pos = 1;
  while (pos < expr.length) {
    const ch = expr[pos];
    if (ch === ".") {
      const m = /^\.([A-Za-z0-9_$\-\u4e00-\u9fa5]+)/.exec(expr.slice(pos));
      if (!m) break;
      pos += m[0].length;
    } else if (ch === "[") {
      let quote: string | null = null;
      let closeIdx = -1;
      for (let i = pos + 1; i < expr.length; i += 1) {
        const c = expr[i];
        if (quote) {
          if (c === "\\" && i + 1 < expr.length) {
            i += 1;
            continue;
          }
          if (c === quote) quote = null;
        } else if (c === "'" || c === '"') {
          quote = c;
        } else if (c === "]") {
          closeIdx = i;
          break;
        }
      }
      if (closeIdx < 0) return null;
      pos = closeIdx + 1;
    } else {
      break;
    }
  }
  return {
    pathExpr: expr.slice(0, pos),
    rest: expr.slice(pos).trim(),
  };
}

function evaluateFilterExpression(node: unknown, rawExpr: string): boolean {
  const expr = stripOuterParens(rawExpr);
  if (!expr) return false;

  const orParts = splitTopLevelLogical(expr, "||");
  if (orParts.length > 1) {
    return orParts.some((part) => evaluateFilterExpression(node, part));
  }
  const andParts = splitTopLevelLogical(expr, "&&");
  if (andParts.length > 1) {
    return andParts.every((part) => evaluateFilterExpression(node, part));
  }
  if (expr.startsWith("!")) {
    return !evaluateFilterExpression(node, expr.slice(1));
  }

  const lhs = consumeLeadingRelativePath(expr);
  if (!lhs) return false;

  // Truthy existence predicate: @.field or @['first name']
  if (!lhs.rest) {
    const resolved = readRelativePath(node, lhs.pathExpr);
    return resolved.exists && Boolean(resolved.value);
  }

  // Regex match: @.field =~ /pattern/flags
  const regexMatch = lhs.rest.match(/^=~\s*\/((?:\\.|[^\\/])+)\/([gimsuy]*)$/);
  if (regexMatch) {
    const resolved = readRelativePath(node, lhs.pathExpr);
    if (!resolved.exists || resolved.value === null || resolved.value === undefined) return false;
    try {
      const re = new RegExp(regexMatch[1], regexMatch[2]);
      return re.test(String(resolved.value));
    } catch {
      return false;
    }
  }

  // Binary comparison: lhs (== | != | >= | <= | > | < | \s+contains\s+) rhs
  const opMatch = lhs.rest.match(/^(==|!=|>=|<=|>|<)(?:\s*)(.+)$/) ??
    lhs.rest.match(/^(contains)\s+(.+)$/);
  if (opMatch) {
    const left = readRelativePath(node, lhs.pathExpr);
    const op = opMatch[1];
    const rightRaw = opMatch[2].trim();
    const rightResolved = rightRaw.startsWith("@")
      ? readRelativePath(node, rightRaw)
      : { exists: true, value: parseFilterLiteral(rightRaw) };

    if (!left.exists) {
      return op === "!=" && rightResolved.exists;
    }
    if (!rightResolved.exists) {
      return op === "!=";
    }

    const lv = left.value;
    const rv = rightResolved.value;
    switch (op) {
      case "==":
        return lv === rv;
      case "!=":
        return lv !== rv;
      case ">":
        if (typeof lv === "number" && typeof rv === "number") return lv > rv;
        if (typeof lv === "string" && typeof rv === "string") return lv > rv;
        return false;
      case ">=":
        if (typeof lv === "number" && typeof rv === "number") return lv >= rv;
        if (typeof lv === "string" && typeof rv === "string") return lv >= rv;
        return false;
      case "<":
        if (typeof lv === "number" && typeof rv === "number") return lv < rv;
        if (typeof lv === "string" && typeof rv === "string") return lv < rv;
        return false;
      case "<=":
        if (typeof lv === "number" && typeof rv === "number") return lv <= rv;
        if (typeof lv === "string" && typeof rv === "string") return lv <= rv;
        return false;
      case "contains":
        if (typeof lv !== "string" || typeof rv !== "string") return false;
        return lv.toLowerCase().includes(rv.toLowerCase());
      default:
        return false;
    }
  }

  return false;
}

function parseJsonPathSegments(trimmed: string): JsonPathSegment[] | null {
  const segments: JsonPathSegment[] = [];
  let cursor = 1; // skip leading '$'

  while (cursor < trimmed.length) {
    // Recursive descent: ..key or ..* or ..['key']
    if (trimmed.startsWith("..", cursor)) {
      cursor += 2;
      if (trimmed[cursor] === "*") {
        segments.push({ kind: "recursive-wildcard" });
        cursor += 1;
        continue;
      }
      if (trimmed[cursor] === "[") {
        const closeIdx = trimmed.indexOf("]", cursor);
        if (closeIdx < 0) return null;
        const inner = trimmed.slice(cursor + 1, closeIdx).trim();
        if ((inner.startsWith("'") && inner.endsWith("'")) || (inner.startsWith('"') && inner.endsWith('"'))) {
          segments.push({ kind: "recursive-key", key: inner.slice(1, -1) });
          cursor = closeIdx + 1;
          continue;
        }
        return null;
      }
      const keyMatch = trimmed.slice(cursor).match(/^([A-Za-z0-9_$\-\u4e00-\u9fa5]+)/);
      if (!keyMatch) return null;
      segments.push({ kind: "recursive-key", key: keyMatch[1] });
      cursor += keyMatch[1].length;
      continue;
    }

    // Dot property: .key or .*
    if (trimmed[cursor] === ".") {
      cursor += 1;
      if (trimmed[cursor] === "*") {
        segments.push({ kind: "wildcard" });
        cursor += 1;
        continue;
      }
      const keyMatch = trimmed.slice(cursor).match(/^([A-Za-z0-9_$\-\u4e00-\u9fa5]+)/);
      if (!keyMatch) return null;
      segments.push({ kind: "key", key: keyMatch[1] });
      cursor += keyMatch[1].length;
      continue;
    }

    // Bracket expression: [*], [0], ['k'], [0:5], [0,2], [?(...)]
    if (trimmed[cursor] === "[") {
      // Find matching ']' respecting quotes, regex literals (/.../), and nested brackets
      let depth = 0;
      let quote: string | null = null;
      let inRegex = false;
      let inRegexClass = false;
      let closeIdx = -1;
      for (let i = cursor; i < trimmed.length; i += 1) {
        const ch = trimmed[i];
        if (inRegex) {
          if (ch === "\\" && i + 1 < trimmed.length) {
            i += 1;
            continue;
          }
          if (ch === "[") inRegexClass = true;
          else if (ch === "]" && inRegexClass) inRegexClass = false;
          else if (ch === "/" && !inRegexClass) inRegex = false;
          continue;
        }
        if (quote) {
          if (ch === "\\" && i + 1 < trimmed.length) {
            i += 1;
            continue;
          }
          if (ch === quote) quote = null;
          continue;
        }
        if (ch === "'" || ch === '"') {
          quote = ch;
          continue;
        }
        if (ch === "/" && /=~\s*$/.test(trimmed.slice(cursor, i))) {
          inRegex = true;
          inRegexClass = false;
          continue;
        }
        if (ch === "[") depth += 1;
        else if (ch === "]") {
          depth -= 1;
          if (depth === 0) {
            closeIdx = i;
            break;
          }
        }
      }
      if (closeIdx < 0) return null;
      const inner = trimmed.slice(cursor + 1, closeIdx).trim();
      cursor = closeIdx + 1;

      if (inner === "*") {
        segments.push({ kind: "wildcard" });
        continue;
      }
      if (inner.startsWith("?(") && inner.endsWith(")")) {
        const filterBody = inner.slice(2, -1).trim();
        if (!filterBody) return null;
        segments.push({ kind: "filter", expr: filterBody });
        continue;
      }
      if (/^-?\d+$/.test(inner)) {
        segments.push({ kind: "index", index: Number.parseInt(inner, 10) });
        continue;
      }
      if (
        (inner.startsWith('"') && inner.endsWith('"') && !inner.slice(1, -1).includes('"')) ||
        (inner.startsWith("'") && inner.endsWith("'") && !inner.slice(1, -1).includes("'"))
      ) {
        segments.push({ kind: "key", key: inner.slice(1, -1) });
        continue;
      }
      // Slice: [start:end] or [start:end:step]
      if (/^-?\d*:-?\d*(?::-?\d*)?$/.test(inner)) {
        const parts = inner.split(":");
        const start = parts[0] === "" ? undefined : Number.parseInt(parts[0], 10);
        const end = parts[1] === "" ? undefined : Number.parseInt(parts[1], 10);
        const step = parts[2] === undefined || parts[2] === "" ? 1 : Number.parseInt(parts[2], 10);
        if (step === 0) return null;
        segments.push({ kind: "slice", start, end, step });
        continue;
      }
      // Union: [0, 2, 4] or ['a', 'b']
      if (inner.includes(",")) {
        const items: Array<string | number> = [];
        const rawTokens = inner.split(",").map((s) => s.trim());
        for (const tok of rawTokens) {
          if (/^-?\d+$/.test(tok)) {
            items.push(Number.parseInt(tok, 10));
          } else if (
            (tok.startsWith("'") && tok.endsWith("'")) ||
            (tok.startsWith('"') && tok.endsWith('"'))
          ) {
            items.push(tok.slice(1, -1));
          } else {
            return null;
          }
        }
        segments.push({ kind: "union", items });
        continue;
      }
      return null;
    }

    return null;
  }

  return segments.length > 0 ? segments : null;
}

export function isMultiMatchJsonPath(expression: string): boolean {
  const trimmed = expression.trim();
  if (trimmed === "$") return false;
  const segments = parseJsonPathSegments(trimmed);
  if (!segments) return false;
  return segments.some(
    (seg) =>
      seg.kind === "wildcard" ||
      seg.kind === "recursive-wildcard" ||
      seg.kind === "recursive-key" ||
      seg.kind === "slice" ||
      seg.kind === "union" ||
      seg.kind === "filter",
  );
}

export function evaluateJsonPath(data: unknown, expression: string): JsonPathResult {
  const trimmed = expression.trim();
  if (!trimmed.startsWith("$.") && !trimmed.startsWith("$[") && trimmed !== "$") {
    return { active: false, found: false };
  }
  if (trimmed === "$") {
    return { active: true, found: true, value: data };
  }

  const segments = parseJsonPathSegments(trimmed);
  if (!segments) {
    return { active: true, found: false, error: "JSONPath 语法无效" };
  }

  let current: unknown[] = [data];
  let isMulti = false;

  for (const seg of segments) {
    const next: unknown[] = [];
    for (const node of current) {
      if (seg.kind === "wildcard") {
        isMulti = true;
        if (Array.isArray(node)) next.push(...node);
        else if (isPlainRecord(node)) next.push(...Object.values(node));
      } else if (seg.kind === "recursive-wildcard") {
        isMulti = true;
        const all: unknown[] = [];
        collectDescendants(node, all);
        next.push(...all.slice(1));
      } else if (seg.kind === "recursive-key") {
        isMulti = true;
        const all: unknown[] = [];
        collectDescendants(node, all);
        for (const cand of all) {
          if (isPlainRecord(cand) && Object.prototype.hasOwnProperty.call(cand, seg.key)) {
            next.push(cand[seg.key]);
          }
        }
      } else if (seg.kind === "index") {
        if (Array.isArray(node)) {
          const resolvedIdx = seg.index < 0 ? node.length + seg.index : seg.index;
          if (resolvedIdx >= 0 && resolvedIdx < node.length) {
            next.push(node[resolvedIdx]);
          }
        }
      } else if (seg.kind === "slice") {
        isMulti = true;
        if (Array.isArray(node)) {
          const len = node.length;
          const norm = (val: number | undefined, fallback: number) => {
            if (val === undefined) return fallback;
            const adj = val < 0 ? len + val : val;
            return Math.max(0, Math.min(len, adj));
          };
          if (seg.step > 0) {
            const s = norm(seg.start, 0);
            const e = norm(seg.end, len);
            for (let i = s; i < e; i += seg.step) next.push(node[i]);
          } else {
            const s = seg.start === undefined ? len - 1 : Math.min(len - 1, seg.start < 0 ? len + seg.start : seg.start);
            const e = seg.end === undefined ? -1 : Math.max(-1, seg.end < 0 ? len + seg.end : seg.end);
            for (let i = s; i > e; i += seg.step) next.push(node[i]);
          }
        }
      } else if (seg.kind === "union") {
        isMulti = true;
        for (const item of seg.items) {
          if (typeof item === "number" && Array.isArray(node)) {
            const idx = item < 0 ? node.length + item : item;
            if (idx >= 0 && idx < node.length) next.push(node[idx]);
          } else if (typeof item === "string" && isPlainRecord(node) && Object.prototype.hasOwnProperty.call(node, item)) {
            next.push(node[item]);
          }
        }
      } else if (seg.kind === "filter") {
        isMulti = true;
        const candidates = Array.isArray(node)
          ? node
          : isPlainRecord(node)
            ? Object.values(node)
            : [];
        for (const item of candidates) {
          if (evaluateFilterExpression(item, seg.expr)) {
            next.push(item);
          }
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
    value: isMulti ? current : current[0],
  };
}
