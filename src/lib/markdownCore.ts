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

export interface FenceState {
  inFence: boolean;
  char: "" | "`" | "~";
  length: number;
  quoteDepth?: number;
  minIndent?: number;
  innerMinIndent?: number;
  maxCloseIndent?: number;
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

function deepestListIndentAtOrBelow(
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
): void {
  state.canStartIndentedCode = true;
  state.inIndentedCode = false;
  state.inParagraph = false;
  state.wasInParagraphBeforeLine = false;
  if (!preserveList) {
    state.listIndents = [];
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
      const { depth } = stripBlockquotePrefixes(quoteProbe);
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
  if (indentState) {
    const codeThreshold = indentState.inList ? indentState.maxListContentIndent + 4 : 4;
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
    indentState?.inList &&
    indent >= indentState.listContentIndent &&
    indent <= indentState.maxListContentIndent + 3
  ) {
    hasList = true;
    minIndent = deepestListIndentAtOrBelow(
      indentState.listIndents,
      indent,
      indentState.listContentIndent,
    );
    let idx = 0;
    while (idx < line.length && (line[idx] === " " || line[idx] === "\t")) idx += 1;
    cur = line.slice(idx);
    colBase = indent;
  }

  let progress = true;
  while (progress) {
    progress = false;
    const stripped = stripBlockquotePrefixes(cur);
    if (stripped.depth > 0) {
      quoteDepth += stripped.depth;
      cur = stripped.rest;
      colBase = 0;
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

/**
 * Scans a prose line (outside inline code spans) for an unclosed CommonMark §6.6 inline HTML
 * comment opener (`<!--` not closed by `-->` on the same line). Returns the index of `<!--` or -1.
 */
export function findUnclosedInlineHtmlCommentStart(line: string): number {
  const masked = maskInlineCodeSpans(line);
  let pos = 0;
  while (pos < masked.length) {
    const openIdx = masked.indexOf("<!--", pos);
    if (openIdx < 0) return -1;
    const closeIdx = masked.indexOf("-->", openIdx + 2);
    if (closeIdx < 0) return openIdx;
    pos = closeIdx + 3;
  }
  return -1;
}

/**
 * Splits a single line against an active CommonMark §6.6 mid-line inline HTML comment state.
 * Blank lines and block-level interrupting starters end the paragraph and abort any unclosed inline comment.
 */
export function partitionLineForInlineHtmlComment(
  line: string,
  state: { inInlineComment: boolean },
): {
  skipEntireLine: boolean;
  prefixVerbatim: string;
  prose: string;
  suffixVerbatim: string;
} {
  if (state.inInlineComment) {
    const trimmed = line.trim();
    const isBlockInterrupt =
      trimmed === "" ||
      /^ {0,3}(?:`{3,}|~{3,}|>|#{1,6}(?:\s|$)|\$\$)/.test(line) ||
      LIST_ITEM_LINE_RE.test(line) ||
      BLOCK_BOUNDARY_LINE_RE.test(line);
    if (isBlockInterrupt) {
      state.inInlineComment = false;
    } else {
      const closeIdx = line.indexOf("-->");
      if (closeIdx < 0) {
        return { skipEntireLine: true, prefixVerbatim: line, prose: "", suffixVerbatim: "" };
      }
      state.inInlineComment = false;
      const prefixVerbatim = line.slice(0, closeIdx + 3);
      const afterClose = line.slice(closeIdx + 3);
      const nextOpen = findUnclosedInlineHtmlCommentStart(afterClose);
      if (nextOpen >= 0) {
        state.inInlineComment = true;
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
    state.inInlineComment = true;
    return {
      skipEntireLine: false,
      prefixVerbatim: "",
      prose: line.slice(0, openIdx),
      suffixVerbatim: line.slice(openIdx),
    };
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

function stripLeadingIndentCols(line: string, targetCols: number): string {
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

/**
 * Advances CommonMark §4.4 indented-code-block tracking for a non-fenced line,
 * including indented code blocks inside list items (`indent >= maxListContentIndent + 4`).
 */
export function advanceIndentedCodeState(line: string, state: IndentedCodeState): boolean {
  const wasInParagraph = Boolean(state.inParagraph);
  state.wasInParagraphBeforeLine = wasInParagraph;

  if (line.trim() === "") {
    state.canStartIndentedCode = true;
    state.inParagraph = false;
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
      return true;
    }
    state.canStartIndentedCode = false;
    state.inParagraph = true;
    return false;
  }
  state.inIndentedCode = false;

  // Check list item / block starter at top-level or nested inside an active list item
  let listBaseCols = 0;
  let listProbe = line;
  if (state.inList && indent >= state.listContentIndent) {
    let idx = 0;
    while (idx < line.length && (line[idx] === " " || line[idx] === "\t")) idx += 1;
    listBaseCols = indent;
    listProbe = line.slice(idx);
  }

  // Setext heading underline (`===` or `---`/`--`/`-`) immediately after a paragraph ends the heading
  // and allows a following 4-space indented code block (CommonMark §4.3 + §4.4).
  if (
    wasInParagraph &&
    /^ {0,3}(?:=+|-+)[ \t]*$/.test(listProbe) &&
    (listBaseCols === 0 || indent <= state.maxListContentIndent + 3)
  ) {
    if (state.inList) {
      while (state.listIndents.length > 0 && state.listIndents[state.listIndents.length - 1] > indent) {
        state.listIndents.pop();
      }
      syncListIndentSummary(state);
    }
    state.canStartIndentedCode = true;
    state.inParagraph = false;
  } else if (
    BLOCK_BOUNDARY_LINE_RE.test(listProbe) &&
    (listBaseCols === 0 || indent <= state.maxListContentIndent + 3)
  ) {
    if (state.inList) {
      while (state.listIndents.length > 0 && state.listIndents[state.listIndents.length - 1] > indent) {
        state.listIndents.pop();
      }
      syncListIndentSummary(state);
    }
    state.canStartIndentedCode = true;
    state.inParagraph = false;
  } else if (LIST_ITEM_LINE_RE.test(listProbe)) {
    const nextContentIndent = computeListItemContentIndent(listProbe, listBaseCols);
    while (state.listIndents.length > 0 && state.listIndents[state.listIndents.length - 1] > indent) {
      state.listIndents.pop();
    }
    state.listIndents.push(nextContentIndent);
    syncListIndentSummary(state);

    const lm = LIST_MARKER_MATCH_RE.exec(listProbe);
    const markerRest = lm ? listProbe.slice(lm[0].length) : "";
    if (!markerRest.trim()) {
      // Empty list marker (`-` or `1.`) -> next line can start an indented code block inside the item
      state.canStartIndentedCode = true;
      state.inParagraph = false;
      return false;
    }
    if (lm && lm[2]) {
      const markerEnd = listBaseCols + lm[1].length;
      let wsCols = 0;
      for (let k = 0; k < lm[2].length; k += 1) {
        wsCols += lm[2][k] === "\t" ? 4 - ((markerEnd + wsCols) % 4) : 1;
      }
      if (wsCols >= 5) {
        // CommonMark §5.2: 5+ columns of spaces after list marker starts an indented code block inside the item
        state.inIndentedCode = true;
        state.canStartIndentedCode = false;
        state.inParagraph = false;
        return true;
      }
    }
    state.canStartIndentedCode = false;
    state.inParagraph = !/^(?: {0,3}>| {0,3}#{1,6}(?:\s|$)| {0,3}(?:`{3,}|~{3,}))/.test(markerRest);
  } else if (/^ {0,3}>/.test(listProbe)) {
    if (state.inList) {
      while (state.listIndents.length > 0 && state.listIndents[state.listIndents.length - 1] > indent) {
        state.listIndents.pop();
      }
      syncListIndentSummary(state);
    }
    state.canStartIndentedCode = false;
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
  }
  return false;
}

function stripBlockquotePrefixes(line: string): { depth: number; rest: string } {
  let rest = line;
  let depth = 0;
  while (true) {
    const m = /^ {0,3}>[ \t]?/.exec(rest);
    if (!m) break;
    depth += 1;
    rest = rest.slice(m[0].length);
  }
  return { depth, rest };
}

function matchListPrefixedFenceOpener(
  rest: string,
  baseListIndent: number,
  maxListIndent: number,
  outerQuoteDepth: number,
  listIndents?: readonly number[],
): {
  char: "`" | "~";
  length: number;
  indentBeforeQuote: number;
  indentAfterQuote: number;
  extraQuoteDepth: number;
} | null {
  let cur = rest;
  let colOffset = 0;
  let indentBeforeQuote = 0;
  let indentAfterQuote = 0;
  let strippedEnclosingList = false;

  const restIndent = countLeadingIndentColumns(cur);
  if (
    outerQuoteDepth === 0 &&
    baseListIndent > 0 &&
    restIndent >= baseListIndent &&
    restIndent <= maxListIndent + 3
  ) {
    let cols = 0;
    let idx = 0;
    while (idx < cur.length && (cur[idx] === " " || cur[idx] === "\t")) {
      cols += cur[idx] === "\t" ? 4 - (cols % 4) : 1;
      idx += 1;
    }
    colOffset += cols;
    indentBeforeQuote = deepestListIndentAtOrBelow(listIndents, restIndent, baseListIndent);
    cur = cur.slice(idx);
    strippedEnclosingList = true;
  }

  let matchedMarker = false;
  let extraQuoteDepth = 0;
  while (true) {
    const m = LIST_MARKER_MATCH_RE.exec(cur);
    if (m && m[2]) {
      const markerEnd = colOffset + m[1].length;
      let colsAfterMarker = 0;
      for (let i = 0; i < m[2].length; i += 1) {
        colsAfterMarker += m[2][i] === "\t" ? 4 - ((markerEnd + colsAfterMarker) % 4) : 1;
      }
      // CommonMark §5.2: 5+ columns of spaces after list marker starts an indented code block, not a fence
      if (colsAfterMarker >= 5) return null;
      const stepCols = m[1].length + colsAfterMarker;
      colOffset += stepCols;
      if (extraQuoteDepth === 0 && outerQuoteDepth === 0) {
        indentBeforeQuote += stepCols;
      } else {
        indentAfterQuote += stepCols;
      }
      cur = cur.slice(m[0].length);
      matchedMarker = true;
      continue;
    }
    if (matchedMarker || strippedEnclosingList) {
      const q = /^ {0,3}>[ \t]?/.exec(cur);
      if (q) {
        extraQuoteDepth += 1;
        indentAfterQuote = 0;
        let qCols = 0;
        for (let i = 0; i < q[0].length; i += 1) {
          qCols += q[0][i] === "\t" ? 4 - ((colOffset + qCols) % 4) : 1;
        }
        colOffset += qCols;
        cur = cur.slice(q[0].length);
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
  return {
    char: ch,
    length: open[1].length,
    indentBeforeQuote,
    indentAfterQuote,
    extraQuoteDepth,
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
}

/**
 * Updates fenced code block state per CommonMark §4.5 rules, including fences nested
 * inside blockquotes (`> ``` `), indented inside list items (`allowListIndent`),
 * and opened directly on a list-item line (`- ```lang`, `1. ```lang`, `- > ```lang`, `- > - ```lang`).
 * Returns true if this line opened or closed a fence.
 */
export function updateFenceState(
  line: string,
  state: FenceState,
  options?: UpdateFenceOptions,
): boolean {
  const { depth, rest } = stripBlockquotePrefixes(line);

  if (!state.inFence) {
    const indent = countLeadingIndentColumns(rest);
    const baseListIndent =
      depth === 0 && options?.allowListIndent ? Math.max(2, options.listContentIndent ?? 2) : 0;
    const maxListIndent =
      depth === 0 && options?.allowListIndent
        ? Math.max(baseListIndent, options.maxListContentIndent ?? baseListIndent)
        : 0;
    const isListNested =
      baseListIndent > 0 && indent >= baseListIndent && indent <= maxListIndent + 3;
    if (isListNested || indent <= 3) {
      const trimmed = rest.trim();
      const open = trimmed.match(/^(`{3,}|~{3,})/);
      if (open) {
        const ch = open[1][0] as "`" | "~";
        // Backtick info strings cannot contain backticks in CommonMark
        if (ch === "`" && trimmed.slice(open[1].length).includes("`")) {
          return false;
        }
        const activeListIndent = isListNested
          ? deepestListIndentAtOrBelow(options?.listIndents, indent, Math.min(indent, maxListIndent))
          : 0;
        state.inFence = true;
        state.char = ch;
        state.length = open[1].length;
        state.quoteDepth = depth;
        state.minIndent = activeListIndent;
        state.innerMinIndent = 0;
        state.maxCloseIndent = isListNested ? Math.max(activeListIndent + 3, indent) : 3;
        return true;
      }
    }

    const listInlineFence = matchListPrefixedFenceOpener(
      rest,
      baseListIndent,
      maxListIndent,
      depth,
      options?.listIndents,
    );
    if (listInlineFence) {
      state.inFence = true;
      state.char = listInlineFence.char;
      state.length = listInlineFence.length;
      state.quoteDepth = depth + listInlineFence.extraQuoteDepth;
      state.minIndent = depth === 0 ? listInlineFence.indentBeforeQuote : 0;
      state.innerMinIndent = listInlineFence.indentAfterQuote;
      state.maxCloseIndent =
        state.quoteDepth > 0
          ? Math.max(listInlineFence.indentAfterQuote + 3, 3)
          : Math.max(listInlineFence.indentBeforeQuote + 3, 3);
      return true;
    }
    return false;
  }

  const targetQuoteDepth = state.quoteDepth ?? 0;
  const minIndent = state.minIndent ?? 0;
  const innerMinIndent = state.innerMinIndent ?? 0;
  const maxCloseIndent = state.maxCloseIndent ?? 3;

  const dedentOptions = (targetIndent: number): UpdateFenceOptions => {
    const outer = options?.listIndents?.filter((li) => li <= targetIndent) ?? [];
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

  if (targetQuoteDepth > 0) {
    let quoteInput = line;
    let effectiveDepth = depth;
    if (minIndent > 0) {
      const lineIndent = countLeadingIndentColumns(line);
      if (line.trim() !== "" && lineIndent < minIndent) {
        resetFenceFields(state);
        return updateFenceState(line, state, dedentOptions(lineIndent));
      }
      if (line.trim() === "") {
        resetFenceFields(state);
        return false;
      }
      quoteInput = stripLeadingIndentCols(line, minIndent);
      effectiveDepth = stripBlockquotePrefixes(quoteInput).depth;
    }

    if (effectiveDepth < targetQuoteDepth) {
      // Blockquote ended; close the nested fence and re-evaluate this line outside it
      resetFenceFields(state);
      return updateFenceState(
        line,
        state,
        minIndent > 0
          ? {
              allowListIndent: true,
              listContentIndent: minIndent,
              maxListContentIndent: minIndent,
              listIndents: [minIndent],
            }
          : options,
      );
    }
    let inner = quoteInput;
    for (let d = 0; d < targetQuoteDepth; d += 1) {
      const m = /^ {0,3}>[ \t]?/.exec(inner);
      if (!m) break;
      inner = inner.slice(m[0].length);
    }
    const innerIndent = countLeadingIndentColumns(inner);
    if (innerMinIndent > 0 && inner.trim() !== "" && innerIndent < innerMinIndent) {
      // Dedented out of a list item nested inside the blockquote (e.g. `> - ```js` -> `> prose`, or `100. > - ```js` -> `     > ```py`)
      resetFenceFields(state);
      return updateFenceState(
        line,
        state,
        minIndent > 0
          ? {
              allowListIndent: true,
              listContentIndent: minIndent,
              maxListContentIndent: minIndent,
              listIndents: [minIndent],
            }
          : { allowListIndent: false },
      );
    }
    if (innerIndent <= maxCloseIndent) {
      const closeRe = state.char === "`" ? /^(`{3,})\s*$/ : /^(~{3,})\s*$/;
      const close = inner.trim().match(closeRe);
      if (close && close[1].length >= state.length) {
        resetFenceFields(state);
        return true;
      }
    }
    return false;
  }

  const indent = countLeadingIndentColumns(line);
  if (minIndent > 0 && line.trim() !== "" && indent < minIndent) {
    // Line dedented out of the enclosing list item; terminate its nested fence and
    // re-evaluate this line in the outer list or at top level.
    resetFenceFields(state);
    return updateFenceState(line, state, dedentOptions(indent));
  }

  if (indent > maxCloseIndent) return false;
  const closeRe = state.char === "`" ? /^(`{3,})\s*$/ : /^(~{3,})\s*$/;
  const close = line.trim().match(closeRe);
  if (close && close[1].length >= state.length) {
    resetFenceFields(state);
    return true;
  }
  return false;
}

function isSingleLineDisplayMathLine(line: string, trimmed: string): boolean {
  return (
    countLeadingIndentColumns(line) <= 3 &&
    trimmed.startsWith("$$") &&
    trimmed.endsWith("$$") &&
    trimmed.length > 4 &&
    !trimmed.slice(2, -2).includes("$$")
  );
}

/**
 * Determines whether the 0-based `targetLineIndex` falls inside a CommonMark fenced code block,
 * respecting YAML frontmatter, display math (`$$`), indented code blocks, HTML comment blocks,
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
  let inBlockMath = false;

  for (let i = startLine; i < limit; i += 1) {
    const line = lines[i];
    if (!fence.inFence && !inBlockMath && htmlComment.inComment) {
      if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) continue;
    }
    const wasListFence = (fence.minIndent ?? 0) > 0;
    const prevFenceMinIndent = fence.minIndent;
    if (
      !inBlockMath &&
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
      );
      continue;
    }
    if (fence.inFence) continue;
    const trimmed = line.trim();
    if (inBlockMath) {
      if (trimmed === "$$" && countLeadingIndentColumns(line) <= 3) {
        inBlockMath = false;
        resetIndentedCodeStateAfterBlock(indentState);
      }
      continue;
    }
    if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) continue;
    if (advanceIndentedCodeState(line, indentState)) continue;
    if (trimmed === "$$" && countLeadingIndentColumns(line) <= 3) {
      inBlockMath = true;
      resetIndentedCodeStateAfterBlock(indentState);
      continue;
    }
    if (isSingleLineDisplayMathLine(line, trimmed)) {
      resetIndentedCodeStateAfterBlock(indentState);
      continue;
    }
  }

  if (!fence.inFence) return false;
  // Check whether the target line itself dedents out of a list/blockquote fence
  if (
    targetLineIndex < lines.length &&
    ((fence.quoteDepth ?? 0) > 0 || (fence.minIndent ?? 0) > 0)
  ) {
    const probe: FenceState = { ...fence };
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
  /^(?:<([^>\r\n]+)>|([^\s<>]+))(?:[ \t]+((?:"(?:\\.|[^"\r\n])*"|'(?:\\.|[^'\r\n])*'|\((?:\\.|[^)\r\n])*\))))?[ \t]*$/;
const REF_DEF_TITLE_ONLY_RE =
  /^[ \t]*(?:"(?:\\.|[^"\r\n])*"|'(?:\\.|[^'\r\n])*'|\((?:\\.|[^)\r\n])*\))[ \t]*$/;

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
  let openedNewContainerOnLine = false;

  if (
    indentState?.inList &&
    indent >= indentState.listContentIndent &&
    indent <= indentState.maxListContentIndent + 3
  ) {
    let idx = 0;
    while (idx < raw.length && (raw[idx] === " " || raw[idx] === "\t")) idx += 1;
    rest = raw.slice(idx);
    listIndentBeforeQuote = deepestListIndentAtOrBelow(
      indentState.listIndents,
      indent,
      indentState.listContentIndent,
    );
  }

  let progress = true;
  let colBase = listIndentBeforeQuote > 0 ? indent : 0;
  while (progress) {
    progress = false;
    const stripped = stripBlockquotePrefixes(rest);
    if (stripped.depth > 0) {
      quoteDepth += stripped.depth;
      rest = stripped.rest;
      colBase = 0;
      openedNewContainerOnLine = true;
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
        openedNewContainerOnLine = true;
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
  if (indentState?.wasInParagraphBeforeLine && !openedNewContainerOnLine) {
    return null;
  }

  const head = REF_DEF_HEAD_RE.exec(rest);
  if (!head) return null;
  const key = normalizeMarkdownRefLabel(head[1]);
  if (!key) return null;
  const afterColon = head[2].trim();

  const stripContinuationPrefix = (ln: string): string | null => {
    let cur = ln;
    if (listIndentBeforeQuote > 0) {
      if (countLeadingIndentColumns(cur) < listIndentBeforeQuote) return null;
      cur = stripLeadingIndentCols(cur, listIndentBeforeQuote);
    }
    if (quoteDepth > 0) {
      const s = stripBlockquotePrefixes(cur);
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
 * frontmatter, fences, display math, HTML comments, and indented code blocks.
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
  const inlineComment = { inInlineComment: false };
  let inBlockMath = false;

  for (let i = startLine; i < lines.length; i += 1) {
    const line = lines[i];
    if (!fence.inFence && !inBlockMath && htmlComment.inComment) {
      if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) continue;
    }
    if (!inBlockMath && !htmlComment.inComment) {
      const wasListFence = (fence.minIndent ?? 0) > 0;
      const prevFenceMinIndent = fence.minIndent;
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
        );
        inlineComment.inInlineComment = false;
        continue;
      }
    }
    if (fence.inFence) continue;

    const trimmed = line.trim();
    if (inBlockMath) {
      if (trimmed === "$$" && countLeadingIndentColumns(line) <= 3) {
        inBlockMath = false;
        resetIndentedCodeStateAfterBlock(indentState);
      }
      continue;
    }
    if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) {
      inlineComment.inInlineComment = false;
      continue;
    }
    if (advanceIndentedCodeState(line, indentState)) {
      inlineComment.inInlineComment = false;
      continue;
    }
    if (trimmed === "$$" && countLeadingIndentColumns(line) <= 3) {
      inBlockMath = true;
      inlineComment.inInlineComment = false;
      resetIndentedCodeStateAfterBlock(indentState);
      continue;
    }
    if (isSingleLineDisplayMathLine(line, trimmed)) {
      inlineComment.inInlineComment = false;
      resetIndentedCodeStateAfterBlock(indentState);
      continue;
    }
    const inlinePart = partitionLineForInlineHtmlComment(line, inlineComment);
    if (inlinePart.skipEntireLine) continue;

    const def = parseReferenceLinkDefAt(lines, i, indentState);
    if (def) {
      labels.add(def.key);
      for (let d = i; d <= def.endIdx; d += 1) {
        defLineIndices.add(d);
      }
      indentState.inParagraph = false;
      indentState.canStartIndentedCode = true;
      i = def.endIdx;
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

/**
 * Strips inline Markdown syntax (links, emphasis, HTML tags, backslash escapes, code spans) to
 * produce clean heading plain text while preserving intraword underscores (`snake_case`) and
 * content inside inline code spans.
 * When `definedRefLabels` is supplied, reference-style `[label][ref]` / `![alt][ref]` are ONLY
 * stripped when the referenced label is actually defined (preserving code like `matrix[i][j]`).
 */
export function stripMarkdownHeadingInline(
  text: string,
  definedRefLabels?: ReadonlySet<string>,
): string {
  const spans = findInlineCodeSpans(text);
  const codeSpans: string[] = [];
  let withCodePlaceholders = "";
  let cursor = 0;
  for (const span of spans) {
    withCodePlaceholders += text.slice(cursor, span.start);
    const idx = codeSpans.length;
    codeSpans.push(span.body);
    withCodePlaceholders += `\uE000${idx}\uE000`;
    cursor = span.end;
  }
  withCodePlaceholders += text.slice(cursor);

  const restoreCode = (s: string) =>
    s.replace(/\uE000(\d+)\uE000/g, (_m, idxStr: string) => codeSpans[Number(idxStr)] ?? "");

  const stripRefMatch = (
    whole: string,
    label: string,
    refId: string,
    offset: number,
    full: string,
  ): string => {
    if (isEscapedAt(full, offset)) return whole;
    if (definedRefLabels !== undefined) {
      const lookup = normalizeMarkdownRefLabel(restoreCode(refId || label));
      return definedRefLabels.has(lookup) ? label : whole;
    }
    // Without document ref context, avoid mangling code/array indexing like `matrix[i][j]`
    if (offset > 0 && /[A-Za-z0-9_]/.test(full[offset - 1])) {
      return whole;
    }
    return label;
  };

  const withoutLinks = withCodePlaceholders
    .replace(/!\[((?:\\.|[^\]\\])*)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, (m, alt: string, off: number, s: string) =>
      isEscapedAt(s, off) ? m : alt,
    )
    .replace(/\[((?:\\.|[^\]\\])+)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, (m, label: string, off: number, s: string) =>
      isEscapedAt(s, off) ? m : label,
    )
    .replace(/!\[((?:\\.|[^\]\\])*)\]\[((?:\\.|[^[\]\\\n])*)\]/g, stripRefMatch)
    .replace(/\[((?:\\.|[^\]\\])+)\]\[((?:\\.|[^[\]\\\n])*)\]/g, stripRefMatch)
    .replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, (m, _t: string, alias: string, off: number, s: string) =>
      isEscapedAt(s, off) ? m : alias,
    )
    .replace(/\[\[([^\]]+)\]\]/g, (m, target: string, off: number, s: string) =>
      isEscapedAt(s, off) ? m : target,
    )
    .replace(/~~(?!\s)([^\n]+?)(?<!\s)~~/g, "$1")
    .replace(/<\/?[A-Za-z][^>\n]*>/g, "");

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

/**
 * Extracts ATX (`#` .. `######`) and Setext (`===` / `---`) headings outside YAML frontmatter,
 * fenced code blocks, display math (`$$`), HTML comment blocks, and CommonMark indented code blocks.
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
  const allocSlug = createSlugAllocator(false, definedRefLabels);
  let inBlockMath = false;
  let paragraphLines: string[] = [];
  let paragraphStartLine = -1;

  for (let i = startLine; i < lines.length; i += 1) {
    const raw = lines[i];
    if (!fence.inFence && !inBlockMath && htmlComment.inComment) {
      if (advanceHtmlCommentBlockState(raw, htmlComment, indentState)) {
        paragraphLines = [];
        paragraphStartLine = -1;
        continue;
      }
    }
    const wasListFence = (fence.minIndent ?? 0) > 0;
    const prevFenceMinIndent = fence.minIndent;
    if (
      !inBlockMath &&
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
      );
      paragraphLines = [];
      paragraphStartLine = -1;
      continue;
    }
    if (fence.inFence) continue;
    const trimmed = raw.trim();
    if (inBlockMath) {
      if (trimmed === "$$" && countLeadingIndentColumns(raw) <= 3) {
        inBlockMath = false;
        resetIndentedCodeStateAfterBlock(indentState);
      }
      continue;
    }
    if (advanceHtmlCommentBlockState(raw, htmlComment, indentState)) {
      paragraphLines = [];
      paragraphStartLine = -1;
      continue;
    }
    const leadingIndent = countLeadingIndentColumns(raw);
    if (advanceIndentedCodeState(raw, indentState)) {
      paragraphLines = [];
      paragraphStartLine = -1;
      continue;
    }
    const isListNestedLine = indentState.inList && leadingIndent >= indentState.listContentIndent;
    if (trimmed === "$$" && leadingIndent <= 3) {
      inBlockMath = true;
      resetIndentedCodeStateAfterBlock(indentState);
      paragraphLines = [];
      paragraphStartLine = -1;
      continue;
    }
    if (isSingleLineDisplayMathLine(raw, trimmed)) {
      resetIndentedCodeStateAfterBlock(indentState);
      paragraphLines = [];
      paragraphStartLine = -1;
      continue;
    }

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
      continue;
    }

    if (leadingIndent > 3) {
      // CommonMark lazy continuation line inside an active top-level paragraph (e.g. `Heading 1\n    Heading 2\n---`)
      if (paragraphLines.length > 0) {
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
    const refDef = parseReferenceLinkDefAt(lines, i, indentState);
    if (refDef) {
      paragraphLines = [];
      paragraphStartLine = -1;
      indentState.inParagraph = false;
      indentState.canStartIndentedCode = true;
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
