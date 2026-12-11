import { isPlainObject } from "./jsonShared";

const YAML_SPECIAL_SCALAR =
  /^(?:true|false|yes|no|on|off|null|~|[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?|0x[0-9a-fA-F]+)$/i;

function formatYamlString(str: string, indent: number): string {
  if (str.length === 0) return '""';
  if (str.includes("\n")) {
    const pad = " ".repeat(indent + 2);
    const lines = str.replace(/\r\n/g, "\n").split("\n");
    return `|\n${lines.map((l) => `${pad}${l}`).join("\n")}`;
  }
  const needsQuote =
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

function serializeYamlNode(value: unknown, indent: number): string {
  const pad = " ".repeat(indent);
  if (value === null || value === undefined) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "null";
  if (typeof value === "string") return formatYamlString(value, indent);

  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    return value
      .map((item) => {
        if (Array.isArray(item) && item.length > 0) {
          const nested = serializeYamlNode(item, indent + 2);
          return `${pad}-\n${nested}`;
        }
        if (isPlainObject(item) && Object.keys(item).length > 0) {
          const nested = serializeYamlNode(item, indent + 2);
          const firstLineStripped = nested.slice(indent + 2);
          return `${pad}- ${firstLineStripped}`;
        }
        return `${pad}- ${serializeYamlNode(item, indent + 2)}`;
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
          return `${pad}${keyStr}:\n${serializeYamlNode(v, indent + 2)}`;
        }
        if (isPlainObject(v)) {
          if (Object.keys(v).length === 0) return `${pad}${keyStr}: {}`;
          return `${pad}${keyStr}:\n${serializeYamlNode(v, indent + 2)}`;
        }
        return `${pad}${keyStr}: ${serializeYamlNode(v, indent)}`;
      })
      .join("\n");
  }

  return JSON.stringify(value);
}

export function jsonToYaml(value: unknown): string {
  return serializeYamlNode(value, 0);
}

function stripYamlInlineComment(raw: string): string {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inDouble) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      if (ch === "'") inSingle = false;
      continue;
    }
    if (ch === '"') inDouble = true;
    else if (ch === "'") inSingle = true;
    else if (ch === "#" && (i === 0 || /\s/.test(raw[i - 1]))) {
      return raw.slice(0, i).trimEnd();
    }
  }
  return raw.trimEnd();
}

function parseYamlScalar(raw: string): unknown {
  const cleaned = stripYamlInlineComment(raw).trim();
  if (cleaned === "" || cleaned === "null" || cleaned === "~") return null;
  if (cleaned === "true") return true;
  if (cleaned === "false") return false;
  if (cleaned === "[]") return [];
  if (cleaned === "{}") return {};
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("[") && cleaned.endsWith("]")) ||
    (cleaned.startsWith("{") && cleaned.endsWith("}"))
  ) {
    try {
      return JSON.parse(cleaned);
    } catch {
      // Fallback for YAML flow arrays with unquoted items: [a, b, 3]
      if (cleaned.startsWith("[") && cleaned.endsWith("]")) {
        const inner = cleaned.slice(1, -1).trim();
        if (!inner) return [];
        return inner.split(",").map((part) => parseYamlScalar(part));
      }
    }
  }
  if (cleaned.startsWith("'") && cleaned.endsWith("'") && cleaned.length >= 2) {
    return cleaned.slice(1, -1).replace(/''/g, "'");
  }
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(cleaned)) {
    const num = Number(cleaned);
    if (Number.isSafeInteger(num) || !/^\d{16,}$/.test(cleaned)) {
      return num;
    }
  }
  return cleaned;
}

function findYamlKeyColon(text: string): number {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inDouble) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      if (ch === "'") inSingle = false;
      continue;
    }
    if (ch === '"') inDouble = true;
    else if (ch === "'") inSingle = true;
    else if (ch === ":" && (i + 1 === text.length || text[i + 1] === " " || text[i + 1] === "\t")) {
      return i;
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

interface YamlLine {
  indent: number;
  content: string;
}

export function yamlToJson(yamlText: string): unknown {
  const rawLines = yamlText.replace(/\r\n/g, "\n").split("\n");
  const lines: YamlLine[] = [];
  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed === "---" || trimmed === "...") continue;
    const indent = raw.length - raw.trimStart().length;
    lines.push({ indent, content: raw.trimStart() });
  }
  if (lines.length === 0) return {};

  let idx = 0;

  const parseBlock = (minIndent: number): unknown => {
    if (idx >= lines.length) return null;
    const first = lines[idx];
    if (first.indent < minIndent) return null;

    const isSeq = first.content === "-" || first.content.startsWith("- ");
    if (isSeq) {
      const arr: unknown[] = [];
      const seqIndent = first.indent;
      while (idx < lines.length && lines[idx].indent === seqIndent) {
        const cur = lines[idx];
        if (cur.content !== "-" && !cur.content.startsWith("- ")) break;
        const rest = cur.content.slice(1).trim();
        idx += 1;
        if (!rest) {
          arr.push(idx < lines.length && lines[idx].indent > seqIndent ? parseBlock(lines[idx].indent) : null);
          continue;
        }
        const colonIdx = findYamlKeyColon(rest);
        if (colonIdx > 0) {
          // Inline object start inside sequence item: `- id: 1`
          const obj: Record<string, unknown> = {};
          const k = unquoteYamlKey(rest.slice(0, colonIdx));
          const valRaw = rest.slice(colonIdx + 1).trim();
          const itemIndent = seqIndent + 2;
          if (valRaw === "|" || valRaw === ">") {
            const blockParts: string[] = [];
            while (idx < lines.length && lines[idx].indent > itemIndent) {
              blockParts.push(lines[idx].content);
              idx += 1;
            }
            obj[k] = blockParts.join(valRaw === "|" ? "\n" : " ");
          } else if (!valRaw) {
            obj[k] = idx < lines.length && lines[idx].indent > itemIndent ? parseBlock(lines[idx].indent) : null;
          } else {
            obj[k] = parseYamlScalar(valRaw);
          }
          while (idx < lines.length && lines[idx].indent >= itemIndent) {
            const sub = lines[idx];
            if (sub.indent > itemIndent) break;
            const subColon = findYamlKeyColon(sub.content);
            if (subColon <= 0) break;
            const sk = unquoteYamlKey(sub.content.slice(0, subColon));
            const sv = sub.content.slice(subColon + 1).trim();
            idx += 1;
            if (!sv || sv === "|" || sv === ">") {
              if (sv === "|" || sv === ">") {
                const blockParts: string[] = [];
                while (idx < lines.length && lines[idx].indent > itemIndent) {
                  blockParts.push(lines[idx].content);
                  idx += 1;
                }
                obj[sk] = blockParts.join(sv === "|" ? "\n" : " ");
              } else {
                obj[sk] = idx < lines.length && lines[idx].indent > itemIndent ? parseBlock(lines[idx].indent) : null;
              }
            } else {
              obj[sk] = parseYamlScalar(sv);
            }
          }
          arr.push(obj);
        } else {
          arr.push(parseYamlScalar(rest));
        }
      }
      return arr;
    }

    const obj: Record<string, unknown> = {};
    const mapIndent = first.indent;
    while (idx < lines.length && lines[idx].indent === mapIndent) {
      const cur = lines[idx];
      if (cur.content === "-" || cur.content.startsWith("- ")) break;
      const colonIdx = findYamlKeyColon(cur.content);
      if (colonIdx <= 0) {
        if (Object.keys(obj).length === 0) {
          idx += 1;
          return parseYamlScalar(cur.content);
        }
        break;
      }
      const key = unquoteYamlKey(cur.content.slice(0, colonIdx));
      const valRaw = cur.content.slice(colonIdx + 1).trim();
      idx += 1;
      if (valRaw === "|" || valRaw === ">") {
        const blockLines: string[] = [];
        while (idx < lines.length && lines[idx].indent > mapIndent) {
          blockLines.push(lines[idx].content);
          idx += 1;
        }
        obj[key] = blockLines.join(valRaw === "|" ? "\n" : " ");
      } else if (!valRaw) {
        const nextLine = idx < lines.length ? lines[idx] : undefined;
        const isZeroIndentedSeq =
          nextLine &&
          nextLine.indent === mapIndent &&
          (nextLine.content === "-" || nextLine.content.startsWith("- "));
        obj[key] =
          nextLine && (nextLine.indent > mapIndent || isZeroIndentedSeq)
            ? parseBlock(nextLine.indent)
            : null;
      } else {
        obj[key] = parseYamlScalar(valRaw);
      }
    }
    return obj;
  };

  return parseBlock(lines[0].indent);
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
        if (isPlainObject(item) || Array.isArray(item)) {
          params.append(prefix || "item", JSON.stringify(item));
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
      params.append(prefix, String(node));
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
  const isBareUrlWithoutQuery = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) && queryStart < 0;
  if (isBareUrlWithoutQuery) return {};
  const shouldStripPrefix =
    queryStart >= 0 && (trimmed.startsWith("?") || eqIdx < 0 || queryStart < eqIdx);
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
      else out[key] = [existing, parsed];
    } else {
      out[key] = parsed;
    }
  });
  return out;
}
