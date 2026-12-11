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

const ERROR_RE = /\b(FATAL|ERROR|SEVERE|CRITICAL|EXCEPTION|PANIC)\b|Caused by:/;
const WARN_RE = /\b(WARN|WARNING)\b/;
const INFO_RE = /\b(INFO|NOTICE)\b/;
const DEBUG_RE = /\b(DEBUG|TRACE|FINE|FINER|FINEST|VERBOSE)\b/;
const STACK_FRAME_RE = /^\s+(?:at\s+\S+|\.{3}\s+\d+\s+more\b)/;

export function classifyLogLine(line: string): {
  severity: LogSeverity;
  isStackFrame: boolean;
} {
  if (STACK_FRAME_RE.test(line)) {
    return { severity: "error", isStackFrame: true };
  }
  if (ERROR_RE.test(line)) return { severity: "error", isStackFrame: false };
  if (WARN_RE.test(line)) return { severity: "warn", isStackFrame: false };
  if (INFO_RE.test(line)) return { severity: "info", isStackFrame: false };
  if (DEBUG_RE.test(line)) return { severity: "debug", isStackFrame: false };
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
        items.push({
          kind: "stack-group",
          lineNumber: start + 1,
          endLineNumber: i,
          text: collapsedLines[0].text.trim(),
          severity: "error",
          isMatch: Boolean(directMatches[start]),
          isContext: !directMatches[start],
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
  return value.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );
}

export interface KvConfigEntry {
  line: number;
  key: string;
  rawValue: string;
  decodedValue: string;
  hasUnicodeEscape: boolean;
}

export interface KvConfigSection {
  name: string;
  entries: KvConfigEntry[];
}

export function parseKeyValueConfig(text: string): KvConfigSection[] {
  const lines = text ? text.replace(/\r\n/g, "\n").split("\n") : [];
  const sections: KvConfigSection[] = [];
  let current: KvConfigSection = { name: "", entries: [] };

  const pushCurrentIfNonEmpty = () => {
    if (current.entries.length > 0 || current.name) {
      sections.push(current);
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith(";")) continue;

    const sectionMatch = /^\[([^\]\r\n]+)\]$/.exec(trimmed);
    if (sectionMatch) {
      pushCurrentIfNonEmpty();
      current = { name: sectionMatch[1].trim(), entries: [] };
      continue;
    }

    const eqIdx = trimmed.indexOf("=");
    const colonIdx = trimmed.indexOf(":");
    let sepIdx = eqIdx;
    if (sepIdx < 0 || (colonIdx >= 0 && colonIdx < sepIdx && !trimmed.slice(0, colonIdx).includes(" "))) {
      // Only treat `:` as separator when no `=` precedes it and LHS has no spaces/protocol
      if (colonIdx > 0 && !trimmed.slice(colonIdx).startsWith("://")) {
        sepIdx = colonIdx;
      }
    }
    if (sepIdx <= 0) continue;

    const key = trimmed.slice(0, sepIdx).trim();
    let rawValue = trimmed.slice(sepIdx + 1).trim();
    if (
      (rawValue.startsWith('"') && rawValue.endsWith('"') && rawValue.length >= 2) ||
      (rawValue.startsWith("'") && rawValue.endsWith("'") && rawValue.length >= 2)
    ) {
      rawValue = rawValue.slice(1, -1);
    }
    const hasUnicodeEscape = /\\u[0-9a-fA-F]{4}/.test(rawValue);
    current.entries.push({
      line: i + 1,
      key,
      rawValue,
      decodedValue: hasUnicodeEscape ? decodeUnicodeEscapes(rawValue) : rawValue,
      hasUnicodeEscape,
    });
  }
  pushCurrentIfNonEmpty();

  return sections.filter((s) => s.entries.length > 0);
}
