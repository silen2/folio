import { parseYamlDocuments } from "./jsonConversions";
import { stringifyJsonLossless } from "./jsonShared";

export type YamlValidationResult =
  | { ok: true; json: string }
  | { ok: false; error: string };

export function validateYamlText(text: string): YamlValidationResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return { ok: true, json: "null" };
  }
  try {
    const docs = parseYamlDocuments(text);
    const value = docs.length === 0 ? null : docs.length === 1 ? docs[0] : docs;
    const json = stringifyJsonLossless(value, 2);
    return { ok: true, json };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export type XmlValidationResult =
  | { ok: true; rootTag: string; elementCount: number }
  | { ok: false; error: string; line?: number };

interface XmlToken {
  kind: "decl" | "comment" | "cdata" | "doctype" | "open" | "close" | "self" | "text";
  raw: string;
  tagName?: string;
  xmlSpace?: "preserve" | "default";
  line: number;
}

function lineNumberAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function parseXmlTagAttributes(
  attrText: string,
  tagName: string,
): { error?: string; xmlSpace?: "preserve" | "default" } {
  if (!attrText) return {};
  if (!/^\s/.test(attrText)) {
    return { error: `Invalid XML tag syntax near <${tagName}>` };
  }
  let pos = 0;
  const len = attrText.length;
  const seen = new Set<string>();
  let xmlSpace: "preserve" | "default" | undefined;

  while (pos < len) {
    while (pos < len && /\s/.test(attrText[pos])) pos += 1;
    if (pos >= len) break;

    const nameMatch = /^[\p{L}_:][\p{L}\p{N}_:.-]*/u.exec(attrText.slice(pos));
    if (!nameMatch) {
      return { error: `Invalid XML attribute syntax in <${tagName}>` };
    }
    const attrName = nameMatch[0];
    if (seen.has(attrName)) {
      return { error: `Duplicate XML attribute '${attrName}' in <${tagName}>` };
    }
    seen.add(attrName);
    pos += attrName.length;

    while (pos < len && /\s/.test(attrText[pos])) pos += 1;
    if (pos >= len || attrText[pos] !== "=") {
      return { error: `Missing '=' for XML attribute '${attrName}' in <${tagName}>` };
    }
    pos += 1;

    while (pos < len && /\s/.test(attrText[pos])) pos += 1;
    const quote = attrText[pos];
    if (quote !== '"' && quote !== "'") {
      return { error: `Unquoted XML attribute value for '${attrName}' in <${tagName}>` };
    }
    pos += 1;
    const valStart = pos;
    const closeIdx = attrText.indexOf(quote, pos);
    if (closeIdx === -1) {
      return { error: `Unclosed attribute value for '${attrName}' in <${tagName}>` };
    }
    const attrVal = attrText.slice(valStart, closeIdx);
    if (attrName === "xml:space" && (attrVal === "preserve" || attrVal === "default")) {
      xmlSpace = attrVal;
    }
    pos = closeIdx + 1;
    if (pos < len && !/\s/.test(attrText[pos])) {
      return { error: `Missing whitespace after attribute '${attrName}' in <${tagName}>` };
    }
  }
  return { xmlSpace };
}

function tokenizeXml(input: string): { tokens: XmlToken[]; error?: { message: string; line: number } } {
  const tokens: XmlToken[] = [];
  const len = input.length;
  let i = 0;
  let line = 1;

  const advance = (end: number) => {
    for (let k = i; k < end; k += 1) {
      if (input.charCodeAt(k) === 10) line += 1;
    }
    i = end;
  };

  while (i < len) {
    if (input.charCodeAt(i) !== 60) {
      const nextLt = input.indexOf("<", i);
      const end = nextLt === -1 ? len : nextLt;
      const raw = input.slice(i, end);
      tokens.push({ kind: "text", raw, line });
      advance(end);
      continue;
    }

    const startLine = line;
    if (input.startsWith("<!--", i)) {
      const close = input.indexOf("-->", i + 4);
      if (close === -1) {
        return { tokens, error: { message: "Unclosed XML comment (<!--)", line: startLine } };
      }
      const commentBody = input.slice(i + 4, close);
      if (commentBody.includes("--") || commentBody.endsWith("-")) {
        return {
          tokens,
          error: { message: "Invalid '--' sequence inside XML comment", line: startLine },
        };
      }
      tokens.push({ kind: "comment", raw: input.slice(i, close + 3), line: startLine });
      advance(close + 3);
      continue;
    }

    if (input.startsWith("<![CDATA[", i)) {
      const close = input.indexOf("]]>", i + 9);
      if (close === -1) {
        return { tokens, error: { message: "Unclosed CDATA section", line: startLine } };
      }
      tokens.push({ kind: "cdata", raw: input.slice(i, close + 3), line: startLine });
      advance(close + 3);
      continue;
    }

    if (input.startsWith("<?", i)) {
      const close = input.indexOf("?>", i + 2);
      if (close === -1) {
        return { tokens, error: { message: "Unclosed XML processing instruction (<? ... ?>)", line: startLine } };
      }
      tokens.push({ kind: "decl", raw: input.slice(i, close + 2), line: startLine });
      advance(close + 2);
      continue;
    }

    if (input.startsWith("<!", i)) {
      // Only `<!DOCTYPE ...>` declarations are valid in document prolog (comments/CDATA handled above)
      if (!/^<!DOCTYPE(?:\s|$)/i.test(input.slice(i, i + 12))) {
        return {
          tokens,
          error: { message: "Invalid XML declaration (expected <!DOCTYPE, <!--, or <![CDATA[)", line: startLine },
        };
      }
      // DOCTYPE declaration (may contain nested [...] internal subset and <!-- ... --> comments)
      let j = i + 2;
      let bracketDepth = 0;
      let quote: string | null = null;
      while (j < len) {
        const ch = input[j];
        if (quote) {
          if (ch === quote) quote = null;
        } else if (input.startsWith("<!--", j)) {
          const commentClose = input.indexOf("-->", j + 4);
          if (commentClose === -1) {
            return { tokens, error: { message: "Unclosed XML comment (<!--)", line: lineNumberAt(input, j) } };
          }
          const commentBody = input.slice(j + 4, commentClose);
          if (commentBody.includes("--") || commentBody.endsWith("-")) {
            return { tokens, error: { message: "XML comment cannot contain '--'", line: lineNumberAt(input, j) } };
          }
          j = commentClose + 3;
          continue;
        } else if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === "[") {
          bracketDepth += 1;
        } else if (ch === "]") {
          if (bracketDepth === 0) {
            return { tokens, error: { message: "Unexpected ']' in XML DOCTYPE declaration", line: lineNumberAt(input, j) } };
          }
          bracketDepth -= 1;
        } else if (ch === ">" && bracketDepth === 0) {
          break;
        }
        j += 1;
      }
      if (j >= len) {
        return { tokens, error: { message: "Unclosed XML declaration (<! ... >)", line: startLine } };
      }
      const doctypeRaw = input.slice(i, j + 1);
      if (!/^<!DOCTYPE\s+[\p{L}_:][\p{L}\p{N}_:.-]*(?:[\s[>]|$)/iu.test(doctypeRaw)) {
        return { tokens, error: { message: "XML DOCTYPE declaration is missing a valid name", line: startLine } };
      }
      tokens.push({ kind: "doctype", raw: doctypeRaw, line: startLine });
      advance(j + 1);
      continue;
    }

    // Standard opening, closing, or self-closing tag
    let j = i + 1;
    let quote: string | null = null;
    while (j < len) {
      const ch = input[j];
      if (quote) {
        if (ch === quote) quote = null;
        else if (ch === "<") {
          return { tokens, error: { message: "Unexpected '<' inside XML attribute value", line: lineNumberAt(input, j) } };
        }
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === "<") {
        return { tokens, error: { message: "Unexpected '<' inside tag", line: lineNumberAt(input, j) } };
      } else if (ch === ">") {
        break;
      }
      j += 1;
    }
    if (j >= len || quote) {
      return { tokens, error: { message: "Unclosed XML tag", line: startLine } };
    }

    const raw = input.slice(i, j + 1);
    const rawInner = raw.slice(1, -1);
    const inner = rawInner.trimEnd();
    if (!inner.trim()) {
      return { tokens, error: { message: "Empty XML tag <>", line: startLine } };
    }

    if (inner.startsWith("/")) {
      const name = inner.slice(1);
      if (!/^[\p{L}_:][\p{L}\p{N}_:.-]*$/u.test(name)) {
        return { tokens, error: { message: `Invalid closing tag </${name.trim()}>`, line: startLine } };
      }
      tokens.push({ kind: "close", raw: `</${name}>`, tagName: name, line: startLine });
    } else {
      const selfClosing = rawInner.endsWith("/");
      const body = selfClosing ? rawInner.slice(0, -1).trimEnd() : inner;
      const nameMatch = /^([\p{L}_:][\p{L}\p{N}_:.-]*)/u.exec(body);
      if (!nameMatch) {
        return { tokens, error: { message: `Invalid tag name in ${raw.slice(0, 24)}`, line: startLine } };
      }
      const tagName = nameMatch[1];
      const attrPart = body.slice(tagName.length);
      const attrCheck = parseXmlTagAttributes(attrPart, tagName);
      if (attrCheck.error) {
        return { tokens, error: { message: attrCheck.error, line: startLine } };
      }
      tokens.push({
        kind: selfClosing ? "self" : "open",
        raw,
        tagName,
        xmlSpace: attrCheck.xmlSpace,
        line: startLine,
      });
    }
    advance(j + 1);
  }

  return { tokens };
}

export function validateXmlText(text: string): XmlValidationResult {
  const source = text.replace(/^\uFEFF/, "");
  if (!source.trim()) {
    return { ok: false, error: "Empty XML document", line: 1 };
  }
  const { tokens, error } = tokenizeXml(source);
  if (error) {
    return { ok: false, error: error.message, line: error.line };
  }

  const stack: Array<{ name: string; line: number }> = [];
  let rootCount = 0;
  let doctypeCount = 0;
  let rootTag = "";
  let elementCount = 0;

  for (const tok of tokens) {
    if (tok.kind === "doctype") {
      if (stack.length > 0 || rootCount > 0) {
        return {
          ok: false,
          error: "XML DOCTYPE declaration must appear in prolog before root element",
          line: tok.line,
        };
      }
      doctypeCount += 1;
      if (doctypeCount > 1) {
        return {
          ok: false,
          error: "Multiple XML DOCTYPE declarations found",
          line: tok.line,
        };
      }
      continue;
    }
    if (tok.kind === "text") {
      if (tok.raw.trim() && stack.length === 0) {
        return {
          ok: false,
          error: "Unexpected text content outside root element",
          line: tok.line,
        };
      }
      continue;
    }
    if (tok.kind === "cdata") {
      if (stack.length === 0) {
        return {
          ok: false,
          error: "Unexpected CDATA section outside root element",
          line: tok.line,
        };
      }
      continue;
    }
    if (tok.kind === "open") {
      elementCount += 1;
      if (stack.length === 0) {
        rootCount += 1;
        rootTag = tok.tagName ?? "";
        if (rootCount > 1) {
          return { ok: false, error: "Multiple root elements found", line: tok.line };
        }
      }
      stack.push({ name: tok.tagName!, line: tok.line });
    } else if (tok.kind === "self") {
      elementCount += 1;
      if (stack.length === 0) {
        rootCount += 1;
        rootTag = tok.tagName ?? "";
        if (rootCount > 1) {
          return { ok: false, error: "Multiple root elements found", line: tok.line };
        }
      }
    } else if (tok.kind === "close") {
      const top = stack.pop();
      if (!top) {
        return {
          ok: false,
          error: `Unexpected closing tag </${tok.tagName}>`,
          line: tok.line,
        };
      }
      if (top.name !== tok.tagName) {
        return {
          ok: false,
          error: `Mismatched tag: expected </${top.name}> (opened at line ${top.line}), found </${tok.tagName}>`,
          line: tok.line,
        };
      }
    }
  }

  if (stack.length > 0) {
    const unclosed = stack[stack.length - 1];
    return {
      ok: false,
      error: `Unclosed tag <${unclosed.name}> (opened at line ${unclosed.line})`,
      line: unclosed.line,
    };
  }
  if (rootCount === 0) {
    return { ok: false, error: "No root XML element found", line: 1 };
  }
  return { ok: true, rootTag, elementCount };
}

type XmlNode =
  | { kind: "decl" | "comment" | "cdata" | "doctype" | "text"; raw: string }
  | {
      kind: "element";
      openRaw: string;
      closeRaw?: string;
      tagName: string;
      xmlSpace?: "preserve" | "default";
      children: XmlNode[];
    };

function buildXmlTree(tokens: XmlToken[]): XmlNode[] {
  const roots: XmlNode[] = [];
  const stack: Array<Extract<XmlNode, { kind: "element" }>> = [];
  const append = (node: XmlNode) => {
    if (stack.length > 0) {
      stack[stack.length - 1].children.push(node);
    } else {
      roots.push(node);
    }
  };

  for (const tok of tokens) {
    if (tok.kind === "open") {
      const el: Extract<XmlNode, { kind: "element" }> = {
        kind: "element",
        openRaw: tok.raw,
        tagName: tok.tagName!,
        xmlSpace: tok.xmlSpace,
        children: [],
      };
      append(el);
      stack.push(el);
    } else if (tok.kind === "close") {
      const el = stack.pop();
      if (el) el.closeRaw = tok.raw;
    } else if (tok.kind === "self") {
      append({
        kind: "element",
        openRaw: tok.raw,
        tagName: tok.tagName!,
        xmlSpace: tok.xmlSpace,
        children: [],
      });
    } else {
      append({ kind: tok.kind, raw: tok.raw });
    }
  }
  return roots;
}

function serializeXmlVerbatim(
  node: XmlNode,
  stripComments = false,
  inheritedPreserve = false,
): string {
  if (node.kind === "comment") {
    return stripComments && !inheritedPreserve ? "" : node.raw;
  }
  if (node.kind !== "element") {
    return node.raw;
  }
  const preserve =
    node.xmlSpace === "preserve"
      ? true
      : node.xmlSpace === "default"
        ? false
        : inheritedPreserve;
  const inner = node.children
    .map((child) => serializeXmlVerbatim(child, stripComments, preserve))
    .join("");
  return `${node.openRaw}${inner}${node.closeRaw ?? ""}`;
}

/**
 * Returns true if an element's children represent leaf text/CDATA or mixed/inline content
 * whose whitespace is semantically significant and must NOT be reformatted or stripped.
 */
function hasSignificantInlineOrMixedContent(children: XmlNode[]): boolean {
  if (children.length === 0) return false;
  let hasChildElementOrStruct = false;
  let hasNonWsTextOrCdata = false;
  let hasNewlineWhitespace = false;
  let hasInlineSpaceBetweenElements = false;

  const firstChild = children[0];
  const lastChild = children[children.length - 1];
  const hasLeadingPaddingWs = firstChild.kind === "text" && firstChild.raw.trim().length === 0;
  const hasTrailingPaddingWs = lastChild.kind === "text" && lastChild.raw.trim().length === 0;

  for (let i = 0; i < children.length; i += 1) {
    const child = children[i];
    if (child.kind === "element" || child.kind === "comment" || child.kind === "decl" || child.kind === "doctype") {
      hasChildElementOrStruct = true;
    } else if (child.kind === "cdata") {
      hasNonWsTextOrCdata = true;
    } else if (child.kind === "text") {
      if (child.raw.trim().length > 0) {
        hasNonWsTextOrCdata = true;
      } else if (child.raw.length > 0) {
        if (/[\r\n]/.test(child.raw)) {
          hasNewlineWhitespace = true;
        } else if (!hasLeadingPaddingWs && !hasTrailingPaddingWs && i > 0 && i < children.length - 1) {
          const prev = children[i - 1];
          const next = children[i + 1];
          if (
            prev.kind === "element" &&
            next.kind === "element" &&
            (prev.children.length > 0 || next.children.length > 0)
          ) {
            // Preserve inline inter-element space such as `<span>Hello</span> <span>world</span>`
            hasInlineSpaceBetweenElements = true;
          }
        }
      }
    }
  }

  // Leaf text/CDATA-only element (no nested elements/comments)
  if (!hasChildElementOrStruct) return true;
  // Mixed content (text/CDATA alongside child elements) or inline single-line space between non-empty sibling elements
  if (hasNonWsTextOrCdata || (!hasNewlineWhitespace && hasInlineSpaceBetweenElements)) return true;
  return false;
}

export function formatXmlText(text: string, indentSize = 2): string {
  const validation = validateXmlText(text);
  if (!validation.ok) {
    throw new Error(
      validation.line ? `Line ${validation.line}: ${validation.error}` : validation.error,
    );
  }
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const source = text.replace(/^\uFEFF/, "");
  const { tokens } = tokenizeXml(source);
  const tree = buildXmlTree(tokens);
  const unit = " ".repeat(Math.max(1, indentSize));
  const lines: string[] = [];

  const hasXmlSpaceDefaultDescendant = (node: XmlNode): boolean => {
    if (node.kind !== "element") return false;
    for (const child of node.children) {
      if (child.kind === "element") {
        if (child.xmlSpace === "default" || hasXmlSpaceDefaultDescendant(child)) return true;
      }
    }
    return false;
  };

  const serializePreservedWithDefaultOverrides = (node: XmlNode, depth: number): string => {
    if (node.kind !== "element") return node.raw;
    if (node.xmlSpace === "default") {
      const subLines: string[] = [];
      const emitSub = (sub: XmlNode, subDepth: number, subPreserve: boolean) => {
        const pad = unit.repeat(subDepth);
        if (sub.kind === "text") {
          if (sub.raw.trim()) subLines.push(`${pad}${sub.raw.trim()}`);
          return;
        }
        if (sub.kind !== "element") {
          subLines.push(`${pad}${sub.raw}`);
          return;
        }
        const eff =
          sub.xmlSpace === "preserve"
            ? true
            : sub.xmlSpace === "default"
              ? false
              : subPreserve;
        if (eff) {
          if (hasXmlSpaceDefaultDescendant(sub)) {
            subLines.push(`${pad}${serializePreservedWithDefaultOverrides(sub, subDepth)}`);
          } else {
            subLines.push(`${pad}${serializeXmlVerbatim(sub, false)}`);
          }
          return;
        }
        if (sub.children.length === 0 || hasSignificantInlineOrMixedContent(sub.children)) {
          subLines.push(`${pad}${serializeXmlVerbatim(sub, false)}`);
          return;
        }
        subLines.push(`${pad}${sub.openRaw}`);
        for (const ch of sub.children) {
          if (ch.kind === "text" && !ch.raw.trim()) continue;
          emitSub(ch, subDepth + 1, false);
        }
        if (sub.closeRaw) subLines.push(`${pad}${sub.closeRaw}`);
      };
      emitSub(node, depth, false);
      return subLines.join(eol).trimStart();
    }
    const inner = node.children
      .map((child) => serializePreservedWithDefaultOverrides(child, depth + 1))
      .join("");
    return `${node.openRaw}${inner}${node.closeRaw ?? ""}`;
  };

  const emitNode = (node: XmlNode, depth: number, inheritedPreserve: boolean) => {
    const pad = unit.repeat(depth);
    if (node.kind === "text") {
      if (node.raw.trim()) {
        lines.push(`${pad}${node.raw.trim()}`);
      }
      return;
    }
    if (node.kind !== "element") {
      lines.push(`${pad}${node.raw}`);
      return;
    }
    const preserve =
      node.xmlSpace === "preserve"
        ? true
        : node.xmlSpace === "default"
          ? false
          : inheritedPreserve;
    if (preserve) {
      if (hasXmlSpaceDefaultDescendant(node)) {
        lines.push(`${pad}${serializePreservedWithDefaultOverrides(node, depth)}`);
      } else {
        lines.push(`${pad}${serializeXmlVerbatim(node, false)}`);
      }
      return;
    }
    if (node.children.length === 0 || hasSignificantInlineOrMixedContent(node.children)) {
      lines.push(`${pad}${serializeXmlVerbatim(node, false)}`);
      return;
    }
    lines.push(`${pad}${node.openRaw}`);
    for (const child of node.children) {
      if (child.kind === "text" && !child.raw.trim()) continue;
      emitNode(child, depth + 1, preserve);
    }
    if (node.closeRaw) {
      lines.push(`${pad}${node.closeRaw}`);
    }
  };

  for (const node of tree) {
    if (node.kind === "text" && !node.raw.trim()) continue;
    emitNode(node, 0, false);
  }
  return lines.join(eol);
}

export function minifyXmlText(text: string): string {
  const validation = validateXmlText(text);
  if (!validation.ok) {
    throw new Error(
      validation.line ? `Line ${validation.line}: ${validation.error}` : validation.error,
    );
  }
  const source = text.replace(/^\uFEFF/, "");
  const { tokens } = tokenizeXml(source);
  const tree = buildXmlTree(tokens);

  const emitMin = (node: XmlNode, inheritedPreserve: boolean): string => {
    if (node.kind === "comment") return inheritedPreserve ? node.raw : "";
    if (node.kind === "text") {
      return inheritedPreserve ? node.raw : node.raw.trim();
    }
    if (node.kind !== "element") return node.raw;
    const preserve =
      node.xmlSpace === "preserve"
        ? true
        : node.xmlSpace === "default"
          ? false
          : inheritedPreserve;
    if (preserve) {
      const inner = node.children.map((child) => emitMin(child, true)).join("");
      return `${node.openRaw}${inner}${node.closeRaw ?? ""}`;
    }
    if (hasSignificantInlineOrMixedContent(node.children)) {
      return serializeXmlVerbatim(node, true);
    }
    const inner = node.children
      .map((child) => {
        if (child.kind === "text" && !child.raw.trim()) return "";
        return emitMin(child, preserve);
      })
      .join("");
    return `${node.openRaw}${inner}${node.closeRaw ?? ""}`;
  };

  return tree
    .map((node) => {
      if (node.kind === "text" && !node.raw.trim()) return "";
      return emitMin(node, false);
    })
    .join("");
}

export type TomlValidationResult =
  | { ok: true; sectionCount: number; keyCount: number }
  | { ok: false; error: string; line?: number };

function stripTomlInlineComment(raw: string): string {
  let quote: '"' | "'" | null = null;
  let escaped = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (quote === '"') {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') quote = null;
    } else if (quote === "'") {
      if (ch === "'") quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "#") {
      return raw.slice(0, i).trim();
    }
  }
  return raw.trim();
}

function unescapeTomlBasicString(quoted: string): string | null {
  if (quoted.length < 2 || !quoted.startsWith('"') || !quoted.endsWith('"')) return null;
  let out = "";
  for (let i = 1; i < quoted.length - 1; i += 1) {
    const ch = quoted[i];
    const code = quoted.charCodeAt(i);
    if ((code >= 0x00 && code <= 0x08) || (code >= 0x0a && code <= 0x1f) || code === 0x7f) {
      return null;
    }
    if (ch !== "\\") {
      out += ch;
      continue;
    }
    i += 1;
    if (i >= quoted.length - 1) return null;
    const esc = quoted[i];
    if (esc === "b") out += "\b";
    else if (esc === "t") out += "\t";
    else if (esc === "n") out += "\n";
    else if (esc === "f") out += "\f";
    else if (esc === "r") out += "\r";
    else if (esc === '"') out += '"';
    else if (esc === "\\") out += "\\";
    else if (esc === "u") {
      const hex = quoted.slice(i + 1, i + 5);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) return null;
      const cp = Number.parseInt(hex, 16);
      if (cp >= 0xd800 && cp <= 0xdfff) return null;
      out += String.fromCodePoint(cp);
      i += 4;
    } else if (esc === "U") {
      const hex = quoted.slice(i + 1, i + 9);
      if (!/^[0-9a-fA-F]{8}$/.test(hex)) return null;
      const cp = Number.parseInt(hex, 16);
      if (cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return null;
      out += String.fromCodePoint(cp);
      i += 8;
    } else {
      return null;
    }
  }
  return out;
}

function parseTomlKeyPath(rawKey: string): string[] | null {
  const s = rawKey.trim();
  if (!s) return null;
  const segments: string[] = [];
  let i = 0;
  const len = s.length;

  while (i < len) {
    while (i < len && (s[i] === " " || s[i] === "\t")) i += 1;
    if (i >= len) return null;

    if (s[i] === '"') {
      let j = i + 1;
      let escaped = false;
      while (j < len) {
        const ch = s[j];
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') break;
        j += 1;
      }
      if (j >= len) return null;
      const quoted = s.slice(i, j + 1);
      const decoded = unescapeTomlBasicString(quoted);
      if (decoded === null) return null;
      segments.push(decoded);
      i = j + 1;
    } else if (s[i] === "'") {
      const close = s.indexOf("'", i + 1);
      if (close === -1) return null;
      segments.push(s.slice(i + 1, close));
      i = close + 1;
    } else {
      const start = i;
      while (i < len && /[A-Za-z0-9_-]/.test(s[i])) i += 1;
      if (i === start) return null;
      segments.push(s.slice(start, i));
    }

    while (i < len && (s[i] === " " || s[i] === "\t")) i += 1;
    if (i < len) {
      if (s[i] !== ".") return null;
      i += 1;
      while (i < len && (s[i] === " " || s[i] === "\t")) i += 1;
      if (i >= len) return null;
    }
  }
  return segments.length > 0 ? segments : null;
}

function splitTomlTopLevel(inner: string, sep: "," | "="): string[] {
  const parts: string[] = [];
  let start = 0;
  let quote: '"' | "'" | null = null;
  let escaped = false;
  let bracketDepth = 0;
  let braceDepth = 0;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (quote === '"') {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') quote = null;
      continue;
    }
    if (quote === "'") {
      if (ch === "'") quote = null;
      continue;
    }
    if (inner.startsWith('"""', i) || inner.startsWith("'''", i)) {
      const delim = inner.slice(i, i + 3);
      i += 3;
      let mlEsc = false;
      while (i < inner.length) {
        if (delim === '"""' && mlEsc) {
          mlEsc = false;
          i += 1;
          continue;
        }
        if (delim === '"""' && inner[i] === "\\") {
          mlEsc = true;
          i += 1;
          continue;
        }
        if (inner.startsWith(delim, i)) {
          let run = 3;
          while (inner[i + run] === delim[0]) run += 1;
          i += Math.min(run, 5) - 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === "#") {
      const nl = inner.indexOf("\n", i + 1);
      if (nl === -1) break;
      i = nl;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "[") {
      bracketDepth += 1;
    } else if (ch === "]") {
      bracketDepth -= 1;
    } else if (ch === "{") {
      braceDepth += 1;
    } else if (ch === "}") {
      braceDepth -= 1;
    } else if (ch === sep && bracketDepth === 0 && braceDepth === 0) {
      parts.push(inner.slice(start, i));
      start = i + 1;
      if (sep === "=") {
        parts.push(inner.slice(start));
        return parts;
      }
    }
  }
  parts.push(inner.slice(start));
  return parts;
}

function validateTomlInlineTablesInValue(expr: string): string | null {
  let quote: '"' | "'" | null = null;
  let escaped = false;
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (quote === '"') {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') quote = null;
      i += 1;
      continue;
    }
    if (quote === "'") {
      if (ch === "'") quote = null;
      i += 1;
      continue;
    }
    if (expr.startsWith('"""', i) || expr.startsWith("'''", i)) {
      const delim = expr.slice(i, i + 3);
      i += 3;
      let mlEsc = false;
      while (i < expr.length) {
        if (delim === '"""' && mlEsc) {
          mlEsc = false;
          i += 1;
          continue;
        }
        if (delim === '"""' && expr[i] === "\\") {
          mlEsc = true;
          i += 1;
          continue;
        }
        if (expr.startsWith(delim, i)) {
          let run = 3;
          while (expr[i + run] === delim[0]) run += 1;
          i += Math.min(run, 5);
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      i += 1;
      continue;
    }
    if (ch === "#") {
      const nl = expr.indexOf("\n", i + 1);
      if (nl === -1) break;
      i = nl + 1;
      continue;
    }
    if (ch === "{") {
      // Find matching '}'
      let depth = 1;
      let j = i + 1;
      let innerQ: '"' | "'" | null = null;
      let innerEsc = false;
      while (j < expr.length && depth > 0) {
        const c = expr[j];
        if (innerQ === '"') {
          if (innerEsc) innerEsc = false;
          else if (c === "\\") innerEsc = true;
          else if (c === '"') innerQ = null;
        } else if (innerQ === "'") {
          if (c === "'") innerQ = null;
        } else if (expr.startsWith('"""', j) || expr.startsWith("'''", j)) {
          const delim = expr.slice(j, j + 3);
          j += 3;
          let mlEsc = false;
          while (j < expr.length) {
            if (delim === '"""' && mlEsc) {
              mlEsc = false;
              j += 1;
              continue;
            }
            if (delim === '"""' && expr[j] === "\\") {
              mlEsc = true;
              j += 1;
              continue;
            }
            if (expr.startsWith(delim, j)) {
              let run = 3;
              while (expr[j + run] === delim[0]) run += 1;
              j += Math.min(run, 5);
              break;
            }
            j += 1;
          }
          continue;
        } else if (c === '"' || c === "'") {
          innerQ = c;
        } else if (c === "#") {
          const nl = expr.indexOf("\n", j + 1);
          if (nl === -1) {
            j = expr.length;
            break;
          }
          j = nl + 1;
          continue;
        } else if (c === "{") {
          depth += 1;
        } else if (c === "}") {
          depth -= 1;
        }
        j += 1;
      }
      if (depth !== 0) return "Unclosed inline table '{'";
      const rawBody = expr.slice(i + 1, j - 1);
      // Strip TOML `# ...` line comments outside quotes inside multiline inline tables
      // so comments after commas never bleed into the next entry key or split on commas.
      let strippedBody = "";
      let bq: '"' | "'" | null = null;
      let bEsc = false;
      for (let bi = 0; bi < rawBody.length; bi += 1) {
        const bc = rawBody[bi];
        if (bq === '"') {
          strippedBody += bc;
          if (bEsc) bEsc = false;
          else if (bc === "\\") bEsc = true;
          else if (bc === '"') bq = null;
          continue;
        }
        if (bq === "'") {
          strippedBody += bc;
          if (bc === "'") bq = null;
          continue;
        }
        if (rawBody.startsWith('"""', bi) || rawBody.startsWith("'''", bi)) {
          const delim = rawBody.slice(bi, bi + 3);
          const mlStart = bi;
          bi += 3;
          let mlEsc = false;
          while (bi < rawBody.length) {
            if (delim === '"""' && mlEsc) {
              mlEsc = false;
              bi += 1;
              continue;
            }
            if (delim === '"""' && rawBody[bi] === "\\") {
              mlEsc = true;
              bi += 1;
              continue;
            }
            if (rawBody.startsWith(delim, bi)) {
              let run = 3;
              while (rawBody[bi + run] === delim[0]) run += 1;
              bi += Math.min(run, 5) - 1;
              break;
            }
            bi += 1;
          }
          strippedBody += rawBody.slice(mlStart, bi + 1);
          continue;
        }
        if (bc === '"' || bc === "'") {
          bq = bc;
          strippedBody += bc;
          continue;
        }
        if (bc === "#") {
          const nl = rawBody.indexOf("\n", bi + 1);
          if (nl === -1) break;
          strippedBody += "\n";
          bi = nl;
          continue;
        }
        strippedBody += bc;
      }
      const body = strippedBody.trim();
      if (body) {
        const entries = splitTomlTopLevel(body, ",");
        interface TomlInlineNode {
          kind: "scalar" | "dotted-table";
          children?: Map<string, TomlInlineNode>;
        }
        const inlineRoot: TomlInlineNode = { kind: "dotted-table", children: new Map() };
        for (const entry of entries) {
          const item = entry.trim();
          if (!item) return "Unexpected empty entry or trailing comma in TOML inline table";
          const pair = splitTomlTopLevel(item, "=");
          if (pair.length < 2) {
            return `Expected key = value inside inline table near '${item.slice(0, 24)}'`;
          }
          const kPath = parseTomlKeyPath(pair[0]);
          if (!kPath) {
            return `Invalid key '${pair[0].trim()}' inside inline table`;
          }
          let curNode = inlineRoot;
          for (let segIdx = 0; segIdx < kPath.length - 1; segIdx += 1) {
            const seg = kPath[segIdx];
            const existing = curNode.children!.get(seg);
            if (!existing) {
              const created: TomlInlineNode = { kind: "dotted-table", children: new Map() };
              curNode.children!.set(seg, created);
              curNode = created;
            } else if (existing.kind === "dotted-table") {
              curNode = existing;
            } else {
              return `Cannot redefine scalar key '${kPath.slice(0, segIdx + 1).join(".")}' as table in inline table`;
            }
          }
          const leafSeg = kPath[kPath.length - 1];
          if (curNode.children!.has(leafSeg)) {
            return `Duplicate key '${kPath.join(".")}' in inline table`;
          }
          curNode.children!.set(leafSeg, { kind: "scalar" });
          const vStr = pair[1].trim();
          if (!vStr) return `Missing value for '${kPath.join(".")}' in inline table`;
          const nestedErr = validateTomlInlineTablesInValue(vStr);
          if (nestedErr) return nestedErr;
        }
      }
      i = j;
      continue;
    }
    i += 1;
  }
  return null;
}

export function validateTomlText(text: string): TomlValidationResult {
  const source = text.replace(/^\uFEFF/, "");
  const lines = source.split(/\r?\n/);
  let sectionCount = 0;
  let keyCount = 0;
  let currentSection = "";

  interface TomlNsNode {
    kind: "scalar" | "table" | "implicit-table" | "dotted-table" | "array-table";
    children?: Map<string, TomlNsNode>;
    elements?: TomlNsNode[];
  }
  const makeTableNode = (kind: "table" | "implicit-table" | "dotted-table"): TomlNsNode => ({
    kind,
    children: new Map(),
  });
  const rootTable: TomlNsNode = makeTableNode("table");
  let currentTableNode: TomlNsNode = rootTable;

  let multilineQuote: '"""' | "'''" | null = null;
  let multilineStartLine = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  let openContainerLine = 0;
  let pendingValueBuffer = "";

  const updateDelimiters = (segment: string, lineNo: number): string | null => {
    let quote: '"' | "'" | null = null;
    let escaped = false;
    let mlEscaped = false;
    for (let i = 0; i < segment.length; i += 1) {
      if (multilineQuote) {
        const qChar = multilineQuote[0];
        if (multilineQuote === '"""') {
          if (mlEscaped) {
            mlEscaped = false;
            continue;
          }
          if (segment[i] === "\\") {
            mlEscaped = true;
            continue;
          }
        }
        if (segment.startsWith(multilineQuote, i)) {
          let runLen = 3;
          while (segment[i + runLen] === qChar) {
            runLen += 1;
          }
          if (runLen > 5) {
            return `Too many consecutive quotes (${runLen}) in multiline string`;
          }
          multilineQuote = null;
          i += runLen - 1;
        }
        continue;
      }
      const ch = segment[i];
      if (quote === '"') {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') quote = null;
      } else if (quote === "'") {
        if (ch === "'") quote = null;
      } else {
        if (segment.startsWith('"""', i)) {
          multilineQuote = '"""';
          multilineStartLine = lineNo;
          mlEscaped = false;
          i += 2;
          continue;
        }
        if (segment.startsWith("'''", i)) {
          multilineQuote = "'''";
          multilineStartLine = lineNo;
          i += 2;
          continue;
        }
        if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === "#") {
          break;
        } else if (ch === "[") {
          if (bracketDepth === 0 && braceDepth === 0) openContainerLine = lineNo;
          bracketDepth += 1;
        } else if (ch === "]") {
          bracketDepth -= 1;
          if (bracketDepth < 0) return "Unexpected closing ']'";
        } else if (ch === "{") {
          if (bracketDepth === 0 && braceDepth === 0) openContainerLine = lineNo;
          braceDepth += 1;
        } else if (ch === "}") {
          braceDepth -= 1;
          if (braceDepth < 0) return "Unexpected closing '}'";
        }
      }
    }
    if (quote) return `Unclosed string literal (${quote})`;
    return null;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const lineNo = i + 1;
    const raw = lines[i];

    if (multilineQuote) {
      if (pendingValueBuffer) {
        pendingValueBuffer += `\n${raw}`;
      }
      const err = updateDelimiters(raw, lineNo);
      if (err) return { ok: false, error: err, line: lineNo };
      if (!multilineQuote && bracketDepth === 0 && braceDepth === 0 && pendingValueBuffer) {
        if (pendingValueBuffer.includes("{")) {
          const inlineErr = validateTomlInlineTablesInValue(pendingValueBuffer);
          if (inlineErr) return { ok: false, error: inlineErr, line: lineNo };
        }
        pendingValueBuffer = "";
      }
      continue;
    }

    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    if (bracketDepth > 0 || braceDepth > 0) {
      const err = updateDelimiters(trimmed, lineNo);
      if (err) return { ok: false, error: err, line: lineNo };
      pendingValueBuffer += `\n${raw}`;
      if (!multilineQuote && bracketDepth === 0 && braceDepth === 0) {
        if (pendingValueBuffer.includes("{")) {
          const inlineErr = validateTomlInlineTablesInValue(pendingValueBuffer);
          if (inlineErr) return { ok: false, error: inlineErr, line: lineNo };
        }
        pendingValueBuffer = "";
      }
      continue;
    }

    // Table header: [table] or [[array.of.tables]]
    if (trimmed.startsWith("[")) {
      const stripped = stripTomlInlineComment(trimmed);
      const isArrayTable = stripped.startsWith("[[") && stripped.endsWith("]]");
      const isTable = !isArrayTable && stripped.startsWith("[") && stripped.endsWith("]");
      if (!isArrayTable && !isTable) {
        return { ok: false, error: "Malformed TOML table header", line: lineNo };
      }
      const headerBody = stripped
        .slice(isArrayTable ? 2 : 1, isArrayTable ? -2 : -1)
        .trim();
      if (!headerBody) {
        return { ok: false, error: "Empty TOML table header", line: lineNo };
      }
      const headerSegments = parseTomlKeyPath(headerBody);
      if (!headerSegments) {
        return { ok: false, error: `Invalid TOML table header '${headerBody}'`, line: lineNo };
      }
      const displayHeader = headerSegments.join(".");
      let parentNode: TomlNsNode = rootTable;
      for (let segIdx = 0; segIdx < headerSegments.length - 1; segIdx += 1) {
        const seg = headerSegments[segIdx];
        const existing = parentNode.children!.get(seg);
        if (!existing) {
          const created = makeTableNode("implicit-table");
          parentNode.children!.set(seg, created);
          parentNode = created;
        } else if (existing.kind === "array-table") {
          parentNode = existing.elements![existing.elements!.length - 1];
        } else if (
          existing.kind === "table" ||
          existing.kind === "implicit-table" ||
          existing.kind === "dotted-table"
        ) {
          parentNode = existing;
        } else {
          return {
            ok: false,
            error: `Cannot define table under scalar key '${headerSegments.slice(0, segIdx + 1).join(".")}'`,
            line: lineNo,
          };
        }
      }
      const leafSeg = headerSegments[headerSegments.length - 1];
      const existingLeaf = parentNode.children!.get(leafSeg);
      if (isArrayTable) {
        if (!existingLeaf) {
          const elem = makeTableNode("table");
          parentNode.children!.set(leafSeg, { kind: "array-table", elements: [elem] });
          currentTableNode = elem;
        } else if (existingLeaf.kind === "array-table") {
          const elem = makeTableNode("table");
          existingLeaf.elements!.push(elem);
          currentTableNode = elem;
        } else {
          return {
            ok: false,
            error: `Cannot redefine table [${displayHeader}] as array of tables [[${displayHeader}]]`,
            line: lineNo,
          };
        }
        currentSection = `[[${displayHeader}]]#${lineNo}`;
      } else {
        if (!existingLeaf) {
          const created = makeTableNode("table");
          parentNode.children!.set(leafSeg, created);
          currentTableNode = created;
        } else if (existingLeaf.kind === "implicit-table") {
          existingLeaf.kind = "table";
          currentTableNode = existingLeaf;
        } else if (existingLeaf.kind === "dotted-table") {
          return {
            ok: false,
            error: `Cannot reopen dotted-key table [${displayHeader}]`,
            line: lineNo,
          };
        } else {
          return {
            ok: false,
            error: `Duplicate table header [${displayHeader}]`,
            line: lineNo,
          };
        }
        currentSection = displayHeader;
      }
      sectionCount += 1;
      continue;
    }

    // Key = Value
    let eqIdx = -1;
    let keyQuote: '"' | "'" | null = null;
    for (let k = 0; k < trimmed.length; k += 1) {
      const ch = trimmed[k];
      if (keyQuote) {
        if (ch === "\\" && keyQuote === '"') k += 1;
        else if (ch === keyQuote) keyQuote = null;
      } else if (ch === '"' || ch === "'") {
        keyQuote = ch;
      } else if (ch === "#") {
        break;
      } else if (ch === "=") {
        eqIdx = k;
        break;
      }
    }
    if (eqIdx <= 0) {
      return { ok: false, error: "Expected key = value assignment", line: lineNo };
    }
    const keyPart = trimmed.slice(0, eqIdx).trim();
    const valPart = trimmed.slice(eqIdx + 1).trim();
    if (!keyPart) {
      return { ok: false, error: "Missing key before '='", line: lineNo };
    }
    const keySegments = parseTomlKeyPath(keyPart);
    if (!keySegments) {
      return { ok: false, error: `Invalid TOML key '${keyPart}'`, line: lineNo };
    }
    if (!valPart || valPart.startsWith("#")) {
      return { ok: false, error: `Missing value for key '${keyPart}'`, line: lineNo };
    }
    let targetTable = currentTableNode;
    for (let segIdx = 0; segIdx < keySegments.length - 1; segIdx += 1) {
      const seg = keySegments[segIdx];
      const existing = targetTable.children!.get(seg);
      if (!existing) {
        const created = makeTableNode("dotted-table");
        targetTable.children!.set(seg, created);
        targetTable = created;
      } else if (existing.kind === "dotted-table") {
        targetTable = existing;
      } else if (existing.kind === "implicit-table") {
        // Per TOML 1.0, extending an implicit super-table via dotted keys seals it as a dotted-table so `[a.b]` cannot reopen it
        existing.kind = "dotted-table";
        targetTable = existing;
      } else {
        return {
          ok: false,
          error: `Cannot add dotted key under '${keySegments.slice(0, segIdx + 1).join(".")}' in ${currentSection || "root"}`,
          line: lineNo,
        };
      }
    }
    const leafKey = keySegments[keySegments.length - 1];
    if (targetTable.children!.has(leafKey)) {
      return {
        ok: false,
        error: `Duplicate key '${keySegments.join(".")}' in ${currentSection || "root"}`,
        line: lineNo,
      };
    }
    targetTable.children!.set(leafKey, { kind: "scalar" });
    keyCount += 1;

    const err = updateDelimiters(valPart, lineNo);
    if (err) return { ok: false, error: err, line: lineNo };

    if (bracketDepth > 0 || braceDepth > 0) {
      pendingValueBuffer = valPart;
    } else if (!multilineQuote && valPart.includes("{")) {
      const inlineErr = validateTomlInlineTablesInValue(valPart);
      if (inlineErr) return { ok: false, error: inlineErr, line: lineNo };
    }
  }

  if (multilineQuote) {
    return {
      ok: false,
      error: `Unclosed multiline string (${multilineQuote})`,
      line: multilineStartLine,
    };
  }
  if (bracketDepth > 0) {
    return { ok: false, error: "Unclosed array '['", line: openContainerLine };
  }
  if (braceDepth > 0) {
    return { ok: false, error: "Unclosed inline table '{'", line: openContainerLine };
  }
  return { ok: true, sectionCount, keyCount };
}
