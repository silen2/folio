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
  if (raw.length === 0) return { regex: null };
  let pattern = options?.regex ? raw : escapeRegExp(raw);
  let needsUnicodeFlag = false;
  if (options?.wholeWord) {
    needsUnicodeFlag = true;
    if (options.regex) {
      pattern = `(?<![\\p{L}\\p{N}_$])(?:${pattern})(?![\\p{L}\\p{N}_$])`;
    } else {
      const startWord = /^[\p{L}\p{N}_$]/u.test(raw);
      const endWord = /[\p{L}\p{N}_$]$/u.test(raw);
      pattern = `${startWord ? "(?<![\\p{L}\\p{N}_$])" : ""}${pattern}${endWord ? "(?![\\p{L}\\p{N}_$])" : ""}`;
    }
  }
  const baseFlags = options?.caseSensitive ? "gm" : "gim";
  const flags = needsUnicodeFlag ? `${baseFlags}u` : baseFlags;
  try {
    return { regex: new RegExp(pattern, flags) };
  } catch (reason) {
    // When combining `regex: true` + `wholeWord: true`, `/u` rejects valid non-Unicode escapes like `\-`.
    // Fall back to a non-`/u` Unicode-range word boundary if the user's raw regex itself is valid without `/u`.
    if (options?.regex && options?.wholeWord) {
      try {
        new RegExp(raw, baseFlags);
        const wordChar = "[A-Za-z0-9_$\\u00C0-\\u024F\\u0400-\\u04FF\\u3040-\\u30FF\\u3400-\\u9FFF\\uAC00-\\uD7AF]";
        return {
          regex: new RegExp(`(?<!${wordChar})(?:${raw})(?!${wordChar})`, baseFlags),
        };
      } catch {
        // Keep the original syntax error when raw regex itself is invalid
      }
    }
    return {
      regex: null,
      error: reason instanceof Error ? reason.message : String(reason),
    };
  }
}

const WORD_CHAR_AT_START_RE = /^[\p{L}\p{N}_$]/u;
const WORD_CHAR_AT_END_RE = /[\p{L}\p{N}_$]$/u;

function violatesRightWholeWordBoundary(
  fullContent: string,
  matchText: string,
  end: number,
  rangeTo: number,
  options?: PartialSearchOptions,
): boolean {
  if (!options?.wholeWord || end !== rangeTo || rangeTo >= fullContent.length) return false;
  if (!options.regex && !WORD_CHAR_AT_END_RE.test(matchText)) return false;
  return WORD_CHAR_AT_START_RE.test(fullContent.slice(rangeTo, rangeTo + 2));
}

function isInsideCrlf(content: string, idx: number): boolean {
  return idx > 0 && content.charCodeAt(idx - 1) === 13 && content.charCodeAt(idx) === 10;
}

function isInsideSurrogatePair(content: string, idx: number): boolean {
  if (idx <= 0 || idx >= content.length) return false;
  const hi = content.charCodeAt(idx - 1);
  const lo = content.charCodeAt(idx);
  return hi >= 0xd800 && hi <= 0xdbff && lo >= 0xdc00 && lo <= 0xdfff;
}

function advanceZeroLengthIndex(text: string, index: number): number {
  if (index + 1 < text.length) {
    const hi = text.charCodeAt(index);
    const lo = text.charCodeAt(index + 1);
    if (hi >= 0xd800 && hi <= 0xdbff && lo >= 0xdc00 && lo <= 0xdfff) {
      return index + 2;
    }
  }
  return index + 1;
}

function queryExplicitlyMentionsCr(query: string): boolean {
  if (query.includes("\r")) return true;
  return /(?:^|[^\\])(?:\\\\)*(?:\\r|\\x0[dD]|\\u000[dD]|\\u\{0*[dD]\}|\\c[mM]|\\015)/.test(query);
}

interface CrlfNormalizedView {
  lfText: string;
  lfCrPositions: number[];
  rawCrPositions: number[];
}

function buildCrlfNormalizedView(content: string): CrlfNormalizedView {
  const lfCrPositions: number[] = [];
  const rawCrPositions: number[] = [];
  const chunks: string[] = [];
  let cursor = 0;
  for (let i = 0; i < content.length; i += 1) {
    if (content.charCodeAt(i) === 13 && content.charCodeAt(i + 1) === 10) {
      chunks.push(content.slice(cursor, i));
      const lfPos = i - rawCrPositions.length;
      rawCrPositions.push(i);
      lfCrPositions.push(lfPos);
      cursor = i + 1; // skip '\r', keep '\n'
    }
  }
  chunks.push(content.slice(cursor));
  return {
    lfText: chunks.join(""),
    lfCrPositions,
    rawCrPositions,
  };
}

function countLessThan(sorted: number[], target: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (sorted[mid] < target) low = mid + 1;
    else high = mid;
  }
  return low;
}

function lfOffsetToRawCrlf(view: CrlfNormalizedView, lfPos: number): number {
  return lfPos + countLessThan(view.lfCrPositions, lfPos);
}

function rawOffsetToLfCrlf(view: CrlfNormalizedView, rawPos: number): number {
  return rawPos - countLessThan(view.rawCrPositions, rawPos);
}

function shouldNormalizeCrlfForRegex(
  content: string,
  query: string,
  options?: PartialSearchOptions,
): boolean {
  return Boolean(options?.regex) && content.includes("\r\n") && !queryExplicitlyMentionsCr(query);
}

function isNullableQuantifierAt(query: string, pos: number): boolean {
  const ch = query[pos];
  if (ch === "?" || ch === "*") return true;
  if (ch === "{") {
    const m = /^\{0+(?:,\d*)?\}/.exec(query.slice(pos));
    if (m) return true;
  }
  return false;
}

function skipQuantifierAt(query: string, pos: number): number {
  const ch = query[pos];
  let end = pos;
  if (ch === "?" || ch === "*" || ch === "+") {
    end = pos + 1;
  } else if (ch === "{") {
    const m = /^\{\d+(?:,\d*)?\}/.exec(query.slice(pos));
    if (m) end = pos + m[0].length;
  }
  if (end > pos && query[end] === "?") end += 1;
  return end;
}

function findMatchingGroupEnd(query: string, openIdx: number): number {
  let depth = 1;
  let inClass = false;
  for (let i = openIdx + 1; i < query.length; i += 1) {
    const c = query[i];
    if (c === "\\") {
      i += 1;
      continue;
    }
    if (inClass) {
      if (c === "]") inClass = false;
      continue;
    }
    if (c === "[") {
      inClass = true;
    } else if (c === "(") {
      depth += 1;
    } else if (c === ")") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return query.length - 1;
}

/**
 * Returns true if the current regex alternation branch starting at `startIdx` is guaranteed
 * to consume at least 1 character (before reaching `|`, `)`, or `endLimit`).
 */
function branchHasMandatoryConsumingAtom(
  query: string,
  startIdx: number,
  endLimit = query.length,
): boolean {
  let i = startIdx;
  while (i < endLimit) {
    const ch = query[i];
    if (ch === "|" || ch === ")") return false;
    if (ch === "^" || ch === "$") {
      i += 1;
      continue;
    }
    if (ch === "\\") {
      const next = query[i + 1];
      if (next === undefined) return false;
      if (next === "b" || next === "B") {
        i += 2;
        continue;
      }
      // Named backreferences (`\k<name>`) and numeric backreferences / octal escapes (`\1`..`\9...`)
      // may match empty strings (or carry trailing digits before `?`), so treat as non-mandatory.
      if (next === "k" && query[i + 2] === "<") {
        const closeAngle = query.indexOf(">", i + 3);
        const atomEnd = closeAngle > i + 2 && closeAngle < endLimit ? closeAngle + 1 : i + 2;
        i = skipQuantifierAt(query, atomEnd);
        continue;
      }
      if (next >= "1" && next <= "9") {
        let atomEnd = i + 2;
        while (atomEnd < endLimit && query[atomEnd] >= "0" && query[atomEnd] <= "9") {
          atomEnd += 1;
        }
        i = skipQuantifierAt(query, atomEnd);
        continue;
      }
      // Advance past escaped atom (\xHH, \uHHHH, \u{...}, \p{...}, \cX, \0[0-7]{0,2}, or 2-char escape)
      let atomEnd = i + 2;
      if (next === "0") {
        let octCount = 0;
        while (
          atomEnd < endLimit &&
          octCount < 2 &&
          query[atomEnd] >= "0" &&
          query[atomEnd] <= "7"
        ) {
          atomEnd += 1;
          octCount += 1;
        }
      } else if (next === "x" && /^[0-9A-Fa-f]{2}/.test(query.slice(i + 2, endLimit))) {
        atomEnd = i + 4;
      } else if (next === "c" && /^[A-Za-z]/.test(query.slice(i + 2, endLimit))) {
        atomEnd = i + 3;
      } else if (next === "u") {
        const braced = /^\{[0-9A-Fa-f]+\}/.exec(query.slice(i + 2, endLimit));
        if (braced) {
          atomEnd = i + 2 + braced[0].length;
        } else if (/^[0-9A-Fa-f]{4}/.test(query.slice(i + 2, endLimit))) {
          atomEnd = i + 6;
        }
      } else if ((next === "p" || next === "P") && query[i + 2] === "{") {
        const closeBrace = query.indexOf("}", i + 3);
        if (closeBrace > i + 2 && closeBrace < endLimit) atomEnd = closeBrace + 1;
      }
      if (!isNullableQuantifierAt(query, atomEnd)) return true;
      i = skipQuantifierAt(query, atomEnd);
      continue;
    }
    if (ch === "[") {
      let j = i + 1;
      while (j < endLimit) {
        if (query[j] === "\\") {
          j += 2;
          continue;
        }
        if (query[j] === "]") {
          j += 1;
          break;
        }
        j += 1;
      }
      if (!isNullableQuantifierAt(query, j)) return true;
      i = skipQuantifierAt(query, j);
      continue;
    }
    if (ch === "(") {
      const closeIdx = Math.min(findMatchingGroupEnd(query, i), endLimit - 1);
      const isLookaround =
        query[i + 1] === "?" &&
        (query[i + 2] === "=" ||
          query[i + 2] === "!" ||
          (query[i + 2] === "<" && (query[i + 3] === "=" || query[i + 3] === "!")));
      const afterClose = closeIdx + 1;
      if (!isLookaround && !isNullableQuantifierAt(query, afterClose)) {
        // Compute header length inside group
        let bodyStart = i + 1;
        if (query[i + 1] === "?") {
          if (query[i + 2] === ":") bodyStart = i + 3;
          else if (query[i + 2] === "<") {
            const closeAngle = query.indexOf(">", i + 3);
            if (closeAngle > i + 2 && closeAngle < closeIdx) bodyStart = closeAngle + 1;
          }
        }
        // Group guarantees consumption iff EVERY top-level alternation branch inside it consumes >=1 char
        let allBranchesConsume = true;
        let branchStart = bodyStart;
        let depth = 0;
        let inClass = false;
        for (let k = bodyStart; k <= closeIdx; k += 1) {
          const c = k < closeIdx ? query[k] : "|";
          if (k < closeIdx && c === "\\") {
            k += 1;
            continue;
          }
          if (k < closeIdx && inClass) {
            if (c === "]") inClass = false;
            continue;
          }
          if (k < closeIdx && c === "[") inClass = true;
          else if (k < closeIdx && c === "(") depth += 1;
          else if (k < closeIdx && c === ")") depth -= 1;
          else if (depth === 0 && c === "|") {
            if (!branchHasMandatoryConsumingAtom(query, branchStart, k)) {
              allBranchesConsume = false;
              break;
            }
            branchStart = k + 1;
          }
        }
        if (allBranchesConsume) return true;
      }
      i = skipQuantifierAt(query, afterClose);
      continue;
    }
    // Literal char or `.`
    const atomEnd = i + 1;
    if (!isNullableQuantifierAt(query, atomEnd)) return true;
    i = skipQuantifierAt(query, atomEnd);
  }
  return false;
}

function lookbehindHasRightContextAssertion(
  query: string,
  openIdx: number,
  closeIdx: number,
  outerHasMandatorySuffix: boolean,
): boolean {
  let inClass = false;
  for (let k = openIdx + 4; k < closeIdx; k += 1) {
    const c = query[k];
    if (c === "\\") {
      const next = query[k + 1];
      if (next === undefined || k + 1 >= closeIdx) break;
      if (!inClass && (next === "b" || next === "B")) {
        if (!outerHasMandatorySuffix && !branchHasMandatoryConsumingAtom(query, k + 2, closeIdx)) {
          return true;
        }
      }
      k += 1;
      continue;
    }
    if (inClass) {
      if (c === "]") inClass = false;
      continue;
    }
    if (c === "[") {
      inClass = true;
      continue;
    }
    if (c === "$") return true;
    if (c === "(" && query[k + 1] === "?" && (query[k + 2] === "=" || query[k + 2] === "!")) {
      return true;
    }
  }
  return false;
}

function hasRegexRightContextAssertion(query: string, options?: PartialSearchOptions): boolean {
  if (!options?.regex) return false;
  // Whole-word regex compiles an outer trailing `(?![\p{L}\p{N}_$])`, which must inspect real right context
  // so optional suffixes like `foo!?` can backtrack cleanly against a word character past `rangeTo`.
  if (options.wholeWord) return true;
  let inCharClass = false;
  let seenConsumingAtom = false;
  const groupStack: Array<{ prefixConsumed: boolean; anyBranchConsumed: boolean }> = [];
  for (let i = 0; i < query.length; i += 1) {
    const ch = query[i];
    if (ch === "\\") {
      const next = query[i + 1];
      if (next === undefined) break;
      if (!inCharClass && (next === "b" || next === "B")) {
        // Only ignore `\b`/`\B` when it is strictly a left-side anchor before a mandatory
        // consuming suffix (e.g. `\b\w+`); standalone/nullable or trailing `\b`/`\B` can
        // evaluate right at `rangeTo` and must see real right context.
        if (seenConsumingAtom || !branchHasMandatoryConsumingAtom(query, i + 2)) {
          return true;
        }
      } else if (!inCharClass) {
        seenConsumingAtom = true;
      }
      i += 1;
      continue;
    }
    if (inCharClass) {
      if (ch === "]") {
        inCharClass = false;
        seenConsumingAtom = true;
      }
      continue;
    }
    if (ch === "[") {
      inCharClass = true;
      continue;
    }
    if (ch === "$") return true;
    if (ch === "(" && query[i + 1] === "?" && (query[i + 2] === "=" || query[i + 2] === "!")) {
      return true;
    }
    if (ch === "|") {
      const top = groupStack[groupStack.length - 1];
      if (top) {
        if (seenConsumingAtom) top.anyBranchConsumed = true;
        seenConsumingAtom = top.prefixConsumed;
      } else {
        seenConsumingAtom = false;
      }
      continue;
    }
    if (ch === "(") {
      // Inspect lookbehind groups for embedded right-context assertions (`$`, `(?=`, `(?!`, or
      // trailing `\b`/`\B` without a mandatory consuming suffix) instead of skipping them blindly.
      if (query[i + 1] === "?" && query[i + 2] === "<" && (query[i + 3] === "=" || query[i + 3] === "!")) {
        const closeIdx = findMatchingGroupEnd(query, i);
        const outerHasMandatorySuffix = branchHasMandatoryConsumingAtom(query, closeIdx + 1);
        if (lookbehindHasRightContextAssertion(query, i, closeIdx, outerHasMandatorySuffix)) {
          return true;
        }
        i = closeIdx;
        continue;
      }
      groupStack.push({ prefixConsumed: seenConsumingAtom, anyBranchConsumed: false });
      if (query[i + 1] === "?") {
        if (query[i + 2] === ":") {
          i += 2;
          continue;
        }
        if (query[i + 2] === "<") {
          const closeAngle = query.indexOf(">", i + 3);
          if (closeAngle > i + 2) {
            i = closeAngle;
            continue;
          }
        }
      }
      continue;
    }
    if (ch === ")") {
      const top = groupStack.pop();
      if (top) {
        seenConsumingAtom = top.prefixConsumed || top.anyBranchConsumed || seenConsumingAtom;
      }
      continue;
    }
    if (ch !== "^") {
      seenConsumingAtom = true;
    }
  }
  return false;
}

export function findAllMatchesInText(
  content: string,
  query: string,
  options?: PartialSearchOptions,
  maxMatches = 2000,
  range?: { from: number; to: number },
): { matches: TextMatch[]; error?: string } {
  if (shouldNormalizeCrlfForRegex(content, query, options)) {
    const view = buildCrlfNormalizedView(content);
    const lfRange = range
      ? {
          from: rawOffsetToLfCrlf(view, Math.max(0, Math.min(range.from, content.length))),
          to: rawOffsetToLfCrlf(view, Math.max(0, Math.min(range.to, content.length))),
        }
      : undefined;
    const lfResult = findAllMatchesInText(view.lfText, query, options, maxMatches, lfRange);
    if (lfResult.error) return lfResult;
    return {
      matches: lfResult.matches.map((m) => {
        const start = lfOffsetToRawCrlf(view, m.start);
        const end = lfOffsetToRawCrlf(view, m.end);
        return {
          ...m,
          start,
          end,
          text: content.slice(start, end),
        };
      }),
    };
  }

  const { regex, error } = compileSearchRegex(query, options);
  if (error) return { matches: [], error };
  if (!regex) return { matches: [] };

  const rangeFrom = range ? Math.max(0, Math.min(range.from, content.length)) : 0;
  const rangeTo = range ? Math.max(rangeFrom, Math.min(range.to, content.length)) : content.length;
  if (range && rangeTo <= rangeFrom) return { matches: [], error: undefined };
  // When a selection regex contains right-context assertions (`$`, `\b`, `\B`, `(?=`, `(?!`),
  // match against full `content` so an artificial EOF at `rangeTo` cannot forge `$`/`\b`/`(?!...)`
  // or blind `(?=...)`; otherwise slice at `rangeTo` so greedy patterns clamp cleanly at selection end.
  const hasRightContextAssertion = Boolean(range) && hasRegexRightContextAssertion(query, options);
  const scanTarget = range && !hasRightContextAssertion ? content.slice(0, rangeTo) : content;

  // Build line start offsets once so line/column lookup is O(log N)
  const lineStarts: number[] = [0];
  for (let i = 0; i < scanTarget.length; i += 1) {
    if (scanTarget.charCodeAt(i) === 10) {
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
  let lastNonEmptyEnd = -1;
  let match: RegExpExecArray | null;
  if (range) {
    regex.lastIndex = rangeFrom;
  }
  while ((match = regex.exec(scanTarget)) !== null) {
    if (match[0].length === 0) {
      const rawIdx = match.index;
      if (range && rawIdx > rangeTo) break;
      // Avoid emitting a synthetic empty match glued to a non-empty match or split inside a CRLF (\r|\n) or UTF-16 surrogate pair
      if (
        rawIdx !== lastNonEmptyEnd &&
        !isInsideCrlf(content, rawIdx) &&
        !isInsideSurrogatePair(content, rawIdx) &&
        (!range ||
          (rawIdx >= rangeFrom &&
            rawIdx <= rangeTo &&
            !violatesRightWholeWordBoundary(content, "", rawIdx, rangeTo, options)))
      ) {
        const { line, column } = locate(rawIdx);
        matches.push({
          index: matches.length,
          line,
          column,
          start: rawIdx,
          end: rawIdx,
          text: "",
        });
        if (matches.length >= maxMatches) break;
      }
      if (rawIdx >= rangeTo || rawIdx >= scanTarget.length) break;
      regex.lastIndex = advanceZeroLengthIndex(scanTarget, rawIdx);
      continue;
    }
    const start = match.index;
    const end = start + match[0].length;
    if (range) {
      if (start >= rangeTo) break;
      if (
        start < rangeFrom ||
        end > rangeTo ||
        violatesRightWholeWordBoundary(content, match[0], end, rangeTo, options)
      ) {
        // Rewind `lastIndex` past `start` (not `end`) so a rejected range-crossing match
        // never skips subsequent valid in-range matches (e.g. `foo.*baz|bar\b` on `"foo bar baz"`).
        regex.lastIndex = Math.max(rangeFrom, advanceZeroLengthIndex(scanTarget, start));
        continue;
      }
    }
    lastNonEmptyEnd = end;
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

function expandRegexReplacement(
  match: RegExpExecArray,
  replacement: string,
  fullInput?: string,
): string {
  const input = fullInput ?? match.input;
  return replacement.replace(/\$(?:\$|&|`|'|<([^>]+)>|\d{1,2})/g, (token, groupName?: string) => {
    if (groupName !== undefined) {
      if (match.groups && Object.prototype.hasOwnProperty.call(match.groups, groupName)) {
        return match.groups[groupName] ?? "";
      }
      return token;
    }
    if (token === "$$") return "$";
    if (token === "$&") return match[0];
    if (token === "$`") return input.slice(0, match.index);
    if (token === "$'") return input.slice(match.index + match[0].length);
    const groupNum = Number(token.slice(1));
    if (groupNum >= 1 && groupNum < match.length) {
      return match[groupNum] ?? "";
    }
    if (token.length === 3) {
      const singleGroup = Number(token[1]);
      if (singleGroup >= 1 && singleGroup < match.length) {
        return (match[singleGroup] ?? "") + token[2];
      }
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
  rangeTo?: number,
): string {
  if (!options?.regex) {
    return content.slice(0, match.start) + replacement + content.slice(match.end);
  }
  if (shouldNormalizeCrlfForRegex(content, query, options)) {
    const view = buildCrlfNormalizedView(content);
    const lfStart = rawOffsetToLfCrlf(view, match.start);
    const lfEnd = rawOffsetToLfCrlf(view, match.end);
    const lfMatch: TextMatch = {
      ...match,
      start: lfStart,
      end: lfEnd,
      text: view.lfText.slice(lfStart, lfEnd),
    };
    const lfRangeTo =
      typeof rangeTo === "number" && Number.isFinite(rangeTo)
        ? rawOffsetToLfCrlf(view, Math.max(0, Math.min(rangeTo, content.length)))
        : undefined;
    const lfReplaced = replaceSingleOccurrence(
      view.lfText,
      query,
      lfMatch,
      replacement,
      options,
      lfRangeTo,
    );
    const insertedLen = lfReplaced.length - (view.lfText.length - (lfEnd - lfStart));
    const insertedLf = lfReplaced.slice(lfStart, lfStart + Math.max(0, insertedLen));
    const insertedRaw = insertedLf.replace(/\r?\n/g, "\r\n");
    return content.slice(0, match.start) + insertedRaw + content.slice(match.end);
  }
  const { regex } = compileSearchRegex(query, options);
  if (!regex) return content;

  const tryExpand = (target: string): string | null => {
    let lastNonEmptyEnd = -1;
    let hit: RegExpExecArray | null;
    regex.lastIndex = Math.max(0, Math.min(match.start, target.length));
    while ((hit = regex.exec(target)) !== null) {
      if (hit[0].length === 0) {
        const rawIdx = hit.index;
        if (
          rawIdx !== lastNonEmptyEnd &&
          !isInsideCrlf(content, rawIdx) &&
          !isInsideSurrogatePair(content, rawIdx) &&
          rawIdx === match.start &&
          rawIdx === match.end
        ) {
          const expanded = expandRegexReplacement(hit, replacement, content);
          return content.slice(0, match.start) + expanded + content.slice(match.end);
        }
        if (rawIdx > match.start || rawIdx >= target.length) break;
        regex.lastIndex = advanceZeroLengthIndex(target, rawIdx);
        continue;
      }
      lastNonEmptyEnd = hit.index + hit[0].length;
      if (hit.index === match.start && hit.index + hit[0].length === match.end) {
        const expanded = expandRegexReplacement(hit, replacement, content);
        return content.slice(0, match.start) + expanded + content.slice(match.end);
      }
      if (hit.index > match.start) break;
    }
    return null;
  };

  const useFullRightContext = hasRegexRightContextAssertion(query, options);
  if (!useFullRightContext && typeof rangeTo === "number" && Number.isFinite(rangeTo)) {
    const boundedEnd = Math.max(0, Math.min(rangeTo, content.length));
    if (match.end <= boundedEnd) {
      const boundedMatch = tryExpand(content.slice(0, boundedEnd));
      if (boundedMatch !== null) return boundedMatch;
    }
  }
  const fullMatch = tryExpand(content);
  if (fullMatch !== null) return fullMatch;
  if (useFullRightContext && typeof rangeTo === "number" && Number.isFinite(rangeTo)) {
    const boundedEnd = Math.max(0, Math.min(rangeTo, content.length));
    if (match.end <= boundedEnd) {
      const boundedMatch = tryExpand(content.slice(0, boundedEnd));
      if (boundedMatch !== null) return boundedMatch;
    }
  }
  if (match.end < content.length) {
    const scopedMatch = tryExpand(content.slice(0, Math.max(match.start, match.end)));
    if (scopedMatch !== null) return scopedMatch;
  }
  return content.slice(0, match.start) + replacement + content.slice(match.end);
}

export function replaceAllInText(
  content: string,
  query: string,
  replacement: string,
  options?: PartialSearchOptions,
): { content: string; count: number; error?: string } {
  if (shouldNormalizeCrlfForRegex(content, query, options)) {
    const view = buildCrlfNormalizedView(content);
    const lfRes = replaceAllInText(view.lfText, query, replacement, options);
    if (lfRes.error || lfRes.count === 0) return { content, count: 0, error: lfRes.error };
    return {
      content: lfRes.content.replace(/\r?\n/g, "\r\n"),
      count: lfRes.count,
    };
  }
  const { regex, error } = compileSearchRegex(query, options);
  if (error) return { content, count: 0, error };
  if (!regex) return { content, count: 0 };

  let count = 0;
  let cursor = 0;
  let lastNonEmptyEnd = -1;
  let out = "";
  let hit: RegExpExecArray | null;

  while ((hit = regex.exec(content)) !== null) {
    if (hit[0].length === 0) {
      const rawIdx = hit.index;
      if (
        rawIdx !== lastNonEmptyEnd &&
        !isInsideCrlf(content, rawIdx) &&
        !isInsideSurrogatePair(content, rawIdx)
      ) {
        out += content.slice(cursor, rawIdx);
        out += options?.regex ? expandRegexReplacement(hit, replacement) : replacement;
        cursor = rawIdx;
        count += 1;
      }
      if (rawIdx >= content.length) break;
      regex.lastIndex = advanceZeroLengthIndex(content, rawIdx);
      continue;
    }
    out += content.slice(cursor, hit.index);
    out += options?.regex ? expandRegexReplacement(hit, replacement) : replacement;
    cursor = hit.index + hit[0].length;
    lastNonEmptyEnd = cursor;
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
  if (shouldNormalizeCrlfForRegex(content, query, options)) {
    const view = buildCrlfNormalizedView(content);
    const lfFrom = rawOffsetToLfCrlf(view, from);
    const lfTo = rawOffsetToLfCrlf(view, to);
    const lfRes = replaceAllInRange(view.lfText, lfFrom, lfTo, query, replacement, options);
    if (lfRes.error || lfRes.count === 0) return { content, count: 0, error: lfRes.error };
    // Reconstruct raw string preserving original mixed/CRLF endings outside [from, to]
    const lfTailLen = view.lfText.length - lfTo;
    const replacedSegmentLf = lfRes.content.slice(lfFrom, lfRes.content.length - lfTailLen);
    const replacedSegmentRaw = replacedSegmentLf.replace(/\r?\n/g, "\r\n");
    return {
      content: content.slice(0, from) + replacedSegmentRaw + content.slice(to),
      count: lfRes.count,
    };
  }
  const { regex, error } = compileSearchRegex(query, options);
  if (error) return { content, count: 0, error };
  if (!regex) return { content, count: 0 };

  const hasRightContextAssertion = hasRegexRightContextAssertion(query, options);
  const scanTarget = hasRightContextAssertion ? content : content.slice(0, to);
  let count = 0;
  let cursor = 0;
  let lastNonEmptyEnd = -1;
  let out = "";
  let hit: RegExpExecArray | null;

  // Match starting at `from` while keeping `[0..from]` intact for `^`, `\b`, and lookbehinds,
  // and keeping `[to..]` intact whenever right-context assertions (`$`, `\b`, lookahead) are used.
  regex.lastIndex = from;
  while ((hit = regex.exec(scanTarget)) !== null) {
    if (hit[0].length === 0) {
      const rawIdx = hit.index;
      if (rawIdx > to) break;
      if (
        rawIdx !== lastNonEmptyEnd &&
        !isInsideCrlf(content, rawIdx) &&
        !isInsideSurrogatePair(content, rawIdx) &&
        rawIdx >= from &&
        rawIdx <= to &&
        rawIdx >= cursor &&
        !violatesRightWholeWordBoundary(content, "", rawIdx, to, options)
      ) {
        out += content.slice(cursor, rawIdx);
        out += options?.regex ? expandRegexReplacement(hit, replacement, content) : replacement;
        cursor = rawIdx;
        count += 1;
      }
      if (rawIdx >= to || rawIdx >= scanTarget.length) break;
      regex.lastIndex = advanceZeroLengthIndex(scanTarget, rawIdx);
      continue;
    }
    const start = hit.index;
    const end = start + hit[0].length;
    if (start >= to) break;
    if (
      start >= from &&
      end <= to &&
      !violatesRightWholeWordBoundary(content, hit[0], end, to, options)
    ) {
      lastNonEmptyEnd = end;
      out += content.slice(cursor, start);
      out += options?.regex ? expandRegexReplacement(hit, replacement, content) : replacement;
      cursor = end;
      count += 1;
    } else {
      regex.lastIndex = Math.max(from, advanceZeroLengthIndex(scanTarget, start));
    }
  }

  if (count === 0) return { content, count: 0 };
  out += content.slice(cursor);
  return { content: out, count };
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
      if (match.index >= text.length) break;
      regex.lastIndex = advanceZeroLengthIndex(text, match.index);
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
    let hit: RegExpExecArray | null;
    while ((hit = regex.exec(trimmed)) !== null) {
      if (hit[0].length > 0) {
        matchStart = hit.index;
        matchLen = hit[0].length;
        break;
      }
      if (hit.index >= trimmed.length) break;
      regex.lastIndex = advanceZeroLengthIndex(trimmed, hit.index);
    }
  }

  if (matchStart < 0 || matchStart + matchLen <= maxChars - 12) {
    let end = Math.max(0, maxChars);
    if (isInsideSurrogatePair(trimmed, end)) {
      end -= 1;
    }
    return {
      snippet: trimmed.slice(0, end),
      truncatedStart: false,
      truncatedEnd: end < trimmed.length,
    };
  }

  const leadContext = Math.max(0, Math.min(28, Math.floor((maxChars - matchLen) / 3)));
  const start = Math.max(0, matchStart - leadContext);
  let end = Math.min(trimmed.length, start + maxChars);
  let adjustedStart = Math.max(0, Math.min(matchStart, end - maxChars));
  if (isInsideSurrogatePair(trimmed, adjustedStart)) {
    adjustedStart = adjustedStart === matchStart ? adjustedStart - 1 : adjustedStart + 1;
  }
  if (isInsideSurrogatePair(trimmed, end)) {
    end -= 1;
  }
  if (end < adjustedStart) {
    end = adjustedStart;
  }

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
