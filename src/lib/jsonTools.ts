import {
  detectJsonDialectCore,
  formatJsonPathSegment as formatSegmentPath,
  getOwnProp,
  hasJsoncCommentOutsideString,
  incrementSmartTokenBigInt,
  isKnownJsoncFilePath,
  isPlainObject,
  isRawBigIntSentinel,
  isUnsafeJsonIntToken,
  parseJsonLossless,
  setOwnProp,
  stringifyJsonLossless,
  stripJsoncCommentsAndTrailingCommas,
  unwrapRawBigIntSentinel,
  wrapRawBigIntSentinel,
} from "./jsonShared";
import { isJsoncPath } from "./paths";

export interface JsonDiagnostic {
  line: number;
  column: number;
  offset: number;
  endOffset: number;
  message: string;
  repairHint?: "unescape" | "repair";
}

export interface JsonPathSegment {
  label: string;
  path: string;
  offset: number;
  isArrayItem: boolean;
}

// isPlainObject & formatSegmentPath imported from ./jsonShared

function offsetToLineColumn(text: string, offset: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(offset, text.length));
  let line = 1;
  let lastLineStart = 0;
  for (let i = 0; i < clamped; i += 1) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
      lastLineStart = i + 1;
    }
  }
  return { line, column: clamped - lastLineStart + 1 };
}

function lineColumnToOffset(text: string, targetLine: number, targetCol: number): number {
  let line = 1;
  let index = 0;
  while (index < text.length && line < targetLine) {
    if (text.charCodeAt(index) === 10) {
      line += 1;
    }
    index += 1;
  }
  return Math.min(text.length, index + Math.max(0, targetCol - 1));
}

function findFirstJsonErrorOffset(text: string): number {
  const len = text.length;
  let i = 0;

  const skipWs = () => {
    while (i < len) {
      const c = text.charCodeAt(i);
      if (c === 32 || c === 9 || c === 10 || c === 13) i += 1;
      else break;
    }
  };

  const readString = (): number => {
    const start = i;
    i += 1; // skip opening '"'
    while (i < len) {
      const c = text.charCodeAt(i);
      if (c === 34) {
        i += 1;
        return -1;
      }
      if (c === 92) {
        if (i + 1 >= len) return i;
        const next = text[i + 1];
        if (!'"\\/bfnrtu'.includes(next)) return i;
        if (next === "u") {
          if (i + 5 >= len || !/^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) return i;
          i += 6;
        } else {
          i += 2;
        }
        continue;
      }
      if (c < 0x20) return i;
      i += 1;
    }
    return start;
  };

  const readNumber = (): number => {
    const start = i;
    if (text[i] === "-") i += 1;
    if (i >= len) return start;
    if (text[i] === "0") {
      i += 1;
      if (i < len && text[i] >= "0" && text[i] <= "9") return i;
    } else if (text[i] >= "1" && text[i] <= "9") {
      while (i < len && text[i] >= "0" && text[i] <= "9") i += 1;
    } else {
      return start;
    }
    if (i < len && text[i] === ".") {
      i += 1;
      if (i >= len || text[i] < "0" || text[i] > "9") return i;
      while (i < len && text[i] >= "0" && text[i] <= "9") i += 1;
    }
    if (i < len && (text[i] === "e" || text[i] === "E")) {
      i += 1;
      if (i < len && (text[i] === "+" || text[i] === "-")) i += 1;
      if (i >= len || text[i] < "0" || text[i] > "9") return i;
      while (i < len && text[i] >= "0" && text[i] <= "9") i += 1;
    }
    return -1;
  };

  const readValue = (depth: number): number => {
    if (depth > 512) return i;
    skipWs();
    if (i >= len) return len;
    const ch = text[i];
    if (ch === '"') return readString();
    if (ch === "{") {
      i += 1;
      skipWs();
      if (i < len && text[i] === "}") {
        i += 1;
        return -1;
      }
      while (i < len) {
        skipWs();
        if (i >= len || text[i] !== '"') return i;
        const keyErr = readString();
        if (keyErr >= 0) return keyErr;
        skipWs();
        if (i >= len || text[i] !== ":") return i;
        i += 1;
        const valErr = readValue(depth + 1);
        if (valErr >= 0) return valErr;
        skipWs();
        if (i < len && text[i] === ",") {
          i += 1;
          continue;
        }
        if (i < len && text[i] === "}") {
          i += 1;
          return -1;
        }
        return i;
      }
      return len;
    }
    if (ch === "[") {
      i += 1;
      skipWs();
      if (i < len && text[i] === "]") {
        i += 1;
        return -1;
      }
      while (i < len) {
        const valErr = readValue(depth + 1);
        if (valErr >= 0) return valErr;
        skipWs();
        if (i < len && text[i] === ",") {
          i += 1;
          continue;
        }
        if (i < len && text[i] === "]") {
          i += 1;
          return -1;
        }
        return i;
      }
      return len;
    }
    if (ch === "-" || (ch >= "0" && ch <= "9")) return readNumber();
    if (text.startsWith("true", i)) {
      i += 4;
      return -1;
    }
    if (text.startsWith("false", i)) {
      i += 5;
      return -1;
    }
    if (text.startsWith("null", i)) {
      i += 4;
      return -1;
    }
    return i;
  };

  const err = readValue(0);
  if (err >= 0) return Math.min(len, err);
  skipWs();
  if (i < len) return i;
  return -1;
}

function parseErrorOffset(text: string, errorMessage: string): number {
  const posMatch = /position\s+(\d+)/i.exec(errorMessage);
  if (posMatch) {
    return Math.min(text.length, Number.parseInt(posMatch[1], 10));
  }
  const lineColMatch = /line\s+(\d+)\s+column\s+(\d+)/i.exec(errorMessage);
  if (lineColMatch) {
    return lineColumnToOffset(
      text,
      Number.parseInt(lineColMatch[1], 10),
      Number.parseInt(lineColMatch[2], 10),
    );
  }
  // Modern V8 (Chromium 120+/Node 22+) omits position/line/col for "Unexpected token" errors;
  // locate the exact first invalid token in O(N) instead of jumping to the end of the file.
  const exactErr = findFirstJsonErrorOffset(text);
  if (exactErr >= 0 && exactErr < text.length) {
    return exactErr;
  }
  // Fallback: point at the last non-whitespace character (e.g. Unexpected end of JSON input)
  for (let i = text.length - 1; i >= 0; i -= 1) {
    if (!/\s/.test(text[i])) return i;
  }
  return 0;
}

const MAX_JSON_SORT_DEPTH = 256;

function sortValueDeep(value: unknown, depth = 0): unknown {
  if (depth >= MAX_JSON_SORT_DEPTH) return value;
  if (Array.isArray(value)) {
    return value.map((item) => sortValueDeep(item, depth + 1));
  }
  if (isPlainObject(value)) {
    const sorted: Record<string, unknown> = {};
    const keys = Object.keys(value).sort((a, b) => a.localeCompare(b, "en") || (a < b ? -1 : a > b ? 1 : 0));
    for (const key of keys) {
      setOwnProp(sorted, key, sortValueDeep(value[key], depth + 1));
    }
    return sorted;
  }
  return value;
}

export function sortJsonKeysDeep(text: string): string {
  const parsed: unknown = parseJsonLossless(text);
  return stringifyJsonLossless(sortValueDeep(parsed), 2);
}

export function smartUnescapeJson(text: string): { result: string; layers: number } {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error("JSON 内容为空。");
  }

  let current: unknown;
  let layers = 0;

  // Case 1: Raw unquoted escaped JSON copied from Redis CLI / Java logs (e.g. {\"a\":1})
  if (!trimmed.startsWith('"') && trimmed.includes('\\"')) {
    try {
      const unwrapped = JSON.parse(`"${trimmed.replace(/\r?\n/g, "\\n")}"`) as string;
      // Keep layers at 0 until the loop below actually parses a valid JSON value from `unwrapped`,
      // preventing truncated/invalid escaped snippets from being re-wrapped as plain JSON string literals.
      current = unwrapped;
    } catch {
      // Fall through to standard parsing below
    }
  }

  if (current === undefined) {
    current = parseJsonLossless(trimmed);
  }

  // Peel nested JSON string layers (up to 5 layers for double/triple Redis escaping)
  while (typeof current === "string" && !isRawBigIntSentinel(current) && layers < 5) {
    const inner = current.trim();
    if (!inner) break;
    try {
      const next: unknown = parseJsonLossless(inner);
      current = next;
      layers += 1;
    } catch {
      break;
    }
  }

  if (typeof current === "string" && !isRawBigIntSentinel(current) && layers === 0) {
    throw new Error("当前字符串不包含可解析的嵌套 JSON。");
  }

  return {
    result: stringifyJsonLossless(current, 2),
    layers,
  };
}

export function minifyAndEscapeJson(text: string): string {
  const parsed: unknown = parseJsonLossless(text);
  const minified = stringifyJsonLossless(parsed);
  return JSON.stringify(minified).slice(1, -1);
}

/**
 * Safely cleans common Java-log / JSON5 dirty syntax into strict standard JSON:
 * - Strips // line comments and /* block comments *\/ outside strings (preserving URLs like https://...)
 * - Converts single-quoted strings ('foo') to valid double-quoted JSON strings
 * - Quotes simple unquoted JS object keys ({ foo: 1 } -> { "foo": 1 })
 * - Removes trailing commas before } or ]
 */
export function repairDirtyJson(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error("JSON 内容为空。");
  }

  // Pass 1: Strip comments and normalize single-quoted strings while keeping double-quoted strings intact
  let pass1 = "";
  let i = 0;
  const len = trimmed.length;

  while (i < len) {
    const ch = trimmed[i];
    const next = trimmed[i + 1];

    // Double-quoted string: copy verbatim
    if (ch === '"') {
      pass1 += ch;
      i += 1;
      while (i < len) {
        const sCh = trimmed[i];
        pass1 += sCh;
        i += 1;
        if (sCh === "\\" && i < len) {
          pass1 += trimmed[i];
          i += 1;
        } else if (sCh === '"') {
          break;
        }
      }
      continue;
    }

    // Single-quoted string: convert to double-quoted string
    if (ch === "'") {
      pass1 += '"';
      i += 1;
      let closed = false;
      while (i < len) {
        const sCh = trimmed[i];
        i += 1;
        if (sCh === "\\" && i < len) {
          const esc = trimmed[i];
          i += 1;
          if (esc === "'") {
            pass1 += "'";
          } else if (esc === '"') {
            pass1 += '\\"';
          } else {
            pass1 += `\\${esc}`;
          }
        } else if (sCh === '"') {
          pass1 += '\\"';
        } else if (sCh === "'") {
          closed = true;
          break;
        } else {
          pass1 += sCh;
        }
      }
      if (!closed) {
        throw new Error("未闭合的单引号字符串。");
      }
      pass1 += '"';
      continue;
    }

    // Line comment // ...
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < len && trimmed[i] !== "\n") {
        i += 1;
      }
      continue;
    }

    // Block comment /* ... */ (replace with space separator so adjacent tokens like [1/*c*/2] never fuse)
    if (ch === "/" && next === "*") {
      i += 2;
      let sawNewline = false;
      let closed = false;
      while (i < len) {
        if (trimmed[i] === "*" && trimmed[i + 1] === "/") {
          closed = true;
          i += 2;
          break;
        }
        if (trimmed[i] === "\n") sawNewline = true;
        i += 1;
      }
      if (!closed) {
        throw new Error("未闭合的块级注释。");
      }
      pass1 += sawNewline ? "\n" : " ";
      continue;
    }

    pass1 += ch;
    i += 1;
  }

  // Pass 2: Quote unquoted object keys and strip trailing commas outside strings
  const pass2Chunks: string[] = [];
  let lastNonWs = "";
  let j = 0;
  const p1Len = pass1.length;

  while (j < p1Len) {
    const ch = pass1[j];

    // Copy double-quoted string verbatim
    if (ch === '"') {
      const strStart = j;
      j += 1;
      while (j < p1Len) {
        const sCh = pass1[j];
        j += 1;
        if (sCh === "\\" && j < p1Len) {
          j += 1;
        } else if (sCh === '"') {
          break;
        }
      }
      pass2Chunks.push(pass1.slice(strStart, j));
      for (let k = j - 1; k >= strStart; k -= 1) {
        if (!/\s/.test(pass1[k])) {
          lastNonWs = pass1[k];
          break;
        }
      }
      continue;
    }

    // Remove trailing comma before } or ], preserving invalid lone commas in `{,}` / `[,]` / `[1,,]`
    if (ch === ",") {
      let look = j + 1;
      while (look < p1Len && /\s/.test(pass1[look])) {
        look += 1;
      }
      if (
        (pass1[look] === "}" || pass1[look] === "]") &&
        lastNonWs !== "" &&
        lastNonWs !== "{" &&
        lastNonWs !== "[" &&
        lastNonWs !== ","
      ) {
        j += 1;
        continue;
      }
      pass2Chunks.push(ch);
      lastNonWs = ",";
      j += 1;
      continue;
    }

    // Quote unquoted object key after { or , (e.g. { foo_bar: 1 })
    if (/[A-Za-z_$]/.test(ch)) {
      if (lastNonWs === "{" || lastNonWs === ",") {
        let end = j + 1;
        while (end < p1Len && /[A-Za-z0-9_$-]/.test(pass1[end])) {
          end += 1;
        }
        let colonLook = end;
        while (colonLook < p1Len && /\s/.test(pass1[colonLook])) {
          colonLook += 1;
        }
        if (pass1[colonLook] === ":") {
          pass2Chunks.push(`"${pass1.slice(j, end)}"`);
          lastNonWs = '"';
          j = end;
          continue;
        }
      }
    }

    pass2Chunks.push(ch);
    if (!/\s/.test(ch)) {
      lastNonWs = ch;
    }
    j += 1;
  }

  const pass2 = pass2Chunks.join("");
  const parsed: unknown = parseJsonLossless(pass2);
  return stringifyJsonLossless(parsed, 2);
}

export function isEscapedJsonStringPayload(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed.startsWith('"') || !trimmed.endsWith('"')) return false;
  try {
    const first: unknown = JSON.parse(trimmed);
    if (typeof first !== "string") return false;
    const inner = first.trim();
    if (!inner.startsWith("{") && !inner.startsWith("[") && !inner.startsWith('"')) {
      return false;
    }
    const { layers } = smartUnescapeJson(trimmed);
    return layers > 0;
  } catch {
    return false;
  }
}

export function diagnoseJsonSyntax(
  text: string,
  filePath?: string,
  options?: { disallowJsonl?: boolean },
): JsonDiagnostic | null {
  if (!text.trim()) return null;

  const detectedDialect = detectJsonDialectCore(filePath, text);
  const dialect = options?.disallowJsonl && detectedDialect === "jsonl" ? "json" : detectedDialect;
  if (dialect === "jsonl") {
    const lines = text.split(/\r?\n/);
    let runningOffset = 0;
    for (let i = 0; i < lines.length; i += 1) {
      const rawLine = lines[i];
      const trimmedLine = rawLine.trim();
      if (trimmedLine) {
        try {
          JSON.parse(trimmedLine);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const leadingWs = rawLine.length - rawLine.trimStart().length;
          const offset = runningOffset + leadingWs;
          return {
            line: i + 1,
            column: leadingWs + 1,
            offset,
            endOffset: Math.min(text.length, runningOffset + Math.max(leadingWs + 1, rawLine.length)),
            message,
          };
        }
      }
      runningOffset += rawLine.length + (text[runningOffset + rawLine.length] === "\r" ? 2 : 1);
    }
    return null;
  }

  const isExplicitJsonc =
    dialect === "jsonc" || Boolean(filePath && (isJsoncPath(filePath) || isKnownJsoncFilePath(filePath)));
  const allowJsoncFallback = isExplicitJsonc || hasJsoncCommentOutsideString(text);
  const strippedTarget = allowJsoncFallback ? stripJsoncCommentsAndTrailingCommas(text, true) : text;
  const isJsonc = allowJsoncFallback;
  const parseTarget = isJsonc ? strippedTarget : text;

  try {
    JSON.parse(parseTarget);
    return null;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const strippedOffset = parseErrorOffset(parseTarget, message);
    const { line, column } = offsetToLineColumn(parseTarget, strippedOffset);
    const offset = isJsonc ? lineColumnToOffset(text, line, column) : strippedOffset;
    const endOffset = Math.min(text.length, Math.max(offset + 1, offset));

    let repairHint: "unescape" | "repair" | undefined;
    try {
      const unescaped = smartUnescapeJson(text);
      if (unescaped.layers > 0) {
        repairHint = "unescape";
      }
    } catch {
      // Not an escaped JSON payload
    }
    if (!repairHint) {
      try {
        repairDirtyJson(text);
        repairHint = "repair";
      } catch {
        // Not auto-repairable
      }
    }

    return {
      line,
      column,
      offset,
      endOffset,
      message,
      repairHint,
    };
  }
}

interface StackFrame {
  kind: "object" | "array";
  openOffset: number;
  currentKey?: string;
  currentKeyOffset?: number;
  expectingValue: boolean;
  arrayIndex: number;
  arrayItemOffset: number;
}

export interface JsonlLineRecordIndex {
  lineStarts: number[];
  recordIdxBeforeLine: Int32Array;
}

/**
 * Precomputes line start offsets and cumulative valid JSONL record counts so cursor moves
 * resolve JSONL breadcrumbs in O(log L) without re-parsing preceding lines per keystroke.
 */
export function buildJsonlLineRecordIndex(text: string): JsonlLineRecordIndex {
  const lines = text.split("\n");
  const lineStarts = new Array<number>(lines.length);
  const recordIdxBeforeLine = new Int32Array(lines.length);
  let lineStart = 0;
  let validBefore = 0;
  for (let li = 0; li < lines.length; li += 1) {
    lineStarts[li] = lineStart;
    recordIdxBeforeLine[li] = validBefore;
    const rawLine = lines[li];
    const trimmed = rawLine.trim();
    if (trimmed) {
      try {
        JSON.parse(trimmed);
        validBefore += 1;
      } catch {
        // Skip invalid JSONL lines to stay aligned with parseJsonlDocument records[] indices
      }
    }
    lineStart += rawLine.length + 1;
  }
  return { lineStarts, recordIdxBeforeLine };
}

/**
 * Computes the sticky JSONPath breadcrumb trail at a given character offset in JSON source text.
 * Resilient to partial/invalid JSON after the cursor so it remains live while editing.
 */
export function jsonPathAtOffset(
  text: string,
  offset: number,
  isJsonl = false,
  jsonlIndex?: JsonlLineRecordIndex,
): JsonPathSegment[] {
  if (isJsonl) {
    const clamped = Math.max(0, Math.min(offset, text.length));
    const idxData = jsonlIndex ?? buildJsonlLineRecordIndex(text);
    const { lineStarts, recordIdxBeforeLine } = idxData;
    if (lineStarts.length === 0) {
      return [{ label: "$", path: "$", offset: 0, isArrayItem: false }];
    }
    // Binary search for line containing `clamped`
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= clamped) lo = mid;
      else hi = mid - 1;
    }
    const li = lo;
    const lineStart = lineStarts[li];
    const lineEnd = li + 1 < lineStarts.length ? lineStarts[li + 1] - 1 : text.length;
    const rawLine = text.slice(lineStart, lineEnd);
    if (!rawLine.trim()) {
      return [{ label: "$", path: "$", offset: 0, isArrayItem: false }];
    }
    const validBefore = recordIdxBeforeLine[li];
    const inner = jsonPathAtOffset(rawLine, Math.max(0, clamped - lineStart), false);
    const recordPrefix = `$[${validBefore}]`;
    const firstNonWs = rawLine.search(/\S/);
    const recordOffset = lineStart + (firstNonWs >= 0 ? firstNonWs : 0);
    const mapped: JsonPathSegment[] = [
      { label: "$", path: "$", offset: 0, isArrayItem: false },
      { label: `[${validBefore}]`, path: recordPrefix, offset: recordOffset, isArrayItem: true },
    ];
    for (let k = 1; k < inner.length; k += 1) {
      const seg = inner[k];
      const suffix = seg.path.startsWith("$") ? seg.path.slice(1) : seg.path;
      mapped.push({
        ...seg,
        path: `${recordPrefix}${suffix}`,
        offset: lineStart + seg.offset,
      });
    }
    return mapped;
  }
  const limit = Math.max(0, Math.min(offset, text.length));
  const stack: StackFrame[] = [];
  let rootOffset = 0;

  // Skip leading whitespace for root offset
  while (rootOffset < text.length && /\s/.test(text[rootOffset])) {
    rootOffset += 1;
  }

  let i = rootOffset;
  while (i < limit) {
    const ch = text[i];

    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    // Skip JSONC line & block comments outside strings
    if (ch === "/" && text[i + 1] === "/") {
      i += 2;
      while (i < text.length && text[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      i += 2;
      while (i + 1 < text.length && !(text[i] === "*" && text[i + 1] === "/")) i += 1;
      i = Math.min(text.length, i + 2);
      continue;
    }

    // String token (either object key or string value)
    if (ch === '"') {
      const strStart = i;
      i += 1;
      while (i < text.length) {
        const sCh = text[i];
        i += 1;
        if (sCh === "\\" && i < text.length) {
          i += 1;
        } else if (sCh === '"') {
          break;
        }
      }
      const strEnd = i;
      const top = stack.at(-1);
      if (top && top.kind === "object" && !top.expectingValue) {
        // Peek ahead for ':' to confirm this string is an object key
        let colonLook = strEnd;
        while (colonLook < text.length && /\s/.test(text[colonLook])) {
          colonLook += 1;
        }
        if (text[colonLook] === ":") {
          let parsedKey = text.slice(strStart + 1, Math.max(strStart + 1, strEnd - 1));
          try {
            parsedKey = JSON.parse(text.slice(strStart, strEnd)) as string;
          } catch {
            // Keep raw key slice if string is currently being typed
          }
          top.currentKey = parsedKey;
          top.currentKeyOffset = strStart;
        }
      }
      continue;
    }

    if (ch === "{") {
      stack.push({
        kind: "object",
        openOffset: i,
        expectingValue: false,
        arrayIndex: 0,
        arrayItemOffset: i + 1,
      });
      i += 1;
      continue;
    }

    if (ch === "[") {
      stack.push({
        kind: "array",
        openOffset: i,
        expectingValue: true,
        arrayIndex: 0,
        arrayItemOffset: i + 1,
      });
      i += 1;
      continue;
    }

    if (ch === "}" || ch === "]") {
      if (stack.length > 0) {
        stack.pop();
      }
      i += 1;
      continue;
    }

    if (ch === ":") {
      const top = stack.at(-1);
      if (top && top.kind === "object") {
        top.expectingValue = true;
      }
      i += 1;
      continue;
    }

    if (ch === ",") {
      const top = stack.at(-1);
      if (top) {
        if (top.kind === "object") {
          top.currentKey = undefined;
          top.currentKeyOffset = undefined;
          top.expectingValue = false;
        } else {
          top.arrayIndex += 1;
          top.arrayItemOffset = i + 1;
        }
      }
      i += 1;
      continue;
    }

    i += 1;
  }

  const segments: JsonPathSegment[] = [
    { label: "$", path: "$", offset: rootOffset, isArrayItem: false },
  ];
  let currentPath = "$";

  for (const frame of stack) {
    if (frame.kind === "object" && frame.currentKey !== undefined) {
      currentPath = formatSegmentPath(currentPath, frame.currentKey, false);
      segments.push({
        label: frame.currentKey,
        path: currentPath,
        offset: frame.currentKeyOffset ?? frame.openOffset,
        isArrayItem: false,
      });
    } else if (frame.kind === "array") {
      // Check if array has at least one token started before cursor
      const slice = text.slice(frame.openOffset + 1, limit).trim();
      if (slice.length > 0) {
        currentPath = formatSegmentPath(currentPath, frame.arrayIndex, true);
        segments.push({
          label: `[${frame.arrayIndex}]`,
          path: currentPath,
          offset: frame.arrayItemOffset,
          isArrayItem: true,
        });
      }
    }
  }

  return segments;
}

/* ============================================================================
   Module 2: Path Mutation, Container Smart Summaries & Semantic Value Chips
   ============================================================================ */

export function detectJsonIndent(text: string): number | string | undefined {
  if (!text.trim().includes("\n")) return undefined;
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    const match = /^(\t+| +)\S/.exec(line);
    if (!match) continue;
    const indent = match[1];
    if (indent.startsWith("\t")) return "\t";
    const width = indent.length;
    if (width >= 1 && width <= 8) return width;
  }
  return 2;
}

export function setJsonValueAtPath(
  root: unknown,
  segments: readonly (string | number)[],
  nextValue: unknown,
): unknown {
  if (segments.length === 0) return nextValue;
  const [head, ...rest] = segments;

  if (Array.isArray(root)) {
    const index = typeof head === "number" ? head : Number.parseInt(String(head), 10);
    if (!Number.isInteger(index) || index < 0 || index >= root.length) {
      return root;
    }
    const copy = root.slice();
    copy[index] = rest.length === 0 ? nextValue : setJsonValueAtPath(copy[index], rest, nextValue);
    return copy;
  }

  if (isPlainObject(root)) {
    const key = String(head);
    const copy: Record<string, unknown> = { ...root };
    const existingChild = getOwnProp(copy, key);
    setOwnProp(
      copy,
      key,
      rest.length === 0 ? nextValue : setJsonValueAtPath(existingChild, rest, nextValue),
    );
    return copy;
  }

  return root;
}

export function formatJsonWithDetectedIndent(originalText: string, data: unknown): string {
  const indent = detectJsonIndent(originalText);
  const eol = originalText.includes("\r\n") ? "\r\n" : "\n";
  const trailingEol = /\r?\n$/.test(originalText) ? eol : "";
  let formatted = stringifyJsonLossless(data, indent);
  if (eol === "\r\n") {
    formatted = formatted.replace(/\n/g, "\r\n");
  }
  return `${formatted}${trailingEol}`;
}

export interface JsonContainerSummaryChip {
  key?: string;
  value: string;
  kind: "id" | "text" | "meta";
}

const SUMMARY_ID_KEYS = [
  "id",
  "node_id",
  "nodeid",
  "code",
  "text_code",
  "key",
  "_id",
  "uid",
  "uuid",
  "order_id",
  "orderid",
  "user_id",
  "userid",
  "item_id",
  "itemid",
  "quest_id",
  "questid",
];

const SUMMARY_TITLE_KEYS = [
  "speaker",
  "character",
  "actor",
  "npc",
  "name",
  "title",
  "label",
  "display_name",
  "displayname",
  "username",
  "user_name",
  "nickname",
  "subject",
  "event",
];

const SUMMARY_META_KEYS = [
  "type",
  "kind",
  "status",
  "state",
  "role",
  "action",
  "text",
  "message",
  "msg",
  "content",
  "desc",
  "description",
  "next",
  "next_id",
  "nextid",
  "target",
];

function formatSummaryScalar(val: unknown, maxLen = 26): string | null {
  if (val === null || val === undefined) return null;
  const rawBig = unwrapRawBigIntSentinel(val);
  if (rawBig !== null) return rawBig;
  if (typeof val === "string") {
    const compact = val.replace(/\s+/g, " ").trim();
    if (!compact) return null;
    return compact.length > maxLen ? `${compact.slice(0, maxLen - 1)}…` : compact;
  }
  if (typeof val === "number" || typeof val === "boolean") {
    return String(val);
  }
  return null;
}

function pickFromPriorityKeys(
  obj: Record<string, unknown>,
  lowerMap: Map<string, string>,
  priorityKeys: readonly string[],
  usedKeys: Set<string>,
): { key: string; value: string } | null {
  for (const candidate of priorityKeys) {
    const actualKey = lowerMap.get(candidate);
    if (!actualKey || usedKeys.has(actualKey)) continue;
    const formatted = formatSummaryScalar(obj[actualKey]);
    if (formatted !== null) {
      usedKeys.add(actualKey);
      return { key: actualKey, value: formatted };
    }
  }
  return null;
}

export function summarizeJsonContainer(
  val: Record<string, unknown> | unknown[],
): JsonContainerSummaryChip[] {
  if (Array.isArray(val)) {
    if (val.length === 0) return [];

    // Primitive array preview
    const primitiveSamples: string[] = [];
    let allScalarSample = true;
    for (let i = 0; i < Math.min(val.length, 3); i += 1) {
      const formatted = formatSummaryScalar(val[i], 18);
      if (formatted === null) {
        allScalarSample = false;
        break;
      }
      primitiveSamples.push(
        typeof val[i] === "string" && !isRawBigIntSentinel(val[i]) ? `"${formatted}"` : formatted,
      );
    }
    if (allScalarSample && primitiveSamples.length > 0) {
      const suffix = val.length > primitiveSamples.length ? `, +${val.length - primitiveSamples.length}` : "";
      return [{ value: `${primitiveSamples.join(", ")}${suffix}`, kind: "meta" }];
    }

    // Object array preview: extract primary labels of first 2 objects
    const itemLabels: string[] = [];
    for (let i = 0; i < Math.min(val.length, 2); i += 1) {
      const item = val[i];
      if (!isPlainObject(item)) continue;
      const sourceObj = isPlainObject(item._source) ? item._source : item;
      const lowerMap = new Map<string, string>();
      for (const k of Object.keys(sourceObj)) {
        const lower = k.toLowerCase();
        if (!lowerMap.has(lower)) lowerMap.set(lower, k);
      }
      const used = new Set<string>();
      const primary =
        pickFromPriorityKeys(sourceObj, lowerMap, SUMMARY_ID_KEYS, used) ??
        pickFromPriorityKeys(sourceObj, lowerMap, SUMMARY_TITLE_KEYS, used) ??
        pickFromPriorityKeys(sourceObj, lowerMap, SUMMARY_META_KEYS, used);
      if (primary) {
        itemLabels.push(primary.value);
      }
    }
    if (itemLabels.length > 0) {
      const suffix = val.length > itemLabels.length ? ", …" : "";
      return [{ value: `${itemLabels.join(", ")}${suffix}`, kind: "meta" }];
    }

    const firstObj = val.find(isPlainObject);
    if (firstObj) {
      const keys = Object.keys(firstObj).slice(0, 3);
      if (keys.length > 0) {
        const suffix = Object.keys(firstObj).length > 3 ? ", …" : "";
        return [{ value: `{ ${keys.join(", ")}${suffix} }`, kind: "meta" }];
      }
    }
    return [];
  }

  // Plain Object
  const chips: JsonContainerSummaryChip[] = [];
  const used = new Set<string>();

  // Special handling for Elasticsearch hit envelopes: { _id, _source: { ... } }
  if (isPlainObject(val._source)) {
    const idVal = formatSummaryScalar(val._id);
    if (idVal !== null) {
      chips.push({ key: "_id", value: idVal, kind: "id" });
    }
    const sourceChips = summarizeJsonContainer(val._source);
    for (const chip of sourceChips) {
      if (chips.length >= 3) break;
      chips.push(chip);
    }
    if (chips.length > 0) return chips;
  }

  const lowerMap = new Map<string, string>();
  for (const k of Object.keys(val)) {
    const lower = k.toLowerCase();
    if (!lowerMap.has(lower)) lowerMap.set(lower, k);
  }

  const idMatch = pickFromPriorityKeys(val, lowerMap, SUMMARY_ID_KEYS, used);
  if (idMatch) {
    chips.push({ key: idMatch.key, value: idMatch.value, kind: "id" });
  }

  const titleMatch = pickFromPriorityKeys(val, lowerMap, SUMMARY_TITLE_KEYS, used);
  if (titleMatch) {
    chips.push({ key: titleMatch.key, value: titleMatch.value, kind: "text" });
  }

  const metaMatch = pickFromPriorityKeys(val, lowerMap, SUMMARY_META_KEYS, used);
  if (metaMatch) {
    chips.push({ key: metaMatch.key, value: metaMatch.value, kind: "meta" });
  }

  // Fallback to first primitive fields when fewer than 2 priority fields matched
  if (chips.length < 2) {
    for (const [key, fieldVal] of Object.entries(val)) {
      if (chips.length >= 2) break;
      if (used.has(key)) continue;
      const formatted = formatSummaryScalar(fieldVal, 22);
      if (formatted === null) continue;
      used.add(key);
      chips.push({ key, value: formatted, kind: "meta" });
    }
  }

  return chips.slice(0, 3);
}

export interface TimestampMeta {
  raw: number | string;
  ms: number;
  unit: "s" | "ms";
  localText: string;
  isoText: string;
}

const MIN_UNIX_SEC = 946_684_800; // 2000-01-01T00:00:00Z
const MAX_UNIX_SEC = 4_102_444_800; // 2100-01-01T00:00:00Z
const MIN_UNIX_MS = MIN_UNIX_SEC * 1000;
const MAX_UNIX_MS = MAX_UNIX_SEC * 1000;

const NON_TIMESTAMP_KEY_RE =
  /(phone|mobile|tel|fax|zip|postal|isbn|barcode|sku|qq|wechat|card|bank|account|port|price|amount|money|salary|score|hp|mp|atk|def|exp|gold|coin|damage|level|lv|weight|height|width|size|length|count|total|limit|offset|page)/i;
const POSITIVE_TIMESTAMP_KEY_RE =
  /(time|date|at$|ts$|timestamp|expire|ttl|created|updated|modified|deleted|start|end|begin|finish|login|last|birth|publish|schedule)/i;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function pad3(n: number): string {
  return String(n).padStart(3, "0");
}

export function detectUnixTimestamp(
  val: unknown,
  keyName?: string | number,
): TimestampMeta | null {
  if (
    typeof keyName === "string" &&
    NON_TIMESTAMP_KEY_RE.test(keyName) &&
    !POSITIVE_TIMESTAMP_KEY_RE.test(keyName)
  ) {
    return null;
  }

  let numeric: number;
  let unit: "s" | "ms" | null = null;

  if (typeof val === "number") {
    if (!Number.isFinite(val) || !Number.isInteger(val)) return null;
    if (val >= MIN_UNIX_SEC && val <= MAX_UNIX_SEC) {
      numeric = val * 1000;
      unit = "s";
    } else if (val >= MIN_UNIX_MS && val <= MAX_UNIX_MS) {
      numeric = val;
      unit = "ms";
    } else {
      return null;
    }
  } else if (typeof val === "string") {
    const trimmed = val.trim();
    if (/^\d{10}$/.test(trimmed)) {
      const sec = Number.parseInt(trimmed, 10);
      if (sec < MIN_UNIX_SEC || sec > MAX_UNIX_SEC) return null;
      numeric = sec * 1000;
      unit = "s";
    } else if (/^\d{13}$/.test(trimmed)) {
      const msVal = Number.parseInt(trimmed, 10);
      if (msVal < MIN_UNIX_MS || msVal > MAX_UNIX_MS) return null;
      numeric = msVal;
      unit = "ms";
    } else {
      return null;
    }
  } else {
    return null;
  }

  const date = new Date(numeric);
  if (Number.isNaN(date.getTime())) return null;

  const base = `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
  const localText =
    unit === "ms" && date.getMilliseconds() !== 0
      ? `${base}.${pad3(date.getMilliseconds())}`
      : base;

  return {
    raw: val,
    ms: numeric,
    unit,
    localText,
    isoText: date.toISOString(),
  };
}

export interface EmbeddedJsonMeta {
  parsed: unknown;
  formatted: string;
  kind: "object" | "array";
  count: number;
  layers: number;
}

export function detectEmbeddedJsonString(val: unknown): EmbeddedJsonMeta | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  if (trimmed.length < 2) return null;
  const first = trimmed[0];
  const last = trimmed[trimmed.length - 1];
  const looksJsonLike =
    (first === "{" && last === "}") ||
    (first === "[" && last === "]") ||
    (first === '"' && last === '"');
  if (!looksJsonLike) return null;

  let current: unknown = trimmed;
  let layers = 0;

  while (typeof current === "string" && layers < 3) {
    const candidate = current.trim();
    if (!candidate) break;
    const cFirst = candidate[0];
    const cLast = candidate[candidate.length - 1];
    if (
      !(cFirst === "{" && cLast === "}") &&
      !(cFirst === "[" && cLast === "]") &&
      !(cFirst === '"' && cLast === '"')
    ) {
      break;
    }
    try {
      current = parseJsonLossless(candidate);
      layers += 1;
    } catch {
      break;
    }
  }

  if (layers === 0 || current === null || typeof current !== "object") {
    return null;
  }

  const count = Array.isArray(current)
    ? current.length
    : Object.keys(current as Record<string, unknown>).length;
  return {
    parsed: current,
    formatted: stringifyJsonLossless(current, 2),
    kind: Array.isArray(current) ? "array" : "object",
    count,
    layers,
  };
}

export function reEscapeEmbeddedJson(editedText: string, layers: number): string {
  const cleaned = hasJsoncCommentOutsideString(editedText)
    ? stripJsoncCommentsAndTrailingCommas(editedText)
    : editedText;
  const parsed: unknown = parseJsonLossless(cleaned);
  let encoded = stringifyJsonLossless(parsed);
  const depth = Math.max(1, Math.min(layers, 5));
  for (let i = 1; i < depth; i += 1) {
    encoded = JSON.stringify(encoded);
  }
  return encoded;
}

export interface HexColorMeta {
  raw: string;
  cssColor: string;
  hex6: string;
  alphaHex?: string;
  shorthand: boolean;
  uppercase: boolean;
}

const HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

export function detectHexColor(val: unknown): HexColorMeta | null {
  if (typeof val !== "string") return null;
  const match = HEX_COLOR_RE.exec(val);
  if (!match) return null;
  const digits = match[1];
  const lettersOnly = digits.replace(/[^a-fA-F]/g, "");
  const uppercase = lettersOnly.length > 0 && lettersOnly === lettersOnly.toUpperCase();

  let r: string;
  let g: string;
  let b: string;
  let alphaHex: string | undefined;
  let shorthand = false;

  if (digits.length === 3 || digits.length === 4) {
    shorthand = true;
    r = digits[0] + digits[0];
    g = digits[1] + digits[1];
    b = digits[2] + digits[2];
    if (digits.length === 4) {
      alphaHex = (digits[3] + digits[3]).toLowerCase();
    }
  } else {
    r = digits.slice(0, 2);
    g = digits.slice(2, 4);
    b = digits.slice(4, 6);
    if (digits.length === 8) {
      alphaHex = digits.slice(6, 8).toLowerCase();
    }
  }

  const hex6 = `#${r}${g}${b}`.toLowerCase();
  const cssColor = alphaHex ? `${hex6}${alphaHex}` : hex6;

  return {
    raw: val,
    cssColor,
    hex6,
    alphaHex,
    shorthand,
    uppercase,
  };
}

export function applyHexColorPick(meta: HexColorMeta, pickedHex6: string): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(pickedHex6) ? pickedHex6.toLowerCase() : meta.hex6;
  const combined = meta.alphaHex ? `${clean}${meta.alphaHex}` : clean;
  return meta.uppercase ? combined.toUpperCase() : combined.toLowerCase();
}

/* ============================================================================
   Module 4: In-Place Visual Tree Editor Operations (Clone, Skeleton, Rename, Delete)
   ============================================================================ */

export type JsonValueKind = "string" | "number" | "boolean" | "null" | "object" | "array";

export function getJsonValueKind(val: unknown): JsonValueKind {
  if (val === null) return "null";
  if (Array.isArray(val)) return "array";
  if (typeof val === "object") return "object";
  if (typeof val === "number" || isRawBigIntSentinel(val)) return "number";
  if (typeof val === "boolean") return "boolean";
  return "string";
}

export function convertJsonValueType(current: unknown, target: JsonValueKind): unknown {
  const rawBig = unwrapRawBigIntSentinel(current);
  if (target === "null") return null;
  if (target === "object") return isPlainObject(current) ? current : {};
  if (target === "array") return Array.isArray(current) ? current : [];
  if (target === "boolean") {
    if (typeof current === "boolean") return current;
    if (rawBig !== null) return BigInt(rawBig) !== 0n;
    if (typeof current === "string") return current.trim().toLowerCase() === "true";
    return Boolean(current);
  }
  if (target === "number") {
    if (typeof current === "number" || rawBig !== null) return current;
    if (typeof current === "boolean") return current ? 1 : 0;
    const trimmed = String(current ?? "").trim();
    const normalizedInt = /^\+\d/.test(trimmed) ? trimmed.slice(1) : trimmed;
    if (isUnsafeJsonIntToken(normalizedInt)) return wrapRawBigIntSentinel(normalizedInt);
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  // string
  if (rawBig !== null) return rawBig;
  if (typeof current === "string") return current;
  if (current === null || current === undefined) return "";
  return typeof current === "object" ? stringifyJsonLossless(current) : String(current);
}

function deepCloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function incrementSmartToken(raw: string, existing: ReadonlySet<string>): string {
  return incrementSmartTokenBigInt(raw, existing);
}

const SMART_INCREMENT_ID_KEYS = new Set(["id", "node_id", "nodeid", "code", "text_code", "key"]);

function smartIncrementObjectIds(
  cloned: Record<string, unknown>,
  siblingObjects: Record<string, unknown>[],
): void {
  for (const [key, val] of Object.entries(cloned)) {
    if (!SMART_INCREMENT_ID_KEYS.has(key.toLowerCase())) continue;

    const rawBig = unwrapRawBigIntSentinel(val);
    if (rawBig !== null) {
      let maxBig = BigInt(rawBig);
      for (const sib of siblingObjects) {
        const sv = sib[key];
        const sibBig = unwrapRawBigIntSentinel(sv);
        if (sibBig !== null) {
          const parsedBig = BigInt(sibBig);
          if (parsedBig > maxBig) maxBig = parsedBig;
        } else if (typeof sv === "number" && Number.isSafeInteger(sv)) {
          const parsedBig = BigInt(sv);
          if (parsedBig > maxBig) maxBig = parsedBig;
        }
      }
      const nextStr = (maxBig + 1n).toString();
      cloned[key] = isUnsafeJsonIntToken(nextStr) ? wrapRawBigIntSentinel(nextStr) : Number(nextStr);
    } else if (typeof val === "number" && Number.isSafeInteger(val)) {
      let maxVal = val;
      for (const sib of siblingObjects) {
        const sv = sib[key];
        if (typeof sv === "number" && Number.isSafeInteger(sv) && sv > maxVal) {
          maxVal = sv;
        }
      }
      if (maxVal < Number.MAX_SAFE_INTEGER) {
        cloned[key] = maxVal + 1;
      }
    } else if (typeof val === "string" && !isRawBigIntSentinel(val) && val.trim().length > 0) {
      const existing = new Set<string>([val]);
      for (const sib of siblingObjects) {
        if (typeof sib[key] === "string" && !isRawBigIntSentinel(sib[key])) {
          existing.add(sib[key] as string);
        }
      }
      cloned[key] = incrementSmartToken(val, existing);
    }
  }
}

export function getJsonValueAtPath(
  root: unknown,
  segments: readonly (string | number)[],
): unknown {
  let curr: unknown = root;
  for (const seg of segments) {
    if (Array.isArray(curr) && typeof seg === "number") {
      curr = curr[seg];
    } else if (isPlainObject(curr)) {
      const key = String(seg);
      curr = Object.prototype.hasOwnProperty.call(curr, key) ? curr[key] : undefined;
    } else {
      return undefined;
    }
  }
  return curr;
}

export function deleteJsonNodeAtPath(
  root: unknown,
  segments: readonly (string | number)[],
): unknown {
  if (segments.length === 0) return root;
  const parentSegments = segments.slice(0, -1);
  const targetKey = segments[segments.length - 1];
  const parent = getJsonValueAtPath(root, parentSegments);

  if (Array.isArray(parent) && typeof targetKey === "number") {
    const nextArr = parent.filter((_, i) => i !== targetKey);
    return setJsonValueAtPath(root, parentSegments, nextArr);
  }
  if (isPlainObject(parent)) {
    const keyStr = String(targetKey);
    const nextObj: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(parent)) {
      if (k !== keyStr) setOwnProp(nextObj, k, v);
    }
    return setJsonValueAtPath(root, parentSegments, nextObj);
  }
  return root;
}

export function moveArrayItemInJson(
  root: unknown,
  parentSegments: readonly (string | number)[],
  fromIndex: number,
  toIndex: number,
): unknown {
  const parent = getJsonValueAtPath(root, parentSegments);
  if (!Array.isArray(parent)) return root;
  if (
    fromIndex < 0 ||
    fromIndex >= parent.length ||
    toIndex < 0 ||
    toIndex >= parent.length ||
    fromIndex === toIndex
  ) {
    return root;
  }
  const nextArr = [...parent];
  const [moved] = nextArr.splice(fromIndex, 1);
  nextArr.splice(toIndex, 0, moved);
  return setJsonValueAtPath(root, parentSegments, nextArr);
}

export function renameJsonKeyAtPath(
  root: unknown,
  parentSegments: readonly (string | number)[],
  oldKey: string,
  newKey: string,
): { nextRoot: unknown; error?: string } {
  if (newKey === oldKey) return { nextRoot: root };
  const trimmed = newKey.trim();
  if (!trimmed) return { nextRoot: root, error: "empty" };
  if (trimmed === oldKey) return { nextRoot: root };

  const parent = getJsonValueAtPath(root, parentSegments);
  if (!isPlainObject(parent)) return { nextRoot: root, error: "invalid" };
  if (Object.prototype.hasOwnProperty.call(parent, trimmed)) {
    return { nextRoot: root, error: "duplicate" };
  }

  const nextObj: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(parent)) {
    setOwnProp(nextObj, k === oldKey ? trimmed : k, v);
  }
  return { nextRoot: setJsonValueAtPath(root, parentSegments, nextObj) };
}

export function addJsonObjectField(
  root: unknown,
  parentSegments: readonly (string | number)[],
  key: string,
  value: unknown,
): { nextRoot: unknown; error?: string } {
  const trimmed = key.trim();
  if (!trimmed) return { nextRoot: root, error: "empty" };
  const parent = getJsonValueAtPath(root, parentSegments);
  if (!isPlainObject(parent)) return { nextRoot: root, error: "invalid" };
  if (Object.prototype.hasOwnProperty.call(parent, trimmed)) {
    return { nextRoot: root, error: "duplicate" };
  }
  const nextObj: Record<string, unknown> = { ...parent };
  setOwnProp(nextObj, trimmed, value);
  return { nextRoot: setJsonValueAtPath(root, parentSegments, nextObj) };
}

function buildSkeletonFromSample(sample: unknown, siblings: Record<string, unknown>[]): unknown {
  if (sample === null) return null;
  if (isRawBigIntSentinel(sample) || typeof sample === "number") return 0;
  if (typeof sample === "string") return "";
  if (typeof sample === "boolean") return false;
  if (Array.isArray(sample)) return [];
  if (isPlainObject(sample)) {
    const skel: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(sample)) {
      if (SMART_INCREMENT_ID_KEYS.has(k.toLowerCase()) && (typeof v === "number" || typeof v === "string")) {
        setOwnProp(skel, k, v);
      } else if (isRawBigIntSentinel(v) || typeof v === "number") {
        setOwnProp(skel, k, 0);
      } else if (typeof v === "string") {
        setOwnProp(skel, k, "");
      } else if (typeof v === "boolean") {
        setOwnProp(skel, k, false);
      } else if (Array.isArray(v)) {
        setOwnProp(skel, k, []);
      } else if (isPlainObject(v)) {
        setOwnProp(skel, k, buildSkeletonFromSample(v, []));
      } else {
        setOwnProp(skel, k, null);
      }
    }
    smartIncrementObjectIds(skel, siblings);
    return skel;
  }
  return "";
}

export function appendJsonArrayItem(
  root: unknown,
  arraySegments: readonly (string | number)[],
  preferObjectTemplate = false,
): { nextRoot: unknown; newIndex: number } {
  const parent = getJsonValueAtPath(root, arraySegments);
  if (!Array.isArray(parent)) return { nextRoot: root, newIndex: -1 };

  const siblingObjects = parent.filter(isPlainObject);
  const sample = preferObjectTemplate ? siblingObjects.at(-1) : parent.at(-1);
  const newItem =
    sample !== undefined
      ? buildSkeletonFromSample(sample, siblingObjects)
      : preferObjectTemplate
        ? {}
        : "";
  const nextArr = [...parent, newItem];
  return {
    nextRoot: setJsonValueAtPath(root, arraySegments, nextArr),
    newIndex: nextArr.length - 1,
  };
}

export function duplicateJsonNodeAtPath(
  root: unknown,
  parentSegments: readonly (string | number)[],
  keyOrIndex: string | number,
): { nextRoot: unknown; newKeyOrIndex: string | number } {
  const parent = getJsonValueAtPath(root, parentSegments);

  if (Array.isArray(parent) && typeof keyOrIndex === "number") {
    if (!Number.isInteger(keyOrIndex) || keyOrIndex < 0 || keyOrIndex >= parent.length) {
      return { nextRoot: root, newKeyOrIndex: keyOrIndex };
    }
    const item = parent[keyOrIndex];
    const cloned = deepCloneJson(item);
    if (isPlainObject(cloned)) {
      smartIncrementObjectIds(cloned, parent.filter(isPlainObject));
    }
    const insertAt = keyOrIndex + 1;
    const nextArr = [...parent.slice(0, insertAt), cloned, ...parent.slice(insertAt)];
    return {
      nextRoot: setJsonValueAtPath(root, parentSegments, nextArr),
      newKeyOrIndex: insertAt,
    };
  }

  if (isPlainObject(parent)) {
    const oldKey = String(keyOrIndex);
    if (!Object.prototype.hasOwnProperty.call(parent, oldKey)) {
      return { nextRoot: root, newKeyOrIndex: keyOrIndex };
    }
    const existingKeys = new Set(Object.keys(parent));
    const newKey = incrementSmartToken(oldKey, existingKeys);
    const cloned = deepCloneJson(parent[oldKey]);
    if (isPlainObject(cloned)) {
      const siblingObjs = Object.values(parent).filter(isPlainObject);
      smartIncrementObjectIds(cloned, siblingObjs);
    }
    // Insert right after the original key to preserve intuitive order
    const nextObj: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(parent)) {
      setOwnProp(nextObj, k, v);
      if (k === oldKey) {
        setOwnProp(nextObj, newKey, cloned);
      }
    }
    return {
      nextRoot: setJsonValueAtPath(root, parentSegments, nextObj),
      newKeyOrIndex: newKey,
    };
  }

  return { nextRoot: root, newKeyOrIndex: keyOrIndex };
}

/* ============================================================================
   Module 7: Zero-Config Homogeneity Anomaly Detector (Type Drift & Typo Keys)
   ============================================================================ */

export interface JsonStructuralAnomaly {
  kind: "type-drift" | "typo-key";
  path: string;
  parentSegments: (string | number)[];
  key: string;
  expectedType?: string;
  actualType?: string;
  suggestedKey?: string;
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 2) return 3;
  const prev = Array.from({ length: n + 1 }, (_, j) => j);
  const curr = new Array<number>(n + 1).fill(0);
  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j += 1) prev[j] = curr[j];
  }
  return prev[n];
}

function anomalyTypeLabel(val: unknown): string {
  if (val === null) return "null";
  if (Array.isArray(val)) return "array";
  if (isRawBigIntSentinel(val)) return "number";
  return typeof val;
}

export function detectJsonStructuralAnomalies(root: unknown): JsonStructuralAnomaly[] {
  const anomalies: JsonStructuralAnomaly[] = [];

  const analyzeSiblings = (
    items: { obj: Record<string, unknown>; path: string; segments: (string | number)[] }[],
  ) => {
    const total = items.length;
    if (total < 3) return;

    const keyCounts = new Map<string, number>();
    const keyTypeCounts = new Map<string, Map<string, number>>();

    for (const { obj } of items) {
      for (const [k, v] of Object.entries(obj)) {
        if (k === "$schema") continue;
        keyCounts.set(k, (keyCounts.get(k) ?? 0) + 1);
        if (v !== null && v !== undefined) {
          const t = anomalyTypeLabel(v);
          let typeMap = keyTypeCounts.get(k);
          if (!typeMap) {
            typeMap = new Map();
            keyTypeCounts.set(k, typeMap);
          }
          typeMap.set(t, (typeMap.get(t) ?? 0) + 1);
        }
      }
    }

    // 1. Dominant keys (appearing in >= 60% of siblings)
    const dominantKeys = [...keyCounts.entries()]
      .filter(([, count]) => count >= Math.max(2, Math.ceil(total * 0.6)))
      .map(([k]) => k);

    // 2. Dominant type per key (>= 75% non-null consistency & >= 3 occurrences)
    const dominantTypeByKey = new Map<string, string>();
    for (const [k, typeMap] of keyTypeCounts.entries()) {
      let sum = 0;
      let topType = "";
      let topCount = 0;
      for (const [t, c] of typeMap.entries()) {
        sum += c;
        if (c > topCount) {
          topCount = c;
          topType = t;
        }
      }
      if (sum >= 3 && topCount / sum >= 0.75 && typeMap.size > 1) {
        dominantTypeByKey.set(k, topType);
      }
    }

    for (const { obj, path, segments } of items) {
      for (const [k, v] of Object.entries(obj)) {
        if (k === "$schema") continue;
        const fieldPath = formatSegmentPath(path, k, false);

        // Check type drift
        const expectedType = dominantTypeByKey.get(k);
        if (expectedType && v !== null && v !== undefined) {
          const actualType = anomalyTypeLabel(v);
          if (actualType !== expectedType) {
            anomalies.push({
              kind: "type-drift",
              path: fieldPath,
              parentSegments: segments,
              key: k,
              expectedType,
              actualType,
            });
          }
        }

        // Check typo key: rare key (count === 1 or <= 15%) close to a dominant key absent from this object
        const freq = keyCounts.get(k) ?? 0;
        if (freq <= Math.max(1, Math.floor(total * 0.15)) && k.length >= 3) {
          const lowerK = k.toLowerCase();
          let bestMatch: string | undefined;
          let bestDist = 99;
          for (const dom of dominantKeys) {
            if (dom === k || Object.prototype.hasOwnProperty.call(obj, dom)) continue;
            const maxDist = Math.max(k.length, dom.length) >= 6 ? 2 : 1;
            const d = levenshteinDistance(lowerK, dom.toLowerCase());
            if (d <= maxDist && d < bestDist) {
              bestDist = d;
              bestMatch = dom;
            }
          }
          if (bestMatch) {
            anomalies.push({
              kind: "typo-key",
              path: fieldPath,
              parentSegments: segments,
              key: k,
              suggestedKey: bestMatch,
            });
          }
        }
      }
    }
  };

  const walk = (val: unknown, path: string, segments: (string | number)[], depth: number) => {
    if (depth > 8) return;

    if (Array.isArray(val)) {
      const objItems: { obj: Record<string, unknown>; path: string; segments: (string | number)[] }[] = [];
      val.forEach((item, idx) => {
        const childPath = formatSegmentPath(path, idx, true);
        const childSegs = [...segments, idx];
        if (isPlainObject(item)) {
          objItems.push({ obj: item, path: childPath, segments: childSegs });
        }
        walk(item, childPath, childSegs, depth + 1);
      });
      if (objItems.length >= 3) {
        analyzeSiblings(objItems);
      }
      return;
    }

    if (isPlainObject(val)) {
      const entries = Object.entries(val);
      const childObjs: { obj: Record<string, unknown>; path: string; segments: (string | number)[] }[] = [];
      for (const [k, child] of entries) {
        const childPath = formatSegmentPath(path, k, false);
        const childSegs = [...segments, k];
        if (isPlainObject(child)) {
          childObjs.push({ obj: child, path: childPath, segments: childSegs });
        }
        walk(child, childPath, childSegs, depth + 1);
      }
      if (childObjs.length >= 3 && childObjs.length / entries.length >= 0.7) {
        analyzeSiblings(childObjs);
      }
    }
  };

  walk(root, "$", [], 0);
  return anomalies;
}
