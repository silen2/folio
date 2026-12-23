import { tLib } from "./i18n";
import {
  isPlainObject,
  isUnsafeJsonIntToken,
  parseJsonLossless,
  setOwnProp,
  stringifyJsonLossless,
  unwrapRawBigIntSentinel,
  wrapRawBigIntSentinel,
} from "./jsonShared";

const YAML_SPECIAL_SCALAR =
  /^(?:true|false|yes|no|on|off|null|~|[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?|0x[0-9a-fA-F]+|0o[0-7_]+)$/i;

function formatYamlString(str: string, indent: number): string {
  if (str.length === 0) return '""';
  if (str.includes("\r")) {
    return JSON.stringify(str);
  }
  if (str.includes("\n")) {
    if (/^\n+$/.test(str) || /[\x00-\x08\x0b-\x1f\x7f]/.test(str)) {
      return JSON.stringify(str);
    }
    const pad = " ".repeat(indent + 2);
    let chomp = "-";
    let body = str;
    if (str.endsWith("\n\n")) {
      chomp = "+";
      body = str.slice(0, -1);
    } else if (str.endsWith("\n")) {
      chomp = "";
      body = str.slice(0, -1);
    }
    const lines = body.split("\n");
    const firstNonEmpty = lines.find((l) => l.length > 0);
    const indentIndicator = firstNonEmpty && /^\s/.test(firstNonEmpty) ? "2" : "";
    return `|${chomp}${indentIndicator}\n${lines.map((l) => (l.length > 0 ? `${pad}${l}` : "")).join("\n")}`;
  }
  const needsQuote =
    /^(?:---|\.\.\.)(?:[ \t]|$)/.test(str) ||
    YAML_SPECIAL_SCALAR.test(str) ||
    /^[\s\-?:,\[\]{}#&*!|>'"%@`]/.test(str) ||
    /[\s:#]$/.test(str) ||
    /:\s|\s#/.test(str) ||
    /[\x00-\x1f]/.test(str);
  return needsQuote ? JSON.stringify(str) : str;
}

function formatYamlKey(key: string): string {
  if (/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(key) && !YAML_SPECIAL_SCALAR.test(key)) {
    return key;
  }
  return JSON.stringify(key);
}

const MAX_YAML_SERIALIZE_DEPTH = 128;
const MAX_YAML_EXPANSION_NODES = 50_000;

function serializeYamlNode(value: unknown, indent: number, depth = 0): string {
  if (depth >= MAX_YAML_SERIALIZE_DEPTH) {
    return '"[Max depth exceeded]"';
  }
  const pad = " ".repeat(indent);
  if (value === null || value === undefined) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "null";
  const rawBig = unwrapRawBigIntSentinel(value);
  if (rawBig !== null) return rawBig;
  if (typeof value === "string") return formatYamlString(value, indent);

  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    return value
      .map((item) => {
        if (Array.isArray(item) && item.length > 0) {
          const nested = serializeYamlNode(item, indent + 2, depth + 1);
          return `${pad}-\n${nested}`;
        }
        if (isPlainObject(item) && Object.keys(item).length > 0) {
          const nested = serializeYamlNode(item, indent + 2, depth + 1);
          const firstLineStripped = nested.slice(indent + 2);
          return `${pad}- ${firstLineStripped}`;
        }
        return `${pad}- ${serializeYamlNode(item, indent, depth + 1)}`;
      })
      .join("\n");
  }

  if (isPlainObject(value)) {
    const keys = Object.keys(value);
    if (keys.length === 0) return "{}";
    return keys
      .map((k) => {
        const v = value[k];
        const keyStr = formatYamlKey(k);
        if (Array.isArray(v)) {
          if (v.length === 0) return `${pad}${keyStr}: []`;
          return `${pad}${keyStr}:\n${serializeYamlNode(v, indent + 2, depth + 1)}`;
        }
        if (isPlainObject(v)) {
          if (Object.keys(v).length === 0) return `${pad}${keyStr}: {}`;
          return `${pad}${keyStr}:\n${serializeYamlNode(v, indent + 2, depth + 1)}`;
        }
        return `${pad}${keyStr}: ${serializeYamlNode(v, indent, depth + 1)}`;
      })
      .join("\n");
  }

  return JSON.stringify(value);
}

export function jsonToYaml(value: unknown): string {
  const out = serializeYamlNode(value, 0);
  // A trailing `\n` occurs iff the final emitted node is a keep-chomping (`|+`) block
  // scalar ending with 2+ newlines; terminate with the YAML 1.2 document-end marker `...`
  // so trailing blank lines round-trip identically both with and without an EOF newline.
  return out.endsWith("\n") ? `${out}\n...` : out;
}

function stripYamlInlineComment(
  raw: string,
  initialFlow?: {
    bracketDepth: number;
    braceDepth: number;
    inSingle?: boolean;
    inDouble?: boolean;
    escaped?: boolean;
    atTokenStart?: boolean;
    afterFlowOrQuoted?: boolean;
  },
): string {
  let inSingle = Boolean(initialFlow?.inSingle);
  let inDouble = Boolean(initialFlow?.inDouble);
  let escaped = Boolean(initialFlow?.escaped);
  let atTokenStart = initialFlow?.atTokenStart ?? (!inSingle && !inDouble);
  let afterFlowOrQuoted = Boolean(initialFlow?.afterFlowOrQuoted);
  let bracketDepth = initialFlow?.bracketDepth ?? 0;
  let braceDepth = initialFlow?.braceDepth ?? 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inDouble) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') {
        inDouble = false;
        atTokenStart = false;
        afterFlowOrQuoted = true;
      }
      continue;
    }
    if (inSingle) {
      if (ch === "'" && raw[i + 1] === "'") {
        i += 1;
      } else if (ch === "'") {
        inSingle = false;
        atTokenStart = false;
        afterFlowOrQuoted = true;
      }
      continue;
    }
    if (ch === "#" && (i === 0 || /\s/.test(raw[i - 1]))) {
      return raw.slice(0, i).trimEnd();
    }
    if (atTokenStart && (ch === "&" || ch === "!")) {
      while (i + 1 < raw.length && !/[\s,\[\]{}]/.test(raw[i + 1])) i += 1;
      atTokenStart = true;
      afterFlowOrQuoted = false;
    } else if (atTokenStart && ch === '"') {
      inDouble = true;
      atTokenStart = false;
      afterFlowOrQuoted = false;
    } else if (atTokenStart && ch === "'") {
      inSingle = true;
      atTokenStart = false;
      afterFlowOrQuoted = false;
    } else if (ch === " " || ch === "\t") {
      // Whitespace preserves atTokenStart and afterFlowOrQuoted
    } else if (atTokenStart && ch === "[") {
      bracketDepth += 1;
      atTokenStart = true;
      afterFlowOrQuoted = false;
    } else if (atTokenStart && ch === "{") {
      braceDepth += 1;
      atTokenStart = true;
      afterFlowOrQuoted = false;
    } else if (ch === "]" && bracketDepth > 0) {
      bracketDepth -= 1;
      atTokenStart = false;
      afterFlowOrQuoted = true;
    } else if (ch === "}" && braceDepth > 0) {
      braceDepth -= 1;
      atTokenStart = false;
      afterFlowOrQuoted = true;
    } else if (ch === "," && (bracketDepth > 0 || braceDepth > 0)) {
      atTokenStart = true;
      afterFlowOrQuoted = false;
    } else if (
      ch === ":" &&
      (i + 1 === raw.length ||
        raw[i + 1] === " " ||
        raw[i + 1] === "\t" ||
        (afterFlowOrQuoted && (bracketDepth > 0 || braceDepth > 0)))
    ) {
      atTokenStart = true;
      afterFlowOrQuoted = false;
    } else if (
      bracketDepth === 0 &&
      braceDepth === 0 &&
      atTokenStart &&
      (ch === "-" || ch === "?") &&
      (i + 1 === raw.length || raw[i + 1] === " " || raw[i + 1] === "\t")
    ) {
      atTokenStart = true;
      afterFlowOrQuoted = false;
    } else {
      atTokenStart = false;
      afterFlowOrQuoted = false;
    }
  }
  return raw.trimEnd();
}

function splitYamlFlowItems(inner: string): string[] {
  const parts: string[] = [];
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  let atTokenStart = true;
  let afterFlowOrQuoted = false;
  let bracketDepth = 0;
  let braceDepth = 0;
  let start = 0;

  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (inDouble) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') {
        inDouble = false;
        atTokenStart = false;
        afterFlowOrQuoted = true;
      }
      continue;
    }
    if (inSingle) {
      if (ch === "'" && inner[i + 1] === "'") {
        i += 1;
      } else if (ch === "'") {
        inSingle = false;
        atTokenStart = false;
        afterFlowOrQuoted = true;
      }
      continue;
    }
    if (atTokenStart && (ch === "&" || ch === "!")) {
      while (i + 1 < inner.length && !/[\s,\[\]{}]/.test(inner[i + 1])) i += 1;
      atTokenStart = true;
      afterFlowOrQuoted = false;
    } else if (atTokenStart && ch === '"') {
      inDouble = true;
      atTokenStart = false;
      afterFlowOrQuoted = false;
    } else if (atTokenStart && ch === "'") {
      inSingle = true;
      atTokenStart = false;
      afterFlowOrQuoted = false;
    } else if (ch === " " || ch === "\t") {
      // Whitespace preserves atTokenStart and afterFlowOrQuoted
    } else if (atTokenStart && ch === "[") {
      bracketDepth += 1;
      atTokenStart = true;
      afterFlowOrQuoted = false;
    } else if (ch === "]" && bracketDepth > 0) {
      bracketDepth -= 1;
      atTokenStart = false;
      afterFlowOrQuoted = true;
    } else if (atTokenStart && ch === "{") {
      braceDepth += 1;
      atTokenStart = true;
      afterFlowOrQuoted = false;
    } else if (ch === "}" && braceDepth > 0) {
      braceDepth -= 1;
      atTokenStart = false;
      afterFlowOrQuoted = true;
    } else if (ch === ",") {
      if (bracketDepth === 0 && braceDepth === 0) {
        parts.push(inner.slice(start, i));
        start = i + 1;
      }
      atTokenStart = true;
      afterFlowOrQuoted = false;
    } else if (
      ch === ":" &&
      (i + 1 === inner.length ||
        inner[i + 1] === " " ||
        inner[i + 1] === "\t" ||
        afterFlowOrQuoted)
    ) {
      atTokenStart = true;
      afterFlowOrQuoted = false;
    } else {
      atTokenStart = false;
      afterFlowOrQuoted = false;
    }
  }
  parts.push(inner.slice(start));
  return parts;
}

function findFlowCollectionClose(str: string): number {
  const openCh = str[0];
  if (openCh !== "[" && openCh !== "{") return -1;
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  let atTokenStart = true;
  let afterFlowOrQuoted = false;
  let bracketDepth = 0;
  let braceDepth = 0;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (inDouble) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') {
        inDouble = false;
        atTokenStart = false;
        afterFlowOrQuoted = true;
      }
      continue;
    }
    if (inSingle) {
      if (ch === "'" && str[i + 1] === "'") {
        i += 1;
      } else if (ch === "'") {
        inSingle = false;
        atTokenStart = false;
        afterFlowOrQuoted = true;
      }
      continue;
    }
    if (atTokenStart && (ch === "&" || ch === "!")) {
      while (i + 1 < str.length && !/[\s,\[\]{}]/.test(str[i + 1])) i += 1;
      atTokenStart = true;
      afterFlowOrQuoted = false;
    } else if (atTokenStart && ch === '"') {
      inDouble = true;
      atTokenStart = false;
      afterFlowOrQuoted = false;
    } else if (atTokenStart && ch === "'") {
      inSingle = true;
      atTokenStart = false;
      afterFlowOrQuoted = false;
    } else if (ch === " " || ch === "\t") {
      // preserve flags
    } else if (atTokenStart && ch === "[") {
      bracketDepth += 1;
      atTokenStart = true;
      afterFlowOrQuoted = false;
    } else if (atTokenStart && ch === "{") {
      braceDepth += 1;
      atTokenStart = true;
      afterFlowOrQuoted = false;
    } else if (ch === "]") {
      bracketDepth -= 1;
      if (bracketDepth < 0) return -1;
      atTokenStart = false;
      afterFlowOrQuoted = true;
      if (bracketDepth === 0 && braceDepth === 0) return i;
    } else if (ch === "}") {
      braceDepth -= 1;
      if (braceDepth < 0) return -1;
      atTokenStart = false;
      afterFlowOrQuoted = true;
      if (bracketDepth === 0 && braceDepth === 0) return i;
    } else if (ch === ",") {
      atTokenStart = true;
      afterFlowOrQuoted = false;
    } else if (
      ch === ":" &&
      (i + 1 === str.length || str[i + 1] === " " || str[i + 1] === "\t" || afterFlowOrQuoted)
    ) {
      atTokenStart = true;
      afterFlowOrQuoted = false;
    } else {
      atTokenStart = false;
      afterFlowOrQuoted = false;
    }
  }
  return -1;
}

function parseYamlScalar(
  raw: string,
  resolveAlias?: (token: string) => { matched: boolean; value: unknown },
  registerAnchor?: (name: string, value: unknown) => void,
): unknown {
  const cleaned = stripYamlInlineComment(raw).trim();
  if (cleaned === "" || cleaned === "null" || cleaned === "Null" || cleaned === "NULL" || cleaned === "~") {
    return null;
  }
  const anchorHead = /^&([^\s,\[\]{}]+)(?:[ \t]+([\s\S]*))?$/.exec(cleaned);
  if (anchorHead) {
    const anchorName = anchorHead[1];
    const restVal = (anchorHead[2] ?? "").trim();
    const parsed = restVal ? parseYamlScalar(restVal, resolveAlias, registerAnchor) : null;
    registerAnchor?.(anchorName, parsed);
    return parsed;
  }
  if (cleaned === "true" || cleaned === "True" || cleaned === "TRUE") return true;
  if (cleaned === "false" || cleaned === "False" || cleaned === "FALSE") return false;
  if (cleaned === "[]") return [];
  if (cleaned === "{}") return {};
  if (resolveAlias) {
    const aliasRes = resolveAlias(cleaned);
    if (aliasRes.matched) return aliasRes.value;
  }
  if (cleaned.startsWith('"')) {
    let closeIdx = -1;
    let escaped = false;
    for (let i = 1; i < cleaned.length; i += 1) {
      const ch = cleaned[i];
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        closeIdx = i;
        break;
      }
    }
    if (closeIdx !== cleaned.length - 1) {
      throw new Error(tLib("YAML 双引号字符串未闭合或存在无效尾随内容：{snippet}", { snippet: cleaned.slice(0, 48) }));
    }
    try {
      return parseJsonLossless(cleaned);
    } catch {
      throw new Error(tLib("YAML 双引号字符串转义语法无效：{snippet}", { snippet: cleaned.slice(0, 48) }));
    }
  }
  if (cleaned.startsWith("'")) {
    let closeIdx = -1;
    for (let i = 1; i < cleaned.length; i += 1) {
      if (cleaned[i] === "'") {
        if (cleaned[i + 1] === "'") {
          i += 1;
        } else {
          closeIdx = i;
          break;
        }
      }
    }
    if (closeIdx !== cleaned.length - 1) {
      throw new Error(tLib("YAML 单引号字符串未闭合或存在无效尾随内容：{snippet}", { snippet: cleaned.slice(0, 48) }));
    }
    return cleaned.slice(1, -1).replace(/''/g, "'");
  }
  if (cleaned.startsWith("[") || cleaned.startsWith("{")) {
    const closeIdx = findFlowCollectionClose(cleaned);
    if (closeIdx !== cleaned.length - 1) {
      throw new Error(tLib("YAML 流式集合括号未闭合或存在无效尾随内容：{snippet}", { snippet: cleaned.slice(0, 48) }));
    }
    try {
      return parseJsonLossless(cleaned);
    } catch {
      // Fallback for YAML flow arrays with unquoted, single-quoted, or alias items: ['a, b', *ref, 3]
      if (cleaned.startsWith("[") && cleaned.endsWith("]")) {
        const inner = cleaned.slice(1, -1).trim();
        if (!inner) return [];
        const parts = splitYamlFlowItems(inner);
        if (parts.length > 0 && parts[parts.length - 1].trim() === "") {
          parts.pop();
        }
        return parts.map((part) => parseYamlScalar(part, resolveAlias, registerAnchor));
      }
      // Fallback for YAML flow objects: {a: 1, b: 'x, y', c: *ref}
      if (cleaned.startsWith("{") && cleaned.endsWith("}")) {
        const inner = cleaned.slice(1, -1).trim();
        if (!inner) return {};
        const obj: Record<string, unknown> = {};
        for (const entry of splitYamlFlowItems(inner)) {
          if (!entry.trim()) continue;
          const colon = findYamlKeyColon(entry, true);
          if (colon <= 0) {
            throw new Error(tLib("YAML 流式对象缺少键值分隔符：{snippet}", { snippet: entry.trim().slice(0, 48) }));
          }
          const rawKey = entry.slice(0, colon).trim();
          const isMergeKey = rawKey === "<<";
          const k = unquoteYamlKey(rawKey);
          const v = parseYamlScalar(entry.slice(colon + 1), resolveAlias, registerAnchor);
          if (isMergeKey) {
            const sources = Array.isArray(v) ? v : [v];
            for (const src of sources) {
              if (!isPlainObject(src)) continue;
              for (const [mk, mv] of Object.entries(src)) {
                if (!Object.prototype.hasOwnProperty.call(obj, mk)) {
                  setOwnProp(obj, mk, mv);
                }
              }
            }
          } else {
            setOwnProp(obj, k, v);
          }
        }
        return obj;
      }
    }
  }
  if (/^0x[0-9a-fA-F]+$/.test(cleaned)) {
    const num = Number.parseInt(cleaned.slice(2), 16);
    if (Number.isSafeInteger(num)) return num;
    try {
      return wrapRawBigIntSentinel(BigInt(cleaned).toString());
    } catch {
      return cleaned;
    }
  }
  if (/^0o[0-7]+$/.test(cleaned)) {
    const num = Number.parseInt(cleaned.slice(2), 8);
    if (Number.isSafeInteger(num)) return num;
    try {
      return wrapRawBigIntSentinel(BigInt(cleaned).toString());
    } catch {
      return cleaned;
    }
  }
  if (/^[+-]?(?:(?:0|[1-9]\d*)(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(cleaned)) {
    const normalizedInt = cleaned.startsWith("+") ? cleaned.slice(1) : cleaned;
    if (/^-?(?:0|[1-9]\d*)$/.test(normalizedInt) && isUnsafeJsonIntToken(normalizedInt)) {
      return wrapRawBigIntSentinel(normalizedInt);
    }
    const num = Number(cleaned);
    if (Number.isFinite(num)) {
      return num;
    }
  }
  return cleaned;
}

function findYamlKeyColon(text: string, flowMode = false): number {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  let atTokenStart = true;
  let afterFlowOrQuoted = false;
  let bracketDepth = 0;
  let braceDepth = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inDouble) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') {
        inDouble = false;
        atTokenStart = false;
        afterFlowOrQuoted = true;
      }
      continue;
    }
    if (inSingle) {
      if (ch === "'" && text[i + 1] === "'") {
        i += 1;
      } else if (ch === "'") {
        inSingle = false;
        atTokenStart = false;
        afterFlowOrQuoted = true;
      }
      continue;
    }
    if (ch === "#" && (i === 0 || /\s/.test(text[i - 1]))) break;
    if (atTokenStart && (ch === "&" || ch === "!")) {
      while (i + 1 < text.length && !/[\s,\[\]{}]/.test(text[i + 1])) i += 1;
      atTokenStart = true;
      afterFlowOrQuoted = false;
    } else if (atTokenStart && ch === '"') {
      inDouble = true;
      atTokenStart = false;
      afterFlowOrQuoted = false;
    } else if (atTokenStart && ch === "'") {
      inSingle = true;
      atTokenStart = false;
      afterFlowOrQuoted = false;
    } else if (ch === " " || ch === "\t") {
      // Whitespace preserves atTokenStart and afterFlowOrQuoted
    } else if (atTokenStart && ch === "[") {
      bracketDepth += 1;
      atTokenStart = true;
      afterFlowOrQuoted = false;
    } else if (ch === "]" && bracketDepth > 0) {
      bracketDepth -= 1;
      atTokenStart = false;
      afterFlowOrQuoted = true;
    } else if (atTokenStart && ch === "{") {
      braceDepth += 1;
      atTokenStart = true;
      afterFlowOrQuoted = false;
    } else if (ch === "}" && braceDepth > 0) {
      braceDepth -= 1;
      atTokenStart = false;
      afterFlowOrQuoted = true;
    } else if (ch === "," && (bracketDepth > 0 || braceDepth > 0)) {
      atTokenStart = true;
      afterFlowOrQuoted = false;
    } else if (
      bracketDepth === 0 &&
      braceDepth === 0 &&
      ch === ":" &&
      (i + 1 === text.length ||
        text[i + 1] === " " ||
        text[i + 1] === "\t" ||
        (flowMode && afterFlowOrQuoted))
    ) {
      return i;
    } else if (
      (bracketDepth > 0 || braceDepth > 0) &&
      ch === ":" &&
      (i + 1 === text.length || text[i + 1] === " " || text[i + 1] === "\t" || afterFlowOrQuoted)
    ) {
      atTokenStart = true;
      afterFlowOrQuoted = false;
    } else {
      atTokenStart = false;
      afterFlowOrQuoted = false;
    }
  }
  return -1;
}

function unquoteYamlKey(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return String(JSON.parse(trimmed));
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

interface YamlRawLine {
  raw: string;
  indent: number;
  content: string;
  isBlank: boolean;
  isIgnored: boolean;
  isDocStart: boolean;
  isDocEnd: boolean;
  isDirective: boolean;
}

interface BlockScalarHeader {
  style: "|" | ">";
  chomp: "" | "-" | "+";
  explicitIndent?: number;
}

function parseBlockScalarHeader(val: string): BlockScalarHeader | null {
  const cleaned = stripYamlInlineComment(val).trim();
  const m = /^([|>])([+-])?([1-9])?$|^([|>])([1-9])([+-])?$/.exec(cleaned);
  if (!m) return null;
  if (m[1]) {
    return {
      style: m[1] as "|" | ">",
      chomp: (m[2] ?? "") as "" | "-" | "+",
      explicitIndent: m[3] ? Number(m[3]) : undefined,
    };
  }
  return {
    style: m[4] as "|" | ">",
    chomp: (m[6] ?? "") as "" | "-" | "+",
    explicitIndent: Number(m[5]),
  };
}

export function parseYamlDocuments(yamlText: string): unknown[] {
  const withoutBom = yamlText.startsWith("\uFEFF") ? yamlText.slice(1) : yamlText;
  const normalized = withoutBom.replace(/\r\n/g, "\n");
  const withoutFinalNewline = normalized.endsWith("\n") ? normalized.slice(0, -1) : normalized;
  const rawLines = withoutFinalNewline.length === 0 ? [] : withoutFinalNewline.split("\n");
  const lines: YamlRawLine[] = rawLines.map((raw) => {
    // Per YAML 1.2 §6.1, indentation consists strictly of ASCII spaces (never leading tabs)
    const indentMatch = /^ */.exec(raw);
    const indent = indentMatch ? indentMatch[0].length : 0;
    const content = raw.slice(indent);
    const trimmed = content.trim();
    const isBlank = trimmed.length === 0;
    const isDocStart = indent === 0 && /^---(?:[ \t]|$)/.test(content);
    const isDocEnd = indent === 0 && /^\.\.\.(?:[ \t]|$)/.test(content);
    const isDirective = indent === 0 && /^%(?:YAML|TAG)(?:[ \t]|$)/.test(content);
    const isIgnored = isBlank || trimmed.startsWith("#");
    return { raw, indent, content, isBlank, isIgnored, isDocStart, isDocEnd, isDirective };
  });

  const assertNoTabIndent = (line: YamlRawLine, lineIndex: number) => {
    if (!line.isIgnored && line.content.startsWith("\t")) {
      throw new Error(tLib("YAML 不允许使用 Tab 缩进（第 {line} 行）", { line: lineIndex + 1 }));
    }
  };

  const isDocBoundary = (line: YamlRawLine): boolean => line.isDocEnd || line.isDocStart;

  let idx = 0;
  const skipIgnored = () => {
    while (idx < lines.length && lines[idx].isIgnored) {
      idx += 1;
    }
  };

  const readBlockScalar = (
    parentIndent: number,
    header: BlockScalarHeader,
    allowSameIndent = false,
  ): string => {
    const collected: Array<{ raw: string; isBlank: boolean; indent: number }> = [];
    let contentIndent: number | null = header.explicitIndent
      ? parentIndent + header.explicitIndent
      : null;

    while (idx < lines.length) {
      const line = lines[idx];
      if (line.indent === 0 && /^(?:---|\.\.\.)(?:[ \t]|$)/.test(line.content)) {
        break;
      }
      if (line.isBlank) {
        collected.push({ raw: line.raw, isBlank: true, indent: line.raw.length });
        idx += 1;
        continue;
      }
      if (contentIndent === null) {
        if (allowSameIndent ? line.indent < parentIndent : line.indent <= parentIndent) break;
        contentIndent = line.indent;
      } else if (line.indent < contentIndent) {
        break;
      }
      collected.push({ raw: line.raw, isBlank: false, indent: line.indent });
      idx += 1;
    }

    if (contentIndent === null) {
      return header.chomp === "+" ? "\n".repeat(collected.length) : "";
    }

    // Separate trailing truly-empty lines (lines whose spaces do not exceed baseIndent) for chomping
    const baseIndent = contentIndent;
    const isTrulyEmpty = (entry: { raw: string; isBlank: boolean }) =>
      entry.isBlank && entry.raw.length <= baseIndent;
    let trailingBlankCount = 0;
    while (collected.length > 0 && isTrulyEmpty(collected[collected.length - 1])) {
      collected.pop();
      trailingBlankCount += 1;
    }

    if (collected.length === 0) {
      return header.chomp === "+" ? "\n".repeat(trailingBlankCount) : "";
    }

    const stripped = collected.map((entry) =>
      isTrulyEmpty(entry) ? "" : entry.raw.slice(Math.min(baseIndent, entry.raw.length)),
    );

    let result: string;
    if (header.style === "|") {
      result = stripped.join("\n");
    } else {
      // YAML 1.2 §8.1.3 folded scalar (>):
      // - Leading blank lines each preserve their newline verbatim before the first content line.
      // - Adjacent normal lines fold with a single space.
      // - N blank lines between normal lines emit N newlines (the preceding line break is folded away).
      // - More-indented lines (^\s) keep their surrounding line breaks intact.
      const folded: string[] = [];
      let seenNonBlank = false;
      let prevNonBlankMoreIndented = false;
      for (let i = 0; i < stripped.length; i += 1) {
        const cur = stripped[i];
        const curMoreIndented = cur.length > 0 && /^\s/.test(cur);
        if (!seenNonBlank) {
          if (cur === "") {
            folded.push("\n");
          } else {
            folded.push(cur);
            seenNonBlank = true;
            prevNonBlankMoreIndented = curMoreIndented;
          }
          continue;
        }
        const prev = stripped[i - 1];
        if (cur === "") {
          folded.push("\n");
        } else if (prev === "") {
          if (curMoreIndented || prevNonBlankMoreIndented) {
            folded.push("\n" + cur);
          } else {
            folded.push(cur);
          }
          prevNonBlankMoreIndented = curMoreIndented;
        } else if (curMoreIndented || /^\s/.test(prev)) {
          folded.push("\n" + cur);
          prevNonBlankMoreIndented = curMoreIndented;
        } else {
          folded.push(" " + cur);
          prevNonBlankMoreIndented = false;
        }
      }
      result = folded.join("");
    }

    if (header.chomp === "-") {
      return result;
    }
    if (header.chomp === "+") {
      return `${result}\n${"\n".repeat(trailingBlankCount)}`;
    }
    // YAML 1.2 clip chomping always keeps a single final newline for non-empty content
    return `${result}\n`;
  };

  const anchors = new Map<string, unknown>();
  let expandedNodes = 0;

  const cloneYamlValue = (val: unknown, depth = 0): unknown => {
    expandedNodes += 1;
    if (expandedNodes > MAX_YAML_EXPANSION_NODES) {
      throw new Error(
        tLib("YAML 锚点展开节点数超过安全上限（{limit}），已中止以防内存耗尽", {
          limit: MAX_YAML_EXPANSION_NODES.toLocaleString(),
        }),
      );
    }
    if (depth > MAX_YAML_SERIALIZE_DEPTH) {
      throw new Error(tLib("YAML 嵌套层级超过安全上限（{depth} 层）", { depth: MAX_YAML_SERIALIZE_DEPTH }));
    }
    if (Array.isArray(val)) return val.map((item) => cloneYamlValue(item, depth + 1));
    if (isPlainObject(val)) {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(val)) {
        setOwnProp(out, k, cloneYamlValue(v, depth + 1));
      }
      return out;
    }
    return val;
  };

  interface FlowBalanceState {
    bracket: number;
    brace: number;
    inSingle: boolean;
    inDouble: boolean;
    escaped: boolean;
    atTokenStart: boolean;
    afterFlowOrQuoted: boolean;
  }

  const countFlowBalance = (text: string, prev?: FlowBalanceState): FlowBalanceState => {
    let bracket = prev?.bracket ?? 0;
    let brace = prev?.brace ?? 0;
    let inDouble = prev?.inDouble ?? false;
    let inSingle = prev?.inSingle ?? false;
    let escaped = prev?.escaped ?? false;
    let atTokenStart = prev?.atTokenStart ?? true;
    let afterFlowOrQuoted = prev?.afterFlowOrQuoted ?? false;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (inDouble) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') {
          inDouble = false;
          atTokenStart = false;
          afterFlowOrQuoted = true;
        }
        continue;
      }
      if (inSingle) {
        if (ch === "'" && text[i + 1] === "'") i += 1;
        else if (ch === "'") {
          inSingle = false;
          atTokenStart = false;
          afterFlowOrQuoted = true;
        }
        continue;
      }
      if (atTokenStart && (ch === "&" || ch === "!")) {
        while (i + 1 < text.length && !/[\s,\[\]{}]/.test(text[i + 1])) i += 1;
        atTokenStart = true;
        afterFlowOrQuoted = false;
      } else if (atTokenStart && ch === '"') {
        inDouble = true;
        atTokenStart = false;
        afterFlowOrQuoted = false;
      } else if (atTokenStart && ch === "'") {
        inSingle = true;
        atTokenStart = false;
        afterFlowOrQuoted = false;
      } else if (ch === " " || ch === "\t") {
        // whitespace preserves atTokenStart & afterFlowOrQuoted
      } else if (atTokenStart && ch === "[") {
        bracket += 1;
        atTokenStart = true;
        afterFlowOrQuoted = false;
      } else if (ch === "]") {
        bracket -= 1;
        atTokenStart = false;
        afterFlowOrQuoted = true;
      } else if (atTokenStart && ch === "{") {
        brace += 1;
        atTokenStart = true;
        afterFlowOrQuoted = false;
      } else if (ch === "}") {
        brace -= 1;
        atTokenStart = false;
        afterFlowOrQuoted = true;
      } else if (ch === ",") {
        atTokenStart = true;
        afterFlowOrQuoted = false;
      } else if (
        ch === ":" &&
        (i + 1 === text.length || text[i + 1] === " " || text[i + 1] === "\t" || afterFlowOrQuoted)
      ) {
        atTokenStart = true;
        afterFlowOrQuoted = false;
      } else {
        atTokenStart = false;
        afterFlowOrQuoted = false;
      }
    }
    return { bracket, brace, inSingle, inDouble, escaped, atTokenStart, afterFlowOrQuoted };
  };

  const readMultilineFlowCollection = (initial: string): string => {
    let joined = initial;
    let bal = countFlowBalance(initial);
    if (bal.bracket < 0 || bal.brace < 0) {
      throw new Error(tLib("YAML 流式集合括号不匹配（第 {line} 行）", { line: Math.min(idx, lines.length) }));
    }
    while ((bal.bracket > 0 || bal.brace > 0) && idx < lines.length && !isDocBoundary(lines[idx])) {
      const escapedLineBreak = bal.inDouble && bal.escaped;
      const effectiveBal = escapedLineBreak ? { ...bal, escaped: false } : bal;
      const nextRaw = stripYamlInlineComment(lines[idx].content, {
        bracketDepth: effectiveBal.bracket,
        braceDepth: effectiveBal.brace,
        inSingle: effectiveBal.inSingle,
        inDouble: effectiveBal.inDouble,
        escaped: effectiveBal.escaped,
        atTokenStart: effectiveBal.atTokenStart,
        afterFlowOrQuoted: effectiveBal.afterFlowOrQuoted,
      }).trim();
      idx += 1;
      if (escapedLineBreak) {
        // YAML 1.2 §7.3.1: unescaped trailing `\` inside a double-quoted scalar escapes the line break
        // and leading indentation on the continuation line without inserting a space.
        joined = joined.slice(0, -1);
        bal = effectiveBal;
        if (!nextRaw) continue;
        joined += nextRaw;
        bal = countFlowBalance(nextRaw, bal);
      } else {
        if (!nextRaw) continue;
        joined += ` ${nextRaw}`;
        bal = countFlowBalance(` ${nextRaw}`, bal);
      }
      if (bal.bracket < 0 || bal.brace < 0) {
        throw new Error(tLib("YAML 流式集合括号不匹配（第 {line} 行）", { line: Math.min(idx, lines.length) }));
      }
    }
    if (bal.bracket !== 0 || bal.brace !== 0) {
      throw new Error(tLib("YAML 流式集合括号未闭合（第 {line} 行）", { line: Math.min(idx + 1, lines.length) }));
    }
    return joined;
  };

  const applyMergeKey = (target: Record<string, unknown>, mergeVal: unknown): void => {
    const sources = Array.isArray(mergeVal) ? mergeVal : [mergeVal];
    for (const src of sources) {
      if (!isPlainObject(src)) continue;
      for (const [mk, mv] of Object.entries(src)) {
        if (!Object.prototype.hasOwnProperty.call(target, mk)) {
          setOwnProp(target, mk, cloneYamlValue(mv));
        }
      }
    }
  };

  const registerYamlAnchor = (name: string, val: unknown): void => {
    anchors.set(name, cloneYamlValue(val));
  };

  const resolveYamlAlias = (rawToken: string): { matched: boolean; value: unknown } => {
    const aliasMatch = /^\*([^\s,[\]{}]+)$/.exec(rawToken);
    if (!aliasMatch) return { matched: false, value: undefined };
    const name = aliasMatch[1];
    if (!anchors.has(name)) {
      throw new Error(tLib("YAML 引用了未定义的锚点 *{name}", { name }));
    }
    return { matched: true, value: cloneYamlValue(anchors.get(name)) };
  };

  const parseValueAfterKey = (
    ownerIndent: number,
    valRaw: string,
    allowSameIndent = false,
    allowZeroIndentedSeq = true,
  ): unknown => {
    let workingRaw = valRaw;
    let anchorName: string | null = null;
    const anchorMatch = /^&([^\s,[\]{}]+)(?:[ \t]+([\s\S]*)|[ \t]*)$/.exec(workingRaw);
    if (anchorMatch) {
      anchorName = anchorMatch[1];
      workingRaw = (anchorMatch[2] ?? "").trim();
    }

    const finalize = (val: unknown): unknown => {
      if (anchorName) {
        anchors.set(anchorName, cloneYamlValue(val));
      }
      return val;
    };

    const blockHeader = parseBlockScalarHeader(workingRaw);
    if (blockHeader) {
      return finalize(readBlockScalar(ownerIndent, blockHeader, allowSameIndent));
    }
    const cleanedVal = stripYamlInlineComment(workingRaw).trim();
    if (!cleanedVal) {
      skipIgnored();
      const nextLine = idx < lines.length && !isDocBoundary(lines[idx]) ? lines[idx] : undefined;
      const isZeroIndentedSeq =
        allowZeroIndentedSeq &&
        nextLine &&
        nextLine.indent === ownerIndent &&
        (nextLine.content === "-" || nextLine.content.startsWith("- "));
      const canEnterSameIndent = Boolean(allowSameIndent && nextLine && nextLine.indent >= ownerIndent);
      return finalize(
        nextLine && (nextLine.indent > ownerIndent || isZeroIndentedSeq || canEnterSameIndent)
          ? parseBlock(nextLine.indent)
          : null,
      );
    }

    const aliasRes = resolveYamlAlias(cleanedVal);
    if (aliasRes.matched) {
      return finalize(aliasRes.value);
    }

    if (cleanedVal.startsWith("[") || cleanedVal.startsWith("{")) {
      const bal = countFlowBalance(cleanedVal);
      if (bal.bracket < 0 || bal.brace < 0) {
        throw new Error(tLib("YAML 流式集合括号不匹配（第 {line} 行）", { line: Math.min(idx, lines.length) }));
      }
      if (bal.bracket > 0 || bal.brace > 0) {
        const joined = readMultilineFlowCollection(cleanedVal);
        return finalize(parseYamlScalar(joined, resolveYamlAlias, registerYamlAnchor));
      }
      if (
        (cleanedVal.startsWith("[") && !cleanedVal.endsWith("]")) ||
        (cleanedVal.startsWith("{") && !cleanedVal.endsWith("}"))
      ) {
        throw new Error(tLib("YAML 流式集合语法无效（第 {line} 行）", { line: Math.min(idx, lines.length) }));
      }
      return finalize(parseYamlScalar(cleanedVal, resolveYamlAlias, registerYamlAnchor));
    }

    // Multiline block-context double-quoted / single-quoted scalars (`msg: "hello\n  world"`)
    const startsWithQuote = cleanedVal.startsWith('"') || cleanedVal.startsWith("'");
    if (startsWithQuote) {
      let bal = countFlowBalance(cleanedVal);
      if (bal.inDouble || bal.inSingle) {
        let joined = cleanedVal;
        let pendingBlankLines = 0;
        while ((bal.inDouble || bal.inSingle) && idx < lines.length && !isDocBoundary(lines[idx])) {
          const peek = lines[idx];
          if (peek.raw.trim() === "") {
            pendingBlankLines += 1;
            idx += 1;
            continue;
          }
          assertNoTabIndent(peek, idx);
          if (peek.indent <= ownerIndent && !(ownerIndent === 0 && allowSameIndent)) break;
          const escapedLineBreak = bal.inDouble && bal.escaped;
          const effectiveBal = escapedLineBreak ? { ...bal, escaped: false } : bal;
          const nextRaw = stripYamlInlineComment(peek.content, {
            bracketDepth: 0,
            braceDepth: 0,
            inSingle: effectiveBal.inSingle,
            inDouble: effectiveBal.inDouble,
            escaped: effectiveBal.escaped,
            atTokenStart: effectiveBal.atTokenStart,
            afterFlowOrQuoted: effectiveBal.afterFlowOrQuoted,
          }).trim();
          idx += 1;
          if (escapedLineBreak) {
            joined = joined.slice(0, -1);
            bal = effectiveBal;
            const sep = pendingBlankLines > 0 ? "\\n".repeat(pendingBlankLines) : "";
            pendingBlankLines = 0;
            joined += `${sep}${nextRaw}`;
            bal = countFlowBalance(`${sep}${nextRaw}`, bal);
          } else {
            const sep =
              pendingBlankLines > 0
                ? (bal.inDouble ? "\\n" : "\n").repeat(pendingBlankLines)
                : " ";
            pendingBlankLines = 0;
            joined += `${sep}${nextRaw}`;
            bal = countFlowBalance(`${sep}${nextRaw}`, bal);
          }
        }
        return finalize(parseYamlScalar(joined, resolveYamlAlias, registerYamlAnchor));
      }
    }

    // Multiline plain scalar continuation (indented lines that are neither seq items nor mappings)
    if (!startsWithQuote && !cleanedVal.startsWith("[") && !cleanedVal.startsWith("{")) {
      const parts = [cleanedVal];
      while (idx < lines.length && !isDocBoundary(lines[idx])) {
        const peek = lines[idx];
        if (peek.isIgnored) break;
        assertNoTabIndent(peek, idx);
        if (peek.indent <= ownerIndent) break;
        if (peek.content === "-" || peek.content.startsWith("- ")) break;
        if (findYamlKeyColon(peek.content) > 0) break;
        const cont = stripYamlInlineComment(peek.content).trim();
        if (!cont) break;
        parts.push(cont);
        idx += 1;
      }
      if (parts.length > 1) {
        return finalize(parseYamlScalar(parts.join(" "), resolveYamlAlias, registerYamlAnchor));
      }
    }

    return finalize(parseYamlScalar(cleanedVal, resolveYamlAlias, registerYamlAnchor));
  };

  const parseBlock = (minIndent: number): unknown => {
    skipIgnored();
    if (idx >= lines.length || isDocBoundary(lines[idx])) return null;
    const first = lines[idx];
    assertNoTabIndent(first, idx);
    if (first.indent < minIndent) return null;

    const isSeq = first.content === "-" || first.content.startsWith("- ");
    if (isSeq) {
      const arr: unknown[] = [];
      const seqIndent = first.indent;
      while (idx < lines.length) {
        skipIgnored();
        if (idx >= lines.length || isDocBoundary(lines[idx])) break;
        assertNoTabIndent(lines[idx], idx);
        if (lines[idx].indent !== seqIndent) break;
        const cur = lines[idx];
        if (cur.content !== "-" && !cur.content.startsWith("- ")) break;
        const afterDash = cur.content.slice(1);
        const leadingAfterDash = (/^[ \t]*/.exec(afterDash)?.[0].length) ?? 0;
        const rest = afterDash.trim();
        const cleanedRest = stripYamlInlineComment(rest).trim();
        idx += 1;
        if (!cleanedRest) {
          skipIgnored();
          arr.push(
            idx < lines.length && !isDocBoundary(lines[idx]) && lines[idx].indent > seqIndent
              ? parseBlock(lines[idx].indent)
              : null,
          );
          continue;
        }
        const seqBlockHeader = parseBlockScalarHeader(rest);
        if (seqBlockHeader) {
          arr.push(readBlockScalar(seqIndent, seqBlockHeader));
          continue;
        }
        if (rest === "-" || rest.startsWith("- ")) {
          // Nested inline sequence: `- - a`
          const nestedIndent = seqIndent + 1 + Math.max(1, leadingAfterDash);
          const lineIdx = idx - 1;
          const savedLine = lines[lineIdx];
          lines[lineIdx] = { ...savedLine, indent: nestedIndent, content: rest };
          idx = lineIdx;
          const nestedVal = parseBlock(nestedIndent);
          lines[lineIdx] = savedLine;
          arr.push(nestedVal);
          continue;
        }
        const colonIdx = findYamlKeyColon(cleanedRest);
        if (colonIdx > 0) {
          // Inline object start inside sequence item: `- id: 1` (supports `-   id: 1` too)
          const obj: Record<string, unknown> = {};
          const rawKey = cleanedRest.slice(0, colonIdx).trim();
          const isMergeKey = rawKey === "<<";
          const k = unquoteYamlKey(rawKey);
          const valRaw = cleanedRest.slice(colonIdx + 1).trim();
          const itemIndent = seqIndent + 1 + Math.max(1, leadingAfterDash);
          const firstVal = parseValueAfterKey(itemIndent, valRaw);
          if (isMergeKey) {
            applyMergeKey(obj, firstVal);
          } else {
            setOwnProp(obj, k, firstVal);
          }
          while (idx < lines.length) {
            skipIgnored();
            if (idx >= lines.length || isDocBoundary(lines[idx])) break;
            assertNoTabIndent(lines[idx], idx);
            if (lines[idx].indent !== itemIndent) break;
            const sub = lines[idx];
            if (sub.content === "-" || sub.content.startsWith("- ")) break;
            const subColon = findYamlKeyColon(sub.content);
            if (subColon <= 0) break;
            const rawSubKey = sub.content.slice(0, subColon).trim();
            const isSubMerge = rawSubKey === "<<";
            const sk = unquoteYamlKey(rawSubKey);
            const sv = sub.content.slice(subColon + 1).trim();
            idx += 1;
            const subVal = parseValueAfterKey(itemIndent, sv);
            if (isSubMerge) {
              applyMergeKey(obj, subVal);
            } else {
              setOwnProp(obj, sk, subVal);
            }
          }
          arr.push(obj);
        } else {
          arr.push(parseValueAfterKey(seqIndent, rest, false, false));
        }
      }
      return arr;
    }

    const obj: Record<string, unknown> = {};
    const mapIndent = first.indent;
    while (idx < lines.length) {
      skipIgnored();
      if (idx >= lines.length || isDocBoundary(lines[idx])) break;
      assertNoTabIndent(lines[idx], idx);
      if (lines[idx].indent !== mapIndent) break;
      const cur = lines[idx];
      if (cur.content === "-" || cur.content.startsWith("- ")) break;
      const colonIdx = findYamlKeyColon(cur.content);
      if (colonIdx <= 0) {
        if (Object.keys(obj).length === 0) {
          idx += 1;
          const rootBlock = parseBlockScalarHeader(cur.content);
          if (rootBlock) {
            return readBlockScalar(mapIndent, rootBlock, true);
          }
          return parseValueAfterKey(mapIndent, cur.content, true);
        }
        break;
      }
      const rawKey = cur.content.slice(0, colonIdx).trim();
      const isMergeKey = rawKey === "<<";
      const key = unquoteYamlKey(rawKey);
      const valRaw = cur.content.slice(colonIdx + 1).trim();
      idx += 1;
      const parsedVal = parseValueAfterKey(mapIndent, valRaw);
      if (isMergeKey) {
        applyMergeKey(obj, parsedVal);
      } else {
        setOwnProp(obj, key, parsedVal);
      }
    }
    return obj;
  };

  const docs: unknown[] = [];
  while (idx < lines.length) {
    // Skip blank lines, comments, directives (%YAML / %TAG), and `...` document end markers
    let sawExplicitDocStart = false;
    while (idx < lines.length) {
      const line = lines[idx];
      if (line.isIgnored || line.isDirective || line.isDocEnd) {
        idx += 1;
        continue;
      }
      if (line.isDocStart) {
        sawExplicitDocStart = true;
        const afterMarker = stripYamlInlineComment(line.content.slice(3)).trim();
        if (!afterMarker) {
          idx += 1;
          // If another doc boundary or EOF immediately follows `---`, treat as empty/null doc only if needed
          skipIgnored();
          if (idx >= lines.length || lines[idx].isDocEnd || lines[idx].isDocStart) {
            continue;
          }
          break;
        }
        lines[idx] = { ...line, content: afterMarker, isDocStart: false };
        break;
      }
      break;
    }
    if (idx >= lines.length) break;
    assertNoTabIndent(lines[idx], idx);
    anchors.clear();
    const parsedResult = parseBlock(lines[idx].indent);
    docs.push(parsedResult);
    skipIgnored();
    if (idx < lines.length && !isDocBoundary(lines[idx])) {
      assertNoTabIndent(lines[idx], idx);
      throw new Error(
        tLib("YAML 语法或缩进错误（第 {line} 行）：{snippet}", {
          line: idx + 1,
          snippet: lines[idx].content.slice(0, 48),
        }),
      );
    }
    if (idx < lines.length && lines[idx].isDocEnd) {
      idx += 1;
    } else if (!sawExplicitDocStart && idx < lines.length && lines[idx].isDocStart) {
      // Loop continues to parse next document after `---`
      continue;
    }
  }
  return docs;
}

export function yamlToJson(yamlText: string): unknown {
  const docs = parseYamlDocuments(yamlText);
  return docs.length === 0 ? {} : docs[0];
}

export function jsonToQueryString(value: unknown): string {
  const params = new URLSearchParams();
  const flatten = (prefix: string, node: unknown) => {
    if (node === null || node === undefined) {
      if (prefix) params.append(prefix, "");
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) {
        const rawItemBig = unwrapRawBigIntSentinel(item);
        if (rawItemBig !== null) {
          params.append(prefix || "item", rawItemBig);
        } else if (isPlainObject(item) || Array.isArray(item)) {
          params.append(prefix || "item", stringifyJsonLossless(item));
        } else {
          params.append(prefix || "item", String(item ?? ""));
        }
      }
      return;
    }
    if (isPlainObject(node)) {
      for (const [k, v] of Object.entries(node)) {
        const nextKey = prefix ? `${prefix}.${k}` : k;
        flatten(nextKey, v);
      }
      return;
    }
    if (prefix) {
      const rawNodeBig = unwrapRawBigIntSentinel(node);
      params.append(prefix, rawNodeBig !== null ? rawNodeBig : String(node));
    }
  };
  flatten("", value);
  return params.toString();
}

export function queryStringToJson(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  const queryStart = trimmed.indexOf("?");
  const eqIdx = trimmed.indexOf("=");
  const hasUrlScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed);
  const isBareUrlWithoutQuery = hasUrlScheme && queryStart < 0;
  if (isBareUrlWithoutQuery) return {};
  const shouldStripPrefix =
    queryStart >= 0 && (trimmed.startsWith("?") || hasUrlScheme || eqIdx < 0 || queryStart < eqIdx);
  const queryPart = shouldStripPrefix ? trimmed.slice(queryStart + 1) : trimmed;
  const hashIdx = queryPart.indexOf("#");
  const cleanQuery = hashIdx >= 0 ? queryPart.slice(0, hashIdx) : queryPart;
  const params = new URLSearchParams(cleanQuery);
  const out: Record<string, unknown> = {};

  const coerce = (val: string): unknown => {
    if (val === "true") return true;
    if (val === "false") return false;
    if (val === "null") return null;
    if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(val) && val.length <= 15) {
      return Number(val);
    }
    return val;
  };

  params.forEach((val, key) => {
    const parsed = coerce(val);
    if (Object.prototype.hasOwnProperty.call(out, key)) {
      const existing = out[key];
      if (Array.isArray(existing)) existing.push(parsed);
      else setOwnProp(out, key, [existing, parsed]);
    } else {
      setOwnProp(out, key, parsed);
    }
  });
  return out;
}
