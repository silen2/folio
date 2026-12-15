export type LineEnding = "\r\n" | "\n";

export type LineSortMode =
  | "asc"
  | "desc"
  | "natural-asc"
  | "natural-desc"
  | "length-asc"
  | "length-desc"
  | "reverse";

export type TextCaseMode = "upper" | "lower" | "camel" | "snake" | "title";

export function detectEol(text: string): LineEnding {
  return text.includes("\r\n") ? "\r\n" : "\n";
}

export function convertEol(text: string, target: LineEnding): string {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  return target === "\r\n" ? normalized.replace(/\n/g, "\r\n") : normalized;
}

/**
 * Converts a character offset in raw (possibly CRLF) text to the equivalent
 * offset in LF-normalized text (such as CodeMirror 6's internal document).
 */
export function rawOffsetToLfOffset(raw: string, rawOffset: number): number {
  const clamped = Math.max(0, Math.min(rawOffset, raw.length));
  if (!raw.includes("\r\n")) return clamped;
  let crCount = 0;
  for (let i = 0; i < clamped; i += 1) {
    if (raw.charCodeAt(i) === 13 && raw.charCodeAt(i + 1) === 10) {
      crCount += 1;
    }
  }
  return clamped - crCount;
}

/**
 * Converts a character offset in LF-normalized text (CodeMirror 6) back to
 * the exact character offset in raw (possibly CRLF) text.
 */
export function lfOffsetToRawOffset(raw: string, lfOffset: number): number {
  if (!raw.includes("\r\n")) return Math.max(0, Math.min(lfOffset, raw.length));
  let lfPos = 0;
  let rawPos = 0;
  while (rawPos < raw.length && lfPos < lfOffset) {
    if (raw.charCodeAt(rawPos) === 13 && raw.charCodeAt(rawPos + 1) === 10) {
      rawPos += 2;
    } else {
      rawPos += 1;
    }
    lfPos += 1;
  }
  return rawPos;
}

function splitPreservingEol(text: string): { lines: string[]; eol: LineEnding; trailingNewline: boolean } {
  const eol = detectEol(text);
  const normalized = text.replace(/\r\n/g, "\n");
  const trailingNewline = normalized.endsWith("\n");
  const core = trailingNewline ? normalized.slice(0, -1) : normalized;
  if (!core && !trailingNewline) {
    return { lines: [], eol, trailingNewline: false };
  }
  return { lines: core.split("\n"), eol, trailingNewline };
}

function joinPreservingEol(lines: string[], eol: LineEnding, trailingNewline: boolean): string {
  if (lines.length === 0) return "";
  return lines.join(eol) + (trailingNewline ? eol : "");
}

export function removeEmptyLines(
  text: string,
  treatWhitespaceAsEmpty = true,
): { text: string; removed: number } {
  const { lines, eol, trailingNewline } = splitPreservingEol(text);
  const kept = lines.filter((line) => (treatWhitespaceAsEmpty ? line.trim().length > 0 : line.length > 0));
  return {
    text: joinPreservingEol(kept, eol, trailingNewline),
    removed: lines.length - kept.length,
  };
}

export function collapseBlankLines(text: string): { text: string; removed: number } {
  const { lines, eol, trailingNewline } = splitPreservingEol(text);
  const kept: string[] = [];
  let prevBlank = false;
  for (const line of lines) {
    const isBlank = line.trim().length === 0;
    if (isBlank && prevBlank) continue;
    kept.push(line);
    prevBlank = isBlank;
  }
  return {
    text: joinPreservingEol(kept, eol, trailingNewline),
    removed: lines.length - kept.length,
  };
}

export function trimLineWhitespace(
  text: string,
  mode: "both" | "start" | "end" = "both",
): { text: string; changed: number } {
  const { lines, eol, trailingNewline } = splitPreservingEol(text);
  let changed = 0;
  const next = lines.map((line) => {
    const updated =
      mode === "start" ? line.trimStart() : mode === "end" ? line.trimEnd() : line.trim();
    if (updated !== line) changed += 1;
    return updated;
  });
  return {
    text: joinPreservingEol(next, eol, trailingNewline),
    changed,
  };
}

export function deduplicateLines(
  text: string,
  mode: "keep-first" | "only-duplicates" = "keep-first",
): { text: string; removed: number; uniqueCount: number } {
  const { lines, eol, trailingNewline } = splitPreservingEol(text);
  if (mode === "keep-first") {
    const seen = new Set<string>();
    const kept: string[] = [];
    for (const line of lines) {
      if (seen.has(line)) continue;
      seen.add(line);
      kept.push(line);
    }
    return {
      text: joinPreservingEol(kept, eol, trailingNewline),
      removed: lines.length - kept.length,
      uniqueCount: kept.length,
    };
  }

  const counts = new Map<string, number>();
  for (const line of lines) {
    counts.set(line, (counts.get(line) ?? 0) + 1);
  }
  const seen = new Set<string>();
  const dupes: string[] = [];
  for (const line of lines) {
    if ((counts.get(line) ?? 0) >= 2 && !seen.has(line)) {
      seen.add(line);
      dupes.push(line);
    }
  }
  return {
    text: joinPreservingEol(dupes, eol, trailingNewline),
    removed: lines.length - dupes.length,
    uniqueCount: dupes.length,
  };
}

const naturalCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function sortLines(text: string, mode: LineSortMode): string {
  const { lines, eol, trailingNewline } = splitPreservingEol(text);
  if (lines.length <= 1) return text;
  const copy = [...lines];
  switch (mode) {
    case "asc":
      copy.sort((a, b) => a.localeCompare(b));
      break;
    case "desc":
      copy.sort((a, b) => b.localeCompare(a));
      break;
    case "natural-asc":
      copy.sort((a, b) => naturalCollator.compare(a, b));
      break;
    case "natural-desc":
      copy.sort((a, b) => naturalCollator.compare(b, a));
      break;
    case "length-asc":
      copy.sort((a, b) => a.length - b.length || a.localeCompare(b));
      break;
    case "length-desc":
      copy.sort((a, b) => b.length - a.length || a.localeCompare(b));
      break;
    case "reverse":
      copy.reverse();
      break;
  }
  return joinPreservingEol(copy, eol, trailingNewline);
}

export function affixLines(
  text: string,
  prefix: string,
  suffix: string,
  skipEmpty = true,
): { text: string; affected: number } {
  const { lines, eol, trailingNewline } = splitPreservingEol(text);
  let affected = 0;
  const next = lines.map((line) => {
    if (skipEmpty && line.trim().length === 0) return line;
    affected += 1;
    return `${prefix}${line}${suffix}`;
  });
  return {
    text: joinPreservingEol(next, eol, trailingNewline),
    affected,
  };
}

export function unescapeDelimiterInput(raw: string): string {
  return raw.replace(/\\t/g, "\t").replace(/\\n/g, "\n");
}

export function joinLinesWithSeparator(
  text: string,
  rawSeparator: string,
  skipEmpty = true,
): string {
  const { lines, eol } = splitPreservingEol(text);
  const sep = unescapeDelimiterInput(rawSeparator);
  const normalizedSep = sep.includes("\n")
    ? sep.replace(/\r\n/g, "\n").replace(/\n/g, eol)
    : sep;
  const filtered = skipEmpty ? lines.filter((line) => line.trim().length > 0) : lines;
  return filtered.join(normalizedSep);
}

export function splitTextBySeparator(text: string, rawSeparator: string): string {
  const eol = detectEol(text);
  const sep = unescapeDelimiterInput(rawSeparator);
  if (!sep) return text;
  if (sep.includes("\n")) {
    const normalized = text.replace(/\r\n/g, "\n");
    const normSep = sep.replace(/\r\n/g, "\n");
    const parts = normalized.split(normSep);
    if (parts.length <= 1) return text;
    return parts.join("\n").replace(/\n/g, eol);
  }
  const parts = text.split(sep);
  if (parts.length <= 1) return text;
  return parts.join(eol);
}

function toCamelCaseWord(token: string): string {
  if (!/[_\-\s]/.test(token)) {
    return token.charAt(0).toLowerCase() + token.slice(1);
  }
  const parts = token.split(/[_\-\s]+/).filter(Boolean);
  if (parts.length === 0) return token;
  return parts
    .map((part, idx) => {
      const lower = part.toLowerCase();
      return idx === 0 ? lower : lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join("");
}

function toSnakeCaseWord(token: string): string {
  return token
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .replace(/[\-\s]+/g, "_")
    .toLowerCase();
}

export function transformTextCase(text: string, mode: TextCaseMode): string {
  switch (mode) {
    case "upper":
      return text.toUpperCase();
    case "lower":
      return text.toLowerCase();
    case "title":
      return text.replace(/\b[A-Za-z][A-Za-z0-9']*/g, (word) => {
        return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
      });
    case "camel":
      return text.replace(
        /[A-Za-z][A-Za-z0-9]*(?:[_\-][A-Za-z0-9]+)*|[0-9]+[_\-][A-Za-z][A-Za-z0-9]*(?:[_\-][A-Za-z0-9]+)*/g,
        (token) => {
          if (/[_\-]/.test(token)) return toCamelCaseWord(token);
          if (/^[A-Z][a-z0-9]+[A-Z]/.test(token) && /[a-z]/.test(token)) {
            return token.charAt(0).toLowerCase() + token.slice(1);
          }
          return token;
        },
      );
    case "snake":
      return text.replace(/[A-Za-z][A-Za-z0-9\-_]*/g, (token) => toSnakeCaseWord(token));
  }
}

export function extractBookmarkedLines(text: string, bookmarkedLines: Set<number>): string {
  const eol = detectEol(text);
  const rawLines = text.split(/\r?\n/);
  return rawLines.filter((_, idx) => bookmarkedLines.has(idx + 1)).join(eol);
}

export function removeBookmarkedLines(
  text: string,
  bookmarkedLines: Set<number>,
): { text: string; removed: number } {
  const { lines, eol, trailingNewline } = splitPreservingEol(text);
  const kept = lines.filter((_, idx) => !bookmarkedLines.has(idx + 1));
  let removed = lines.length - kept.length;
  let nextTrailing = trailingNewline;
  // CodeMirror exposes a trailing empty line (lines.length + 1) when text ends with a newline
  if (trailingNewline && bookmarkedLines.has(lines.length + 1)) {
    nextTrailing = false;
    removed += 1;
  }
  return {
    text: joinPreservingEol(kept, eol, nextTrailing),
    removed,
  };
}

export function keepOnlyBookmarkedLines(
  text: string,
  bookmarkedLines: Set<number>,
): { text: string; kept: number } {
  const { lines, eol, trailingNewline } = splitPreservingEol(text);
  const kept = lines.filter((_, idx) => bookmarkedLines.has(idx + 1));
  const keepTrailingEmpty = trailingNewline && bookmarkedLines.has(lines.length + 1);
  const keptCount = kept.length + (keepTrailingEmpty ? 1 : 0);
  if (kept.length === 0 && keepTrailingEmpty) {
    return { text: "", kept: 1 };
  }
  return {
    text: joinPreservingEol(kept, eol, trailingNewline),
    kept: keptCount,
  };
}

/**
 * Parse Go-to-Line input such as "42" or "42:12".
 */
export function parseLineColumnInput(
  raw: string,
  maxLine: number,
): { line: number; col: number } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = /^(\d+)(?:\s*[:：,]\s*(\d+))?$/.exec(trimmed);
  if (!match) return null;
  const parsedLine = Number.parseInt(match[1], 10);
  const parsedCol = match[2] ? Number.parseInt(match[2], 10) : 1;
  if (!Number.isFinite(parsedLine) || parsedLine < 1) return null;
  return {
    line: Math.min(Math.max(1, parsedLine), Math.max(1, maxLine)),
    col: Math.max(1, Number.isFinite(parsedCol) ? parsedCol : 1),
  };
}
