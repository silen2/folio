export type LogSeverity = "error" | "warn" | "info" | "debug" | "other";

export interface LogDisplayItem {
  kind: "line" | "stack-group";
  lineNumber: number;
  endLineNumber?: number;
  text: string;
  severity: LogSeverity;
  isMatch: boolean;
  isContext: boolean;
  isStackFrame: boolean;
  collapsedLines?: Array<{ lineNumber: number; text: string }>;
}

export interface LogFilterOptions {
  query: string;
  excludeQuery?: string;
  regex?: boolean;
  caseSensitive?: boolean;
  levels: Set<LogSeverity>;
  contextLines?: number;
  collapseStacks?: boolean;
  maxItems?: number;
  /** When true (e.g. Tail -f mode), keep the newest `maxItems` instead of the oldest. */
  tailWindow?: boolean;
}

export interface LogAnalysisResult {
  items: LogDisplayItem[];
  totalLines: number;
  matchedCount: number;
  truncated: boolean;
  counts: Record<LogSeverity, number>;
  regexError?: string;
}

const ERROR_RE =
  /\b(FATAL|ERROR|SEVERE|CRITICAL|EXCEPTION|PANIC)\b|Caused by:|(?:^|[^\w$])(?:[A-Z][\w$]*)?(?:Exception|Error):/;
const STRUCTURED_ERROR_RE =
  /(?:"(?:level|severity|lvl)"\s*:\s*"(?:fatal|error|err|crit(?:ical)?|severe|panic)"|\b(?:level|severity|lvl)=(?:fatal|error|err|crit(?:ical)?|severe|panic)\b|\[(?:fatal|error|err|crit|alert|emerg)\])/i;
const WARN_RE = /\b(WARN|WARNING)\b/;
const STRUCTURED_WARN_RE =
  /(?:"(?:level|severity|lvl)"\s*:\s*"(?:warn(?:ing)?)"|\b(?:level|severity|lvl)=(?:warn(?:ing)?)\b|\[(?:warn|warning)\])/i;
const INFO_RE = /\b(INFO|NOTICE)\b/;
const STRUCTURED_INFO_RE =
  /(?:"(?:level|severity|lvl)"\s*:\s*"(?:info|notice)"|\b(?:level|severity|lvl)=(?:info|notice)\b|\[(?:info|notice)\])/i;
const DEBUG_RE = /\b(DEBUG|TRACE|FINE|FINER|FINEST|VERBOSE)\b/;
const STRUCTURED_DEBUG_RE =
  /(?:"(?:level|severity|lvl)"\s*:\s*"(?:debug|trace|verbose)"|\b(?:level|severity|lvl)=(?:debug|trace|verbose)\b|\[(?:debug|trace|verbose)\])/i;
const STACK_FRAME_RE = /^\s+(?:at\s+\S+|\.{3}\s+\d+\s+more\b)/;

export function classifyLogLine(line: string): {
  severity: LogSeverity;
  isStackFrame: boolean;
} {
  if (STACK_FRAME_RE.test(line)) {
    return { severity: "error", isStackFrame: true };
  }
  // Honor explicit structured log levels (`"level":"info"`, `[INFO]`, `level=debug`) before
  // unstructured body keywords so `{"level":"info","msg":"Cleared ERROR counter"}` stays INFO.
  if (STRUCTURED_ERROR_RE.test(line)) {
    return { severity: "error", isStackFrame: false };
  }
  if (STRUCTURED_WARN_RE.test(line)) {
    return { severity: "warn", isStackFrame: false };
  }
  if (STRUCTURED_INFO_RE.test(line)) {
    return { severity: "info", isStackFrame: false };
  }
  if (STRUCTURED_DEBUG_RE.test(line)) {
    return { severity: "debug", isStackFrame: false };
  }
  if (ERROR_RE.test(line)) {
    return { severity: "error", isStackFrame: false };
  }
  if (WARN_RE.test(line)) {
    return { severity: "warn", isStackFrame: false };
  }
  if (INFO_RE.test(line)) {
    return { severity: "info", isStackFrame: false };
  }
  if (DEBUG_RE.test(line)) {
    return { severity: "debug", isStackFrame: false };
  }
  return { severity: "other", isStackFrame: false };
}

function compileOptionalPattern(
  raw: string | undefined,
  regex: boolean,
  caseSensitive: boolean,
): { re: RegExp | null; error?: string } {
  const trimmed = raw ?? "";
  if (!trimmed) return { re: null };
  const flags = caseSensitive ? "" : "i";
  try {
    const source = regex ? trimmed : trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return { re: new RegExp(source, flags) };
  } catch (err) {
    return {
      re: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function analyzeLogLines(
  text: string,
  options: LogFilterOptions,
): LogAnalysisResult {
  const rawLines = text ? text.replace(/\r\n/g, "\n").split("\n") : [];
  const counts: Record<LogSeverity, number> = {
    error: 0,
    warn: 0,
    info: 0,
    debug: 0,
    other: 0,
  };

  const include = compileOptionalPattern(
    options.query,
    Boolean(options.regex),
    Boolean(options.caseSensitive),
  );
  if (include.error) {
    return {
      items: [],
      totalLines: rawLines.length,
      matchedCount: 0,
      truncated: false,
      counts,
      regexError: include.error,
    };
  }

  const exclude = compileOptionalPattern(
    options.excludeQuery,
    Boolean(options.regex),
    Boolean(options.caseSensitive),
  );
  if (exclude.error) {
    return {
      items: [],
      totalLines: rawLines.length,
      matchedCount: 0,
      truncated: false,
      counts,
      regexError: exclude.error,
    };
  }

  const classified = rawLines.map((line) => classifyLogLine(line));
  for (const info of classified) {
    if (!info.isStackFrame) {
      counts[info.severity] += 1;
    }
  }

  const allLevelsSelected = options.levels.size === 0 || options.levels.size >= 5;
  const hasFilter = Boolean(include.re || exclude.re || !allLevelsSelected);
  const directMatches = new Uint8Array(rawLines.length);
  let matchedCount = 0;

  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i];
    const info = classified[i];
    const levelOk = allLevelsSelected || options.levels.has(info.severity);
    if (!levelOk) continue;
    if (include.re && !include.re.test(line)) continue;
    if (exclude.re && exclude.re.test(line)) continue;
    directMatches[i] = 1;
    matchedCount += 1;
  }

  const ctx = hasFilter ? Math.max(0, Math.min(10, options.contextLines ?? 0)) : 0;
  const visible = new Uint8Array(rawLines.length);
  for (let i = 0; i < rawLines.length; i += 1) {
    if (!directMatches[i]) continue;
    const from = Math.max(0, i - ctx);
    const to = Math.min(rawLines.length - 1, i + ctx);
    for (let j = from; j <= to; j += 1) {
      visible[j] = 1;
    }
  }

  const maxItems = options.maxItems ?? 2500;
  const keepTail = Boolean(options.tailWindow);
  const items: LogDisplayItem[] = [];
  let truncated = false;
  let startIndex = 0;

  // In Tail -f mode, scan backwards to find the exact starting line for the last `maxItems`
  // display items so we avoid allocating O(N) LogDisplayItem objects for older log history.
  if (keepTail) {
    let tailItemCount = 0;
    let idx = rawLines.length - 1;
    let lastWindowStart = rawLines.length;
    while (idx >= 0) {
      if (!visible[idx]) {
        idx -= 1;
        continue;
      }
      if (tailItemCount >= maxItems) {
        truncated = true;
        break;
      }
      if (options.collapseStacks && classified[idx].isStackFrame) {
        let groupStart = idx;
        while (groupStart > 0 && visible[groupStart - 1] && classified[groupStart - 1].isStackFrame) {
          groupStart -= 1;
        }
        lastWindowStart = groupStart;
        tailItemCount += 1;
        idx = groupStart - 1;
        continue;
      }
      lastWindowStart = idx;
      tailItemCount += 1;
      idx -= 1;
    }
    startIndex = lastWindowStart;
  }

  let i = startIndex;

  while (i < rawLines.length) {
    if (!visible[i]) {
      i += 1;
      continue;
    }
    if (!keepTail && items.length >= maxItems) {
      truncated = true;
      break;
    }

    if (options.collapseStacks && classified[i].isStackFrame) {
      const start = i;
      const collapsedLines: Array<{ lineNumber: number; text: string }> = [];
      while (i < rawLines.length && visible[i] && classified[i].isStackFrame) {
        collapsedLines.push({ lineNumber: i + 1, text: rawLines[i] });
        i += 1;
      }
      if (collapsedLines.length >= 2) {
        let groupHasMatch = false;
        for (let k = start; k < i; k += 1) {
          if (directMatches[k]) {
            groupHasMatch = true;
            break;
          }
        }
        items.push({
          kind: "stack-group",
          lineNumber: start + 1,
          endLineNumber: i,
          text: collapsedLines[0].text.trim(),
          severity: "error",
          isMatch: groupHasMatch,
          isContext: !groupHasMatch,
          isStackFrame: true,
          collapsedLines,
        });
        continue;
      }
      // Single stack frame: render normally
      i = start;
    }

    items.push({
      kind: "line",
      lineNumber: i + 1,
      text: rawLines[i],
      severity: classified[i].severity,
      isMatch: Boolean(directMatches[i]),
      isContext: hasFilter && !directMatches[i],
      isStackFrame: classified[i].isStackFrame,
    });
    i += 1;
  }

  return {
    items,
    totalLines: rawLines.length,
    matchedCount,
    truncated,
    counts,
  };
}

export interface PlainTextChapter {
  id: string;
  title: string;
  line: number;
  level: number;
}

export interface PlainTextBlock {
  kind: "heading" | "paragraph";
  id?: string;
  line: number;
  text: string;
  level?: number;
}

const CHAPTER_PATTERNS: Array<{ re: RegExp; level: number }> = [
  { re: /^第[零一二三四五六七八九十百千万两0-9]+[卷部篇]/, level: 1 },
  { re: /^第[零一二三四五六七八九十百千万两0-9]+[章节回讲集幕]/, level: 2 },
  { re: /^(?:Part|Book|Volume)\s+[0-9IVX]+(?:\b|[:.\-\s])/i, level: 1 },
  { re: /^(?:Chapter|Section|Episode)\s+[0-9IVX]+(?:\b|[:.\-\s])/i, level: 2 },
  { re: /^[一二三四五六七八九十]+、\S+/, level: 2 },
  { re: /^【[^】]{2,40}】$/, level: 2 },
  { re: /^#{1,3}\s+\S+/, level: 2 },
];

export function matchPlainTextHeading(line: string): number | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 72) return null;
  if (/[。！？；.?!;]$/.test(trimmed) && trimmed.length > 26) return null;
  for (const { re, level } of CHAPTER_PATTERNS) {
    if (re.test(trimmed)) return level;
  }
  return null;
}

export function parsePlainTextReaderDocument(text: string): {
  chapters: PlainTextChapter[];
  blocks: PlainTextBlock[];
} {
  const lines = text ? text.replace(/\r\n/g, "\n").split("\n") : [];
  const chapters: PlainTextChapter[] = [];
  const blocks: PlainTextBlock[] = [];
  let paraBuffer: string[] = [];
  let paraStartLine = 1;

  const flushParagraph = () => {
    if (paraBuffer.length === 0) return;
    blocks.push({
      kind: "paragraph",
      line: paraStartLine,
      text: paraBuffer.join("\n"),
    });
    paraBuffer = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed) {
      flushParagraph();
      continue;
    }
    const level = matchPlainTextHeading(trimmed);
    if (level !== null) {
      flushParagraph();
      const id = `txt-ch-${i + 1}`;
      const cleanTitle = trimmed.replace(/^#{1,3}\s+/, "");
      chapters.push({ id, title: cleanTitle, line: i + 1, level });
      blocks.push({ kind: "heading", id, line: i + 1, text: cleanTitle, level });
      continue;
    }
    if (paraBuffer.length === 0) {
      paraStartLine = i + 1;
    }
    paraBuffer.push(raw);
  }
  flushParagraph();

  return { chapters, blocks };
}

export function decodeUnicodeEscapes(value: string): string {
  return value.replace(/(\\*)(?:\\u([0-9a-fA-F]{4}))/g, (whole, slashes: string, hex: string) => {
    // Only decode when preceded by an even number of extra backslashes (so `\\u4e2d` stays escaped)
    if (slashes.length % 2 === 1) return whole;
    return `${slashes}${String.fromCharCode(Number.parseInt(hex, 16))}`;
  });
}

export function encodeUnicodeEscapes(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code > 0x7f) {
      out += `\\u${code.toString(16).padStart(4, "0")}`;
    } else {
      out += value[i];
    }
  }
  return out;
}

function hasUnescapedUnicodeEscape(value: string): boolean {
  const re = /(\\*)(?:\\u[0-9a-fA-F]{4})/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value)) !== null) {
    if (m[1].length % 2 === 0) return true;
  }
  return false;
}

interface ParsedConfigValueMeta {
  value: string;
  decodedValue: string;
  hasUnicodeEscape: boolean;
  hasControlEscape?: boolean;
  quote?: '"' | "'" | '"""' | "'''";
  inlineComment: string;
}

function parseDoubleQuotedInner(inner: string): {
  value: string;
  decodedValue: string;
  hasUnicodeEscape: boolean;
  hasControlEscape: boolean;
} {
  // First pass: detect whether the string uses genuine control/unicode escapes vs raw unescaped Windows backslashes (e.g. `C:\Users\qa\file.txt`)
  let hasUnicode = false;
  let hasControlEscape = false;
  let hasRawUnescapedBackslash = false;
  for (let i = 0; i < inner.length; i += 1) {
    if (inner[i] === "\\" && i + 1 < inner.length) {
      const next = inner[i + 1];
      if (next === "\\" || next === '"') {
        i += 1;
      } else if (next === "n" || next === "r" || next === "t" || next === "b" || next === "f") {
        hasControlEscape = true;
        i += 1;
      } else if (next === "u" && /^[0-9a-fA-F]{4}/.test(inner.slice(i + 2, i + 6))) {
        hasUnicode = true;
        i += 5;
      } else {
        hasRawUnescapedBackslash = true;
      }
    }
  }
  // If unrecognized raw backslashes (e.g. `\U`, `\d`, `\q` in Windows paths) are present,
  // treat `\f` etc. as raw literal path segments rather than control escapes.
  if (hasRawUnescapedBackslash) {
    hasControlEscape = false;
  }

  let rawOut = "";
  let decodedOut = "";
  const keepDoubledSlashBeforeEsc = hasControlEscape || hasUnicode;
  for (let i = 0; i < inner.length; i += 1) {
    if (inner[i] === "\\" && i + 1 < inner.length) {
      const next = inner[i + 1];
      if (next === "\\") {
        // When the string also contains active `\n`/`\uXXXX` escapes, keep `\\` intact in `rawOut`
        // before `[nrtbfu\\]` so `\\new` or `\\u0041` stays distinct on round-trip. In `decodedOut`
        // (where `\uXXXX` is already decoded), only keep `\\` doubled before control escapes when
        // `hasControlEscape` is active, so semantic diffs never vary with `\uXXXX` coexistence.
        const afterSlash = inner[i + 2];
        const keepInRaw =
          keepDoubledSlashBeforeEsc &&
          afterSlash !== undefined &&
          (/[nrtbf\\]/.test(afterSlash) ||
            (afterSlash === "u" && /^[0-9a-fA-F]{4}/.test(inner.slice(i + 3, i + 7))));
        const keepInDecoded =
          hasControlEscape && afterSlash !== undefined && /[nrtbf\\]/.test(afterSlash);
        rawOut += keepInRaw ? "\\\\" : "\\";
        decodedOut += keepInDecoded ? "\\\\" : "\\";
        i += 1;
        continue;
      }
      if (next === '"') {
        rawOut += '"';
        decodedOut += '"';
        i += 1;
        continue;
      }
      if (
        hasControlEscape &&
        (next === "n" || next === "r" || next === "t" || next === "b" || next === "f")
      ) {
        rawOut += `\\${next}`;
        decodedOut += `\\${next}`;
        i += 1;
        continue;
      }
      if (next === "u" && /^[0-9a-fA-F]{4}/.test(inner.slice(i + 2, i + 6))) {
        const seq = inner.slice(i, i + 6);
        const hex = inner.slice(i + 2, i + 6);
        rawOut += seq;
        decodedOut += String.fromCharCode(Number.parseInt(hex, 16));
        i += 5;
        continue;
      }
    }
    rawOut += inner[i];
    decodedOut += inner[i];
  }
  return {
    value: rawOut,
    decodedValue: decodedOut,
    hasUnicodeEscape: hasUnicode,
    hasControlEscape,
  };
}

function parseConfigValueMeta(raw: string): ParsedConfigValueMeta {
  const trimmedStart = raw.trimStart();
  if (!trimmedStart) {
    return { value: "", decodedValue: "", hasUnicodeEscape: false, inlineComment: "" };
  }

  // Quoted value: strip outer quotes ONLY if the closing quote wraps the entire value (followed only by optional inline comment)
  if (trimmedStart[0] === '"' || trimmedStart[0] === "'") {
    const q = trimmedStart[0] as '"' | "'";
    let escaped = false;
    let closeIdx = -1;
    for (let i = 1; i < trimmedStart.length; i += 1) {
      const ch = trimmedStart[i];
      if (escaped) {
        escaped = false;
      } else if (q === '"' && ch === "\\") {
        escaped = true;
      } else if (ch === q) {
        closeIdx = i;
        break;
      }
    }
    if (closeIdx > 0) {
      const trailing = trimmedStart.slice(closeIdx + 1);
      // Only treat `#` or `;` after a closing quote as an inline comment when preceded by whitespace
      if (trailing.trim().length === 0 || /^\s+[#;]/.test(trailing)) {
        const inner = trimmedStart.slice(1, closeIdx);
        const inlineComment = /^\s+[#;]/.test(trailing) ? trailing : "";
        if (q === '"') {
          const parsed = parseDoubleQuotedInner(inner);
          return {
            value: parsed.value,
            decodedValue: parsed.decodedValue,
            hasUnicodeEscape: parsed.hasUnicodeEscape,
            hasControlEscape: parsed.hasControlEscape || undefined,
            quote: q,
            inlineComment,
          };
        }
        // Single-quoted literal strings (TOML/shell) do NOT expand `\uXXXX` escapes
        return {
          value: inner,
          decodedValue: inner,
          hasUnicodeEscape: false,
          quote: q,
          inlineComment,
        };
      }
    }
  }

  // Strip unquoted inline comment preceded by whitespace (e.g. `127.0.0.1 # local`), keeping `#` inside quotes or URLs/colors
  let quote: string | null = null;
  let escaped = false;
  for (let i = 0; i < trimmedStart.length; i += 1) {
    const ch = trimmedStart[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (quote === '"' && ch === "\\") escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if ((ch === '"' || ch === "'") && (i === 0 || !/\w/.test(trimmedStart[i - 1]))) {
      quote = ch;
    } else if ((ch === "#" || ch === ";") && i > 0 && /\s/.test(trimmedStart[i - 1])) {
      let commentStart = i;
      while (commentStart > 0 && /\s/.test(trimmedStart[commentStart - 1])) {
        commentStart -= 1;
      }
      const val = trimmedStart.slice(0, commentStart);
      const hasUnicode = hasUnescapedUnicodeEscape(val);
      return {
        value: val,
        decodedValue: hasUnicode ? decodeUnicodeEscapes(val) : val,
        hasUnicodeEscape: hasUnicode,
        inlineComment: trimmedStart.slice(commentStart),
      };
    }
  }
  const val = trimmedStart.trimEnd();
  const hasUnicode = hasUnescapedUnicodeEscape(val);
  return {
    value: val,
    decodedValue: hasUnicode ? decodeUnicodeEscapes(val) : val,
    hasUnicodeEscape: hasUnicode,
    inlineComment: "",
  };
}

function findKvSeparator(text: string): number {
  let eqIdx = -1;
  let colonIdx = -1;
  let quote: '"' | "'" | null = null;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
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
    if ((ch === '"' || ch === "'") && (i === 0 || /[\s.]/.test(text[i - 1]))) {
      quote = ch;
      continue;
    }
    // Java `.properties` escaped separators or whitespace inside keys (e.g. `http\://example.com = My Site`)
    if (ch === "\\" && i + 1 < text.length && /[=:\\\s]/.test(text[i + 1])) {
      i += 1;
      continue;
    }
    if (ch === "=" && eqIdx < 0) {
      eqIdx = i;
      if (colonIdx >= 0) break;
    } else if (ch === ":" && colonIdx < 0) {
      colonIdx = i;
      if (eqIdx >= 0) break;
    }
  }

  let sepIdx = eqIdx;
  const isWindowsDrivePrefix = colonIdx === 1 && /^[A-Za-z]:[\\/]/.test(text);
  const beforeColon = colonIdx > 0 ? text.slice(0, colonIdx).trimEnd() : "";
  const validColonSep =
    colonIdx > 0 &&
    !isWindowsDrivePrefix &&
    !(/[\s]/.test(beforeColon) && !/^["']/.test(beforeColon.trim())) &&
    !text.slice(colonIdx).startsWith("://");
  const beforeEqTrimmed = eqIdx >= 0 ? text.slice(0, eqIdx).trimEnd() : "";
  const betweenColonAndEq =
    eqIdx >= 0 && colonIdx >= 0 && colonIdx < eqIdx ? text.slice(colonIdx + 1, eqIdx) : "";
  const preferColonOverEq =
    eqIdx >= 0 &&
    colonIdx >= 0 &&
    colonIdx < eqIdx &&
    ((/\s/.test(beforeEqTrimmed) && !/^["']/.test(beforeEqTrimmed)) ||
      /:\/\/|[/?&]/.test(betweenColonAndEq) ||
      /^=+(?:\s+[#;].*)?$/.test(text.slice(eqIdx).trim()));
  if (validColonSep && (eqIdx < 0 || preferColonOverEq)) {
    sepIdx = colonIdx;
  }
  return sepIdx;
}

function scanTomlMultilineDelimiterEnd(
  line: string,
  delim: '"""' | "'''",
  startPos: number,
): number {
  let escaped = false;
  for (let i = startPos; i < line.length; i += 1) {
    if (delim === '"""') {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (line[i] === "\\") {
        escaped = true;
        continue;
      }
    }
    if (line.startsWith(delim, i)) {
      let run = 3;
      while (line[i + run] === delim[0]) run += 1;
      return i + Math.min(run, 5);
    }
  }
  return -1;
}

function advanceTomlContainerDepth(
  line: string,
  state: { mlQuote: '"""' | "'''" | null },
): number {
  let delta = 0;
  let quote: '"' | "'" | null = null;
  let escaped = false;
  let mlEscaped = false;
  for (let i = 0; i < line.length; i += 1) {
    if (state.mlQuote) {
      if (state.mlQuote === '"""') {
        if (mlEscaped) {
          mlEscaped = false;
          continue;
        }
        if (line[i] === "\\") {
          mlEscaped = true;
          continue;
        }
      }
      if (line.startsWith(state.mlQuote, i)) {
        const qChar = state.mlQuote[0];
        let run = 3;
        while (line[i + run] === qChar) run += 1;
        state.mlQuote = null;
        i += Math.min(run, 5) - 1;
      }
      continue;
    }
    const ch = line[i];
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
    if (line.startsWith('"""', i)) {
      state.mlQuote = '"""';
      mlEscaped = false;
      i += 2;
      continue;
    }
    if (line.startsWith("'''", i)) {
      state.mlQuote = "'''";
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "#") {
      break;
    } else if (ch === "[" || ch === "{") {
      delta += 1;
    } else if (ch === "]" || ch === "}") {
      delta -= 1;
    }
  }
  return delta;
}

export interface KvConfigEntry {
  line: number;
  endLine: number;
  section: string;
  key: string;
  rawValue: string;
  decodedValue: string;
  hasUnicodeEscape: boolean;
  hasControlEscape?: boolean;
  rawQuote?: '"' | "'" | '"""' | "'''";
  inlineComment?: string;
  multiline?: boolean;
}

export interface KvConfigSection {
  name: string;
  entries: KvConfigEntry[];
}

export function parseKeyValueConfig(text: string): KvConfigSection[] {
  const lines = text ? text.replace(/\r\n/g, "\n").split("\n") : [];
  const sections: KvConfigSection[] = [];
  const arrayTableCounts = new Map<string, number>();
  let current: KvConfigSection = { name: "", entries: [] };

  const pushCurrentIfNonEmpty = () => {
    if (current.entries.length > 0 || current.name) {
      sections.push(current);
    }
  };

  const hasOddTrailingBackslashes = (s: string): boolean => {
    let count = 0;
    for (let k = s.length - 1; k >= 0 && s[k] === "\\"; k -= 1) {
      count += 1;
    }
    return count % 2 === 1;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const startLineNum = i + 1;
    let rawLogical = lines[i].trimStart();
    if (
      !rawLogical.trim() ||
      rawLogical.startsWith("#") ||
      rawLogical.startsWith(";") ||
      rawLogical.startsWith("!")
    ) {
      continue;
    }

    const arrayTableMatch = /^\[\[([^\]\r\n]+)\]\](?:\s*(?:[#;].*)?)?$/.exec(rawLogical.trim());
    if (arrayTableMatch) {
      pushCurrentIfNonEmpty();
      const base = `[[${arrayTableMatch[1].trim()}]]`;
      const count = (arrayTableCounts.get(base) ?? 0) + 1;
      arrayTableCounts.set(base, count);
      current = { name: count === 1 ? base : `${base} #${count}`, entries: [] };
      continue;
    }

    const sectionMatch = /^\[([^\]\r\n]+)\](?:\s*(?:[#;].*)?)?$/.exec(rawLogical.trim());
    if (sectionMatch) {
      pushCurrentIfNonEmpty();
      current = { name: sectionMatch[1].trim(), entries: [] };
      continue;
    }

    // Detect TOML multiline triple-quoted strings or multiline arrays/inline tables before `.properties` continuations
    const firstTrimmed = rawLogical.trim();
    const firstUnexported = firstTrimmed.replace(/^export\s+(?=[A-Za-z_])/, "");
    const firstSep = findKvSeparator(firstUnexported);
    if (firstSep > 0) {
      const key = firstUnexported.slice(0, firstSep).trim();
      const rhsRaw = firstUnexported.slice(firstSep + 1).trimStart();
      if (rhsRaw.startsWith('"""') || rhsRaw.startsWith("'''")) {
        const delim = rhsRaw.slice(0, 3) as '"""' | "'''";
        const closeOnFirst = scanTomlMultilineDelimiterEnd(rhsRaw, delim, 3);
        if (closeOnFirst === -1) {
          const collected = [rhsRaw.slice(3)];
          let trailingAfterClose = "";
          while (i + 1 < lines.length) {
            i += 1;
            const nextLine = lines[i];
            const closeIdx = scanTomlMultilineDelimiterEnd(nextLine, delim, 0);
            if (closeIdx !== -1) {
              collected.push(nextLine.slice(0, Math.max(0, closeIdx - 3)));
              trailingAfterClose = nextLine.slice(closeIdx);
              break;
            }
            collected.push(nextLine);
          }
          const inlineComment = /^\s+[#;]/.test(trailingAfterClose) ? trailingAfterClose : "";
          const rawValue = collected.join("\n").replace(/^\n/, "");
          const hasUnicode = delim === '"""' && hasUnescapedUnicodeEscape(rawValue);
          current.entries.push({
            line: startLineNum,
            endLine: i + 1,
            section: current.name,
            key,
            rawValue,
            decodedValue: hasUnicode ? decodeUnicodeEscapes(rawValue) : rawValue,
            hasUnicodeEscape: hasUnicode,
            rawQuote: delim,
            inlineComment: inlineComment || undefined,
            multiline: true,
          });
          continue;
        }
        const rawInner = rhsRaw.slice(3, Math.max(3, closeOnFirst - 3));
        const trailing = rhsRaw.slice(closeOnFirst);
        if (trailing.trim().length === 0 || /^\s+[#;]/.test(trailing)) {
          const inlineComment = /^\s+[#;]/.test(trailing) ? trailing : "";
          if (delim === '"""') {
            const parsed = parseDoubleQuotedInner(rawInner);
            current.entries.push({
              line: startLineNum,
              endLine: startLineNum,
              section: current.name,
              key,
              rawValue: parsed.value,
              decodedValue: parsed.decodedValue,
              hasUnicodeEscape: parsed.hasUnicodeEscape,
              hasControlEscape: parsed.hasControlEscape || undefined,
              rawQuote: '"""',
              inlineComment: inlineComment || undefined,
            });
          } else {
            current.entries.push({
              line: startLineNum,
              endLine: startLineNum,
              section: current.name,
              key,
              rawValue: rawInner,
              decodedValue: rawInner,
              hasUnicodeEscape: false,
              rawQuote: "'''",
              inlineComment: inlineComment || undefined,
            });
          }
          continue;
        }
      } else if (rhsRaw.startsWith("[") || rhsRaw.startsWith("{")) {
        const stripTomlCommentForContainerLine = (
          line: string,
          initialMlQuote: '"""' | "'''" | null,
        ): string => {
          let mlQuote = initialMlQuote;
          let singleQ: '"' | "'" | null = null;
          let esc = false;
          for (let j = 0; j < line.length; j += 1) {
            if (mlQuote) {
              if (mlQuote === '"""' && esc) {
                esc = false;
                continue;
              }
              if (mlQuote === '"""' && line[j] === "\\") {
                esc = true;
                continue;
              }
              if (line.startsWith(mlQuote, j)) {
                let run = 3;
                while (line[j + run] === mlQuote[0]) run += 1;
                j += Math.min(run, 5) - 1;
                mlQuote = null;
              }
              continue;
            }
            const ch = line[j];
            if (singleQ === '"') {
              if (esc) esc = false;
              else if (ch === "\\") esc = true;
              else if (ch === '"') singleQ = null;
              continue;
            }
            if (singleQ === "'") {
              if (ch === "'") singleQ = null;
              continue;
            }
            if (line.startsWith('"""', j) || line.startsWith("'''", j)) {
              mlQuote = line.slice(j, j + 3) as '"""' | "'''";
              j += 2;
              continue;
            }
            if (ch === '"' || ch === "'") {
              singleQ = ch;
              continue;
            }
            if (ch === "#") {
              return line.slice(0, j).trim();
            }
          }
          return line.trim();
        };
        const containerState: { mlQuote: '"""' | "'''" | null } = { mlQuote: null };
        const firstClean = stripTomlCommentForContainerLine(rhsRaw, containerState.mlQuote);
        let depth = advanceTomlContainerDepth(rhsRaw, containerState);
        if (depth > 0 || containerState.mlQuote !== null) {
          const collected = firstClean ? [firstClean] : [];
          while ((depth > 0 || containerState.mlQuote !== null) && i + 1 < lines.length) {
            i += 1;
            const nextLine = lines[i];
            const cleanNext = stripTomlCommentForContainerLine(nextLine, containerState.mlQuote);
            if (cleanNext) collected.push(cleanNext);
            depth += advanceTomlContainerDepth(nextLine, containerState);
          }
          const rawValue = collected.join(" ");
          const hasUnicode = hasUnescapedUnicodeEscape(rawValue);
          current.entries.push({
            line: startLineNum,
            endLine: i + 1,
            section: current.name,
            key,
            rawValue,
            decodedValue: hasUnicode ? decodeUnicodeEscapes(rawValue) : rawValue,
            hasUnicodeEscape: hasUnicode,
            multiline: true,
          });
          continue;
        }
      }
    }

    // Java `.properties` backslash line continuations: strip trailing odd `\` and join next line,
    // EXCEPT when the line ends with a Windows drive/UNC path (`C:\Users\`) followed by a fresh
    // `[section]` or unindented `KEY=value` assignment (common in `.env` / `.ini`).
    while (hasOddTrailingBackslashes(rawLogical) && i + 1 < lines.length) {
      const nextRawLine = lines[i + 1];
      const looksLikeWindowsPath =
        /(?:^|[=:\s"'])(?:[A-Za-z]:\\|\\\\[^\\/\s]+\\)(?:[^\r\n]*\\)?$/.test(rawLogical);
      const nextLooksLikeBoundary =
        nextRawLine.trim() === "" ||
        /^\s*[#;]/.test(nextRawLine) ||
        (!/^[ \t]/.test(nextRawLine) &&
          (/^\s*\[/.test(nextRawLine) ||
            /^(?:export\s+)?[A-Za-z_][A-Za-z0-9_.-]*\s*=/.test(nextRawLine)));
      if (looksLikeWindowsPath && nextLooksLikeBoundary) {
        break;
      }
      rawLogical = rawLogical.slice(0, -1) + nextRawLine.trimStart();
      i += 1;
    }
    const endLineNum = i + 1;

    const trimmed = rawLogical.trim();
    const unexported = trimmed.replace(/^export\s+(?=[A-Za-z_])/, "");
    const sepIdx = findKvSeparator(unexported);
    if (sepIdx <= 0) continue;

    const key = unexported.slice(0, sepIdx).trim();
    const meta = parseConfigValueMeta(unexported.slice(sepIdx + 1));
    current.entries.push({
      line: startLineNum,
      endLine: endLineNum,
      section: current.name,
      key,
      rawValue: meta.value,
      decodedValue: meta.decodedValue,
      hasUnicodeEscape: meta.hasUnicodeEscape,
      hasControlEscape: meta.hasControlEscape,
      rawQuote: meta.quote,
      inlineComment: meta.inlineComment || undefined,
    });
  }
  pushCurrentIfNonEmpty();

  return sections.filter((s) => s.entries.length > 0);
}

function escapeDoubleQuotedKvValue(
  raw: string,
  options?: {
    encodeUnicode?: boolean;
    preserveUnicodeEscapes?: boolean;
    preserveControlEscapes?: boolean;
  },
): string {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === "\r") {
      if (raw[i + 1] === "\n") {
        i += 1;
        out += "\\n";
      } else {
        out += "\\r";
      }
    } else if (ch === "\n") {
      out += "\\n";
    } else if (ch === "\t") {
      out += "\\t";
    } else if (ch === '"') {
      out += '\\"';
    } else if (ch === "\\") {
      // Preserve explicit doubled `\\` pairs when escape-preservation mode is active (including `encodeUnicode: true`
      // on entries with `\uXXXX` + `\\`) so `\\new` / `\\u0041` never doubles on save
      if (
        (options?.preserveControlEscapes || options?.preserveUnicodeEscapes) &&
        raw[i + 1] === "\\"
      ) {
        out += "\\\\";
        i += 1;
      } else if (
        !options?.encodeUnicode &&
        options?.preserveUnicodeEscapes &&
        /^\\u[0-9a-fA-F]{4}/.test(raw.slice(i, i + 6))
      ) {
        out += raw.slice(i, i + 6);
        i += 5;
      } else if (
        options?.preserveControlEscapes &&
        i + 1 < raw.length &&
        /[nrtbf]/.test(raw[i + 1])
      ) {
        out += raw.slice(i, i + 2);
        i += 1;
      } else {
        out += "\\\\";
      }
    } else {
      out += ch;
    }
  }
  return options?.encodeUnicode ? encodeUnicodeEscapes(out) : out;
}

export function updateKvConfigEntryValue(
  text: string,
  entry: KvConfigEntry,
  nextValue: string,
  options?: { encodeUnicode?: boolean },
): string {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const startIdx = entry.line - 1;
  const endIdx = Math.max(startIdx, (entry.endLine ?? entry.line) - 1);
  if (startIdx < 0 || startIdx >= lines.length) return text;

  const firstLine = lines[startIdx];
  const leadMatch = /^(\s*(?:export\s+(?=[A-Za-z_]))?)/.exec(firstLine);
  const leadPrefix = leadMatch ? leadMatch[1] : "";
  const rest = firstLine.slice(leadPrefix.length);

  // Locate the exact separator (`=` or `:`) after key on the original line
  const sepIdx = findKvSeparator(rest);
  if (sepIdx <= 0) return text;

  const afterSepRaw = rest.slice(sepIdx + 1);
  const afterSepSpaceMatch = /^([ \t]*)/.exec(afterSepRaw);
  const afterSepSpace = afterSepSpaceMatch ? afterSepSpaceMatch[1] : "";
  const keyAndSepPrefix = `${leadPrefix}${rest.slice(0, sepIdx + 1)}${afterSepSpace}`;

  const sanitizedSingleLine = nextValue.replace(/\r?\n/g, "\\n");
  const encodedVal = options?.encodeUnicode
    ? encodeUnicodeEscapes(sanitizedSingleLine)
    : sanitizedSingleLine;

  let formattedVal = encodedVal;
  if (entry.rawQuote === '"') {
    const escaped = escapeDoubleQuotedKvValue(nextValue, {
      encodeUnicode: options?.encodeUnicode,
      preserveUnicodeEscapes: entry.hasUnicodeEscape,
      preserveControlEscapes: entry.hasControlEscape,
    });
    formattedVal = `"${escaped}"`;
  } else if (entry.rawQuote === '"""') {
    const escaped = escapeDoubleQuotedKvValue(nextValue, {
      encodeUnicode: options?.encodeUnicode,
      preserveUnicodeEscapes: entry.hasUnicodeEscape,
      preserveControlEscapes: entry.hasControlEscape,
    });
    formattedVal = `"""${escaped}"""`;
  } else if (entry.rawQuote === "'") {
    if (encodedVal.includes("'")) {
      const escaped = escapeDoubleQuotedKvValue(nextValue, {
        encodeUnicode: options?.encodeUnicode,
        preserveUnicodeEscapes: entry.hasUnicodeEscape,
        preserveControlEscapes: entry.hasControlEscape,
      });
      formattedVal = `"${escaped}"`;
    } else {
      formattedVal = `'${encodedVal}'`;
    }
  } else if (entry.rawQuote === "'''") {
    if (encodedVal.includes("'''") || encodedVal.endsWith("'")) {
      const escaped = escapeDoubleQuotedKvValue(nextValue, {
        encodeUnicode: options?.encodeUnicode,
        preserveUnicodeEscapes: entry.hasUnicodeEscape,
        preserveControlEscapes: entry.hasControlEscape,
      });
      formattedVal = `"""${escaped}"""`;
    } else {
      formattedVal = `'''${encodedVal}'''`;
    }
  } else if (
    /(?:^|\s)[#;]/.test(encodedVal) ||
    /^\s|\s$/.test(encodedVal) ||
    (encodedVal === "" && Boolean(entry.inlineComment))
  ) {
    const escaped = escapeDoubleQuotedKvValue(nextValue, {
      encodeUnicode: options?.encodeUnicode,
      preserveUnicodeEscapes: entry.hasUnicodeEscape,
      preserveControlEscapes: entry.hasControlEscape,
    });
    formattedVal = `"${escaped}"`;
  }

  const nextLine = `${keyAndSepPrefix}${formattedVal}${entry.inlineComment ?? ""}`;
  lines.splice(startIdx, endIdx - startIdx + 1, nextLine);
  return lines.join(eol);
}

export type KvDiffStatus = "same" | "added" | "removed" | "changed";

export interface KvConfigDiffEntry {
  id: string;
  section: string;
  key: string;
  status: KvDiffStatus;
  leftLine?: number;
  rightLine?: number;
  leftRawValue?: string;
  rightRawValue?: string;
  leftDecodedValue?: string;
  rightDecodedValue?: string;
}

export interface KvConfigDiffResult {
  entries: KvConfigDiffEntry[];
  added: number;
  removed: number;
  changed: number;
  same: number;
  identical: boolean;
}

export function computeKvConfigDiff(
  leftText: string,
  rightText: string,
  options?: { decodeUnicode?: boolean },
): KvConfigDiffResult {
  const decodeUnicode = options?.decodeUnicode ?? true;
  const leftSections = parseKeyValueConfig(leftText);
  const rightSections = parseKeyValueConfig(rightText);

  const flatten = (sections: KvConfigSection[]) => {
    const map = new Map<string, KvConfigEntry>();
    const order: string[] = [];
    const seenCounts = new Map<string, number>();
    for (const sec of sections) {
      for (const entry of sec.entries) {
        const baseId = `${sec.name}\u0000${entry.key}`;
        const count = (seenCounts.get(baseId) ?? 0) + 1;
        seenCounts.set(baseId, count);
        const id = count === 1 ? baseId : `${baseId}\u0000#${count}`;
        map.set(id, entry);
        order.push(id);
      }
    }
    return { map, order };
  };

  const leftFlat = flatten(leftSections);
  const rightFlat = flatten(rightSections);

  const allIds: string[] = [];
  const seen = new Set<string>();
  for (const id of leftFlat.order) {
    if (!seen.has(id)) {
      seen.add(id);
      allIds.push(id);
    }
  }
  for (const id of rightFlat.order) {
    if (!seen.has(id)) {
      seen.add(id);
      allIds.push(id);
    }
  }

  let added = 0;
  let removed = 0;
  let changed = 0;
  let same = 0;
  const entries: KvConfigDiffEntry[] = [];

  for (const id of allIds) {
    const l = leftFlat.map.get(id);
    const r = rightFlat.map.get(id);
    if (l && !r) {
      removed += 1;
      entries.push({
        id,
        section: l.section,
        key: l.key,
        status: "removed",
        leftLine: l.line,
        leftRawValue: l.rawValue,
        leftDecodedValue: l.decodedValue,
      });
    } else if (!l && r) {
      added += 1;
      entries.push({
        id,
        section: r.section,
        key: r.key,
        status: "added",
        rightLine: r.line,
        rightRawValue: r.rawValue,
        rightDecodedValue: r.decodedValue,
      });
    } else if (l && r) {
      const isEqual = decodeUnicode
        ? l.decodedValue === r.decodedValue
        : l.rawValue === r.rawValue;
      if (isEqual) same += 1;
      else changed += 1;
      entries.push({
        id,
        section: l.section,
        key: l.key,
        status: isEqual ? "same" : "changed",
        leftLine: l.line,
        rightLine: r.line,
        leftRawValue: l.rawValue,
        rightRawValue: r.rawValue,
        leftDecodedValue: l.decodedValue,
        rightDecodedValue: r.decodedValue,
      });
    }
  }

  return {
    entries,
    added,
    removed,
    changed,
    same,
    identical: added === 0 && removed === 0 && changed === 0,
  };
}
