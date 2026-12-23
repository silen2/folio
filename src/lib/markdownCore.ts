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
  innerListIndents?: number[];
  lastClosedQuoteDepth?: number;
  lastClosedMinIndent?: number;
  lastClosedListIndents?: number[];
  lastClosedInnerMinIndent?: number;
  lastClosedInnerListIndents?: number[];
  bqBaseIndent?: number;
  bqStates?: IndentedCodeState[];
}

export interface UpdateFenceOptions {
  allowListIndent?: boolean;
  listContentIndent?: number;
  maxListContentIndent?: number;
  listIndents?: readonly number[];
  indentState?: IndentedCodeState;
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
    innerListIndents: [],
    lastClosedQuoteDepth: 0,
    lastClosedMinIndent: 0,
    lastClosedListIndents: [],
    lastClosedInnerMinIndent: 0,
    lastClosedInnerListIndents: [],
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
  inLazyQuoteParagraph?: boolean;
  wasQuoteDepthBeforeLine?: number;
  wasInQuoteParagraphBeforeLine?: boolean;
  bqBaseIndent?: number;
  bqStates?: IndentedCodeState[];
  lastLineStartedList?: boolean;
  lastLineWasEmptyListMarker?: boolean;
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
    inLazyQuoteParagraph: false,
    wasQuoteDepthBeforeLine: 0,
    wasInQuoteParagraphBeforeLine: false,
    bqBaseIndent: 0,
    bqStates: [],
    lastLineStartedList: false,
    lastLineWasEmptyListMarker: false,
  };
}

function ensureIndentedBqStateAt(
  state: IndentedCodeState,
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

export function getActiveBqIndentedCodeState(
  state: IndentedCodeState | undefined,
  baseIndent: number,
  depth: number,
): IndentedCodeState | undefined {
  if (!state || depth <= 0 || !state.bqStates || state.bqStates.length < depth) {
    return undefined;
  }
  if ((state.bqBaseIndent ?? 0) !== baseIndent) return undefined;
  return state.bqStates[depth - 1];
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
  state.inLazyQuoteParagraph = false;
  state.wasQuoteDepthBeforeLine = 0;
  state.wasInQuoteParagraphBeforeLine = false;
  state.bqBaseIndent = 0;
  state.bqStates = [];
  state.lastLineStartedList = false;
  state.lastLineWasEmptyListMarker = false;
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

function resetIndentedCodeStateAfterBqBlock(
  state: IndentedCodeState,
  quoteBaseIndent: number,
  quoteDepth: number,
  preserveOuterList: boolean,
  outerMinIndent?: number,
  outerListIndents?: readonly number[],
  preserveInnerList = false,
  innerMinIndent?: number,
  innerListIndents?: readonly number[],
): void {
  const prevBqBase = state.bqBaseIndent ?? 0;
  const prevBqStates = state.bqStates;
  resetIndentedCodeStateAfterBlock(state, preserveOuterList, outerMinIndent, outerListIndents);
  state.quoteDepth = quoteDepth;
  state.inQuoteParagraph = false;
  state.canStartIndentedCode = true;
  if (quoteDepth > 0) {
    if (prevBqBase === quoteBaseIndent && prevBqStates && prevBqStates.length > 0) {
      state.bqBaseIndent = prevBqBase;
      state.bqStates = prevBqStates.slice(0, quoteDepth);
    }
    const bqState = ensureIndentedBqStateAt(state, quoteBaseIndent, quoteDepth);
    resetIndentedCodeStateAfterBlock(
      bqState,
      preserveInnerList,
      innerMinIndent,
      innerListIndents,
    );
  }
}

export function syncIndentedCodeStateAfterFence(
  indentState: IndentedCodeState,
  fence: FenceState,
): void {
  const quoteDepth = fence.inFence ? (fence.quoteDepth ?? 0) : (fence.lastClosedQuoteDepth ?? 0);
  const minIndent = fence.inFence ? (fence.minIndent ?? 0) : (fence.lastClosedMinIndent ?? 0);
  const listIndents = fence.inFence ? fence.listIndents : fence.lastClosedListIndents;
  const innerMinIndent = fence.inFence
    ? (fence.innerMinIndent ?? 0)
    : (fence.lastClosedInnerMinIndent ?? 0);
  const innerListIndents = fence.inFence
    ? fence.innerListIndents
    : fence.lastClosedInnerListIndents;

  if (quoteDepth > 0) {
    resetIndentedCodeStateAfterBqBlock(
      indentState,
      minIndent,
      quoteDepth,
      minIndent > 0,
      minIndent || undefined,
      listIndents,
      innerMinIndent > 0,
      innerMinIndent || undefined,
      innerListIndents,
    );
  } else {
    resetIndentedCodeStateAfterBlock(
      indentState,
      minIndent > 0,
      minIndent || undefined,
      listIndents,
    );
  }
}

export function markReferenceLinkDefConsumed(state: IndentedCodeState): void {
  state.inParagraph = false;
  state.inQuoteParagraph = false;
  state.canStartIndentedCode = true;
  if (state.bqStates && state.bqStates.length > 0) {
    for (const bq of state.bqStates) {
      bq.inParagraph = false;
      bq.inQuoteParagraph = false;
      bq.canStartIndentedCode = true;
    }
  }
}

export interface LineBoundaryInfo {
  thematicChar: "" | "-" | "*" | "_";
  validFrom: number;
  thirdFromEnd: number;
}

export function computeLineBoundaryInfo(line: string): LineBoundaryInfo {
  const len = line.length;
  let end = len - 1;
  while (end >= 0 && (line[end] === " " || line[end] === "\t")) end -= 1;
  if (end < 0) return { thematicChar: "", validFrom: len + 1, thirdFromEnd: -1 };
  const ch = line[end];
  if (ch !== "-" && ch !== "*" && ch !== "_") {
    return { thematicChar: "", validFrom: len + 1, thirdFromEnd: -1 };
  }
  let count = 0;
  let thirdFromEnd = -1;
  let i = end;
  while (i >= 0) {
    const c = line[i];
    if (c === ch) {
      count += 1;
      if (count === 3) thirdFromEnd = i;
    } else if (c !== " " && c !== "\t") {
      break;
    }
    i -= 1;
  }
  if (count < 3) {
    return { thematicChar: "", validFrom: len + 1, thirdFromEnd: -1 };
  }
  return { thematicChar: ch, validFrom: i + 1, thirdFromEnd };
}

export function isThematicBreakAt(
  line: string,
  startPos: number,
  info: LineBoundaryInfo,
  virtualSpaces = 0,
): boolean {
  if (!info.thematicChar || virtualSpaces > 3) return false;
  const len = line.length;
  let pos = startPos;
  let lead = virtualSpaces;
  while (pos < len && line[pos] === " " && lead < 3) {
    lead += 1;
    pos += 1;
  }
  if (pos >= len || line[pos] !== info.thematicChar) return false;
  return pos >= info.validFrom && pos <= info.thirdFromEnd;
}

export function isAtxHeadingAt(
  line: string,
  startPos: number,
  virtualSpaces = 0,
): boolean {
  if (virtualSpaces > 3) return false;
  const len = line.length;
  let pos = startPos;
  let lead = virtualSpaces;
  while (pos < len && line[pos] === " " && lead < 3) {
    lead += 1;
    pos += 1;
  }
  let hashes = 0;
  while (pos < len && line[pos] === "#" && hashes < 7) {
    hashes += 1;
    pos += 1;
  }
  if (hashes < 1 || hashes > 6) return false;
  return pos === len || line[pos] === " " || line[pos] === "\t";
}

export function isBlockBoundaryAt(
  line: string,
  startPos: number,
  info: LineBoundaryInfo,
  virtualSpaces = 0,
): boolean {
  return (
    isAtxHeadingAt(line, startPos, virtualSpaces) ||
    isThematicBreakAt(line, startPos, info, virtualSpaces)
  );
}

export interface MatchedListMarker {
  marker: string;
  isOrdered: boolean;
  markerStartPos: number;
  markerEndPos: number;
  wsEndPos: number;
  wsCols: number;
  contentCols: number;
  nextCol: number;
  isEmpty: boolean;
}

/**
 * Strictly O(marker + ws) index-based CommonMark §5.2 list-marker matcher (zero slicing).
 * `colBase` is the column at the start of the logical suffix (`" ".repeat(virtualSpaces) + line.slice(startPos)`).
 */
export function matchListMarkerAt(
  line: string,
  startPos: number,
  colBase = 0,
  virtualSpaces = 0,
): MatchedListMarker | null {
  const len = line.length;
  let pos = startPos;
  let leadSpaces = virtualSpaces;
  if (leadSpaces > 3) return null;
  let col = colBase + virtualSpaces;
  while (pos < len && line[pos] === " " && leadSpaces < 3) {
    leadSpaces += 1;
    col += 1;
    pos += 1;
  }
  if (pos >= len) return null;
  const markerStartPos = pos;
  const ch = line[pos];
  let isOrdered = false;
  if (ch === "-" || ch === "*" || ch === "+") {
    pos += 1;
  } else if (ch >= "0" && ch <= "9") {
    let digits = 0;
    while (pos < len && line[pos] >= "0" && line[pos] <= "9" && digits < 9) {
      digits += 1;
      pos += 1;
    }
    if (pos >= len || (line[pos] !== "." && line[pos] !== ")")) return null;
    pos += 1;
    isOrdered = true;
  } else {
    return null;
  }
  const markerEndPos = pos;
  const marker = line.slice(markerStartPos, markerEndPos);
  const markerEndCol = col + (markerEndPos - markerStartPos);
  if (pos < len && line[pos] !== " " && line[pos] !== "\t") return null;
  let wsCols = 0;
  let curCol = markerEndCol;
  while (pos < len && (line[pos] === " " || line[pos] === "\t")) {
    const step = line[pos] === "\t" ? 4 - (curCol % 4) : 1;
    wsCols += step;
    curCol += step;
    pos += 1;
  }
  const isEmpty = pos === len;
  const contentCols = isEmpty || wsCols === 0 || wsCols >= 5 ? markerEndCol + 1 : curCol;
  return {
    marker,
    isOrdered,
    markerStartPos,
    markerEndPos,
    wsEndPos: pos,
    wsCols,
    contentCols,
    nextCol: curCol,
    isEmpty,
  };
}

function canListMarkerInterruptParagraph(m: MatchedListMarker): boolean {
  if (m.isEmpty) return false;
  if (m.isOrdered && m.marker !== "1." && m.marker !== "1)") return false;
  return true;
}

function stripBlockquotePrefixesAt(
  line: string,
  startPos: number,
  maxDepth = Infinity,
  startCol = 0,
  initialVirtualSpaces = 0,
): { depth: number; pos: number; endCol: number; virtualSpaces: number } {
  let pos = startPos;
  let col = startCol + initialVirtualSpaces;
  let depth = 0;
  let virtualSpaces = initialVirtualSpaces;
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
    return { depth: 0, pos: startPos, endCol: startCol, virtualSpaces: initialVirtualSpaces };
  }
  return { depth, pos, endCol: col - virtualSpaces, virtualSpaces };
}

function countLeadingIndentColsAt(
  line: string,
  pos: number,
  colAtStart: number,
  virtualSpaces: number,
): number {
  let cols = virtualSpaces;
  let col = colAtStart + virtualSpaces;
  for (let i = pos; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === " ") {
      cols += 1;
      col += 1;
    } else if (ch === "\t") {
      const step = 4 - (col % 4);
      cols += step;
      col += step;
    } else {
      break;
    }
  }
  return cols;
}

function advanceLeadingIndentColsAt(
  line: string,
  pos: number,
  colAtStart: number,
  virtualSpaces: number,
  targetCols: number,
): { pos: number; virtualSpaces: number } {
  if (virtualSpaces >= targetCols) {
    return { pos, virtualSpaces: virtualSpaces - targetCols };
  }
  let cols = virtualSpaces;
  let col = colAtStart + virtualSpaces;
  let idx = pos;
  while (idx < line.length && cols < targetCols) {
    if (line[idx] === " ") {
      cols += 1;
      col += 1;
      idx += 1;
    } else if (line[idx] === "\t") {
      const step = 4 - (col % 4);
      cols += step;
      col += step;
      idx += 1;
    } else {
      break;
    }
  }
  return { pos: idx, virtualSpaces: Math.max(0, cols - targetCols) };
}

function materializeLineSuffix(
  line: string,
  pos: number,
  colAtStart: number,
  virtualSpaces: number,
): string {
  if (virtualSpaces === 0) {
    let scan = pos;
    let hasTab = false;
    while (scan < line.length && (line[scan] === " " || line[scan] === "\t")) {
      if (line[scan] === "\t") {
        hasTab = true;
        break;
      }
      scan += 1;
    }
    if (!hasTab) return pos === 0 ? line : line.slice(pos);
  }
  let expandedLead = virtualSpaces;
  let scanPos = pos;
  let scanCol = colAtStart + virtualSpaces;
  while (scanPos < line.length && (line[scanPos] === " " || line[scanPos] === "\t")) {
    if (line[scanPos] === "\t") {
      const step = 4 - (scanCol % 4);
      expandedLead += step;
      scanCol += step;
    } else {
      expandedLead += 1;
      scanCol += 1;
    }
    scanPos += 1;
  }
  return " ".repeat(expandedLead) + line.slice(scanPos);
}

interface PeeledBlockContainers {
  cur: string;
  quoteDepth: number;
  minIndent: number;
  innerMinIndent: number;
  hasList: boolean;
  openedNewContainer: boolean;
  peeledListIndents: number[];
  innerListIndents: number[];
}

function peelBlockContainers(
  line: string,
  indentState: IndentedCodeState | undefined,
  opts?: { checkIndentedCode?: boolean; respectParagraphInterrupt?: boolean },
): PeeledBlockContainers | null {
  const checkIndentedCode = opts?.checkIndentedCode ?? true;
  const respectParagraphInterrupt = opts?.respectParagraphInterrupt ?? true;
  const indent = countLeadingIndentColumns(line);
  const activeListIndent = indentState?.inList
    ? deepestListIndentAtOrBelow(indentState.listIndents, indent, 0)
    : 0;
  if (checkIndentedCode) {
    if (indentState) {
      const codeThreshold = activeListIndent > 0 ? activeListIndent + 4 : 4;
      if (
        indent >= codeThreshold &&
        (indentState.inIndentedCode || indentState.canStartIndentedCode)
      ) {
        return null;
      }
    } else if (indent >= 4) {
      return null;
    }
  }

  let pos = 0;
  let colBase = 0;
  let virtualSpaces = 0;
  let quoteDepth = 0;
  let quoteEndCol = 0;
  let quoteBaseIndent = 0;
  let minIndent = 0;
  let innerMinIndent = 0;
  let hasList = false;
  let openedNewContainer = false;
  const peeledListIndents: number[] = [];
  let innerListIndents: number[] = [];
  let activeBqState: IndentedCodeState | undefined;
  const mustInterruptOuterPara =
    respectParagraphInterrupt &&
    Boolean(indentState?.inParagraph) &&
    (!indentState?.inList || indent >= (indentState?.maxListContentIndent ?? 0));
  let mustInterruptInnerPara = false;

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
    const adv = advanceLeadingIndentColsAt(line, 0, 0, 0, activeListIndent);
    pos = adv.pos;
    virtualSpaces = adv.virtualSpaces;
    colBase = activeListIndent;
  }

  const tbInfo = computeLineBoundaryInfo(line);

  let progress = true;
  while (progress) {
    progress = false;
    const stripped = stripBlockquotePrefixesAt(line, pos, Infinity, colBase, virtualSpaces);
    if (stripped.depth > 0) {
      if (quoteDepth === 0) {
        quoteBaseIndent = minIndent;
      }
      quoteDepth += stripped.depth;
      pos = stripped.pos;
      colBase = stripped.endCol;
      virtualSpaces = stripped.virtualSpaces;
      quoteEndCol = stripped.endCol;
      innerMinIndent = 0;
      innerListIndents = [];
      activeBqState = getActiveBqIndentedCodeState(indentState, quoteBaseIndent, quoteDepth);
      const innerIndent = countLeadingIndentColsAt(line, pos, colBase, virtualSpaces);
      const activeBqList = activeBqState?.inList
        ? deepestListIndentAtOrBelow(activeBqState.listIndents, innerIndent, 0)
        : 0;
      if (checkIndentedCode) {
        const bqCodeThreshold = activeBqList > 0 ? activeBqList + 4 : 4;
        const bqCanCode = activeBqState
          ? activeBqState.inIndentedCode || activeBqState.canStartIndentedCode
          : true;
        if (innerIndent >= bqCodeThreshold && bqCanCode) {
          return null;
        }
      }
      mustInterruptInnerPara =
        respectParagraphInterrupt &&
        Boolean(activeBqState?.inParagraph) &&
        (!activeBqState?.inList || innerIndent >= (activeBqState?.maxListContentIndent ?? 0));
      if (
        activeBqList > 0 &&
        innerIndent >= activeBqList &&
        innerIndent <= activeBqList + 3
      ) {
        const adv = advanceLeadingIndentColsAt(line, pos, colBase, virtualSpaces, activeBqList);
        pos = adv.pos;
        virtualSpaces = adv.virtualSpaces;
        colBase += activeBqList;
        innerMinIndent = activeBqList;
        innerListIndents = activeBqState!.listIndents.filter((li) => li <= activeBqList);
      }
      progress = true;
    }

    if (!isBlockBoundaryAt(line, pos, tbInfo, virtualSpaces)) {
      const lm = matchListMarkerAt(line, pos, colBase, virtualSpaces);
      if (lm && lm.wsCols > 0 && lm.wsCols < 5) {
        const mustInterrupt =
          quoteDepth === 0 ? mustInterruptOuterPara : mustInterruptInnerPara;
        if (!mustInterrupt || canListMarkerInterruptParagraph(lm)) {
          pos = lm.wsEndPos;
          virtualSpaces = 0;
          colBase = lm.contentCols;
          hasList = true;
          openedNewContainer = true;
          if (quoteDepth === 0) {
            minIndent = Math.max(minIndent, lm.contentCols);
            if (
              peeledListIndents.length === 0 ||
              peeledListIndents[peeledListIndents.length - 1] < lm.contentCols
            ) {
              peeledListIndents.push(lm.contentCols);
            }
          } else {
            const relIndent = lm.contentCols - quoteEndCol;
            innerMinIndent = Math.max(innerMinIndent, relIndent);
            if (
              innerListIndents.length === 0 ||
              innerListIndents[innerListIndents.length - 1] < relIndent
            ) {
              innerListIndents.push(relIndent);
            }
          }
          progress = true;
        }
      }
    }
  }

  return {
    cur: materializeLineSuffix(line, pos, colBase, virtualSpaces),
    quoteDepth,
    minIndent,
    innerMinIndent,
    hasList,
    openedNewContainer,
    peeledListIndents,
    innerListIndents,
  };
}

export interface HtmlCommentBlockState {
  inComment: boolean;
  quoteDepth?: number;
  preserveList?: boolean;
  minIndent?: number;
  listIndents?: number[];
  innerMinIndent?: number;
  innerListIndents?: number[];
}

export function createHtmlCommentBlockState(): HtmlCommentBlockState {
  return {
    inComment: false,
    quoteDepth: 0,
    preserveList: false,
    minIndent: 0,
    listIndents: [],
    innerMinIndent: 0,
    innerListIndents: [],
  };
}

/**
 * Tracks CommonMark §4.6 type-2 HTML comment blocks (`<!-- ... -->`), including
 * top-level, blockquote-nested (`> <!--`), list-nested (`    <!--`, `- <!--`),
 * blockquote-list-nested (`> - <!--`, `> - l1\n>   <!--`), single-line comments,
 * and short forms (`<!-->`, `<!--->`).
 * Automatically resets `indentState` when a comment opens/closes so subsequent
 * indented code blocks and list terminations match CommonMark.
 */
export function advanceHtmlCommentBlockState(
  line: string,
  state: HtmlCommentBlockState,
  indentState?: IndentedCodeState,
): boolean {
  const clearState = () => {
    state.inComment = false;
    state.quoteDepth = 0;
    state.preserveList = false;
    state.minIndent = 0;
    state.listIndents = [];
    state.innerMinIndent = 0;
    state.innerListIndents = [];
  };

  if (state.inComment) {
    const reqQuote = state.quoteDepth ?? 0;
    const minIndent = state.minIndent ?? 0;
    const innerMinIndent = state.innerMinIndent ?? 0;
    const prevPreserveList = Boolean(state.preserveList);
    const prevListIndents = state.listIndents;
    const prevInnerListIndents = state.innerListIndents;
    const trimmed = line.trim();
    const lineIndent = countLeadingIndentColumns(line);

    const exitAndReevaluate = (
      preserveOuter: boolean,
      keepIndent?: number,
      keepListIndents?: readonly number[],
      keepQuoteDepth = 0,
      keepInnerIndent?: number,
      keepInnerListIndents?: readonly number[],
    ): boolean => {
      clearState();
      if (indentState) {
        if (keepQuoteDepth > 0) {
          resetIndentedCodeStateAfterBqBlock(
            indentState,
            minIndent,
            keepQuoteDepth,
            preserveOuter,
            keepIndent,
            keepListIndents,
            Boolean(keepInnerIndent && keepInnerIndent > 0),
            keepInnerIndent,
            keepInnerListIndents,
          );
        } else {
          resetIndentedCodeStateAfterBlock(
            indentState,
            preserveOuter,
            keepIndent,
            keepListIndents,
          );
        }
      }
      return advanceHtmlCommentBlockState(line, state, indentState);
    };

    if (minIndent > 0 && trimmed !== "" && lineIndent < minIndent) {
      const outerIndent = indentState
        ? deepestListIndentAtOrBelow(indentState.listIndents, lineIndent, 0)
        : 0;
      const outerKept = indentState?.listIndents.filter((li) => li <= outerIndent);
      return exitAndReevaluate(outerIndent > 0, outerIndent || undefined, outerKept);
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

    if (reqQuote > 0 && innerMinIndent > 0 && inner.trim() !== "") {
      const innerIndent = countLeadingIndentColumns(inner);
      if (innerIndent < innerMinIndent) {
        const survivingInner = deepestListIndentAtOrBelow(prevInnerListIndents, innerIndent, 0);
        const keptInner = prevInnerListIndents?.filter((li) => li <= survivingInner);
        return exitAndReevaluate(
          prevPreserveList,
          minIndent || undefined,
          prevListIndents,
          reqQuote,
          survivingInner || undefined,
          keptInner,
        );
      }
      inner = stripLeadingIndentCols(inner, innerMinIndent);
    }

    if (inner.includes("-->")) {
      clearState();
      if (indentState) {
        if (reqQuote > 0) {
          resetIndentedCodeStateAfterBqBlock(
            indentState,
            minIndent,
            reqQuote,
            prevPreserveList,
            minIndent || undefined,
            prevListIndents,
            innerMinIndent > 0,
            innerMinIndent || undefined,
            prevInnerListIndents,
          );
        } else {
          resetIndentedCodeStateAfterBlock(
            indentState,
            prevPreserveList,
            minIndent || undefined,
            prevListIndents,
          );
        }
      }
    }
    return true;
  }

  if (!line.includes("<!--")) return false;
  const peeled = peelBlockContainers(line, indentState);
  if (!peeled) return false;

  const openMatch = /^ {0,3}<!--/.exec(peeled.cur);
  if (!openMatch) return false;

  const preserveList = peeled.hasList && peeled.minIndent > 0;
  const closedSameLine = peeled.cur.indexOf("-->", openMatch[0].length - 2) >= 0;
  if (!closedSameLine) {
    state.inComment = true;
    state.quoteDepth = peeled.quoteDepth;
    state.preserveList = preserveList;
    state.minIndent = peeled.minIndent;
    state.listIndents = peeled.peeledListIndents;
    state.innerMinIndent = peeled.innerMinIndent;
    state.innerListIndents = peeled.innerListIndents;
  }
  if (indentState) {
    if (peeled.quoteDepth > 0) {
      resetIndentedCodeStateAfterBqBlock(
        indentState,
        peeled.minIndent,
        peeled.quoteDepth,
        preserveList,
        peeled.minIndent || undefined,
        peeled.peeledListIndents,
        peeled.innerMinIndent > 0,
        peeled.innerMinIndent || undefined,
        peeled.innerListIndents,
      );
    } else {
      resetIndentedCodeStateAfterBlock(
        indentState,
        preserveList,
        peeled.minIndent || undefined,
        peeled.peeledListIndents,
      );
    }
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

export interface InlineMathScanner {
  indexed: boolean;
  runsByLen: Map<number, Array<{ pos: number; line: number }>>;
  cursorByLen: Map<number, number>;
}

export function createInlineMathScanner(): InlineMathScanner {
  return {
    indexed: false,
    runsByLen: new Map(),
    cursorByLen: new Map(),
  };
}

function ensureInlineMathIndexed(text: string, scanner: InlineMathScanner): void {
  if (scanner.indexed) return;
  scanner.indexed = true;
  const len = text.length;
  let slashes = 0;
  let line = 0;
  let i = 0;
  while (i < len) {
    const ch = text[i];
    if (ch === "\\") {
      slashes += 1;
      i += 1;
      continue;
    }
    if (ch === "$") {
      if (slashes % 2 === 1) {
        // Backslash escapes only this single `$`; any immediately following `$` starts unescaped.
        slashes = 0;
        i += 1;
        continue;
      }
      slashes = 0;
      const runStart = i;
      while (i < len && text[i] === "$") i += 1;
      const runLen = i - runStart;
      let arr = scanner.runsByLen.get(runLen);
      if (!arr) {
        arr = [];
        scanner.runsByLen.set(runLen, arr);
      }
      arr.push({ pos: runStart, line });
      continue;
    }
    if (ch === "\n") {
      line += 1;
    }
    slashes = 0;
    i += 1;
  }
}

/**
 * Strictly O(n)-amortized inline math span matcher aligned with remark-math v6:
 * - Escaped `\$` returns `{ end: -1, advance: start + 1 }` (so `\$$a$` still parses `$a$`).
 * - Unescaped run of N `$` closes ONLY on a subsequent unescaped run of EXACTLY N `$` on the same line.
 * - Permits boundary spaces (`$ x + y $`) matching remark-math v6.
 * - Unclosed runs advance past the entire run (`start + openLen`) so inner `$`s cannot falsely re-open.
 */
export function findInlineMathSpanEnd(
  text: string,
  start: number,
  scanner: InlineMathScanner,
): { end: number; advance: number } {
  const len = text.length;
  if (start < 0 || start >= len || text[start] !== "$") {
    return { end: -1, advance: start + 1 };
  }
  if (isEscapedAt(text, start)) {
    return { end: -1, advance: start + 1 };
  }
  let openEnd = start;
  while (openEnd < len && text[openEnd] === "$") openEnd += 1;
  const openLen = openEnd - start;

  ensureInlineMathIndexed(text, scanner);
  const runs = scanner.runsByLen.get(openLen);
  if (!runs || runs.length < 2) {
    return { end: -1, advance: openEnd };
  }

  let idx = scanner.cursorByLen.get(openLen) ?? 0;
  while (idx < runs.length && runs[idx].pos < start) {
    idx += 1;
  }
  if (idx >= runs.length || runs[idx].pos !== start) {
    scanner.cursorByLen.set(openLen, idx);
    return { end: -1, advance: openEnd };
  }
  const openLine = runs[idx].line;
  const nextIdx = idx + 1;
  if (nextIdx < runs.length && runs[nextIdx].line === openLine) {
    const closeStart = runs[nextIdx].pos;
    scanner.cursorByLen.set(openLen, nextIdx + 1);
    const end = closeStart + openLen;
    return { end, advance: end };
  }
  scanner.cursorByLen.set(openLen, nextIdx);
  return { end: -1, advance: openEnd };
}

export interface InlineCodeOrMathSpan {
  kind: "code" | "math";
  start: number;
  end: number;
  body: string;
}

/**
 * Strictly O(n) left-to-right token-order scanner for inline code spans (CommonMark §6.1)
 * and inline math spans (remark-math v6), respecting raw HTML comments, autolinks, and
 * single-line HTML tags so earlier openers always take precedence (e.g. `$a \`b$ ... c\``
 * closes `$a \`b$` first instead of letting backticks swallow `$`).
 */
export function findInlineCodeAndMathSpans(text: string): InlineCodeOrMathSpan[] {
  const hasTick = text.includes("`");
  const hasDollar = text.includes("$");
  if (!hasTick && !hasDollar) return [];

  const len = text.length;
  const tickRunsByLen = new Map<number, number[]>();
  if (hasTick) {
    let k = 0;
    while (k < len) {
      if (text[k] !== "`") {
        k += 1;
        continue;
      }
      const runStart = k;
      while (k < len && text[k] === "`") k += 1;
      const runLen = k - runStart;
      let arr = tickRunsByLen.get(runLen);
      if (!arr) {
        arr = [];
        tickRunsByLen.set(runLen, arr);
      }
      arr.push(runStart);
    }
  }

  const mathScanner = createInlineMathScanner();
  if (hasDollar) {
    ensureInlineMathIndexed(text, mathScanner);
  }

  const tickCursorByLen = new Map<number, number>();
  const spans: InlineCodeOrMathSpan[] = [];
  let noMoreCommentClose = false;
  let slashes = 0;
  let line = 0;
  let i = 0;

  while (i < len) {
    const ch = text[i];
    if (ch === "\\") {
      slashes += 1;
      i += 1;
      continue;
    }
    if (ch === "\n") {
      line += 1;
      slashes = 0;
      i += 1;
      continue;
    }
    if (ch === "`") {
      if (slashes % 2 === 1) {
        slashes = 0;
        i += 1;
        continue;
      }
      slashes = 0;
      const openStart = i;
      while (i < len && text[i] === "`") i += 1;
      const tickLen = i - openStart;
      const runs = tickRunsByLen.get(tickLen);
      if (runs) {
        let c = tickCursorByLen.get(tickLen) ?? 0;
        while (c < runs.length && runs[c] < i) c += 1;
        if (c < runs.length) {
          const closeStart = runs[c];
          tickCursorByLen.set(tickLen, c + 1);
          let body = text.slice(i, closeStart);
          if (body.includes("\n")) {
            for (let b = i; b < closeStart; b += 1) {
              if (text[b] === "\n") line += 1;
            }
          }
          if (
            body.length >= 2 &&
            body.startsWith(" ") &&
            body.endsWith(" ") &&
            body.trim().length > 0
          ) {
            body = body.slice(1, -1);
          }
          const end = closeStart + tickLen;
          spans.push({ kind: "code", start: openStart, end, body });
          i = end;
          continue;
        }
        tickCursorByLen.set(tickLen, c);
      }
      continue;
    }
    if (ch === "$") {
      if (slashes % 2 === 1) {
        slashes = 0;
        i += 1;
        continue;
      }
      slashes = 0;
      const openStart = i;
      while (i < len && text[i] === "$") i += 1;
      const dollarLen = i - openStart;
      const runs = mathScanner.runsByLen.get(dollarLen);
      if (runs && runs.length >= 2) {
        let c = mathScanner.cursorByLen.get(dollarLen) ?? 0;
        while (c < runs.length && runs[c].pos < i) c += 1;
        if (c < runs.length && runs[c].line === line) {
          const closeStart = runs[c].pos;
          mathScanner.cursorByLen.set(dollarLen, c + 1);
          const end = closeStart + dollarLen;
          spans.push({ kind: "math", start: openStart, end, body: text.slice(openStart, end) });
          i = end;
          continue;
        }
        mathScanner.cursorByLen.set(dollarLen, c);
      }
      continue;
    }
    if (ch === "<" && slashes % 2 === 0) {
      slashes = 0;
      if (text.startsWith("<!--", i)) {
        if (text[i + 4] === ">") {
          i += 5;
          continue;
        }
        if (text.startsWith("->", i + 4)) {
          i += 6;
          continue;
        }
        if (!noMoreCommentClose) {
          const closeIdx = text.indexOf("-->", i + 4);
          if (closeIdx >= 0) {
            for (let b = i + 4; b < closeIdx; b += 1) {
              if (text[b] === "\n") line += 1;
            }
            i = closeIdx + 3;
            continue;
          }
          noMoreCommentClose = true;
        }
      }
      // CommonMark §6.5 autolink
      let autoEnd = -1;
      for (let s = i + 1; s < len; s += 1) {
        const sc = text[s];
        if (sc === ">") {
          autoEnd = s;
          break;
        }
        if (sc === "<" || sc === " " || sc === "\t" || sc === "\n" || sc === "\r") {
          break;
        }
      }
      if (autoEnd > i + 1) {
        const inner = text.slice(i + 1, autoEnd);
        if (CM_URI_AUTOLINK_INNER_RE.test(inner) || CM_EMAIL_AUTOLINK_INNER_RE.test(inner)) {
          i = autoEnd + 1;
          continue;
        }
      }
      // CommonMark §6.6 single-line HTML tag
      const tag = parseCommonMarkHtmlTagAt(text, i, { allowNewlines: false });
      if (tag) {
        i = tag.end;
        continue;
      }
      i += 1;
      continue;
    }
    slashes = 0;
    i += 1;
  }

  return spans;
}

/**
 * Masks both inline code spans (CommonMark §6.1) and inline math spans (`$$...$$` / `$...$`,
 * honoring left-to-right token precedence, backslash parity, and remark-math v6 rules) with spaces
 * in strictly O(n) time so downstream scanners never misparse `<!--` inside code or math.
 */
function maskInlineCodeAndMath(line: string): string {
  const spans = findInlineCodeAndMathSpans(line);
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

export function isInlineCommentBlockInterrupt(probe: string, nextLine?: string): boolean {
  if (probe.trim() === "") return true;
  if (/^ {0,3}(?:`{3,}|~{3,}|>|#{1,6}(?:[ \t]|$))/.test(probe)) return true;
  if (/^ {0,3}\${2,}[^$]*$/.test(probe)) return true;
  if (/^ {0,3}(?:=+|-+)[ \t]*$/.test(probe)) return true;
  if (/^ {0,3}<!--/.test(probe) || isCommonMarkHtmlBlockInterrupt(probe)) return true;
  if (/^ {0,3}\[\^[^\]\s]+\]:/.test(probe)) return true;
  // CommonMark §5.2: a list item can interrupt a paragraph ONLY if non-empty and (if ordered) start number is 1
  if (/^ {0,3}(?:[-*+]|1[.)])[ \t]+\S/.test(probe)) return true;
  const tbInfo = computeLineBoundaryInfo(probe);
  if (isBlockBoundaryAt(probe, 0, tbInfo)) return true;
  if (nextLine !== undefined && isGfmTablePairForHeadings(probe, nextLine)) return true;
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
  // Handle list-prefixed blockquote lines like `- > Hello <!--` in strictly O(n) time
  const tbInfo = computeLineBoundaryInfo(line);
  let pos = 0;
  let colBase = 0;
  let minIndent = 0;
  while (!isBlockBoundaryAt(line, pos, tbInfo)) {
    const lm = matchListMarkerAt(line, pos, colBase);
    if (!lm || lm.wsCols === 0 || lm.wsCols >= 5) break;
    colBase = lm.contentCols;
    minIndent = lm.contentCols;
    pos = lm.wsEndPos;
  }
  if (minIndent > 0) {
    const nestedQuote = stripBlockquotePrefixesAt(line, pos, Infinity, colBase);
    if (nestedQuote.depth > 0) {
      return {
        minIndent,
        quoteDepth: nestedQuote.depth,
        innerStart: materializeLineSuffix(
          line,
          nestedQuote.pos,
          nestedQuote.endCol,
          nestedQuote.virtualSpaces,
        ),
      };
    }
  }
  return { minIndent: 0, quoteDepth: 0, innerStart: pos === 0 ? line : line.slice(pos) };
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

export interface MultilineContainerInfo {
  minIndent: number;
  listIndent?: number;
  quoteDepth: number;
  innerStart: string;
}

export function detectMultilineContainer(line: string): MultilineContainerInfo {
  const topQuote = stripBlockquotePrefixes(line);
  if (topQuote.depth > 0) {
    return { minIndent: 0, quoteDepth: topQuote.depth, innerStart: topQuote.rest };
  }
  const leadIndent = countLeadingIndentColumns(line);
  let pos = 0;
  while (pos < line.length && (line[pos] === " " || line[pos] === "\t")) pos += 1;
  let colBase = leadIndent;
  let minIndent = 0;
  const tbInfo = computeLineBoundaryInfo(line);
  while (!isBlockBoundaryAt(line, pos, tbInfo)) {
    const lm = matchListMarkerAt(line, pos, colBase);
    if (!lm || lm.wsCols === 0 || lm.wsCols >= 5) break;
    colBase = lm.contentCols;
    minIndent = lm.contentCols;
    pos = lm.wsEndPos;
  }
  const quoteCheckMinIndent = minIndent > 0 ? minIndent : leadIndent >= 4 ? leadIndent : 0;
  if (quoteCheckMinIndent > 0) {
    const nestedQuote = stripBlockquotePrefixesAt(line, pos, Infinity, colBase);
    if (nestedQuote.depth > 0) {
      return {
        minIndent: quoteCheckMinIndent,
        quoteDepth: nestedQuote.depth,
        innerStart: materializeLineSuffix(
          line,
          nestedQuote.pos,
          nestedQuote.endCol,
          nestedQuote.virtualSpaces,
        ),
      };
    }
  }
  return {
    minIndent: 0,
    listIndent: minIndent > 0 ? minIndent : leadIndent >= 4 ? leadIndent : 0,
    quoteDepth: 0,
    innerStart: pos === 0 ? line : line.slice(pos),
  };
}

export function stripMultilineContainer(
  line: string,
  minIndent: number,
  quoteDepth: number,
  requireQuoteMatch = false,
  listIndent = 0,
): {
  ok: boolean;
  probe: string;
  rawOffset: number;
  rawLeadingEnd: number;
  leadingExpandedLen: number;
} {
  let rawOffset = 0;
  let cur = line;
  let startCol = 0;

  if (minIndent > 0) {
    if (countLeadingIndentColumns(line) < minIndent) {
      return { ok: false, probe: "", rawOffset: 0, rawLeadingEnd: 0, leadingExpandedLen: 0 };
    }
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
  } else if (listIndent > 0 && countLeadingIndentColumns(line) >= listIndent) {
    // Strip active list item indent when present so nested fences/lists/headings inside a list item
    // are recognized as paragraph interrupts, while preserving lazy continuations at lower indents.
    let cols = 0;
    let idx = 0;
    while (idx < line.length && cols < listIndent) {
      if (line[idx] === " ") cols += 1;
      else if (line[idx] === "\t") cols += 4 - (cols % 4);
      else break;
      idx += 1;
    }
    rawOffset = idx;
    const leftover = cols > listIndent ? " ".repeat(cols - listIndent) : "";
    cur = leftover + line.slice(idx);
    startCol = listIndent;
  }

  let probe = cur;
  if (quoteDepth > 0) {
    const q = stripBlockquotePrefixes(cur, quoteDepth, startCol);
    if (requireQuoteMatch && q.depth < quoteDepth) {
      return { ok: false, probe: "", rawOffset: 0, rawLeadingEnd: 0, leadingExpandedLen: 0 };
    }
    if (q.depth > 0) {
      if (minIndent > 0 && rawOffset > 0) {
        const rawSlice = line.slice(rawOffset);
        const qRaw = stripBlockquotePrefixes(rawSlice, quoteDepth, startCol);
        rawOffset += qRaw.rawOffset;
      } else {
        rawOffset = q.rawOffset;
      }
      probe = q.rest;
    }
  }

  let rawLeadingEnd = rawOffset;
  while (rawLeadingEnd < line.length && (line[rawLeadingEnd] === " " || line[rawLeadingEnd] === "\t")) {
    rawLeadingEnd += 1;
  }
  let leadingExpandedLen = 0;
  while (
    leadingExpandedLen < probe.length &&
    (probe[leadingExpandedLen] === " " || probe[leadingExpandedLen] === "\t")
  ) {
    leadingExpandedLen += 1;
  }

  return { ok: true, probe, rawOffset, rawLeadingEnd, leadingExpandedLen };
}

export interface MultilineInlineState {
  activeKind: "none" | "comment" | "tag" | "math" | "code";
  endLineIndex: number;
  endRawOffset: number;
  noCommentCloseBeforeLine?: number;
  noTagCloseBeforeLine?: number;
  indexedMathParaStart?: number;
  indexedMathParaEnd?: number;
  indexedMathContainerKey?: string;
  paraMathRunsByLen?: Map<number, Array<{ lineIdx: number; rawStart: number; rawEnd: number }>>;
  paraMathCursorByLen?: Map<number, number>;
  indexedCodeParaStart?: number;
  indexedCodeParaEnd?: number;
  indexedCodeContainerKey?: string;
  paraCodeRunsByLen?: Map<number, Array<{ lineIdx: number; rawStart: number; rawEnd: number }>>;
  paraCodeCursorByLen?: Map<number, number>;
}

export function createMultilineInlineState(): MultilineInlineState {
  return {
    activeKind: "none",
    endLineIndex: -1,
    endRawOffset: 0,
  };
}

export function resetMultilineInlineState(state: MultilineInlineState): void {
  state.activeKind = "none";
  state.endLineIndex = -1;
  state.endRawOffset = 0;
}

export interface MultilineInlineOptions {
  comments?: boolean;
  tags?: boolean;
  math?: boolean;
  code?: boolean;
}

function getStrippedNextProbe(
  lines: readonly string[],
  nextLineIdx: number,
  container: MultilineContainerInfo,
): string | undefined {
  if (nextLineIdx >= lines.length) return undefined;
  const s = stripMultilineContainer(
    lines[nextLineIdx],
    container.minIndent,
    container.quoteDepth,
    false,
    container.listIndent ?? 0,
  );
  return s.ok ? s.probe : undefined;
}

function ensureParagraphBackticksIndexed(
  lines: readonly string[],
  startLineIdx: number,
  container: MultilineContainerInfo,
  state: MultilineInlineState,
): void {
  const containerKey = `${container.minIndent}:${container.listIndent ?? 0}:${container.quoteDepth}`;
  if (
    state.indexedCodeParaStart !== undefined &&
    state.indexedCodeParaEnd !== undefined &&
    state.indexedCodeContainerKey === containerKey &&
    startLineIdx >= state.indexedCodeParaStart &&
    startLineIdx < state.indexedCodeParaEnd
  ) {
    return;
  }

  const runsByLen = new Map<number, Array<{ lineIdx: number; rawStart: number; rawEnd: number }>>();
  let paraEnd = lines.length;
  for (let j = startLineIdx + 1; j < lines.length; j += 1) {
    const stripped = stripMultilineContainer(
      lines[j],
      container.minIndent,
      container.quoteDepth,
      false,
      container.listIndent ?? 0,
    );
    if (
      !stripped.ok ||
      isInlineCommentBlockInterrupt(stripped.probe, getStrippedNextProbe(lines, j + 1, container))
    ) {
      paraEnd = j;
      break;
    }
    const rawLine = lines[j];
    let k = stripped.rawOffset;
    while (k < rawLine.length) {
      if (rawLine[k] !== "`") {
        k += 1;
        continue;
      }
      const runStart = k;
      while (k < rawLine.length && rawLine[k] === "`") k += 1;
      const runLen = k - runStart;
      let arr = runsByLen.get(runLen);
      if (!arr) {
        arr = [];
        runsByLen.set(runLen, arr);
      }
      arr.push({ lineIdx: j, rawStart: runStart, rawEnd: k });
    }
  }

  state.indexedCodeParaStart = startLineIdx;
  state.indexedCodeParaEnd = paraEnd;
  state.indexedCodeContainerKey = containerKey;
  state.paraCodeRunsByLen = runsByLen;
  state.paraCodeCursorByLen = new Map();
}

function ensureParagraphMathIndexed(
  lines: readonly string[],
  startLineIdx: number,
  container: MultilineContainerInfo,
  state: MultilineInlineState,
): void {
  const containerKey = `${container.minIndent}:${container.listIndent ?? 0}:${container.quoteDepth}`;
  if (
    state.indexedMathParaStart !== undefined &&
    state.indexedMathParaEnd !== undefined &&
    state.indexedMathContainerKey === containerKey &&
    startLineIdx >= state.indexedMathParaStart &&
    startLineIdx < state.indexedMathParaEnd
  ) {
    return;
  }

  const runsByLen = new Map<number, Array<{ lineIdx: number; rawStart: number; rawEnd: number }>>();
  let paraEnd = lines.length;
  for (let j = startLineIdx + 1; j < lines.length; j += 1) {
    const stripped = stripMultilineContainer(
      lines[j],
      container.minIndent,
      container.quoteDepth,
      false,
      container.listIndent ?? 0,
    );
    if (
      !stripped.ok ||
      isInlineCommentBlockInterrupt(stripped.probe, getStrippedNextProbe(lines, j + 1, container))
    ) {
      paraEnd = j;
      break;
    }
    const rawLine = lines[j];
    const startOffset = stripped.rawOffset;
    let slashes = 0;
    let k = startOffset;
    while (k < rawLine.length) {
      const ch = rawLine[k];
      if (ch === "\\") {
        slashes += 1;
        k += 1;
        continue;
      }
      if (ch === "$") {
        if (slashes % 2 === 1) {
          slashes = 0;
          k += 1;
          continue;
        }
        slashes = 0;
        const runStart = k;
        while (k < rawLine.length && rawLine[k] === "$") k += 1;
        const runLen = k - runStart;
        let arr = runsByLen.get(runLen);
        if (!arr) {
          arr = [];
          runsByLen.set(runLen, arr);
        }
        arr.push({ lineIdx: j, rawStart: runStart, rawEnd: k });
        continue;
      }
      slashes = 0;
      k += 1;
    }
  }

  state.indexedMathParaStart = startLineIdx;
  state.indexedMathParaEnd = paraEnd;
  state.indexedMathContainerKey = containerKey;
  state.paraMathRunsByLen = runsByLen;
  state.paraMathCursorByLen = new Map();
}

function scanTagQuoteFragment(
  text: string,
  fromIdx: number,
  initialQuote: '"' | "'" | null,
): {
  quote: '"' | "'" | null;
  sawUnquotedGt: boolean;
  sawAnyGt: boolean;
  sawUnquotedLt: boolean;
} {
  let quote = initialQuote;
  let sawAnyGt = false;
  for (let i = fromIdx; i < text.length; i += 1) {
    const ch = text[i];
    if (quote !== null) {
      if (ch === ">") sawAnyGt = true;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ">") {
      return { quote, sawUnquotedGt: true, sawAnyGt: true, sawUnquotedLt: false };
    } else if (ch === "<") {
      return { quote, sawUnquotedGt: false, sawAnyGt, sawUnquotedLt: true };
    }
  }
  return { quote, sawUnquotedGt: false, sawAnyGt, sawUnquotedLt: false };
}

function findEarliestMultilineInlineOpener(
  segment: string,
  lines: readonly string[],
  lineIndex: number,
  container: MultilineContainerInfo,
  state: MultilineInlineState,
  opts: Required<MultilineInlineOptions>,
): {
  kind: "comment" | "tag" | "math" | "code";
  openOffset: number;
  endLineIndex: number;
  endRawOffset: number;
} | null {
  const hasLt = segment.includes("<");
  const hasDollar = segment.includes("$");
  const hasTick = segment.includes("`");
  if (
    (!hasLt || (!opts.comments && !opts.tags)) &&
    (!hasDollar || !opts.math) &&
    (!hasTick || !opts.code)
  ) {
    return null;
  }
  if (/^ {0,3}#{1,6}(?:[ \t]|$)/.test(container.innerStart)) {
    return null;
  }

  const len = segment.length;
  const tickRunsByLen = new Map<number, number[]>();
  if (segment.includes("`")) {
    let k = 0;
    while (k < len) {
      if (segment[k] !== "`") {
        k += 1;
        continue;
      }
      const runStart = k;
      while (k < len && segment[k] === "`") k += 1;
      const runLen = k - runStart;
      let arr = tickRunsByLen.get(runLen);
      if (!arr) {
        arr = [];
        tickRunsByLen.set(runLen, arr);
      }
      arr.push(runStart);
    }
  }
  const tickCursorByLen = new Map<number, number>();

  const mathScanner = createInlineMathScanner();
  if (hasDollar) {
    ensureInlineMathIndexed(segment, mathScanner);
  }

  let noMoreSameLineCommentClose = false;
  let slashes = 0;
  let i = 0;

  while (i < len) {
    const ch = segment[i];
    if (ch === "\\") {
      slashes += 1;
      i += 1;
      continue;
    }
    if (ch === "`") {
      if (slashes % 2 === 1) {
        slashes = 0;
        i += 1;
        continue;
      }
      slashes = 0;
      const openStart = i;
      while (i < len && segment[i] === "`") i += 1;
      const tickLen = i - openStart;
      const runs = tickRunsByLen.get(tickLen);
      if (runs) {
        let c = tickCursorByLen.get(tickLen) ?? 0;
        while (c < runs.length && runs[c] < i) c += 1;
        if (c < runs.length) {
          tickCursorByLen.set(tickLen, c + 1);
          i = runs[c] + tickLen;
          continue;
        }
        tickCursorByLen.set(tickLen, c);
      }
      if (opts.code) {
        ensureParagraphBackticksIndexed(lines, lineIndex, container, state);
        const paraRuns = state.paraCodeRunsByLen?.get(tickLen);
        if (paraRuns && paraRuns.length > 0) {
          let c = state.paraCodeCursorByLen?.get(tickLen) ?? 0;
          while (c < paraRuns.length && paraRuns[c].lineIdx <= lineIndex) c += 1;
          if (c < paraRuns.length) {
            state.paraCodeCursorByLen?.set(tickLen, c + 1);
            return {
              kind: "code",
              openOffset: openStart,
              endLineIndex: paraRuns[c].lineIdx,
              endRawOffset: paraRuns[c].rawEnd,
            };
          }
          state.paraCodeCursorByLen?.set(tickLen, c);
        }
      }
      continue;
    }
    if (ch === "$") {
      if (slashes % 2 === 1) {
        slashes = 0;
        i += 1;
        continue;
      }
      slashes = 0;
      const openStart = i;
      while (i < len && segment[i] === "$") i += 1;
      const dollarLen = i - openStart;
      const runs = mathScanner.runsByLen.get(dollarLen);
      if (runs && runs.length >= 2) {
        let c = mathScanner.cursorByLen.get(dollarLen) ?? 0;
        while (c < runs.length && runs[c].pos < i) c += 1;
        if (c < runs.length) {
          mathScanner.cursorByLen.set(dollarLen, c + 1);
          i = runs[c].pos + dollarLen;
          continue;
        }
        mathScanner.cursorByLen.set(dollarLen, c);
      }
      if (opts.math) {
        ensureParagraphMathIndexed(lines, lineIndex, container, state);
        const paraRuns = state.paraMathRunsByLen?.get(dollarLen);
        if (paraRuns && paraRuns.length > 0) {
          let c = state.paraMathCursorByLen?.get(dollarLen) ?? 0;
          while (c < paraRuns.length && paraRuns[c].lineIdx <= lineIndex) c += 1;
          if (c < paraRuns.length) {
            state.paraMathCursorByLen?.set(dollarLen, c + 1);
            return {
              kind: "math",
              openOffset: openStart,
              endLineIndex: paraRuns[c].lineIdx,
              endRawOffset: paraRuns[c].rawEnd,
            };
          }
          state.paraMathCursorByLen?.set(dollarLen, c);
        }
      }
      continue;
    }
    if (ch === "<" && slashes % 2 === 0) {
      slashes = 0;
      if (segment.startsWith("<!--", i)) {
        if (segment[i + 4] === ">") {
          i += 5;
          continue;
        }
        if (segment.startsWith("->", i + 4)) {
          i += 6;
          continue;
        }
        if (!noMoreSameLineCommentClose) {
          const closeIdx = segment.indexOf("-->", i + 4);
          if (closeIdx >= 0) {
            i = closeIdx + 3;
            continue;
          }
          noMoreSameLineCommentClose = true;
        }
        if (opts.comments) {
          if (
            state.noCommentCloseBeforeLine === undefined ||
            lineIndex >= state.noCommentCloseBeforeLine
          ) {
            let found = false;
            let endBlock = lines.length;
            for (let j = lineIndex + 1; j < lines.length; j += 1) {
              const stripped = stripMultilineContainer(
                lines[j],
                container.minIndent,
                container.quoteDepth,
                false,
                container.listIndent ?? 0,
              );
              if (
                !stripped.ok ||
                isInlineCommentBlockInterrupt(
                  stripped.probe,
                  getStrippedNextProbe(lines, j + 1, container),
                )
              ) {
                endBlock = j;
                break;
              }
              const closeIdx = lines[j].indexOf("-->", stripped.rawOffset);
              if (closeIdx >= 0) {
                found = true;
                return {
                  kind: "comment",
                  openOffset: i,
                  endLineIndex: j,
                  endRawOffset: closeIdx + 3,
                };
              }
            }
            if (!found) {
              state.noCommentCloseBeforeLine = endBlock;
            }
          }
        }
        i += 4;
        continue;
      }

      // CommonMark §6.5 autolink
      let autoEnd = -1;
      for (let s = i + 1; s < len; s += 1) {
        const sc = segment[s];
        if (sc === ">") {
          autoEnd = s;
          break;
        }
        if (sc === "<" || sc === " " || sc === "\t" || sc === "\n" || sc === "\r") {
          break;
        }
      }
      if (autoEnd > i + 1) {
        const inner = segment.slice(i + 1, autoEnd);
        if (CM_URI_AUTOLINK_INNER_RE.test(inner) || CM_EMAIL_AUTOLINK_INNER_RE.test(inner)) {
          i = autoEnd + 1;
          continue;
        }
      }

      // CommonMark §6.6 single-line HTML tag
      const tag = parseCommonMarkHtmlTagAt(segment, i, { allowNewlines: false });
      if (tag) {
        i = tag.end;
        continue;
      }

      // Multiline inline HTML open/close tag (`<img\n  src="...">`, `<a\n  href="...">`)
      if (
        opts.tags &&
        i + 1 < len &&
        (isAsciiLetter(segment.charCodeAt(i + 1)) ||
          (segment[i + 1] === "/" && i + 2 < len && isAsciiLetter(segment.charCodeAt(i + 2)))) &&
        (state.noTagCloseBeforeLine === undefined || lineIndex >= state.noTagCloseBeforeLine)
      ) {
        const firstScan = scanTagQuoteFragment(segment, i + 1, null);
        if (!firstScan.sawUnquotedGt && !firstScan.sawUnquotedLt) {
          const headText = segment.slice(i);
          const partTexts: string[] = [headText];
          const partMeta: Array<{
            lineIdx: number;
            offset: number;
            rawLeadingEnd: number;
            leadingExpandedLen: number;
          }> = [];
          let totalLen = headText.length + 1;
          let quote = firstScan.quote;
          let sawAnyGt = firstScan.sawAnyGt;
          let stoppedByNestedLt = false;
          let lastScannedLine = lineIndex;

          for (let j = lineIndex + 1; j < lines.length; j += 1) {
            const stripped = stripMultilineContainer(
              lines[j],
              container.minIndent,
              container.quoteDepth,
              container.minIndent > 0 && container.quoteDepth > 0,
              container.listIndent ?? 0,
            );
            if (
              !stripped.ok ||
              isInlineCommentBlockInterrupt(
                stripped.probe,
                getStrippedNextProbe(lines, j + 1, container),
              )
            ) {
              break;
            }
            const lineScan = scanTagQuoteFragment(stripped.probe, 0, quote);
            if (lineScan.sawUnquotedLt) {
              stoppedByNestedLt = true;
              break;
            }
            partMeta.push({
              lineIdx: j,
              offset: totalLen,
              rawLeadingEnd: stripped.rawLeadingEnd,
              leadingExpandedLen: stripped.leadingExpandedLen,
            });
            partTexts.push(stripped.probe);
            totalLen += stripped.probe.length + 1;
            quote = lineScan.quote;
            if (lineScan.sawAnyGt) sawAnyGt = true;
            lastScannedLine = j;
            if (lineScan.sawUnquotedGt) {
              break;
            }
          }

          if (partMeta.length > 0) {
            const joined = partTexts.join("\n");
            const multiTag = parseCommonMarkHtmlTagAt(joined, 0, { allowNewlines: true });
            if (multiTag) {
              let endIdx = partMeta.length - 1;
              while (endIdx > 0 && partMeta[endIdx].offset >= multiTag.end) {
                endIdx -= 1;
              }
              const endPart = partMeta[endIdx];
              const localEnd = multiTag.end - endPart.offset;
              const endRawOffset =
                localEnd >= endPart.leadingExpandedLen
                  ? endPart.rawLeadingEnd + (localEnd - endPart.leadingExpandedLen)
                  : endPart.rawLeadingEnd;
              return {
                kind: "tag",
                openOffset: i,
                endLineIndex: endPart.lineIdx,
                endRawOffset,
              };
            }
            if (!sawAnyGt && !stoppedByNestedLt) {
              state.noTagCloseBeforeLine = lastScannedLine + 1;
            }
          }
        }
      }

      i += 1;
      continue;
    }
    slashes = 0;
    i += 1;
  }

  return null;
}

/**
 * Strictly O(n) unified line partitioner for CommonMark multiline inline HTML comments
 * (`<!--\n...\n-->`), multiline inline HTML tags (`<img\n  src="...">`, `<a\n  href="...">`),
 * and remark-math v6 multiline inline math (`$a +\n...\nb$`) within a paragraph.
 * Always leaves unclosed delimiters literal and honors left-to-right token precedence.
 */
export function partitionLineForMultilineInline(
  line: string,
  state: MultilineInlineState,
  lines: readonly string[],
  lineIndex: number,
  options?: MultilineInlineOptions,
): {
  skipEntireLine: boolean;
  prefixVerbatim: string;
  prose: string;
  suffixVerbatim: string;
} {
  const opts: Required<MultilineInlineOptions> = {
    comments: options?.comments ?? true,
    tags: options?.tags ?? true,
    math: options?.math ?? true,
    code: options?.code ?? true,
  };

  if (state.activeKind !== "none") {
    if (lineIndex < state.endLineIndex) {
      return { skipEntireLine: true, prefixVerbatim: line, prose: "", suffixVerbatim: "" };
    }
    if (lineIndex === state.endLineIndex) {
      state.activeKind = "none";
      const closeOffset = Math.min(state.endRawOffset, line.length);
      const prefixVerbatim = line.slice(0, closeOffset);
      const afterClose = line.slice(closeOffset);
      if (afterClose) {
        const container = detectMultilineContainer(lines[lineIndex] ?? line);
        const nextOpen = findEarliestMultilineInlineOpener(
          afterClose,
          lines,
          lineIndex,
          container,
          state,
          opts,
        );
        if (nextOpen) {
          state.activeKind = nextOpen.kind;
          state.endLineIndex = nextOpen.endLineIndex;
          state.endRawOffset = nextOpen.endRawOffset;
          return {
            skipEntireLine: false,
            prefixVerbatim,
            prose: afterClose.slice(0, nextOpen.openOffset),
            suffixVerbatim: afterClose.slice(nextOpen.openOffset),
          };
        }
      }
      return { skipEntireLine: false, prefixVerbatim, prose: afterClose, suffixVerbatim: "" };
    }
    state.activeKind = "none";
  }

  if (!line.includes("<") && !line.includes("$") && !line.includes("`")) {
    return { skipEntireLine: false, prefixVerbatim: "", prose: line, suffixVerbatim: "" };
  }

  const container = detectMultilineContainer(lines[lineIndex] ?? line);
  const found = findEarliestMultilineInlineOpener(line, lines, lineIndex, container, state, opts);
  if (found) {
    state.activeKind = found.kind;
    state.endLineIndex = found.endLineIndex;
    state.endRawOffset = found.endRawOffset;
    return {
      skipEntireLine: false,
      prefixVerbatim: "",
      prose: line.slice(0, found.openOffset),
      suffixVerbatim: line.slice(found.openOffset),
    };
  }
  return { skipEntireLine: false, prefixVerbatim: "", prose: line, suffixVerbatim: "" };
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

function isSetextUnderlineAt(line: string, startPos: number): boolean {
  const len = line.length;
  let pos = startPos;
  let lead = 0;
  while (pos < len && line[pos] === " " && lead < 3) {
    lead += 1;
    pos += 1;
  }
  if (pos >= len) return false;
  const ch = line[pos];
  if (ch !== "=" && ch !== "-") return false;
  while (pos < len && line[pos] === ch) pos += 1;
  while (pos < len && (line[pos] === " " || line[pos] === "\t")) pos += 1;
  return pos === len;
}

function isFenceStartAt(line: string, startPos: number): boolean {
  const len = line.length;
  let pos = startPos;
  let lead = 0;
  while (pos < len && line[pos] === " " && lead < 3) {
    lead += 1;
    pos += 1;
  }
  if (pos + 2 >= len) return false;
  const ch = line[pos];
  return (ch === "`" || ch === "~") && line[pos + 1] === ch && line[pos + 2] === ch;
}

/**
 * Advances CommonMark §4.4 indented-code-block tracking for a non-fenced line,
 * including indented code blocks inside list items (`indent >= maxListContentIndent + 4`)
 * and inside blockquotes (`>     code`, `- >     code`, `> - item\n>\n>       code`).
 */
export function advanceIndentedCodeState(line: string, state: IndentedCodeState): boolean {
  const wasInParagraph = Boolean(state.inParagraph);
  const prevQuoteDepth = state.quoteDepth ?? 0;
  const wasInQuoteParagraph = Boolean(state.inQuoteParagraph);
  const wasInLazyQuoteParagraph = Boolean(state.inLazyQuoteParagraph);
  const wasEmptyListMarker = Boolean(state.lastLineWasEmptyListMarker);
  state.wasInParagraphBeforeLine = wasInParagraph;
  state.wasQuoteDepthBeforeLine = prevQuoteDepth;
  state.wasInQuoteParagraphBeforeLine = wasInQuoteParagraph;
  state.lastLineStartedList = false;
  state.lastLineWasEmptyListMarker = false;

  if (line.trim() === "") {
    if (wasEmptyListMarker && state.listIndents.length > 0) {
      // CommonMark §5.2 Rule #3: an empty list item followed by a blank line immediately closes that item
      state.listIndents.pop();
      syncListIndentSummary(state);
    }
    state.canStartIndentedCode = true;
    state.inParagraph = false;
    state.quoteDepth = 0;
    state.inQuoteParagraph = false;
    state.inLazyQuoteParagraph = false;
    state.bqBaseIndent = 0;
    state.bqStates = [];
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
    state.bqBaseIndent = 0;
    state.bqStates = [];
    if (state.inIndentedCode || state.canStartIndentedCode) {
      state.inIndentedCode = true;
      state.canStartIndentedCode = false;
      state.inParagraph = false;
      state.quoteDepth = 0;
      state.inQuoteParagraph = false;
      state.inLazyQuoteParagraph = false;
      return true;
    }
    state.canStartIndentedCode = false;
    state.inParagraph = true;
    state.quoteDepth = 0;
    state.inQuoteParagraph = false;
    state.inLazyQuoteParagraph = wasInQuoteParagraph || wasInLazyQuoteParagraph;
    return false;
  }
  state.inIndentedCode = false;

  // Check list item / block starter at top-level or nested inside an active list item
  // (guarding against wide nested list gaps via `indent <= activeListIndent + 3`).
  let listStartPos = 0;
  let listBaseCols = 0;
  let bqKeyIndent = 0;
  const activeListIndent = state.inList
    ? deepestListIndentAtOrBelow(state.listIndents, indent, 0)
    : 0;
  if (activeListIndent > 0 && indent <= activeListIndent + 3) {
    let idx = 0;
    while (idx < line.length && (line[idx] === " " || line[idx] === "\t")) idx += 1;
    listStartPos = idx;
    listBaseCols = indent;
    bqKeyIndent = activeListIndent;
  }

  const tbInfo = computeLineBoundaryInfo(line);
  const mustInterruptParagraph =
    wasInParagraph && (!state.inList || indent >= state.maxListContentIndent);
  const firstListMarker = !isBlockBoundaryAt(line, listStartPos, tbInfo)
    ? matchListMarkerAt(line, listStartPos, listBaseCols)
    : null;
  const canStartList =
    firstListMarker !== null &&
    (!mustInterruptParagraph || canListMarkerInterruptParagraph(firstListMarker));

  // GFM footnote definition (`[^id]: ...`) opens a 4-column container whose continuation blocks
  // are indented 4 spaces after blank lines (so they are NOT CommonMark indented code blocks).
  const isGfmFootnoteDef =
    indent <= (activeListIndent > 0 ? activeListIndent + 3 : 3) &&
    /^ {0,3}\[\^[^\]\s]+\]:/.test(line.slice(listStartPos));

  // Setext heading underline (`===` or `---`/`--`/`-`) immediately after a paragraph ends the heading
  // and allows a following 4-space indented code block (CommonMark §4.3 + §4.4).
  // Per CommonMark §4.3, a Setext underline cannot lazily continue a list item (must be >= innermost list indent)
  // or a blockquote lazy continuation paragraph.
  if (
    wasInParagraph &&
    !wasInLazyQuoteParagraph &&
    isSetextUnderlineAt(line, listStartPos) &&
    (!state.inList
      ? indent <= 3
      : indent >= state.maxListContentIndent && indent <= state.maxListContentIndent + 3)
  ) {
    state.canStartIndentedCode = true;
    state.inParagraph = false;
    state.quoteDepth = 0;
    state.inQuoteParagraph = false;
    state.inLazyQuoteParagraph = false;
    state.bqBaseIndent = 0;
    state.bqStates = [];
  } else if (isGfmFootnoteDef) {
    while (state.listIndents.length > 0 && state.listIndents[state.listIndents.length - 1] > indent) {
      state.listIndents.pop();
    }
    const parentListIndent =
      state.listIndents.length > 0 ? state.listIndents[state.listIndents.length - 1] : 0;
    state.listIndents.push(parentListIndent + 4);
    syncListIndentSummary(state);
    const afterColon = line.slice(listStartPos).replace(/^ {0,3}\[\^[^\]\s]+\]:[ \t]*/, "");
    state.inParagraph = afterColon.trim().length > 0;
    state.canStartIndentedCode = !state.inParagraph;
    state.quoteDepth = 0;
    state.inQuoteParagraph = false;
    state.inLazyQuoteParagraph = false;
    state.bqBaseIndent = 0;
    state.bqStates = [];
    state.lastLineStartedList = true;
  } else if (
    isBlockBoundaryAt(line, listStartPos, tbInfo) &&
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
    state.bqBaseIndent = 0;
    state.bqStates = [];
  } else if (canStartList) {
    while (state.listIndents.length > 0 && state.listIndents[state.listIndents.length - 1] > indent) {
      state.listIndents.pop();
    }
    // Peel nested same-line list markers (e.g. `- - item` pushes `[2, 4]`) per CommonMark §5.2 in O(n) time
    let curPos = listStartPos;
    let curBaseCols = listBaseCols;
    let startedAnyList = false;
    while (!isBlockBoundaryAt(line, curPos, tbInfo)) {
      const lm = matchListMarkerAt(line, curPos, curBaseCols);
      if (!lm) break;
      if (mustInterruptParagraph && !canListMarkerInterruptParagraph(lm)) break;
      startedAnyList = true;
      state.listIndents.push(lm.contentCols);
      syncListIndentSummary(state);

      if (lm.isEmpty) {
        // Empty list marker (`-` or `1.`) -> next line can start an indented code block inside the item,
        // unless the next line is blank (CommonMark §5.2 Rule #3 closes the empty item).
        state.canStartIndentedCode = true;
        state.inParagraph = false;
        state.quoteDepth = 0;
        state.inQuoteParagraph = false;
        state.bqBaseIndent = 0;
        state.bqStates = [];
        state.lastLineStartedList = true;
        state.lastLineWasEmptyListMarker = true;
        return false;
      }
      if (lm.wsCols >= 5) {
        // CommonMark §5.2: 5+ columns of spaces after list marker starts an indented code block inside the item
        state.inIndentedCode = true;
        state.canStartIndentedCode = false;
        state.inParagraph = false;
        state.quoteDepth = 0;
        state.inQuoteParagraph = false;
        state.bqBaseIndent = 0;
        state.bqStates = [];
        state.lastLineStartedList = true;
        return true;
      }
      curBaseCols = lm.contentCols;
      curPos = lm.wsEndPos;
    }

    const nestedBq = stripBlockquotePrefixesAt(line, curPos, Infinity, curBaseCols);
    if (isBlockBoundaryAt(line, curPos, tbInfo)) {
      // ATX heading or thematic break directly inside list item (`- # Heading`, `- ***`)
      state.canStartIndentedCode = true;
      state.inParagraph = false;
      state.quoteDepth = 0;
      state.inQuoteParagraph = false;
      state.bqBaseIndent = 0;
      state.bqStates = [];
      state.lastLineStartedList = startedAnyList;
    } else if (nestedBq.depth > 0) {
      const bqRest = materializeLineSuffix(
        line,
        nestedBq.pos,
        nestedBq.endCol,
        nestedBq.virtualSpaces,
      );
      const bqState = ensureIndentedBqStateAt(state, curBaseCols, nestedBq.depth);
      const insideBqCode = advanceIndentedCodeState(bqRest, bqState);
      const inQuotePara = Boolean(bqState.inParagraph || bqState.inQuoteParagraph);
      if (nestedBq.depth > 1 && state.bqStates) {
        for (let d = 0; d < nestedBq.depth - 1; d += 1) {
          state.bqStates[d].canStartIndentedCode = !inQuotePara;
        }
      }
      state.quoteDepth = nestedBq.depth;
      state.inQuoteParagraph = inQuotePara;
      state.canStartIndentedCode = !inQuotePara;
      state.inParagraph = false;
      state.lastLineStartedList = startedAnyList || Boolean(bqState.lastLineStartedList);
      return insideBqCode;
    } else if (/^ {0,3}\[\^[^\]\s]+\]:/.test(line.slice(curPos))) {
      // GFM footnote definition starting directly on a list item line (`- [^1]: ...`)
      state.listIndents.push(curBaseCols + 4);
      syncListIndentSummary(state);
      const afterColon = line.slice(curPos).replace(/^ {0,3}\[\^[^\]\s]+\]:[ \t]*/, "");
      state.inParagraph = afterColon.trim().length > 0;
      state.canStartIndentedCode = !state.inParagraph;
      state.quoteDepth = 0;
      state.inQuoteParagraph = false;
      state.bqBaseIndent = 0;
      state.bqStates = [];
      state.lastLineStartedList = startedAnyList;
    } else if (isFenceStartAt(line, curPos)) {
      state.canStartIndentedCode = false;
      state.inParagraph = false;
      state.quoteDepth = 0;
      state.inQuoteParagraph = false;
      state.bqBaseIndent = 0;
      state.bqStates = [];
      state.lastLineStartedList = startedAnyList;
    } else {
      state.canStartIndentedCode = false;
      state.inParagraph = true;
      state.quoteDepth = 0;
      state.inQuoteParagraph = false;
      state.bqBaseIndent = 0;
      state.bqStates = [];
      state.lastLineStartedList = startedAnyList;
    }
  } else {
    const bq = stripBlockquotePrefixesAt(line, listStartPos, Infinity, listBaseCols);
    if (bq.depth > 0) {
      if (state.inList) {
        while (state.listIndents.length > 0 && state.listIndents[state.listIndents.length - 1] > indent) {
          state.listIndents.pop();
        }
        syncListIndentSummary(state);
      }
      const bqRest = materializeLineSuffix(line, bq.pos, bq.endCol, bq.virtualSpaces);
      const bqState = ensureIndentedBqStateAt(state, bqKeyIndent, bq.depth);
      const insideBqCode = advanceIndentedCodeState(bqRest, bqState);
      const inQuotePara = Boolean(bqState.inParagraph || bqState.inQuoteParagraph);
      if (bq.depth > 1 && state.bqStates) {
        for (let d = 0; d < bq.depth - 1; d += 1) {
          state.bqStates[d].canStartIndentedCode = !inQuotePara;
        }
      }
      state.quoteDepth = bq.depth;
      state.inQuoteParagraph = inQuotePara;
      state.inLazyQuoteParagraph = false;
      state.canStartIndentedCode = !inQuotePara;
      state.inParagraph = false;
      state.lastLineStartedList = Boolean(bqState.lastLineStartedList);
      return insideBqCode;
    }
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
    state.inLazyQuoteParagraph = wasInQuoteParagraph || wasInLazyQuoteParagraph;
    state.bqBaseIndent = 0;
    state.bqStates = [];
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
  mustInterruptParagraph = false,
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
  if (!rest.includes("```") && !rest.includes("~~~")) return null;
  let pos = 0;
  let virtualSpaces = 0;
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

  const restIndent = countLeadingIndentColumns(rest);
  const activeEnclosing = enclosingListIndents?.length
    ? deepestListIndentAtOrBelow(enclosingListIndents, restIndent, 0)
    : 0;
  if (
    activeEnclosing > 0 &&
    restIndent >= activeEnclosing &&
    restIndent <= activeEnclosing + 3
  ) {
    let idx = 0;
    while (idx < rest.length && (rest[idx] === " " || rest[idx] === "\t")) {
      idx += 1;
    }
    localColBase = restIndent;
    pendingListIndents = (enclosingListIndents ?? []).filter((li) => li <= activeEnclosing);
    if (pendingListIndents.length === 0) pendingListIndents = [activeEnclosing];
    pos = idx;
    strippedEnclosingList = true;
  }

  let matchedMarker = false;
  let extraQuoteDepth = 0;
  let mustInterrupt = mustInterruptParagraph;
  while (true) {
    const lm = matchListMarkerAt(rest, pos, curStartCol + localColBase, virtualSpaces);
    if (lm && lm.wsCols > 0) {
      // CommonMark §5.2: 5+ columns of spaces after list marker starts an indented code block, not a fence
      if (lm.wsCols >= 5) return null;
      if (mustInterrupt && !canListMarkerInterruptParagraph(lm)) return null;
      localColBase = lm.contentCols - curStartCol;
      // Preserve ALL nested same-line list indents (e.g. `- - ```js` -> [2, 4], `100. - ```js` -> [5, 7])
      if (
        pendingListIndents.length === 0 ||
        pendingListIndents[pendingListIndents.length - 1] < localColBase
      ) {
        pendingListIndents.push(localColBase);
      }
      pos = lm.wsEndPos;
      virtualSpaces = 0;
      matchedMarker = true;
      continue;
    }
    if (matchedMarker || strippedEnclosingList) {
      const q = stripBlockquotePrefixesAt(rest, pos, 1, curStartCol + localColBase, virtualSpaces);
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
        pos = q.pos;
        virtualSpaces = q.virtualSpaces;
        mustInterrupt = false;
        continue;
      }
    }
    break;
  }

  if (!matchedMarker && extraQuoteDepth === 0) return null;
  const cur = materializeLineSuffix(rest, pos, curStartCol + localColBase, virtualSpaces);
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

function resetFenceFields(state: FenceState, recordClosed = false): void {
  if (recordClosed) {
    state.lastClosedQuoteDepth = state.quoteDepth ?? 0;
    state.lastClosedMinIndent = state.minIndent ?? 0;
    state.lastClosedListIndents = state.listIndents ? [...state.listIndents] : [];
    state.lastClosedInnerMinIndent = state.innerMinIndent ?? 0;
    state.lastClosedInnerListIndents = state.innerListIndents ? [...state.innerListIndents] : [];
  } else {
    state.lastClosedQuoteDepth = 0;
    state.lastClosedMinIndent = 0;
    state.lastClosedListIndents = [];
    state.lastClosedInnerMinIndent = 0;
    state.lastClosedInnerListIndents = [];
  }
  state.inFence = false;
  state.char = "";
  state.length = 0;
  state.quoteDepth = 0;
  state.minIndent = 0;
  state.innerMinIndent = 0;
  state.maxCloseIndent = 3;
  state.containers = [];
  state.listIndents = [];
  state.innerListIndents = [];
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
            const innerKeptIndents = isBqListNested
              ? bqState.listIndents.filter((li) => li <= activeBqListIndent)
              : [];
            state.inFence = true;
            state.char = ch;
            state.length = open[1].length;
            state.quoteDepth = innerQ.depth;
            state.minIndent = activeListIndent;
            state.innerMinIndent = isBqListNested ? activeBqListIndent : 0;
            state.maxCloseIndent = isBqListNested ? activeBqListIndent + 3 : 3;
            state.containers = containers;
            state.listIndents = outerIndentsAtActive;
            state.innerListIndents = innerKeptIndents;
            resetIndentedCodeStateAfterBlock(
              bqState,
              isBqListNested,
              isBqListNested ? activeBqListIndent : undefined,
            );
            return true;
          }
        }

        const trackedBq =
          getActiveBqIndentedCodeState(options?.indentState, activeListIndent, innerQ.depth) ??
          bqState;
        const mustInterruptBq =
          Boolean(trackedBq.inParagraph) &&
          (!trackedBq.inList || innerIndent >= trackedBq.maxListContentIndent);
        const listQuoteInline = matchListPrefixedFenceOpener(
          innerQ.rest,
          innerQ.endCol,
          innerQ.depth,
          bqState.inList ? bqState.listIndents : undefined,
          activeListIndent,
          mustInterruptBq,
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
          state.innerListIndents = listQuoteInline.innerListIndents;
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
          const innerKeptIndents = isBqListNested
            ? bqState.listIndents.filter((li) => li <= activeBqListIndent)
            : [];
          state.inFence = true;
          state.char = ch;
          state.length = open[1].length;
          state.quoteDepth = depth;
          state.minIndent = 0;
          state.innerMinIndent = isBqListNested ? activeBqListIndent : 0;
          state.maxCloseIndent = isBqListNested ? activeBqListIndent + 3 : 3;
          state.containers = containers;
          state.listIndents = [];
          state.innerListIndents = innerKeptIndents;
          resetIndentedCodeStateAfterBlock(
            bqState,
            isBqListNested,
            isBqListNested ? activeBqListIndent : undefined,
          );
          return true;
        }
      }

      const trackedBq = getActiveBqIndentedCodeState(options?.indentState, 0, depth) ?? bqState;
      const mustInterruptBq =
        Boolean(trackedBq.inParagraph) &&
        (!trackedBq.inList || indent >= trackedBq.maxListContentIndent);
      const listInlineFence = matchListPrefixedFenceOpener(
        rest,
        endCol,
        depth,
        bqState.inList ? bqState.listIndents : undefined,
        0,
        mustInterruptBq,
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
        state.innerListIndents = listInlineFence.innerListIndents;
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
        state.innerListIndents = [];
        return true;
      }
    }

    const mustInterruptOuter =
      Boolean(options?.indentState?.inParagraph) &&
      (!options?.indentState?.inList || rawIndent >= (options?.indentState?.maxListContentIndent ?? 0));
    const listInlineFence = matchListPrefixedFenceOpener(
      rest,
      0,
      0,
      optionListIndents,
      0,
      mustInterruptOuter,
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
      state.innerListIndents = listInlineFence.innerListIndents;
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

    // Seed blockquote-nested list tracking for same-line list+blockquote lines (`- > - l1`, `100. > - l1`) in O(n)
    if (line.includes(">")) {
      let seedPos = 0;
      let seedCol = 0;
      let peeledListIndent = 0;
      if (isListNested) {
        let idx = 0;
        while (idx < line.length && (line[idx] === " " || line[idx] === "\t")) idx += 1;
        seedPos = idx;
        seedCol = indent;
      }
      const tbInfo = computeLineBoundaryInfo(line);
      while (!isBlockBoundaryAt(line, seedPos, tbInfo)) {
        const lm = matchListMarkerAt(line, seedPos, seedCol);
        if (!lm || lm.wsCols === 0 || lm.wsCols >= 5) break;
        if (mustInterruptOuter && !canListMarkerInterruptParagraph(lm)) break;
        seedCol = lm.contentCols;
        peeledListIndent = seedCol;
        seedPos = lm.wsEndPos;
      }
      if (peeledListIndent > 0) {
        const seededQ = stripBlockquotePrefixesAt(line, seedPos, Infinity, seedCol);
        if (seededQ.depth > 0) {
          const bqState = ensureBqStateAt(state, peeledListIndent, seededQ.depth);
          advanceBqListTrackerLine(
            materializeLineSuffix(line, seededQ.pos, seededQ.endCol, seededQ.virtualSpaces),
            bqState,
          );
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
    resetFenceFields(state, true);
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
  innerMinIndent?: number;
  innerListIndents?: number[];
  blockSeq?: number;
}

export function createHtmlBlockState(): HtmlBlockState {
  return {
    type: 0,
    quoteDepth: 0,
    minIndent: 0,
    preserveList: false,
    listIndents: [],
    innerMinIndent: 0,
    innerListIndents: [],
    blockSeq: 0,
  };
}

/**
 * Tracks CommonMark §4.6 HTML blocks (Types 1, 3, 4, 5, 6, 7; Type 2 `<!--` is handled by
 * `advanceHtmlCommentBlockState`), including blockquote-nested, list-nested, and
 * blockquote-list-nested blocks (`> - <div>`, `> - l1\n>   <div>`).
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
    state.innerMinIndent = 0;
    state.innerListIndents = [];
  };

  if (state.type !== 0) {
    const activeType = state.type;
    const reqQuote = state.quoteDepth ?? 0;
    const minIndent = state.minIndent ?? 0;
    const innerMinIndent = state.innerMinIndent ?? 0;
    const prevPreserveList = Boolean(state.preserveList);
    const prevListIndents = state.listIndents;
    const prevInnerListIndents = state.innerListIndents;
    const trimmed = line.trim();
    const lineIndent = countLeadingIndentColumns(line);

    const exitAndReevaluate = (
      preserveOuter: boolean,
      keepIndent?: number,
      keepListIndents?: readonly number[],
      keepQuoteDepth = 0,
      keepInnerIndent?: number,
      keepInnerListIndents?: readonly number[],
    ): CommonMarkHtmlBlockType => {
      clearState();
      if (indentState) {
        if (keepQuoteDepth > 0) {
          resetIndentedCodeStateAfterBqBlock(
            indentState,
            minIndent,
            keepQuoteDepth,
            preserveOuter,
            keepIndent,
            keepListIndents,
            Boolean(keepInnerIndent && keepInnerIndent > 0),
            keepInnerIndent,
            keepInnerListIndents,
          );
        } else {
          resetIndentedCodeStateAfterBlock(
            indentState,
            preserveOuter,
            keepIndent,
            keepListIndents,
          );
        }
      }
      return advanceCommonMarkHtmlBlockState(line, state, indentState, options);
    };

    if (minIndent > 0 && trimmed !== "" && lineIndent < minIndent) {
      const outerIndent = indentState
        ? deepestListIndentAtOrBelow(indentState.listIndents, lineIndent, 0)
        : 0;
      const outerKept = indentState?.listIndents.filter((li) => li <= outerIndent);
      return exitAndReevaluate(outerIndent > 0, outerIndent || undefined, outerKept);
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

    if (reqQuote > 0 && innerMinIndent > 0 && inner.trim() !== "") {
      const innerIndent = countLeadingIndentColumns(inner);
      if (innerIndent < innerMinIndent) {
        const survivingInner = deepestListIndentAtOrBelow(prevInnerListIndents, innerIndent, 0);
        const keptInner = prevInnerListIndents?.filter((li) => li <= survivingInner);
        return exitAndReevaluate(
          prevPreserveList,
          minIndent || undefined,
          prevListIndents,
          reqQuote,
          survivingInner || undefined,
          keptInner,
        );
      }
      inner = stripLeadingIndentCols(inner, innerMinIndent);
    }

    if (activeType === 6 || activeType === 7) {
      if (inner.trim() === "") {
        clearState();
        if (indentState) {
          if (reqQuote > 0) {
            resetIndentedCodeStateAfterBqBlock(
              indentState,
              minIndent,
              reqQuote,
              prevPreserveList,
              minIndent || undefined,
              prevListIndents,
              innerMinIndent > 0,
              innerMinIndent || undefined,
              prevInnerListIndents,
            );
          } else {
            resetIndentedCodeStateAfterBlock(
              indentState,
              prevPreserveList,
              minIndent || undefined,
              prevListIndents,
            );
          }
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
        if (reqQuote > 0) {
          resetIndentedCodeStateAfterBqBlock(
            indentState,
            minIndent,
            reqQuote,
            prevPreserveList,
            minIndent || undefined,
            prevListIndents,
            innerMinIndent > 0,
            innerMinIndent || undefined,
            prevInnerListIndents,
          );
        } else {
          resetIndentedCodeStateAfterBlock(
            indentState,
            prevPreserveList,
            minIndent || undefined,
            prevListIndents,
          );
        }
      }
    }
    return activeType;
  }

  if (!line.includes("<")) return 0;
  const peeled = peelBlockContainers(line, indentState);
  if (!peeled) return 0;

  const {
    cur,
    quoteDepth,
    minIndent,
    innerMinIndent,
    hasList,
    openedNewContainer,
    peeledListIndents,
    innerListIndents,
  } = peeled;

  const preserveList = hasList && minIndent > 0;
  const commit = (
    matchedType: Exclude<CommonMarkHtmlBlockType, 0>,
    staysOpen: boolean,
  ): CommonMarkHtmlBlockType => {
    state.blockSeq = (state.blockSeq ?? 0) + 1;
    if (staysOpen) {
      state.type = matchedType;
      state.quoteDepth = quoteDepth;
      state.minIndent = minIndent;
      state.preserveList = preserveList;
      state.listIndents = peeledListIndents;
      state.innerMinIndent = innerMinIndent;
      state.innerListIndents = innerListIndents;
    }
    if (indentState) {
      if (quoteDepth > 0) {
        resetIndentedCodeStateAfterBqBlock(
          indentState,
          minIndent,
          quoteDepth,
          preserveList,
          minIndent || undefined,
          peeledListIndents,
          innerMinIndent > 0,
          innerMinIndent || undefined,
          innerListIndents,
        );
      } else {
        resetIndentedCodeStateAfterBlock(
          indentState,
          preserveList,
          minIndent || undefined,
          peeledListIndents,
        );
      }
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
      ? Boolean(indentState?.inParagraph || indentState?.inQuoteParagraph)
      : Boolean(
          indentState?.inQuoteParagraph && quoteDepth <= (indentState.quoteDepth ?? 0),
        ));
  const canStartType7 = openedNewContainer
    ? true
    : options?.canStartType7 !== undefined
      ? options.canStartType7
      : !inContinuingParagraph;
  if (canStartType7 && isCommonMarkHtmlBlockType7Start(cur)) {
    return commit(7, true);
  }

  return 0;
}

export interface DisplayMathState {
  inMath: boolean;
  fenceLength?: number;
  quoteDepth?: number;
  minIndent?: number;
  innerMinIndent?: number;
  preserveList?: boolean;
  listIndents?: number[];
  innerListIndents?: number[];
}

export function createDisplayMathState(): DisplayMathState {
  return {
    inMath: false,
    fenceLength: 0,
    quoteDepth: 0,
    minIndent: 0,
    innerMinIndent: 0,
    preserveList: false,
    listIndents: [],
    innerListIndents: [],
  };
}

// Per remark-math v6 flow math rules:
// - Opening fence: >= 2 `$` with optional trailing meta containing NO `$` (`$$x$$` is inline math, NOT a flow block)
// - Closing fence: >= opening fence length of `$`, followed only by optional spaces/tabs
const DISPLAY_MATH_OPEN_RE = /^ {0,3}(\${2,})[^$]*$/;
const DISPLAY_MATH_CLOSE_RE = /^ {0,3}(\${2,})[ \t]*$/;

/**
 * Checks whether `line` is a remark-math v6 flow display-math opening fence (`$$`, `$$$`, `$$ meta`)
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
  if (DISPLAY_MATH_OPEN_RE.test(rest)) {
    return { kind: "fence", quoteDepth: stripped.depth, minIndent };
  }
  return null;
}

/**
 * Tracks remark-math v6 flow display-math blocks (`$$`, `$$$`, `$$ meta`) at top-level,
 * inside blockquotes (`> $$`), inside deeply nested lists (`indent >= 4`), inside
 * blockquote-nested lists (`> - l1\n>   $$`), and inside list-prefixed containers (`- $$`, `- > $$`).
 * Returns true if the current line is part of (or opens/closes) a display math block.
 */
export function advanceDisplayMathState(
  line: string,
  state: DisplayMathState,
  indentState?: IndentedCodeState,
): boolean {
  const clearState = () => {
    state.inMath = false;
    state.fenceLength = 0;
    state.quoteDepth = 0;
    state.minIndent = 0;
    state.innerMinIndent = 0;
    state.preserveList = false;
    state.listIndents = [];
    state.innerListIndents = [];
  };

  if (state.inMath) {
    const reqQuote = state.quoteDepth ?? 0;
    const reqFenceLen = state.fenceLength ?? 2;
    const minIndent = state.minIndent ?? 0;
    const innerMinIndent = state.innerMinIndent ?? 0;
    const prevPreserveList = Boolean(state.preserveList);
    const prevListIndents = state.listIndents;
    const prevInnerListIndents = state.innerListIndents;
    const trimmed = line.trim();
    const lineIndent = countLeadingIndentColumns(line);

    const exitAndReevaluate = (
      preserveOuter: boolean,
      keepIndent?: number,
      keepListIndents?: readonly number[],
      keepQuoteDepth = 0,
      keepInnerIndent?: number,
      keepInnerListIndents?: readonly number[],
    ): boolean => {
      clearState();
      if (indentState) {
        if (keepQuoteDepth > 0) {
          resetIndentedCodeStateAfterBqBlock(
            indentState,
            minIndent,
            keepQuoteDepth,
            preserveOuter,
            keepIndent,
            keepListIndents,
            Boolean(keepInnerIndent && keepInnerIndent > 0),
            keepInnerIndent,
            keepInnerListIndents,
          );
        } else {
          resetIndentedCodeStateAfterBlock(
            indentState,
            preserveOuter,
            keepIndent,
            keepListIndents,
          );
        }
      }
      return advanceDisplayMathState(line, state, indentState);
    };

    if (minIndent > 0 && trimmed !== "" && lineIndent < minIndent) {
      const outerIndent = indentState
        ? deepestListIndentAtOrBelow(indentState.listIndents, lineIndent, 0)
        : 0;
      const outerKept = indentState?.listIndents.filter((li) => li <= outerIndent);
      return exitAndReevaluate(outerIndent > 0, outerIndent || undefined, outerKept);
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
      if (trimmed === "") {
        return exitAndReevaluate(prevPreserveList, minIndent || undefined, prevListIndents);
      }
      const q = stripBlockquotePrefixes(probe, reqQuote, probeCol);
      if (q.depth < reqQuote) {
        return exitAndReevaluate(prevPreserveList, minIndent || undefined, prevListIndents);
      }
      probe = q.rest;
    }

    if (innerMinIndent > 0 && probe.trim() !== "") {
      const probeIndent = countLeadingIndentColumns(probe);
      if (probeIndent < innerMinIndent) {
        const survivingInner = deepestListIndentAtOrBelow(prevInnerListIndents, probeIndent, 0);
        const keptInner = prevInnerListIndents?.filter((li) => li <= survivingInner);
        return exitAndReevaluate(
          prevPreserveList,
          minIndent || undefined,
          prevListIndents,
          reqQuote,
          survivingInner || undefined,
          keptInner,
        );
      }
      probe = stripLeadingIndentCols(probe, innerMinIndent);
    }

    const closeMatch =
      countLeadingIndentColumns(probe) <= 3 ? DISPLAY_MATH_CLOSE_RE.exec(probe) : null;
    if (closeMatch && closeMatch[1].length >= reqFenceLen) {
      clearState();
      if (indentState) {
        if (reqQuote > 0) {
          resetIndentedCodeStateAfterBqBlock(
            indentState,
            minIndent,
            reqQuote,
            prevPreserveList,
            minIndent || undefined,
            prevListIndents,
            innerMinIndent > 0,
            innerMinIndent || undefined,
            prevInnerListIndents,
          );
        } else {
          resetIndentedCodeStateAfterBlock(
            indentState,
            prevPreserveList,
            minIndent || undefined,
            prevListIndents,
          );
        }
      }
    }
    return true;
  }

  if (!line.includes("$$")) return false;
  const peeled = peelBlockContainers(line, indentState);
  if (!peeled) return false;

  const {
    cur,
    quoteDepth,
    minIndent,
    innerMinIndent,
    hasList,
    peeledListIndents,
    innerListIndents,
  } = peeled;

  if (countLeadingIndentColumns(cur) > 3) return false;
  const openMatch = DISPLAY_MATH_OPEN_RE.exec(cur);
  if (!openMatch) return false;

  const preserveList = hasList && minIndent > 0;
  state.inMath = true;
  state.fenceLength = openMatch[1].length;
  state.quoteDepth = quoteDepth;
  state.minIndent = minIndent;
  state.innerMinIndent = innerMinIndent;
  state.preserveList = preserveList;
  state.listIndents = peeledListIndents;
  state.innerListIndents = innerListIndents;

  if (indentState) {
    if (quoteDepth > 0) {
      resetIndentedCodeStateAfterBqBlock(
        indentState,
        minIndent,
        quoteDepth,
        preserveList,
        minIndent || undefined,
        peeledListIndents,
        innerMinIndent > 0,
        innerMinIndent || undefined,
        innerListIndents,
      );
    } else {
      resetIndentedCodeStateAfterBlock(
        indentState,
        preserveList,
        minIndent || undefined,
        peeledListIndents,
      );
    }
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
  let inGfmTable = false;

  for (let i = startLine; i < limit; i += 1) {
    const line = lines[i];
    if (htmlBlock.type !== 0) {
      inGfmTable = false;
      if (advanceCommonMarkHtmlBlockState(line, htmlBlock, indentState) !== 0) continue;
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
      syncIndentedCodeStateAfterFence(indentState, fence);
      inGfmTable = false;
      continue;
    }
    if (fence.inFence) continue;
    if (inGfmTable && isGfmTableTerminatorLine(line)) {
      inGfmTable = false;
    }
    if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) {
      inGfmTable = false;
      continue;
    }
    if (
      advanceCommonMarkHtmlBlockState(line, htmlBlock, indentState, {
        canStartType7: !inGfmTable && !indentState.inParagraph && !indentState.inQuoteParagraph,
      }) !== 0
    ) {
      inGfmTable = false;
      continue;
    }
    if (advanceDisplayMathState(line, displayMath, indentState)) {
      inGfmTable = false;
      continue;
    }
    if (advanceIndentedCodeState(line, indentState)) {
      inGfmTable = false;
      continue;
    }
    if (!inGfmTable && i + 1 < lines.length && isGfmTableStart(line, lines[i + 1])) {
      inGfmTable = true;
      indentState.inParagraph = false;
      indentState.canStartIndentedCode = true;
      if (i + 1 < limit) {
        i += 1;
      }
      continue;
    }
    if (inGfmTable) {
      indentState.inParagraph = false;
      indentState.canStartIndentedCode = true;
    }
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
  rawLabel?: string;
  target: string;
  title?: string;
  endIdx: number;
}

const REF_DEF_HEAD_RE = /^ {0,3}\[(?!\^)((?:\\.|[^[\]\\\r\n])+)\]:[ \t]*([^\r\n]*)\r?$/;
const REF_DEF_DEST_ONLY_RE = /^(?:<((?:\\.|[^<>\\\r\n])*)>|([^\s<>]+))/;

/**
 * Parses a CommonMark §4.7 reference link definition starting at `lines[startIdx]`,
 * supporting escaped brackets (`[图\[v1\]]`), backslash-unescaped destinations (`./doc\)1.md`),
 * empty angle-bracket destinations (`<>`), multiline destinations (`[id]:\n  ./img.png`),
 * single-line & multiline optional titles (`"..."`, `'...'`, `(...)`), and definitions inside
 * blockquotes or nested list items.
 */
export function parseReferenceLinkDefAt(
  lines: readonly string[],
  startIdx: number,
  indentState?: IndentedCodeState,
): ParsedReferenceLinkDef | null {
  const raw = lines[startIdx];
  if (!raw || !raw.includes("]:")) return null;

  const peeled = peelBlockContainers(raw, indentState, {
    checkIndentedCode: false,
    respectParagraphInterrupt: true,
  });
  if (!peeled) return null;

  const rest = peeled.cur;
  const quoteDepth = peeled.quoteDepth;
  const listIndentBeforeQuote = peeled.minIndent;
  const listIndentAfterQuote = peeled.innerMinIndent;
  const openedNewListOnLine = peeled.openedNewContainer;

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

  // CommonMark §4.7 multiline title parser (`"..."`, `'...'`, `(...)`) across non-blank, non-interrupting lines
  const parseMultilineTitle = (titleStartLineIdx: number, firstLineText: string): number => {
    const openCh = firstLineText[0];
    if (openCh !== '"' && openCh !== "'" && openCh !== "(") return -1;
    const closeCh = openCh === "(" ? ")" : openCh;
    let curLineIdx = titleStartLineIdx;
    let curText = firstLineText;
    let pos = 1;

    while (curLineIdx < lines.length) {
      while (pos < curText.length) {
        const ch = curText[pos];
        if (ch === "\\") {
          pos += 2;
          continue;
        }
        if (openCh === "(" && ch === "(") {
          // CommonMark §6.3: unescaped `(` is forbidden inside `(...)` titles
          return -1;
        }
        if (ch === closeCh) {
          for (let k = pos + 1; k < curText.length; k += 1) {
            if (curText[k] !== " " && curText[k] !== "\t" && curText[k] !== "\r") return -1;
          }
          return curLineIdx;
        }
        pos += 1;
      }
      curLineIdx += 1;
      if (curLineIdx >= lines.length) return -1;
      const cont = stripContinuationPrefix(lines[curLineIdx]);
      if (cont === null || cont.trim() === "" || isInlineCommentBlockInterrupt(cont)) {
        return -1;
      }
      curText = cont;
      pos = 0;
    }
    return -1;
  };

  const parseDestAndOptionalTitle = (
    destText: string,
    destLineIdx: number,
  ): ParsedReferenceLinkDef | null => {
    const dm = REF_DEF_DEST_ONLY_RE.exec(destText);
    if (!dm) return null;
    const isAngle = dm[1] !== undefined;
    if (!isAngle) {
      const rawBare = dm[2] ?? "";
      // CommonMark §6.3: bare link destinations forbid ASCII control chars and unbalanced unescaped parens
      let parenDepth = 0;
      for (let pi = 0; pi < rawBare.length; pi += 1) {
        const ch = rawBare[pi];
        const code = rawBare.charCodeAt(pi);
        if (code < 0x20 || code === 0x7f) return null;
        if (ch === "\\" && pi + 1 < rawBare.length) {
          pi += 1;
          continue;
        }
        if (ch === "(") {
          parenDepth += 1;
        } else if (ch === ")") {
          parenDepth -= 1;
          if (parenDepth < 0) return null;
        }
      }
      if (parenDepth !== 0) return null;
    }
    const target = (dm[1] ?? dm[2] ?? "").trim().replace(CM_ASCII_PUNCT_ESCAPE_RE, "$1");
    if (!isAngle && !target) return null;

    const afterDest = destText.slice(dm[0].length);
    if (afterDest.trim().length > 0) {
      if (afterDest[0] !== " " && afterDest[0] !== "\t") return null;
      const titleText = afterDest.trimStart();
      const closeLineIdx = parseMultilineTitle(destLineIdx, titleText);
      if (closeLineIdx < 0) return null;
      const titleParts = [titleText];
      for (let tl = destLineIdx + 1; tl <= closeLineIdx; tl += 1) {
        const cont = stripContinuationPrefix(lines[tl]);
        if (cont !== null) titleParts.push(cont);
      }
      return {
        key,
        rawLabel: head[1],
        target,
        title: titleParts.join("\n").trim(),
        endIdx: closeLineIdx,
      };
    }

    let endIdx = destLineIdx;
    let parsedTitle: string | undefined;
    if (destLineIdx + 1 < lines.length) {
      const nextInner = stripContinuationPrefix(lines[destLineIdx + 1]);
      if (nextInner && !isInlineCommentBlockInterrupt(nextInner)) {
        const trimmedNext = nextInner.trimStart();
        if (
          trimmedNext.startsWith('"') ||
          trimmedNext.startsWith("'") ||
          trimmedNext.startsWith("(")
        ) {
          const closeLineIdx = parseMultilineTitle(destLineIdx + 1, trimmedNext);
          if (closeLineIdx >= destLineIdx + 1) {
            endIdx = closeLineIdx;
            const titleParts = [trimmedNext];
            for (let tl = destLineIdx + 2; tl <= closeLineIdx; tl += 1) {
              const cont = stripContinuationPrefix(lines[tl]);
              if (cont !== null) titleParts.push(cont);
            }
            parsedTitle = titleParts.join("\n").trim();
          }
        }
      }
    }
    return { key, rawLabel: head[1], target, title: parsedTitle, endIdx };
  };

  if (afterColon) {
    return parseDestAndOptionalTitle(afterColon, startIdx);
  }

  // Multiline definition: destination on the immediately following line
  if (startIdx + 1 >= lines.length) return null;
  const nextLine = stripContinuationPrefix(lines[startIdx + 1]);
  if (!nextLine || !nextLine.trim()) return null;
  const afterNextLine =
    startIdx + 2 < lines.length
      ? (stripContinuationPrefix(lines[startIdx + 2]) ?? undefined)
      : undefined;
  // CommonMark §4.7/§4.8: block-interrupting lines (fences, HRs, Setext underlines, headings,
  // display math, HTML blocks/comments, blockquotes, lists, GFM tables, footnote defs) terminate
  // the paragraph before link reference definition extraction and MUST NOT be consumed as a URL.
  if (isInlineCommentBlockInterrupt(nextLine, afterNextLine)) return null;
  return parseDestAndOptionalTitle(nextLine.trim(), startIdx + 1);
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
  // Fast-path: every CommonMark §4.7 reference link definition contains `]:`
  // (whitespace after `:` is optional per spec, e.g. `[id]:https://example.com`).
  let hasRefColon = false;
  for (let i = startLine; i < lines.length; i += 1) {
    if (lines[i].includes("]:")) {
      hasRefColon = true;
      break;
    }
  }
  if (!hasRefColon) {
    return { labels, defLineIndices };
  }
  const fence = createFenceState();
  const indentState = createIndentedCodeState();
  const htmlComment = createHtmlCommentBlockState();
  const htmlBlock = createHtmlBlockState();
  const displayMath = createDisplayMathState();
  const multilineInline = createMultilineInlineState();
  let inGfmTable = false;

  for (let i = startLine; i < lines.length; i += 1) {
    const line = lines[i];
    if (htmlBlock.type !== 0) {
      inGfmTable = false;
      if (advanceCommonMarkHtmlBlockState(line, htmlBlock, indentState) !== 0) {
        resetMultilineInlineState(multilineInline);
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
    if (!displayMath.inMath && !htmlComment.inComment) {
      if (
        updateFenceState(line, fence, {
          allowListIndent: indentState.inList,
          listContentIndent: indentState.listContentIndent,
          maxListContentIndent: indentState.maxListContentIndent,
          listIndents: indentState.listIndents,
          indentState,
        })
      ) {
        syncIndentedCodeStateAfterFence(indentState, fence);
        resetMultilineInlineState(multilineInline);
        inGfmTable = false;
        continue;
      }
    }
    if (fence.inFence) continue;
    if (inGfmTable && isGfmTableTerminatorLine(line)) {
      inGfmTable = false;
    }

    if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) {
      resetMultilineInlineState(multilineInline);
      inGfmTable = false;
      continue;
    }
    if (
      advanceCommonMarkHtmlBlockState(line, htmlBlock, indentState, {
        canStartType7: !inGfmTable && !indentState.inParagraph && !indentState.inQuoteParagraph,
      }) !== 0
    ) {
      resetMultilineInlineState(multilineInline);
      inGfmTable = false;
      continue;
    }
    if (advanceDisplayMathState(line, displayMath, indentState)) {
      resetMultilineInlineState(multilineInline);
      inGfmTable = false;
      continue;
    }
    if (advanceIndentedCodeState(line, indentState)) {
      resetMultilineInlineState(multilineInline);
      inGfmTable = false;
      continue;
    }

    if (!inGfmTable && multilineInline.activeKind === "none" && i + 1 < lines.length && isGfmTableStart(line, lines[i + 1])) {
      inGfmTable = true;
      indentState.inParagraph = false;
      indentState.canStartIndentedCode = true;
      resetMultilineInlineState(multilineInline);
      i += 1;
      continue;
    }
    if (inGfmTable) {
      indentState.inParagraph = false;
      indentState.canStartIndentedCode = true;
      continue;
    }

    // Parse reference link definitions BEFORE multiline inline partitioning so a ref def
    // title containing `"<!--"` or `"$"` never poisons multiline inline state for subsequent ref defs.
    if (multilineInline.activeKind === "none") {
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

    const inlinePart = partitionLineForMultilineInline(line, multilineInline, lines, i, {
      comments: true,
      tags: false,
      math: true,
    });
    if (inlinePart.skipEntireLine) continue;

    if (
      !inlinePart.prefixVerbatim &&
      !inlinePart.suffixVerbatim &&
      multilineInline.activeKind === "none"
    ) {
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
  if (!lines.length || !/^\uFEFF?---[ \t]*\r?$/.test(lines[0])) return 0;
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
  // CommonMark §6.2 openersBottom table keyed by (ch, closer.origLen % 3, closer.canOpen)
  // so unmatched closers never re-scan previously checked openers -> strictly O(n) worst-case.
  const openersBottom = new Int32Array(12).fill(-1);

  for (const closer of runs) {
    if (closer.canClose) {
      const bottomKey =
        (closer.ch === "_" ? 6 : 0) + (closer.origLen % 3) * 2 + (closer.canOpen ? 1 : 0);
      while (closer.start < closer.end) {
        const stopIdx = openersBottom[bottomKey];
        let matchIdx = -1;
        for (let k = openers.length - 1; k > stopIdx; k -= 1) {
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
        if (matchIdx < 0) {
          openersBottom[bottomKey] = openers.length - 1;
          break;
        }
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
        const maxBottom = openers.length - 1;
        for (let b = 0; b < 12; b += 1) {
          if (openersBottom[b] > maxBottom) {
            openersBottom[b] = maxBottom;
          }
        }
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

const HEADING_BRACKET_L1 = "\\[(?:\\\\.|[^\\[\\]\\\\\\n])*\\]";
const HEADING_BRACKET_L2 = `\\[(?:\\\\.|${HEADING_BRACKET_L1}|[^\\[\\]\\\\\\n])*\\]`;
const HEADING_LABEL_INNER = `(?:\\\\.|${HEADING_BRACKET_L2}|[^\\[\\]\\\\\\n])*`;
const HEADING_LABEL_INNER_NONEMPTY = `(?:\\\\.|${HEADING_BRACKET_L2}|[^\\[\\]\\\\\\n])+`;
const HEADING_PAREN_L1 = "\\((?:\\\\.|[^()\\\\\\s])*\\)";
const HEADING_PAREN_L2 = `\\((?:\\\\.|${HEADING_PAREN_L1}|[^()\\\\\\s])*\\)`;
const HEADING_LINK_DEST_PART =
  `\\s*(?:(?:<(?:\\\\.|[^<>\\\\\\n])*>|(?:\\\\.|${HEADING_PAREN_L2}|[^()\\\\\\s])+)(?:\\s+(?:\"(?:\\\\.|[^\"\\\\\\n])*\"|'(?:\\\\.|[^'\\\\\\n])*'|\\((?:\\\\.|[^()\\\\\\n])*\\)))?)?\\s*`;
const HEADING_INLINE_IMAGE_RE = new RegExp(
  `!\\[(${HEADING_LABEL_INNER})\\]\\(${HEADING_LINK_DEST_PART}\\)`,
  "g",
);
const HEADING_INLINE_LINK_RE = new RegExp(
  `\\[(${HEADING_LABEL_INNER})\\]\\(${HEADING_LINK_DEST_PART}\\)`,
  "g",
);
const HEADING_REF_IMAGE_RE = new RegExp(
  `!\\[(${HEADING_LABEL_INNER})\\]\\[((?:\\\\.|[^\\[\\]\\\\\\n])*)\\]`,
  "g",
);
const HEADING_REF_LINK_RE = new RegExp(
  `\\[(${HEADING_LABEL_INNER_NONEMPTY})\\]\\[((?:\\\\.|[^\\[\\]\\\\\\n])*)\\]`,
  "g",
);

/**
 * Strips matched GFM `~...~` and `~~...~~` strikethrough delimiters (matching remark-gfm default
 * `singleTilde: true`) in strictly O(n) time, honoring CommonMark flanking rules and backslash
 * escapes (`\~~not~~`, `\~not~`) with zero quadratic backtracking.
 */
function stripGfmStrikethrough(text: string): string {
  if (!text.includes("~")) return text;
  interface TildeRun {
    pos: number;
    len: 1 | 2;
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
      const runLen = i - start;
      if (runLen === 1 || runLen === 2) {
        const before = readPrevCodePointChar(text, start);
        const after = readNextCodePointChar(text, i);
        const beforeSpace = !before || /\s/.test(before);
        const afterSpace = !after || /\s/.test(after);
        const beforePunct = Boolean(before) && CM_PUNCT_RE.test(before);
        const afterPunct = Boolean(after) && CM_PUNCT_RE.test(after);
        const canOpen = !afterSpace && (!afterPunct || beforeSpace || beforePunct);
        const canClose = !beforeSpace && (!beforePunct || afterSpace || afterPunct);
        if (canOpen || canClose) {
          runs.push({ pos: start, len: runLen, canOpen, canClose });
        }
      }
      continue;
    }
    i += 1;
  }
  if (runs.length < 2) return text;

  const removed = new Uint8Array(text.length);
  const stack1: number[] = [];
  const stack2: number[] = [];

  for (let rIdx = 0; rIdx < runs.length; rIdx += 1) {
    const run = runs[rIdx];
    const ownStack = run.len === 1 ? stack1 : stack2;
    const otherStack = run.len === 1 ? stack2 : stack1;
    if (run.canClose && ownStack.length > 0) {
      const openIdx = ownStack.pop()!;
      const opener = runs[openIdx];
      for (let u = 0; u < run.len; u += 1) {
        removed[opener.pos + u] = 1;
        removed[run.pos + u] = 1;
      }
      // Discard unmatched inner openers of the other length that fell strictly inside this span
      while (otherStack.length > 0 && otherStack[otherStack.length - 1] > openIdx) {
        otherStack.pop();
      }
    } else if (run.canOpen) {
      ownStack.push(rIdx);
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

const COMMON_HTML_NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  AMP: "&",
  lt: "<",
  LT: "<",
  gt: ">",
  GT: ">",
  quot: '"',
  QUOT: '"',
  apos: "'",
  nbsp: "\u00A0",
  copy: "\u00A9",
  COPY: "\u00A9",
  reg: "\u00AE",
  REG: "\u00AE",
  trade: "\u2122",
  mdash: "\u2014",
  ndash: "\u2013",
  hellip: "\u2026",
  laquo: "\u00AB",
  raquo: "\u00BB",
  bull: "\u2022",
  middot: "\u00B7",
  times: "\u00D7",
  divide: "\u00F7",
  plusmn: "\u00B1",
};

const CM_ESCAPE_OR_ENTITY_RE =
  /\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])|&(?:#([0-9]{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]{1,31}));/g;

function decodeCommonMarkEscapesAndEntities(text: string): string {
  if (!text.includes("\\") && !text.includes("&")) return text;
  return text.replace(
    CM_ESCAPE_OR_ENTITY_RE,
    (
      match,
      escapedPunct: string | undefined,
      decStr: string | undefined,
      hexStr: string | undefined,
      named: string | undefined,
    ) => {
      if (escapedPunct !== undefined) return escapedPunct;
      if (decStr !== undefined || hexStr !== undefined) {
        const cp =
          decStr !== undefined ? Number.parseInt(decStr, 10) : Number.parseInt(hexStr!, 16);
        // CommonMark §2.5: code point 0, UTF-16 surrogates, or > U+10FFFF map to U+FFFD
        if (!Number.isFinite(cp) || cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
          return "\uFFFD";
        }
        return String.fromCodePoint(cp);
      }
      if (named !== undefined) {
        return COMMON_HTML_NAMED_ENTITIES[named] ?? match;
      }
      return match;
    },
  );
}

/**
 * Strips inline Markdown syntax (links, emphasis, HTML tags/comments, backslash escapes, code spans)
 * and decodes CommonMark §2.5 HTML entities/numeric character references to produce clean heading
 * plain text while preserving CommonMark autolinks, inline math, generics (`Map<K, V>`),
 * intraword underscores (`snake_case`), and content inside inline code spans.
 * When `definedRefLabels` is supplied, reference-style `[label][ref]` / `![alt][ref]` and shortcut
 * `[label]` / `![alt]` are ONLY stripped when the referenced label is actually defined (preserving
 * code/array indexing like `Array [i][j]`).
 */
export function stripMarkdownHeadingInline(
  text: string,
  definedRefLabels?: ReadonlySet<string>,
): string {
  const spans = findInlineCodeAndMathSpans(text);
  const protectedRendered: string[] = [];
  const protectedRaw: string[] = [];
  const pushProtected = (rendered: string, raw = rendered): string => {
    const idx = protectedRendered.length;
    protectedRendered.push(rendered);
    protectedRaw.push(raw);
    return `\uE000${idx}\uE000`;
  };
  let withProtected = "";
  let cursor = 0;
  for (const span of spans) {
    withProtected += text.slice(cursor, span.start);
    const rawSlice = text.slice(span.start, span.end);
    withProtected += pushProtected(span.kind === "code" ? span.body : rawSlice, rawSlice);
    cursor = span.end;
  }
  withProtected += text.slice(cursor);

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

  let withoutLinks = withProtected
    .replace(HEADING_INLINE_IMAGE_RE, (m, alt: string, off: number, s: string) =>
      isEscapedAt(s, off) ? m : alt,
    )
    .replace(HEADING_INLINE_LINK_RE, (m, label: string, off: number, s: string) =>
      isEscapedAt(s, off) ? m : label,
    )
    .replace(HEADING_REF_IMAGE_RE, stripRefMatch)
    .replace(HEADING_REF_LINK_RE, stripRefMatch)
    .replace(/\[\[([^|[\]]+)\|([^[\]]+)\]\]/g, (m, _t: string, alias: string, off: number, s: string) =>
      isEscapedAt(s, off) ? m : alias,
    )
    .replace(/\[\[([^[\]]+)\]\]/g, (m, target: string, off: number, s: string) =>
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

  withoutLinks = stripGfmStrikethrough(
    stripHeadingHtmlAndPreserveAutolinks(withoutLinks, pushProtected),
  );

  const stripped = decodeCommonMarkEscapesAndEntities(stripCommonMarkEmphasis(withoutLinks));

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
  if (!ht || !dt) return false;
  if (!ht.includes("|") && !dt.includes("|")) return false;
  // Per GFM §4.10 / CommonMark §5.2, `- | -` starts a bullet list interrupting the paragraph, NOT a table
  if (/^-[ \t]+\S/.test(dt)) return false;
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
export function extractMarkdownHeadingsCore(
  markdown: string,
  precomputedDefinedRefLabels?: ReadonlySet<string>,
  options?: { skipFrontmatter?: boolean },
): MarkdownHeadingItem[] {
  const lines = markdown.split(/\r?\n/);
  const headings: MarkdownHeadingItem[] = [];
  const startLine = options?.skipFrontmatter === false ? 0 : findFrontmatterEndLine(lines);
  const definedRefLabels =
    precomputedDefinedRefLabels ?? collectDefinedMarkdownRefLabels(lines, startLine).labels;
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
    if (
      !displayMath.inMath &&
      !htmlComment.inComment &&
      updateFenceState(raw, fence, {
        allowListIndent: indentState.inList,
        listContentIndent: indentState.listContentIndent,
        maxListContentIndent: indentState.maxListContentIndent,
        listIndents: indentState.listIndents,
        indentState,
      })
    ) {
      syncIndentedCodeStateAfterFence(indentState, fence);
      paragraphLines = [];
      paragraphStartLine = -1;
      inGfmTable = false;
      continue;
    }
    if (fence.inFence) continue;
    if (inGfmTable && isGfmTableTerminatorLine(raw)) {
      inGfmTable = false;
    }
    if (advanceHtmlCommentBlockState(raw, htmlComment, indentState)) {
      paragraphLines = [];
      paragraphStartLine = -1;
      inGfmTable = false;
      continue;
    }
    if (
      advanceCommonMarkHtmlBlockState(raw, htmlBlock, indentState, {
        canStartType7:
          paragraphLines.length === 0 &&
          !inGfmTable &&
          !indentState.inQuoteParagraph &&
          !indentState.inParagraph,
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
    if (
      paragraphLines.length > 0 &&
      leadingIndent <= 3 &&
      !isListNestedLine &&
      !indentState.inLazyQuoteParagraph
    ) {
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
      Boolean(indentState.lastLineStartedList) ||
      isBlockBoundaryAt(raw, 0, computeLineBoundaryInfo(raw))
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
      indentState.inParagraph = false;
      indentState.canStartIndentedCode = true;
      continue;
    }

    // Do not buffer list or blockquote lazy continuations as top-level Setext paragraphs
    const isLazyListContinuation =
      indentState.inList &&
      Boolean(indentState.wasInParagraphBeforeLine) &&
      leadingIndent < indentState.maxListContentIndent;
    if (isLazyListContinuation || indentState.inLazyQuoteParagraph) {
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

/**
 * Returns true if `(headerLine, nextLine)` forms a valid top-level GFM table header + delimiter row.
 */
export function isGfmTableStart(headerLine: string, nextLine: string): boolean {
  const ht = headerLine.trim();
  const trimmed = nextLine.trim();
  if (!ht || !trimmed) return false;
  if (!ht.includes("|") && !trimmed.includes("|")) return false;
  if (countLeadingIndentColumns(headerLine) >= 4 || countLeadingIndentColumns(nextLine) >= 4) {
    return false;
  }
  if (isGfmTableTerminatorLine(headerLine)) return false;
  if (!trimmed.includes("-")) return false;
  if (/^-[ \t]+\S/.test(trimmed)) return false;
  const hasPipe = trimmed.includes("|");
  if (!hasPipe) {
    if (/^-+$/.test(trimmed)) return false;
    if (!(ht.startsWith("|") && ht.endsWith("|"))) return false;
    if (!/^:?-{1,}:?$/.test(trimmed)) return false;
  }
  const headerCells = splitGfmTableCellsSimple(ht);
  const sepCells = splitGfmTableCellsSimple(trimmed);
  if (headerCells.length === 0 || sepCells.length !== headerCells.length) return false;
  return sepCells.every((cell) => /^:?-{1,}:?$/.test(cell));
}

/**
 * Returns true if `line` ends an active GFM table block (blank line, 4-space indented code, or any
 * CommonMark/GFM block-interrupting construct: heading, blockquote, list item, HR, fence, HTML, math, footnote def).
 */
export function isGfmTableTerminatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (countLeadingIndentColumns(line) >= 4) return true;
  if (
    /^ {0,3}(?:#{1,6}(?:[ \t]|$)|>|(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)|`{3,}[^`]*$|~{3,}|<!--|\${2,}[^$]*$|\[\^[^\]\s\r\n]+\]:)/.test(
      line,
    )
  ) {
    return true;
  }
  if (/^ {0,3}(?:-[ \t]*){3,}$|^ {0,3}(?:\*[ \t]*){3,}$|^ {0,3}(?:_[ \t]*){3,}$/.test(line)) {
    return true;
  }
  return false;
}
