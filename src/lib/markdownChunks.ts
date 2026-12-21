import {
  advanceCommonMarkHtmlBlockState,
  advanceDisplayMathState,
  advanceHtmlCommentBlockState,
  advanceIndentedCodeState,
  collectDefinedMarkdownRefLabels,
  countLeadingIndentColumns,
  createDisplayMathState,
  createFenceState,
  createHtmlBlockState,
  createHtmlCommentBlockState,
  createIndentedCodeState,
  extractMarkdownHeadingsCore,
  findFrontmatterEndLine,
  markReferenceLinkDefConsumed,
  parseReferenceLinkDefAt,
  syncIndentedCodeStateAfterFence,
  updateFenceState,
  type MarkdownHeadingItem,
} from "./markdownCore";

/** Activate windowed chunked preview when body exceeds either threshold. */
export const LARGE_MD_CHUNK_CHARS = 80_000;
export const LARGE_MD_CHUNK_LINES = 1_200;

/** Target chunk sizing heuristics (lines / chars). */
const CHUNK_HEADING_SPLIT_LINES = 90;
const CHUNK_HEADING_SPLIT_CHARS = 5_500;
const CHUNK_SOFT_SPLIT_LINES = 180;
const CHUNK_SOFT_SPLIT_CHARS = 12_000;
/** Safety ceiling for giant uninterrupted top-level lists (split at next 0-indent item). */
const CHUNK_HARD_SPLIT_LINES = 350;

export interface MarkdownPreviewChunk {
  index: number;
  /** 1-based start line in rawBody */
  startLine: number;
  /** 1-based inclusive end line in rawBody */
  endLine: number;
  /** 0-based line offset added to remark AST positions (= frontmatterLineOffset + startLine - 1) */
  lineOffset: number;
  /** Raw slice of body lines for this chunk */
  text: string;
  /** Estimated rendered height in px before DOM measurement */
  estimatedHeight: number;
  /** Fast-path flags */
  hasWikiLink: boolean;
  hasPotentialMath: boolean;
  hasCodeBlock: boolean;
  hasBracket: boolean;
}

export interface MarkdownPreviewPartition {
  chunks: MarkdownPreviewChunk[];
  /** 1-based full-document line -> globally unique heading slug */
  headingSlugsByLine: Map<number, string>;
  /** Defined reference link labels across the full document */
  definedRefLabels: ReadonlySet<string>;
  /** Trailing reference link definitions block for cross-chunk resolution */
  refDefsBlock: string;
  totalLines: number;
}

/**
 * Fast O(1..N) check without allocating a full line array when below threshold.
 */
export function shouldUseChunkedMarkdownPreview(body: string): boolean {
  if (!body) return false;
  if (body.length >= LARGE_MD_CHUNK_CHARS) return true;
  let lines = 1;
  let idx = -1;
  while ((idx = body.indexOf("\n", idx + 1)) !== -1) {
    lines += 1;
    if (lines >= LARGE_MD_CHUNK_LINES) return true;
  }
  return false;
}

/**
 * Conservative, zero-false-negative math syntax probe:
 * skips fenced code blocks so bash variables like `$KEY`/`$TS` inside code fences
 * do not unnecessarily run remark-math / rehype-katex.
 */
export function hasPotentialMarkdownMath(text: string): boolean {
  if (!text || !text.includes("$")) return false;
  const lines = text.split(/\r?\n/);
  const fence = createFenceState();
  let paragraphDollarCount = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (updateFenceState(line, fence)) {
      paragraphDollarCount = 0;
      continue;
    }
    if (fence.inFence) continue;
    if (line.trim() === "") {
      paragraphDollarCount = 0;
      continue;
    }
    let pos = line.indexOf("$");
    while (pos !== -1) {
      if (pos + 1 < line.length && line[pos + 1] === "$") {
        return true;
      }
      paragraphDollarCount += 1;
      if (paragraphDollarCount >= 2) return true;
      pos = line.indexOf("$", pos + 1);
    }
  }
  return false;
}

function isTopLevelTableDelimiter(headerLine: string, nextLine: string): boolean {
  if (!headerLine.includes("|")) return false;
  const trimmed = nextLine.trim();
  if (!trimmed || !trimmed.includes("-")) return false;
  return /^\|?[\s:]*-{1,}[\s:]*(?:\|[\s:]*-{1,}[\s:]*)*\|?$/.test(trimmed);
}

interface ChunkAccumulator {
  startIdx: number;
  chars: number;
  height: number;
  hasCodeBlock: boolean;
  hasWikiLink: boolean;
  hasBracket: boolean;
  hasPotentialMath: boolean;
  paragraphDollarCount: number;
}

function createChunkAccumulator(startIdx: number): ChunkAccumulator {
  return {
    startIdx,
    chars: 0,
    height: 0,
    hasCodeBlock: false,
    hasWikiLink: false,
    hasBracket: false,
    hasPotentialMath: false,
    paragraphDollarCount: 0,
  };
}

function accumulateLineStats(
  acc: ChunkAccumulator,
  raw: string,
  trimmed: string,
  wasInFence: boolean,
  isInFence: boolean,
  wasFenceToggle: boolean,
): void {
  acc.chars += raw.length + 1;
  if (!acc.hasWikiLink && raw.includes("[[")) acc.hasWikiLink = true;
  if (!acc.hasBracket && raw.includes("[")) acc.hasBracket = true;

  if (wasFenceToggle) {
    acc.hasCodeBlock = true;
    acc.paragraphDollarCount = 0;
    acc.height += !wasInFence && isInFence ? 48 : 16;
    return;
  }
  if (isInFence) {
    acc.hasCodeBlock = true;
    acc.height += 20;
    return;
  }

  if (!trimmed) {
    acc.paragraphDollarCount = 0;
    acc.height += 10;
    return;
  }

  if (!acc.hasPotentialMath && raw.includes("$")) {
    let pos = raw.indexOf("$");
    while (pos !== -1) {
      if (pos + 1 < raw.length && raw[pos + 1] === "$") {
        acc.hasPotentialMath = true;
        break;
      }
      acc.paragraphDollarCount += 1;
      if (acc.paragraphDollarCount >= 2) {
        acc.hasPotentialMath = true;
        break;
      }
      pos = raw.indexOf("$", pos + 1);
    }
  }

  if (/^#{1,6}[ \t]/.test(trimmed)) {
    const lvl = trimmed.indexOf(" ");
    acc.height += lvl === 1 ? 52 : lvl === 2 ? 44 : 36;
  } else if (trimmed.startsWith("|")) {
    acc.height += 32;
  } else {
    const wrappedLines = Math.max(1, Math.ceil(trimmed.length / 70));
    acc.height += wrappedLines * 25;
  }
}

/**
 * Splits a large Markdown body (after frontmatter removal) into CommonMark-safe top-level chunks
 * in a single linear pass, simultaneously estimating height & fast-path syntax flags per chunk.
 * Guarantees cuts never happen inside fenced code blocks, indented code blocks, HTML blocks/comments,
 * display math blocks, GFM tables, lists (except giant >350-line top-level lists), blockquotes,
 * or multi-line footnote/ref definitions.
 */
export function partitionMarkdownForPreview(
  rawBody: string,
  frontmatterLineOffset = 0,
  precomputedHeadings?: readonly MarkdownHeadingItem[],
  precomputedRefLabels?: ReadonlySet<string>,
): MarkdownPreviewPartition {
  const lineEnding = rawBody.includes("\r\n") ? "\r\n" : "\n";
  const lines = rawBody.split(/\r?\n/);
  const totalLines = lines.length;

  const definedRefLabels =
    precomputedRefLabels ??
    collectDefinedMarkdownRefLabels(lines, findFrontmatterEndLine(lines)).labels;

  const allHeadings =
    precomputedHeadings ?? extractMarkdownHeadingsCore(rawBody, definedRefLabels);
  const headingSlugsByLine = new Map<number, string>();
  for (const h of allHeadings) {
    // When precomputedHeadings came from full value (with frontmatter), h.line is already full-doc line;
    // when extracted from rawBody, shift by frontmatterLineOffset.
    const fullDocLine = precomputedHeadings ? h.line : h.line + frontmatterLineOffset;
    if (!headingSlugsByLine.has(fullDocLine)) {
      headingSlugsByLine.set(fullDocLine, h.slug);
    }
  }

  const fence = createFenceState();
  const indentState = createIndentedCodeState();
  const htmlComment = createHtmlCommentBlockState();
  const htmlBlock = createHtmlBlockState();
  const displayMath = createDisplayMathState();
  const refDefLines: string[] = [];

  const chunks: MarkdownPreviewChunk[] = [];
  let acc = createChunkAccumulator(0);
  let inGfmTable = false;
  let inFootnoteDef = false;
  let prevLineWasBlank = true;

  const flushChunk = (endIdxExclusive: number) => {
    if (endIdxExclusive <= acc.startIdx) return;
    chunks.push({
      index: chunks.length,
      startLine: acc.startIdx + 1,
      endLine: endIdxExclusive,
      lineOffset: frontmatterLineOffset + acc.startIdx,
      text: lines.slice(acc.startIdx, endIdxExclusive).join(lineEnding),
      estimatedHeight: Math.max(28, acc.height),
      hasWikiLink: acc.hasWikiLink,
      hasPotentialMath: acc.hasPotentialMath,
      hasCodeBlock: acc.hasCodeBlock,
      hasBracket: acc.hasBracket,
    });
    acc = createChunkAccumulator(endIdxExclusive);
  };

  for (let i = 0; i < totalLines; i += 1) {
    const raw = lines[i];
    const trimmed = raw.trim();
    const linesInChunk = i - acc.startIdx;

    // Split BEFORE a top-level ATX heading when completely outside all block containers
    const isCompletelyTopLevel =
      !fence.inFence &&
      !displayMath.inMath &&
      !htmlComment.inComment &&
      htmlBlock.type === 0 &&
      !indentState.inIndentedCode &&
      !indentState.inList &&
      (indentState.quoteDepth ?? 0) === 0 &&
      !inGfmTable &&
      !inFootnoteDef;

    if (
      linesInChunk > 0 &&
      isCompletelyTopLevel &&
      prevLineWasBlank &&
      /^ {0,3}#{1,6}(?:[ \t]|$)/.test(raw) &&
      (linesInChunk >= CHUNK_HEADING_SPLIT_LINES || acc.chars >= CHUNK_HEADING_SPLIT_CHARS)
    ) {
      flushChunk(i);
    }

    // Track multi-line footnote definitions (`[^id]: ...` followed by blank/indented lines)
    if (isCompletelyTopLevel && /^ {0,3}\[\^[^\]]+\]:/.test(raw)) {
      inFootnoteDef = true;
    } else if (inFootnoteDef) {
      if (trimmed !== "" && countLeadingIndentColumns(raw) < 2 && !/^ {0,3}\[\^[^\]]+\]:/.test(raw)) {
        inFootnoteDef = false;
      }
    }

    if (htmlBlock.type !== 0) {
      accumulateLineStats(acc, raw, trimmed, false, false, false);
      inGfmTable = false;
      prevLineWasBlank = false;
      if (advanceCommonMarkHtmlBlockState(raw, htmlBlock, indentState) !== 0) {
        continue;
      }
      // HTML block just closed on a blank line; fall through to process normally
    } else if (!fence.inFence && !displayMath.inMath && htmlComment.inComment) {
      accumulateLineStats(acc, raw, trimmed, false, false, false);
      if (advanceHtmlCommentBlockState(raw, htmlComment, indentState)) {
        inGfmTable = false;
        prevLineWasBlank = false;
        continue;
      }
    } else if (!fence.inFence && !htmlComment.inComment && displayMath.inMath) {
      accumulateLineStats(acc, raw, trimmed, false, false, false);
      if (advanceDisplayMathState(raw, displayMath, indentState)) {
        inGfmTable = false;
        prevLineWasBlank = false;
        continue;
      }
    } else {
      const wasInFence = fence.inFence;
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
        accumulateLineStats(acc, raw, trimmed, wasInFence, fence.inFence, true);
        syncIndentedCodeStateAfterFence(indentState, fence);
        inGfmTable = false;
        prevLineWasBlank = false;
        continue;
      }
      if (fence.inFence) {
        accumulateLineStats(acc, raw, trimmed, true, true, false);
        prevLineWasBlank = false;
        continue;
      }
      accumulateLineStats(acc, raw, trimmed, false, false, false);
    }

    if (advanceHtmlCommentBlockState(raw, htmlComment, indentState)) {
      inGfmTable = false;
      prevLineWasBlank = false;
      continue;
    }
    if (
      advanceCommonMarkHtmlBlockState(raw, htmlBlock, indentState, {
        canStartType7: !inGfmTable && !indentState.inParagraph && !indentState.inQuoteParagraph,
      }) !== 0
    ) {
      inGfmTable = false;
      prevLineWasBlank = false;
      continue;
    }
    if (advanceDisplayMathState(raw, displayMath, indentState)) {
      inGfmTable = false;
      prevLineWasBlank = false;
      continue;
    }
    if (advanceIndentedCodeState(raw, indentState)) {
      inGfmTable = false;
      prevLineWasBlank = false;
      continue;
    }

    if (!inGfmTable && !inFootnoteDef) {
      const refDef = parseReferenceLinkDefAt(lines, i, indentState);
      if (refDef) {
        for (let d = i; d <= refDef.endIdx; d += 1) {
          refDefLines.push(lines[d]);
          if (d > i) {
            accumulateLineStats(acc, lines[d], lines[d].trim(), false, false, false);
          }
        }
        markReferenceLinkDefConsumed(indentState);
        i = refDef.endIdx;
        prevLineWasBlank = false;
        continue;
      }
    }

    if (!trimmed) {
      inGfmTable = false;
      prevLineWasBlank = true;
      const nextLine = i + 1 < totalLines ? lines[i + 1] : "";
      const nextIndent = nextLine ? countLeadingIndentColumns(nextLine) : 0;
      const nextIsFootnoteCont = inFootnoteDef && nextLine.trim() !== "" && nextIndent >= 2;
      const nextIsListCont = indentState.inList && nextIndent >= indentState.listContentIndent;
      const nextStartsListOrQuote =
        /^ {0,3}(?:[-*+]|\d{1,9}[.)])[ \t]/.test(nextLine) || /^ {0,3}>/.test(nextLine);
      const nextStartsTopLevelList =
        nextIndent === 0 && /^(?:[-*+]|\d{1,9}[.)])[ \t]/.test(nextLine);
      const currentChunkLines = i + 1 - acc.startIdx;

      const safeNormalSplit =
        !nextIsFootnoteCont &&
        !nextIsListCont &&
        !(indentState.inList && nextStartsListOrQuote) &&
        !indentState.inIndentedCode &&
        (indentState.quoteDepth ?? 0) === 0;
      const safeGiantListSplit =
        currentChunkLines >= CHUNK_HARD_SPLIT_LINES &&
        !nextIsFootnoteCont &&
        nextStartsTopLevelList &&
        !indentState.inIndentedCode &&
        (indentState.quoteDepth ?? 0) === 0;

      if (
        i + 1 < totalLines &&
        ((safeNormalSplit &&
          (currentChunkLines >= CHUNK_SOFT_SPLIT_LINES || acc.chars >= CHUNK_SOFT_SPLIT_CHARS)) ||
          safeGiantListSplit)
      ) {
        inFootnoteDef = false;
        flushChunk(i + 1);
      }
      continue;
    }

    prevLineWasBlank = false;

    if (!inGfmTable && i + 1 < totalLines && isTopLevelTableDelimiter(raw, lines[i + 1])) {
      inGfmTable = true;
    }
  }

  flushChunk(totalLines);

  return {
    chunks,
    headingSlugsByLine,
    definedRefLabels,
    refDefsBlock: refDefLines.length > 0 ? refDefLines.join("\n") : "",
    totalLines,
  };
}

/**
 * Binary search chunk index owning a 1-based full-document source line.
 */
export function findChunkIndexForSourceLine(
  chunks: readonly MarkdownPreviewChunk[],
  sourceLine: number,
  frontmatterLineOffset = 0,
): number {
  if (chunks.length === 0) return -1;
  const targetBodyLine = Math.max(1, sourceLine - frontmatterLineOffset);
  let lo = 0;
  let hi = chunks.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const c = chunks[mid];
    if (targetBodyLine < c.startLine) {
      hi = mid - 1;
    } else if (targetBodyLine > c.endLine) {
      lo = mid + 1;
    } else {
      return mid;
    }
  }
  return Math.max(0, Math.min(chunks.length - 1, lo));
}

/**
 * Binary search chunk index covering vertical scroll coordinate `y` using cumulative heights.
 */
export function findChunkIndexAtOffset(cumulativeTops: readonly number[], y: number): number {
  const n = cumulativeTops.length;
  if (n === 0) return 0;
  if (y <= 0) return 0;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cumulativeTops[mid] <= y) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo;
}
