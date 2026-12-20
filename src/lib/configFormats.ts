import { yamlToJson } from "./jsonConversions";

export type YamlValidationResult =
  | { ok: true; json: string }
  | { ok: false; error: string };

export function validateYamlText(text: string): YamlValidationResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return { ok: true, json: "null" };
  }
  try {
    const parsed = yamlToJson(text);
    const json = JSON.stringify(parsed, null, 2);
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
  line: number;
}

function lineNumberAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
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
      // DOCTYPE / ENTITY declaration (may contain nested [...] internal subset)
      let j = i + 2;
      let bracketDepth = 0;
      let quote: string | null = null;
      while (j < len) {
        const ch = input[j];
        if (quote) {
          if (ch === quote) quote = null;
        } else if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === "[") {
          bracketDepth += 1;
        } else if (ch === "]") {
          bracketDepth = Math.max(0, bracketDepth - 1);
        } else if (ch === ">" && bracketDepth === 0) {
          break;
        }
        j += 1;
      }
      if (j >= len) {
        return { tokens, error: { message: "Unclosed XML declaration (<! ... >)", line: startLine } };
      }
      tokens.push({ kind: "doctype", raw: input.slice(i, j + 1), line: startLine });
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
    const inner = raw.slice(1, -1).trim();
    if (!inner) {
      return { tokens, error: { message: "Empty XML tag <>", line: startLine } };
    }

    if (inner.startsWith("/")) {
      const name = inner.slice(1).trim();
      if (!/^[A-Za-z_][\w:.-]*$/.test(name)) {
        return { tokens, error: { message: `Invalid closing tag </${name}>`, line: startLine } };
      }
      tokens.push({ kind: "close", raw: `</${name}>`, tagName: name, line: startLine });
    } else {
      const selfClosing = inner.endsWith("/");
      const body = selfClosing ? inner.slice(0, -1).trim() : inner;
      const nameMatch = /^([A-Za-z_][\w:.-]*)/.exec(body);
      if (!nameMatch) {
        return { tokens, error: { message: `Invalid tag name in ${raw.slice(0, 24)}`, line: startLine } };
      }
      tokens.push({
        kind: selfClosing ? "self" : "open",
        raw,
        tagName: nameMatch[1],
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
  let rootTag = "";
  let elementCount = 0;

  for (const tok of tokens) {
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
  const unit = " ".repeat(Math.max(1, indentSize));

  const lines: string[] = [];
  let depth = 0;

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok.kind === "text") {
      const trimmed = tok.raw.trim();
      if (trimmed) {
        lines.push(`${unit.repeat(depth)}${trimmed}`);
      }
      continue;
    }

    if (tok.kind === "open") {
      // Keep leaf `<tag>inline text</tag>` or `<tag></tag>` compact on one line
      const next = tokens[i + 1];
      const after = tokens[i + 2];
      if (next && next.kind === "close" && next.tagName === tok.tagName) {
        lines.push(`${unit.repeat(depth)}${tok.raw}${next.raw}`);
        i += 1;
        continue;
      }
      if (
        next &&
        next.kind === "text" &&
        !next.raw.includes("\n") &&
        after &&
        after.kind === "close" &&
        after.tagName === tok.tagName
      ) {
        lines.push(`${unit.repeat(depth)}${tok.raw}${next.raw.trim()}${after.raw}`);
        i += 2;
        continue;
      }
      lines.push(`${unit.repeat(depth)}${tok.raw}`);
      depth += 1;
      continue;
    }

    if (tok.kind === "close") {
      depth = Math.max(0, depth - 1);
      lines.push(`${unit.repeat(depth)}${tok.raw}`);
      continue;
    }

    lines.push(`${unit.repeat(depth)}${tok.raw}`);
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
  const parts: string[] = [];
  for (const tok of tokens) {
    if (tok.kind === "comment") continue;
    if (tok.kind === "text") {
      const trimmed = tok.raw.trim();
      if (trimmed) parts.push(trimmed);
      continue;
    }
    parts.push(tok.raw);
  }
  return parts.join("");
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

export function validateTomlText(text: string): TomlValidationResult {
  const source = text.replace(/^\uFEFF/, "");
  const lines = source.split(/\r?\n/);
  let sectionCount = 0;
  let keyCount = 0;
  let currentSection = "";
  let seenKeysInSection = new Set<string>();
  let multilineQuote: '"""' | "'''" | null = null;
  let multilineStartLine = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  let openContainerLine = 0;

  const updateDelimiters = (segment: string, lineNo: number): string | null => {
    let quote: '"' | "'" | null = null;
    let escaped = false;
    for (let i = 0; i < segment.length; i += 1) {
      if (multilineQuote) {
        if (segment.startsWith(multilineQuote, i)) {
          multilineQuote = null;
          i += 2;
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
      const err = updateDelimiters(raw, lineNo);
      if (err) return { ok: false, error: err, line: lineNo };
      continue;
    }

    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    if (bracketDepth > 0 || braceDepth > 0) {
      const err = updateDelimiters(trimmed, lineNo);
      if (err) return { ok: false, error: err, line: lineNo };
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
      currentSection = isArrayTable ? `[[${headerBody}]]#${lineNo}` : headerBody;
      seenKeysInSection = new Set<string>();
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
    if (!valPart || valPart.startsWith("#")) {
      return { ok: false, error: `Missing value for key '${keyPart}'`, line: lineNo };
    }
    if (seenKeysInSection.has(keyPart)) {
      return {
        ok: false,
        error: `Duplicate key '${keyPart}' in ${currentSection || "root"}`,
        line: lineNo,
      };
    }
    seenKeysInSection.add(keyPart);
    keyCount += 1;

    const err = updateDelimiters(valPart, lineNo);
    if (err) return { ok: false, error: err, line: lineNo };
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
