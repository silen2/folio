/**
 * Single source of truth for Markdown frontmatter skipping, fenced code block
 * tracking, heading extraction, and heading slug generation.
 * Shared across MarkdownEditor, markdownKnowledge, markdownHelpers, and exportDoc
 * so TOC links, preview heading IDs, outline jumps, and HTML export anchors always match.
 */

export interface MarkdownHeadingItem {
  level: number;
  text: string;
  slug: string;
  line: number;
}

export type FenceContainerStep =
  | { kind: "quote"; count: number }
  | { kind: "list"; minIndent: number };

export interface FenceState {
  inFence: boolean;
  char: "" | "`" | "~";
  length: number;
  quoteDepth?: number;
  minIndent?: number;
  innerMinIndent?: number;
  maxCloseIndent?: number;
  containers?: FenceContainerStep[];
  listIndents?: number[];
  bqBaseIndent?: number;
  bqStates?: IndentedCodeState[];
}

export interface UpdateFenceOptions {
  allowListIndent?: boolean;
  listContentIndent?: number;
  maxListContentIndent?: number;
  listIndents?: readonly number[];
}

export function createFenceState(): FenceState {
  return {
    inFence: false,
    char: "",
    length: 0,
    quoteDepth: 0,
    minIndent: 0,
    innerMinIndent: 0,
    maxCloseIndent: 3,
    containers: [],
    listIndents: [],
    bqBaseIndent: 0,
    bqStates: [],
  };
}

export function countLeadingIndentColumns(line: string): number {
  let cols = 0;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === " ") cols += 1;
    else if (ch === "\t") cols += 4 - (cols % 4);
    else break;
  }
  return cols;
}

export interface IndentedCodeState {
  canStartIndentedCode: boolean;
  inIndentedCode: boolean;
  inList: boolean;
  listContentIndent: number;
  maxListContentIndent: number;
  listIndents: number[];
  inParagraph?: boolean;
  wasInParagraphBeforeLine?: boolean;
  quoteDepth?: number;
  inQuoteParagraph?: boolean;
  wasQuoteDepthBeforeLine?: number;
  wasInQuoteParagraphBeforeLine?: boolean;
}

export function createIndentedCodeState(): IndentedCodeState {
  return {
    canStartIndentedCode: true,
    inIndentedCode: false,
    inList: false,
    listContentIndent: 0,
    maxListContentIndent: 0,
    listIndents: [],
    inParagraph: false,
    wasInParagraphBeforeLine: false,
    quoteDepth: 0,
    inQuoteParagraph: false,
    wasQuoteDepthBeforeLine: 0,
    wasInQuoteParagraphBeforeLine: false,
  };
}

function syncListIndentSummary(state: IndentedCodeState): void {
  if (state.listIndents.length === 0) {
    state.inList = false;
    state.listContentIndent = 0;
    state.maxListContentIndent = 0;
  } else {
    state.inList = true;
    state.listContentIndent = state.listIndents[0];
    state.maxListContentIndent = state.listIndents[state.listIndents.length - 1];
  }
}

export function deepestListIndentAtOrBelow(
  listIndents: readonly number[] | undefined,
  indent: number,
  fallback: number,
): number {
  if (listIndents && listIndents.length > 0) {
    for (let i = listIndents.length - 1; i >= 0; i -= 1) {
      if (listIndents[i] <= indent) return listIndents[i];
    }
  }
  return fallback;
}

export function resetIndentedCodeStateAfterBlock(
  state: IndentedCodeState,
  preserveList = false,
  listContentIndent?: number,
  listIndents?: readonly number[],
): void {
  state.canStartIndentedCode = true;
  state.inIndentedCode = false;
  state.inParagraph = false;
  state.wasInParagraphBeforeLine = false;
  state.quoteDepth = 0;
  state.inQuoteParagraph = false;
  state.wasQuoteDepthBeforeLine = 0;
  state.wasInQuoteParagraphBeforeLine = false;
  if (!preserveList) {
    state.listIndents = [];
    syncListIndentSummary(state);
  } else if (listIndents && listIndents.length > 0) {
    const first = listIndents[0];
    const kept = state.listIndents.filter((li) => li < first);
    for (const li of listIndents) {
      if (li > 0 && (kept.length === 0 || kept[kept.length - 1] < li)) {
        kept.push(li);
      }
    }
    state.listIndents = kept;
    syncListIndentSummary(state);
  } else if (typeof listContentIndent === "number" && listContentIndent > 0) {
    while (
      state.listIndents.length > 0 &&
      state.listIndents[state.listIndents.length - 1] > listContentIndent
    ) {
      state.listIndents.pop();
    }
    if (
      state.listIndents.length === 0 ||
      state.listIndents[state.listIndents.length - 1] < listContentIndent
    ) {
      state.listIndents.push(listContentIndent);
    }
    syncListIndentSummary(state);
  }
}

export function markReferenceLinkDefConsumed(state: IndentedCodeState): void {
  state.inParagraph = false;
  state.inQuoteParagraph = false;
  state.canStartIndentedCode = true;
}

export interface HtmlCommentBlockState {
  inComment: boolean;
  quoteDepth?: number;
  preserveList?: boolean;
  minIndent?: number;
}

export function createHtmlCommentBlockState(): HtmlCommentBlockState {
  return { inComment: false, quoteDepth: 0, preserveList: false, minIndent: 0 };
}

/**
 * Tracks CommonMark §4.6 type-2 HTML comment blocks (`<!-- ... -->`), including
 * top-level, blockquote-nested (`> <!--`), list-nested (`    <!--`, `- <!--`),
 * single-line comments, and short forms (`<!-->`, `<!--->`).
 * Automatically resets `indentState` when a comment opens/closes so subsequent
 * indented code blocks and list terminations match CommonMark.
 */
export function advanceHtmlCommentBlockState(
  line: string,
  state: HtmlCommentBlockState,
  indentState?: IndentedCodeState,
): boolean {
  if (state.inComment) {
    const reqQuote = state.quoteDepth ?? 0;
    const minIndent = state.minIndent ?? 0;
    const prevPreserveList = Boolean(state.preserveList);
    const trimmed = line.trim();
    const lineIndent = countLeadingIndentColumns(line);

    const exitAndReevaluate = (preserveOuter: boolean, keepIndent?: number): boolean => {
      state.inComment = false;
      state.quoteDepth = 0;
      state.preserveList = false;
      state.minIndent = 0;
      if (indentState) {
        resetIndentedCodeStateAfterBlock(indentState, preserveOuter, keepIndent);
      }
      return advanceHtmlCommentBlockState(line, state, indentState);
    };

    if (minIndent > 0 && trimmed !== "" && lineIndent < minIndent) {
      const outerIndent = indentState
        ? deepestListIndentAtOrBelow(indentState.listIndents, lineIndent, 0)
        : 0;
      return exitAndReevaluate(outerIndent > 0, outerIndent || undefined);
    }

    if (reqQuote > 0) {
      if (minIndent > 0 && trimmed === "") {
        return exitAndReevaluate(prevPreserveList, minIndent);
      }
      const quoteProbe = minIndent > 0 ? stripLeadingIndentCols(line, minIndent) : line;
      const { depth } = stripBlockquotePrefixes(quoteProbe, Infinity, minIndent);
      if (depth < reqQuote) {
        return exitAndReevaluate(prevPreserveList, minIndent || undefined);
      }
    }

    if (line.includes("-->")) {
      state.inComment = false;
      state.quoteDepth = 0;
      state.preserveList = false;
      state.minIndent = 0;
      if (indentState) {
        resetIndentedCodeStateAfterBlock(indentState, prevPreserveList, minIndent || undefined);
      }
    }
    return true;
  }

  const indent = countLeadingIndentColumns(line);
  const activeListIndent = indentState?.inList
    ? deepestListIndentAtOrBelow(indentState.listIndents, indent, 0)
    : 0;
  if (indentState) {
    const codeThreshold = activeListIndent > 0 ? activeListIndent + 4 : 4;
    if (indent >= codeThreshold && (indentState.inIndentedCode || indentState.canStartIndentedCode)) {
      return false;
    }
  } else if (indent >= 4) {
    return false;
  }

  let cur = line;
  let quoteDepth = 0;
  let minIndent = 0;
  let hasList = false;
  let colBase = 0;

  if (
    activeListIndent > 0 &&
    indent >= activeListIndent &&
    indent <= activeListIndent + 3
  ) {
    hasList = true;
    minIndent = activeListIndent;
    let idx = 0;
    while (idx < line.length && (line[idx] === " " || line[idx] === "\t")) idx += 1;
    cur = line.slice(idx);
    colBase = indent;
  }

  let progress = true;
  while (progress) {
    progress = false;
    const stripped = stripBlockquotePrefixes(cur, Infinity, colBase);
    if (stripped.depth > 0) {
      quoteDepth += stripped.depth;
      cur = stripped.rest;
      colBase = stripped.endCol;
      progress = true;
    }
    const lm = LIST_MARKER_MATCH_RE.exec(cur);
    if (lm && !BLOCK_BOUNDARY_LINE_RE.test(cur)) {
      const markerEndCols = colBase + lm[1].length;
      let wsCols = 0;
      let c = markerEndCols;
      for (let k = 0; k < lm[2].length; k += 1) {
        const step = lm[2][k] === "\t" ? 4 - (c % 4) : 1;
        wsCols += step;
        c += step;
      }
      if (wsCols > 0 && wsCols < 5) {
        const contentCols = computeListItemContentIndent(cur, colBase);
        cur = cur.slice(lm[0].length);
        colBase = contentCols;
        hasList = true;
        if (quoteDepth === 0) {
          minIndent = Math.max(minIndent, contentCols);
        }
        progress = true;
      }
    }
  }

  const openMatch = /^ {0,3}<!--/.exec(cur);
  if (!openMatch) return false;

  const preserveList = hasList && minIndent > 0;
  const closedSameLine = cur.indexOf("-->", openMatch[0].length - 2) >= 0;
  if (!closedSameLine) {
    state.inComment = true;
    state.quoteDepth = quoteDepth;
    state.preserveList = preserveList;
    state.minIndent = minIndent;
  }
  if (indentState) {
    resetIndentedCodeStateAfterBlock(indentState, preserveList, minIndent || undefined);
  }
  return true;
}

export interface InlineHtmlCommentState {
  inInlineComment: boolean;
  quoteDepth?: number;
  minIndent?: number;
  noCloseBeforeLine?: number;
}

export function createInlineHtmlCommentState(): InlineHtmlCommentState {
  return {
    inInlineComment: false,
    quoteDepth: 0,
    minIndent: 0,
    noCloseBeforeLine: undefined,
  };
}

export function resetInlineHtmlCommentState(state: InlineHtmlCommentState): void {
  state.inInlineComment = false;
  state.quoteDepth = 0;
  state.minIndent = 0;
  state.noCloseBeforeLine = undefined;
}

/**
 * Masks both inline code spans (CommonMark §6.1) and inline math spans (`$$...$$` / `$...$`,
 * honoring backslash parity so `\\$...$` IS math while `\$...$` is literal `$`) with spaces
 * in strictly O(n) time so downstream scanners never misparse `<!--` inside code or math.
 */
function maskInlineCodeAndMath(line: string): string {
  const codeMasked = maskInlineCodeSpans(line);
  if (!codeMasked.includes("$")) return codeMasked;

  let out = "";
  let i = 0;
  const len = codeMasked.length;
  let noMoreDouble = false;
  let noMoreSingle = false;

  while (i < len) {
    if (codeMasked[i] !== "$" || isEscapedAt(codeMasked, i)) {
      out += codeMasked[i];
      i += 1;
      continue;
    }

    if (codeMasked[i + 1] === "$") {
      if (!noMoreDouble) {
        let j = i + 2;
        let closeIdx = -1;
        while (j + 1 < len) {
          if (codeMasked[j] === "$" && codeMasked[j + 1] === "$" && !isEscapedAt(codeMasked, j)) {
            if (j > i + 2) {
              closeIdx = j;
              break;
            }
          }
          j += 1;
        }
        if (closeIdx >= 0) {
          out += " ".repeat(closeIdx + 2 - i);
          i = closeIdx + 2;
          continue;
        }
        noMoreDouble = true;
      }
      out += "$$";
      i += 2;
      continue;
    }

    if (!noMoreSingle && i + 1 < len && !/\s/.test(codeMasked[i + 1])) {
      let j = i + 1;
      let closeIdx = -1;
      while (j < len) {
        if (codeMasked[j] === "$") {
          if (isEscapedAt(codeMasked, j)) {
            j += 1;
            continue;
          }
          // Per remark-math / KaTeX, a single-`$` opener must never close on any `$` of a `$$` run
          if (codeMasked[j + 1] === "$") {
            while (j < len && codeMasked[j] === "$") j += 1;
            continue;
          }
          if (j > i + 1 && !/\s/.test(codeMasked[j - 1])) {
            closeIdx = j;
            break;
          }
        }
        j += 1;
      }
      if (closeIdx >= 0) {
        out += " ".repeat(closeIdx + 1 - i);
        i = closeIdx + 1;
        continue;
      }
      noMoreSingle = true;
    }

    out += "$";
    i += 1;
  }

  return out;
}

/**
 * Scans a prose line (outside inline code spans and inline math) for an unclosed CommonMark §6.6
 * inline HTML comment opener (`<!--` not escaped by an odd number of backslashes and not closed
 * on the same line by `<!-->`, `<!--->`, or `-->`). Returns the index of `<!--` or -1.
 */
export function findUnclosedInlineHtmlCommentStart(line: string): number {
  if (!line.includes("<!--")) return -1;
  const masked = maskInlineCodeAndMath(line);
  let pos = 0;
  while (pos < masked.length) {
    const openIdx = masked.indexOf("<!--", pos);
    if (openIdx < 0) return -1;
    if (isEscapedAt(masked, openIdx)) {
      pos = openIdx + 1;
      continue;
    }
    if (masked[openIdx + 4] === ">") {
      pos = openIdx + 5;
      continue;
    }
    if (masked.startsWith("->", openIdx + 4)) {
      pos = openIdx + 6;
      continue;
    }
    const closeIdx = masked.indexOf("-->", openIdx + 4);
    if (closeIdx < 0) return openIdx;
    pos = closeIdx + 3;
  }
  return -1;
}

function isInlineCommentBlockInterrupt(probe: string): boolean {
  if (probe.trim() === "") return true;
  if (/^ {0,3}(?:`{3,}|~{3,}|>|#{1,6}(?:[ \t]|$)|\$\$)/.test(probe)) return true;
  if (/^ {0,3}(?:=+|-+)[ \t]*$/.test(probe)) return true;
  // CommonMark §5.2: a list item can interrupt a paragraph ONLY if non-empty and (if ordered) start number is 1
  if (/^ {0,3}(?:[-*+]|1[.)])[ \t]+\S/.test(probe)) return true;
  if (BLOCK_BOUNDARY_LINE_RE.test(probe)) return true;
  return false;
}

function detectInlineCommentContainer(line: string): {
  minIndent: number;
  quoteDepth: number;
  innerStart: string;
} {
  const topQuote = stripBlockquotePrefixes(line);
  if (topQuote.depth > 0) {
    return { minIndent: 0, quoteDepth: topQuote.depth, innerStart: topQuote.rest };
  }
  // Handle list-prefixed blockquote lines like `- > Hello <!--`
  let cur = line;
  let colBase = 0;
  let minIndent = 0;
  while (LIST_ITEM_LINE_RE.test(cur) && !BLOCK_BOUNDARY_LINE_RE.test(cur)) {
    const lm = LIST_MARKER_MATCH_RE.exec(cur);
    if (!lm || !lm[2]) break;
    const markerEndCols = colBase + lm[1].length;
    let wsCols = 0;
    for (let k = 0; k < lm[2].length; k += 1) {
      wsCols += lm[2][k] === "\t" ? 4 - ((markerEndCols + wsCols) % 4) : 1;
    }
    if (wsCols >= 5) break;
    const nextContent = computeListItemContentIndent(cur, colBase);
    colBase = nextContent;
    minIndent = nextContent;
    cur = cur.slice(lm[0].length);
  }
  if (minIndent > 0) {
    const nestedQuote = stripBlockquotePrefixes(cur, Infinity, colBase);
    if (nestedQuote.depth > 0) {
      return { minIndent, quoteDepth: nestedQuote.depth, innerStart: nestedQuote.rest };
    }
  }
  return { minIndent: 0, quoteDepth: 0, innerStart: cur };
}

function stripInlineCommentContainer(
  line: string,
  minIndent: number,
  quoteDepth: number,
): { probe: string; rawOffset: number } {
  let rawOffset = 0;
  let cur = line;
  let startCol = 0;

  if (minIndent > 0 && countLeadingIndentColumns(line) >= minIndent) {
    let cols = 0;
    let idx = 0;
    while (idx < line.length && cols < minIndent) {
      if (line[idx] === " ") cols += 1;
      else if (line[idx] === "\t") cols += 4 - (cols % 4);
      else break;
      idx += 1;
    }
    rawOffset = idx;
    const leftover = cols > minIndent ? " ".repeat(cols - minIndent) : "";
    cur = leftover + line.slice(idx);
    startCol = minIndent;
  }

  if (quoteDepth > 0) {
    const q = stripBlockquotePrefixes(cur, quoteDepth, startCol);
    if (q.depth > 0) {
      // Advance rawOffset past the exact raw characters consumed by stripBlockquotePrefixes
      if (minIndent > 0 && rawOffset > 0) {
        // Re-measure raw offset on the original slice when leftover spaces existed
        const rawSlice = line.slice(rawOffset);
        const qRaw = stripBlockquotePrefixes(rawSlice, quoteDepth, startCol);
        rawOffset += qRaw.rawOffset;
      } else {
        rawOffset = q.rawOffset;
      }
      return { probe: q.rest, rawOffset };
    }
  }

  return { probe: cur, rawOffset };
}

function hasInlineHtmlCommentCloseBeforeParagraphEnd(
  lines: readonly string[] | undefined,
  lineIndex: number | undefined,
  minIndent: number,
  quoteDepth: number,
  state: InlineHtmlCommentState,
): boolean {
  if (!lines || lineIndex === undefined) {
    // Backwards-compatible fallback when caller did not pass document lines
    return true;
  }
  if (state.noCloseBeforeLine !== undefined && lineIndex < state.noCloseBeforeLine) {
    return false;
  }
  for (let j = lineIndex + 1; j < lines.length; j += 1) {
    const { probe } = stripInlineCommentContainer(lines[j], minIndent, quoteDepth);
    if (isInlineCommentBlockInterrupt(probe)) {
      state.noCloseBeforeLine = j;
      return false;
    }
    if (probe.includes("-->")) {
      return true;
    }
  }
  state.noCloseBeforeLine = lines.length;
  return false;
}

/**
 * Splits a single line against an active CommonMark §6.6 mid-line inline HTML comment state.
 * Supports blockquote-prefixed multiline inline comments (`> Hello <!--\n> ...\n> -->`),
 * ignores escaped `\<!--` and inline math `$a <!-- b$`, and (when `lines` + `lineIndex` are
 * provided) verifies in O(n) amortized time that a matching `-->` exists before the paragraph
 * ends so unclosed `<!--` remains literal prose per CommonMark §6.6.
 */
export function partitionLineForInlineHtmlComment(
  line: string,
  state: InlineHtmlCommentState,
  lines?: readonly string[],
  lineIndex?: number,
): {
  skipEntireLine: boolean;
  prefixVerbatim: string;
  prose: string;
  suffixVerbatim: string;
} {
  if (state.inInlineComment) {
    const reqMinIndent = state.minIndent ?? 0;
    const reqQuote = state.quoteDepth ?? 0;
    const { probe, rawOffset } = stripInlineCommentContainer(line, reqMinIndent, reqQuote);

    if (isInlineCommentBlockInterrupt(probe)) {
      state.inInlineComment = false;
      state.quoteDepth = 0;
      state.minIndent = 0;
    } else {
      const closeIdx = line.indexOf("-->", rawOffset);
      if (closeIdx < 0) {
        return { skipEntireLine: true, prefixVerbatim: line, prose: "", suffixVerbatim: "" };
      }
      state.inInlineComment = false;
      state.quoteDepth = 0;
      state.minIndent = 0;
      const prefixVerbatim = line.slice(0, closeIdx + 3);
      const afterClose = line.slice(closeIdx + 3);
      const nextOpen = findUnclosedInlineHtmlCommentStart(afterClose);
      if (
        nextOpen >= 0 &&
        hasInlineHtmlCommentCloseBeforeParagraphEnd(lines, lineIndex, reqMinIndent, reqQuote, state)
      ) {
        state.inInlineComment = true;
        state.minIndent = reqMinIndent;
        state.quoteDepth = reqQuote;
        return {
          skipEntireLine: false,
          prefixVerbatim,
          prose: afterClose.slice(0, nextOpen),
          suffixVerbatim: afterClose.slice(nextOpen),
        };
      }
      return { skipEntireLine: false, prefixVerbatim, prose: afterClose, suffixVerbatim: "" };
    }
  }

  const openIdx = findUnclosedInlineHtmlCommentStart(line);
  if (openIdx >= 0) {
    const container = detectInlineCommentContainer(line);
    // Single-line ATX headings cannot span multiple lines for inline HTML comments
    const isSingleLineAtxHeading = /^ {0,3}#{1,6}(?:[ \t]|$)/.test(container.innerStart);
    if (
      !isSingleLineAtxHeading &&
      hasInlineHtmlCommentCloseBeforeParagraphEnd(
        lines,
        lineIndex,
        container.minIndent,
        container.quoteDepth,
        state,
      )
    ) {
      state.inInlineComment = true;
      state.minIndent = container.minIndent;
      state.quoteDepth = container.quoteDepth;
      return {
        skipEntireLine: false,
        prefixVerbatim: "",
        prose: line.slice(0, openIdx),
        suffixVerbatim: line.slice(openIdx),
      };
    }
  }
  return { skipEntireLine: false, prefixVerbatim: "", prose: line, suffixVerbatim: "" };
}

const LIST_ITEM_LINE_RE = /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;
const LIST_MARKER_MATCH_RE = /^( {0,3}(?:[-*+]|\d{1,9}[.)]))([ \t]+|$)/;
const BLOCK_BOUNDARY_LINE_RE =
  /^\s{0,3}(?:#{1,6}(?:\s|$)|(?:-\s*){3,}$|(?:\*\s*){3,}$|(?:_\s*){3,}$)/;

function computeListItemContentIndent(line: string, baseCols = 0): number {
  const m = LIST_MARKER_MATCH_RE.exec(line);
  if (!m) return baseCols + 2;
  const markerEnd = baseCols + m[1].length;
  const ws = m[2];
  if (!ws || m[0].length === line.length) return markerEnd + 1;
  let cols = markerEnd;
  for (let i = 0; i < ws.length; i += 1) {
    cols += ws[i] === "\t" ? 4 - (cols % 4) : 1;
  }
  // Per CommonMark §5.2, 5+ spaces after marker starts an indented code block inside the item, so content column is markerEnd + 1
  return cols - markerEnd >= 5 ? markerEnd + 1 : cols;
}

export function stripLeadingIndentCols(line: string, targetCols: number): string {
  let cols = 0;
  let idx = 0;
  while (idx < line.length && cols < targetCols) {
    if (line[idx] === " ") cols += 1;
    else if (line[idx] === "\t") cols += 4 - (cols % 4);
    else break;
    idx += 1;
  }
  const leftover = cols > targetCols ? " ".repeat(cols - targetCols) : "";
  return leftover + line.slice(idx);
}

function doesBlockquoteLineLeaveOpenParagraph(
  bqRest: string,
  bqDepth: number,
  prevQuoteDepth: number,
  wasInQuoteParagraph: boolean,
): boolean {
  if (bqRest.trim() === "") return false;
  const innerIndent = countLeadingIndentColumns(bqRest);
  if (innerIndent >= 4) {
    return wasInQuoteParagraph && bqDepth === prevQuoteDepth;
  }
  if (
    wasInQuoteParagraph &&
    bqDepth === prevQuoteDepth &&
    /^ {0,3}(?:=+|-+)[ \t]*$/.test(bqRest)
  ) {
    return false;
  }
  if (BLOCK_BOUNDARY_LINE_RE.test(bqRest)) return false;
  if (/^ {0,3}(?:`{3,}|~{3,})/.test(bqRest)) return false;
  if (LIST_ITEM_LINE_RE.test(bqRest)) {
    let cur = bqRest;
    let curBase = 0;
    while (LIST_ITEM_LINE_RE.test(cur) && !BLOCK_BOUNDARY_LINE_RE.test(cur)) {
      const lm = LIST_MARKER_MATCH_RE.exec(cur);
      if (!lm) break;
      const rest = cur.slice(lm[0].length);
      if (!rest.trim()) return false;
      if (lm[2]) {
        const markerEnd = curBase + lm[1].length;
        let wsCols = 0;
        for (let k = 0; k < lm[2].length; k += 1) {
          wsCols += lm[2][k] === "\t" ? 4 - ((markerEnd + wsCols) % 4) : 1;
        }
        if (wsCols >= 5) return false;
        curBase = markerEnd + wsCols;
      } else {
        curBase += lm[1].length + 1;
      }
      cur = rest;
    }
    if (BLOCK_BOUNDARY_LINE_RE.test(cur)) return false;
    if (/^ {0,3}(?:`{3,}|~{3,})/.test(cur)) return false;
    return true;
  }
  return true;
}

/**
 * Advances CommonMark §4.4 indented-code-block tracking for a non-fenced line,
 * including indented code blocks inside list items (`indent >= maxListContentIndent + 4`).
 */
export function advanceIndentedCodeState(line: string, state: IndentedCodeState): boolean {
  const wasInParagraph = Boolean(state.inParagraph);
  const prevQuoteDepth = state.quoteDepth ?? 0;
  const wasInQuoteParagraph = Boolean(state.inQuoteParagraph);
  state.wasInParagraphBeforeLine = wasInParagraph;
  state.wasQuoteDepthBeforeLine = prevQuoteDepth;
  state.wasInQuoteParagraphBeforeLine = wasInQuoteParagraph;

  if (line.trim() === "") {
    state.canStartIndentedCode = true;
    state.inParagraph = false;
    state.quoteDepth = 0;
    state.inQuoteParagraph = false;
    return false;
  }

  const indent = countLeadingIndentColumns(line);
  const wasInIndentedCode = state.inIndentedCode;

  // Pop list items deeper than `indent` BEFORE computing `codeThreshold` when exiting a block/code
  // so a wide list item (`100. item`, contentIndent=5) followed by blank line + 4-space code is
  // properly recognized as a top-level indented code block (`codeThreshold = 4`).
  if (
    state.inList &&
    (state.canStartIndentedCode || wasInIndentedCode) &&
    indent < state.maxListContentIndent
  ) {
    while (state.listIndents.length > 0 && state.listIndents[state.listIndents.length - 1] > indent) {
      state.listIndents.pop();
    }
    syncListIndentSummary(state);
  }

  const codeThreshold = state.inList ? state.maxListContentIndent + 4 : 4;
  if (indent >= codeThreshold) {
    if (state.inIndentedCode || state.canStartIndentedCode) {
      state.inIndentedCode = true;
      state.canStartIndentedCode = false;
      state.inParagraph = false;
      state.quoteDepth = 0;
      state.inQuoteParagraph = false;
      return true;
    }
    state.canStartIndentedCode = false;
    state.inParagraph = true;
    state.quoteDepth = 0;
    state.inQuoteParagraph = false;
    return false;
  }
  state.inIndentedCode = false;

  // Check list item / block starter at top-level or nested inside an active list item
  // (guarding against wide nested list gaps via `indent <= activeListIndent + 3`).
  let listBaseCols = 0;
  let listProbe = line;
  const activeListIndent = state.inList
    ? deepestListIndentAtOrBelow(state.listIndents, indent, 0)
    : 0;
  if (activeListIndent > 0 && indent <= activeListIndent + 3) {
    let idx = 0;
    while (idx < line.length && (line[idx] === " " || line[idx] === "\t")) idx += 1;
    listBaseCols = indent;
    listProbe = line.slice(idx);
  }

  // Setext heading underline (`===` or `---`/`--`/`-`) immediately after a paragraph ends the heading
  // and allows a following 4-space indented code block (CommonMark §4.3 + §4.4).
  // Per CommonMark §4.3, a Setext underline cannot lazily continue a list item (must be >= innermost list indent),
  // so `- item 1\n-` starts a new empty list item rather than acting as a Setext underline!
  if (
    wasInParagraph &&
    /^ {0,3}(?:=+|-+)[ \t]*$/.test(listProbe) &&
    (!state.inList
      ? indent <= 3
      : indent >= state.maxListContentIndent && indent <= state.maxListContentIndent + 3)
  ) {
    state.canStartIndentedCode = true;
    state.inParagraph = false;
    state.quoteDepth = 0;
    state.inQuoteParagraph = false;
  } else if (
    BLOCK_BOUNDARY_LINE_RE.test(listProbe) &&
    (listBaseCols === 0 || indent <= activeListIndent + 3)
  ) {
    if (state.inList) {
      while (state.listIndents.length > 0 && state.listIndents[state.listIndents.length - 1] > indent) {
        state.listIndents.pop();
      }
      syncListIndentSummary(state);
    }
    state.canStartIndentedCode = true;
    state.inParagraph = false;
    state.quoteDepth = 0;
    state.inQuoteParagraph = false;
  } else if (LIST_ITEM_LINE_RE.test(listProbe)) {
    while (state.listIndents.length > 0 && state.listIndents[state.listIndents.length - 1] > indent) {
      state.listIndents.pop();
    }
    // Peel nested same-line list markers (e.g. `- - item` pushes `[2, 4]`) per CommonMark §5.2
    let curProbe = listProbe;
    let curBaseCols = listBaseCols;
    while (LIST_ITEM_LINE_RE.test(curProbe) && !BLOCK_BOUNDARY_LINE_RE.test(curProbe)) {
      const lm = LIST_MARKER_MATCH_RE.exec(curProbe);
      if (!lm) break;
      const nextContentIndent = computeListItemContentIndent(curProbe, curBaseCols);
      state.listIndents.push(nextContentIndent);
      syncListIndentSummary(state);

      const markerRest = curProbe.slice(lm[0].length);
      if (!markerRest.trim()) {
        // Empty list marker (`-` or `1.`) -> next line can start an indented code block inside the item
        state.canStartIndentedCode = true;
        state.inParagraph = false;
        state.quoteDepth = 0;
        state.inQuoteParagraph = false;
        return false;
      }
      if (lm[2]) {
        const markerEnd = curBaseCols + lm[1].length;
        let wsCols = 0;
        for (let k = 0; k < lm[2].length; k += 1) {
          wsCols += lm[2][k] === "\t" ? 4 - ((markerEnd + wsCols) % 4) : 1;
        }
        if (wsCols >= 5) {
          // CommonMark §5.2: 5+ columns of spaces after list marker starts an indented code block inside the item
          state.inIndentedCode = true;
          state.canStartIndentedCode = false;
          state.inParagraph = false;
          state.quoteDepth = 0;
          state.inQuoteParagraph = false;
          return true;
        }
      }
      curBaseCols = nextContentIndent;
      curProbe = markerRest;
    }

    if (BLOCK_BOUNDARY_LINE_RE.test(curProbe)) {
      // ATX heading or thematic break directly inside list item (`- # Heading`, `- ***`)
      state.canStartIndentedCode = true;
      state.inParagraph = false;
      state.quoteDepth = 0;
      state.inQuoteParagraph = false;
    } else if (/^ {0,3}>/.test(curProbe)) {
      const bq = stripBlockquotePrefixes(curProbe, Infinity, curBaseCols);
      const inQuotePara = doesBlockquoteLineLeaveOpenParagraph(
        bq.rest,
        bq.depth,
        prevQuoteDepth,
        wasInQuoteParagraph,
      );
      state.quoteDepth = bq.depth;
      state.inQuoteParagraph = inQuotePara;
      state.canStartIndentedCode = !inQuotePara;
      state.inParagraph = false;
    } else if (/^ {0,3}(?:`{3,}|~{3,})/.test(curProbe)) {
      state.canStartIndentedCode = false;
      state.inParagraph = false;
      state.quoteDepth = 0;
      state.inQuoteParagraph = false;
    } else {
      state.canStartIndentedCode = false;
      state.inParagraph = true;
      state.quoteDepth = 0;
      state.inQuoteParagraph = false;
    }
  } else if (/^ {0,3}>/.test(listProbe)) {
    if (state.inList) {
      while (state.listIndents.length > 0 && state.listIndents[state.listIndents.length - 1] > indent) {
        state.listIndents.pop();
      }
      syncListIndentSummary(state);
    }
    const bq = stripBlockquotePrefixes(listProbe, Infinity, listBaseCols);
    const inQuotePara = doesBlockquoteLineLeaveOpenParagraph(
      bq.rest,
      bq.depth,
      prevQuoteDepth,
      wasInQuoteParagraph,
    );
    state.quoteDepth = bq.depth;
    state.inQuoteParagraph = inQuotePara;
    state.canStartIndentedCode = !inQuotePara;
    state.inParagraph = false;
  } else {
    if ((state.canStartIndentedCode || wasInIndentedCode) && state.inList) {
      while (state.listIndents.length > 0 && state.listIndents[state.listIndents.length - 1] > indent) {
        state.listIndents.pop();
      }
      syncListIndentSummary(state);
    }
    state.canStartIndentedCode = false;
    state.inParagraph = true;
    state.quoteDepth = 0;
    state.inQuoteParagraph = false;
  }
  return false;
}

/**
 * Strips up to `maxDepth` CommonMark §5.1 blockquote markers (`>`), accurately applying
 * CommonMark §2.2 virtual tab expansion from `startCol` so `>\t  ` yields 4 leading spaces
 * (indented code). Runs in strictly O(n) linear time with zero regex backtracking.
 */
export function stripBlockquotePrefixes(
  line: string,
  maxDepth = Infinity,
  startCol = 0,
): { depth: number; rest: string; endCol: number; rawOffset: number } {
  let pos = 0;
  let col = startCol;
  let depth = 0;
  let virtualSpaces = 0;
  const len = line.length;

  while (depth < maxDepth) {
    const savedPos = pos;
    const savedCol = col;
    const savedVirtual = virtualSpaces;

    let leadSpaces = virtualSpaces;
    virtualSpaces = 0;
    while (pos < len && (line[pos] === " " || line[pos] === "\t")) {
      const step = line[pos] === "\t" ? 4 - (col % 4) : 1;
      leadSpaces += step;
      col += step;
      pos += 1;
      if (leadSpaces > 3) break;
    }

    if (leadSpaces <= 3 && pos < len && line[pos] === ">") {
      depth += 1;
      pos += 1;
      col += 1;
      if (pos < len && line[pos] === " ") {
        pos += 1;
        col += 1;
      } else if (pos < len && line[pos] === "\t") {
        const tabWidth = 4 - (col % 4);
        virtualSpaces = tabWidth - 1;
        col += tabWidth;
        pos += 1;
      }
      continue;
    }

    pos = savedPos;
    col = savedCol;
    virtualSpaces = savedVirtual;
    break;
  }

  if (depth === 0) {
    return { depth: 0, rest: line, endCol: startCol, rawOffset: 0 };
  }

  let expandedLead = virtualSpaces;
  let scanPos = pos;
  let scanCol = col;
  let sawLeadingTab = false;
  while (scanPos < len && (line[scanPos] === " " || line[scanPos] === "\t")) {
    if (line[scanPos] === "\t") {
      sawLeadingTab = true;
      const step = 4 - (scanCol % 4);
      expandedLead += step;
      scanCol += step;
    } else {
      expandedLead += 1;
      scanCol += 1;
    }
    scanPos += 1;
  }

  const rest =
    virtualSpaces > 0 || sawLeadingTab
      ? " ".repeat(expandedLead) + line.slice(scanPos)
      : line.slice(pos);

  return { depth, rest, endCol: col - virtualSpaces, rawOffset: pos };
}

function pushContainerStep(containers: FenceContainerStep[], step: FenceContainerStep): void {
  const prev = containers[containers.length - 1];
  if (step.kind === "quote" && prev?.kind === "quote") {
    prev.count += step.count;
  } else {
    containers.push(step);
  }
}

function matchListPrefixedFenceOpener(
  rest: string,
  startCol: number,
  outerQuoteDepth: number,
  enclosingListIndents?: readonly number[],
  outerListPrefixIndent = 0,
): {
  char: "`" | "~";
  length: number;
  containers: FenceContainerStep[];
  indentBeforeQuote: number;
  indentAfterQuote: number;
  extraQuoteDepth: number;
  listIndents: number[];
  innerListIndents: number[];
} | null {
  let cur = rest;
  let curStartCol = startCol;
  let localColBase = 0;
  let pendingListIndents: number[] = [];
  let outerListIndents: number[] = outerListPrefixIndent > 0 ? [outerListPrefixIndent] : [];
  let innerListIndents: number[] = [];
  let strippedEnclosingList = false;
  const containers: FenceContainerStep[] = [];
  if (outerListPrefixIndent > 0) {
    containers.push({ kind: "list", minIndent: outerListPrefixIndent });
  }
  if (outerQuoteDepth > 0) {
    containers.push({ kind: "quote", count: outerQuoteDepth });
  }

  const restIndent = countLeadingIndentColumns(cur);
  const activeEnclosing = enclosingListIndents?.length
    ? deepestListIndentAtOrBelow(enclosingListIndents, restIndent, 0)
    : 0;
  if (
    activeEnclosing > 0 &&
    restIndent >= activeEnclosing &&
    restIndent <= activeEnclosing + 3
  ) {
    let idx = 0;
    while (idx < cur.length && (cur[idx] === " " || cur[idx] === "\t")) {
      idx += 1;
    }
    localColBase = restIndent;
    pendingListIndents = (enclosingListIndents ?? []).filter((li) => li <= activeEnclosing);
    if (pendingListIndents.length === 0) pendingListIndents = [activeEnclosing];
    cur = cur.slice(idx);
    strippedEnclosingList = true;
  }

  let matchedMarker = false;
  let extraQuoteDepth = 0;
  while (true) {
    const m = LIST_MARKER_MATCH_RE.exec(cur);
    if (m && m[2]) {
      const markerEnd = curStartCol + localColBase + m[1].length;
      let colsAfterMarker = 0;
      for (let i = 0; i < m[2].length; i += 1) {
        colsAfterMarker += m[2][i] === "\t" ? 4 - ((markerEnd + colsAfterMarker) % 4) : 1;
      }
      // CommonMark §5.2: 5+ columns of spaces after list marker starts an indented code block, not a fence
      if (colsAfterMarker >= 5) return null;
      const stepCols = m[1].length + colsAfterMarker;
      localColBase += stepCols;
      // Preserve ALL nested same-line list indents (e.g. `- - ```js` -> [2, 4], `100. - ```js` -> [5, 7])
      if (
        pendingListIndents.length === 0 ||
        pendingListIndents[pendingListIndents.length - 1] < localColBase
      ) {
        pendingListIndents.push(localColBase);
      }
      cur = cur.slice(m[0].length);
      matchedMarker = true;
      continue;
    }
    if (matchedMarker || strippedEnclosingList) {
      const q = stripBlockquotePrefixes(cur, 1, curStartCol + localColBase);
      if (q.depth > 0) {
        if (pendingListIndents.length > 0) {
          const deepest = pendingListIndents[pendingListIndents.length - 1];
          pushContainerStep(containers, { kind: "list", minIndent: deepest });
          if (outerQuoteDepth === 0 && extraQuoteDepth === 0) {
            outerListIndents = [...pendingListIndents];
          }
        }
        pushContainerStep(containers, { kind: "quote", count: q.depth });
        extraQuoteDepth += q.depth;
        curStartCol = q.endCol;
        localColBase = 0;
        pendingListIndents = [];
        cur = q.rest;
        continue;
      }
    }
    break;
  }

  if (!matchedMarker && extraQuoteDepth === 0) return null;
  if (countLeadingIndentColumns(cur) > 3) return null;
  const trimmed = cur.trim();
  const open = trimmed.match(/^(`{3,}|~{3,})/);
  if (!open) return null;
  const ch = open[1][0] as "`" | "~";
  if (ch === "`" && trimmed.slice(open[1].length).includes("`")) {
    return null;
  }

  if (pendingListIndents.length > 0) {
    const deepest = pendingListIndents[pendingListIndents.length - 1];
    pushContainerStep(containers, { kind: "list", minIndent: deepest });
    if (outerQuoteDepth === 0 && extraQuoteDepth === 0) {
      outerListIndents = [...pendingListIndents];
    } else {
      innerListIndents = [...pendingListIndents];
    }
  }

  const indentBeforeQuote = containers[0]?.kind === "list" ? containers[0].minIndent : 0;
  const lastStep = containers[containers.length - 1];
  const indentAfterQuote =
    (outerQuoteDepth > 0 || extraQuoteDepth > 0) && lastStep?.kind === "list"
      ? lastStep.minIndent
      : 0;

  return {
    char: ch,
    length: open[1].length,
    containers,
    indentBeforeQuote,
    indentAfterQuote,
    extraQuoteDepth,
    listIndents: outerListIndents,
    innerListIndents,
  };
}

function resetFenceFields(state: FenceState): void {
  state.inFence = false;
  state.char = "";
  state.length = 0;
  state.quoteDepth = 0;
  state.minIndent = 0;
  state.innerMinIndent = 0;
  state.maxCloseIndent = 3;
  state.containers = [];
  state.listIndents = [];
}

function buildEffectiveFenceContainers(state: FenceState): FenceContainerStep[] {
  if (state.containers && state.containers.length > 0) {
    return state.containers;
  }
  const synthesized: FenceContainerStep[] = [];
  if ((state.minIndent ?? 0) > 0) {
    synthesized.push({ kind: "list", minIndent: state.minIndent! });
  }
  if ((state.quoteDepth ?? 0) > 0) {
    synthesized.push({ kind: "quote", count: state.quoteDepth! });
  }
  if ((state.innerMinIndent ?? 0) > 0) {
    synthesized.push({ kind: "list", minIndent: state.innerMinIndent! });
  }
  return synthesized;
}

function getEffectiveOptionListIndents(options?: UpdateFenceOptions): readonly number[] | undefined {
  if (!options?.allowListIndent) return undefined;
  if (options.listIndents && options.listIndents.length > 0) {
    return options.listIndents;
  }
  const base = Math.max(2, options.listContentIndent ?? 2);
  const max = Math.max(base, options.maxListContentIndent ?? base);
  return max > base ? [base, max] : [base];
}

function ensureBqStateAt(
  state: FenceState,
  baseIndent: number,
  depth: number,
): IndentedCodeState {
  let states = state.bqStates ?? [];
  if ((state.bqBaseIndent ?? 0) !== baseIndent) {
    states = [];
    state.bqBaseIndent = baseIndent;
  } else if (states.length > depth) {
    states = states.slice(0, depth);
  } else {
    states = [...states];
  }
  while (states.length < depth) {
    states.push(createIndentedCodeState());
  }
  state.bqStates = states;
  return states[depth - 1];
}

function advanceBqListTrackerLine(rest: string, bqState: IndentedCodeState): void {
  if (/^ {0,3}<!--/.test(rest)) {
    const indent = countLeadingIndentColumns(rest);
    const active = bqState.inList ? deepestListIndentAtOrBelow(bqState.listIndents, indent, 0) : 0;
    resetIndentedCodeStateAfterBlock(bqState, active > 0, active || undefined);
    return;
  }
  advanceIndentedCodeState(rest, bqState);
}

/**
 * Updates fenced code block state per CommonMark §4.5 rules, including fences nested
 * inside blockquotes (`> ``` `), blockquote-nested lists (`> - l1\n>   - l2\n>     ```js`),
 * indented inside list items (`allowListIndent`), and opened directly on list/quote lines
 * (`- ```lang`, `1. ```lang`, `- > ```lang`, `- > - ```lang`, `> 100. > ```lang`).
 * Returns true if this line opened or closed a fence.
 */
export function updateFenceState(
  line: string,
  state: FenceState,
  options?: UpdateFenceOptions,
): boolean {
  const { depth, rest, endCol } = stripBlockquotePrefixes(line);

  if (!state.inFence) {
    const optionListIndents = getEffectiveOptionListIndents(options);
    const rawIndent = countLeadingIndentColumns(line);
    const activeListIndent = optionListIndents
      ? deepestListIndentAtOrBelow(optionListIndents, rawIndent, 0)
      : 0;
    const isListNested =
      activeListIndent > 0 && rawIndent >= activeListIndent && rawIndent <= activeListIndent + 3;

    // Check list-nested blockquotes BEFORE top-level `depth > 0` so 2–3 space outer lists
    // (`- > - l1\n  >     - l2\n  >       ```js` and `100. item\n     > - l1\n     >   - l2\n     >     ```js`)
    // preserve their exact `activeListIndent` container & `bqStates` key!
    if (isListNested) {
      const afterList = stripLeadingIndentCols(line, activeListIndent);
      const innerQ = stripBlockquotePrefixes(afterList, Infinity, activeListIndent);
      if (innerQ.depth > 0) {
        const bqState = ensureBqStateAt(state, activeListIndent, innerQ.depth);
        const innerIndent = countLeadingIndentColumns(innerQ.rest);
        const activeBqListIndent = bqState.inList
          ? deepestListIndentAtOrBelow(bqState.listIndents, innerIndent, 0)
          : 0;
        const isBqListNested =
          activeBqListIndent > 0 &&
          innerIndent >= activeBqListIndent &&
          innerIndent <= activeBqListIndent + 3;
        const outerIndentsAtActive = optionListIndents
          ? optionListIndents.filter((li) => li <= activeListIndent)
          : [activeListIndent];

        if (isBqListNested || innerIndent <= 3) {
          const trimmed = innerQ.rest.trim();
          const open = trimmed.match(/^(`{3,}|~{3,})/);
          if (open) {
            const ch = open[1][0] as "`" | "~";
            if (ch === "`" && trimmed.slice(open[1].length).includes("`")) {
              return false;
            }
            const containers: FenceContainerStep[] = [
              { kind: "list", minIndent: activeListIndent },
              { kind: "quote", count: innerQ.depth },
            ];
            if (isBqListNested) {
              containers.push({ kind: "list", minIndent: activeBqListIndent });
            }
            state.inFence = true;
            state.char = ch;
            state.length = open[1].length;
            state.quoteDepth = innerQ.depth;
            state.minIndent = activeListIndent;
            state.innerMinIndent = isBqListNested ? activeBqListIndent : 0;
            state.maxCloseIndent = isBqListNested ? activeBqListIndent + 3 : 3;
            state.containers = containers;
            state.listIndents = outerIndentsAtActive;
            resetIndentedCodeStateAfterBlock(
              bqState,
              isBqListNested,
              isBqListNested ? activeBqListIndent : undefined,
            );
            return true;
          }
        }

        const listQuoteInline = matchListPrefixedFenceOpener(
          innerQ.rest,
          innerQ.endCol,
          innerQ.depth,
          bqState.inList ? bqState.listIndents : undefined,
          activeListIndent,
        );
        if (listQuoteInline) {
          state.inFence = true;
          state.char = listQuoteInline.char;
          state.length = listQuoteInline.length;
          state.quoteDepth = innerQ.depth + listQuoteInline.extraQuoteDepth;
          state.minIndent = activeListIndent;
          state.innerMinIndent = listQuoteInline.indentAfterQuote;
          state.maxCloseIndent = Math.max(listQuoteInline.indentAfterQuote + 3, 3);
          state.containers = listQuoteInline.containers;
          state.listIndents = outerIndentsAtActive;
          if (listQuoteInline.extraQuoteDepth === 0 && listQuoteInline.innerListIndents.length > 0) {
            resetIndentedCodeStateAfterBlock(
              bqState,
              true,
              listQuoteInline.indentAfterQuote,
              listQuoteInline.innerListIndents,
            );
          }
          return true;
        }

        advanceBqListTrackerLine(innerQ.rest, bqState);
        return false;
      }
    }

    const indent = countLeadingIndentColumns(rest);

    // Track blockquote-nested lists for top-level quotes (`> - l1\n>   - l2\n>     ```js`)
    if (depth > 0) {
      const bqState = ensureBqStateAt(state, 0, depth);
      const activeBqListIndent = bqState.inList
        ? deepestListIndentAtOrBelow(bqState.listIndents, indent, 0)
        : 0;
      const isBqListNested =
        activeBqListIndent > 0 && indent >= activeBqListIndent && indent <= activeBqListIndent + 3;

      if (isBqListNested || indent <= 3) {
        const trimmed = rest.trim();
        const open = trimmed.match(/^(`{3,}|~{3,})/);
        if (open) {
          const ch = open[1][0] as "`" | "~";
          if (ch === "`" && trimmed.slice(open[1].length).includes("`")) {
            return false;
          }
          const containers: FenceContainerStep[] = [{ kind: "quote", count: depth }];
          if (isBqListNested) {
            containers.push({ kind: "list", minIndent: activeBqListIndent });
          }
          state.inFence = true;
          state.char = ch;
          state.length = open[1].length;
          state.quoteDepth = depth;
          state.minIndent = 0;
          state.innerMinIndent = isBqListNested ? activeBqListIndent : 0;
          state.maxCloseIndent = isBqListNested ? activeBqListIndent + 3 : 3;
          state.containers = containers;
          state.listIndents = [];
          resetIndentedCodeStateAfterBlock(
            bqState,
            isBqListNested,
            isBqListNested ? activeBqListIndent : undefined,
          );
          return true;
        }
      }

      const listInlineFence = matchListPrefixedFenceOpener(
        rest,
        endCol,
        depth,
        bqState.inList ? bqState.listIndents : undefined,
      );
      if (listInlineFence) {
        state.inFence = true;
        state.char = listInlineFence.char;
        state.length = listInlineFence.length;
        state.quoteDepth = depth + listInlineFence.extraQuoteDepth;
        state.minIndent = 0;
        state.innerMinIndent = listInlineFence.indentAfterQuote;
        state.maxCloseIndent = Math.max(listInlineFence.indentAfterQuote + 3, 3);
        state.containers = listInlineFence.containers;
        state.listIndents = [];
        if (listInlineFence.extraQuoteDepth === 0 && listInlineFence.innerListIndents.length > 0) {
          resetIndentedCodeStateAfterBlock(
            bqState,
            true,
            listInlineFence.indentAfterQuote,
            listInlineFence.innerListIndents,
          );
        }
        return true;
      }

      advanceBqListTrackerLine(rest, bqState);
      return false;
    }

    // No continuing blockquote on this line -> clear previous blockquote list tracking
    if (state.bqStates && state.bqStates.length > 0) {
      state.bqStates = [];
      state.bqBaseIndent = 0;
    }

    if (isListNested || indent <= 3) {
      const trimmed = rest.trim();
      const open = trimmed.match(/^(`{3,}|~{3,})/);
      if (open) {
        const ch = open[1][0] as "`" | "~";
        // Backtick info strings cannot contain backticks in CommonMark
        if (ch === "`" && trimmed.slice(open[1].length).includes("`")) {
          return false;
        }
        const containers: FenceContainerStep[] = isListNested
          ? [{ kind: "list", minIndent: activeListIndent }]
          : [];
        state.inFence = true;
        state.char = ch;
        state.length = open[1].length;
        state.quoteDepth = 0;
        state.minIndent = isListNested ? activeListIndent : 0;
        state.innerMinIndent = 0;
        state.maxCloseIndent = isListNested ? activeListIndent + 3 : 3;
        state.containers = containers;
        state.listIndents = isListNested
          ? optionListIndents
            ? optionListIndents.filter((li) => li <= activeListIndent)
            : [activeListIndent]
          : [];
        return true;
      }
    }

    const listInlineFence = matchListPrefixedFenceOpener(
      rest,
      0,
      0,
      optionListIndents,
    );
    if (listInlineFence) {
      state.inFence = true;
      state.char = listInlineFence.char;
      state.length = listInlineFence.length;
      state.quoteDepth = listInlineFence.extraQuoteDepth;
      state.minIndent = listInlineFence.indentBeforeQuote;
      state.innerMinIndent = listInlineFence.indentAfterQuote;
      state.maxCloseIndent =
        state.quoteDepth > 0
          ? Math.max(listInlineFence.indentAfterQuote + 3, 3)
          : Math.max(listInlineFence.indentBeforeQuote + 3, 3);
      state.containers = listInlineFence.containers;
      state.listIndents = listInlineFence.listIndents;
      if (
        listInlineFence.extraQuoteDepth > 0 &&
        listInlineFence.innerListIndents.length > 0
      ) {
        const seededBq = ensureBqStateAt(
          state,
          listInlineFence.indentBeforeQuote,
          listInlineFence.extraQuoteDepth,
        );
        resetIndentedCodeStateAfterBlock(
          seededBq,
          true,
          listInlineFence.indentAfterQuote,
          listInlineFence.innerListIndents,
        );
      }
      return true;
    }

    // Seed blockquote-nested list tracking for same-line list+blockquote lines (`- > - l1`, `100. > - l1`)
    {
      let seedCur = line;
      let seedCol = 0;
      let peeledListIndent = 0;
      if (isListNested) {
        let idx = 0;
        while (idx < line.length && (line[idx] === " " || line[idx] === "\t")) idx += 1;
        seedCur = line.slice(idx);
        seedCol = indent;
      }
      while (LIST_ITEM_LINE_RE.test(seedCur) && !BLOCK_BOUNDARY_LINE_RE.test(seedCur)) {
        const lm = LIST_MARKER_MATCH_RE.exec(seedCur);
        if (!lm || !lm[2]) break;
        const markerEnd = seedCol + lm[1].length;
        let wsCols = 0;
        for (let k = 0; k < lm[2].length; k += 1) {
          wsCols += lm[2][k] === "\t" ? 4 - ((markerEnd + wsCols) % 4) : 1;
        }
        if (wsCols >= 5) break;
        seedCol = markerEnd + wsCols;
        peeledListIndent = seedCol;
        seedCur = seedCur.slice(lm[0].length);
      }
      if (peeledListIndent > 0) {
        const seededQ = stripBlockquotePrefixes(seedCur, Infinity, seedCol);
        if (seededQ.depth > 0) {
          const bqState = ensureBqStateAt(state, peeledListIndent, seededQ.depth);
          advanceBqListTrackerLine(seededQ.rest, bqState);
        }
      }
    }

    return false;
  }

  const dedentOptions = (targetIndent: number): UpdateFenceOptions => {
    const mergedSource =
      state.listIndents && state.listIndents.length > 0
        ? state.listIndents
        : options?.listIndents ?? [];
    const outer = mergedSource.filter((li) => li <= targetIndent);
    if (outer.length > 0) {
      return {
        allowListIndent: true,
        listContentIndent: outer[0],
        maxListContentIndent: outer[outer.length - 1],
        listIndents: outer,
      };
    }
    return { allowListIndent: false };
  };

  const containers = buildEffectiveFenceContainers(state);
  let cur = line;
  let curCol = 0;
  let matchedOuterListIndent = 0;
  let matchedQuoteDepth = 0;

  for (let stepIdx = 0; stepIdx < containers.length; stepIdx += 1) {
    const step = containers[stepIdx];
    const hasFollowingQuote = containers.slice(stepIdx + 1).some((s) => s.kind === "quote");

    if (step.kind === "list") {
      if (cur.trim() === "") {
        if (hasFollowingQuote) {
          // Blank line broke a nested blockquote inside this list item (e.g. `100. > ```js` then blank line)
          resetFenceFields(state);
          state.bqStates = [];
          state.bqBaseIndent = 0;
          return false;
        }
        // Blank line inside a list-nested fence does not terminate the fence
        return false;
      }
      const curIndent = countLeadingIndentColumns(cur);
      if (curIndent < step.minIndent) {
        const preservedOuter =
          matchedOuterListIndent > 0
            ? (state.listIndents?.filter((li) => li <= matchedOuterListIndent) ?? [])
            : [];
        const reevalOpts =
          stepIdx === 0
            ? dedentOptions(curIndent)
            : matchedOuterListIndent > 0
              ? {
                  allowListIndent: true,
                  listContentIndent: preservedOuter[0] ?? matchedOuterListIndent,
                  maxListContentIndent:
                    preservedOuter[preservedOuter.length - 1] ?? matchedOuterListIndent,
                  listIndents:
                    preservedOuter.length > 0 ? preservedOuter : [matchedOuterListIndent],
                }
              : { allowListIndent: false };
        if (matchedQuoteDepth > 0 && state.bqStates && state.bqStates[matchedQuoteDepth - 1]) {
          const bq = state.bqStates[matchedQuoteDepth - 1];
          while (bq.listIndents.length > 0 && bq.listIndents[bq.listIndents.length - 1] > curIndent) {
            bq.listIndents.pop();
          }
          syncListIndentSummary(bq);
        } else if (stepIdx === 0) {
          state.bqStates = [];
          state.bqBaseIndent = 0;
        }
        resetFenceFields(state);
        return updateFenceState(line, state, reevalOpts);
      }
      cur = stripLeadingIndentCols(cur, step.minIndent);
      curCol += step.minIndent;
      if (stepIdx === 0) {
        matchedOuterListIndent = step.minIndent;
      }
    } else {
      const stripped = stripBlockquotePrefixes(cur, step.count, curCol);
      if (stripped.depth < step.count) {
        const nextQuoteDepth = matchedQuoteDepth + stripped.depth;
        if (state.bqStates) {
          state.bqStates = nextQuoteDepth > 0 ? state.bqStates.slice(0, nextQuoteDepth) : [];
          if (nextQuoteDepth === 0) state.bqBaseIndent = 0;
        }
        const preservedOuter =
          matchedOuterListIndent > 0
            ? (state.listIndents?.filter((li) => li <= matchedOuterListIndent) ?? [])
            : [];
        const reevalOpts =
          matchedOuterListIndent > 0
            ? {
                allowListIndent: true,
                listContentIndent: preservedOuter[0] ?? matchedOuterListIndent,
                maxListContentIndent:
                  preservedOuter[preservedOuter.length - 1] ?? matchedOuterListIndent,
                listIndents:
                  preservedOuter.length > 0 ? preservedOuter : [matchedOuterListIndent],
              }
            : options;
        resetFenceFields(state);
        return updateFenceState(line, state, reevalOpts);
      }
      cur = stripped.rest;
      curCol = stripped.endCol;
      matchedQuoteDepth += stripped.depth;
    }
  }

  // All enclosing containers matched; check for a valid CommonMark §4.5 closing fence (<= 3 spaces after containers)
  if (countLeadingIndentColumns(cur) > 3) return false;
  const closeRe = state.char === "`" ? /^(`{3,})\s*$/ : /^(~{3,})\s*$/;
  const close = cur.trim().match(closeRe);
  if (close && close[1].length >= state.length) {
    resetFenceFields(state);
    return true;
  }
  return false;
}

export interface ParsedHtmlTag {
  kind: "open" | "close";
  tagName: string;
  end: number;
  selfClosing: boolean;
  attrs: Map<string, string>;
}

function isAsciiLetter(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isHtmlTagNameChar(code: number): boolean {
  return isAsciiLetter(code) || (code >= 48 && code <= 57) || code === 45;
}

function isHtmlAttrNameStart(code: number): boolean {
  return isAsciiLetter(code) || code === 95 || code === 58;
}

function isHtmlAttrNameChar(code: number): boolean {
  return (
    isAsciiLetter(code) ||
    (code >= 48 && code <= 57) ||
    code === 95 ||
    code === 46 ||
    code === 58 ||
    code === 45
  );
}

/**
 * Strictly O(n) quote-aware CommonMark §6.6 HTML open/close tag parser.
 * Never crosses `<` outside quoted attribute values, properly handles `>` inside `"..."` / `'...'`
 * attribute values, and extracts lowercased attributes without regex backtracking.
 */
export function parseCommonMarkHtmlTagAt(
  text: string,
  start: number,
  options?: { allowNewlines?: boolean },
): ParsedHtmlTag | null {
  const len = text.length;
  if (start < 0 || start >= len || text[start] !== "<") return null;
  const allowNewlines = Boolean(options?.allowNewlines);
  const isWs = (ch: string): boolean =>
    ch === " " || ch === "\t" || (allowNewlines && (ch === "\n" || ch === "\r"));

  let i = start + 1;
  if (i >= len) return null;

  if (text[i] === "/") {
    i += 1;
    if (i >= len || !isAsciiLetter(text.charCodeAt(i))) return null;
    const nameStart = i;
    i += 1;
    while (i < len && isHtmlTagNameChar(text.charCodeAt(i))) i += 1;
    const tagName = text.slice(nameStart, i);
    while (i < len && isWs(text[i])) i += 1;
    if (i >= len || text[i] !== ">") return null;
    return { kind: "close", tagName, end: i + 1, selfClosing: false, attrs: new Map() };
  }

  if (!isAsciiLetter(text.charCodeAt(i))) return null;
  const nameStart = i;
  i += 1;
  while (i < len && isHtmlTagNameChar(text.charCodeAt(i))) i += 1;
  const tagName = text.slice(nameStart, i);
  const attrs = new Map<string, string>();

  while (i < len) {
    const wsStart = i;
    while (i < len && isWs(text[i])) i += 1;
    const hadWs = i > wsStart;
    if (i >= len) return null;

    if (text[i] === ">") {
      return { kind: "open", tagName, end: i + 1, selfClosing: false, attrs };
    }
    if (text[i] === "/" && text[i + 1] === ">") {
      return { kind: "open", tagName, end: i + 2, selfClosing: true, attrs };
    }
    if (!hadWs) return null;

    if (!isHtmlAttrNameStart(text.charCodeAt(i))) return null;
    const attrStart = i;
    i += 1;
    while (i < len && isHtmlAttrNameChar(text.charCodeAt(i))) i += 1;
    const attrName = text.slice(attrStart, i).toLowerCase();

    const afterName = i;
    while (i < len && isWs(text[i])) i += 1;
    if (i < len && text[i] === "=") {
      i += 1;
      while (i < len && isWs(text[i])) i += 1;
      if (i >= len) return null;
      let attrVal = "";
      const q = text[i];
      if (q === '"' || q === "'") {
        i += 1;
        const valStart = i;
        while (i < len && text[i] !== q) {
          if (!allowNewlines && (text[i] === "\n" || text[i] === "\r")) return null;
          i += 1;
        }
        if (i >= len) return null;
        attrVal = text.slice(valStart, i);
        i += 1;
      } else {
        const valStart = i;
        while (i < len) {
          const ch = text[i];
          if (
            ch === " " ||
            ch === "\t" ||
            ch === "\n" ||
            ch === "\r" ||
            ch === '"' ||
            ch === "'" ||
            ch === "=" ||
            ch === "<" ||
            ch === ">" ||
            ch === "`"
          ) {
            break;
          }
          i += 1;
        }
        if (i === valStart) return null;
        attrVal = text.slice(valStart, i);
      }
      if (!attrs.has(attrName)) attrs.set(attrName, attrVal);
    } else {
      i = afterName;
      if (!attrs.has(attrName)) attrs.set(attrName, "");
    }
  }

  return null;
}

const HTML_BLOCK_TYPE1_START_RE = /^ {0,3}<(?:pre|script|style|textarea)(?:[\s>]|$)/i;
const HTML_BLOCK_TYPE1_END_RE = /<\/(?:pre|script|style|textarea)>/i;
const HTML_BLOCK_TYPE1_TAG_NAMES = new Set(["pre", "script", "style", "textarea"]);
const HTML_BLOCK_TYPE3_START_RE = /^ {0,3}<\?/;
const HTML_BLOCK_TYPE4_START_RE = /^ {0,3}<![A-Za-z]/;
const HTML_BLOCK_TYPE5_START_RE = /^ {0,3}<!\[CDATA\[/;
const HTML_BLOCK_TYPE6_START_RE =
  /^ {0,3}<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h1|h2|h3|h4|h5|h6|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:[ \t>]|$|\/>)/i;

/**
 * Checks CommonMark §4.6 Type-7 HTML block start condition in strictly O(n) time:
 * up to 3 leading spaces, followed by one complete open tag (not pre/script/style/textarea)
 * or closing tag per CommonMark §6.6, followed only by optional spaces/tabs to end of line.
 */
export function isCommonMarkHtmlBlockType7Start(line: string): boolean {
  let ltIdx = 0;
  while (ltIdx < 3 && ltIdx < line.length && line[ltIdx] === " ") ltIdx += 1;
  if (ltIdx >= line.length || line[ltIdx] !== "<") return false;
  const tag = parseCommonMarkHtmlTagAt(line, ltIdx, { allowNewlines: false });
  if (!tag) return false;
  if (tag.kind === "open" && HTML_BLOCK_TYPE1_TAG_NAMES.has(tag.tagName.toLowerCase())) {
    return false;
  }
  for (let i = tag.end; i < line.length; i += 1) {
    if (line[i] !== " " && line[i] !== "\t") return false;
  }
  return true;
}

/**
 * Returns true if `line` begins a CommonMark §4.6 HTML block (Types 1, 3, 4, 5, 6)
 * that can interrupt a paragraph or GFM table.
 */
export function isCommonMarkHtmlBlockInterrupt(line: string): boolean {
  return (
    HTML_BLOCK_TYPE1_START_RE.test(line) ||
    HTML_BLOCK_TYPE3_START_RE.test(line) ||
    HTML_BLOCK_TYPE4_START_RE.test(line) ||
    HTML_BLOCK_TYPE5_START_RE.test(line) ||
    HTML_BLOCK_TYPE6_START_RE.test(line)
  );
}

export type CommonMarkHtmlBlockType = 0 | 1 | 3 | 4 | 5 | 6 | 7;

export interface HtmlBlockState {
  type: CommonMarkHtmlBlockType;
  quoteDepth?: number;
  minIndent?: number;
  preserveList?: boolean;
  listIndents?: number[];
}

export function createHtmlBlockState(): HtmlBlockState {
  return { type: 0, quoteDepth: 0, minIndent: 0, preserveList: false, listIndents: [] };
}

/**
 * Tracks CommonMark §4.6 HTML blocks (Types 1, 3, 4, 5, 6, 7; Type 2 `<!--` is handled by
 * `advanceHtmlCommentBlockState`), including blockquote-nested and list-nested blocks.
 * Returns the matched HTML block type (1|3|4|5|6|7) when the current line belongs to an HTML block,
 * or 0 when the line is normal Markdown prose (including the blank line that terminates Types 6/7).
 */
export function advanceCommonMarkHtmlBlockState(
  line: string,
  state: HtmlBlockState,
  indentState?: IndentedCodeState,
  options?: { canStartType7?: boolean },
): CommonMarkHtmlBlockType {
  const clearState = () => {
    state.type = 0;
    state.quoteDepth = 0;
    state.minIndent = 0;
    state.preserveList = false;
    state.listIndents = [];
  };

  if (state.type !== 0) {
    const activeType = state.type;
    const reqQuote = state.quoteDepth ?? 0;
    const minIndent = state.minIndent ?? 0;
    const prevPreserveList = Boolean(state.preserveList);
    const prevListIndents = state.listIndents;
    const trimmed = line.trim();
    const lineIndent = countLeadingIndentColumns(line);

    const exitAndReevaluate = (
      preserveOuter: boolean,
      keepIndent?: number,
      keepListIndents?: readonly number[],
    ): CommonMarkHtmlBlockType => {
      clearState();
      if (indentState) {
        resetIndentedCodeStateAfterBlock(indentState, preserveOuter, keepIndent, keepListIndents);
      }
      return advanceCommonMarkHtmlBlockState(line, state, indentState, options);
    };

    if (minIndent > 0 && trimmed !== "" && lineIndent < minIndent) {
      const outerIndent = indentState
        ? deepestListIndentAtOrBelow(indentState.listIndents, lineIndent, 0)
        : 0;
      return exitAndReevaluate(outerIndent > 0, outerIndent || undefined);
    }

    let inner = line;
    if (minIndent > 0 && trimmed !== "") {
      inner = stripLeadingIndentCols(line, minIndent);
    }
    if (reqQuote > 0) {
      if (trimmed === "") {
        return exitAndReevaluate(prevPreserveList, minIndent || undefined, prevListIndents);
      }
      const q = stripBlockquotePrefixes(inner, reqQuote, minIndent);
      if (q.depth < reqQuote) {
        return exitAndReevaluate(prevPreserveList, minIndent || undefined, prevListIndents);
      }
      inner = q.rest;
    }

    if (activeType === 6 || activeType === 7) {
      if (inner.trim() === "") {
        clearState();
        if (indentState) {
          resetIndentedCodeStateAfterBlock(
            indentState,
            prevPreserveList,
            minIndent || undefined,
            prevListIndents,
          );
        }
        return 0;
      }
      return activeType;
    }

    if (
      (activeType === 1 && HTML_BLOCK_TYPE1_END_RE.test(inner)) ||
      (activeType === 3 && inner.includes("?>")) ||
      (activeType === 4 && inner.includes(">")) ||
      (activeType === 5 && inner.includes("]]>"))
    ) {
      clearState();
      if (indentState) {
        resetIndentedCodeStateAfterBlock(
          indentState,
          prevPreserveList,
          minIndent || undefined,
          prevListIndents,
        );
      }
    }
    return activeType;
  }

  const indent = countLeadingIndentColumns(line);
  const activeListIndent = indentState?.inList
    ? deepestListIndentAtOrBelow(indentState.listIndents, indent, 0)
    : 0;
  if (indentState) {
    const codeThreshold = activeListIndent > 0 ? activeListIndent + 4 : 4;
    if (indent >= codeThreshold && (indentState.inIndentedCode || indentState.canStartIndentedCode)) {
      return 0;
    }
  } else if (indent >= 4) {
    return 0;
  }

  let cur = line;
  let quoteDepth = 0;
  let minIndent = 0;
  let hasList = false;
  let openedNewContainer = false;
  let colBase = 0;
  const peeledListIndents: number[] = [];

  if (
    activeListIndent > 0 &&
    indent >= activeListIndent &&
    indent <= activeListIndent + 3
  ) {
    hasList = true;
    minIndent = activeListIndent;
    for (const li of indentState?.listIndents ?? []) {
      if (li <= activeListIndent) peeledListIndents.push(li);
    }
    cur = stripLeadingIndentCols(line, activeListIndent);
    colBase = activeListIndent;
  }

  let progress = true;
  while (progress) {
    progress = false;
    const stripped = stripBlockquotePrefixes(cur, Infinity, colBase);
    if (stripped.depth > 0) {
      quoteDepth += stripped.depth;
      cur = stripped.rest;
      colBase = stripped.endCol;
      progress = true;
    }
    const lm = LIST_MARKER_MATCH_RE.exec(cur);
    if (lm && !BLOCK_BOUNDARY_LINE_RE.test(cur)) {
      const markerEndCols = colBase + lm[1].length;
      let wsCols = 0;
      let c = markerEndCols;
      for (let k = 0; k < lm[2].length; k += 1) {
        const step = lm[2][k] === "\t" ? 4 - (c % 4) : 1;
        wsCols += step;
        c += step;
      }
      if (wsCols > 0 && wsCols < 5) {
        const contentCols = computeListItemContentIndent(cur, colBase);
        cur = cur.slice(lm[0].length);
        colBase = contentCols;
        hasList = true;
        openedNewContainer = true;
        if (quoteDepth === 0) {
          minIndent = Math.max(minIndent, contentCols);
          if (
            peeledListIndents.length === 0 ||
            peeledListIndents[peeledListIndents.length - 1] < contentCols
          ) {
            peeledListIndents.push(contentCols);
          }
        }
        progress = true;
      }
    }
  }

  const preserveList = hasList && minIndent > 0;
  const commit = (
    matchedType: Exclude<CommonMarkHtmlBlockType, 0>,
    staysOpen: boolean,
  ): CommonMarkHtmlBlockType => {
    if (staysOpen) {
      state.type = matchedType;
      state.quoteDepth = quoteDepth;
      state.minIndent = minIndent;
      state.preserveList = preserveList;
      state.listIndents = peeledListIndents;
    }
    if (indentState) {
      resetIndentedCodeStateAfterBlock(
        indentState,
        preserveList,
        minIndent || undefined,
        peeledListIndents,
      );
    }
    return matchedType;
  };

  if (HTML_BLOCK_TYPE1_START_RE.test(cur)) {
    return commit(1, !HTML_BLOCK_TYPE1_END_RE.test(cur));
  }
  if (HTML_BLOCK_TYPE3_START_RE.test(cur)) {
    return commit(3, !cur.includes("?>"));
  }
  if (HTML_BLOCK_TYPE4_START_RE.test(cur)) {
    return commit(4, !cur.includes(">"));
  }
  if (HTML_BLOCK_TYPE5_START_RE.test(cur)) {
    return commit(5, !cur.includes("]]>"));
  }
  if (HTML_BLOCK_TYPE6_START_RE.test(cur)) {
    return commit(6, true);
  }

  const inContinuingParagraph =
    !openedNewContainer &&
    (quoteDepth === 0
      ? Boolean(indentState?.inParagraph)
      : Boolean(
          indentState?.inQuoteParagraph && quoteDepth <= (indentState.quoteDepth ?? 0),
        ));
  const canStartType7 =
    options?.canStartType7 !== undefined ? options.canStartType7 : !inContinuingParagraph;
  if (canStartType7 && isCommonMarkHtmlBlockType7Start(cur)) {
    return commit(7, true);
  }

  return 0;
}

export interface DisplayMathState {
  inMath: boolean;
  quoteDepth?: number;
  minIndent?: number;
  innerMinIndent?: number;
  preserveList?: boolean;
  listIndents?: number[];
}

export function createDisplayMathState(): DisplayMathState {
  return {
    inMath: false,
    quoteDepth: 0,
    minIndent: 0,
    innerMinIndent: 0,
    preserveList: false,
    listIndents: [],
  };
}

function isSingleLineDisplayMathText(trimmed: string): boolean {
  return (
    trimmed.startsWith("$$") &&
    trimmed.endsWith("$$") &&
    trimmed.length > 4 &&
    !trimmed.slice(2, -2).includes("$$")
  );
}

/**
 * Checks whether `line` is a display-math fence (`$$`) or single-line display math (`$$...$$`)
 * at top-level, inside blockquotes (`> $$`), or inside nested lists (`activeListIndent`).
 */
export function isDisplayMathFenceLine(
  line: string,
  activeListIndent = 0,
): { kind: "fence" | "single"; quoteDepth: number; minIndent: number } | null {
  const indent = countLeadingIndentColumns(line);
  let cur = line;
  let colBase = 0;
  let minIndent = 0;
  if (
    activeListIndent > 0 &&
    indent >= activeListIndent &&
    indent <= activeListIndent + 3
  ) {
    cur = stripLeadingIndentCols(line, activeListIndent);
    colBase = activeListIndent;
    minIndent = activeListIndent;
  }
  const stripped = stripBlockquotePrefixes(cur, Infinity, colBase);
  const rest = stripped.rest;
  if (countLeadingIndentColumns(rest) > 3) return null;
  const trimmed = rest.trim();
  if (trimmed === "$$") {
    return { kind: "fence", quoteDepth: stripped.depth, minIndent };
  }
  if (isSingleLineDisplayMathText(trimmed)) {
    return { kind: "single", quoteDepth: stripped.depth, minIndent };
  }
  return null;
}

/**
 * Tracks `$$ ... $$` display math blocks at top-level, inside blockquotes (`> $$`),
 * inside deeply nested lists (`indent >= 4`), and inside list-prefixed containers (`- $$`, `- > $$`).
 * Returns true if the current line is part of (or opens/closes) a display math block.
 */
export function advanceDisplayMathState(
  line: string,
  state: DisplayMathState,
  indentState?: IndentedCodeState,
): boolean {
  const clearState = () => {
    state.inMath = false;
    state.quoteDepth = 0;
    state.minIndent = 0;
    state.innerMinIndent = 0;
    state.preserveList = false;
    state.listIndents = [];
  };

  if (state.inMath) {
    const reqQuote = state.quoteDepth ?? 0;
    const minIndent = state.minIndent ?? 0;
    const innerMinIndent = state.innerMinIndent ?? 0;
    const prevPreserveList = Boolean(state.preserveList);
    const prevListIndents = state.listIndents;
    const trimmed = line.trim();
    const lineIndent = countLeadingIndentColumns(line);

    const exitAndReevaluate = (
      preserveOuter: boolean,
      keepIndent?: number,
      keepListIndents?: readonly number[],
    ): boolean => {
      clearState();
      if (indentState) {
        resetIndentedCodeStateAfterBlock(indentState, preserveOuter, keepIndent, keepListIndents);
      }
      return advanceDisplayMathState(line, state, indentState);
    };

    if (minIndent > 0 && trimmed !== "" && lineIndent < minIndent) {
      const outerIndent = indentState
        ? deepestListIndentAtOrBelow(indentState.listIndents, lineIndent, 0)
        : 0;
      return exitAndReevaluate(outerIndent > 0, outerIndent || undefined);
    }

    let probe = line;
    let probeCol = 0;
    if (minIndent > 0) {
      if (reqQuote > 0 && trimmed === "") {
        return exitAndReevaluate(prevPreserveList, minIndent, prevListIndents);
      }
      if (trimmed !== "") {
        probe = stripLeadingIndentCols(line, minIndent);
        probeCol = minIndent;
      }
    }

    if (reqQuote > 0) {
      const q = stripBlockquotePrefixes(probe, reqQuote, probeCol);
      if (q.depth < reqQuote) {
        return exitAndReevaluate(prevPreserveList, minIndent || undefined, prevListIndents);
      }
      probe = q.rest;
    }

    if (innerMinIndent > 0 && probe.trim() !== "") {
      if (countLeadingIndentColumns(probe) < innerMinIndent) {
        return exitAndReevaluate(prevPreserveList, minIndent || undefined, prevListIndents);
      }
      probe = stripLeadingIndentCols(probe, innerMinIndent);
    }

    if (countLeadingIndentColumns(probe) <= 3 && probe.trim() === "$$") {
      clearState();
      if (indentState) {
        resetIndentedCodeStateAfterBlock(
          indentState,
          prevPreserveList,
          minIndent || undefined,
          prevListIndents,
        );
      }
    }
    return true;
  }

  const indent = countLeadingIndentColumns(line);
  const activeListIndent = indentState?.inList
    ? deepestListIndentAtOrBelow(indentState.listIndents, indent, 0)
    : 0;
  if (indentState) {
    const codeThreshold = activeListIndent > 0 ? activeListIndent + 4 : 4;
    if (indent >= codeThreshold && (indentState.inIndentedCode || indentState.canStartIndentedCode)) {
      return false;
    }
  } else if (indent >= 4) {
    return false;
  }

  let cur = line;
  let quoteDepth = 0;
  let minIndent = 0;
  let innerMinIndent = 0;
  let quoteEndCol = 0;
  let hasList = false;
  let colBase = 0;
  const peeledListIndents: number[] = [];

  if (
    activeListIndent > 0 &&
    indent >= activeListIndent &&
    indent <= activeListIndent + 3
  ) {
    hasList = true;
    minIndent = activeListIndent;
    for (const li of indentState?.listIndents ?? []) {
      if (li <= activeListIndent) peeledListIndents.push(li);
    }
    cur = stripLeadingIndentCols(line, activeListIndent);
    colBase = activeListIndent;
  }

  let progress = true;
  while (progress) {
    progress = false;
    const stripped = stripBlockquotePrefixes(cur, Infinity, colBase);
    if (stripped.depth > 0) {
      quoteDepth += stripped.depth;
      cur = stripped.rest;
      colBase = stripped.endCol;
      quoteEndCol = stripped.endCol;
      progress = true;
    }
    const lm = LIST_MARKER_MATCH_RE.exec(cur);
    if (lm && !BLOCK_BOUNDARY_LINE_RE.test(cur)) {
      const markerEndCols = colBase + lm[1].length;
      let wsCols = 0;
      let c = markerEndCols;
      for (let k = 0; k < lm[2].length; k += 1) {
        const step = lm[2][k] === "\t" ? 4 - (c % 4) : 1;
        wsCols += step;
        c += step;
      }
      if (wsCols > 0 && wsCols < 5) {
        const contentCols = computeListItemContentIndent(cur, colBase);
        cur = cur.slice(lm[0].length);
        colBase = contentCols;
        hasList = true;
        if (quoteDepth === 0) {
          minIndent = Math.max(minIndent, contentCols);
          if (
            peeledListIndents.length === 0 ||
            peeledListIndents[peeledListIndents.length - 1] < contentCols
          ) {
            peeledListIndents.push(contentCols);
          }
        } else {
          innerMinIndent = Math.max(innerMinIndent, contentCols - quoteEndCol);
        }
        progress = true;
      }
    }
  }

  if (countLeadingIndentColumns(cur) > 3) return false;
  const curTrimmed = cur.trim();
  const isFence = curTrimmed === "$$";
  const isSingle = !isFence && isSingleLineDisplayMathText(curTrimmed);
  if (!isFence && !isSingle) return false;

  const preserveList = hasList && minIndent > 0;
  if (isFence) {
    state.inMath = true;
    state.quoteDepth = quoteDepth;
    state.minIndent = minIndent;
    state.innerMinIndent = innerMinIndent;
    state.preserveList = preserveList;
    state.listIndents = peeledListIndents;
  }
  if (indentState) {
    resetIndentedCodeStateAfterBlock(
      indentState,
      preserveList,
      minIndent || undefined,
      peeledListIndents,
    );
  }
  return true;
}

/**
 * Determines whether the 0-based `targetLineIndex` falls inside a CommonMark fenced code block,
 * respecting YAML frontmatter, display math (`$$`), indented code blocks, HTML blocks/comments,
 * list-nested/prefixed fences, and blockquote fences.
 */
export function isLineIndexInsideFence(
  lines: readonly string[],
  targetLineIndex: number,
): boolean {
  if (targetLineIndex <= 0) return false;
  const startLine = findFrontmatterEndLine(lines);
  if (targetLineIndex < startLine) return false;
  const limit = Math.min(targetLineIndex, lines.length);
  const fence = createFenceState();
  const indentState = createIndentedCodeState();
  const htmlComment = createHtmlCommentBlockState();
  const htmlBlock = createHtmlBlockState();
  const displayMath = createDisplayMathState();

  for (let i = startLine; i < limit; i += 1) {
    const line = lines[i];
    if (htmlBlock.type !== 0) {
      if (advanceCommonMarkHtmlBlockState(line, htmlBlock, indentState) !== 0) continue;
    }
    if (!fence.inFence && !displayMath.inMath && htmlComment.inComment) {
      if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) continue;
    }
    if (!fence.inFence && !htmlComment.inComment && displayMath.inMath) {
      if (advanceDisplayMathState(line, displayMath, indentState)) continue;
    }
    const wasListFence = (fence.minIndent ?? 0) > 0;
    const prevFenceMinIndent = fence.minIndent;
    const prevFenceListIndents = fence.listIndents;
    if (
      !displayMath.inMath &&
      !htmlComment.inComment &&
      updateFenceState(line, fence, {
        allowListIndent: indentState.inList,
        listContentIndent: indentState.listContentIndent,
        maxListContentIndent: indentState.maxListContentIndent,
        listIndents: indentState.listIndents,
      })
    ) {
      resetIndentedCodeStateAfterBlock(
        indentState,
        fence.inFence ? (fence.minIndent ?? 0) > 0 : wasListFence,
        fence.inFence ? fence.minIndent : prevFenceMinIndent,
        fence.inFence ? fence.listIndents : prevFenceListIndents,
      );
      continue;
    }
    if (fence.inFence) continue;
    if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) continue;
    if (advanceCommonMarkHtmlBlockState(line, htmlBlock, indentState) !== 0) continue;
    if (advanceDisplayMathState(line, displayMath, indentState)) continue;
    if (advanceIndentedCodeState(line, indentState)) continue;
  }

  if (!fence.inFence) return false;
  // Check whether the target line itself dedents out of a list/blockquote fence
  if (
    targetLineIndex < lines.length &&
    ((fence.quoteDepth ?? 0) > 0 || (fence.minIndent ?? 0) > 0)
  ) {
    const probe: FenceState = {
      ...fence,
      containers: fence.containers ? [...fence.containers] : [],
      listIndents: fence.listIndents ? [...fence.listIndents] : [],
      bqStates: fence.bqStates
        ? fence.bqStates.map((s) => ({ ...s, listIndents: [...s.listIndents] }))
        : [],
    };
    const toggled = updateFenceState(lines[targetLineIndex], probe, {
      allowListIndent: indentState.inList,
      listContentIndent: indentState.listContentIndent,
      maxListContentIndent: indentState.maxListContentIndent,
      listIndents: indentState.listIndents,
    });
    if (!toggled && !probe.inFence) {
      return false;
    }
  }
  return true;
}

export function normalizeMarkdownRefLabel(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").toLowerCase();
}

export interface ParsedReferenceLinkDef {
  key: string;
  target: string;
  endIdx: number;
}

const REF_DEF_HEAD_RE = /^ {0,3}\[(?!\^)((?:\\.|[^[\]\\\r\n])+)\]:[ \t]*(.*)$/;
const REF_DEF_DEST_RE =
  /^(?:<([^>\r\n]+)>|([^\s<>]+))(?:[ \t]+((?:"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|\((?:\\.|[^)\\\r\n])*\))))?[ \t]*$/;
const REF_DEF_TITLE_ONLY_RE =
  /^[ \t]*(?:"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|\((?:\\.|[^)\\\r\n])*\))[ \t]*$/;

/**
 * Parses a CommonMark §4.7 reference link definition starting at `lines[startIdx]`,
 * supporting escaped brackets (`[图\[v1\]]`), multiline destinations (`[id]:\n  ./img.png`),
 * optional titles, and definitions inside blockquotes or nested list items.
 */
export function parseReferenceLinkDefAt(
  lines: readonly string[],
  startIdx: number,
  indentState?: IndentedCodeState,
): ParsedReferenceLinkDef | null {
  const raw = lines[startIdx];
  if (!raw) return null;

  const indent = countLeadingIndentColumns(raw);
  let rest = raw;
  let quoteDepth = 0;
  let listIndentBeforeQuote = 0;
  let listIndentAfterQuote = 0;
  let openedNewListOnLine = false;

  const activeListIndent = indentState?.inList
    ? deepestListIndentAtOrBelow(indentState.listIndents, indent, 0)
    : 0;
  if (
    activeListIndent > 0 &&
    indent >= activeListIndent &&
    indent <= activeListIndent + 3
  ) {
    let idx = 0;
    while (idx < raw.length && (raw[idx] === " " || raw[idx] === "\t")) idx += 1;
    rest = raw.slice(idx);
    listIndentBeforeQuote = activeListIndent;
  }

  let progress = true;
  let colBase = listIndentBeforeQuote > 0 ? indent : 0;
  while (progress) {
    progress = false;
    const stripped = stripBlockquotePrefixes(rest, Infinity, colBase);
    if (stripped.depth > 0) {
      quoteDepth += stripped.depth;
      rest = stripped.rest;
      colBase = stripped.endCol;
      progress = true;
    }
    const lm = LIST_MARKER_MATCH_RE.exec(rest);
    if (lm && !BLOCK_BOUNDARY_LINE_RE.test(rest)) {
      const markerEndCols = colBase + lm[1].length;
      let wsCols = 0;
      let c = markerEndCols;
      for (let k = 0; k < lm[2].length; k += 1) {
        const step = lm[2][k] === "\t" ? 4 - (c % 4) : 1;
        wsCols += step;
        c += step;
      }
      if (wsCols > 0 && wsCols < 5) {
        const contentCols = computeListItemContentIndent(rest, colBase);
        rest = rest.slice(lm[0].length);
        colBase = contentCols;
        openedNewListOnLine = true;
        if (quoteDepth === 0) {
          listIndentBeforeQuote = Math.max(listIndentBeforeQuote, contentCols);
        } else {
          listIndentAfterQuote = Math.max(listIndentAfterQuote, contentCols);
        }
        progress = true;
      }
    }
  }

  // Per CommonMark §4.7, a reference link definition CANNOT interrupt a paragraph
  // (including paragraphs inside blockquotes: `> Foo\n> [bar]: ./x.md`).
  const inContinuingParagraph =
    !openedNewListOnLine &&
    (quoteDepth === 0
      ? Boolean(indentState?.wasInParagraphBeforeLine || indentState?.wasInQuoteParagraphBeforeLine)
      : Boolean(
          indentState?.wasInQuoteParagraphBeforeLine &&
            quoteDepth <= (indentState.wasQuoteDepthBeforeLine ?? 0),
        ));
  if (inContinuingParagraph) {
    return null;
  }

  const head = REF_DEF_HEAD_RE.exec(rest);
  if (!head) return null;
  const key = normalizeMarkdownRefLabel(head[1]);
  if (!key) return null;
  const afterColon = head[2].trim();

  const stripContinuationPrefix = (ln: string): string | null => {
    let cur = ln;
    let curCol = 0;
    if (listIndentBeforeQuote > 0) {
      if (countLeadingIndentColumns(cur) < listIndentBeforeQuote) return null;
      cur = stripLeadingIndentCols(cur, listIndentBeforeQuote);
      curCol = listIndentBeforeQuote;
    }
    if (quoteDepth > 0) {
      const s = stripBlockquotePrefixes(cur, Infinity, curCol);
      if (s.depth < quoteDepth) return null;
      cur = s.rest;
    }
    if (listIndentAfterQuote > 0 && countLeadingIndentColumns(cur) >= listIndentAfterQuote) {
      cur = stripLeadingIndentCols(cur, listIndentAfterQuote);
    }
    return cur;
  };

  if (afterColon) {
    const dm = REF_DEF_DEST_RE.exec(afterColon);
    if (!dm) return null;
    const target = (dm[1] ?? dm[2] ?? "").trim();
    if (!target) return null;
    let endIdx = startIdx;
    // Check optional title on next line ONLY when no title was already captured on this line
    if (startIdx + 1 < lines.length && !dm[3]) {
      const nextInner = stripContinuationPrefix(lines[startIdx + 1]);
      if (nextInner && REF_DEF_TITLE_ONLY_RE.test(nextInner)) {
        endIdx = startIdx + 1;
      }
    }
    return { key, target, endIdx };
  }

  // Multiline definition: destination on the immediately following line
  if (startIdx + 1 >= lines.length) return null;
  const nextLine = stripContinuationPrefix(lines[startIdx + 1]);
  if (!nextLine || !nextLine.trim()) return null;
  const dm = REF_DEF_DEST_RE.exec(nextLine.trim());
  if (!dm) return null;
  const target = (dm[1] ?? dm[2] ?? "").trim();
  if (!target) return null;
  let endIdx = startIdx + 1;
  if (startIdx + 2 < lines.length && !dm[3]) {
    const thirdInner = stripContinuationPrefix(lines[startIdx + 2]);
    if (thirdInner && REF_DEF_TITLE_ONLY_RE.test(thirdInner)) {
      endIdx = startIdx + 2;
    }
  }
  return { key, target, endIdx };
}

export function unquoteYamlFlowScalar(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

export function parseYamlFlowArray(rawValue: string): string[] {
  const inner = rawValue.slice(1, -1);
  const rawParts: string[] = [];
  let cur = "";
  let quote: "" | '"' | "'" = "";
  let escaped = false;
  for (let c = 0; c < inner.length; c += 1) {
    const ch = inner[c];
    if (quote) {
      cur += ch;
      if (escaped) {
        escaped = false;
      } else if (quote === '"' && ch === "\\") {
        escaped = true;
      } else if (ch === quote) {
        quote = "";
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === ",") {
      rawParts.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (cur.trim().length > 0 || rawParts.length > 0) {
    rawParts.push(cur);
  }
  return rawParts.map((part) => unquoteYamlFlowScalar(part)).filter(Boolean);
}

/**
 * Collects all CommonMark §4.7 reference link definition labels and line indices outside
 * frontmatter, fences, display math, HTML blocks/comments, and indented code blocks.
 */
export function collectDefinedMarkdownRefLabels(
  lines: readonly string[],
  startLine: number,
): { labels: Set<string>; defLineIndices: Set<number> } {
  const labels = new Set<string>();
  const defLineIndices = new Set<number>();
  const fence = createFenceState();
  const indentState = createIndentedCodeState();
  const htmlComment = createHtmlCommentBlockState();
  const htmlBlock = createHtmlBlockState();
  const displayMath = createDisplayMathState();
  const inlineComment = createInlineHtmlCommentState();

  for (let i = startLine; i < lines.length; i += 1) {
    const line = lines[i];
    if (htmlBlock.type !== 0) {
      if (advanceCommonMarkHtmlBlockState(line, htmlBlock, indentState) !== 0) {
        resetInlineHtmlCommentState(inlineComment);
        continue;
      }
    }
    if (!fence.inFence && !displayMath.inMath && htmlComment.inComment) {
      if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) continue;
    }
    if (!fence.inFence && !htmlComment.inComment && displayMath.inMath) {
      if (advanceDisplayMathState(line, displayMath, indentState)) continue;
    }
    if (!displayMath.inMath && !htmlComment.inComment) {
      const wasListFence = (fence.minIndent ?? 0) > 0;
      const prevFenceMinIndent = fence.minIndent;
      const prevFenceListIndents = fence.listIndents;
      if (
        updateFenceState(line, fence, {
          allowListIndent: indentState.inList,
          listContentIndent: indentState.listContentIndent,
          maxListContentIndent: indentState.maxListContentIndent,
          listIndents: indentState.listIndents,
        })
      ) {
        resetIndentedCodeStateAfterBlock(
          indentState,
          fence.inFence ? (fence.minIndent ?? 0) > 0 : wasListFence,
          fence.inFence ? fence.minIndent : prevFenceMinIndent,
          fence.inFence ? fence.listIndents : prevFenceListIndents,
        );
        resetInlineHtmlCommentState(inlineComment);
        continue;
      }
    }
    if (fence.inFence) continue;

    if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) {
      resetInlineHtmlCommentState(inlineComment);
      continue;
    }
    if (advanceCommonMarkHtmlBlockState(line, htmlBlock, indentState) !== 0) {
      resetInlineHtmlCommentState(inlineComment);
      continue;
    }
    if (advanceDisplayMathState(line, displayMath, indentState)) {
      resetInlineHtmlCommentState(inlineComment);
      continue;
    }
    if (advanceIndentedCodeState(line, indentState)) {
      resetInlineHtmlCommentState(inlineComment);
      continue;
    }

    // Parse reference link definitions BEFORE inline HTML comment partitioning so a ref def
    // title containing `"<!--"` never poisons `inlineComment` for subsequent ref defs.
    if (!inlineComment.inInlineComment) {
      const def = parseReferenceLinkDefAt(lines, i, indentState);
      if (def) {
        labels.add(def.key);
        for (let d = i; d <= def.endIdx; d += 1) {
          defLineIndices.add(d);
        }
        markReferenceLinkDefConsumed(indentState);
        i = def.endIdx;
        continue;
      }
    }

    const inlinePart = partitionLineForInlineHtmlComment(line, inlineComment, lines, i);
    if (inlinePart.skipEntireLine) continue;

    if (!inlinePart.prefixVerbatim && !inlinePart.suffixVerbatim && !inlineComment.inInlineComment) {
      const def = parseReferenceLinkDefAt(lines, i, indentState);
      if (def) {
        labels.add(def.key);
        for (let d = i; d <= def.endIdx; d += 1) {
          defLineIndices.add(d);
        }
        markReferenceLinkDefConsumed(indentState);
        i = def.endIdx;
      }
    }
  }
  return { labels, defLineIndices };
}

/**
 * Returns the 0-based line index immediately after valid YAML frontmatter if present, else 0.
 * Strictly validates that the opening delimiter has no leading indentation, every non-blank
 * non-comment line is valid YAML (key:value, list item under a list key, or indented continuation),
 * and at least one non-empty entry exists so leading `---` rules with body prose/tasks are never swallowed.
 */
export function findFrontmatterEndLine(lines: readonly string[]): number {
  if (!lines.length || !/^---[ \t]*\r?$/.test(lines[0])) return 0;
  let hasValue = false;
  let acceptsList = false;
  let acceptsIndented = false;

  for (let i = 1; i < lines.length; i += 1) {
    const raw = lines[i].replace(/\r$/, "");
    if (/^(?:---|\.\.\.)[ \t]*$/.test(raw)) {
      return hasValue ? i + 1 : 0;
    }
    const trimmed = raw.trim();
    if (!trimmed) continue;

    // Indented continuation (block scalar, nested map, or indented list item) — must run BEFORE '#' checks
    // so indented Markdown headings inside YAML block scalars (`description: |\n  ## Subheading`) stay valid!
    if (/^[ \t]+/.test(raw)) {
      if (!acceptsIndented) return 0;
      if (trimmed.startsWith("#") && !acceptsList) {
        hasValue = true;
      } else if (!trimmed.startsWith("#")) {
        hasValue = true;
      }
      continue;
    }

    if (trimmed.startsWith("#")) continue;

    // Unindented YAML sequence item (`- item`) is only valid under an empty-value list key
    if (/^-\s+\S/.test(raw)) {
      if (!acceptsList) return 0;
      hasValue = true;
      continue;
    }

    // Top-level YAML `key: value` (require whitespace or EOL after ':' so URLs like `https://...` are rejected)
    const kvMatch = /^([\p{L}\p{N}_.-]+)\s*:(?:[ \t]+(.*)|[ \t]*)$/u.exec(raw);
    if (!kvMatch) return 0;

    const val = (kvMatch[2] ?? "").trim();
    if (!val) {
      acceptsList = true;
      acceptsIndented = true;
    } else if (/^[|>][+-]?\d*$/.test(val)) {
      acceptsList = false;
      acceptsIndented = true;
    } else {
      acceptsList = false;
      acceptsIndented = true;
      if (val !== "[]" && val !== "{}" && val !== '""' && val !== "''") {
        if (val.startsWith("[") && val.endsWith("]")) {
          if (parseYamlFlowArray(val).length > 0) {
            hasValue = true;
          }
        } else {
          hasValue = true;
        }
      }
    }
  }
  return 0;
}

export interface InlineCodeSpan {
  start: number;
  end: number;
  body: string;
}

/**
 * Finds inline code spans per CommonMark §6.1 in strict O(n) time:
 * an opening run of N unescaped backticks closes ONLY at the next run of EXACTLY N backticks.
 */
export function findInlineCodeSpans(text: string): InlineCodeSpan[] {
  const spans: InlineCodeSpan[] = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] !== "`" || isEscapedAt(text, i)) {
      i += 1;
      continue;
    }
    const openStart = i;
    while (i < text.length && text[i] === "`") i += 1;
    const tickLen = i - openStart;
    const bodyStart = i;
    let j = bodyStart;
    let closedAt = -1;
    while (j < text.length) {
      if (text[j] !== "`") {
        j += 1;
        continue;
      }
      const closeStart = j;
      while (j < text.length && text[j] === "`") j += 1;
      if (j - closeStart === tickLen) {
        closedAt = closeStart;
        break;
      }
    }
    if (closedAt >= 0) {
      let body = text.slice(bodyStart, closedAt);
      if (body.length >= 2 && body.startsWith(" ") && body.endsWith(" ") && body.trim().length > 0) {
        body = body.slice(1, -1);
      }
      spans.push({ start: openStart, end: closedAt + tickLen, body });
      i = closedAt + tickLen;
    }
  }
  return spans;
}

export function maskInlineCodeSpans(line: string): string {
  const spans = findInlineCodeSpans(line);
  if (spans.length === 0) return line;
  let out = "";
  let cursor = 0;
  for (const span of spans) {
    out += line.slice(cursor, span.start);
    out += " ".repeat(span.end - span.start);
    cursor = span.end;
  }
  out += line.slice(cursor);
  return out;
}

export function isEscapedAt(text: string, idx: number): boolean {
  let slashes = 0;
  for (let i = idx - 1; i >= 0 && text[i] === "\\"; i -= 1) {
    slashes += 1;
  }
  return slashes % 2 === 1;
}

const CM_PUNCT_RE = /[\p{P}\p{S}\uE000]/u;

function readPrevCodePointChar(text: string, idx: number): string {
  if (idx <= 0) return "";
  const lo = text.charCodeAt(idx - 1);
  if (idx >= 2 && lo >= 0xdc00 && lo <= 0xdfff) {
    const hi = text.charCodeAt(idx - 2);
    if (hi >= 0xd800 && hi <= 0xdbff) {
      return text.slice(idx - 2, idx);
    }
  }
  return text[idx - 1];
}

function readNextCodePointChar(text: string, idx: number): string {
  if (idx >= text.length) return "";
  const hi = text.charCodeAt(idx);
  if (idx + 1 < text.length && hi >= 0xd800 && hi <= 0xdbff) {
    const lo = text.charCodeAt(idx + 1);
    if (lo >= 0xdc00 && lo <= 0xdfff) {
      return text.slice(idx, idx + 2);
    }
  }
  return text[idx];
}

/**
 * Strips matched `*` / `_` emphasis delimiters per CommonMark §6.2 delimiter-stack rules
 * in O(n) time, preserving intraword underscores (`snake_case`, `foo__bar__baz`) and unmatched runs.
 */
function stripCommonMarkEmphasis(text: string): string {
  interface DelimRun {
    ch: "*" | "_";
    start: number;
    end: number;
    origLen: number;
    canOpen: boolean;
    canClose: boolean;
  }

  const runs: DelimRun[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if ((ch === "*" || ch === "_") && !isEscapedAt(text, i)) {
      const start = i;
      while (i < text.length && text[i] === ch) i += 1;
      const before = readPrevCodePointChar(text, start);
      const after = readNextCodePointChar(text, i);
      const beforeSpace = !before || /\s/.test(before);
      const afterSpace = !after || /\s/.test(after);
      const beforePunct = Boolean(before) && CM_PUNCT_RE.test(before);
      const afterPunct = Boolean(after) && CM_PUNCT_RE.test(after);
      const leftFlanking = !afterSpace && (!afterPunct || beforeSpace || beforePunct);
      const rightFlanking = !beforeSpace && (!beforePunct || afterSpace || afterPunct);
      const canOpen =
        ch === "*" ? leftFlanking : leftFlanking && (!rightFlanking || beforePunct);
      const canClose =
        ch === "*" ? rightFlanking : rightFlanking && (!leftFlanking || afterPunct);
      if (canOpen || canClose) {
        runs.push({ ch, start, end: i, origLen: i - start, canOpen, canClose });
      }
      continue;
    }
    i += 1;
  }

  if (runs.length < 2) return text;

  const removed = new Uint8Array(text.length);
  const openers: DelimRun[] = [];

  for (const closer of runs) {
    if (closer.canClose) {
      while (closer.start < closer.end) {
        let matchIdx = -1;
        for (let k = openers.length - 1; k >= 0; k -= 1) {
          const o = openers[k];
          if (o.ch !== closer.ch || o.start >= o.end) continue;
          if (
            (o.canClose || closer.canOpen) &&
            (o.origLen + closer.origLen) % 3 === 0 &&
            (o.origLen % 3 !== 0 || closer.origLen % 3 !== 0)
          ) {
            continue;
          }
          matchIdx = k;
          break;
        }
        if (matchIdx < 0) break;
        const opener = openers[matchIdx];
        const openerLen = opener.end - opener.start;
        const closerLen = closer.end - closer.start;
        const use = openerLen >= 2 && closerLen >= 2 ? 2 : 1;
        for (let u = 0; u < use; u += 1) {
          removed[opener.end - 1 - u] = 1;
          removed[closer.start + u] = 1;
        }
        opener.end -= use;
        closer.start += use;
        openers.length = opener.start < opener.end ? matchIdx + 1 : matchIdx;
      }
    }
    if (closer.canOpen && closer.start < closer.end) {
      openers.push(closer);
    }
  }

  let out = "";
  for (let idx = 0; idx < text.length; idx += 1) {
    if (!removed[idx]) out += text[idx];
  }
  return out;
}

const CM_ASCII_PUNCT_ESCAPE_RE = /\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g;

const CM_URI_AUTOLINK_INNER_RE = /^[A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>\x00-\x1f]*$/;
const CM_EMAIL_AUTOLINK_INNER_RE =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;

const HEADING_LINK_DEST_PART =
  "\\s*(?:(?:<(?:\\\\.|[^<>\\\\\\n])*>|(?:\\\\.|[^()\\\\\\s]|\\((?:\\\\.|[^()\\\\\\s])*\\))+)(?:\\s+(?:\"(?:\\\\.|[^\"\\\\\\n])*\"|'(?:\\\\.|[^'\\\\\\n])*'|\\((?:\\\\.|[^)\\\\\\n])*\\)))?)?\\s*";
const HEADING_INLINE_IMAGE_RE = new RegExp(
  `!\\[((?:\\\\.|\\[(?:\\\\.|[^\\[\\]\\\\\\n])*\\]|[^\\[\\]\\\\\\n])*)\\]\\(${HEADING_LINK_DEST_PART}\\)`,
  "g",
);
const HEADING_INLINE_LINK_RE = new RegExp(
  `\\[((?:\\\\.|\\[(?:\\\\.|[^\\[\\]\\\\\\n])*\\]|[^\\[\\]\\\\\\n])*)\\]\\(${HEADING_LINK_DEST_PART}\\)`,
  "g",
);

function protectInlineMathForHeading(
  input: string,
  pushProtected: (rendered: string, raw?: string) => string,
): string {
  if (!input.includes("$")) return input;
  let out = "";
  let i = 0;
  const len = input.length;
  let noMoreDouble = false;
  let noMoreSingle = false;

  while (i < len) {
    if (input[i] !== "$" || isEscapedAt(input, i)) {
      out += input[i];
      i += 1;
      continue;
    }

    if (input[i + 1] === "$") {
      if (!noMoreDouble) {
        let j = i + 2;
        let closeIdx = -1;
        while (j + 1 < len) {
          if (input[j] === "$" && input[j + 1] === "$" && !isEscapedAt(input, j)) {
            if (j > i + 2) {
              closeIdx = j;
              break;
            }
          }
          j += 1;
        }
        if (closeIdx >= 0) {
          const span = input.slice(i, closeIdx + 2);
          out += pushProtected(span, span);
          i = closeIdx + 2;
          continue;
        }
        noMoreDouble = true;
      }
      out += "$$";
      i += 2;
      continue;
    }

    if (!noMoreSingle && i + 1 < len && !/\s/.test(input[i + 1])) {
      let j = i + 1;
      let closeIdx = -1;
      while (j < len) {
        if (input[j] === "$") {
          if (isEscapedAt(input, j)) {
            j += 1;
            continue;
          }
          if (input[j + 1] === "$") {
            while (j < len && input[j] === "$") j += 1;
            continue;
          }
          if (j > i + 1 && !/\s/.test(input[j - 1])) {
            closeIdx = j;
            break;
          }
        }
        j += 1;
      }
      if (closeIdx >= 0) {
        const span = input.slice(i, closeIdx + 1);
        out += pushProtected(span, span);
        i = closeIdx + 1;
        continue;
      }
      noMoreSingle = true;
    }

    out += "$";
    i += 1;
  }

  return out;
}

/**
 * Strips matched GFM `~~...~~` strikethrough delimiters in strictly O(n) time,
 * respecting backslash escapes (`\~~not~~`) with zero quadratic backtracking.
 */
function stripGfmStrikethrough(text: string): string {
  if (!text.includes("~~")) return text;
  interface TildeRun {
    pos: number;
    canOpen: boolean;
    canClose: boolean;
  }
  const runs: TildeRun[] = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] === "~") {
      if (isEscapedAt(text, i)) {
        i += 1;
        continue;
      }
      const start = i;
      while (i < text.length && text[i] === "~") i += 1;
      if (i - start === 2) {
        const before = start > 0 ? text[start - 1] : "";
        const after = i < text.length ? text[i] : "";
        const canOpen = Boolean(after) && !/\s/.test(after);
        const canClose = Boolean(before) && !/\s/.test(before);
        if (canOpen || canClose) {
          runs.push({ pos: start, canOpen, canClose });
        }
      }
      continue;
    }
    i += 1;
  }
  if (runs.length < 2) return text;
  const removed = new Uint8Array(text.length);
  const openStack: TildeRun[] = [];
  for (const run of runs) {
    if (run.canClose && openStack.length > 0) {
      const opener = openStack.pop()!;
      removed[opener.pos] = 1;
      removed[opener.pos + 1] = 1;
      removed[run.pos] = 1;
      removed[run.pos + 1] = 1;
    } else if (run.canOpen) {
      openStack.push(run);
    }
  }
  let out = "";
  for (let k = 0; k < text.length; k += 1) {
    if (!removed[k]) out += text[k];
  }
  return out;
}

function stripHeadingHtmlAndPreserveAutolinks(
  input: string,
  pushProtected: (rendered: string, raw?: string) => string,
): string {
  if (!input.includes("<")) return input;
  let out = "";
  let cursor = 0;
  let noMoreCommentClose = false;

  while (cursor < input.length) {
    const ltIdx = input.indexOf("<", cursor);
    if (ltIdx < 0) {
      out += input.slice(cursor);
      break;
    }
    out += input.slice(cursor, ltIdx);

    if (isEscapedAt(input, ltIdx)) {
      out += "<";
      cursor = ltIdx + 1;
      continue;
    }

    if (input.startsWith("<!--", ltIdx)) {
      if (input[ltIdx + 4] === ">") {
        cursor = ltIdx + 5;
        continue;
      }
      if (input.startsWith("->", ltIdx + 4)) {
        cursor = ltIdx + 6;
        continue;
      }
      if (!noMoreCommentClose) {
        const closeIdx = input.indexOf("-->", ltIdx + 4);
        if (closeIdx >= 0) {
          cursor = closeIdx + 3;
          continue;
        }
        noMoreCommentClose = true;
      }
      out += "<";
      cursor = ltIdx + 1;
      continue;
    }

    // Strict O(n) CommonMark §6.5 autolink check (cannot contain whitespace, `<`, or line breaks)
    let autoEnd = -1;
    for (let s = ltIdx + 1; s < input.length; s += 1) {
      const ch = input[s];
      if (ch === ">") {
        autoEnd = s;
        break;
      }
      if (ch === "<" || ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
        break;
      }
    }
    if (autoEnd > ltIdx + 1) {
      const inner = input.slice(ltIdx + 1, autoEnd);
      if (CM_URI_AUTOLINK_INNER_RE.test(inner) || CM_EMAIL_AUTOLINK_INNER_RE.test(inner)) {
        out += pushProtected(inner, inner);
        cursor = autoEnd + 1;
        continue;
      }
    }

    // Strict CommonMark §6.6 quote-aware HTML open/close tag (preserves `Map<K, V>`, `a <b + 1> c`, `</div class="x">`)
    const tag = parseCommonMarkHtmlTagAt(input, ltIdx, { allowNewlines: false });
    if (tag) {
      cursor = tag.end;
      continue;
    }

    out += "<";
    cursor = ltIdx + 1;
  }

  return out;
}

/**
 * Strips inline Markdown syntax (links, emphasis, HTML tags/comments, backslash escapes, code spans)
 * to produce clean heading plain text while preserving CommonMark autolinks, inline math,
 * generics (`Map<K, V>`), intraword underscores (`snake_case`), and content inside inline code spans.
 * When `definedRefLabels` is supplied, reference-style `[label][ref]` / `![alt][ref]` and shortcut
 * `[label]` / `![alt]` are ONLY stripped when the referenced label is actually defined (preserving
 * code/array indexing like `Array [i][j]`).
 */
export function stripMarkdownHeadingInline(
  text: string,
  definedRefLabels?: ReadonlySet<string>,
): string {
  const spans = findInlineCodeSpans(text);
  const protectedRendered: string[] = [];
  const protectedRaw: string[] = [];
  const pushProtected = (rendered: string, raw = rendered): string => {
    const idx = protectedRendered.length;
    protectedRendered.push(rendered);
    protectedRaw.push(raw);
    return `\uE000${idx}\uE000`;
  };
  let withCodePlaceholders = "";
  let cursor = 0;
  for (const span of spans) {
    withCodePlaceholders += text.slice(cursor, span.start);
    withCodePlaceholders += pushProtected(span.body, text.slice(span.start, span.end));
    cursor = span.end;
  }
  withCodePlaceholders += text.slice(cursor);

  const restoreCode = (s: string) =>
    s.replace(/\uE000(\d+)\uE000/g, (_m, idxStr: string) => protectedRendered[Number(idxStr)] ?? "");
  const restoreRawCode = (s: string) =>
    s.replace(/\uE000(\d+)\uE000/g, (_m, idxStr: string) => protectedRaw[Number(idxStr)] ?? "");

  const stripRefMatch = (
    whole: string,
    label: string,
    refId: string,
    offset: number,
    full: string,
  ): string => {
    if (isEscapedAt(full, offset)) return whole;
    if (definedRefLabels !== undefined) {
      const lookup = normalizeMarkdownRefLabel(restoreRawCode(refId || label));
      return definedRefLabels.has(lookup) ? label : whole;
    }
    // Without document ref context, avoid mangling code/array indexing like `matrix[i][j]`
    if (offset > 0 && /[A-Za-z0-9_]/.test(full[offset - 1])) {
      return whole;
    }
    return label;
  };

  let withoutLinks = withCodePlaceholders
    .replace(HEADING_INLINE_IMAGE_RE, (m, alt: string, off: number, s: string) =>
      isEscapedAt(s, off) ? m : alt,
    )
    .replace(HEADING_INLINE_LINK_RE, (m, label: string, off: number, s: string) =>
      isEscapedAt(s, off) ? m : label,
    )
    .replace(/!\[((?:\\.|[^\]\\])*)\]\[((?:\\.|[^[\]\\\n])*)\]/g, stripRefMatch)
    .replace(/\[((?:\\.|[^\]\\])+)\]\[((?:\\.|[^[\]\\\n])*)\]/g, stripRefMatch)
    .replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, (m, _t: string, alias: string, off: number, s: string) =>
      isEscapedAt(s, off) ? m : alias,
    )
    .replace(/\[\[([^\]]+)\]\]/g, (m, target: string, off: number, s: string) =>
      isEscapedAt(s, off) ? m : target,
    );

  if (definedRefLabels && definedRefLabels.size > 0) {
    withoutLinks = withoutLinks.replace(
      /(!?)\[((?:\\.|[^[\]\\\n])+)\](?![(\[])/g,
      (whole: string, bang: string, label: string, offset: number, full: string) => {
        if (bang === "" && label.startsWith("^")) return whole;
        const lookup = normalizeMarkdownRefLabel(restoreRawCode(label));
        if (isEscapedAt(full, offset)) {
          if (bang === "!" && definedRefLabels.has(lookup)) {
            return `!${label}`;
          }
          return whole;
        }
        return definedRefLabels.has(lookup) ? label : whole;
      },
    );
  }

  withoutLinks = protectInlineMathForHeading(withoutLinks, pushProtected);
  withoutLinks = stripGfmStrikethrough(
    stripHeadingHtmlAndPreserveAutolinks(withoutLinks, pushProtected),
  );

  const stripped = stripCommonMarkEmphasis(withoutLinks).replace(CM_ASCII_PUNCT_ESCAPE_RE, "$1");

  return restoreCode(stripped).trim();
}

/**
 * Slugifies already-rendered plain heading text (e.g. HAST / HTML textContent)
 * without re-running Markdown inline stripping.
 */
export function slugifyPlainText(plainText: string): string {
  return plainText
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * Deterministic, Unicode-friendly heading slugifier.
 * Matches GitHub/VitePress-style anchor generation consistently across TOC, preview, and HTML export.
 */
export function slugifyHeading(text: string, definedRefLabels?: ReadonlySet<string>): string {
  return slugifyPlainText(stripMarkdownHeadingInline(text, definedRefLabels));
}

/**
 * Tracks duplicate heading slugs in document order (`setup`, `setup-1`, `setup-2`)
 * so identical heading texts still resolve to unique IDs.
 * Pass `plainText = true` when inputs are already rendered DOM/HAST text rather than raw Markdown.
 */
export type SlugAllocator = ((text: string) => string) & {
  reserve: (existingId: string) => void;
};

/**
 * Tracks duplicate heading slugs in document order (`setup`, `setup-1`, `setup-2`)
 * so identical heading texts still resolve to unique IDs.
 * Call `.reserve(id)` for any pre-existing heading `id`s (e.g. `footnote-label`) before allocating.
 * Pass `plainText = true` when inputs are already rendered DOM/HAST text rather than raw Markdown.
 */
export function createSlugAllocator(
  plainText = false,
  definedRefLabels?: ReadonlySet<string>,
): SlugAllocator {
  const seen = new Map<string, number>();
  const used = new Set<string>();
  const slugger = plainText
    ? slugifyPlainText
    : (t: string) => slugifyHeading(t, definedRefLabels);
  const alloc = ((text: string) => {
    const base = slugger(text) || "section";
    let count = seen.get(base) ?? 0;
    let candidate = count === 0 ? base : `${base}-${count}`;
    while (used.has(candidate)) {
      count += 1;
      candidate = `${base}-${count}`;
    }
    seen.set(base, count + 1);
    used.add(candidate);
    return candidate;
  }) as SlugAllocator;
  alloc.reserve = (existingId: string) => {
    if (existingId) used.add(existingId);
  };
  return alloc;
}

function splitGfmTableCellsSimple(line: string): string[] {
  let stripped = line.trim();
  if (stripped.startsWith("|")) stripped = stripped.slice(1);
  if (stripped.endsWith("|")) {
    let slashes = 0;
    for (let i = stripped.length - 2; i >= 0 && stripped[i] === "\\"; i -= 1) {
      slashes += 1;
    }
    if (slashes % 2 === 0) stripped = stripped.slice(0, -1);
  }
  const cells: string[] = [];
  let cur = "";
  let escaped = false;
  for (let i = 0; i < stripped.length; i += 1) {
    const ch = stripped[i];
    if (escaped) {
      cur += `\\${ch}`;
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      continue;
    }
    if (ch === "|") {
      cells.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (escaped) cur += "\\";
  cells.push(cur.trim());
  return cells;
}

function isGfmTablePairForHeadings(headerLine: string, delimLine: string): boolean {
  if (countLeadingIndentColumns(headerLine) > 3 || countLeadingIndentColumns(delimLine) > 3) {
    return false;
  }
  const ht = headerLine.trim();
  const dt = delimLine.trim();
  if (!ht || !ht.includes("|") || !dt) return false;
  const hasPipe = dt.includes("|");
  if (!hasPipe && !/^:?-{1,}:?$/.test(dt)) return false;
  const headerCells = splitGfmTableCellsSimple(ht);
  const delimCells = splitGfmTableCellsSimple(dt);
  if (delimCells.length === 0 || delimCells.length !== headerCells.length) return false;
  if (!delimCells.every((c) => /^:?-{1,}:?$/.test(c))) return false;
  // Preserve Setext H2 (`| Col |\n---`) when delimiter has no pipe and no alignment colons
  if (!hasPipe) {
    if (/^-+$/.test(dt)) return false;
    if (!(ht.startsWith("|") && ht.endsWith("|"))) return false;
  }
  return true;
}

/**
 * Extracts ATX (`#` .. `######`) and Setext (`===` / `---`) headings outside YAML frontmatter,
 * fenced code blocks, display math (`$$`), HTML blocks/comments, GFM tables, and CommonMark
 * indented code blocks.
 * Per CommonMark, optional closing `#` sequence must be preceded by whitespace so `## C#` stays `C#`.
 */
export function extractMarkdownHeadingsCore(markdown: string): MarkdownHeadingItem[] {
  const lines = markdown.split(/\r?\n/);
  const headings: MarkdownHeadingItem[] = [];
  const startLine = findFrontmatterEndLine(lines);
  const { labels: definedRefLabels } = collectDefinedMarkdownRefLabels(lines, startLine);
  const fence = createFenceState();
  const indentState = createIndentedCodeState();
  const htmlComment = createHtmlCommentBlockState();
  const htmlBlock = createHtmlBlockState();
  const displayMath = createDisplayMathState();
  const allocSlug = createSlugAllocator(false, definedRefLabels);
  let inGfmTable = false;
  let paragraphLines: string[] = [];
  let paragraphStartLine = -1;

  for (let i = startLine; i < lines.length; i += 1) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (htmlBlock.type !== 0) {
      paragraphLines = [];
      paragraphStartLine = -1;
      inGfmTable = false;
      if (advanceCommonMarkHtmlBlockState(raw, htmlBlock, indentState) !== 0) {
        continue;
      }
    }

    if (!fence.inFence && !displayMath.inMath && htmlComment.inComment) {
      if (advanceHtmlCommentBlockState(raw, htmlComment, indentState)) {
        paragraphLines = [];
        paragraphStartLine = -1;
        inGfmTable = false;
        continue;
      }
    }
    if (!fence.inFence && !htmlComment.inComment && displayMath.inMath) {
      if (advanceDisplayMathState(raw, displayMath, indentState)) {
        paragraphLines = [];
        paragraphStartLine = -1;
        inGfmTable = false;
        continue;
      }
    }
    const wasListFence = (fence.minIndent ?? 0) > 0;
    const prevFenceMinIndent = fence.minIndent;
    const prevFenceListIndents = fence.listIndents;
    if (
      !displayMath.inMath &&
      !htmlComment.inComment &&
      updateFenceState(raw, fence, {
        allowListIndent: indentState.inList,
        listContentIndent: indentState.listContentIndent,
        maxListContentIndent: indentState.maxListContentIndent,
        listIndents: indentState.listIndents,
      })
    ) {
      resetIndentedCodeStateAfterBlock(
        indentState,
        fence.inFence ? (fence.minIndent ?? 0) > 0 : wasListFence,
        fence.inFence ? fence.minIndent : prevFenceMinIndent,
        fence.inFence ? fence.listIndents : prevFenceListIndents,
      );
      paragraphLines = [];
      paragraphStartLine = -1;
      inGfmTable = false;
      continue;
    }
    if (fence.inFence) continue;
    if (advanceHtmlCommentBlockState(raw, htmlComment, indentState)) {
      paragraphLines = [];
      paragraphStartLine = -1;
      inGfmTable = false;
      continue;
    }
    if (
      advanceCommonMarkHtmlBlockState(raw, htmlBlock, indentState, {
        canStartType7: paragraphLines.length === 0 && !inGfmTable,
      }) !== 0
    ) {
      paragraphLines = [];
      paragraphStartLine = -1;
      inGfmTable = false;
      continue;
    }
    if (advanceDisplayMathState(raw, displayMath, indentState)) {
      paragraphLines = [];
      paragraphStartLine = -1;
      inGfmTable = false;
      continue;
    }
    const leadingIndent = countLeadingIndentColumns(raw);
    if (advanceIndentedCodeState(raw, indentState)) {
      paragraphLines = [];
      paragraphStartLine = -1;
      inGfmTable = false;
      continue;
    }
    const isListNestedLine = indentState.inList && leadingIndent >= indentState.listContentIndent;

    // Setext heading underline immediately after a top-level paragraph (`===` -> H1, `---` -> H2)
    if (paragraphLines.length > 0 && leadingIndent <= 3 && !isListNestedLine) {
      const setextMatch = /^ {0,3}(=+|-+)[ \t]*$/.exec(raw);
      if (setextMatch) {
        const text = paragraphLines.join(" ").trim();
        if (text) {
          headings.push({
            level: setextMatch[1][0] === "=" ? 1 : 2,
            text,
            slug: allocSlug(text),
            line: paragraphStartLine,
          });
        }
        paragraphLines = [];
        paragraphStartLine = -1;
        resetIndentedCodeStateAfterBlock(indentState);
        continue;
      }
    }

    if (!trimmed || isListNestedLine) {
      paragraphLines = [];
      paragraphStartLine = -1;
      inGfmTable = false;
      continue;
    }

    if (leadingIndent > 3) {
      // CommonMark lazy continuation line inside an active top-level paragraph (e.g. `Heading 1\n    Heading 2\n---`)
      if (inGfmTable) {
        paragraphLines = [];
        paragraphStartLine = -1;
      } else if (paragraphLines.length > 0) {
        paragraphLines.push(trimmed);
      } else {
        paragraphLines = [];
        paragraphStartLine = -1;
      }
      continue;
    }

    // CommonMark §4.2 ATX heading: up to 3 leading spaces (never a tab), 1-6 '#', optional space/content + optional closing '#'s
    const m = raw.match(/^ {0,3}(#{1,6})(?:[ \t]+(.*)|[ \t]*)$/);
    if (m) {
      paragraphLines = [];
      paragraphStartLine = -1;
      inGfmTable = false;
      const body = (m[2] ?? "")
        .replace(/[ \t]+$/, "")
        .replace(/(?:^|[ \t]+)#+$/, "")
        .trim();
      if (!body) continue;
      headings.push({
        level: m[1].length,
        text: body,
        slug: allocSlug(body),
        line: i + 1,
      });
      continue;
    }

    // Skip non-paragraph block starters (quotes, list items, thematic breaks, ref link definitions)
    const refDef = !inGfmTable ? parseReferenceLinkDefAt(lines, i, indentState) : null;
    if (refDef) {
      paragraphLines = [];
      paragraphStartLine = -1;
      markReferenceLinkDefConsumed(indentState);
      i = refDef.endIdx;
      continue;
    }
    if (
      /^ {0,3}>/.test(raw) ||
      LIST_ITEM_LINE_RE.test(raw) ||
      BLOCK_BOUNDARY_LINE_RE.test(raw)
    ) {
      paragraphLines = [];
      paragraphStartLine = -1;
      inGfmTable = false;
      continue;
    }

    // GFM §4.10 table block (header + delimiter row) — cannot become a Setext heading on following `---`/`===`
    if (!inGfmTable && i + 1 < lines.length && isGfmTablePairForHeadings(raw, lines[i + 1])) {
      paragraphLines = [];
      paragraphStartLine = -1;
      inGfmTable = true;
      indentState.inParagraph = false;
      indentState.canStartIndentedCode = true;
      i += 1;
      continue;
    }
    if (inGfmTable) {
      paragraphLines = [];
      paragraphStartLine = -1;
      continue;
    }

    if (paragraphLines.length === 0) {
      paragraphStartLine = i + 1;
    }
    paragraphLines.push(trimmed);
  }
  return headings;
}

export interface ScrollLineAnchor {
  line: number;
  top: number;
}

export function sanitizeImageSubdir(raw?: string): string {
  if (!raw) return "assets";
  const segments = raw
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.?\//, "")
    .split("/")
    .map((s) => s.trim())
    .filter((s) => s && s !== "." && s !== ".." && !/[<>:"|?*]/.test(s));
  return segments.length > 0 ? segments.join("/") : "assets";
}

export function interpolateScrollAnchor(
  anchors: ScrollLineAnchor[],
  targetLine: number,
  maxLine: number,
  maxScrollTop: number,
): number {
  if (maxScrollTop <= 0 || maxLine <= 1) return 0;
  const clampedLine = Math.max(1, Math.min(targetLine, maxLine));
  if (anchors.length === 0) {
    return ((clampedLine - 1) / Math.max(1, maxLine - 1)) * maxScrollTop;
  }

  let prev: ScrollLineAnchor = { line: 1, top: 0 };
  let next: ScrollLineAnchor = { line: maxLine, top: maxScrollTop };

  for (const anchor of anchors) {
    if (anchor.line <= clampedLine && anchor.line >= prev.line) {
      prev = anchor;
    }
    if (anchor.line >= clampedLine && anchor.line <= next.line) {
      next = anchor;
      break;
    }
  }

  if (next.line <= prev.line) {
    return Math.max(0, Math.min(maxScrollTop, prev.top));
  }
  const ratio = (clampedLine - prev.line) / (next.line - prev.line);
  return Math.max(0, Math.min(maxScrollTop, prev.top + ratio * (next.top - prev.top)));
}

export function interpolateReverseScrollLine(
  anchors: ScrollLineAnchor[],
  targetScrollTop: number,
  maxLine: number,
  maxScrollTop: number,
): number {
  if (maxScrollTop <= 0 || maxLine <= 1) return 1;
  const clampedTop = Math.max(0, Math.min(targetScrollTop, maxScrollTop));
  if (anchors.length === 0) {
    return 1 + (clampedTop / maxScrollTop) * (maxLine - 1);
  }

  let prev: ScrollLineAnchor = { line: 1, top: 0 };
  let next: ScrollLineAnchor = { line: maxLine, top: maxScrollTop };

  for (const anchor of anchors) {
    if (anchor.top <= clampedTop && anchor.top >= prev.top) {
      prev = anchor;
    }
    if (anchor.top >= clampedTop && anchor.top <= next.top) {
      next = anchor;
      break;
    }
  }

  if (next.top <= prev.top) {
    return Math.max(1, Math.min(maxLine, prev.line));
  }
  const ratio = (clampedTop - prev.top) / (next.top - prev.top);
  return Math.max(1, Math.min(maxLine, prev.line + ratio * (next.line - prev.line)));
}
