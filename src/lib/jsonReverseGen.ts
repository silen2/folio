import { tLib } from "./i18n";
import { toPascalCase } from "./javaJsonTools";
import { isSnowflakeLikeId } from "./csvWorkbench";
import { isPlainRecord, isRawBigIntSentinel, setOwnProp, unwrapRawBigIntSentinel } from "./jsonShared";

const GDSCRIPT_KEYWORDS = new Set([
  "if", "elif", "else", "for", "while", "match", "break", "continue", "pass", "return",
  "class", "class_name", "extends", "is", "in", "as", "self", "super", "signal", "func",
  "static", "const", "enum", "var", "breakpoint", "preload", "await", "yield", "assert",
  "void", "PI", "TAU", "INF", "NAN", "true", "false", "null", "and", "or", "not", "export",
  "tool", "master", "puppet", "slave", "remote", "sync", "onready",
]);

function toSafeIdentifier(raw: string, fallback = "field"): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_]/g, "_").replace(/^(\d)/, "_$1");
  return cleaned || fallback;
}

function toSafeGdIdentifier(raw: string, used: Set<string>): string {
  const rawBase = toSafeIdentifier(toSnakeCase(raw) || raw);
  const base0 = /^_+$/.test(rawBase) ? "field_value" : rawBase;
  const base = GDSCRIPT_KEYWORDS.has(base0) ? `${base0}_val` : base0;
  let candidate = base;
  let n = 2;
  while (used.has(candidate)) {
    candidate = `${base}_${n}`;
    n += 1;
  }
  used.add(candidate);
  return candidate;
}

function toSnakeCase(raw: string): string {
  return raw
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^A-Za-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
}

function inferStringFormat(val: string): string | undefined {
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(val)) return "date-time";
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) return "date";
  if (/^https?:\/\/\S+$/i.test(val)) return "uri";
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) return "email";
  return undefined;
}

/* ============================================================================
   1. JSON -> Draft-07 JSON Schema Generator
   ============================================================================ */

type SchemaNode = Record<string, unknown>;

function mergeSchemas(schemas: SchemaNode[]): SchemaNode {
  if (schemas.length === 0) return {};
  if (schemas.length === 1) return schemas[0];

  const types = new Set<string>();
  const objectSamples: SchemaNode[] = [];
  const arrayItemSchemas: SchemaNode[] = [];

  const schemaIncludesType = (s: SchemaNode, target: string): boolean =>
    s.type === target || (Array.isArray(s.type) && s.type.includes(target));

  for (const s of schemas) {
    if (typeof s.type === "string") types.add(s.type);
    else if (Array.isArray(s.type)) {
      for (const t of s.type) if (typeof t === "string") types.add(t);
    }
    if (schemaIncludesType(s, "object") && isPlainRecord(s.properties)) {
      objectSamples.push(s);
    }
    if (schemaIncludesType(s, "array") && isPlainRecord(s.items)) {
      arrayItemSchemas.push(s.items);
    }
  }

  // Integer + number collapses to number
  if (types.has("integer") && types.has("number")) {
    types.delete("integer");
  }

  const hasNull = types.has("null");
  const nonNullTypes = [...types].filter((t) => t !== "null");

  if (nonNullTypes.length === 1 && nonNullTypes[0] === "object" && objectSamples.length > 0) {
    const keySchemas = new Map<string, SchemaNode[]>();
    const keyCounts = new Map<string, number>();
    for (const sample of objectSamples) {
      const props = sample.properties as Record<string, SchemaNode>;
      const reqSet = new Set(
        Array.isArray(sample.required)
          ? sample.required.filter((r): r is string => typeof r === "string")
          : [],
      );
      for (const [k, v] of Object.entries(props)) {
        if (reqSet.has(k)) {
          keyCounts.set(k, (keyCounts.get(k) ?? 0) + 1);
        }
        const list = keySchemas.get(k);
        if (list) list.push(v);
        else keySchemas.set(k, [v]);
      }
    }
    const mergedProps: Record<string, SchemaNode> = {};
    const required: string[] = [];
    for (const [k, list] of keySchemas.entries()) {
      setOwnProp(mergedProps, k, mergeSchemas(list));
      if (keyCounts.get(k) === objectSamples.length) {
        required.push(k);
      }
    }
    const out: SchemaNode = {
      type: hasNull ? ["object", "null"] : "object",
      properties: mergedProps,
    };
    if (required.length > 0) out.required = required;
    return out;
  }

  if (nonNullTypes.length === 1 && nonNullTypes[0] === "array") {
    return {
      type: hasNull ? ["array", "null"] : "array",
      items: arrayItemSchemas.length > 0 ? mergeSchemas(arrayItemSchemas) : {},
    };
  }

  const typeList = [...types];
  if (typeList.length === 1) {
    const formats = new Set(schemas.map((s) => (typeof s.format === "string" ? s.format : "")));
    const commonFormat = formats.size === 1 ? [...formats][0] : "";
    return commonFormat ? { type: typeList[0], format: commonFormat } : { type: typeList[0] };
  }
  if (typeList.length > 1) return { type: typeList };
  return {};
}

const MAX_REVERSE_GEN_DEPTH = 128;

function inferSchemaNode(value: unknown, depth = 0): SchemaNode {
  if (depth >= MAX_REVERSE_GEN_DEPTH) return {};
  if (value === null) return { type: "null" };
  if (typeof value === "boolean") return { type: "boolean" };
  if (isRawBigIntSentinel(value)) return { type: "integer" };
  if (typeof value === "number") {
    return { type: Number.isInteger(value) ? "integer" : "number" };
  }
  if (typeof value === "string") {
    const fmt = inferStringFormat(value);
    return fmt ? { type: "string", format: fmt } : { type: "string" };
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return { type: "array", items: {} };
    const sample = value.slice(0, 100).map((item) => inferSchemaNode(item, depth + 1));
    return { type: "array", items: mergeSchemas(sample) };
  }
  if (isPlainRecord(value)) {
    const properties: Record<string, SchemaNode> = {};
    const required: string[] = [];
    for (const [k, v] of Object.entries(value)) {
      if (k === "$schema") continue;
      setOwnProp(properties, k, inferSchemaNode(v, depth + 1));
      if (v !== null && v !== undefined) required.push(k);
    }
    const node: SchemaNode = { type: "object", properties };
    if (required.length > 0) node.required = required;
    return node;
  }
  return {};
}

export function generateJsonSchemaFromSample(
  data: unknown,
  options?: { title?: string },
): string {
  const root = inferSchemaNode(data);
  const schema: SchemaNode = {
    $schema: "http://json-schema.org/draft-07/schema#",
    ...(options?.title ? { title: options.title } : {}),
    ...root,
  };
  return JSON.stringify(schema, null, 2);
}

/* ============================================================================
   2. JSON -> Godot 4 GDScript class_name Generator
   ============================================================================ */

interface ObjectShapeField {
  key: string;
  samples: unknown[];
  optional: boolean;
}

function mergeObjectShapes(objects: Record<string, unknown>[]): ObjectShapeField[] {
  const map = new Map<string, { samples: unknown[]; count: number }>();
  for (const obj of objects) {
    for (const [k, v] of Object.entries(obj)) {
      if (k === "$schema") continue;
      const entry = map.get(k);
      if (entry) {
        entry.samples.push(v);
        entry.count += 1;
      } else {
        map.set(k, { samples: [v], count: 1 });
      }
    }
  }
  return [...map.entries()].map(([key, info]) => ({
    key,
    samples: info.samples,
    optional: info.count < objects.length || info.samples.some((s) => s === null),
  }));
}

const GD_RESERVED_TYPE_NAMES = new Set([
  "Variant", "Object", "RefCounted", "Resource", "Node", "Node2D", "Node3D", "Control",
  "Dictionary", "Array", "String", "StringName", "NodePath",
  "PackedByteArray", "PackedInt32Array", "PackedInt64Array",
  "PackedFloat32Array", "PackedFloat64Array", "PackedStringArray",
  "PackedVector2Array", "PackedVector3Array", "PackedColorArray",
  "Vector2", "Vector2i", "Vector3", "Vector3i", "Vector4", "Vector4i",
  "Rect2", "Rect2i", "Transform2D", "Transform3D", "Basis", "Quaternion", "AABB", "Plane",
  "Color", "Callable", "Signal", "RID", "Error",
  "PI", "TAU", "INF", "NAN",
  "int", "float", "bool", "void",
]);

export function generateGdscriptFromJson(
  data: unknown,
  options?: { className?: string },
): string {
  const rawRoot = toPascalCase(options?.className || "ConfigData") || "ConfigData";
  const rootName = GD_RESERVED_TYPE_NAMES.has(rawRoot) ? `${rawRoot}Data` : rawRoot;
  const nestedClasses: string[] = [];
  const usedNames = new Set<string>([rootName, ...GD_RESERVED_TYPE_NAMES]);

  const allocClassName = (hint: string): string => {
    const rawBase = toPascalCase(hint) || "Item";
    const base = GD_RESERVED_TYPE_NAMES.has(rawBase) ? `${rawBase}Data` : rawBase;
    let name = base;
    let i = 2;
    while (usedNames.has(name)) {
      name = `${base}${i}`;
      i += 1;
    }
    usedNames.add(name);
    return name;
  };

  const inferGdType = (
    fieldKey: string,
    samples: unknown[],
    depth = 0,
  ): { gdType: string; defaultExpr: string; nestedClass?: string; isArrayOfClass?: string } => {
    if (depth >= MAX_REVERSE_GEN_DEPTH) return { gdType: "Variant", defaultExpr: "null" };
    const nonNull = samples.filter((v) => v !== null && v !== undefined);
    if (nonNull.length === 0) return { gdType: "Variant", defaultExpr: "null" };

    if (nonNull.every((v) => typeof v === "boolean")) {
      return { gdType: "bool", defaultExpr: "false" };
    }
    if (nonNull.every((v) => typeof v === "number" || isRawBigIntSentinel(v))) {
      const allInt = nonNull.every((v) => isRawBigIntSentinel(v) || Number.isInteger(v as number));
      return allInt
        ? { gdType: "int", defaultExpr: "0" }
        : { gdType: "float", defaultExpr: "0.0" };
    }
    if (nonNull.every((v) => typeof v === "string" && !isRawBigIntSentinel(v))) {
      return { gdType: "String", defaultExpr: '""' };
    }
    if (nonNull.every(isPlainRecord)) {
      const cls = allocClassName(fieldKey);
      buildClass(cls, nonNull as Record<string, unknown>[], true, depth + 1);
      return { gdType: cls, defaultExpr: "null", nestedClass: cls };
    }
    if (nonNull.every(Array.isArray)) {
      const allElems = (nonNull as unknown[][]).flat();
      const hasNullElem = allElems.some((x) => x === null || x === undefined);
      const flat = allElems.filter((x) => x !== null && x !== undefined);
      if (flat.length === 0) return { gdType: "Array", defaultExpr: "[]" };
      if (!hasNullElem) {
        if (flat.every((x) => isRawBigIntSentinel(x) || (typeof x === "number" && Number.isInteger(x)))) {
          return { gdType: "Array[int]", defaultExpr: "[]" };
        }
        if (flat.every((x) => typeof x === "number" || isRawBigIntSentinel(x))) {
          return { gdType: "Array[float]", defaultExpr: "[]" };
        }
        if (flat.every((x) => typeof x === "string" && !isRawBigIntSentinel(x))) {
          return { gdType: "Array[String]", defaultExpr: "[]" };
        }
        if (flat.every((x) => typeof x === "boolean")) return { gdType: "Array[bool]", defaultExpr: "[]" };
      }
      if (flat.every(isPlainRecord)) {
        const singular = fieldKey.endsWith("s") && fieldKey.length > 2 ? fieldKey.slice(0, -1) : `${fieldKey}Item`;
        const cls = allocClassName(singular);
        buildClass(cls, flat as Record<string, unknown>[], true, depth + 1);
        return { gdType: `Array[${cls}]`, defaultExpr: "[]", isArrayOfClass: cls };
      }
      return { gdType: "Array", defaultExpr: "[]" };
    }
    return { gdType: "Variant", defaultExpr: "null" };
  };

  const buildClass = (
    name: string,
    objs: Record<string, unknown>[],
    isInner: boolean,
    depth = 0,
  ): string => {
    const fields = mergeObjectShapes(objs);
    const indent = isInner ? "\t" : "";
    const lines: string[] = [];
    if (isInner) {
      lines.push(`class ${name}:`);
    } else {
      lines.push(`class_name ${name}`);
      lines.push("extends RefCounted");
      lines.push("");
    }

    const fieldDecls: Array<{
      prop: string;
      rawKey: string;
      gdType: string;
      defaultExpr: string;
      nestedClass?: string;
      isArrayOfClass?: string;
    }> = [];

    const usedProps = new Set<string>([
      "from_dict",
      "to_dict",
      "new",
      "free",
      "duplicate",
      "get",
      "set",
      "call",
      "connect",
      "emit_signal",
    ]);
    for (const f of fields) {
      const prop = toSafeGdIdentifier(f.key, usedProps);
      const inferred = inferGdType(f.key, f.samples, depth + 1);
      fieldDecls.push({ prop, rawKey: f.key, ...inferred });
      lines.push(`${indent}var ${prop}: ${inferred.gdType} = ${inferred.defaultExpr}`);
    }

    lines.push("");
    lines.push(`${indent}static func from_dict(data: Dictionary) -> ${name}:`);
    lines.push(`${indent}\tvar inst := ${name}.new()`);
    for (const fd of fieldDecls) {
      const keyLit = JSON.stringify(fd.rawKey);
      if (fd.nestedClass) {
        lines.push(`${indent}\tif data.has(${keyLit}) and data[${keyLit}] is Dictionary:`);
        lines.push(`${indent}\t\tinst.${fd.prop} = ${fd.nestedClass}.from_dict(data[${keyLit}])`);
      } else if (fd.isArrayOfClass) {
        lines.push(`${indent}\tif data.has(${keyLit}) and data[${keyLit}] is Array:`);
        lines.push(`${indent}\t\tfor item in data[${keyLit}]:`);
        lines.push(`${indent}\t\t\tif item is Dictionary:`);
        lines.push(`${indent}\t\t\t\tinst.${fd.prop}.append(${fd.isArrayOfClass}.from_dict(item))`);
      } else if (fd.gdType.startsWith("Array[")) {
        lines.push(`${indent}\tif data.has(${keyLit}) and data[${keyLit}] is Array:`);
        lines.push(`${indent}\t\tinst.${fd.prop}.assign(data[${keyLit}])`);
      } else {
        lines.push(`${indent}\tif data.has(${keyLit}) and data[${keyLit}] != null:`);
        lines.push(`${indent}\t\tinst.${fd.prop} = data[${keyLit}]`);
      }
    }
    lines.push(`${indent}\treturn inst`);

    lines.push("");
    lines.push(`${indent}func to_dict() -> Dictionary:`);
    lines.push(`${indent}\treturn {`);
    for (const fd of fieldDecls) {
      const keyLit = JSON.stringify(fd.rawKey);
      if (fd.nestedClass) {
        lines.push(`${indent}\t\t${keyLit}: ${fd.prop}.to_dict() if ${fd.prop} != null else null,`);
      } else if (fd.isArrayOfClass) {
        lines.push(`${indent}\t\t${keyLit}: ${fd.prop}.map(func(x): return x.to_dict()),`);
      } else {
        lines.push(`${indent}\t\t${keyLit}: ${fd.prop},`);
      }
    }
    lines.push(`${indent}\t}`);

    const block = lines.join("\n");
    if (isInner) nestedClasses.push(block);
    return block;
  };

  let rootObjects: Record<string, unknown>[] = [];
  if (isPlainRecord(data)) {
    rootObjects = [data];
  } else if (Array.isArray(data)) {
    rootObjects = data.filter(isPlainRecord);
  }
  if (rootObjects.length === 0) {
    throw new Error(tLib("JSON 根节点需为对象或对象数组才能生成 GDScript 类。"));
  }

  const mainClass = buildClass(rootName, rootObjects, false);
  return nestedClasses.length > 0 ? `${mainClass}\n\n${nestedClasses.join("\n\n")}` : mainClass;
}

/* ============================================================================
   3. JSON -> TypeScript Interfaces Generator
   ============================================================================ */

const TS_RESERVED_TYPE_NAMES = new Set([
  "Record",
  "Array",
  "ReadonlyArray",
  "Date",
  "Map",
  "Set",
  "WeakMap",
  "WeakSet",
  "Promise",
  "Partial",
  "Required",
  "Readonly",
  "Pick",
  "Omit",
  "Exclude",
  "Extract",
  "NonNullable",
  "ReturnType",
  "Parameters",
  "Object",
  "String",
  "Number",
  "Boolean",
  "Symbol",
  "BigInt",
  "Function",
  "Error",
  "RegExp",
]);

export function generateTypeScriptFromJson(
  data: unknown,
  options?: { rootName?: string },
): string {
  const rawRoot = toPascalCase(options?.rootName || "RootData") || "RootData";
  const rootName = TS_RESERVED_TYPE_NAMES.has(rawRoot) ? `${rawRoot}Data` : rawRoot;
  const interfaces: string[] = [];
  const usedNames = new Set<string>([rootName]);

  const allocName = (hint: string): string => {
    const rawBase = toPascalCase(hint) || "Item";
    const base = TS_RESERVED_TYPE_NAMES.has(rawBase) ? `${rawBase}Data` : rawBase;
    let name = base;
    let i = 2;
    while (usedNames.has(name)) {
      name = `${base}${i}`;
      i += 1;
    }
    usedNames.add(name);
    return name;
  };

  const inferTsType = (fieldKey: string, samples: unknown[], depth = 0): string => {
    if (depth >= MAX_REVERSE_GEN_DEPTH) return "unknown";
    const hasNull = samples.some((v) => v === null);
    const nonNull = samples.filter((v) => v !== null && v !== undefined);
    if (nonNull.length === 0) return "unknown";

    const parts = new Set<string>();
    const objs: Record<string, unknown>[] = [];
    const arrItems: unknown[] = [];

    for (const v of nonNull) {
      if (isRawBigIntSentinel(v)) parts.add("number");
      else if (typeof v === "string") parts.add("string");
      else if (typeof v === "number") parts.add("number");
      else if (typeof v === "boolean") parts.add("boolean");
      else if (Array.isArray(v)) {
        const limit = Math.min(v.length, 500);
        for (let i = 0; i < limit && arrItems.length < 2000; i += 1) {
          arrItems.push(v[i]);
        }
      }
      else if (isPlainRecord(v)) objs.push(v);
    }

    if (objs.length > 0) {
      const cls = allocName(fieldKey);
      emitInterface(cls, objs, depth + 1);
      parts.add(cls);
    }
    if (nonNull.some(Array.isArray)) {
      if (arrItems.length === 0) {
        parts.add("unknown[]");
      } else {
        const singular = fieldKey.endsWith("s") && fieldKey.length > 2 ? fieldKey.slice(0, -1) : `${fieldKey}Item`;
        const itemType = inferTsType(singular, arrItems, depth + 1);
        parts.add(itemType.includes("|") ? `(${itemType})[]` : `${itemType}[]`);
      }
    }
    if (hasNull) parts.add("null");
    return [...parts].join(" | ") || "unknown";
  };

  const emitInterface = (name: string, objs: Record<string, unknown>[], depth = 0) => {
    const fields = mergeObjectShapes(objs);
    const lines = [`export interface ${name} {`];
    for (const f of fields) {
      const safeKey = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(f.key) ? f.key : JSON.stringify(f.key);
      const tsType = inferTsType(f.key, f.samples, depth + 1);
      lines.push(`  ${safeKey}${f.optional ? "?" : ""}: ${tsType};`);
    }
    lines.push("}");
    interfaces.push(lines.join("\n"));
  };

  if (isPlainRecord(data)) {
    emitInterface(rootName, [data]);
  } else if (Array.isArray(data) && data.some(isPlainRecord)) {
    emitInterface(rootName, data.filter(isPlainRecord));
  } else {
    throw new Error(tLib("JSON 根节点需为对象或对象数组才能生成 TypeScript 接口。"));
  }

  return interfaces.reverse().join("\n\n");
}

/* ============================================================================
   4. JSON -> SQL CREATE TABLE DDL Generator (MySQL / PostgreSQL)
   ============================================================================ */

export type SqlDdlDialect = "mysql" | "postgres";

// Exact IEEE-754 float64 power of two: signed 64-bit BIGINT spans [-2^63, 2^63 - 1].
const SIGNED_INT64_BOUND = 2 ** 63;

export function generateSqlDdlFromJson(
  data: unknown,
  options?: { tableName?: string; dialect?: SqlDdlDialect },
): string {
  const dialect = options?.dialect ?? "mysql";
  const quoteId = (id: string) =>
    dialect === "postgres" ? `"${id.replace(/"/g, '""')}"` : `\`${id.replace(/`/g, "``")}\``;
  const tableName = toSnakeCase(options?.tableName || "records") || "records";

  let rows: Record<string, unknown>[] = [];
  if (Array.isArray(data)) {
    rows = data.filter(isPlainRecord);
  } else if (isPlainRecord(data)) {
    const nested = Object.values(data).find(
      (v) => Array.isArray(v) && v.length > 0 && v.every(isPlainRecord),
    );
    rows = Array.isArray(nested) ? (nested as Record<string, unknown>[]) : [data];
  }
  if (rows.length === 0) {
    throw new Error(tLib("JSON 根节点需包含对象记录才能生成建表 SQL。"));
  }

  const fields = mergeObjectShapes(rows.slice(0, 500));
  if (fields.length === 0) {
    throw new Error(tLib("JSON 对象不包含可推断的字段列，无法生成建表 SQL。"));
  }
  const colLines: string[] = [];
  const usedCols = new Set<string>();
  let pkCol: string | undefined;

  for (const f of fields) {
    const rawCol = toSnakeCase(f.key) || toSafeIdentifier(f.key);
    const baseCol = /^_+$/.test(rawCol) ? "col" : rawCol;
    let colName = baseCol;
    let suffix = 2;
    while (usedCols.has(colName.toLowerCase())) {
      colName = `${baseCol}_${suffix}`;
      suffix += 1;
    }
    usedCols.add(colName.toLowerCase());
    const nonNull = f.samples.filter((v) => v !== null && v !== undefined);
    let sqlType = dialect === "postgres" ? "TEXT" : "VARCHAR(255)";

    if (nonNull.length > 0) {
      if (nonNull.every((v) => typeof v === "boolean")) {
        sqlType = dialect === "postgres" ? "BOOLEAN" : "TINYINT(1)";
      } else if (nonNull.every((v) => typeof v === "number" || isRawBigIntSentinel(v))) {
        const allInt = nonNull.every((v) => isRawBigIntSentinel(v) || Number.isInteger(v as number));
        if (allInt) {
          const overflowsSigned64 = nonNull.some((v) => {
            const raw = unwrapRawBigIntSentinel(v);
            if (raw !== null) {
              try {
                const bi = BigInt(raw);
                return bi < -9223372036854775808n || bi > 9223372036854775807n;
              } catch {
                return true;
              }
            }
            const n = v as number;
            return n >= SIGNED_INT64_BOUND || n < -SIGNED_INT64_BOUND;
          });
          if (overflowsSigned64) {
            sqlType = dialect === "postgres" ? "NUMERIC" : "DECIMAL(38, 0)";
          } else {
            const needsBig = nonNull.some(
              (v) =>
                isRawBigIntSentinel(v) ||
                (v as number) > 2_147_483_647 ||
                (v as number) < -2_147_483_648,
            );
            sqlType = needsBig ? "BIGINT" : "INT";
          }
        } else {
          sqlType = "DECIMAL(18, 4)";
        }
      } else if (nonNull.every((v) => typeof v === "string" && !isRawBigIntSentinel(v))) {
        const strs = nonNull as string[];
        const isSafeBigIntId = (raw: string): boolean => {
          const trimmed = raw.trim();
          if (!isSnowflakeLikeId(trimmed) || trimmed.startsWith("0")) return false;
          try {
            return BigInt(trimmed) <= 9223372036854775807n;
          } catch {
            return false;
          }
        };
        if (strs.every(isSafeBigIntId)) {
          sqlType = "BIGINT";
        } else if (strs.every((s) => /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}/.test(s))) {
          sqlType = dialect === "postgres" ? "TIMESTAMPTZ" : "DATETIME";
        } else if (strs.every((s) => /^\d{4}-\d{2}-\d{2}$/.test(s))) {
          sqlType = "DATE";
        } else {
          const maxLen = strs.reduce((m, s) => Math.max(m, s.length), 0);
          sqlType =
            maxLen > 255
              ? "TEXT"
              : dialect === "postgres"
                ? `VARCHAR(${Math.max(64, Math.ceil((maxLen + 16) / 32) * 32)})`
                : `VARCHAR(${Math.max(64, Math.ceil((maxLen + 16) / 32) * 32)})`;
        }
      } else if (nonNull.some((v) => typeof v === "object")) {
        sqlType = dialect === "postgres" ? "JSONB" : "JSON";
      }
    }

    if (
      !pkCol &&
      (colName === "id" || colName === "key" || colName === "code") &&
      !f.optional &&
      nonNull.length > 0 &&
      sqlType !== "JSON" &&
      sqlType !== "JSONB" &&
      sqlType !== "TEXT"
    ) {
      pkCol = colName;
    }

    const notNull = !f.optional && nonNull.length > 0 ? " NOT NULL" : "";
    colLines.push(`  ${quoteId(colName)} ${sqlType}${notNull}`);
  }

  if (pkCol) {
    colLines.push(`  PRIMARY KEY (${quoteId(pkCol)})`);
  }

  const suffix =
    dialect === "mysql" ? "\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;" : "\n);";
  return `CREATE TABLE ${quoteId(tableName)} (\n${colLines.join(",\n")}${suffix}`;
}
