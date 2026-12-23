import {
  advanceCommonMarkHtmlBlockState,
  advanceDisplayMathState,
  advanceHtmlCommentBlockState,
  advanceIndentedCodeState,
  countLeadingIndentColumns,
  createDisplayMathState,
  createFenceState,
  createHtmlBlockState,
  createHtmlCommentBlockState,
  createIndentedCodeState,
  deepestListIndentAtOrBelow,
  findFrontmatterEndLine,
  getActiveBqIndentedCodeState,
  isCommonMarkHtmlBlockInterrupt,
  isGfmTableStart,
  isGfmTableTerminatorLine,
  isLineIndexInsideFence,
  matchListMarkerAt,
  parseYamlFlowArray,
  stripBlockquotePrefixes,
  stripLeadingIndentCols,
  syncIndentedCodeStateAfterFence,
  unquoteYamlFlowScalar,
  updateFenceState,
  type IndentedCodeState,
} from "./markdownCore";

export interface FrontmatterEntry {
  key: string;
  value: string | string[];
}

export interface ParsedFrontmatter {
  entries: FrontmatterEntry[];
  body: string;
}

const unquoteYamlScalar = unquoteYamlFlowScalar;

export function extractFrontmatter(markdown: string): ParsedFrontmatter | null {
  // Fast-path: documents not starting with `---` (optionally after UTF-8 BOM) have no YAML frontmatter.
  if (!markdown || !/^\uFEFF?---[ \t]*(?:\r?\n|$)/.test(markdown.slice(0, 128))) return null;
  const allLines = markdown.split(/\r?\n/);
  const fmEnd = findFrontmatterEndLine(allLines);
  if (fmEnd <= 1) return null;

  const lineEnding = markdown.includes("\r\n") ? "\r\n" : "\n";
  const body = allLines.slice(fmEnd).join(lineEnding);
  const lines = allLines.slice(1, fmEnd - 1);
  const entries: FrontmatterEntry[] = [];

  let activeEntry: FrontmatterEntry | null = null;
  let activeAcceptsList = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Multi-line YAML list item ("- item" or "  - item") — only when the active key accepts a list
    // (never convert an indented `- bullet` inside a `|`/`>` block scalar into a tag array).
    const listItemMatch = /^\s*-\s+(.+)$/.exec(rawLine);
    if (listItemMatch && activeEntry && activeAcceptsList) {
      const itemVal = unquoteYamlScalar(listItemMatch[1]);
      if (Array.isArray(activeEntry.value)) {
        activeEntry.value.push(itemVal);
      } else {
        activeEntry.value = activeEntry.value
          ? [activeEntry.value, itemVal]
          : [itemVal];
      }
      continue;
    }

    // Indented continuation (block scalar or nested map line — must precede `#` comment check so block scalars keep `## ...`)
    if (/^[ \t]+/.test(rawLine) && activeEntry) {
      if (trimmed.startsWith("#") && activeAcceptsList) continue;
      if (Array.isArray(activeEntry.value)) {
        activeEntry.value.push(unquoteYamlScalar(trimmed));
      } else {
        activeEntry.value = activeEntry.value ? `${activeEntry.value} ${trimmed}` : trimmed;
      }
      continue;
    }

    if (trimmed.startsWith("#")) continue;

    const kvMatch = /^([\p{L}\p{N}_.-]+)\s*:(?:[ \t]+(.*)|[ \t]*)$/u.exec(rawLine);
    if (!kvMatch) {
      return null;
    }

    const key = kvMatch[1].trim();
    const rawValue = (kvMatch[2] ?? "").trim();

    if (!rawValue) {
      const entry: FrontmatterEntry = { key, value: [] };
      entries.push(entry);
      activeEntry = entry;
      activeAcceptsList = true;
      continue;
    }

    if (/^[|>][+-]?\d*$/.test(rawValue)) {
      const entry: FrontmatterEntry = { key, value: "" };
      entries.push(entry);
      activeEntry = entry;
      activeAcceptsList = false;
      continue;
    }

    activeAcceptsList = false;
    if (rawValue.startsWith("[") && rawValue.endsWith("]")) {
      const items = parseYamlFlowArray(rawValue);
      const entry: FrontmatterEntry = { key, value: items };
      entries.push(entry);
      activeEntry = entry;
    } else {
      const entry: FrontmatterEntry = { key, value: unquoteYamlScalar(rawValue) };
      entries.push(entry);
      activeEntry = entry;
    }
  }

  const validEntries = entries.filter((entry) =>
    Array.isArray(entry.value) ? entry.value.length > 0 : entry.value.length > 0,
  );
  if (validEntries.length === 0) return null;

  return { entries: validEntries, body };
}

// Linear-time GFM task line parser supporting nested list/blockquote prefixes
// (e.g. `- [ ]`, `> - [ ]`, `- - [ ]`, `1. - [ ]`, `- > - [ ]`, `> - l1\n>   - l2\n>     - [ ] t`) with zero ReDoS risk.
// Index scanning requires non-whitespace task text after `]` (per GFM spec), whereas
// line-targeted toggling also accepts `- [ ]\n  continuation` lines already confirmed by DOM AST.
function matchGfmTaskLine(
  line: string,
  requireText: boolean,
  bqMaxListIndent = 0,
): { prefix: string; mark: string; suffix: string } | null {
  if (!line.includes("[")) return null;
  let pos = 0;
  let col = 0;
  const len = line.length;
  while (pos < len && (line[pos] === " " || line[pos] === "\t")) {
    col += line[pos] === "\t" ? 4 - (col % 4) : 1;
    pos += 1;
  }

  let lastWasListMarker = false;
  while (pos < len) {
    if (line[pos] === ">") {
      pos += 1;
      col += 1;
      let extraCols = 0;
      if (pos < len && line[pos] === " ") {
        pos += 1;
        col += 1;
      } else if (pos < len && line[pos] === "\t") {
        const tabWidth = 4 - (col % 4);
        extraCols += tabWidth - 1;
        col += tabWidth;
        pos += 1;
      }
      while (pos < len && (line[pos] === " " || line[pos] === "\t")) {
        const step = line[pos] === "\t" ? 4 - (col % 4) : 1;
        extraCols += step;
        col += step;
        pos += 1;
      }
      // CommonMark §5.1 + §4.4: 4+ columns after the optional space starts an indented code block inside
      // the quote UNLESS we are inside a nested list in that quote (bqMaxListIndent > 0) or DOM-confirmed (< 0).
      if (bqMaxListIndent >= 0) {
        const bqLimit = bqMaxListIndent > 0 ? bqMaxListIndent + 4 : 4;
        if (extraCols >= bqLimit) return null;
      }
      lastWasListMarker = false;
      continue;
    }
    // CommonMark §5.2: ordered list markers have 1–9 digits; 5+ whitespace columns after marker starts indented code
    const lm = matchListMarkerAt(line, pos, col);
    if (lm && lm.markerStartPos === pos && lm.wsCols > 0) {
      if (lm.wsCols >= 5) return null;
      pos = lm.wsEndPos;
      col = lm.nextCol;
      lastWasListMarker = true;
      continue;
    }
    break;
  }

  if (!lastWasListMarker) return null;
  const rest = line.slice(pos);
  const boxMatch = requireText
    ? /^\[([ \txX])(\][ \t]+\S.*)$/.exec(rest)
    : /^\[([ \txX])(\](?:[ \t].*|$))$/.exec(rest);
  if (!boxMatch) return null;

  return {
    prefix: `${line.slice(0, pos)}[`,
    mark: boxMatch[1],
    suffix: boxMatch[2],
  };
}

// Linear-time helpers (zero ReDoS risk) for newline-split GFM task items (`-\n  [ ] task` / `> -\n>   [ ] task`)
interface EmptyListMarkerInfo {
  outerListIndent: number;
  quoteDepth: number;
  contentIndent: number;
}

function parseEmptyListMarkerLine(
  line: string,
  outerListIndent = 0,
  bqListIndents?: readonly number[],
): EmptyListMarkerInfo | null {
  let lastNonWs = line.length - 1;
  while (lastNonWs >= 0 && (line[lastNonWs] === " " || line[lastNonWs] === "\t")) {
    lastNonWs -= 1;
  }
  if (lastNonWs < 0) return null;
  const lastCh = line[lastNonWs];
  if (lastCh !== "-" && lastCh !== "*" && lastCh !== "+" && lastCh !== "." && lastCh !== ")") {
    return null;
  }

  let workLine = line;
  let colBase = 0;
  let effectiveOuterIndent = 0;

  if (outerListIndent > 0 && countLeadingIndentColumns(line) >= outerListIndent) {
    workLine = stripLeadingIndentCols(line, outerListIndent);
    colBase = outerListIndent;
    effectiveOuterIndent = outerListIndent;
  }

  // Peel leading non-final list marker(s) before a nested blockquote or inner empty list marker
  // (e.g. `- > -`, `100. > -`, `  - > -`, `- -`) in strictly O(n) time without slicing.
  let pos = 0;
  while (pos < workLine.length) {
    const lm = matchListMarkerAt(workLine, pos, colBase);
    if (!lm || lm.isEmpty || lm.wsCols === 0 || lm.wsCols >= 5) break;
    colBase = lm.contentCols;
    effectiveOuterIndent = colBase;
    pos = lm.wsEndPos;
  }

  const probe = pos === 0 ? workLine : workLine.slice(pos);
  const stripped = stripBlockquotePrefixes(probe, Infinity, colBase);
  const rest = stripped.rest;
  const restQuoteEndCol = stripped.endCol;

  // When inside a blockquote, honor any active nested list indent stack (`> - l1\n>\n>   - l2\n>\n>     -`)
  const innerIndent = countLeadingIndentColumns(rest);
  const activeInnerListIndent =
    stripped.depth > 0 && bqListIndents && bqListIndents.length > 0
      ? deepestListIndentAtOrBelow(bqListIndents, innerIndent, 0)
      : 0;

  let innerProbe = rest;
  let innerColOffset = 0;
  if (
    activeInnerListIndent > 0 &&
    innerIndent >= activeInnerListIndent &&
    innerIndent <= activeInnerListIndent + 3
  ) {
    innerProbe = stripLeadingIndentCols(rest, activeInnerListIndent);
    innerColOffset = activeInnerListIndent;
  }

  let innerPos = 0;
  let innerCol = restQuoteEndCol + innerColOffset;
  while (innerPos < innerProbe.length) {
    const ilm = matchListMarkerAt(innerProbe, innerPos, innerCol);
    if (!ilm || ilm.isEmpty || ilm.wsCols === 0 || ilm.wsCols >= 5) break;
    innerCol = ilm.contentCols;
    innerPos = ilm.wsEndPos;
  }

  const finalRest = innerPos === 0 ? innerProbe : innerProbe.slice(innerPos);
  const finalMarker = matchListMarkerAt(finalRest, 0, innerCol);
  if (!finalMarker || !finalMarker.isEmpty) return null;

  const contentIndent =
    stripped.depth > 0
      ? finalMarker.contentCols - restQuoteEndCol
      : finalMarker.contentCols - effectiveOuterIndent;

  return {
    outerListIndent: effectiveOuterIndent,
    quoteDepth: stripped.depth,
    contentIndent,
  };
}

function getLineTaskContainerContext(
  line: string,
  indentState: IndentedCodeState,
): {
  activeOuterIndent: number;
  outerListIndent: number;
  quoteDepth: number;
  bqListIndents: number[];
} {
  const lineIndent = countLeadingIndentColumns(line);
  const activeOuterIndent = indentState.inList
    ? deepestListIndentAtOrBelow(indentState.listIndents, lineIndent, 0)
    : 0;
  let outerListIndent = 0;
  let quoteProbe = line;
  let quoteStartCol = 0;
  if (activeOuterIndent > 0 && lineIndent <= activeOuterIndent + 3) {
    outerListIndent = activeOuterIndent;
    quoteProbe = stripLeadingIndentCols(line, activeOuterIndent);
    quoteStartCol = activeOuterIndent;
  }
  let strippedQuote = stripBlockquotePrefixes(quoteProbe, Infinity, quoteStartCol);
  if (strippedQuote.depth === 0 && quoteProbe.includes(">")) {
    let probePos = 0;
    let probeCol = quoteStartCol;
    let peeledIndent = outerListIndent;
    while (probePos < quoteProbe.length) {
      const lm = matchListMarkerAt(quoteProbe, probePos, probeCol);
      if (!lm || lm.wsCols === 0 || lm.wsCols >= 5) break;
      probeCol = lm.contentCols;
      peeledIndent = probeCol;
      probePos = lm.wsEndPos;
    }
    if (peeledIndent > outerListIndent) {
      const inlineQ = stripBlockquotePrefixes(quoteProbe.slice(probePos), Infinity, probeCol);
      if (inlineQ.depth > 0) {
        outerListIndent = peeledIndent;
        strippedQuote = inlineQ;
      }
    }
  }
  const bqState =
    strippedQuote.depth > 0
      ? getActiveBqIndentedCodeState(indentState, outerListIndent, strippedQuote.depth)
      : undefined;
  return {
    activeOuterIndent,
    outerListIndent,
    quoteDepth: strippedQuote.depth,
    bqListIndents: bqState?.inList ? [...bqState.listIndents] : [],
  };
}

function matchIndentedTaskBoxLine(
  line: string,
  requireText: boolean,
  expectedQuoteDepth: number,
  minContentIndent: number,
  outerListIndent = 0,
): { prefix: string; mark: string; suffix: string } | null {
  let pos = 0;
  let col = 0;
  let virtualSpaces = 0;
  const len = line.length;

  if (outerListIndent > 0) {
    while (pos < len && col < outerListIndent && (line[pos] === " " || line[pos] === "\t")) {
      col += line[pos] === "\t" ? 4 - (col % 4) : 1;
      pos += 1;
    }
    if (col < outerListIndent) return null;
    virtualSpaces = col - outerListIndent;
  }

  let depth = 0;
  while (pos < len) {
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

  // Must match the exact blockquote nesting depth of the preceding empty list marker line
  if (depth !== expectedQuoteDepth) return null;

  let boxIndent = virtualSpaces;
  while (pos < len && (line[pos] === " " || line[pos] === "\t")) {
    const step = line[pos] === "\t" ? 4 - (col % 4) : 1;
    boxIndent += step;
    col += step;
    pos += 1;
  }

  // CommonMark §5.2 + §4.4: must reach item content indent and stay below indented-code (+4)
  if (boxIndent < minContentIndent || boxIndent >= minContentIndent + 4) return null;

  const rest = line.slice(pos);
  const m = requireText
    ? /^\[([ \txX])(\][ \t]+\S.*)$/.exec(rest)
    : /^\[([ \txX])(\](?:[ \t]+\S.*|[ \t]*))$/.exec(rest);
  if (!m) return null;
  return { prefix: `${line.slice(0, pos)}[`, mark: m[1], suffix: m[2] };
}

export function toggleTaskListCheckboxAtLine(markdown: string, lineNumber1Based: number): string {
  if (lineNumber1Based < 1) return markdown;
  const lineEnding = markdown.includes("\r\n") ? "\r\n" : "\n";
  const lines = markdown.split(/\r?\n/);
  const idx = lineNumber1Based - 1;
  if (idx < 0 || idx >= lines.length) return markdown;

  const startLine = findFrontmatterEndLine(lines);
  if (idx < startLine) return markdown;

  // Scan container state up to `idx` so we skip HTML blocks / fences / comments / display math / indented code
  // and recover the exact outer list indent for newline-split tasks inside list-nested blockquotes.
  const fence = createFenceState();
  const indentState = createIndentedCodeState();
  const htmlComment = createHtmlCommentBlockState();
  const htmlBlock = createHtmlBlockState();
  const displayMath = createDisplayMathState();
  let outerIndentAtIdx = 0;
  let outerIndentAtPrev = 0;
  let bqListIndentsAtIdx: number[] = [];
  let bqListIndentsAtPrev: number[] = [];
  let inGfmTable = false;

  for (let i = startLine; i <= idx; i += 1) {
    const line = lines[i];
    if (htmlBlock.type !== 0) {
      if (advanceCommonMarkHtmlBlockState(line, htmlBlock, indentState) !== 0) {
        inGfmTable = false;
        if (i === idx) return markdown;
        continue;
      }
    }
    if (!fence.inFence && !displayMath.inMath && htmlComment.inComment) {
      if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) {
        inGfmTable = false;
        if (i === idx) return markdown;
        continue;
      }
    }
    if (!fence.inFence && !htmlComment.inComment && displayMath.inMath) {
      if (advanceDisplayMathState(line, displayMath, indentState)) {
        inGfmTable = false;
        if (i === idx) return markdown;
        continue;
      }
    }
    if (
      !displayMath.inMath &&
      !htmlComment.inComment &&
      updateFenceState(line, fence, {
        allowListIndent: indentState.inList,
        listContentIndent: indentState.listContentIndent,
        maxListContentIndent: indentState.maxListContentIndent,
        listIndents: indentState.listIndents,
        indentState,
      })
    ) {
      inGfmTable = false;
      syncIndentedCodeStateAfterFence(indentState, fence);
      if (i === idx) return markdown;
      continue;
    }
    if (fence.inFence) {
      inGfmTable = false;
      if (i === idx) return markdown;
      continue;
    }
    if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) {
      inGfmTable = false;
      if (i === idx) return markdown;
      continue;
    }
    if (advanceCommonMarkHtmlBlockState(line, htmlBlock, indentState) !== 0) {
      inGfmTable = false;
      if (i === idx) return markdown;
      continue;
    }
    if (advanceDisplayMathState(line, displayMath, indentState)) {
      inGfmTable = false;
      if (i === idx) return markdown;
      continue;
    }

    if (inGfmTable && isGfmTableTerminatorLine(line)) {
      inGfmTable = false;
      indentState.inParagraph = false;
      indentState.canStartIndentedCode = true;
    }

    if (i === idx - 1 || i === idx) {
      const ctx = getLineTaskContainerContext(line, indentState);
      if (i === idx - 1) {
        outerIndentAtPrev = ctx.activeOuterIndent;
        bqListIndentsAtPrev = ctx.bqListIndents;
      }
      if (i === idx) {
        outerIndentAtIdx = ctx.activeOuterIndent;
        bqListIndentsAtIdx = ctx.bqListIndents;
      }
    }

    if (advanceIndentedCodeState(line, indentState)) {
      inGfmTable = false;
      if (i === idx) return markdown;
      continue;
    }
    if (!inGfmTable && i + 1 < lines.length && isGfmTableStart(line, lines[i + 1])) {
      inGfmTable = true;
    }
  }

  const match = matchGfmTaskLine(lines[idx], false, -1);
  if (match) {
    const nextMark = match.mark.toLowerCase() === "x" ? " " : "x";
    lines[idx] = `${match.prefix}${nextMark}${match.suffix}`;
    return lines.join(lineEnding);
  }
  // Support CommonMark/GFM newline-split task items (`-\n  [ ] task`, `- > -\n  >   [ ] task`,
  // `> - l1\n>\n>   - l2\n>\n>     -\n>       [ ] deep`, `100. outer\n\n     > -\n     >   [ ] task`)
  const emptyCur = parseEmptyListMarkerLine(lines[idx], outerIndentAtIdx, bqListIndentsAtIdx);
  if (emptyCur && idx + 1 < lines.length) {
    const nextBox = matchIndentedTaskBoxLine(
      lines[idx + 1],
      false,
      emptyCur.quoteDepth,
      emptyCur.contentIndent,
      emptyCur.outerListIndent,
    );
    if (nextBox) {
      const nextMark = nextBox.mark.toLowerCase() === "x" ? " " : "x";
      lines[idx + 1] = `${nextBox.prefix}${nextMark}${nextBox.suffix}`;
      return lines.join(lineEnding);
    }
  }
  if (idx > 0) {
    const emptyPrev = parseEmptyListMarkerLine(
      lines[idx - 1],
      outerIndentAtPrev,
      bqListIndentsAtPrev,
    );
    if (emptyPrev) {
      const curBox = matchIndentedTaskBoxLine(
        lines[idx],
        false,
        emptyPrev.quoteDepth,
        emptyPrev.contentIndent,
        emptyPrev.outerListIndent,
      );
      if (curBox) {
        const nextMark = curBox.mark.toLowerCase() === "x" ? " " : "x";
        lines[idx] = `${curBox.prefix}${nextMark}${curBox.suffix}`;
        return lines.join(lineEnding);
      }
    }
  }
  return markdown;
}

export function toggleTaskListCheckbox(markdown: string, checkboxIndex: number): string {
  if (checkboxIndex < 0) return markdown;

  const lineEnding = markdown.includes("\r\n") ? "\r\n" : "\n";
  const lines = markdown.split(/\r?\n/);

  const startLine = findFrontmatterEndLine(lines);
  const fence = createFenceState();
  const indentState = createIndentedCodeState();
  const htmlComment = createHtmlCommentBlockState();
  const htmlBlock = createHtmlBlockState();
  const displayMath = createDisplayMathState();
  let count = 0;
  let inGfmTable = false;

  for (let i = startLine; i < lines.length; i += 1) {
    const line = lines[i];
    if (htmlBlock.type !== 0) {
      if (advanceCommonMarkHtmlBlockState(line, htmlBlock, indentState) !== 0) {
        inGfmTable = false;
        continue;
      }
    }
    if (!fence.inFence && !displayMath.inMath && htmlComment.inComment) {
      if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) {
        inGfmTable = false;
        continue;
      }
    }
    if (!fence.inFence && !htmlComment.inComment && displayMath.inMath) {
      if (advanceDisplayMathState(line, displayMath, indentState)) {
        inGfmTable = false;
        continue;
      }
    }
    if (
      !displayMath.inMath &&
      !htmlComment.inComment &&
      updateFenceState(line, fence, {
        allowListIndent: indentState.inList,
        listContentIndent: indentState.listContentIndent,
        maxListContentIndent: indentState.maxListContentIndent,
        listIndents: indentState.listIndents,
        indentState,
      })
    ) {
      inGfmTable = false;
      syncIndentedCodeStateAfterFence(indentState, fence);
      continue;
    }
    if (fence.inFence) {
      inGfmTable = false;
      continue;
    }

    if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) {
      inGfmTable = false;
      continue;
    }
    if (advanceCommonMarkHtmlBlockState(line, htmlBlock, indentState) !== 0) {
      inGfmTable = false;
      continue;
    }
    if (advanceDisplayMathState(line, displayMath, indentState)) {
      inGfmTable = false;
      continue;
    }

    if (inGfmTable && isGfmTableTerminatorLine(line)) {
      inGfmTable = false;
      indentState.inParagraph = false;
      indentState.canStartIndentedCode = true;
    }
    const beforeCtx = getLineTaskContainerContext(line, indentState);
    if (advanceIndentedCodeState(line, indentState)) {
      inGfmTable = false;
      continue;
    }
    if (!inGfmTable && i + 1 < lines.length && isGfmTableStart(line, lines[i + 1])) {
      inGfmTable = true;
    }

    // Per CommonMark §5.2, lines that did not open a valid list item (e.g. `Para\n2. [ ]`, `Para\n-\n  [ ]`,
    // lazy continuations, or indented prose) cannot start a GFM task checkbox.
    if (!indentState.lastLineStartedList) continue;

    const lineIndent = countLeadingIndentColumns(line);
    const activeOuterIndent = beforeCtx.activeOuterIndent;
    const outerListIndent = beforeCtx.outerListIndent;
    const quoteDepth = beforeCtx.quoteDepth;
    const codeThreshold = activeOuterIndent > 0 ? activeOuterIndent + 4 : 4;
    if (lineIndent >= codeThreshold) continue;

    const bqStateAfter =
      quoteDepth > 0
        ? getActiveBqIndentedCodeState(indentState, outerListIndent, quoteDepth)
        : undefined;
    const activeBqMaxListIndent =
      quoteDepth > 0 ? (bqStateAfter?.maxListContentIndent ?? 0) : 0;

    const isTaskContinuationLine = (
      nextRawLine: string,
      contOuterIndent: number,
      contQuoteDepth: number,
      _nextThreshold: number,
    ): boolean => {
      let nextLine = nextRawLine;
      let nextStartCol = 0;
      if (contQuoteDepth > 0) {
        if (contOuterIndent > 0) {
          if (countLeadingIndentColumns(nextLine) < contOuterIndent) {
            return false;
          }
          nextLine = stripLeadingIndentCols(nextLine, contOuterIndent);
          nextStartCol = contOuterIndent;
        }
        const nextQ = stripBlockquotePrefixes(nextLine, contQuoteDepth, nextStartCol);
        // Allow CommonMark blockquote lazy continuation (depth < contQuoteDepth) when the line
        // is plain text that does not start a new block container or interrupt the paragraph.
        if (nextQ.depth > 0) {
          nextLine = nextQ.rest;
        }
      }
      const nextTrim = nextLine.trim();
      return (
        nextTrim.length > 0 &&
        !isCommonMarkHtmlBlockInterrupt(nextLine) &&
        !/^ {0,3}\[\^[^\[\]\s]+\]:/.test(nextLine) &&
        // Per CommonMark §5.2, only non-empty bullet items or ordered items starting at `1.`/`1)`
        // can interrupt a paragraph (`2. cont` continues the task paragraph, while Setext `===`/`---`
        // turns the task box into a heading rather than a task list item).
        !/^\s*(?:[-*+]|1[.)])[ \t]+\S/.test(nextLine) &&
        !/^ {0,3}(?:=+|-+)[ \t]*$/.test(nextLine) &&
        !/^\s*(?:>|\$\$|#{1,6}(?:\s|$)|`{3,}|~{3,}|<!--|(?:\*\s*){3,}$|(?:-\s*){3,}$|(?:_\s*){3,}$)/.test(
          nextLine,
        )
      );
    };

    // Support newline-split task items (`-\n  [ ] task`, `-\n  [ ]\n  cont`, `> -\n>   [ ] task`,
    // `- > -\n  >   [ ] task`, `> - l1\n>\n>   - l2\n>\n>     -\n>       [ ] deep`, `100. outer\n\n     > -\n     >   [ ] task`)
    const emptyMarker = parseEmptyListMarkerLine(
      line,
      activeOuterIndent,
      beforeCtx.bqListIndents,
    );
    if (emptyMarker && i + 1 < lines.length) {
      let splitBox = matchIndentedTaskBoxLine(
        lines[i + 1],
        true,
        emptyMarker.quoteDepth,
        emptyMarker.contentIndent,
        emptyMarker.outerListIndent,
      );
      if (!splitBox && i + 2 < lines.length) {
        const emptySplitBox = matchIndentedTaskBoxLine(
          lines[i + 1],
          false,
          emptyMarker.quoteDepth,
          emptyMarker.contentIndent,
          emptyMarker.outerListIndent,
        );
        if (emptySplitBox) {
          const splitNextThreshold =
            emptyMarker.quoteDepth > 0
              ? emptyMarker.contentIndent + 4
              : emptyMarker.outerListIndent + emptyMarker.contentIndent + 4;
          if (
            isTaskContinuationLine(
              lines[i + 2],
              emptyMarker.outerListIndent,
              emptyMarker.quoteDepth,
              splitNextThreshold,
            )
          ) {
            splitBox = emptySplitBox;
          }
        }
      }
      if (splitBox) {
        if (count === checkboxIndex) {
          const nextMark = splitBox.mark.toLowerCase() === "x" ? " " : "x";
          lines[i + 1] = `${splitBox.prefix}${nextMark}${splitBox.suffix}`;
          return lines.join(lineEnding);
        }
        count += 1;
        continue;
      }
    }

    let match = matchGfmTaskLine(line, true, activeBqMaxListIndent);
    if (!match) {
      const emptyMatch = matchGfmTaskLine(line, false, activeBqMaxListIndent);
      if (emptyMatch && i + 1 < lines.length) {
        const nextThreshold =
          quoteDepth > 0
            ? bqStateAfter?.inList
              ? bqStateAfter.maxListContentIndent + 4
              : 4
            : indentState.inList
              ? indentState.maxListContentIndent + 4
              : 4;
        if (isTaskContinuationLine(lines[i + 1], outerListIndent, quoteDepth, nextThreshold)) {
          match = emptyMatch;
        }
      }
    }
    if (match) {
      if (count === checkboxIndex) {
        const nextMark = match.mark.toLowerCase() === "x" ? " " : "x";
        lines[i] = `${match.prefix}${nextMark}${match.suffix}`;
        return lines.join(lineEnding);
      }
      count += 1;
    }
  }

  return markdown;
}

export interface TextEditResult {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

export function wrapMarkdownSelection(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  prefix: string,
  suffix: string = prefix,
  placeholder = "",
): TextEditResult {
  const selected = value.slice(selectionStart, selectionEnd);
  // Toggle off if already wrapped right around selection
  const before = value.slice(Math.max(0, selectionStart - prefix.length), selectionStart);
  const after = value.slice(selectionEnd, selectionEnd + suffix.length);
  let canToggleOff = selected.length > 0 && before === prefix && after === suffix;
  if (
    canToggleOff &&
    prefix.length === 1 &&
    suffix === prefix &&
    (prefix === "*" || prefix === "_")
  ) {
    // Avoid stripping bold markers (`**bold**`) when toggling single-char italic (`*` / `_`)
    let leftRun = 0;
    for (let i = selectionStart - 1; i >= 0 && value[i] === prefix; i -= 1) leftRun += 1;
    let rightRun = 0;
    for (let i = selectionEnd; i < value.length && value[i] === suffix; i += 1) rightRun += 1;
    if (leftRun % 2 === 0 || rightRun % 2 === 0) {
      canToggleOff = false;
    }
  }
  if (canToggleOff) {
    const nextValue =
      value.slice(0, selectionStart - prefix.length) +
      selected +
      value.slice(selectionEnd + suffix.length);
    return {
      value: nextValue,
      selectionStart: selectionStart - prefix.length,
      selectionEnd: selectionEnd - prefix.length,
    };
  }

  const inner = selected || placeholder;
  const nextValue =
    value.slice(0, selectionStart) + prefix + inner + suffix + value.slice(selectionEnd);
  return {
    value: nextValue,
    selectionStart: selectionStart + prefix.length,
    selectionEnd: selectionStart + prefix.length + inner.length,
  };
}

export function insertMarkdownLink(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  placeholder = "链接文本",
): TextEditResult {
  const selected = value.slice(selectionStart, selectionEnd);
  const isUrl = /^https?:\/\/\S+$/i.test(selected.trim());
  if (isUrl) {
    const label = placeholder;
    const inserted = `[${label}](${selected.trim()})`;
    return {
      value: value.slice(0, selectionStart) + inserted + value.slice(selectionEnd),
      selectionStart: selectionStart + 1,
      selectionEnd: selectionStart + 1 + label.length,
    };
  }
  const label = selected || placeholder;
  const urlPlaceholder = "https://";
  const inserted = `[${label}](${urlPlaceholder})`;
  const urlStart = selectionStart + label.length + 3;
  return {
    value: value.slice(0, selectionStart) + inserted + value.slice(selectionEnd),
    selectionStart: urlStart,
    selectionEnd: urlStart + urlPlaceholder.length,
  };
}

export function indentMarkdownLines(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  outdent: boolean,
  tabSize = 2,
): TextEditResult {
  const indentSpaces = " ".repeat(Math.max(1, tabSize));
  const lineStart = selectionStart <= 0 ? 0 : value.lastIndexOf("\n", selectionStart - 1) + 1;
  const endsAtLineStart = selectionEnd > selectionStart && value[selectionEnd - 1] === "\n";
  const effectiveEnd = endsAtLineStart ? selectionEnd - 1 : selectionEnd;
  const lineEndRaw = value.indexOf("\n", effectiveEnd);
  const lineEnd = lineEndRaw === -1 ? value.length : lineEndRaw;

  const block = value.slice(lineStart, lineEnd);
  const lines = block.split("\n");
  let firstLineDelta = 0;
  let lastLineDelta = 0;

  const nextLines = lines.map((line, index) => {
    if (!outdent) {
      if (index === 0) firstLineDelta = indentSpaces.length;
      if (index === lines.length - 1) lastLineDelta = indentSpaces.length;
      return `${indentSpaces}${line}`;
    }
    let stripped = line;
    if (line.startsWith(indentSpaces)) {
      stripped = line.slice(indentSpaces.length);
    } else if (line.startsWith("\t")) {
      stripped = line.slice(1);
    } else {
      const leadingSpaces = /^ +/.exec(line)?.[0].length ?? 0;
      const toRemove = Math.min(leadingSpaces, indentSpaces.length);
      stripped = line.slice(toRemove);
    }
    const removed = line.length - stripped.length;
    if (index === 0) firstLineDelta = -removed;
    if (index === lines.length - 1) lastLineDelta = -removed;
    return stripped;
  });

  const nextBlock = nextLines.join("\n");
  const nextValue = value.slice(0, lineStart) + nextBlock + value.slice(lineEnd);
  const origLastNl = block.lastIndexOf("\n");
  const origLastLineStart = origLastNl >= 0 ? lineStart + origLastNl + 1 : lineStart;
  const endColInLastLine = Math.max(0, effectiveEnd - origLastLineStart);
  const nextLastNl = nextBlock.lastIndexOf("\n");
  const nextLastLineStart = nextLastNl >= 0 ? lineStart + nextLastNl + 1 : lineStart;
  const nextStart = Math.max(lineStart, selectionStart + firstLineDelta);
  const nextEnd = endsAtLineStart
    ? Math.max(nextStart, Math.min(nextValue.length, lineStart + nextBlock.length + 1))
    : Math.max(nextStart, nextLastLineStart + Math.max(0, endColInLastLine + lastLineDelta));
  return {
    value: nextValue,
    selectionStart: nextStart,
    selectionEnd: nextEnd,
  };
}

export function continueMarkdownListOnEnter(
  value: string,
  selectionStart: number,
  selectionEnd: number,
): TextEditResult | null {
  if (selectionStart !== selectionEnd) return null;
  const lineStart = selectionStart <= 0 ? 0 : value.lastIndexOf("\n", selectionStart - 1) + 1;
  // Do not auto-continue list markers inside fenced code, display math, HTML comment/block,
  // frontmatter, or indented code blocks (including on line 0 and right after GFM tables).
  {
    const allLines = value.split(/\r?\n/);
    const currentLineIdx = lineStart === 0 ? 0 : value.slice(0, lineStart).split(/\r?\n/).length - 1;
    if (isLineIndexInsideFence(allLines, currentLineIdx)) return null;
    const fmEnd = findFrontmatterEndLine(allLines);
    if (currentLineIdx < fmEnd) return null;
    const fState = createFenceState();
    const iState = createIndentedCodeState();
    const cState = createHtmlCommentBlockState();
    const hState = createHtmlBlockState();
    const mState = createDisplayMathState();
    let inTable = false;
    for (let li = fmEnd; li <= currentLineIdx && li < allLines.length; li += 1) {
      const ln = allLines[li];
      if (hState.type !== 0 && advanceCommonMarkHtmlBlockState(ln, hState, iState) !== 0) {
        inTable = false;
        if (li === currentLineIdx) return null;
        continue;
      }
      if (!fState.inFence && !mState.inMath && cState.inComment && advanceHtmlCommentBlockState(ln, cState, iState)) {
        inTable = false;
        if (li === currentLineIdx) return null;
        continue;
      }
      if (!fState.inFence && !cState.inComment && mState.inMath && advanceDisplayMathState(ln, mState, iState)) {
        inTable = false;
        if (li === currentLineIdx) return null;
        continue;
      }
      if (
        !mState.inMath &&
        !cState.inComment &&
        updateFenceState(ln, fState, {
          allowListIndent: iState.inList,
          listContentIndent: iState.listContentIndent,
          maxListContentIndent: iState.maxListContentIndent,
          listIndents: iState.listIndents,
          indentState: iState,
        })
      ) {
        inTable = false;
        syncIndentedCodeStateAfterFence(iState, fState);
        if (li === currentLineIdx) return null;
        continue;
      }
      if (fState.inFence) {
        inTable = false;
        if (li === currentLineIdx) return null;
        continue;
      }
      if (advanceHtmlCommentBlockState(ln, cState, iState)) {
        inTable = false;
        if (li === currentLineIdx) return null;
        continue;
      }
      if (advanceCommonMarkHtmlBlockState(ln, hState, iState) !== 0) {
        inTable = false;
        if (li === currentLineIdx) return null;
        continue;
      }
      if (advanceDisplayMathState(ln, mState, iState)) {
        inTable = false;
        if (li === currentLineIdx) return null;
        continue;
      }
      if (inTable && isGfmTableTerminatorLine(ln)) {
        inTable = false;
        iState.inParagraph = false;
        iState.canStartIndentedCode = true;
      }
      if (advanceIndentedCodeState(ln, iState)) {
        inTable = false;
        if (li === currentLineIdx) return null;
        continue;
      }
      if (!inTable && li + 1 < allLines.length && isGfmTableStart(ln, allLines[li + 1])) {
        inTable = true;
      }
    }
  }
  const eol = value.includes("\r\n") ? "\r\n" : "\n";
  const lineEndRaw = value.indexOf("\n", selectionStart);
  const lineEnd = lineEndRaw === -1 ? value.length : lineEndRaw;
  const lineContentEnd = lineEnd > lineStart && value[lineEnd - 1] === "\r" ? lineEnd - 1 : lineEnd;

  // Only handle Enter at or inside the current line; check text before cursor
  const beforeCursor = value.slice(lineStart, selectionStart);
  const afterCursor = value.slice(selectionStart, lineContentEnd);
  const fullLine = beforeCursor + afterCursor;

  // Peel nested blockquote prefixes (`> `, `> > `) so `> - item`, `> - [ ] task`, `> 1. item`, and `> > text`
  // preserve their full outer container prefix on Enter.
  const quotePrefixMatch = /^((?:[ \t]*>[ \t]?)+)/.exec(beforeCursor);
  const quotePrefix = quotePrefixMatch ? quotePrefixMatch[1] : "";
  const innerBefore = quotePrefix ? beforeCursor.slice(quotePrefix.length) : beforeCursor;
  const innerFull = quotePrefix ? fullLine.slice(quotePrefix.length) : fullLine;

  // Do not auto-continue thematic breaks (`- - -`, `* * *`, `_ _ _`)
  if (/^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(innerFull)) {
    return null;
  }

  // Task list: "- [ ] text", "- [x] text", empty "- [ ]", or ordered "1. [ ] text" / "1) [ ] text"
  const fullTaskPrefix = /^(\s*(?:[-*+]|\d{1,9}[.)])\s+)\[[ xX]\](?:\s+|$)/.exec(innerFull);
  if (fullTaskPrefix) {
    const listMarkerLen = fullTaskPrefix[1].length;
    const cursorInInner = innerBefore.length;
    if (cursorInInner > listMarkerLen && cursorInInner < fullTaskPrefix[0].length && afterCursor.trim()) {
      return null;
    }
  }
  const taskMatch = /^(\s*)(?:([-*+])|(\d{1,9})([.)]))\s+\[[ xX]\](?:(\s+)(.*)|()())$/.exec(
    innerBefore,
  );
  if (taskMatch) {
    const [, indent, bullet, numStr, numDelim, spaceAfterBox, rest] = taskMatch;
    if (spaceAfterBox || !afterCursor.trim()) {
      if (!(rest ?? "").trim() && !afterCursor.trim()) {
        // Empty task item -> exit list cleanly (leaving outer blockquote prefix if nested)
        const nextValue = value.slice(0, lineStart) + quotePrefix + value.slice(lineContentEnd);
        const pos = lineStart + quotePrefix.length;
        return { value: nextValue, selectionStart: pos, selectionEnd: pos };
      }
      const nextMarker = bullet ? bullet : `${Number.parseInt(numStr, 10) + 1}${numDelim}`;
      const insertion = `${eol}${quotePrefix}${indent}${nextMarker} [ ] `;
      const nextValue = value.slice(0, selectionStart) + insertion + value.slice(selectionEnd);
      const pos = selectionStart + insertion.length;
      return { value: nextValue, selectionStart: pos, selectionEnd: pos };
    }
  }

  // Unordered list: "- text", "* text", "+ text"
  const ulMatch = /^(\s*)([-*+])\s+(.*)$/.exec(innerBefore);
  if (ulMatch) {
    const [, indent, marker, rest] = ulMatch;
    if (!rest.trim() && !afterCursor.trim()) {
      const nextValue = value.slice(0, lineStart) + quotePrefix + value.slice(lineContentEnd);
      const pos = lineStart + quotePrefix.length;
      return { value: nextValue, selectionStart: pos, selectionEnd: pos };
    }
    const insertion = `${eol}${quotePrefix}${indent}${marker} `;
    const nextValue = value.slice(0, selectionStart) + insertion + value.slice(selectionEnd);
    const pos = selectionStart + insertion.length;
    return { value: nextValue, selectionStart: pos, selectionEnd: pos };
  }

  // Ordered list: "1. text" or "1) text" (CommonMark §5.2: 1-9 digits)
  const olMatch = /^(\s*)(\d{1,9})([.)])\s+(.*)$/.exec(innerBefore);
  if (olMatch) {
    const [, indent, numStr, delim, rest] = olMatch;
    if (!rest.trim() && !afterCursor.trim()) {
      const nextValue = value.slice(0, lineStart) + quotePrefix + value.slice(lineContentEnd);
      const pos = lineStart + quotePrefix.length;
      return { value: nextValue, selectionStart: pos, selectionEnd: pos };
    }
    const nextNum = Number.parseInt(numStr, 10) + 1;
    const insertion = `${eol}${quotePrefix}${indent}${nextNum}${delim} `;
    const nextValue = value.slice(0, selectionStart) + insertion + value.slice(selectionEnd);
    const pos = selectionStart + insertion.length;
    return { value: nextValue, selectionStart: pos, selectionEnd: pos };
  }

  // Blockquote: "> text" or nested "> > text"
  if (quotePrefix) {
    if (!innerBefore.trim() && !afterCursor.trim()) {
      const nextValue = value.slice(0, lineStart) + value.slice(lineContentEnd);
      return { value: nextValue, selectionStart: lineStart, selectionEnd: lineStart };
    }
    const normalizedQuote = quotePrefix.endsWith(" ") || quotePrefix.endsWith("\t")
      ? quotePrefix
      : `${quotePrefix} `;
    const insertion = `${eol}${normalizedQuote}`;
    const nextValue = value.slice(0, selectionStart) + insertion + value.slice(selectionEnd);
    const pos = selectionStart + insertion.length;
    return { value: nextValue, selectionStart: pos, selectionEnd: pos };
  }

  return null;
}

export interface MinimalTextDiff {
  start: number;
  end: number;
  inserted: string;
}

/**
 * Computes the smallest contiguous slice replacement turning `before` into `after`,
 * allowing native `execCommand("insertText")` to preserve browser undo history cleanly.
 */
export function computeMinimalTextDiff(before: string, after: string): MinimalTextDiff {
  let start = 0;
  const minLen = Math.min(before.length, after.length);
  while (start < minLen && before.charCodeAt(start) === after.charCodeAt(start)) {
    start += 1;
  }

  let endBefore = before.length;
  let endAfter = after.length;
  while (
    endBefore > start &&
    endAfter > start &&
    before.charCodeAt(endBefore - 1) === after.charCodeAt(endAfter - 1)
  ) {
    endBefore -= 1;
    endAfter -= 1;
  }

  return {
    start,
    end: endBefore,
    inserted: after.slice(start, endAfter),
  };
}

export function toggleMarkdownLinePrefix(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  prefix: string,
): TextEditResult {
  const lineStart = selectionStart <= 0 ? 0 : value.lastIndexOf("\n", selectionStart - 1) + 1;
  const endsAtLineStart = selectionEnd > selectionStart && value[selectionEnd - 1] === "\n";
  const effectiveEnd = endsAtLineStart ? selectionEnd - 1 : selectionEnd;
  const lineEndRaw = value.indexOf("\n", effectiveEnd);
  const lineEnd = lineEndRaw === -1 ? value.length : lineEndRaw;

  const block = value.slice(lineStart, lineEnd);
  const lines = block.split("\n");
  const allHavePrefix = lines.every((line) => line.startsWith(prefix));

  let firstDelta = 0;
  let lastDelta = 0;
  const nextLines = lines.map((line, idx) => {
    if (allHavePrefix) {
      const stripped = line.slice(prefix.length);
      if (idx === 0) firstDelta = -prefix.length;
      if (idx === lines.length - 1) lastDelta = -prefix.length;
      return stripped;
    }
    if (idx === 0) firstDelta = prefix.length;
    if (idx === lines.length - 1) lastDelta = prefix.length;
    return `${prefix}${line}`;
  });

  const nextBlock = nextLines.join("\n");
  const nextValue = value.slice(0, lineStart) + nextBlock + value.slice(lineEnd);
  const origLastNl = block.lastIndexOf("\n");
  const origLastLineStart = origLastNl >= 0 ? lineStart + origLastNl + 1 : lineStart;
  const endColInLastLine = Math.max(0, effectiveEnd - origLastLineStart);
  const nextLastNl = nextBlock.lastIndexOf("\n");
  const nextLastLineStart = nextLastNl >= 0 ? lineStart + nextLastNl + 1 : lineStart;
  const nextStart = Math.max(lineStart, selectionStart + firstDelta);
  const nextEnd = endsAtLineStart
    ? Math.max(nextStart, Math.min(nextValue.length, lineStart + nextBlock.length + 1))
    : Math.max(nextStart, nextLastLineStart + Math.max(0, endColInLastLine + lastDelta));
  return {
    value: nextValue,
    selectionStart: nextStart,
    selectionEnd: nextEnd,
  };
}

export function insertMarkdownCodeBlock(
  value: string,
  selectionStart: number,
  selectionEnd: number,
): TextEditResult {
  const selected = value.slice(selectionStart, selectionEnd);
  const needsLeadingNewline = selectionStart > 0 && value[selectionStart - 1] !== "\n";
  const lead = needsLeadingNewline ? "\n" : "";
  const body = selected || "code";
  const block = `${lead}\`\`\`\n${body}\n\`\`\`\n`;
  const nextValue = value.slice(0, selectionStart) + block + value.slice(selectionEnd);
  const bodyStart = selectionStart + lead.length + 4;
  return {
    value: nextValue,
    selectionStart: bodyStart,
    selectionEnd: bodyStart + body.length,
  };
}

export function insertMarkdownTable(
  value: string,
  selectionStart: number,
  selectionEnd: number,
): TextEditResult {
  const needsLeadingNewline = selectionStart > 0 && value[selectionStart - 1] !== "\n";
  const lead = needsLeadingNewline ? "\n" : "";
  const snippet = `${lead}| Col 1 | Col 2 | Col 3 |\n| --- | --- | --- |\n|  |  |  |\n`;
  const nextValue = value.slice(0, selectionStart) + snippet + value.slice(selectionEnd);
  const cursor = selectionStart + lead.length + 2;
  return {
    value: nextValue,
    selectionStart: cursor,
    selectionEnd: cursor + 5,
  };
}
