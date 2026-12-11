import type { FileKind, SearchMatch, SearchOptions } from "../types/workspace";
import { baseName, relativePath, supportedFileKind } from "./paths";

export const MAX_PROJECT_SEARCH_RESULTS = 500;

export type PartialSearchOptions = Partial<SearchOptions>;

export interface TextMatch {
  index: number;
  line: number;
  column: number;
  start: number;
  end: number;
  text: string;
}

export interface HighlightSegment {
  text: string;
  match: boolean;
}

export interface CenteredSnippet {
  snippet: string;
  truncatedStart: boolean;
  truncatedEnd: boolean;
}

export interface SearchFileGroup {
  path: string;
  fileName: string;
  dirPath: string;
  kind?: FileKind;
  matches: (SearchMatch & { flatIndex: number })[];
}

export interface ContextPreviewLine {
  lineNumber: number;
  text: string;
  isTarget: boolean;
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function compileSearchRegex(
  query: string,
  options?: PartialSearchOptions,
): { regex: RegExp | null; error?: string } {
  const raw = query;
  if (!raw.trim()) return { regex: null };
  let pattern = options?.regex ? raw : escapeRegExp(raw);
  if (options?.wholeWord) {
    if (options.regex) {
      pattern = `\\b(?:${pattern})\\b`;
    } else {
      const startWord = /^[\w$]/.test(raw);
      const endWord = /[\w$]$/.test(raw);
      pattern = `${startWord ? "(?<![\\w$])" : ""}${pattern}${endWord ? "(?![\\w$])" : ""}`;
    }
  }
  const flags = options?.caseSensitive ? "gm" : "gim";
  try {
    return { regex: new RegExp(pattern, flags) };
  } catch (reason) {
    return {
      regex: null,
      error: reason instanceof Error ? reason.message : String(reason),
    };
  }
}

export function findAllMatchesInText(
  content: string,
  query: string,
  options?: PartialSearchOptions,
  maxMatches = 2000,
): { matches: TextMatch[]; error?: string } {
  const { regex, error } = compileSearchRegex(query, options);
  if (error) return { matches: [], error };
  if (!regex) return { matches: [] };

  // Build line start offsets once so line/column lookup is O(log N)
  const lineStarts: number[] = [0];
  for (let i = 0; i < content.length; i += 1) {
    if (content.charCodeAt(i) === 10) {
      lineStarts.push(i + 1);
    }
  }

  const locate = (offset: number): { line: number; column: number } => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (lineStarts[mid] <= offset) low = mid + 1;
      else high = mid - 1;
    }
    const lineIdx = Math.max(0, high);
    return { line: lineIdx + 1, column: offset - lineStarts[lineIdx] + 1 };
  };

  const matches: TextMatch[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(content)) !== null) {
    if (match[0].length === 0) {
      regex.lastIndex += 1;
      if (regex.lastIndex > content.length) break;
      continue;
    }
    const start = match.index;
    const end = start + match[0].length;
    const { line, column } = locate(start);
    matches.push({
      index: matches.length,
      line,
      column,
      start,
      end,
      text: match[0],
    });
    if (matches.length >= maxMatches) break;
  }

  return { matches };
}

export function findInText(
  content: string,
  query: string,
  path = "",
  options?: PartialSearchOptions,
): SearchMatch[] {
  const { regex } = compileSearchRegex(query, options);
  if (!regex) return [];
  const results: SearchMatch[] = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    regex.lastIndex = 0;
    if (regex.test(lines[i])) {
      results.push({ path, line: i + 1, text: lines[i] });
    }
  }
  return results;
}

function expandRegexReplacement(match: RegExpExecArray, replacement: string): string {
  return replacement.replace(/\$(?:\$|&|`|'|\d{1,2})/g, (token) => {
    if (token === "$$") return "$";
    if (token === "$&") return match[0];
    if (token === "$`") return match.input.slice(0, match.index);
    if (token === "$'") return match.input.slice(match.index + match[0].length);
    const groupNum = Number(token.slice(1));
    if (groupNum >= 1 && groupNum < match.length) {
      return match[groupNum] ?? "";
    }
    return token;
  });
}

export function replaceSingleOccurrence(
  content: string,
  query: string,
  match: TextMatch,
  replacement: string,
  options?: PartialSearchOptions,
): string {
  if (!options?.regex) {
    return content.slice(0, match.start) + replacement + content.slice(match.end);
  }
  const { regex } = compileSearchRegex(query, options);
  if (!regex) return content;

  let hit: RegExpExecArray | null;
  while ((hit = regex.exec(content)) !== null) {
    if (hit[0].length === 0) {
      regex.lastIndex += 1;
      if (regex.lastIndex > content.length) break;
      continue;
    }
    if (hit.index === match.start && hit.index + hit[0].length === match.end) {
      const expanded = expandRegexReplacement(hit, replacement);
      return content.slice(0, match.start) + expanded + content.slice(match.end);
    }
    if (hit.index > match.start) break;
  }
  return content.slice(0, match.start) + replacement + content.slice(match.end);
}

export function replaceAllInText(
  content: string,
  query: string,
  replacement: string,
  options?: PartialSearchOptions,
): { content: string; count: number; error?: string } {
  const { regex, error } = compileSearchRegex(query, options);
  if (error) return { content, count: 0, error };
  if (!regex) return { content, count: 0 };

  let count = 0;
  let cursor = 0;
  let out = "";
  let hit: RegExpExecArray | null;

  while ((hit = regex.exec(content)) !== null) {
    if (hit[0].length === 0) {
      regex.lastIndex += 1;
      if (regex.lastIndex > content.length) break;
      continue;
    }
    out += content.slice(cursor, hit.index);
    out += options?.regex ? expandRegexReplacement(hit, replacement) : replacement;
    cursor = hit.index + hit[0].length;
    count += 1;
  }

  if (count === 0) return { content, count: 0 };
  out += content.slice(cursor);
  return { content: out, count };
}

export function replaceAllInRange(
  content: string,
  rangeStart: number,
  rangeEnd: number,
  query: string,
  replacement: string,
  options?: PartialSearchOptions,
): { content: string; count: number; error?: string } {
  const from = Math.max(0, Math.min(rangeStart, content.length));
  const to = Math.max(from, Math.min(rangeEnd, content.length));
  if (to <= from) return { content, count: 0 };
  const slice = content.slice(from, to);
  const result = replaceAllInText(slice, query, replacement, options);
  if (result.error || result.count === 0) {
    return { content, count: 0, error: result.error };
  }
  return {
    content: content.slice(0, from) + result.content + content.slice(to),
    count: result.count,
  };
}

export function lineRange(text: string, line: number): { start: number; end: number } {
  let start = 0;
  for (let index = 1; index < line; index += 1) {
    const nextBreak = text.indexOf("\n", start);
    if (nextBreak < 0) return { start: text.length, end: text.length };
    start = nextBreak + 1;
  }
  const nextBreak = text.indexOf("\n", start);
  return { start, end: nextBreak < 0 ? text.length : nextBreak };
}

export function splitHighlightSegments(
  text: string,
  query: string,
  options?: PartialSearchOptions,
): HighlightSegment[] {
  const { regex } = compileSearchRegex(query, options);
  if (!regex) return [{ text, match: false }];

  const segments: HighlightSegment[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match[0].length === 0) {
      regex.lastIndex += 1;
      if (regex.lastIndex > text.length) break;
      continue;
    }
    if (match.index > cursor) {
      segments.push({ text: text.slice(cursor, match.index), match: false });
    }
    segments.push({ text: match[0], match: true });
    cursor = match.index + match[0].length;
  }

  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), match: false });
  }

  return segments.length ? segments : [{ text, match: false }];
}

export function buildCenteredSnippet(
  rawLine: string,
  query: string,
  options?: PartialSearchOptions,
  maxChars = 110,
): CenteredSnippet {
  const trimmed = rawLine.trim();
  if (trimmed.length <= maxChars) {
    return { snippet: trimmed, truncatedStart: false, truncatedEnd: false };
  }

  const { regex } = compileSearchRegex(query, options);
  let matchStart = -1;
  let matchLen = 0;
  if (regex) {
    const hit = regex.exec(trimmed);
    if (hit && hit[0].length > 0) {
      matchStart = hit.index;
      matchLen = hit[0].length;
    }
  }

  if (matchStart < 0 || matchStart + matchLen <= maxChars - 12) {
    return {
      snippet: trimmed.slice(0, maxChars),
      truncatedStart: false,
      truncatedEnd: true,
    };
  }

  const leadContext = Math.min(28, Math.floor((maxChars - matchLen) / 3));
  const start = Math.max(0, matchStart - leadContext);
  const end = Math.min(trimmed.length, start + maxChars);
  const adjustedStart = Math.max(0, end - maxChars);

  return {
    snippet: trimmed.slice(adjustedStart, end),
    truncatedStart: adjustedStart > 0,
    truncatedEnd: end < trimmed.length,
  };
}

export function groupMatchesByFile(
  matches: SearchMatch[],
  workspaceRoot?: string,
): SearchFileGroup[] {
  const groups = new Map<string, SearchFileGroup>();

  matches.forEach((match, flatIndex) => {
    const key = match.path || "__current__";
    let group = groups.get(key);
    if (!group) {
      const rel = match.path ? relativePath(workspaceRoot, match.path) : "";
      const fileName = match.path ? baseName(match.path) : "";
      const slashIdx = rel.lastIndexOf("/");
      const dirPath = slashIdx >= 0 ? rel.slice(0, slashIdx) : "";
      group = {
        path: match.path,
        fileName,
        dirPath,
        kind: match.path ? supportedFileKind(match.path) : undefined,
        matches: [],
      };
      groups.set(key, group);
    }
    group.matches.push({ ...match, flatIndex });
  });

  return [...groups.values()];
}

export function extractContextLines(
  content: string,
  targetLine: number,
  radius = 6,
): ContextPreviewLine[] {
  const lines = content.split(/\r?\n/);
  if (lines.length === 0) return [];
  const clampedTarget = Math.max(1, Math.min(lines.length, targetLine));
  const startLine = Math.max(1, clampedTarget - radius);
  const endLine = Math.min(lines.length, clampedTarget + radius);
  const out: ContextPreviewLine[] = [];
  for (let lineNumber = startLine; lineNumber <= endLine; lineNumber += 1) {
    out.push({
      lineNumber,
      text: lines[lineNumber - 1] ?? "",
      isTarget: lineNumber === clampedTarget,
    });
  }
  return out;
}
