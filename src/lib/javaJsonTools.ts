/* ============================================================================
   Module 6: Java Entity Generator (Fastjson / Jackson / Lombok / Record)
             & Structured JSON Diff Engine
   ============================================================================ */

import {
  compareJsonNumeric,
  getOwnProp,
  isPlainObject,
  isRawBigIntSentinel,
  parseJsonLossless,
  setOwnProp,
  stripJsoncCommentsAndTrailingCommas,
  stringifyJsonLossless,
  unwrapRawBigIntSentinel,
} from "./jsonShared";

export type JavaClassStyle = "lombok" | "record" | "pojo";
export type JavaAnnotationStyle = "fastjson2" | "fastjson" | "jackson" | "none";

export interface JavaGenOptions {
  rootClassName: string;
  style: JavaClassStyle;
  annotation: JavaAnnotationStyle;
  camelCase: boolean;
  useBigDecimalForDecimals: boolean;
}

const JAVA_KEYWORDS = new Set([
  "abstract", "assert", "boolean", "break", "byte", "case", "catch", "char", "class",
  "const", "continue", "default", "do", "double", "else", "enum", "extends", "final",
  "finally", "float", "for", "goto", "if", "implements", "import", "instanceof", "int",
  "interface", "long", "native", "new", "package", "private", "protected", "public",
  "return", "short", "static", "strictfp", "super", "switch", "synchronized", "this",
  "throw", "throws", "transient", "try", "void", "volatile", "while", "record", "var",
  "true", "false", "null",
]);

// isPlainObject imported from ./jsonShared

export function toPascalCase(raw: string): string {
  const words = raw
    .replace(/\.json$/i, "")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "RootDto";
  const joined = words
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join("");
  return /^\d/.test(joined) ? `Dto${joined}` : joined;
}

const JAVA_RECORD_FORBIDDEN_COMPONENT_NAMES = new Set([
  "clone", "finalize", "getClass", "hashCode", "notify", "notifyAll", "toString", "wait",
]);

function toJavaFieldName(
  rawKey: string,
  convertCamel: boolean,
  style: JavaClassStyle = "pojo",
): string {
  let name = rawKey.trim();
  if (convertCamel) {
    const parts = name.split(/[^A-Za-z0-9$]+/).filter(Boolean);
    if (parts.length > 0) {
      name =
        parts[0].charAt(0).toLowerCase() +
        parts[0].slice(1) +
        parts
          .slice(1)
          .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
          .join("");
    } else {
      name = name.replace(/[^A-Za-z0-9_$]/g, "_");
    }
  } else {
    name = name.replace(/[^A-Za-z0-9_$]/g, "_");
  }
  if (!name || /^_+$/.test(name) || /^\d/.test(name)) {
    name = `field_${!name || /^_+$/.test(name) ? "value" : name}`;
  }
  if (
    JAVA_KEYWORDS.has(name) ||
    (style === "record"
      ? JAVA_RECORD_FORBIDDEN_COMPONENT_NAMES.has(name)
      : name.toLowerCase() === "class")
  ) {
    name = `${name}Value`;
  }
  return name;
}

function singularizeClassName(fieldName: string): string {
  const pascal = toPascalCase(fieldName);
  if (pascal.length > 4 && pascal.endsWith("ies")) {
    return `${pascal.slice(0, -3)}y`;
  }
  if (pascal.length > 3 && pascal.endsWith("s") && !pascal.endsWith("ss")) {
    return pascal.slice(0, -1);
  }
  return `${pascal}Item`;
}

interface FieldSpec {
  jsonKey: string;
  javaName: string;
  javaType: string;
}

interface ClassSpec {
  name: string;
  fields: FieldSpec[];
}

function mergeObjectSamples(samples: Record<string, unknown>[]): Record<string, unknown[]> {
  const map: Record<string, unknown[]> = Object.create(null) as Record<string, unknown[]>;
  for (const obj of samples) {
    for (const [k, v] of Object.entries(obj)) {
      if (!Object.prototype.hasOwnProperty.call(map, k)) map[k] = [];
      map[k].push(v);
    }
  }
  return map;
}

const JAVA_RESERVED_TYPE_NAMES = new Set([
  "Object", "String", "Integer", "Long", "Double", "Float", "Boolean",
  "Byte", "Short", "Character", "Void", "Number", "Class", "Enum", "Record",
  "Math", "System", "Throwable", "Exception", "Error", "Override",
  "List", "Map", "Set", "Collection", "BigDecimal", "BigInteger",
  "Data", "JSONField", "JsonProperty",
]);

// Exact IEEE-754 float64 power of two: signed 64-bit integers span [-2^63, 2^63 - 1].
// Any finite integer JS number >= 2^63 or < -2^63 overflows signed 64-bit Long.
const SIGNED_INT64_BOUND = 2 ** 63;

export function generateJavaFromJson(jsonText: string, options: JavaGenOptions): string {
  const parsed: unknown = parseJsonLossless(jsonText);
  const rawRootName = toPascalCase(options.rootClassName || "RootDto");
  const rootName = JAVA_RESERVED_TYPE_NAMES.has(rawRootName) ? `${rawRootName}Dto` : rawRootName;
  const imports = new Set<string>();
  const nestedClasses: ClassSpec[] = [];
  const usedClassNames = new Set<string>([rootName, ...JAVA_RESERVED_TYPE_NAMES]);

  const allocClassName = (hint: string): string => {
    const rawBase = toPascalCase(hint);
    const base = JAVA_RESERVED_TYPE_NAMES.has(rawBase) ? `${rawBase}Dto` : rawBase;
    let candidate = base;
    let idx = 2;
    while (usedClassNames.has(candidate)) {
      candidate = `${base}${idx}`;
      idx += 1;
    }
    usedClassNames.add(candidate);
    return candidate;
  };

  const MAX_JAVA_GEN_DEPTH = 128;

  const inferType = (values: unknown[], fieldHint: string, depth = 0): string => {
    if (depth >= MAX_JAVA_GEN_DEPTH) return "Object";
    const nonNull = values.filter((v) => v !== null && v !== undefined);
    if (nonNull.length === 0) return "Object";

    const allBool = nonNull.every((v) => typeof v === "boolean");
    if (allBool) return "Boolean";

    const allNum = nonNull.every((v) => typeof v === "number" || isRawBigIntSentinel(v));
    if (allNum) {
      const allInt = nonNull.every((v) => isRawBigIntSentinel(v) || Number.isInteger(v as number));
      if (!allInt) {
        if (options.useBigDecimalForDecimals) {
          imports.add("java.math.BigDecimal");
          return "BigDecimal";
        }
        return "Double";
      }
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
        imports.add("java.math.BigInteger");
        return "BigInteger";
      }
      if (nonNull.some((v) => isRawBigIntSentinel(v))) {
        return "Long";
      }
      const nums = nonNull as number[];
      const needsLong =
        nums.some((n) => n > 2_147_483_647 || n < -2_147_483_648) ||
        (/(id|time|at|timestamp)$/i.test(fieldHint) && nums.some((n) => Math.abs(n) >= 1_000_000_000));
      return needsLong ? "Long" : "Integer";
    }

    const allString = nonNull.every((v) => typeof v === "string" && !isRawBigIntSentinel(v));
    if (allString) return "String";

    const allArray = nonNull.every(Array.isArray);
    if (allArray) {
      imports.add("java.util.List");
      const flatItems = (nonNull as unknown[][]).flat();
      if (flatItems.length === 0) return "List<Object>";
      const elemType = inferType(flatItems, singularizeClassName(fieldHint), depth + 1);
      return `List<${elemType}>`;
    }

    const allObj = nonNull.every(isPlainObject);
    if (allObj) {
      const objs = nonNull as Record<string, unknown>[];
      const nestedName = allocClassName(fieldHint);
      const spec = buildClassSpec(nestedName, objs, depth + 1);
      nestedClasses.push(spec);
      return nestedName;
    }

    return "Object";
  };

  const buildClassSpec = (
    className: string,
    samples: Record<string, unknown>[],
    depth = 0,
  ): ClassSpec => {
    const merged = mergeObjectSamples(samples);
    const usedFieldNames = new Set<string>();
    const usedAccessorCaps = new Set<string>();
    const fields: FieldSpec[] = [];

    for (const [jsonKey, values] of Object.entries(merged)) {
      let javaName = toJavaFieldName(jsonKey, options.camelCase, options.style);
      const capKey = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);
      const hasCollision = (name: string) =>
        usedFieldNames.has(name) ||
        (options.style === "lombok" && usedAccessorCaps.has(capKey(name)));
      if (hasCollision(javaName)) {
        let n = 2;
        while (hasCollision(`${javaName}${n}`)) n += 1;
        javaName = `${javaName}${n}`;
      }
      usedFieldNames.add(javaName);
      if (options.style === "lombok") {
        usedAccessorCaps.add(capKey(javaName));
      }
      const javaType = inferType(values, jsonKey, depth + 1);
      fields.push({ jsonKey, javaName, javaType });
    }

    return { name: className, fields };
  };

  let rootSpec: ClassSpec;
  if (isPlainObject(parsed)) {
    rootSpec = buildClassSpec(rootName, [parsed]);
  } else if (Array.isArray(parsed)) {
    const objs = parsed.filter(isPlainObject);
    if (objs.length > 0) {
      rootSpec = buildClassSpec(rootName, objs);
    } else {
      imports.add("java.util.List");
      const itemType = inferType(parsed, "Item");
      rootSpec = {
        name: rootName,
        fields: [{ jsonKey: "items", javaName: "items", javaType: `List<${itemType}>` }],
      };
    }
  } else {
    rootSpec = {
      name: rootName,
      fields: [{ jsonKey: "value", javaName: "value", javaType: inferType([parsed], "value") }],
    };
  }

  // Determine required annotation & lombok imports
  const hasAnyAnnotation = [rootSpec, ...nestedClasses].some((cls) =>
    cls.fields.some((f) => f.jsonKey !== f.javaName),
  );

  if (options.style === "lombok") {
    imports.add("lombok.Data");
  }
  if (hasAnyAnnotation && options.annotation !== "none") {
    if (options.annotation === "fastjson2") {
      imports.add("com.alibaba.fastjson2.annotation.JSONField");
    } else if (options.annotation === "fastjson") {
      imports.add("com.alibaba.fastjson.annotation.JSONField");
    } else if (options.annotation === "jackson") {
      imports.add("com.fasterxml.jackson.annotation.JsonProperty");
    }
  }

  const formatAnnotation = (jsonKey: string, javaName: string): string | null => {
    if (options.annotation === "none" || jsonKey === javaName) return null;
    const escaped = JSON.stringify(jsonKey);
    if (options.annotation === "jackson") {
      return `@JsonProperty(${escaped})`;
    }
    return `@JSONField(name = ${escaped})`;
  };

  const renderClass = (spec: ClassSpec, isNested: boolean, children: ClassSpec[] = []): string => {
    const pad = isNested ? "    " : "";
    const memberPad = `${pad}    `;
    const lines: string[] = [];

    if (options.style === "record") {
      const prefix = isNested ? "public static record" : "public record";
      if (spec.fields.length === 0 && children.length === 0) {
        lines.push(`${pad}${prefix} ${spec.name}() {}`);
        return lines.join("\n");
      }
      lines.push(`${pad}${prefix} ${spec.name}(`);
      spec.fields.forEach((f, idx) => {
        const ann = formatAnnotation(f.jsonKey, f.javaName);
        const comma = idx < spec.fields.length - 1 ? "," : "";
        if (ann) {
          lines.push(`${memberPad}${ann} ${f.javaType} ${f.javaName}${comma}`);
        } else {
          lines.push(`${memberPad}${f.javaType} ${f.javaName}${comma}`);
        }
      });
      if (children.length === 0) {
        lines.push(`${pad}) {}`);
      } else {
        lines.push(`${pad}) {`);
        for (const child of children) {
          lines.push("");
          lines.push(renderClass(child, true));
        }
        lines.push(`${pad}}`);
      }
      return lines.join("\n");
    }

    if (options.style === "lombok") {
      lines.push(`${pad}@Data`);
    }
    const header = isNested ? `public static class ${spec.name}` : `public class ${spec.name}`;
    lines.push(`${pad}${header} {`);

    for (const f of spec.fields) {
      const ann = formatAnnotation(f.jsonKey, f.javaName);
      if (ann) lines.push(`${memberPad}${ann}`);
      lines.push(`${memberPad}private ${f.javaType} ${f.javaName};`);
    }

    if (options.style === "pojo" && spec.fields.length > 0) {
      const usedCaps = new Set<string>();
      for (const f of spec.fields) {
        const baseCap = f.javaName.charAt(0).toUpperCase() + f.javaName.slice(1);
        let cap = baseCap;
        let idx = 2;
        while (usedCaps.has(cap)) {
          cap = `${baseCap}_${idx}`;
          idx += 1;
        }
        usedCaps.add(cap);
        lines.push("");
        lines.push(`${memberPad}public ${f.javaType} get${cap}() {`);
        lines.push(`${memberPad}    return this.${f.javaName};`);
        lines.push(`${memberPad}}`);
        lines.push("");
        lines.push(`${memberPad}public void set${cap}(${f.javaType} ${f.javaName}) {`);
        lines.push(`${memberPad}    this.${f.javaName} = ${f.javaName};`);
        lines.push(`${memberPad}}`);
      }
    }

    for (const child of children) {
      lines.push("");
      lines.push(renderClass(child, true));
    }

    lines.push(`${pad}}`);
    return lines.join("\n");
  };

  const sortedImports = [...imports].sort();
  const sections: string[] = [];
  if (sortedImports.length > 0) {
    sections.push(sortedImports.map((imp) => `import ${imp};`).join("\n"));
  }
  sections.push(renderClass(rootSpec, false, nestedClasses));
  return sections.join("\n\n");
}

/* ============================================================================
   Structured JSON Diff Engine (Order-Insensitive Object Comparison)
   ============================================================================ */

export type JsonDiffKind = "added" | "removed" | "changed" | "type-changed";

export interface JsonDiffEntry {
  path: string;
  pathSegments: (string | number)[];
  kind: JsonDiffKind;
  leftValue?: unknown;
  rightValue?: unknown;
}

export interface StructuredJsonDiffResult {
  entries: JsonDiffEntry[];
  added: number;
  removed: number;
  changed: number;
  identical: boolean;
}

function formatDiffPath(parent: string, key: string | number, isArrayItem: boolean): string {
  if (isArrayItem) return `${parent}[${key}]`;
  const strKey = String(key);
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(strKey)) {
    return `${parent}.${strKey}`;
  }
  return `${parent}[${JSON.stringify(strKey)}]`;
}

function valueKindTag(val: unknown): string {
  if (val === null) return "null";
  if (Array.isArray(val)) return "array";
  if (isRawBigIntSentinel(val)) return "number";
  return typeof val;
}

export function computeStructuredJsonDiff(
  left: unknown,
  right: unknown,
): StructuredJsonDiffResult {
  const entries: JsonDiffEntry[] = [];

  const MAX_DIFF_DEPTH = 256;

  const diff = (
    a: unknown,
    b: unknown,
    path: string,
    segments: (string | number)[],
    depth = 0,
  ) => {
    if (Object.is(a, b)) return;
    if (compareJsonNumeric(a, b) === 0) return;

    const kindA = valueKindTag(a);
    const kindB = valueKindTag(b);

    if (kindA !== kindB) {
      entries.push({ path, pathSegments: segments, kind: "type-changed", leftValue: a, rightValue: b });
      return;
    }

    if (depth >= MAX_DIFF_DEPTH) {
      if (a !== b) {
        entries.push({ path, pathSegments: segments, kind: "changed", leftValue: a, rightValue: b });
      }
      return;
    }

    if (Array.isArray(a) && Array.isArray(b)) {
      const maxLen = Math.max(a.length, b.length);
      for (let i = 0; i < maxLen; i += 1) {
        const childPath = formatDiffPath(path, i, true);
        const childSegments = [...segments, i];
        if (i >= a.length) {
          entries.push({ path: childPath, pathSegments: childSegments, kind: "added", rightValue: b[i] });
        } else if (i >= b.length) {
          entries.push({ path: childPath, pathSegments: childSegments, kind: "removed", leftValue: a[i] });
        } else {
          diff(a[i], b[i], childPath, childSegments, depth + 1);
        }
      }
      return;
    }

    if (isPlainObject(a) && isPlainObject(b)) {
      const allKeys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort((x, y) =>
        x.localeCompare(y, "en"),
      );
      for (const key of allKeys) {
        const hasA = Object.prototype.hasOwnProperty.call(a, key);
        const hasB = Object.prototype.hasOwnProperty.call(b, key);
        const childPath = formatDiffPath(path, key, false);
        const childSegments = [...segments, key];
        if (!hasA && hasB) {
          entries.push({ path: childPath, pathSegments: childSegments, kind: "added", rightValue: b[key] });
        } else if (hasA && !hasB) {
          entries.push({ path: childPath, pathSegments: childSegments, kind: "removed", leftValue: a[key] });
        } else {
          diff(a[key], b[key], childPath, childSegments, depth + 1);
        }
      }
      return;
    }

    entries.push({ path, pathSegments: segments, kind: "changed", leftValue: a, rightValue: b });
  };

  diff(left, right, "$", []);

  let added = 0;
  let removed = 0;
  let changed = 0;
  for (const e of entries) {
    if (e.kind === "added") added += 1;
    else if (e.kind === "removed") removed += 1;
    else changed += 1;
  }

  return {
    entries,
    added,
    removed,
    changed,
    identical: entries.length === 0,
  };
}

export function formatDiffValuePreview(val: unknown): string {
  if (val === undefined) return "";
  const rawBig = unwrapRawBigIntSentinel(val);
  if (rawBig !== null) return rawBig;
  if (typeof val === "string") {
    const compact = JSON.stringify(val);
    return compact.length > 96 ? `${compact.slice(0, 93)}…"` : compact;
  }
  const serialized = stringifyJsonLossless(val);
  return serialized.length > 96 ? `${serialized.slice(0, 93)}…` : serialized;
}

function detectIndentForMerge(text: string): number | string | undefined {
  if (!text.trim().includes("\n")) return undefined;
  for (const line of text.split(/\r?\n/)) {
    const match = /^(\t+| +)\S/.exec(line);
    if (!match) continue;
    const indent = match[1];
    if (indent.startsWith("\t")) return "\t";
    if (indent.length >= 1 && indent.length <= 8) return indent.length;
  }
  return 2;
}

function cloneJsonLosslessValue(val: unknown): unknown {
  if (val === null || typeof val !== "object") return val;
  return parseJsonLossless(stringifyJsonLossless(val));
}

function mutateJsonAtSegments(
  node: unknown,
  segments: readonly (string | number)[],
  nextValue: unknown,
  shouldDelete: boolean,
): unknown {
  if (segments.length === 0) {
    return shouldDelete ? null : cloneJsonLosslessValue(nextValue);
  }
  const [head, ...rest] = segments;

  if (Array.isArray(node)) {
    const index = typeof head === "number" ? head : Number.parseInt(String(head), 10);
    if (!Number.isInteger(index) || index < 0) return node;
    const copy = node.slice();
    if (rest.length === 0) {
      if (shouldDelete) {
        if (index < copy.length) copy.splice(index, 1);
      } else if (index < copy.length) {
        copy[index] = cloneJsonLosslessValue(nextValue);
      } else if (index === copy.length) {
        copy.push(cloneJsonLosslessValue(nextValue));
      } else {
        throw new Error("OUT_OF_ORDER_ARRAY_INDEX");
      }
      return copy;
    }
    if (index < copy.length) {
      copy[index] = mutateJsonAtSegments(copy[index], rest, nextValue, shouldDelete);
    } else {
      throw new Error("OUT_OF_ORDER_ARRAY_INDEX");
    }
    return copy;
  }

  if (isPlainObject(node)) {
    const key = String(head);
    const copy: Record<string, unknown> = { ...node };
    if (rest.length === 0) {
      if (shouldDelete) {
        delete copy[key];
      } else {
        setOwnProp(copy, key, cloneJsonLosslessValue(nextValue));
      }
      return copy;
    }
    const existing = getOwnProp(copy, key);
    if (existing !== undefined) {
      setOwnProp(copy, key, mutateJsonAtSegments(existing, rest, nextValue, shouldDelete));
    }
    return copy;
  }

  return node;
}

export function applyJsonDiffEntry(
  targetJsonText: string,
  entry: JsonDiffEntry,
  direction: "left-to-right" | "right-to-left",
): string {
  const parsed = parseJsonLossless(stripJsoncCommentsAndTrailingCommas(targetJsonText));
  const shouldDelete =
    (direction === "left-to-right" && entry.kind === "added") ||
    (direction === "right-to-left" && entry.kind === "removed");
  const valueToApply = direction === "left-to-right" ? entry.leftValue : entry.rightValue;
  const mutated = mutateJsonAtSegments(parsed, entry.pathSegments, valueToApply, shouldDelete);

  const indent = detectIndentForMerge(targetJsonText);
  const eol = targetJsonText.includes("\r\n") ? "\r\n" : "\n";
  const trailingEol = /\r?\n$/.test(targetJsonText) ? eol : "";
  let formatted = stringifyJsonLossless(mutated, indent);
  if (eol === "\r\n") {
    formatted = formatted.replace(/\n/g, "\r\n");
  }
  return `${formatted}${trailingEol}`;
}
