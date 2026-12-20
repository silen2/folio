import {
  compareJsonNumeric,
  isPlainRecord,
  isUnsafeJsonIntToken,
  unwrapRawBigIntSentinel,
  wrapRawBigIntSentinel,
} from "./jsonShared";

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
  | { kind: "descendants" }
  | { kind: "recursive-key"; key: string }
  | { kind: "recursive-wildcard" }
  | { kind: "slice"; start?: number; end?: number; step: number }
  | { kind: "union"; items: Array<string | number> }
  | { kind: "filter"; expr: string };

const DOT_KEY_RE = /^([\p{L}\p{N}_$-]+)/u;

function collectDescendants(root: unknown, out: unknown[]): void {
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    out.push(node);
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i -= 1) {
        stack.push(node[i]);
      }
    } else if (isPlainRecord(node)) {
      const vals = Object.values(node);
      for (let i = vals.length - 1; i >= 0; i -= 1) {
        stack.push(vals[i]);
      }
    }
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
  while (pos < trimmed.length) {
    const ch = trimmed[pos];
    if (ch === ".") {
      const m = DOT_KEY_RE.exec(trimmed.slice(pos + 1));
      if (!m) return { exists: false, value: undefined };
      const key = m[1];
      if (!isPlainRecord(cur) || !Object.prototype.hasOwnProperty.call(cur, key)) {
        return { exists: false, value: undefined };
      }
      cur = cur[key];
      pos += 1 + m[0].length;
    } else if (ch === "[") {
      const closeIdx = findMatchingBracketClose(trimmed, pos);
      if (closeIdx < 0) return { exists: false, value: undefined };
      const inner = trimmed.slice(pos + 1, closeIdx).trim();
      if (/^-?\d+$/.test(inner)) {
        const rawIdx = Number.parseInt(inner, 10);
        if (!Array.isArray(cur)) return { exists: false, value: undefined };
        const idx = rawIdx < 0 ? cur.length + rawIdx : rawIdx;
        if (idx < 0 || idx >= cur.length) {
          return { exists: false, value: undefined };
        }
        cur = cur[idx];
      } else {
        const key = parseJsonPathQuotedKey(inner);
        if (key === null || !isPlainRecord(cur) || !Object.prototype.hasOwnProperty.call(cur, key)) {
          return { exists: false, value: undefined };
        }
        cur = cur[key];
      }
      pos = closeIdx + 1;
    } else {
      return { exists: false, value: undefined };
    }
  }
  return { exists: true, value: cur };
}

function parseFilterLiteral(token: string): unknown {
  const t = token.trim();
  if ((t.startsWith("'") && t.endsWith("'")) || (t.startsWith('"') && t.endsWith('"'))) {
    const parsed = parseJsonPathQuotedKey(t);
    return parsed !== null ? parsed : t.slice(1, -1);
  }
  if (t === "true") return true;
  if (t === "false") return false;
  if (t === "null") return null;
  if (/^-?\d+$/.test(t)) {
    return isUnsafeJsonIntToken(t) ? wrapRawBigIntSentinel(t) : Number(t);
  }
  if (/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(t)) {
    const num = Number(t);
    if (Number.isFinite(num)) return num;
  }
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

function hasBalancedFilterParens(expr: string): boolean {
  let depth = 0;
  let quote: string | null = null;
  let inRegex = false;
  let inRegexClass = false;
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
    if (ch === "/" && /=~\s*$/.test(expr.slice(0, i))) {
      inRegex = true;
      inRegexClass = false;
      continue;
    }
    if (ch === "(") {
      depth += 1;
    } else if (ch === ")") {
      depth -= 1;
      if (depth < 0) return false;
    }
  }
  return depth === 0 && quote === null && !inRegex;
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
      const m = DOT_KEY_RE.exec(expr.slice(pos + 1));
      if (!m) break;
      pos += 1 + m[0].length;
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

  if (!lhs.rest) {
    const resolved = readRelativePath(node, lhs.pathExpr);
    return resolved.exists && Boolean(resolved.value);
  }

  const regexMatch = lhs.rest.match(
    /^=~\s*\/((?:\\.|\[(?:\\.|[^\]\\])*\]|[^\\/[])+)\/([gimsuy]*)$/,
  );
  if (regexMatch) {
    const resolved = readRelativePath(node, lhs.pathExpr);
    if (!resolved.exists || resolved.value === null || resolved.value === undefined) return false;
    try {
      const re = new RegExp(regexMatch[1], regexMatch[2]);
      const targetStr = unwrapRawBigIntSentinel(resolved.value) ?? String(resolved.value);
      return re.test(targetStr);
    } catch {
      return false;
    }
  }

  const opMatch =
    lhs.rest.match(/^(===|!==|==|!=|>=|<=|>|<)(?:\s*)(.+)$/) ??
    lhs.rest.match(/^(contains)\s+(.+)$/);
  if (opMatch) {
    const left = readRelativePath(node, lhs.pathExpr);
    const op = opMatch[1] === "===" ? "==" : opMatch[1] === "!==" ? "!=" : opMatch[1];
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
    const numCmp = compareJsonNumeric(lv, rv);
    switch (op) {
      case "==":
        return numCmp !== null ? numCmp === 0 : lv === rv;
      case "!=":
        return numCmp !== null ? numCmp !== 0 : lv !== rv;
      case ">":
        if (numCmp !== null) return numCmp > 0;
        if (
          typeof lv === "string" &&
          typeof rv === "string" &&
          unwrapRawBigIntSentinel(lv) === null &&
          unwrapRawBigIntSentinel(rv) === null
        ) {
          return lv > rv;
        }
        return false;
      case ">=":
        if (numCmp !== null) return numCmp >= 0;
        if (
          typeof lv === "string" &&
          typeof rv === "string" &&
          unwrapRawBigIntSentinel(lv) === null &&
          unwrapRawBigIntSentinel(rv) === null
        ) {
          return lv >= rv;
        }
        return false;
      case "<":
        if (numCmp !== null) return numCmp < 0;
        if (
          typeof lv === "string" &&
          typeof rv === "string" &&
          unwrapRawBigIntSentinel(lv) === null &&
          unwrapRawBigIntSentinel(rv) === null
        ) {
          return lv < rv;
        }
        return false;
      case "<=":
        if (numCmp !== null) return numCmp <= 0;
        if (
          typeof lv === "string" &&
          typeof rv === "string" &&
          unwrapRawBigIntSentinel(lv) === null &&
          unwrapRawBigIntSentinel(rv) === null
        ) {
          return lv <= rv;
        }
        return false;
      case "contains":
        if (
          typeof lv !== "string" ||
          typeof rv !== "string" ||
          unwrapRawBigIntSentinel(lv) !== null ||
          unwrapRawBigIntSentinel(rv) !== null
        ) {
          return false;
        }
        return lv.toLowerCase().includes(rv.toLowerCase());
      default:
        return false;
    }
  }

  return false;
}

function parseJsonPathQuotedKey(token: string): string | null {
  if (token.length < 2) return null;
  if (token.startsWith('"') && token.endsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(token);
      return typeof parsed === "string" ? parsed : null;
    } catch {
      return null;
    }
  }
  if (token.startsWith("'") && token.endsWith("'")) {
    let out = "";
    for (let i = 1; i < token.length - 1; i += 1) {
      const ch = token[i];
      if (ch === "\\") {
        if (i + 1 >= token.length - 1) return null;
        const next = token[i + 1];
        if (next === "n") out += "\n";
        else if (next === "r") out += "\r";
        else if (next === "t") out += "\t";
        else out += next;
        i += 1;
      } else if (ch === "'") {
        return null;
      } else {
        out += ch;
      }
    }
    return out;
  }
  return null;
}

function splitJsonPathUnionTokens(inner: string): string[] | null {
  const tokens: string[] = [];
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (quote) {
      if (ch === "\\" && i + 1 < inner.length) {
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ",") {
      tokens.push(inner.slice(start, i).trim());
      start = i + 1;
    }
  }
  if (quote) return null;
  tokens.push(inner.slice(start).trim());
  return tokens;
}

function findMatchingBracketClose(text: string, openIdx: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = openIdx; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\" && i + 1 < text.length) {
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === "[") {
      depth += 1;
    } else if (ch === "]") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function parseJsonPathSegments(trimmed: string): JsonPathSegment[] | null {
  const segments: JsonPathSegment[] = [];
  let cursor = 1; // skip leading '$'

  while (cursor < trimmed.length) {
    if (trimmed.startsWith("..", cursor)) {
      cursor += 2;
      if (trimmed[cursor] === "*") {
        segments.push({ kind: "recursive-wildcard" });
        cursor += 1;
        continue;
      }
      if (trimmed[cursor] === "[") {
        const closeIdx = findMatchingBracketClose(trimmed, cursor);
        if (closeIdx < 0) return null;
        const inner = trimmed.slice(cursor + 1, closeIdx).trim();
        const quoted = parseJsonPathQuotedKey(inner);
        if (quoted !== null) {
          segments.push({ kind: "recursive-key", key: quoted });
          cursor = closeIdx + 1;
          continue;
        }
        // Support RFC 9535 descendant bracket selectors: $..[?(@.price < 10)], $..[0], $..[*], $..[0:2], $..['a','b']
        segments.push({ kind: "descendants" });
        continue;
      }
      const keyMatch = DOT_KEY_RE.exec(trimmed.slice(cursor));
      if (!keyMatch) return null;
      segments.push({ kind: "recursive-key", key: keyMatch[1] });
      cursor += keyMatch[1].length;
      continue;
    }

    if (trimmed[cursor] === ".") {
      cursor += 1;
      if (trimmed[cursor] === "*") {
        segments.push({ kind: "wildcard" });
        cursor += 1;
        continue;
      }
      const keyMatch = DOT_KEY_RE.exec(trimmed.slice(cursor));
      if (!keyMatch) return null;
      segments.push({ kind: "key", key: keyMatch[1] });
      cursor += keyMatch[1].length;
      continue;
    }

    if (trimmed[cursor] === "[") {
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
      if (inner.startsWith("?")) {
        const rawFilter = inner.slice(1).trim();
        if (!hasBalancedFilterParens(rawFilter)) return null;
        const filterBody = stripOuterParens(rawFilter);
        if (!filterBody) return null;
        segments.push({ kind: "filter", expr: filterBody });
        continue;
      }
      if (/^-?\d+$/.test(inner)) {
        segments.push({ kind: "index", index: Number.parseInt(inner, 10) });
        continue;
      }
      const singleQuotedKey = parseJsonPathQuotedKey(inner);
      if (singleQuotedKey !== null) {
        segments.push({ kind: "key", key: singleQuotedKey });
        continue;
      }
      if (/^(?:-?\d+)?:(?:-?\d+)?(?::(?:-?\d+)?)?$/.test(inner)) {
        const parts = inner.split(":");
        const start = parts[0] === "" ? undefined : Number.parseInt(parts[0], 10);
        const end = parts[1] === "" ? undefined : Number.parseInt(parts[1], 10);
        const step = parts[2] === undefined || parts[2] === "" ? 1 : Number.parseInt(parts[2], 10);
        if (
          (start !== undefined && Number.isNaN(start)) ||
          (end !== undefined && Number.isNaN(end)) ||
          !Number.isFinite(step) ||
          step === 0
        ) {
          return null;
        }
        segments.push({ kind: "slice", start, end, step });
        continue;
      }
      if (inner.includes(",")) {
        const rawTokens = splitJsonPathUnionTokens(inner);
        if (!rawTokens) return null;
        const items: Array<string | number> = [];
        for (const tok of rawTokens) {
          if (/^-?\d+$/.test(tok)) {
            items.push(Number.parseInt(tok, 10));
          } else {
            const parsedKey = parseJsonPathQuotedKey(tok);
            if (parsedKey !== null) {
              items.push(parsedKey);
            } else {
              return null;
            }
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
  if (!trimmed.startsWith("$.") && !trimmed.startsWith("$[")) return false;
  const segments = parseJsonPathSegments(trimmed);
  if (!segments) return false;
  return segments.some(
    (seg) =>
      seg.kind === "wildcard" ||
      seg.kind === "descendants" ||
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
    return { active: true, found: true, value: data, matchCount: 1, isMulti: false };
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
        if (Array.isArray(node)) {
          for (let i = 0; i < node.length; i += 1) next.push(node[i]);
        } else if (isPlainRecord(node)) {
          const vals = Object.values(node);
          for (let i = 0; i < vals.length; i += 1) next.push(vals[i]);
        }
      } else if (seg.kind === "descendants") {
        isMulti = true;
        collectDescendants(node, next);
      } else if (seg.kind === "recursive-wildcard") {
        isMulti = true;
        const all: unknown[] = [];
        collectDescendants(node, all);
        for (let i = 1; i < all.length; i += 1) next.push(all[i]);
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
            const s =
              seg.start === undefined
                ? len - 1
                : Math.min(len - 1, seg.start < 0 ? len + seg.start : seg.start);
            const e =
              seg.end === undefined
                ? -1
                : Math.max(-1, seg.end < 0 ? len + seg.end : seg.end);
            for (let i = s; i > e; i += seg.step) next.push(node[i]);
          }
        }
      } else if (seg.kind === "union") {
        isMulti = true;
        for (const item of seg.items) {
          if (typeof item === "number" && Array.isArray(node)) {
            const idx = item < 0 ? node.length + item : item;
            if (idx >= 0 && idx < node.length) next.push(node[idx]);
          } else if (
            typeof item === "string" &&
            isPlainRecord(node) &&
            Object.prototype.hasOwnProperty.call(node, item)
          ) {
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
      return { active: true, found: false, matchCount: 0, isMulti };
    }
  }

  return {
    active: true,
    found: true,
    value: isMulti ? current : current[0],
    matchCount: current.length,
    isMulti,
  };
}
