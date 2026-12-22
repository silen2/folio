/**
 * Shared low-level JSON helpers unified across json.ts, jsonFormats.ts,
 * jsonTools.ts, jsonSchema.ts, jsonTable.ts, jsonReverseGen.ts,
 * godotLocalization.ts, and csvWorkbench.ts.
 */

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export const isPlainRecord = isPlainObject;

/**
 * Defines an own enumerable writable property on `obj` without triggering
 * `Object.prototype.__proto__` setter when `key === "__proto__"`.
 */
export function setOwnProp<T extends Record<string, unknown>>(
  obj: T,
  key: string,
  value: unknown,
): T {
  Object.defineProperty(obj, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
  return obj;
}

export function getOwnProp<T = unknown>(
  obj: Record<string, unknown> | null | undefined,
  key: string,
): T | undefined {
  if (!obj || !Object.prototype.hasOwnProperty.call(obj, key)) return undefined;
  return obj[key] as T;
}

export function hasJsoncCommentOutsideString(text: string): boolean {
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "/" && (text[i + 1] === "/" || text[i + 1] === "*")) {
      return true;
    }
  }
  return false;
}

export function isKnownJsoncFilePath(filePath?: string): boolean {
  if (!filePath) return false;
  return (
    /\.jsonc$/i.test(filePath) ||
    /(?:^|[\\/])(?:tsconfig|jsconfig)(?:\.[^\\/.]+)?\.json$/i.test(filePath) ||
    /(?:^|[\\/])\.vscode[\\/][^\\/]+\.json$/i.test(filePath)
  );
}

export type JsonDialect = "json" | "jsonl" | "jsonc";

export function isContentDetectedJsonl(content: string): boolean {
  const nonEmpty = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (nonEmpty.length < 2) return false;
  const first = nonEmpty[0];
  const last = nonEmpty[nonEmpty.length - 1];
  if ((first === "[" && last === "]") || (first === "{" && last === "}")) {
    return false;
  }
  const sampleLimit = Math.min(nonEmpty.length, 10);
  let firstLineValid = false;
  let validCount = 0;
  let validContainerLines = 0;
  for (let i = 0; i < sampleLimit; i += 1) {
    const line = nonEmpty[i];
    try {
      const parsed: unknown = JSON.parse(line);
      if (parsed !== undefined) {
        if (i === 0) firstLineValid = true;
        validCount += 1;
        if (parsed && typeof parsed === "object" && (line.startsWith("{") || line.startsWith("["))) {
          validContainerLines += 1;
        }
      }
    } catch {
      // Allow some malformed lines in content-detected JSONL
    }
  }
  return (
    firstLineValid &&
    (validContainerLines >= 2 || validCount >= Math.max(2, Math.ceil(sampleLimit * 0.7)))
  );
}

export function detectJsonDialectCore(filePath?: string, text?: string): JsonDialect {
  if (filePath) {
    const lower = filePath.toLowerCase();
    if (lower.endsWith(".jsonl") || lower.endsWith(".ndjson")) return "jsonl";
    if (isKnownJsoncFilePath(filePath)) return "jsonc";
  }
  if (!text || !text.trim()) return "json";

  try {
    JSON.parse(text);
    return "json";
  } catch {
    if (hasJsoncCommentOutsideString(text)) {
      try {
        JSON.parse(stripJsoncCommentsAndTrailingCommas(text));
        return "jsonc";
      } catch {
        // Continue to JSONL check
      }
    }
    if (isContentDetectedJsonl(text)) {
      return "jsonl";
    }
  }
  return "json";
}

export function isValidJson(content: string, filePath?: string): boolean {
  if (!content.trim()) return true;
  if (filePath) {
    const lower = filePath.toLowerCase();
    if (lower.endsWith(".jsonl") || lower.endsWith(".ndjson")) {
      for (const rawLine of content.split(/\r?\n/)) {
        const t = rawLine.trim();
        if (!t) continue;
        try {
          JSON.parse(t);
        } catch {
          return false;
        }
      }
      return true;
    }
  }
  if (isKnownJsoncFilePath(filePath) || hasJsoncCommentOutsideString(content)) {
    try {
      JSON.parse(stripJsoncCommentsAndTrailingCommas(content));
      return true;
    } catch {
      return false;
    }
  }
  try {
    JSON.parse(content);
    return true;
  } catch {
    // Match detectJsonDialect's content-detected JSONL fallback so StatusBar agrees with JsonEditor
    const nonEmpty = content
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (nonEmpty.length >= 2) {
      const first = nonEmpty[0];
      const last = nonEmpty[nonEmpty.length - 1];
      const looksLikeWrappedContainer =
        (first === "[" && last === "]") || (first === "{" && last === "}");
      if (!looksLikeWrappedContainer) {
        let allValid = true;
        for (const line of nonEmpty) {
          try {
            JSON.parse(line);
          } catch {
            allValid = false;
            break;
          }
        }
        if (allValid) return true;
      }
    }
    return false;
  }
}

const IDENTIFIER_KEY_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

export function formatJsonPathSegment(
  parentPath: string,
  segment: string | number,
  isArrayIndex = typeof segment === "number",
): string {
  if (isArrayIndex || typeof segment === "number") {
    return `${parentPath}[${segment}]`;
  }
  if (IDENTIFIER_KEY_RE.test(segment)) {
    return `${parentPath}.${segment}`;
  }
  return `${parentPath}[${JSON.stringify(segment)}]`;
}

export function formatJsonPathSegments(segments: readonly (string | number)[]): string {
  let path = "$";
  for (const seg of segments) {
    path = formatJsonPathSegment(path, seg, typeof seg === "number");
  }
  return path;
}

/**
 * Strips // line comments, /* block comments *\/, and trailing commas before } or ]
 * outside JSON string literals while preserving line count (for accurate line diagnostics).
 */
export function stripJsoncCommentsAndTrailingCommas(
  input: string,
  preserveColumnWidth = false,
): string {
  let out = "";
  let inString = false;
  let escaped = false;
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    const next = input[i + 1];

    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      i += 1;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      i += 1;
      continue;
    }

    // Single-line comment //
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < input.length && input[i] !== "\n" && input[i] !== "\r") {
        i += 1;
      }
      continue;
    }

    // Block comment /* ... */
    if (ch === "/" && next === "*") {
      const startIdx = i;
      i += 2;
      let newlines = "";
      let closed = false;
      while (i < input.length) {
        if (input[i] === "*" && input[i + 1] === "/") {
          closed = true;
          i += 2;
          break;
        }
        if (input[i] === "\n") newlines += "\n";
        i += 1;
      }
      if (!closed) {
        // Leave an unclosed comment token so JSON.parse reports a real syntax error
        out += "/*";
        if (preserveColumnWidth) {
          for (let k = startIdx + 2; k < i; k += 1) {
            out += input[k] === "\n" ? "\n" : input[k] === "\r" ? "\r" : " ";
          }
        } else {
          out += newlines;
        }
      } else if (preserveColumnWidth) {
        for (let k = startIdx; k < i; k += 1) {
          out += input[k] === "\n" ? "\n" : input[k] === "\r" ? "\r" : " ";
        }
      } else {
        out += newlines || " ";
      }
      continue;
    }

    out += ch;
    i += 1;
  }

  // Strip trailing commas before ] or } (outside strings), preserving invalid lone commas in `{,}` / `[,]` / `[1,,]`
  let cleaned = "";
  let lastNonWs = "";
  inString = false;
  escaped = false;
  for (let j = 0; j < out.length; j += 1) {
    const ch = out[j];
    if (inString) {
      cleaned += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') {
        inString = false;
        lastNonWs = '"';
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      cleaned += ch;
      continue;
    }
    if (ch === ",") {
      let k = j + 1;
      while (k < out.length && /\s/.test(out[k])) k += 1;
      if (
        (out[k] === "}" || out[k] === "]") &&
        lastNonWs !== "" &&
        lastNonWs !== "{" &&
        lastNonWs !== "[" &&
        lastNonWs !== ","
      ) {
        if (preserveColumnWidth) cleaned += " ";
        continue;
      }
    }
    cleaned += ch;
    if (!/\s/.test(ch)) {
      lastNonWs = ch;
    }
  }

  return cleaned;
}

function inferNumericStepBigInt(
  prefix: string,
  width: number,
  siblings: Iterable<string>,
): bigint {
  const nums: bigint[] = [];
  for (const s of siblings) {
    if (!s.startsWith(prefix)) continue;
    const tail = s.slice(prefix.length);
    if (/^\d+$/.test(tail) && tail.length >= Math.min(width, tail.length)) {
      try {
        nums.push(BigInt(tail));
      } catch {
        // ignore unparseable tails
      }
    }
  }
  if (nums.length >= 2) {
    const unique = [...new Set(nums.map((n) => n.toString()))]
      .map((s) => BigInt(s))
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const diffs = new Set<string>();
    for (let i = 1; i < unique.length; i += 1) {
      diffs.add((unique[i] - unique[i - 1]).toString());
    }
    if (diffs.size === 1) {
      const step = BigInt([...diffs][0]);
      if (step > 0n && step <= 100n) return step;
    }
  }
  return 1n;
}

/**
 * BigInt-safe smart token incrementer that preserves leading-zero padding
 * AND exact precision on 16-20 digit Snowflake IDs (e.g. "7351982345678901234").
 */
export function incrementSmartTokenBigInt(
  raw: string,
  existing?: ReadonlySet<string>,
): string {
  const match = /^(.*?)(\d+)$/.exec(raw);
  if (match) {
    const prefix = match[1];
    const numStr = match[2];
    const width = numStr.length;
    const step = existing ? inferNumericStepBigInt(prefix, width, existing) : 1n;
    let nextNum = BigInt(numStr) + step;
    let candidate = `${prefix}${nextNum.toString().padStart(width, "0")}`;
    let guard = 0;
    while (existing && existing.has(candidate) && guard < 128) {
      nextNum += step;
      candidate = `${prefix}${nextNum.toString().padStart(width, "0")}`;
      guard += 1;
    }
    if (existing && existing.has(candidate)) {
      // Jump past the maximum numeric suffix sharing this prefix so >1,000-entry objects never collide
      let maxNum = nextNum;
      for (const key of existing) {
        if (!key.startsWith(prefix)) continue;
        const tail = key.slice(prefix.length);
        if (/^\d+$/.test(tail)) {
          try {
            const val = BigInt(tail);
            if (val > maxNum) maxNum = val;
          } catch {
            // ignore
          }
        }
      }
      nextNum = maxNum + step;
      candidate = `${prefix}${nextNum.toString().padStart(width, "0")}`;
      while (existing.has(candidate)) {
        nextNum += 1n;
        candidate = `${prefix}${nextNum.toString().padStart(width, "0")}`;
      }
    }
    return candidate;
  }

  if (!existing) {
    return raw;
  }

  let candidate = `${raw}_copy`;
  let counter = 2;
  while (existing.has(candidate)) {
    candidate = `${raw}_${counter}`;
    counter += 1;
  }
  return candidate;
}

const RAW_BIG_INT_PREFIX = "\uE000FOLIO_BIGINT:";
const RAW_BIG_INT_SUFFIX = "\uE001";
const RAW_BIG_INT_STRING_RE = /^\uE000FOLIO_BIGINT:(-?[1-9]\d{15,})\uE001$/;
const RAW_BIG_INT_JSON_QUOTED_RE = /"\uE000FOLIO_BIGINT:(-?[1-9]\d{15,})\uE001"(?!\s*:)/g;
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_BIGINT = BigInt(Number.MIN_SAFE_INTEGER);

export function isUnsafeJsonIntToken(token: string): boolean {
  if (!/^-?(?:0|[1-9]\d*)$/.test(token) || token.replace("-", "").length < 16) return false;
  try {
    const val = BigInt(token);
    return val > MAX_SAFE_BIGINT || val < MIN_SAFE_BIGINT;
  } catch {
    return false;
  }
}

export function isRawBigIntSentinel(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const m = RAW_BIG_INT_STRING_RE.exec(value);
  return Boolean(m && isUnsafeJsonIntToken(m[1]));
}

export function unwrapRawBigIntSentinel(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const m = RAW_BIG_INT_STRING_RE.exec(value);
  return m && isUnsafeJsonIntToken(m[1]) ? m[1] : null;
}

export function wrapRawBigIntSentinel(rawDigits: string): string {
  return `${RAW_BIG_INT_PREFIX}${rawDigits}${RAW_BIG_INT_SUFFIX}`;
}

/**
 * Exact numeric comparison supporting both JS numbers and lossless 64-bit integer sentinels.
 * Returns -1, 0, 1 when both operands are numeric, or null if either is non-numeric.
 */
export function compareJsonNumeric(a: unknown, b: unknown): number | null {
  const aBig = unwrapRawBigIntSentinel(a);
  const bBig = unwrapRawBigIntSentinel(b);
  const aIsNum = typeof a === "number" || aBig !== null;
  const bIsNum = typeof b === "number" || bBig !== null;
  if (!aIsNum || !bIsNum) return null;

  const aIsInt = aBig !== null || (typeof a === "number" && Number.isInteger(a));
  const bIsInt = bBig !== null || (typeof b === "number" && Number.isInteger(b));
  if (aIsInt && bIsInt) {
    const ba = aBig !== null ? BigInt(aBig) : BigInt(a as number);
    const bb = bBig !== null ? BigInt(bBig) : BigInt(b as number);
    return ba < bb ? -1 : ba > bb ? 1 : 0;
  }

  if (aBig !== null && typeof b === "number") {
    if (!Number.isFinite(b)) return b > 0 ? -1 : b < 0 ? 1 : null;
    const ba = BigInt(aBig);
    const bFloor = BigInt(Math.floor(b));
    return ba <= bFloor ? -1 : 1;
  }

  if (bBig !== null && typeof a === "number") {
    if (!Number.isFinite(a)) return a > 0 ? 1 : a < 0 ? -1 : null;
    const bb = BigInt(bBig);
    const aFloor = BigInt(Math.floor(a));
    return aFloor < bb ? -1 : 1;
  }

  const na = a as number;
  const nb = b as number;
  if (Number.isNaN(na) || Number.isNaN(nb)) return null;
  return na < nb ? -1 : na > nb ? 1 : 0;
}

/**
 * Protects integer tokens outside JS safe integer range (> 2^53 - 1) before `JSON.parse`
 * so Snowflake / Java Long IDs never suffer IEEE-754 double rounding.
 */
export function protectUnsafeJsonIntegers(text: string): { text: string; protectedCount: number } {
  let out = "";
  let inString = false;
  let escaped = false;
  let protectedCount = 0;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === "-" || (ch >= "0" && ch <= "9")) {
      const prev = i > 0 ? text[i - 1] : "";
      if (!prev || /[\s,:\[]/.test(prev)) {
        let j = ch === "-" ? i + 1 : i;
        const digitsStart = j;
        while (j < text.length && text[j] >= "0" && text[j] <= "9") j += 1;
        const next = j < text.length ? text[j] : "";
        const digitCount = j - digitsStart;
        if (
          digitCount >= 16 &&
          next !== "." &&
          next !== "e" &&
          next !== "E" &&
          (!next || /[\s,\]}]/.test(next))
        ) {
          // Peek past whitespace to ensure this token is NOT an invalid unquoted object key (followed by ':')
          let k = j;
          while (k < text.length && /\s/.test(text[k])) k += 1;
          const nextNonWs = k < text.length ? text[k] : "";
          if (!nextNonWs || /[,\]}]/.test(nextNonWs)) {
            const rawNum = text.slice(i, j);
            if (isUnsafeJsonIntToken(rawNum)) {
              out += JSON.stringify(wrapRawBigIntSentinel(rawNum));
              protectedCount += 1;
              i = j;
              continue;
            }
          }
        }
      }
    }
    out += ch;
    i += 1;
  }

  return { text: out, protectedCount };
}

export function restoreUnsafeJsonIntegers(serialized: string): string {
  if (!serialized.includes(RAW_BIG_INT_PREFIX)) return serialized;
  return serialized.replace(
    RAW_BIG_INT_JSON_QUOTED_RE,
    (match, digits: string) => (isUnsafeJsonIntToken(digits) ? digits : match),
  );
}

export function parseJsonLossless(text: string): unknown {
  const { text: safe } = protectUnsafeJsonIntegers(text);
  return JSON.parse(safe);
}

function stringifyJsonIterative(root: unknown, space?: string | number): string {
  const indentUnit =
    typeof space === "number"
      ? " ".repeat(Math.max(0, Math.min(10, Math.floor(space))))
      : typeof space === "string"
        ? space.slice(0, 10)
        : "";
  const parts: string[] = [];
  type Frame =
    | { kind: "val"; val: unknown; depth: number }
    | { kind: "raw"; text: string };
  const stack: Frame[] = [{ kind: "val", val: root, depth: 0 }];

  while (stack.length > 0) {
    const frame = stack.pop()!;
    if (frame.kind === "raw") {
      parts.push(frame.text);
      continue;
    }
    const { val, depth } = frame;
    if (val === null || val === undefined || typeof val === "function" || typeof val === "symbol") {
      parts.push("null");
    } else if (typeof val === "boolean" || typeof val === "string") {
      parts.push(JSON.stringify(val));
    } else if (typeof val === "number") {
      parts.push(Number.isFinite(val) ? String(val) : "null");
    } else if (Array.isArray(val)) {
      if (val.length === 0) {
        parts.push("[]");
      } else {
        const childIndent = indentUnit ? `\n${indentUnit.repeat(depth + 1)}` : "";
        const closeIndent = indentUnit ? `\n${indentUnit.repeat(depth)}` : "";
        parts.push("[");
        stack.push({ kind: "raw", text: `${closeIndent}]` });
        for (let i = val.length - 1; i >= 0; i -= 1) {
          stack.push({ kind: "val", val: val[i], depth: depth + 1 });
          if (childIndent) stack.push({ kind: "raw", text: childIndent });
          if (i > 0) stack.push({ kind: "raw", text: "," });
        }
      }
    } else if (typeof val === "object") {
      const entries = Object.entries(val as Record<string, unknown>).filter(
        ([, v]) => v !== undefined && typeof v !== "function" && typeof v !== "symbol",
      );
      if (entries.length === 0) {
        parts.push("{}");
      } else {
        const childIndent = indentUnit ? `\n${indentUnit.repeat(depth + 1)}` : "";
        const closeIndent = indentUnit ? `\n${indentUnit.repeat(depth)}` : "";
        const colon = indentUnit ? ": " : ":";
        parts.push("{");
        stack.push({ kind: "raw", text: `${closeIndent}}` });
        for (let i = entries.length - 1; i >= 0; i -= 1) {
          const [k, v] = entries[i];
          stack.push({ kind: "val", val: v, depth: depth + 1 });
          stack.push({ kind: "raw", text: `${childIndent}${JSON.stringify(k)}${colon}` });
          if (i > 0) stack.push({ kind: "raw", text: "," });
        }
      }
    }
  }
  return parts.join("");
}

export function stringifyJsonLossless(value: unknown, space?: string | number): string {
  try {
    const serialized = JSON.stringify(value, null, space);
    return serialized === undefined ? "" : restoreUnsafeJsonIntegers(serialized);
  } catch (err) {
    if (err instanceof RangeError) {
      return restoreUnsafeJsonIntegers(stringifyJsonIterative(value, space));
    }
    throw err;
  }
}
