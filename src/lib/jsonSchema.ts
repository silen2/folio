import type { FileNode } from "../types/workspace";
import {
  isPathInsideWorkspace,
  normalizePathKey,
  parentDir,
  resolveWorkspaceLink,
} from "./paths";
import {
  compareJsonNumeric,
  isPlainObject,
  isRawBigIntSentinel,
  isValidJson,
  parseJsonLossless,
  stringifyJsonLossless,
  stripJsoncCommentsAndTrailingCommas,
  unwrapRawBigIntSentinel,
} from "./jsonShared";

export interface JsonSchemaObject {
  $id?: string;
  $schema?: string;
  $ref?: string;
  $defs?: Record<string, JsonSchemaObject | boolean>;
  definitions?: Record<string, JsonSchemaObject | boolean>;
  title?: string;
  description?: string;
  type?: string | string[];
  enum?: unknown[];
  const?: unknown;
  default?: unknown;
  required?: string[];
  properties?: Record<string, JsonSchemaObject | boolean>;
  patternProperties?: Record<string, JsonSchemaObject | boolean>;
  additionalProperties?: boolean | JsonSchemaObject;
  minProperties?: number;
  maxProperties?: number;
  items?: JsonSchemaObject | (JsonSchemaObject | boolean)[] | boolean;
  prefixItems?: (JsonSchemaObject | boolean)[];
  additionalItems?: boolean | JsonSchemaObject;
  minItems?: number;
  maxItems?: number;
  uniqueItems?: boolean;
  minimum?: number | string;
  maximum?: number | string;
  exclusiveMinimum?: number | string | boolean;
  exclusiveMaximum?: number | string | boolean;
  multipleOf?: number | string;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  allOf?: (JsonSchemaObject | boolean)[];
  anyOf?: (JsonSchemaObject | boolean)[];
  oneOf?: (JsonSchemaObject | boolean)[];
  not?: JsonSchemaObject | boolean;
}

export interface JsonSourceSpan {
  keyFrom?: number;
  keyTo?: number;
  valueFrom: number;
  valueTo: number;
  line: number;
  column: number;
}

export interface JsonSchemaIssue {
  pointer: string;
  jsonPath: string;
  keyword: string;
  messageKey: string;
  messageParams?: Record<string, string | number>;
  severity: "error" | "warning";
  from: number;
  to: number;
  line: number;
  column: number;
}

export interface JsonSchemaCompletionItem {
  label: string;
  insertText: string;
  detail?: string;
  info?: string;
  kind: "property" | "value";
  required?: boolean;
  boost?: number;
}

export interface JsonSchemaCompletionResult {
  from: number;
  to: number;
  items: JsonSchemaCompletionItem[];
}

export interface JsonSchemaHoverInfo {
  from: number;
  to: number;
  path: string;
  title?: string;
  typeLabel?: string;
  description?: string;
  enumValues?: string[];
  defaultValue?: string;
  required?: boolean;
}

const SCHEMA_BINDING_STORAGE_KEY = "better-md.json-schema-bindings";
const MAX_SCHEMA_ISSUES = 200;

function escapePointerSegment(seg: string | number): string {
  return String(seg).replace(/~/g, "~0").replace(/\//g, "~1");
}

function unescapePointerSegment(seg: string): string {
  return seg.replace(/~1/g, "/").replace(/~0/g, "~");
}

export function pointerToJsonPath(pointer: string): string {
  if (!pointer) return "$";
  const parts = pointer.split("/").slice(1).map(unescapePointerSegment);
  let out = "$";
  for (const part of parts) {
    if (/^\d+$/.test(part)) {
      out += `[${part}]`;
    } else if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(part)) {
      out += `.${part}`;
    } else {
      out += `[${JSON.stringify(part)}]`;
    }
  }
  return out;
}

function buildLineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) {
      starts.push(i + 1);
    }
  }
  return starts;
}

function offsetToLineColFromStarts(
  lineStarts: number[],
  textLength: number,
  offset: number,
): { line: number; column: number } {
  const safe = Math.max(0, Math.min(offset, textLength));
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= safe) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return { line: lo + 1, column: safe - lineStarts[lo] + 1 };
}

/**
 * Single-pass JSON source location indexer mapping every JSON Pointer to exact offsets.
 */
export function indexJsonSourceLocations(
  rawJson: string,
  isJsonl = false,
): Map<string, JsonSourceSpan> {
  const map = new Map<string, JsonSourceSpan>();
  const totalLen = rawJson.length;
  const lineStarts = buildLineStarts(rawJson);
  const posAt = (offset: number) => offsetToLineColFromStarts(lineStarts, totalLen, offset);
  let len = totalLen;
  let idx = 0;

  const skipWs = () => {
    while (idx < len) {
      const ch = rawJson[idx];
      if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n" || ch === "\uFEFF") {
        idx += 1;
        continue;
      }
      // Support JSONC // line comments & /* block comments */ (disabled in strict JSONL mode)
      if (!isJsonl && ch === "/" && idx + 1 < len && rawJson[idx + 1] === "/") {
        idx += 2;
        while (idx < len && rawJson[idx] !== "\n" && rawJson[idx] !== "\r") {
          idx += 1;
        }
        continue;
      }
      if (!isJsonl && ch === "/" && idx + 1 < len && rawJson[idx + 1] === "*") {
        idx += 2;
        while (idx + 1 < len && !(rawJson[idx] === "*" && rawJson[idx + 1] === "/")) {
          idx += 1;
        }
        idx = Math.min(len, idx + 2);
        continue;
      }
      break;
    }
  };

  const readString = (): { value: string; from: number; to: number } | null => {
    skipWs();
    if (idx >= len || rawJson[idx] !== '"') return null;
    const from = idx;
    idx += 1;
    while (idx < len) {
      const ch = rawJson[idx];
      if (ch === "\\") {
        idx += 2;
        continue;
      }
      if (ch === '"') {
        idx += 1;
        const rawSlice = rawJson.slice(from, idx);
        try {
          return { value: JSON.parse(rawSlice) as string, from, to: idx };
        } catch {
          if (isJsonl) return null;
          return { value: rawSlice.slice(1, -1), from, to: idx };
        }
      }
      idx += 1;
    }
    return null;
  };

  let currentLineKeys: string[] | null = null;
  const recordSpan = (pointer: string, span: JsonSourceSpan): void => {
    map.set(pointer, span);
    if (currentLineKeys) currentLineKeys.push(pointer);
  };

  const MAX_INDEX_DEPTH = 256;

  const readValue = (
    pointer: string,
    keySpan?: { from: number; to: number },
    depth = 0,
  ): boolean => {
    if (depth > MAX_INDEX_DEPTH) return false;
    skipWs();
    if (idx >= len) return false;
    const ch = rawJson[idx];
    const valueFrom = idx;

    if (ch === "{") {
      idx += 1;
      skipWs();
      if (idx < len && rawJson[idx] === "}") {
        idx += 1;
        const pos = posAt(keySpan ? keySpan.from : valueFrom);
        recordSpan(pointer, {
          keyFrom: keySpan?.from,
          keyTo: keySpan?.to,
          valueFrom,
          valueTo: idx,
          line: pos.line,
          column: pos.column,
        });
        return true;
      }
      let closed = false;
      while (idx < len) {
        const key = readString();
        if (!key) return false;
        skipWs();
        if (idx >= len || rawJson[idx] !== ":") return false;
        idx += 1;
        const childPointer = `${pointer}/${escapePointerSegment(key.value)}`;
        if (!readValue(childPointer, { from: key.from, to: key.to }, depth + 1)) return false;
        skipWs();
        if (idx < len && rawJson[idx] === ",") {
          idx += 1;
          skipWs();
          // Allow JSONC trailing comma before '}' (disallowed in strict JSONL)
          if (!isJsonl && idx < len && rawJson[idx] === "}") {
            idx += 1;
            closed = true;
            break;
          }
          continue;
        }
        if (idx < len && rawJson[idx] === "}") {
          idx += 1;
          closed = true;
          break;
        }
        return false;
      }
      if (!closed) return false;
      const pos = posAt(keySpan ? keySpan.from : valueFrom);
      recordSpan(pointer, {
        keyFrom: keySpan?.from,
        keyTo: keySpan?.to,
        valueFrom,
        valueTo: idx,
        line: pos.line,
        column: pos.column,
      });
      return true;
    }

    if (ch === "[") {
      idx += 1;
      skipWs();
      if (idx < len && rawJson[idx] === "]") {
        idx += 1;
        const pos = posAt(keySpan ? keySpan.from : valueFrom);
        recordSpan(pointer, {
          keyFrom: keySpan?.from,
          keyTo: keySpan?.to,
          valueFrom,
          valueTo: idx,
          line: pos.line,
          column: pos.column,
        });
        return true;
      }
      let itemIdx = 0;
      let closed = false;
      while (idx < len) {
        const childPointer = `${pointer}/${itemIdx}`;
        if (!readValue(childPointer, undefined, depth + 1)) return false;
        itemIdx += 1;
        skipWs();
        if (idx < len && rawJson[idx] === ",") {
          idx += 1;
          skipWs();
          // Allow JSONC trailing comma before ']' (disallowed in strict JSONL)
          if (!isJsonl && idx < len && rawJson[idx] === "]") {
            idx += 1;
            closed = true;
            break;
          }
          continue;
        }
        if (idx < len && rawJson[idx] === "]") {
          idx += 1;
          closed = true;
          break;
        }
        return false;
      }
      if (!closed) return false;
      const pos = posAt(keySpan ? keySpan.from : valueFrom);
      recordSpan(pointer, {
        keyFrom: keySpan?.from,
        keyTo: keySpan?.to,
        valueFrom,
        valueTo: idx,
        line: pos.line,
        column: pos.column,
      });
      return true;
    }

    if (ch === '"') {
      const str = readString();
      if (!str) return false;
      const pos = posAt(valueFrom);
      recordSpan(pointer, {
        keyFrom: keySpan?.from,
        keyTo: keySpan?.to,
        valueFrom: str.from,
        valueTo: str.to,
        line: pos.line,
        column: pos.column,
      });
      return true;
    }

    // Primitive: number, boolean, null (stop cleanly before JSONC inline comments when not JSONL)
    while (idx < len && !/[\s,\]}]/.test(rawJson[idx])) {
      if (!isJsonl && rawJson[idx] === "/" && (rawJson[idx + 1] === "/" || rawJson[idx + 1] === "*")) {
        break;
      }
      idx += 1;
    }
    const token = rawJson.slice(valueFrom, idx);
    if (
      token !== "true" &&
      token !== "false" &&
      token !== "null" &&
      !/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(token)
    ) {
      return false;
    }
    const pos = posAt(valueFrom);
    recordSpan(pointer, {
      keyFrom: keySpan?.from,
      keyTo: keySpan?.to,
      valueFrom,
      valueTo: idx,
      line: pos.line,
      column: pos.column,
    });
    return true;
  };

  if (isJsonl) {
    let recordIdx = 0;
    let lineStart = 0;
    const lines = rawJson.split("\n");
    for (const rawLine of lines) {
      if (rawLine.trim()) {
        // Match `parseJsonlDocument`'s `.trim()` semantics so UTF-8 BOM (`\uFEFF`) and
        // Unicode whitespace at line boundaries never drop record 0 or shift indices by -1.
        const leadWs = rawLine.length - rawLine.trimStart().length;
        const trailWs = rawLine.length - rawLine.trimEnd().length;
        idx = lineStart + leadWs;
        len = lineStart + rawLine.length - trailWs;
        const prefix = `/${recordIdx}`;
        const writtenKeys: string[] = [];
        currentLineKeys = writtenKeys;
        const ok = readValue(prefix);
        currentLineKeys = null;
        skipWs();
        if (ok && idx === len) {
          recordIdx += 1;
        } else {
          // Strictly O(keys written by this line) rollback so invalid lines never cause O(N^2) scans
          for (let wi = 0; wi < writtenKeys.length; wi += 1) {
            map.delete(writtenKeys[wi]);
          }
        }
      }
      lineStart += rawLine.length + 1;
    }
    len = rawJson.length;
    map.set("", {
      valueFrom: 0,
      valueTo: rawJson.length,
      line: 1,
      column: 1,
    });
    return map;
  }

  readValue("");
  return map;
}

// isPlainObject imported from ./jsonShared

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  const numCmp = compareJsonNumeric(a, b);
  if (numCmp !== null) return numCmp === 0;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((item, i) => deepEqual(item, b[i]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    return keysA.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
  }
  return false;
}

function canonicalUniqueKey(value: unknown): string {
  if (value === null) return "null";
  const rawBig = unwrapRawBigIntSentinel(value);
  if (rawBig !== null) {
    try {
      return `n:${BigInt(rawBig).toString()}`;
    } catch {
      return `n:${rawBig}`;
    }
  }
  const kind = typeof value;
  if (kind === "boolean") return value ? "b:1" : "b:0";
  if (kind === "number") {
    const num = value as number;
    if (Number.isInteger(num)) {
      return `n:${BigInt(num).toString()}`;
    }
    return `n:${String(num)}`;
  }
  if (kind === "string") return `s:${JSON.stringify(value)}`;
  if (Array.isArray(value)) {
    return `[${value.map(canonicalUniqueKey).join(",")}]`;
  }
  if (isPlainObject(value)) {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalUniqueKey(value[k])}`).join(",")}}`;
  }
  return `${kind}:${String(value)}`;
}

function getJsonType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (isRawBigIntSentinel(value)) return "integer";
  if (typeof value === "number") return Number.isInteger(value) ? "integer" : "number";
  return typeof value;
}

function matchesSchemaType(value: unknown, expected: string): boolean {
  const actual = getJsonType(value);
  if (expected === actual) return true;
  if (expected === "number" && actual === "integer") return true;
  return false;
}

function resolveSingleRefTarget(
  ref: string,
  rootSchema: JsonSchemaObject,
): JsonSchemaObject | boolean | null {
  const trimmed = ref.trim();
  if (!trimmed.startsWith("#")) return null;
  let target: unknown = rootSchema;
  if (trimmed !== "#" && trimmed !== "#/") {
    if (!trimmed.startsWith("#/")) return null;
    const segments = trimmed
      .slice(2)
      .split("/")
      .map((rawSeg) => {
        let decoded = rawSeg;
        try {
          decoded = decodeURIComponent(rawSeg);
        } catch {
          // keep raw segment on malformed percent encoding
        }
        return unescapePointerSegment(decoded);
      });
    for (const seg of segments) {
      if (isPlainObject(target) && Object.prototype.hasOwnProperty.call(target, seg)) {
        target = target[seg];
      } else if (Array.isArray(target) && /^(?:0|[1-9]\d*)$/.test(seg)) {
        const idx = Number(seg);
        if (idx < target.length) {
          target = target[idx];
        } else {
          return null;
        }
      } else {
        return null;
      }
    }
  }
  return isPlainObject(target)
    ? (target as JsonSchemaObject)
    : typeof target === "boolean"
      ? target
      : null;
}

function modPowBigInt(base: bigint, exp: bigint, mod: bigint): bigint {
  let result = 1n % mod;
  let b = base % mod;
  let e = exp;
  while (e > 0n) {
    if ((e & 1n) === 1n) {
      result = (result * b) % mod;
    }
    e >>= 1n;
    b = (b * b) % mod;
  }
  return result;
}

function isExactDecimalMultiple(valStr: string, divStr: string): boolean {
  const parseDec = (s: string): { coeff: bigint; exp: number } | null => {
    const m = /^([+-]?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(s.trim());
    if (!m) return null;
    const sign = m[1] === "-" ? -1n : 1n;
    const rawDigits = (m[2] + (m[3] ?? "")).replace(/^0+/, "");
    const rawExp = (m[4] ? Number(m[4]) : 0) - (m[3]?.length ?? 0);
    if (!Number.isSafeInteger(rawExp)) return null;
    if (!rawDigits) return { coeff: 0n, exp: 0 };
    const trimmedDigits = rawDigits.replace(/0+$/, "");
    const trailingZeros = rawDigits.length - trimmedDigits.length;
    const exp = rawExp + trailingZeros;
    if (!Number.isSafeInteger(exp)) return null;
    return { coeff: sign * BigInt(trimmedDigits), exp };
  };
  const v = parseDec(valStr);
  const d = parseDec(divStr);
  if (!v || !d || d.coeff <= 0n) return false;
  if (v.coeff === 0n) return true;
  const shift = v.exp - d.exp;
  // Both coefficients have no trailing decimal zeros, so if shift < 0, d.coeff * 10^(-shift) cannot divide v.coeff
  if (shift < 0) return false;
  const absV = v.coeff < 0n ? -v.coeff : v.coeff;
  const powMod = modPowBigInt(10n, BigInt(shift), d.coeff);
  return ((absV % d.coeff) * powMod) % d.coeff === 0n;
}

export function resolveSchemaRef(
  schema: JsonSchemaObject,
  rootSchema: JsonSchemaObject,
  seen = new Set<string>(),
): JsonSchemaObject {
  if (!schema.$ref || typeof schema.$ref !== "string") return schema;
  const ref = schema.$ref.trim();
  if (!ref.startsWith("#") || seen.has(ref)) return schema;
  seen.add(ref);

  const target = resolveSingleRefTarget(ref, rootSchema);
  if (!target || typeof target === "boolean") return schema;
  const resolvedTarget = resolveSchemaRef(target, rootSchema, seen);
  const { $ref: _ignored, ...siblingKeywords } = schema;
  return Object.keys(siblingKeywords).length > 0
    ? { ...resolvedTarget, ...siblingKeywords }
    : resolvedTarget;
}

/**
 * Validates parsed JSON against a Draft-07 / Draft 2020-12 JSON Schema and maps every issue
 * back to exact character spans and line/column locations.
 */
export function validateJsonAgainstSchema(
  rawJson: string,
  parsedData: unknown,
  rootSchema: JsonSchemaObject,
  options?: { isJsonl?: boolean },
): JsonSchemaIssue[] {
  const spans = indexJsonSourceLocations(rawJson, Boolean(options?.isJsonl));
  const issues: JsonSchemaIssue[] = [];
  let lineStarts: number[] | null = null;

  const pushIssue = (
    pointer: string,
    keyword: string,
    messageKey: string,
    messageParams: Record<string, string | number> | undefined,
    preferKeySpan = false,
  ) => {
    if (issues.length >= MAX_SCHEMA_ISSUES) return;
    const span = spans.get(pointer) ?? spans.get("");
    const from = preferKeySpan && span?.keyFrom !== undefined ? span.keyFrom : (span?.valueFrom ?? 0);
    const to = preferKeySpan && span?.keyTo !== undefined ? span.keyTo : (span?.valueTo ?? Math.min(rawJson.length, from + 1));
    if (lineStarts === null) {
      lineStarts = buildLineStarts(rawJson);
    }
    const pos = offsetToLineColFromStarts(lineStarts, rawJson.length, from);
    issues.push({
      pointer: pointer || "/",
      jsonPath: pointerToJsonPath(pointer),
      keyword,
      messageKey,
      messageParams,
      severity: keyword === "additionalProperties" ? "warning" : "error",
      from,
      to: Math.max(from + 1, to),
      line: pos.line,
      column: pos.column,
    });
  };

  const validateNode = (
    value: unknown,
    rawSchema: JsonSchemaObject | boolean,
    pointer: string,
    collect: boolean,
    activeSchemas: Set<JsonSchemaObject> = new Set(),
  ): boolean => {
    if (collect && issues.length >= MAX_SCHEMA_ISSUES) return true;
    if (rawSchema === true) return true;
    if (rawSchema === false) {
      if (collect) {
        pushIssue(pointer, "false", "Schema 禁止在此位置设置任何值", undefined);
      }
      return false;
    }
    if (!isPlainObject(rawSchema) || activeSchemas.has(rawSchema)) return true;
    activeSchemas.add(rawSchema);
    try {
      let valid = true;
      if (typeof rawSchema.$ref === "string") {
        const refTarget = resolveSingleRefTarget(rawSchema.$ref, rootSchema);
        if (refTarget !== null && !validateNode(value, refTarget, pointer, collect, activeSchemas)) {
          valid = false;
        }
      }
      const schema = rawSchema;

    if (schema.const !== undefined && !deepEqual(value, schema.const)) {
      valid = false;
      if (collect) {
        pushIssue(pointer, "const", "取值必须等于常量 {expected}", {
          expected: stringifyJsonLossless(schema.const),
        });
      }
    }

    if (Array.isArray(schema.enum) && !schema.enum.some((item) => deepEqual(item, value))) {
      valid = false;
      if (collect) {
        const preview = schema.enum
          .slice(0, 6)
          .map((item) => stringifyJsonLossless(item))
          .join(", ");
        pushIssue(pointer, "enum", "取值不在允许的枚举列表中（{values}）", {
          values: schema.enum.length > 6 ? `${preview}, …` : preview,
        });
      }
    }

    if (schema.type !== undefined) {
      const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];
      if (!allowed.some((tName) => matchesSchemaType(value, tName))) {
        valid = false;
        if (collect) {
          pushIssue(pointer, "type", "类型不匹配：期望 {expected}，实际为 {actual}", {
            expected: allowed.join(" | "),
            actual: getJsonType(value),
          });
        }
        // Skip deeper type-specific checks once type already mismatched
        return false;
      }
    }

    const readNumericBound = (
      rawBound: unknown,
    ): { comparable: number | string; display: number | string } | null => {
      if (typeof rawBound === "number") {
        return { comparable: rawBound, display: rawBound };
      }
      const big = unwrapRawBigIntSentinel(rawBound);
      if (big !== null) {
        return { comparable: rawBound as string, display: big };
      }
      return null;
    };

    const rawBig = unwrapRawBigIntSentinel(value);
    if (typeof value === "number" || rawBig !== null) {
      const minBound = readNumericBound(schema.minimum);
      if (minBound) {
        const cmp = compareJsonNumeric(value, minBound.comparable);
        if (cmp !== null && (schema.exclusiveMinimum === true ? cmp <= 0 : cmp < 0)) {
          valid = false;
          if (collect) {
            pushIssue(
              pointer,
              "minimum",
              schema.exclusiveMinimum === true ? "数值必须大于 {limit}" : "数值不能小于 {limit}",
              { limit: minBound.display },
            );
          }
        }
      }
      const exMinBound =
        typeof schema.exclusiveMinimum === "boolean"
          ? null
          : readNumericBound(schema.exclusiveMinimum);
      if (exMinBound) {
        const cmp = compareJsonNumeric(value, exMinBound.comparable);
        if (cmp !== null && cmp <= 0) {
          valid = false;
          if (collect) {
            pushIssue(pointer, "exclusiveMinimum", "数值必须大于 {limit}", {
              limit: exMinBound.display,
            });
          }
        }
      }
      const maxBound = readNumericBound(schema.maximum);
      if (maxBound) {
        const cmp = compareJsonNumeric(value, maxBound.comparable);
        if (cmp !== null && (schema.exclusiveMaximum === true ? cmp >= 0 : cmp > 0)) {
          valid = false;
          if (collect) {
            pushIssue(
              pointer,
              "maximum",
              schema.exclusiveMaximum === true ? "数值必须小于 {limit}" : "数值不能大于 {limit}",
              { limit: maxBound.display },
            );
          }
        }
      }
      const exMaxBound =
        typeof schema.exclusiveMaximum === "boolean"
          ? null
          : readNumericBound(schema.exclusiveMaximum);
      if (exMaxBound) {
        const cmp = compareJsonNumeric(value, exMaxBound.comparable);
        if (cmp !== null && cmp >= 0) {
          valid = false;
          if (collect) {
            pushIssue(pointer, "exclusiveMaximum", "数值必须小于 {limit}", {
              limit: exMaxBound.display,
            });
          }
        }
      }
      const multBigStr = unwrapRawBigIntSentinel(schema.multipleOf);
      if (multBigStr !== null) {
        const divBig = BigInt(multBigStr);
        if (divBig > 0n) {
          let isMultiple: boolean;
          if (rawBig !== null) {
            isMultiple = BigInt(rawBig) % divBig === 0n;
          } else if (typeof value === "number" && Number.isFinite(value) && Number.isInteger(value)) {
            isMultiple = BigInt(value) % divBig === 0n;
          } else {
            isMultiple = false;
          }
          if (!isMultiple) {
            valid = false;
            if (collect) {
              pushIssue(pointer, "multipleOf", "数值必须是 {divisor} 的倍数", {
                divisor: multBigStr,
              });
            }
          }
        }
      } else if (typeof schema.multipleOf === "number" && Number.isFinite(schema.multipleOf) && schema.multipleOf > 0) {
        const valStr = rawBig !== null ? rawBig : String(value as number);
        const isMultiple = isExactDecimalMultiple(valStr, String(schema.multipleOf));
        if (!isMultiple) {
          valid = false;
          if (collect) {
            pushIssue(pointer, "multipleOf", "数值必须是 {divisor} 的倍数", {
              divisor: schema.multipleOf,
            });
          }
        }
      }
    }

    if (typeof value === "string" && !isRawBigIntSentinel(value)) {
      const charLen = Array.from(value).length;
      if (typeof schema.minLength === "number" && charLen < schema.minLength) {
        valid = false;
        if (collect) {
          pushIssue(pointer, "minLength", "字符串长度不能少于 {limit}", {
            limit: schema.minLength,
          });
        }
      }
      if (typeof schema.maxLength === "number" && charLen > schema.maxLength) {
        valid = false;
        if (collect) {
          pushIssue(pointer, "maxLength", "字符串长度不能超过 {limit}", {
            limit: schema.maxLength,
          });
        }
      }
      if (typeof schema.pattern === "string") {
        try {
          const re = new RegExp(schema.pattern);
          if (!re.test(value)) {
            valid = false;
            if (collect) {
              pushIssue(pointer, "pattern", "字符串不匹配正则模式 {pattern}", {
                pattern: schema.pattern,
              });
            }
          }
        } catch {
          // Ignore invalid regex in user schema
        }
      }
    }

    if (Array.isArray(value)) {
      if (typeof schema.minItems === "number" && value.length < schema.minItems) {
        valid = false;
        if (collect) {
          pushIssue(pointer, "minItems", "数组长度不能少于 {limit} 项", {
            limit: schema.minItems,
          });
        }
      }
      if (typeof schema.maxItems === "number" && value.length > schema.maxItems) {
        valid = false;
        if (collect) {
          pushIssue(pointer, "maxItems", "数组长度不能超过 {limit} 项", {
            limit: schema.maxItems,
          });
        }
      }
      if (schema.uniqueItems) {
        const seenBuckets = new Map<string, unknown[]>();
        for (let i = 0; i < value.length; i += 1) {
          const item = value[i];
          const key = canonicalUniqueKey(item);
          const bucket = seenBuckets.get(key);
          if (bucket && bucket.some((prev) => deepEqual(prev, item))) {
            valid = false;
            if (collect) {
              pushIssue(`${pointer}/${i}`, "uniqueItems", "数组存在重复元素", undefined);
              if (issues.length >= MAX_SCHEMA_ISSUES) break;
            } else {
              break;
            }
          } else if (bucket) {
            bucket.push(item);
          } else {
            seenBuckets.set(key, [item]);
          }
        }
      }

      const hasTupleItems = Array.isArray(schema.items);
      const prefixList = Array.isArray(schema.prefixItems)
        ? schema.prefixItems
        : hasTupleItems
          ? (schema.items as JsonSchemaObject[])
          : undefined;
      const forbidExtraItems =
        schema.items === false || (hasTupleItems && schema.additionalItems === false);
      const restItemSchema =
        !hasTupleItems && isPlainObject(schema.items)
          ? (schema.items as JsonSchemaObject)
          : hasTupleItems && isPlainObject(schema.additionalItems)
            ? (schema.additionalItems as JsonSchemaObject)
            : undefined;

      for (let i = 0; i < value.length; i += 1) {
        if (prefixList && i < prefixList.length) {
          const itemOk = validateNode(value[i], prefixList[i], `${pointer}/${i}`, collect);
          if (!itemOk) valid = false;
        } else if (forbidExtraItems) {
          valid = false;
          if (collect) {
            pushIssue(`${pointer}/${i}`, "items", "不允许额外的数组元素", undefined);
          }
        } else if (restItemSchema) {
          const itemOk = validateNode(value[i], restItemSchema, `${pointer}/${i}`, collect);
          if (!itemOk) valid = false;
        }
      }
    }

    if (isPlainObject(value)) {
      const keys = Object.keys(value);
      if (typeof schema.minProperties === "number" && keys.length < schema.minProperties) {
        valid = false;
        if (collect) {
          pushIssue(pointer, "minProperties", "对象属性数量不能少于 {limit}", {
            limit: schema.minProperties,
          });
        }
      }
      if (typeof schema.maxProperties === "number" && keys.length > schema.maxProperties) {
        valid = false;
        if (collect) {
          pushIssue(pointer, "maxProperties", "对象属性数量不能超过 {limit}", {
            limit: schema.maxProperties,
          });
        }
      }

      if (Array.isArray(schema.required)) {
        for (const reqKey of schema.required) {
          if (!Object.prototype.hasOwnProperty.call(value, reqKey)) {
            valid = false;
            if (collect) {
              pushIssue(pointer, "required", "缺少必填字段「{prop}」", { prop: reqKey });
            }
          }
        }
      }

      const props: Record<string, JsonSchemaObject | boolean> = isPlainObject(schema.properties)
        ? (schema.properties as Record<string, JsonSchemaObject | boolean>)
        : {};
      const patternEntries = isPlainObject(schema.patternProperties)
        ? Object.entries(schema.patternProperties as Record<string, JsonSchemaObject | boolean>)
        : [];

      for (const key of keys) {
        // Ignore $schema metadata key on root object when checking additionalProperties
        if (pointer === "" && key === "$schema") continue;
        const childPointer = `${pointer}/${escapePointerSegment(key)}`;
        let matched = false;

        if (Object.prototype.hasOwnProperty.call(props, key)) {
          matched = true;
          const ok = validateNode(value[key], props[key], childPointer, collect);
          if (!ok) valid = false;
        }

        for (const [pattern, patSchema] of patternEntries) {
          try {
            if (new RegExp(pattern).test(key)) {
              matched = true;
              const ok = validateNode(value[key], patSchema, childPointer, collect);
              if (!ok) valid = false;
            }
          } catch {
            // Ignore malformed patternProperties regex
          }
        }

        if (!matched && schema.additionalProperties !== undefined) {
          if (schema.additionalProperties === false) {
            valid = false;
            if (collect) {
              pushIssue(
                childPointer,
                "additionalProperties",
                "不允许的额外字段「{prop}」",
                { prop: key },
                true,
              );
            }
          } else if (isPlainObject(schema.additionalProperties)) {
            const ok = validateNode(
              value[key],
              schema.additionalProperties,
              childPointer,
              collect,
            );
            if (!ok) valid = false;
          }
        }
      }
    }

    if (Array.isArray(schema.allOf)) {
      for (const sub of schema.allOf) {
        const ok = validateNode(value, sub, pointer, collect, activeSchemas);
        if (!ok) valid = false;
      }
    }

    if (Array.isArray(schema.anyOf) && schema.anyOf.length > 0) {
      const anyMatch = schema.anyOf.some((sub) =>
        validateNode(value, sub, pointer, false, activeSchemas),
      );
      if (!anyMatch) {
        valid = false;
        if (collect) {
          pushIssue(pointer, "anyOf", "未满足任一 Schema 联合分支（anyOf / oneOf）", undefined);
        }
      }
    }

    if (Array.isArray(schema.oneOf) && schema.oneOf.length > 0) {
      const matchCount = schema.oneOf.filter((sub) =>
        validateNode(value, sub, pointer, false, activeSchemas),
      ).length;
      if (matchCount !== 1) {
        valid = false;
        if (collect) {
          if (matchCount === 0) {
            pushIssue(pointer, "oneOf", "未满足任一 Schema 联合分支（anyOf / oneOf）", undefined);
          } else {
            pushIssue(pointer, "oneOf", "仅允许匹配一个 oneOf 分支，当前匹配了 {count} 个", {
              count: matchCount,
            });
          }
        }
      }
    }

    if (
      (typeof schema.not === "boolean" || isPlainObject(schema.not)) &&
      validateNode(value, schema.not, pointer, false, activeSchemas)
    ) {
      valid = false;
      if (collect) {
        pushIssue(pointer, "not", "取值命中了被禁止的 not 规则", undefined);
      }
    }

    return valid;
    } finally {
      activeSchemas.delete(rawSchema);
    }
  };

  validateNode(parsedData, rootSchema, "", true);
  return issues;
}

function scanTopLevelSchemaRef(rawText: string): string | null {
  let i = 0;
  const len = rawText.length;

  const skipWsAndComments = (): void => {
    while (i < len) {
      const ch = rawText[i];
      if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n" || ch === "\uFEFF") {
        i += 1;
        continue;
      }
      if (ch === "/" && rawText[i + 1] === "/") {
        i += 2;
        while (i < len && rawText[i] !== "\n") i += 1;
        continue;
      }
      if (ch === "/" && rawText[i + 1] === "*") {
        i += 2;
        while (i < len && !(rawText[i] === "*" && rawText[i + 1] === "/")) i += 1;
        if (i < len) i += 2;
        continue;
      }
      break;
    }
  };

  skipWsAndComments();
  if (rawText[i] !== "{") return null;

  let braceDepth = 0;
  let bracketDepth = 0;

  const readJsonString = (start: number): { value: string; end: number } | null => {
    let j = start + 1;
    while (j < len) {
      const ch = rawText[j];
      if (ch === "\\") {
        j += 2;
        continue;
      }
      if (ch === '"') {
        const raw = rawText.slice(start, j + 1);
        try {
          const decoded: unknown = JSON.parse(raw);
          return typeof decoded === "string" ? { value: decoded, end: j + 1 } : null;
        } catch {
          // Recover past earlier closed strings with invalid escapes (e.g. unescaped Windows backslashes)
          return { value: rawText.slice(start + 1, j), end: j + 1 };
        }
      }
      j += 1;
    }
    return null;
  };

  while (i < len) {
    skipWsAndComments();
    if (i >= len) break;
    const ch = rawText[i];
    if (ch === '"') {
      const str = readJsonString(i);
      if (!str) return null;
      i = str.end;
      if (braceDepth === 1 && bracketDepth === 0 && str.value === "$schema") {
        skipWsAndComments();
        if (rawText[i] === ":") {
          i += 1;
          skipWsAndComments();
          if (rawText[i] === '"') {
            const val = readJsonString(i);
            if (val && val.value.trim()) return val.value.trim();
            return null;
          }
        }
      }
      continue;
    }
    if (ch === "{") {
      braceDepth += 1;
    } else if (ch === "}") {
      braceDepth -= 1;
      if (braceDepth <= 0) break;
    } else if (ch === "[") {
      bracketDepth += 1;
    } else if (ch === "]") {
      bracketDepth = Math.max(0, bracketDepth - 1);
    }
    i += 1;
  }
  return null;
}

/**
 * Extracts root `"$schema"` string property if present in raw JSON/JSONC text.
 * Uses a single-pass comment-aware streaming scanner so large documents avoid full JSON.parse per keystroke.
 */
export function extractDeclaredSchemaRef(rawJson: string): string | null {
  return scanTopLevelSchemaRef(rawJson);
}

export function isRemoteSchemaRef(schemaRef: string): boolean {
  return /^https?:\/\//i.test(schemaRef.trim());
}

export function resolveLocalSchemaPath(
  schemaRef: string,
  workspaceRoot?: string,
  currentFilePath?: string,
): string | null {
  const trimmed = schemaRef.trim();
  if (!trimmed || isRemoteSchemaRef(trimmed)) return null;
  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed.split(/[?#]/)[0]);
  } catch {
    decoded = trimmed;
  }
  const isDisallowedRef = (candidate: string) =>
    candidate.startsWith("//") ||
    candidate.startsWith("\\\\") ||
    /^[A-Za-z]:[\\/]/.test(candidate) ||
    candidate.startsWith("/") ||
    candidate.startsWith("\\") ||
    /^[A-Za-z][A-Za-z0-9+.-]*:/.test(candidate);
  if (isDisallowedRef(trimmed) || isDisallowedRef(decoded)) {
    return null;
  }
  if (!currentFilePath) return null;
  const resolved = resolveWorkspaceLink(currentFilePath, trimmed);
  if (!resolved) return null;
  const boundary =
    workspaceRoot && isPathInsideWorkspace(workspaceRoot, currentFilePath)
      ? workspaceRoot
      : parentDir(currentFilePath);
  if (!boundary || !isPathInsideWorkspace(boundary, resolved)) {
    return null;
  }
  return resolved;
}

export function listWorkspaceSchemaFiles(nodes: FileNode[]): FileNode[] {
  const result: FileNode[] = [];
  const walk = (list: FileNode[]) => {
    for (const node of list) {
      if (node.is_dir && node.children) {
        walk(node.children);
      } else if (!node.is_dir && node.extension === "json") {
        const lower = node.name.toLowerCase();
        if (lower.includes("schema") || lower.endsWith(".schema.json")) {
          result.push(node);
        }
      }
    }
  };
  walk(nodes);
  return result.sort((a, b) => a.name.localeCompare(b.name));
}

export function loadStoredSchemaBinding(filePath?: string): string | null {
  if (!filePath) return null;
  try {
    const raw = window.localStorage.getItem(SCHEMA_BINDING_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, unknown>;
    const key = normalizePathKey(filePath);
    if (!isPlainObject(map) || !Object.prototype.hasOwnProperty.call(map, key)) return null;
    const val = map[key];
    return typeof val === "string" ? val : null;
  } catch {
    return null;
  }
}

export function saveStoredSchemaBinding(filePath: string, schemaPath: string | null): void {
  try {
    const raw = window.localStorage.getItem(SCHEMA_BINDING_STORAGE_KEY);
    const map: Record<string, string> = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    const key = normalizePathKey(filePath);
    if (schemaPath) {
      map[key] = schemaPath;
    } else {
      delete map[key];
    }
    window.localStorage.setItem(SCHEMA_BINDING_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Walks a JSON Schema along path segments (`["nodes", 0, "speaker"]`), resolving `$ref` and merging `allOf`.
 */
export function resolveSchemaAtPath(
  rootSchema: JsonSchemaObject,
  segments: Array<string | number>,
): JsonSchemaObject[] {
  let current: JsonSchemaObject[] = [rootSchema];

  const expandComposite = (
    schemas: readonly (JsonSchemaObject | boolean)[],
    visited = new Set<JsonSchemaObject>(),
  ): JsonSchemaObject[] => {
    const out: JsonSchemaObject[] = [];
    for (const item of schemas) {
      if (!isPlainObject(item) || visited.has(item)) continue;
      visited.add(item);
      out.push(item);
      if (typeof item.$ref === "string") {
        const refTarget = resolveSingleRefTarget(item.$ref, rootSchema);
        if (isPlainObject(refTarget)) {
          out.push(...expandComposite([refTarget], visited));
        }
      }
      if (Array.isArray(item.allOf)) {
        out.push(...expandComposite(item.allOf, visited));
      }
      if (Array.isArray(item.anyOf)) {
        out.push(...expandComposite(item.anyOf, visited));
      }
      if (Array.isArray(item.oneOf)) {
        out.push(...expandComposite(item.oneOf, visited));
      }
    }
    return out;
  };

  for (const seg of segments) {
    const expanded = expandComposite(current);
    const next: JsonSchemaObject[] = [];
    for (const candidate of expanded) {
      let matchedArray = false;
      if (typeof seg === "number") {
        if (Array.isArray(candidate.prefixItems) && seg < candidate.prefixItems.length) {
          const itemSchema = candidate.prefixItems[seg];
          if (isPlainObject(itemSchema)) next.push(itemSchema);
          matchedArray = true;
        } else if (Array.isArray(candidate.items)) {
          if (seg < candidate.items.length) {
            const itemSchema = candidate.items[seg];
            if (isPlainObject(itemSchema)) next.push(itemSchema);
            matchedArray = true;
          } else if (isPlainObject(candidate.additionalItems)) {
            next.push(candidate.additionalItems as JsonSchemaObject);
            matchedArray = true;
          }
        } else if (isPlainObject(candidate.items)) {
          next.push(candidate.items as JsonSchemaObject);
          matchedArray = true;
        }
      }
      if (!matchedArray) {
        const keyStr = String(seg);
        let matchedProp = false;
        if (candidate.properties && Object.prototype.hasOwnProperty.call(candidate.properties, keyStr)) {
          const propSchema = candidate.properties[keyStr];
          if (isPlainObject(propSchema)) next.push(propSchema);
          matchedProp = true;
        }
        let matchedPattern = false;
        if (candidate.patternProperties) {
          for (const [pat, sub] of Object.entries(candidate.patternProperties)) {
            try {
              if (new RegExp(pat).test(keyStr)) {
                if (isPlainObject(sub)) next.push(sub);
                matchedPattern = true;
              }
            } catch {
              // Ignore invalid regex
            }
          }
        }
        if (!matchedProp && !matchedPattern && isPlainObject(candidate.additionalProperties)) {
          next.push(candidate.additionalProperties);
        }
      }
    }
    if (next.length === 0) return [];
    current = next;
  }

  return expandComposite(current);
}

interface CursorContext {
  pathSegments: Array<string | number>;
  mode: "property-key" | "value";
  inString: boolean;
  tokenFrom: number;
  tokenTo: number;
  existingKeys: Set<string>;
  hasColonAfter: boolean;
}

function analyzeCursorContext(rawJson: string, offset: number): CursorContext | null {
  interface Frame {
    kind: "object" | "array";
    expecting: "key" | "colon" | "value" | "comma";
    currentKey?: string;
    pendingKey?: string;
    arrayIndex: number;
    existingKeys: Set<string>;
  }

  const stack: Frame[] = [];
  const limit = Math.max(0, Math.min(offset, rawJson.length));
  let i = 0;
  let inString = false;
  let stringStart = -1;
  let escaped = false;
  let inPrimitive = false;
  let lastStringToken: { text: string; from: number; to: number } | null = null;

  while (i < limit) {
    const ch = rawJson[i];
    if (inString) {
      if (ch === "\n" || ch === "\r") {
        inString = false;
        escaped = false;
        const top = stack.at(-1);
        if (top?.kind === "object") {
          top.pendingKey = undefined;
          if (top.expecting === "key") {
            top.currentKey = undefined;
            top.expecting = "key";
          } else if (top.expecting === "value") {
            const unclosedBody = rawJson.slice(stringStart + 1, i).trimEnd();
            if (unclosedBody.endsWith(",")) {
              top.currentKey = undefined;
              top.expecting = "key";
            } else {
              top.expecting = "comma";
            }
          }
        } else if (top?.kind === "array" && top.expecting === "value") {
          const unclosedBody = rawJson.slice(stringStart + 1, i).trimEnd();
          if (unclosedBody.endsWith(",")) {
            top.arrayIndex += 1;
            top.expecting = "value";
          } else {
            top.expecting = "comma";
          }
        }
        stringStart = -1;
        i += 1;
        continue;
      }
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
        const rawSlice = rawJson.slice(stringStart, i + 1);
        let decoded = rawSlice.slice(1, -1);
        try {
          decoded = JSON.parse(rawSlice) as string;
        } catch {
          // Keep slice
        }
        lastStringToken = { text: decoded, from: stringStart, to: i + 1 };
        const top = stack.at(-1);
        if (top?.kind === "object" && top.expecting === "key") {
          top.currentKey = decoded;
          top.existingKeys.add(decoded);
          top.pendingKey = undefined;
          top.expecting = "colon";
        } else if (top?.kind === "object" && top.expecting === "comma") {
          top.pendingKey = decoded;
        } else if (top && top.expecting === "value") {
          top.pendingKey = undefined;
          top.expecting = "comma";
        }
      }
      i += 1;
      continue;
    }

    if (ch === "/" && rawJson[i + 1] === "/") {
      i += 2;
      while (i < limit && rawJson[i] !== "\n") i += 1;
      if (i >= limit) return null;
      continue;
    }
    if (ch === "/" && rawJson[i + 1] === "*") {
      i += 2;
      let closed = false;
      while (i + 1 < limit) {
        if (rawJson[i] === "*" && rawJson[i + 1] === "/") {
          i += 2;
          closed = true;
          break;
        }
        i += 1;
      }
      if (!closed) return null;
      continue;
    }

    if (ch === '"') {
      inString = true;
      stringStart = i;
      i += 1;
      continue;
    }

    if (ch === "{") {
      inPrimitive = false;
      const top = stack.at(-1);
      if (top) {
        top.pendingKey = undefined;
        if (top.expecting === "value") {
          top.expecting = "comma";
        }
      }
      stack.push({ kind: "object", expecting: "key", arrayIndex: 0, existingKeys: new Set() });
      i += 1;
      continue;
    }

    if (ch === "[") {
      inPrimitive = false;
      const top = stack.at(-1);
      if (top) {
        top.pendingKey = undefined;
        if (top.expecting === "value") {
          top.expecting = "comma";
        }
      }
      stack.push({ kind: "array", expecting: "value", arrayIndex: 0, existingKeys: new Set() });
      i += 1;
      continue;
    }

    if (ch === "}" || ch === "]") {
      inPrimitive = false;
      stack.pop();
      i += 1;
      continue;
    }

    if (ch === ":") {
      inPrimitive = false;
      const top = stack.at(-1);
      if (top?.kind === "object") {
        if (top.expecting === "comma" && top.pendingKey !== undefined) {
          top.currentKey = top.pendingKey;
          top.existingKeys.add(top.pendingKey);
        }
        top.pendingKey = undefined;
        top.expecting = "value";
      }
      i += 1;
      continue;
    }

    if (ch === ",") {
      inPrimitive = false;
      const top = stack.at(-1);
      if (top?.kind === "object") {
        top.currentKey = undefined;
        top.pendingKey = undefined;
        top.expecting = "key";
      } else if (top?.kind === "array") {
        top.arrayIndex += 1;
        top.expecting = "value";
      }
      i += 1;
      continue;
    }

    if (/\s/.test(ch)) {
      if (inPrimitive) {
        inPrimitive = false;
        const top = stack.at(-1);
        if (top && top.expecting === "value") {
          top.expecting = "comma";
        }
      }
    } else {
      const top = stack.at(-1);
      if (top && top.expecting === "value") {
        inPrimitive = true;
      }
    }

    i += 1;
  }

  // Also scan forward in current object for already-declared keys so we don't duplicate completions
  const top = stack.at(-1);
  if (!top) return null;

  const existingKeys = new Set(top.existingKeys);
  if (top.kind === "object") {
    let depth = 0;
    let scanStr = inString;
    let scanEsc = inString ? escaped : false;
    let scanStart = inString ? stringStart : -1;
    let j = limit;
    while (j < rawJson.length && depth >= 0) {
      const c = rawJson[j];
      if (scanStr) {
        if (c === "\n" || c === "\r") {
          scanStr = false;
          scanEsc = false;
        } else if (scanEsc) {
          scanEsc = false;
        } else if (c === "\\") {
          scanEsc = true;
        } else if (c === '"') {
          scanStr = false;
          if (depth === 0 && !(inString && scanStart === stringStart)) {
            let k = j + 1;
            while (k < rawJson.length && /\s/.test(rawJson[k])) k += 1;
            if (rawJson[k] === ":") {
              const rawKeySlice = rawJson.slice(scanStart, j + 1);
              let decodedKey = rawJson.slice(scanStart + 1, j);
              try {
                decodedKey = JSON.parse(rawKeySlice) as string;
              } catch {
                // Keep raw slice fallback for incomplete/invalid escape
              }
              existingKeys.add(decodedKey);
            }
          }
        }
      } else if (c === "/" && rawJson[j + 1] === "/") {
        j += 2;
        while (j < rawJson.length && rawJson[j] !== "\n") j += 1;
        continue;
      } else if (c === "/" && rawJson[j + 1] === "*") {
        j += 2;
        while (j + 1 < rawJson.length && !(rawJson[j] === "*" && rawJson[j + 1] === "/")) j += 1;
        j = Math.min(rawJson.length, j + 2);
        continue;
      } else if (c === '"') {
        scanStr = true;
        scanStart = j;
      } else if (c === "{" || c === "[") {
        depth += 1;
      } else if (c === "}" || c === "]") {
        depth -= 1;
      }
      j += 1;
    }
  }

  const pathSegments: Array<string | number> = [];
  for (let idxFrame = 0; idxFrame < stack.length - 1; idxFrame += 1) {
    const f = stack[idxFrame];
    if (f.kind === "object" && f.currentKey !== undefined) {
      pathSegments.push(f.currentKey);
    } else if (f.kind === "array") {
      pathSegments.push(f.arrayIndex);
    }
  }

  if (!inString && (top.expecting === "colon" || top.expecting === "comma")) {
    return null;
  }

  const mode: "property-key" | "value" =
    top.kind === "object" && (top.expecting === "key" || (inString && top.expecting === "comma"))
      ? "property-key"
      : "value";

  if (mode === "value") {
    if (top.kind === "object" && top.currentKey !== undefined) {
      pathSegments.push(top.currentKey);
    } else if (top.kind === "array") {
      pathSegments.push(top.arrayIndex);
    }
  }

  // Compute replacement span (tokenFrom..tokenTo)
  let tokenFrom = limit;
  let tokenTo = limit;
  let hasColonAfter = false;

  if (inString) {
    tokenFrom = stringStart + 1;
    let endScan = limit;
    let esc = escaped;
    while (endScan < rawJson.length) {
      const c = rawJson[endScan];
      if (c === "\n" || c === "\r") break;
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') break;
      endScan += 1;
    }
    let hasValidClosingQuote = false;
    if (rawJson[endScan] === '"') {
      let afterQuote = endScan + 1;
      while (afterQuote < rawJson.length && (rawJson[afterQuote] === " " || rawJson[afterQuote] === "\t")) {
        afterQuote += 1;
      }
      const nextCh = rawJson[afterQuote];
      // A real closing quote in JSON/JSONC is followed by `:`, `,`, `}`, `]`, comment `/`, or EOL/EOF;
      // otherwise we scanned across an unclosed string into the opening quote of a subsequent token.
      if (
        afterQuote >= rawJson.length ||
        nextCh === ":" ||
        nextCh === "," ||
        nextCh === "}" ||
        nextCh === "]" ||
        nextCh === "/" ||
        nextCh === "\n" ||
        nextCh === "\r"
      ) {
        hasValidClosingQuote = true;
        hasColonAfter = nextCh === ":";
      }
    }
    if (hasValidClosingQuote) {
      tokenTo = endScan;
    } else {
      // Unclosed string: never swallow structural delimiters (`,`, `}`, `]`, `:`) or the next token,
      // while still covering characters up to EOL (including a trailing `\` before `\n`).
      let safeEnd = limit;
      while (safeEnd < rawJson.length && !/[\r\n,}\]:"]/.test(rawJson[safeEnd])) {
        safeEnd += 1;
      }
      tokenTo = safeEnd;
      hasColonAfter = false;
    }
  } else {
    // Check if typing bare word (e.g. `tr` for `true` or bare key)
    let wordStart = limit;
    while (wordStart > 0 && /[A-Za-z0-9_$-]/.test(rawJson[wordStart - 1])) {
      wordStart -= 1;
    }
    tokenFrom = wordStart;
    let wordEnd = limit;
    while (wordEnd < rawJson.length && /[A-Za-z0-9_$-]/.test(rawJson[wordEnd])) {
      wordEnd += 1;
    }
    tokenTo = wordEnd;
    if (lastStringToken && lastStringToken.to === limit && mode === "property-key") {
      hasColonAfter = false;
    }
  }

  return {
    pathSegments,
    mode,
    inString,
    tokenFrom,
    tokenTo,
    existingKeys,
    hasColonAfter,
  };
}

function defaultSnippetForSchema(schema: JsonSchemaObject, rootSchema: JsonSchemaObject): string {
  const resolved = resolveSchemaRef(schema, rootSchema);
  if (resolved.const !== undefined) return stringifyJsonLossless(resolved.const);
  if (resolved.default !== undefined) return stringifyJsonLossless(resolved.default);
  if (Array.isArray(resolved.enum) && resolved.enum.length > 0) {
    return stringifyJsonLossless(resolved.enum[0]);
  }
  const typeVal = Array.isArray(resolved.type) ? resolved.type[0] : resolved.type;
  if (typeVal === "string") return '""';
  if (typeVal === "integer" || typeVal === "number") return "0";
  if (typeVal === "boolean") return "false";
  if (typeVal === "array") return "[]";
  if (typeVal === "object") return "{}";
  if (typeVal === "null") return "null";
  return '""';
}

function formatSchemaTypeLabel(schema: JsonSchemaObject): string | undefined {
  if (schema.const !== undefined) return `const ${stringifyJsonLossless(schema.const)}`;
  if (Array.isArray(schema.enum)) return `enum (${schema.enum.length})`;
  if (Array.isArray(schema.type)) return schema.type.join(" | ");
  return schema.type;
}

/**
 * Computes schema-driven autocomplete items at the given cursor offset in a JSON document.
 */
export function getJsonSchemaCompletions(
  rawJson: string,
  offset: number,
  rootSchema: JsonSchemaObject,
  options?: { isJsonl?: boolean },
): JsonSchemaCompletionResult | null {
  let ctx: CursorContext | null;
  if (options?.isJsonl) {
    const clamped = Math.max(0, Math.min(offset, rawJson.length));
    const lines = rawJson.split("\n");
    let lineStart = 0;
    let recordIdx = 0;
    let targetLine = "";
    let foundLine = false;
    for (const rawLine of lines) {
      const lineEnd = lineStart + rawLine.length;
      if (clamped >= lineStart && clamped <= lineEnd) {
        targetLine = rawLine;
        foundLine = true;
        break;
      }
      if (rawLine.trim() && isValidJson(rawLine)) {
        recordIdx += 1;
      }
      lineStart = lineEnd + 1;
    }
    if (!foundLine) return null;
    const lineCtx = analyzeCursorContext(targetLine, clamped - lineStart);
    if (!lineCtx) return null;
    ctx = {
      ...lineCtx,
      pathSegments: [recordIdx, ...lineCtx.pathSegments],
      tokenFrom: lineCtx.tokenFrom + lineStart,
      tokenTo: lineCtx.tokenTo + lineStart,
    };
  } else {
    ctx = analyzeCursorContext(rawJson, offset);
  }
  if (!ctx) return null;

  const schemas = resolveSchemaAtPath(rootSchema, ctx.pathSegments);
  if (schemas.length === 0) return null;

  const items: JsonSchemaCompletionItem[] = [];
  const seenLabels = new Set<string>();

  if (ctx.mode === "property-key") {
    const requiredSet = new Set<string>();
    for (const s of schemas) {
      if (Array.isArray(s.required)) {
        s.required.forEach((k) => requiredSet.add(k));
      }
    }

    for (const s of schemas) {
      if (!s.properties) continue;
      for (const [propName, rawPropSchema] of Object.entries(s.properties)) {
        if (rawPropSchema === false) continue;
        if (ctx.existingKeys.has(propName) || seenLabels.has(propName)) continue;
        seenLabels.add(propName);
        const propSchema =
          rawPropSchema === true ? {} : resolveSchemaRef(rawPropSchema, rootSchema);
        const isReq = requiredSet.has(propName);
        const snippet = defaultSnippetForSchema(propSchema, rootSchema);
        const escapedKey = JSON.stringify(propName);
        const insertText = ctx.inString
          ? escapedKey.slice(1, -1)
          : `${escapedKey}: ${snippet}`;

        items.push({
          label: propName,
          insertText,
          detail: formatSchemaTypeLabel(propSchema),
          info: propSchema.description ?? propSchema.title,
          kind: "property",
          required: isReq,
          boost: isReq ? 20 : 0,
        });
      }
    }
  } else {
    for (const s of schemas) {
      if (s.const !== undefined) {
        const isStr = typeof s.const === "string" && !isRawBigIntSentinel(s.const);
        if (!(ctx.inString && !isStr)) {
          const serialized = stringifyJsonLossless(s.const);
          const label = ctx.inString && isStr ? (s.const as string) : serialized;
          const insertText =
            ctx.inString && isStr ? JSON.stringify(s.const).slice(1, -1) : serialized;
          if (!seenLabels.has(label)) {
            seenLabels.add(label);
            items.push({
              label,
              insertText,
              detail: "const",
              info: s.description ?? s.title,
              kind: "value",
              boost: 25,
            });
          }
        }
      }

      if (Array.isArray(s.enum)) {
        for (const enumVal of s.enum) {
          const isStr = typeof enumVal === "string" && !isRawBigIntSentinel(enumVal);
          if (ctx.inString && !isStr) continue;
          const serialized = stringifyJsonLossless(enumVal);
          const label = ctx.inString && isStr ? (enumVal as string) : serialized;
          const insertText =
            ctx.inString && isStr ? JSON.stringify(enumVal).slice(1, -1) : serialized;
          if (seenLabels.has(label)) continue;
          seenLabels.add(label);
          items.push({
            label,
            insertText,
            detail: "enum",
            info: s.description ?? s.title,
            kind: "value",
            boost: 15,
          });
        }
      }

      if (s.default !== undefined) {
        const isStr = typeof s.default === "string" && !isRawBigIntSentinel(s.default);
        if (!(ctx.inString && !isStr)) {
          const serialized = stringifyJsonLossless(s.default);
          const label = ctx.inString && isStr ? (s.default as string) : serialized;
          const insertText =
            ctx.inString && isStr ? JSON.stringify(s.default).slice(1, -1) : serialized;
          if (!seenLabels.has(label)) {
            seenLabels.add(label);
            items.push({
              label,
              insertText,
              detail: "default",
              info: s.description ?? s.title,
              kind: "value",
              boost: 12,
            });
          }
        }
      }

      if (!ctx.inString) {
        const types = Array.isArray(s.type) ? s.type : s.type ? [s.type] : [];
        if (types.includes("boolean")) {
          for (const boolVal of ["true", "false"]) {
            if (!seenLabels.has(boolVal)) {
              seenLabels.add(boolVal);
              items.push({ label: boolVal, insertText: boolVal, detail: "boolean", kind: "value", boost: 10 });
            }
          }
        }
        if (types.includes("null") && !seenLabels.has("null")) {
          seenLabels.add("null");
          items.push({ label: "null", insertText: "null", detail: "null", kind: "value", boost: 5 });
        }
      }
    }
  }

  if (items.length === 0) return null;
  return {
    from: ctx.tokenFrom,
    to: ctx.tokenTo,
    items,
  };
}

/**
 * Returns hover documentation from JSON Schema for the JSON key/value under `offset`.
 */
export function getJsonSchemaHover(
  rawJson: string,
  offset: number,
  rootSchema: JsonSchemaObject,
  options?: { isJsonl?: boolean },
): JsonSchemaHoverInfo | null {
  const spans = indexJsonSourceLocations(rawJson, Boolean(options?.isJsonl));
  let bestPointer: string | null = null;
  let bestSpan: JsonSourceSpan | null = null;
  let bestLength = Number.POSITIVE_INFINITY;

  for (const [pointer, span] of spans.entries()) {
    if (!pointer) continue;
    const hitKey =
      span.keyFrom !== undefined &&
      span.keyTo !== undefined &&
      offset >= span.keyFrom &&
      offset <= span.keyTo;
    const hitVal = offset >= span.valueFrom && offset <= span.valueTo;
    if (!hitKey && !hitVal) continue;
    const spanLen = hitKey
      ? span.keyTo! - span.keyFrom!
      : span.valueTo - span.valueFrom;
    if (spanLen < bestLength) {
      bestLength = spanLen;
      bestPointer = pointer;
      bestSpan = span;
    }
  }

  if (!bestPointer || !bestSpan) return null;
  const rawEscapedParts = bestPointer.split("/").slice(1);
  let prefixPointer = "";
  const pathSegments: Array<string | number> = rawEscapedParts.map((escapedPart) => {
    prefixPointer += `/${escapedPart}`;
    const part = unescapePointerSegment(escapedPart);
    const prefixSpan = spans.get(prefixPointer);
    const isObjectProperty = prefixSpan?.keyFrom !== undefined;
    return !isObjectProperty && /^(?:0|[1-9]\d*)$/.test(part) ? Number(part) : part;
  });
  const schemas = resolveSchemaAtPath(rootSchema, pathSegments);
  if (schemas.length === 0) return null;

  const parentSegments = pathSegments.slice(0, -1);
  const lastSegment = pathSegments.at(-1);
  const parentSchemas =
    typeof lastSegment === "string" ? resolveSchemaAtPath(rootSchema, parentSegments) : [];
  const required =
    typeof lastSegment === "string" &&
    parentSchemas.some((p) => Array.isArray(p.required) && p.required.includes(lastSegment));

  // Resolve each metadata field across expanded schemas in order so sibling overrides win
  // while inherited $ref / allOf metadata (title, type, enum, default) is preserved.
  const title = schemas.find((s) => s.title)?.title;
  const description = schemas.find((s) => s.description)?.description;
  const typeLabel = schemas.map((s) => formatSchemaTypeLabel(s)).find(Boolean);
  const enumSource = schemas.find((s) => Array.isArray(s.enum));
  const enumValues = Array.isArray(enumSource?.enum)
    ? enumSource.enum.slice(0, 8).map((v) => stringifyJsonLossless(v))
    : undefined;
  const defaultSource = schemas.find((s) => s.default !== undefined);
  const defaultValue =
    defaultSource !== undefined ? stringifyJsonLossless(defaultSource.default) : undefined;

  if (!title && !description && !typeLabel && !enumValues && !defaultValue) {
    return null;
  }

  const hitKey =
    bestSpan.keyFrom !== undefined &&
    bestSpan.keyTo !== undefined &&
    offset >= bestSpan.keyFrom &&
    offset <= bestSpan.keyTo;

  return {
    from: hitKey ? bestSpan.keyFrom! : bestSpan.valueFrom,
    to: hitKey ? bestSpan.keyTo! : bestSpan.valueTo,
    path: pointerToJsonPath(bestPointer),
    title,
    typeLabel,
    description,
    enumValues,
    defaultValue,
    required,
  };
}

/* ============================================================================
   Remote $schema Fetcher with Local Cache (Opt-In Only)
   ============================================================================ */

const REMOTE_SCHEMA_CACHE_KEY = "folio.remoteSchemaCache.v1";
const REMOTE_SCHEMA_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_CACHED_REMOTE_SCHEMAS = 20;

interface CachedRemoteSchemaEntry {
  fetchedAt: number;
  schema: JsonSchemaObject;
}

const memoryRemoteSchemaCache = new Map<string, CachedRemoteSchemaEntry>();

function readRemoteSchemaCacheStore(): Record<string, CachedRemoteSchemaEntry> {
  try {
    const raw = window.localStorage.getItem(REMOTE_SCHEMA_CACHE_KEY);
    if (!raw) return {};
    const parsed: unknown = parseJsonLossless(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, CachedRemoteSchemaEntry>;
    }
  } catch {
    // ignore
  }
  return {};
}

function writeRemoteSchemaCacheStore(map: Record<string, CachedRemoteSchemaEntry>): void {
  try {
    const keys = Object.keys(map);
    if (keys.length > MAX_CACHED_REMOTE_SCHEMAS) {
      keys
        .sort((a, b) => (map[a]?.fetchedAt ?? 0) - (map[b]?.fetchedAt ?? 0))
        .slice(0, keys.length - MAX_CACHED_REMOTE_SCHEMAS)
        .forEach((k) => delete map[k]);
    }
    window.localStorage.setItem(REMOTE_SCHEMA_CACHE_KEY, stringifyJsonLossless(map));
  } catch {
    // ignore storage quota
  }
}

export async function fetchRemoteSchemaWithCache(url: string): Promise<JsonSchemaObject> {
  const trimmed = url.trim();
  // Upgrade canonical Draft-04/06/07 meta-schema URI http://json-schema.org/... to https://,
  // while continuing to reject arbitrary insecure http:// URLs.
  const fetchUrl = trimmed.replace(/^http:\/\/json-schema\.org\//i, "https://json-schema.org/");
  if (!/^https:\/\/[^\s]+$/i.test(fetchUrl)) {
    throw new Error("Remote $schema must use https:// URL.");
  }

  const now = Date.now();
  const memHit = memoryRemoteSchemaCache.get(trimmed);
  if (memHit && now - memHit.fetchedAt < REMOTE_SCHEMA_TTL_MS) {
    return memHit.schema;
  }

  const diskMap = readRemoteSchemaCacheStore();
  const diskHit = diskMap[trimmed];
  if (diskHit && now - diskHit.fetchedAt < REMOTE_SCHEMA_TTL_MS) {
    memoryRemoteSchemaCache.set(trimmed, diskHit);
    return diskHit.schema;
  }

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), 6000) : undefined;
  try {
    const response = await fetch(fetchUrl, {
      signal: controller?.signal,
      headers: { Accept: "application/schema+json, application/json" },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const parsed: unknown =
      typeof response.text === "function"
        ? parseJsonLossless(await response.text())
        : await response.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Remote schema root must be a JSON object.");
    }
    const entry: CachedRemoteSchemaEntry = {
      fetchedAt: now,
      schema: parsed as JsonSchemaObject,
    };
    memoryRemoteSchemaCache.set(trimmed, entry);
    diskMap[trimmed] = entry;
    writeRemoteSchemaCacheStore(diskMap);
    return entry.schema;
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

export function clearRemoteSchemaCache(): void {
  memoryRemoteSchemaCache.clear();
  try {
    window.localStorage.removeItem(REMOTE_SCHEMA_CACHE_KEY);
  } catch {
    // ignore
  }
}
