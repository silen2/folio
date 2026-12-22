import {
  appendJsonArrayItem,
  deleteJsonNodeAtPath,
  duplicateJsonNodeAtPath,
  getJsonValueAtPath,
  incrementSmartToken,
  renameJsonKeyAtPath,
  setJsonValueAtPath,
} from "./jsonTools";
import {
  formatJsonPathSegment as formatPath,
  isPlainObject,
  isRawBigIntSentinel,
  isUnsafeJsonIntToken,
  wrapRawBigIntSentinel,
} from "./jsonShared";

export type JsonTableSourceKind = "es-hits" | "array" | "dict" | "kv";

export interface JsonTableSource {
  id: string;
  pathSegments: (string | number)[];
  kind: JsonTableSourceKind;
  rowCount: number;
  label: string;
}

export type ColumnInferredType = "string" | "number" | "boolean" | "object" | "mixed";

export interface JsonTableColumn {
  field: string;
  label: string;
  inferredType: ColumnInferredType;
  isKeyCol?: boolean;
  isEsMeta?: boolean;
  hasBigInt?: boolean;
}

export interface JsonTableRow {
  __rowId: string;
  __rowKey: string | number;
  __rawObject: Record<string, unknown>;
  [field: string]: unknown;
}

export interface JsonTableModel {
  source: JsonTableSource;
  columns: JsonTableColumn[];
  rows: JsonTableRow[];
}

const USER_FIELD_ESCAPE_PREFIX = "__folio_col_";
const RESERVED_ROW_META_KEYS = new Set(["__rowId", "__rowKey", "__rawObject", "__key", "__proto__"]);

function encodeUserGridField(rawKey: string, isEsHits = false): string {
  if (
    RESERVED_ROW_META_KEYS.has(rawKey) ||
    rawKey.startsWith(USER_FIELD_ESCAPE_PREFIX) ||
    (isEsHits && rawKey.startsWith("__es_"))
  ) {
    return `${USER_FIELD_ESCAPE_PREFIX}${rawKey}`;
  }
  return rawKey;
}

function decodeUserGridField(field: string): string {
  return field.startsWith(USER_FIELD_ESCAPE_PREFIX)
    ? field.slice(USER_FIELD_ESCAPE_PREFIX.length)
    : field;
}

function buildSafeUserRow(
  src: Record<string, unknown>,
  meta: { __rowId: string; __rowKey: string | number; __rawObject: Record<string, unknown>; __key?: string },
  isEsHits = false,
): JsonTableRow {
  const row: JsonTableRow = {
    __rowId: meta.__rowId,
    __rowKey: meta.__rowKey,
    __rawObject: meta.__rawObject,
  };
  if (meta.__key !== undefined) {
    row.__key = meta.__key;
  }
  for (const [k, v] of Object.entries(src)) {
    const gridField = encodeUserGridField(k, isEsHits);
    Object.defineProperty(row, gridField, {
      value: v,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return row;
}

function isEsHitsArray(arr: unknown[]): boolean {
  if (arr.length === 0) return false;
  let sourceCount = 0;
  for (const item of arr) {
    if (isPlainObject(item) && isPlainObject(readOwnProp(item, "_source"))) {
      sourceCount += 1;
    }
  }
  return sourceCount > 0 && sourceCount >= Math.ceil(arr.length * 0.6);
}

function isObjectArray(arr: unknown[]): boolean {
  if (arr.length === 0) return false;
  let objCount = 0;
  for (const item of arr) {
    if (isPlainObject(item)) objCount += 1;
  }
  return objCount > 0 && objCount >= Math.ceil(arr.length * 0.6);
}

function isHomogeneousDictionary(obj: Record<string, unknown>): boolean {
  const entries = Object.entries(obj);
  if (entries.length < 2) return false;
  const childObjects = entries.filter(([, v]) => isPlainObject(v));
  if (childObjects.length < 2) return false;
  if (childObjects.length / entries.length < 0.7) return false;

  // Ensure child objects actually share at least some structure or have fields
  const keyFreq = new Map<string, number>();
  for (const [, child] of childObjects) {
    for (const k of Object.keys(child as Record<string, unknown>)) {
      keyFreq.set(k, (keyFreq.get(k) ?? 0) + 1);
    }
  }
  if (keyFreq.size === 0) return false;
  const hasSharedKey = [...keyFreq.values()].some((count) => count >= 2);
  return hasSharedKey || childObjects.length >= 2;
}

export function discoverJsonTables(root: unknown): JsonTableSource[] {
  const found: JsonTableSource[] = [];
  const seen = new Set<string>();

  const pushSource = (source: JsonTableSource) => {
    if (seen.has(source.id)) return;
    seen.add(source.id);
    found.push(source);
  };

  const walk = (val: unknown, path: string, segments: (string | number)[], depth: number) => {
    if (depth > 4) return;

    if (Array.isArray(val)) {
      if (isEsHitsArray(val)) {
        pushSource({
          id: path,
          pathSegments: segments,
          kind: "es-hits",
          rowCount: val.length,
          label: `ES _source (${path} · ${val.length})`,
        });
        return;
      }
      if (isObjectArray(val)) {
        pushSource({
          id: path,
          pathSegments: segments,
          kind: "array",
          rowCount: val.length,
          label: `${path} [${val.length}]`,
        });
        // Still inspect first element if nested tables exist inside depth <= 2
        if (depth <= 1 && isPlainObject(val[0])) {
          for (const [k, child] of Object.entries(val[0])) {
            if (Array.isArray(child) && isObjectArray(child)) {
              const nestedPath = formatPath(formatPath(path, 0), k);
              walk(child, nestedPath, [...segments, 0, k], depth + 2);
            }
          }
        }
        return;
      }
      return;
    }

    if (isPlainObject(val)) {
      // Prioritize ES hits envelope: { hits: { hits: [...] } }
      const hitsEnvelope = readOwnProp(val, "hits");
      const innerHits = isPlainObject(hitsEnvelope) ? readOwnProp(hitsEnvelope, "hits") : undefined;
      if (Array.isArray(innerHits) && isEsHitsArray(innerHits)) {
        const hitsPath = formatPath(formatPath(path, "hits"), "hits");
        pushSource({
          id: hitsPath,
          pathSegments: [...segments, "hits", "hits"],
          kind: "es-hits",
          rowCount: innerHits.length,
          label: `ES _source (${hitsPath} · ${innerHits.length})`,
        });
      }

      if (isHomogeneousDictionary(val)) {
        const count = Object.values(val).filter(isPlainObject).length;
        pushSource({
          id: path,
          pathSegments: segments,
          kind: "dict",
          rowCount: count,
          label: `${path} {${count}}`,
        });
      }

      for (const [k, child] of Object.entries(val)) {
        if (child !== null && typeof child === "object") {
          walk(child, formatPath(path, k), [...segments, k], depth + 1);
        }
      }
    }
  };

  walk(root, "$", [], 0);

  // Sort: ES hits first, then shallower paths & larger row counts
  found.sort((a, b) => {
    const rank = (k: JsonTableSourceKind) =>
      k === "es-hits" ? 0 : k === "array" ? 1 : k === "dict" ? 2 : 3;
    const rDiff = rank(a.kind) - rank(b.kind);
    if (rDiff !== 0) return rDiff;
    if (a.pathSegments.length !== b.pathSegments.length) {
      return a.pathSegments.length - b.pathSegments.length;
    }
    return b.rowCount - a.rowCount;
  });

  // Fallback KV table if root is a plain object (even if no nested arrays/dicts found)
  if (found.length === 0 && isPlainObject(root)) {
    found.push({
      id: "$",
      pathSegments: [],
      kind: "kv",
      rowCount: Object.keys(root).length,
      label: `$ {${Object.keys(root).length}}`,
    });
  }

  return found;
}

function inferColumnType(values: unknown[]): ColumnInferredType {
  const seen = new Set<string>();
  for (const val of values) {
    if (val === null || val === undefined) continue;
    if (typeof val === "object") seen.add("object");
    else if (typeof val === "number" || isRawBigIntSentinel(val)) seen.add("number");
    else if (typeof val === "boolean") seen.add("boolean");
    else seen.add("string");
  }
  if (seen.size === 0) return "string";
  if (seen.size === 1) {
    return [...seen][0] as ColumnInferredType;
  }
  return "mixed";
}

function readOwnProp(obj: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined;
}

export function buildJsonTableModel(
  root: unknown,
  source: JsonTableSource,
): JsonTableModel {
  const target = getJsonValueAtPath(root, source.pathSegments);

  if (source.kind === "kv" && isPlainObject(target)) {
    const rows: JsonTableRow[] = Object.entries(target).map(([k, v]) => ({
      __rowId: `kv-${k}`,
      __rowKey: k,
      __rawObject: { key: k, value: v },
      __key: k,
      value: v,
    }));
    return {
      source,
      columns: [
        { field: "__key", label: "__key", inferredType: "string", isKeyCol: true },
        { field: "value", label: "value", inferredType: "mixed" },
      ],
      rows,
    };
  }

  if (source.kind === "es-hits" && Array.isArray(target)) {
    const colOrder: string[] = [];
    const colSet = new Set<string>();
    const metaFields = ["_id", "_score", "_index"].filter((m) =>
      target.some((item) => isPlainObject(item) && readOwnProp(item, m) !== undefined),
    );

    const rows: JsonTableRow[] = [];
    target.forEach((item, index) => {
      if (!isPlainObject(item)) return;
      const rawSource = readOwnProp(item, "_source");
      const src = isPlainObject(rawSource) ? rawSource : item;
      for (const k of Object.keys(src)) {
        if (!colSet.has(k)) {
          colSet.add(k);
          colOrder.push(k);
        }
      }
      const row = buildSafeUserRow(
        src,
        {
          __rowId: `es-${index}`,
          __rowKey: index,
          __rawObject: src,
        },
        true,
      );
      for (const m of metaFields) {
        Object.defineProperty(row, `__es_${m}`, {
          value: readOwnProp(item, m),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      rows.push(row);
    });

    const columns: JsonTableColumn[] = [
      ...metaFields.map((m) => ({
        field: `__es_${m}`,
        label: m,
        inferredType: inferColumnType(rows.map((r) => readOwnProp(r, `__es_${m}`))),
        isEsMeta: true,
      })),
      ...colOrder.map((rawKey) => {
        const field = encodeUserGridField(rawKey, true);
        const colValues = rows.map((r) => readOwnProp(r, field));
        return {
          field,
          label: rawKey,
          inferredType: inferColumnType(colValues),
          hasBigInt: colValues.some((v) => isRawBigIntSentinel(v)),
        };
      }),
    ];

    return { source, columns, rows };
  }

  if (source.kind === "array" && Array.isArray(target)) {
    const colOrder: string[] = [];
    const colSet = new Set<string>();
    const rows: JsonTableRow[] = [];

    target.forEach((item, index) => {
      if (!isPlainObject(item)) return;
      for (const k of Object.keys(item)) {
        if (!colSet.has(k)) {
          colSet.add(k);
          colOrder.push(k);
        }
      }
      rows.push(
        buildSafeUserRow(item, {
          __rowId: `arr-${index}`,
          __rowKey: index,
          __rawObject: item,
        }),
      );
    });

    const columns: JsonTableColumn[] = colOrder.map((rawKey) => {
      const field = encodeUserGridField(rawKey);
      const colValues = rows.map((r) => readOwnProp(r, field));
      return {
        field,
        label: rawKey,
        inferredType: inferColumnType(colValues),
        hasBigInt: colValues.some((v) => isRawBigIntSentinel(v)),
      };
    });

    return { source, columns, rows };
  }

  if (source.kind === "dict" && isPlainObject(target)) {
    const colOrder: string[] = [];
    const colSet = new Set<string>();
    const rows: JsonTableRow[] = [];

    for (const [key, item] of Object.entries(target)) {
      if (!isPlainObject(item)) continue;
      for (const k of Object.keys(item)) {
        if (!colSet.has(k)) {
          colSet.add(k);
          colOrder.push(k);
        }
      }
      rows.push(
        buildSafeUserRow(item, {
          __rowId: `dict-${key}`,
          __rowKey: key,
          __rawObject: item,
          __key: key,
        }),
      );
    }

    const columns: JsonTableColumn[] = [
      { field: "__key", label: "__key", inferredType: "string", isKeyCol: true },
      ...colOrder.map((rawKey) => {
        const field = encodeUserGridField(rawKey);
        const colValues = rows.map((r) => readOwnProp(r, field));
        return {
          field,
          label: rawKey,
          inferredType: inferColumnType(colValues),
          hasBigInt: colValues.some((v) => isRawBigIntSentinel(v)),
        };
      }),
    ];

    return { source, columns, rows };
  }

  return { source, columns: [], rows: [] };
}

export function coerceEditedTableValue(
  rawInput: unknown,
  originalValue: unknown,
  inferredType: ColumnInferredType,
  preserveBigInt = false,
): { ok: true; value: unknown } | { ok: false; error: "number" } {
  if (typeof rawInput !== "string") {
    return { ok: true, value: rawInput };
  }

  const trimmed = rawInput.trim();
  const targetType =
    originalValue !== null && originalValue !== undefined
      ? isRawBigIntSentinel(originalValue)
        ? "number"
        : typeof originalValue
      : inferredType;

  if (targetType === "number") {
    if (trimmed === "" || trimmed.toLowerCase() === "null") {
      return { ok: true, value: null };
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      return { ok: false, error: "number" };
    }
    // Never silently round 64-bit Snowflake/BigInt IDs beyond JS safe integer precision (including leading `+`)
    if (/^[+-]?\d{16,}$/.test(trimmed) && !Number.isSafeInteger(parsed)) {
      const normalizedInt = trimmed.startsWith("+") ? trimmed.slice(1) : trimmed;
      return {
        ok: true,
        value:
          (preserveBigInt || isRawBigIntSentinel(originalValue)) &&
          isUnsafeJsonIntToken(normalizedInt)
            ? wrapRawBigIntSentinel(normalizedInt)
            : normalizedInt,
      };
    }
    return { ok: true, value: parsed };
  }

  if (targetType === "boolean") {
    if (trimmed.toLowerCase() === "true" || trimmed === "1") {
      return { ok: true, value: true };
    }
    if (trimmed.toLowerCase() === "false" || trimmed === "0") {
      return { ok: true, value: false };
    }
    if (trimmed === "" || trimmed.toLowerCase() === "null") {
      return { ok: true, value: null };
    }
    return { ok: true, value: rawInput };
  }

  if (targetType === "string") {
    return { ok: true, value: rawInput };
  }

  // mixed / null original: smart parse null/boolean/number, else string
  if (trimmed === "null") return { ok: true, value: null };
  if (trimmed === "true") return { ok: true, value: true };
  if (trimmed === "false") return { ok: true, value: false };
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    const isLongInt = /^-?\d{16,}$/.test(trimmed);
    if (Number.isFinite(num) && (!isLongInt || Number.isSafeInteger(num))) {
      return { ok: true, value: num };
    }
  }
  return { ok: true, value: rawInput };
}

export function readJsonTableCellRawValue(
  root: unknown,
  source: JsonTableSource,
  rowKey: string | number,
  field: string,
): unknown {
  if (source.kind === "kv") {
    if (field === "__key") return String(rowKey);
    return getJsonValueAtPath(root, [...source.pathSegments, String(rowKey)]);
  }
  if (source.kind === "dict") {
    if (field === "__key") return String(rowKey);
    return getJsonValueAtPath(root, [...source.pathSegments, String(rowKey), decodeUserGridField(field)]);
  }
  if (source.kind === "es-hits") {
    const idx = Number(rowKey);
    if (field.startsWith("__es_")) {
      return getJsonValueAtPath(root, [...source.pathSegments, idx, field.slice(5)]);
    }
    const propKey = decodeUserGridField(field);
    const rowObj = getJsonValueAtPath(root, [...source.pathSegments, idx]);
    if (isPlainObject(rowObj) && isPlainObject(readOwnProp(rowObj, "_source"))) {
      return getJsonValueAtPath(root, [...source.pathSegments, idx, "_source", propKey]);
    }
    return getJsonValueAtPath(root, [...source.pathSegments, idx, propKey]);
  }
  const idx = Number(rowKey);
  return getJsonValueAtPath(root, [...source.pathSegments, idx, decodeUserGridField(field)]);
}

export function applyJsonTableCellEdit(
  root: unknown,
  source: JsonTableSource,
  rowKey: string | number,
  field: string,
  nextValue: unknown,
): { nextRoot: unknown; error?: string } {
  if (source.kind === "kv") {
    if (field === "__key") {
      return renameJsonKeyAtPath(root, source.pathSegments, String(rowKey), String(nextValue));
    }
    return { nextRoot: setJsonValueAtPath(root, [...source.pathSegments, String(rowKey)], nextValue) };
  }

  if (source.kind === "dict") {
    if (field === "__key") {
      return renameJsonKeyAtPath(root, source.pathSegments, String(rowKey), String(nextValue));
    }
    return {
      nextRoot: setJsonValueAtPath(
        root,
        [...source.pathSegments, String(rowKey), decodeUserGridField(field)],
        nextValue,
      ),
    };
  }

  if (source.kind === "es-hits") {
    const idx = Number(rowKey);
    if (field.startsWith("__es_")) {
      const metaKey = field.slice(5);
      return {
        nextRoot: setJsonValueAtPath(root, [...source.pathSegments, idx, metaKey], nextValue),
      };
    }
    const propKey = decodeUserGridField(field);
    const rowObj = getJsonValueAtPath(root, [...source.pathSegments, idx]);
    if (isPlainObject(rowObj) && isPlainObject(readOwnProp(rowObj, "_source"))) {
      return {
        nextRoot: setJsonValueAtPath(
          root,
          [...source.pathSegments, idx, "_source", propKey],
          nextValue,
        ),
      };
    }
    return {
      nextRoot: setJsonValueAtPath(root, [...source.pathSegments, idx, propKey], nextValue),
    };
  }

  // array
  const idx = Number(rowKey);
  return {
    nextRoot: setJsonValueAtPath(root, [...source.pathSegments, idx, decodeUserGridField(field)], nextValue),
  };
}

export function addJsonTableRow(root: unknown, source: JsonTableSource): unknown {
  if (source.kind === "array" || source.kind === "es-hits") {
    return appendJsonArrayItem(root, source.pathSegments, true).nextRoot;
  }

  const target = getJsonValueAtPath(root, source.pathSegments);
  if (source.kind === "dict" && isPlainObject(target)) {
    const keys = Object.keys(target);
    let lastObjectKey: string | undefined;
    for (let i = keys.length - 1; i >= 0; i -= 1) {
      if (isPlainObject(readOwnProp(target, keys[i]))) {
        lastObjectKey = keys[i];
        break;
      }
    }
    if (lastObjectKey !== undefined) {
      return duplicateJsonNodeAtPath(root, source.pathSegments, lastObjectKey).nextRoot;
    }
    const newKey = incrementSmartToken("item_1", new Set(keys));
    return setJsonValueAtPath(root, [...source.pathSegments, newKey], {});
  }

  if (source.kind === "kv" && isPlainObject(target)) {
    const newKey = incrementSmartToken("field_1", new Set(Object.keys(target)));
    return setJsonValueAtPath(root, [...source.pathSegments, newKey], "");
  }

  return root;
}

export function duplicateJsonTableRow(
  root: unknown,
  source: JsonTableSource,
  rowKey: string | number,
): unknown {
  return duplicateJsonNodeAtPath(root, source.pathSegments, rowKey).nextRoot;
}

export function deleteJsonTableRows(
  root: unknown,
  source: JsonTableSource,
  rowKeys: (string | number)[],
): unknown {
  let next = root;
  if (source.kind === "array" || source.kind === "es-hits") {
    const indices = [...new Set(rowKeys.map(Number))]
      .filter((n) => Number.isInteger(n))
      .sort((a, b) => b - a);
    for (const idx of indices) {
      next = deleteJsonNodeAtPath(next, [...source.pathSegments, idx]);
    }
    return next;
  }
  for (const key of rowKeys) {
    next = deleteJsonNodeAtPath(next, [...source.pathSegments, String(key)]);
  }
  return next;
}

export interface JsonColumnStats {
  field: string;
  label: string;
  totalRows: number;
  nonEmpty: number;
  uniqueCount: number;
  numericCount: number;
  sum?: number;
  avg?: number;
  min?: number;
  max?: number;
}

export function computeJsonColumnStats(
  rows: JsonTableRow[],
  col: JsonTableColumn,
): JsonColumnStats {
  const unique = new Set<string>();
  let nonEmpty = 0;
  let numericCount = 0;
  let sum = 0;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;

  for (const row of rows) {
    const val = readOwnProp(row, col.field);
    if (val === null || val === undefined || val === "") continue;
    nonEmpty += 1;
    unique.add(typeof val === "object" ? JSON.stringify(val) : String(val));
    if (typeof val === "number" && Number.isFinite(val)) {
      numericCount += 1;
      sum += val;
      if (val < min) min = val;
      if (val > max) max = val;
    }
  }

  return {
    field: col.field,
    label: col.label,
    totalRows: rows.length,
    nonEmpty,
    uniqueCount: unique.size,
    numericCount,
    ...(numericCount > 0 ? { sum, avg: sum / numericCount, min, max } : {}),
  };
}
