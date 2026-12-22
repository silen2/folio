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
  findInlineCodeSpans,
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
/** Safety ceiling for giant uninterrupted top-level unordered / explicitly-numbered lists. */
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
  /** True when the chunk ends inside an unclosed fence/comment/HTML/math block (never append refDefs). */
  endsInOpenBlock: boolean;
  /** Normalized footnote IDs referenced in this chunk (resolved via global footnoteDefs). */
  referencedFootnotes: string[];
}

export interface MarkdownFootnoteEntry {
  /** Normalized lowercase footnote identifier (matching remark-gfm id normalization). */
  id: string;
  /** Original casing identifier used in `[^rawId]` */
  rawId: string;
  /** Full top-level footnote definition block (`[^rawId]: ...`) */
  definitionText: string;
  /** 1-based full-document source line of first reference (for back-jump from unified footnotes) */
  firstRefLine: number;
}

export interface MarkdownPreviewPartition {
  chunks: MarkdownPreviewChunk[];
  /** 1-based full-document line -> globally unique heading slug */
  headingSlugsByLine: Map<number, string>;
  /** Defined reference link labels across the full document */
  definedRefLabels: ReadonlySet<string>;
  /** Clean top-level normalized reference link definitions block for cross-chunk resolution */
  refDefsBlock: string;
  /** Ordered referenced GFM footnotes across the full document (matching global numbering 1..N) */
  footnotes: MarkdownFootnoteEntry[];
  /** Normalized footnote id -> 1-based global footnote number */
  footnoteNumberById: Map<string, number>;
  /** Normalized footnote id -> first full-document line referencing it */
  footnoteFirstRefLineById: Map<string, number>;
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
 * tracks CommonMark fences, HTML comments, HTML blocks, and indented code blocks
 * so ` ``` ` inside an HTML comment never disables math detection while bash `$VAR`
 * inside real code blocks does not needlessly trigger remark-math / rehype-katex.
 */
export function hasPotentialMarkdownMath(text: string): boolean {
  if (!text || !text.includes("$")) return false;
  const lines = text.split(/\r?\n/);
  const fence = createFenceState();
  const indentState = createIndentedCodeState();
  const htmlComment = createHtmlCommentBlockState();
  const htmlBlock = createHtmlBlockState();
  let paragraphDollarCount = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (htmlBlock.type !== 0) {
      paragraphDollarCount = 0;
      if (advanceCommonMarkHtmlBlockState(line, htmlBlock, indentState) !== 0) continue;
    }
    if (!fence.inFence && htmlComment.inComment) {
      paragraphDollarCount = 0;
      if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) continue;
    }
    if (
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
      paragraphDollarCount = 0;
      continue;
    }
    if (fence.inFence) continue;
    if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) {
      paragraphDollarCount = 0;
      continue;
    }
    if (advanceCommonMarkHtmlBlockState(line, htmlBlock, indentState) !== 0) {
      paragraphDollarCount = 0;
      continue;
    }
    if (advanceIndentedCodeState(line, indentState)) {
      paragraphDollarCount = 0;
      continue;
    }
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

function splitSimplePipeCells(line: string): string[] {
  const trimmed = line.trim();
  const inner = trimmed.replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  const cells: string[] = [];
  let cur = "";
  let escaped = false;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (escaped) {
      cur += ch;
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
  cells.push(cur.trim());
  return cells;
}

function isTopLevelTableDelimiter(headerLine: string, nextLine: string): boolean {
  if (!headerLine.includes("|")) return false;
  const trimmed = nextLine.trim();
  if (!trimmed || !trimmed.includes("-")) return false;
  if (/^-[ \t]+\S/.test(trimmed)) return false;
  const hasPipe = trimmed.includes("|");
  if (!hasPipe) {
    // Reject Setext H2 underline (`A | B\n---`) unless header is a strict outer-piped 1-column table with `:` alignment
    if (/^-+$/.test(trimmed)) return false;
    const ht = headerLine.trim();
    if (!(ht.startsWith("|") && ht.endsWith("|"))) return false;
    if (!/^:?-{1,}:?$/.test(trimmed)) return false;
  }
  const headerCells = splitSimplePipeCells(headerLine);
  const sepCells = splitSimplePipeCells(trimmed);
  if (headerCells.length === 0 || sepCells.length !== headerCells.length) return false;
  return sepCells.every((cell) => /^:?-{1,}:?$/.test(cell));
}

function formatNormalizedRefDef(rawLabel: string, target: string, title?: string): string {
  const safeDest =
    !target || /[\s()<>]/.test(target)
      ? `<${target.replace(/[<>]/g, (c) => encodeURIComponent(c))}>`
      : target;
  if (title) {
    const flatTitle = title.replace(/\r?\n/g, " ");
    return `[${rawLabel}]: ${safeDest} ${flatTitle}`;
  }
  return `[${rawLabel}]: ${safeDest}`;
}

function normalizeFootnoteId(raw: string): string {
  return raw.trim().toLowerCase();
}

const FOOTNOTE_DEF_HEAD_RE = /^ {0,3}\[\^([^\]\s\r\n]+)\]:(?:[ \t]*(.*))?$/;
const FOOTNOTE_REF_RE = /\[\^([^\]\s\r\n]+)\](?!:)/g;

function extractFootnoteRefsFromProseLine(line: string): Array<{ id: string; rawId: string }> {
  if (!line.includes("[^")) return [];
  const codeSpans = findInlineCodeSpans(line);
  const isInsideCode = (pos: number) => codeSpans.some((s) => pos >= s.start && pos < s.end);
  const out: Array<{ id: string; rawId: string }> = [];
  FOOTNOTE_REF_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = FOOTNOTE_REF_RE.exec(line)) !== null) {
    if (m.index > 0 && line[m.index - 1] === "\\") continue;
    if (isInsideCode(m.index)) continue;
    const rawId = m[1];
    const id = normalizeFootnoteId(rawId);
    if (id) out.push({ id, rawId });
  }
  return out;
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
  refHits: Array<{ id: string; rawId: string; fullLine: number }>;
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
    refHits: [],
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
 * in a single linear pass, simultaneously estimating height, syntax flags, normalized reference link
 * definitions, and cross-chunk GFM footnote definitions/order.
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
    precomputedRefLabels ?? collectDefinedMarkdownRefLabels(lines, 0).labels;

  const allHeadings =
    precomputedHeadings ??
    extractMarkdownHeadingsCore(rawBody, definedRefLabels, { skipFrontmatter: false });
  const headingSlugsByLine = new Map<number, string>();
  for (const h of allHeadings) {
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
  const seenRefKeys = new Set<string>();
  const normalizedRefDefLines: string[] = [];

  // Footnote definitions collected across full document (first-definition-wins)
  const footnoteDefs = new Map<string, { rawId: string; lines: string[] }>();
  let activeFootnoteDef: { id: string; rawId: string; lines: string[] } | null = null;
  const finalizeActiveFootnoteDef = () => {
    if (activeFootnoteDef) {
      if (!footnoteDefs.has(activeFootnoteDef.id)) {
        footnoteDefs.set(activeFootnoteDef.id, {
          rawId: activeFootnoteDef.rawId,
          lines: [...activeFootnoteDef.lines],
        });
      }
      activeFootnoteDef = null;
    }
  };

  const rawChunks: Array<{
    chunk: Omit<MarkdownPreviewChunk, "referencedFootnotes">;
    refHits: Array<{ id: string; rawId: string; fullLine: number }>;
  }> = [];
  let acc = createChunkAccumulator(0);
  let inGfmTable = false;
  let prevLineWasBlank = true;

  const flushChunk = (endIdxExclusive: number, endsInOpenBlock: boolean) => {
    if (endIdxExclusive <= acc.startIdx) return;
    rawChunks.push({
      chunk: {
        index: rawChunks.length,
        startLine: acc.startIdx + 1,
        endLine: endIdxExclusive,
        lineOffset: frontmatterLineOffset + acc.startIdx,
        text: lines.slice(acc.startIdx, endIdxExclusive).join(lineEnding),
        estimatedHeight: Math.max(28, acc.height),
        hasWikiLink: acc.hasWikiLink,
        hasPotentialMath: acc.hasPotentialMath,
        hasCodeBlock: acc.hasCodeBlock,
        hasBracket: acc.hasBracket,
        endsInOpenBlock,
      },
      refHits: acc.refHits,
    });
    acc = createChunkAccumulator(endIdxExclusive);
  };

  for (let i = 0; i < totalLines; i += 1) {
    const raw = lines[i];
    const trimmed = raw.trim();
    const linesInChunk = i - acc.startIdx;

    const rawIndent = countLeadingIndentColumns(raw);

    // Close an active footnote definition when a non-blank line terminates it:
    // - After a blank line, GFM footnote continuation requires >= 4 columns of indentation.
    // - Without a blank line, another footnote definition or block-interrupting syntax closes it.
    let justClosedFootnoteDef = false;
    if (activeFootnoteDef && trimmed !== "") {
      const nextFnHead = FOOTNOTE_DEF_HEAD_RE.exec(raw);
      const interruptsFootnote =
        Boolean(nextFnHead) ||
        /^ {0,3}(?:#{1,6}(?:[ \t]|$)|`{3,}|~{3,}|>|(?:[-*+]|\d{1,9}[.)])[ \t]|(?:-[ \t]*){3,}$|(?:\*[ \t]*){3,}$|(?:_[ \t]*){3,}$)/.test(
          raw,
        );
      if (interruptsFootnote || (prevLineWasBlank && rawIndent < 4)) {
        finalizeActiveFootnoteDef();
        justClosedFootnoteDef = true;
      }
    }

    const outermostListIndent =
      indentState.listIndents.length > 0 ? indentState.listIndents[0] : 0;
    const exitsListOnThisLine =
      !indentState.inList ||
      (trimmed !== "" &&
        rawIndent < outermostListIndent &&
        (prevLineWasBlank ||
          justClosedFootnoteDef ||
          /^ {0,3}(?:#{1,6}(?:[ \t]|$)|\[\^[^\]\s\r\n]+\]:)/.test(raw)));
    const exitsIndentedCodeOnThisLine =
      !indentState.inIndentedCode || (trimmed !== "" && rawIndent < 4);

    const isCompletelyTopLevel =
      !fence.inFence &&
      !displayMath.inMath &&
      !htmlComment.inComment &&
      htmlBlock.type === 0 &&
      exitsIndentedCodeOnThisLine &&
      exitsListOnThisLine &&
      (indentState.quoteDepth ?? 0) === 0 &&
      !inGfmTable &&
      !activeFootnoteDef;

    if (
      linesInChunk > 0 &&
      isCompletelyTopLevel &&
      prevLineWasBlank &&
      /^ {0,3}#{1,6}(?:[ \t]|$)/.test(raw) &&
      (linesInChunk >= CHUNK_HEADING_SPLIT_LINES || acc.chars >= CHUNK_HEADING_SPLIT_CHARS)
    ) {
      flushChunk(i, false);
    }

    // Track multi-line footnote definitions (`[^id]: ...` + blank/indented continuation lines)
    if (isCompletelyTopLevel && !activeFootnoteDef) {
      const fnHead = FOOTNOTE_DEF_HEAD_RE.exec(raw);
      if (fnHead) {
        activeFootnoteDef = {
          id: normalizeFootnoteId(fnHead[1]),
          rawId: fnHead[1],
          lines: [raw],
        };
      }
    } else if (activeFootnoteDef) {
      activeFootnoteDef.lines.push(raw);
    }

    let statsAccumulated = false;
    const ensureStats = (wasInFence = false, isInFence = false, wasFenceToggle = false) => {
      if (statsAccumulated) return;
      statsAccumulated = true;
      accumulateLineStats(acc, raw, trimmed, wasInFence, isInFence, wasFenceToggle);
    };

    // Sequential block-state updates (matching extractMarkdownHeadingsCore) so exiting
    // a blockquote/list-nested HTML block, comment, or display math directly onto a fence
    // still runs updateFenceState on that same line.
    if (htmlBlock.type !== 0) {
      inGfmTable = false;
      prevLineWasBlank = false;
      if (advanceCommonMarkHtmlBlockState(raw, htmlBlock, indentState) !== 0) {
        ensureStats();
        continue;
      }
    }
    if (!fence.inFence && !displayMath.inMath && htmlComment.inComment) {
      if (advanceHtmlCommentBlockState(raw, htmlComment, indentState)) {
        ensureStats();
        inGfmTable = false;
        prevLineWasBlank = false;
        continue;
      }
    }
    if (!fence.inFence && !htmlComment.inComment && displayMath.inMath) {
      if (advanceDisplayMathState(raw, displayMath, indentState)) {
        ensureStats();
        inGfmTable = false;
        prevLineWasBlank = false;
        continue;
      }
    }
    if (!displayMath.inMath && !htmlComment.inComment) {
      const wasInFence = fence.inFence;
      if (
        updateFenceState(raw, fence, {
          allowListIndent: indentState.inList,
          listContentIndent: indentState.listContentIndent,
          maxListContentIndent: indentState.maxListContentIndent,
          listIndents: indentState.listIndents,
          indentState,
        })
      ) {
        ensureStats(wasInFence, fence.inFence, true);
        syncIndentedCodeStateAfterFence(indentState, fence);
        inGfmTable = false;
        prevLineWasBlank = false;
        continue;
      }
    }
    if (fence.inFence) {
      ensureStats(true, true, false);
      prevLineWasBlank = false;
      continue;
    }

    ensureStats();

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

    if (!inGfmTable && !activeFootnoteDef) {
      const refDef = parseReferenceLinkDefAt(lines, i, indentState);
      if (refDef) {
        if (!seenRefKeys.has(refDef.key)) {
          seenRefKeys.add(refDef.key);
          normalizedRefDefLines.push(
            formatNormalizedRefDef(refDef.rawLabel ?? refDef.key, refDef.target, refDef.title),
          );
        }
        for (let d = i + 1; d <= refDef.endIdx; d += 1) {
          accumulateLineStats(acc, lines[d], lines[d].trim(), false, false, false);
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
      // Only consider splitting on the LAST blank line before a non-blank line so
      // multiple blank lines inside a list item or footnote definition never split mid-container.
      const nextLine = i + 1 < totalLines ? lines[i + 1] : "";
      if (!nextLine || nextLine.trim() === "") {
        continue;
      }

      const nextIndent = countLeadingIndentColumns(nextLine);
      const nextIsFootnoteCont = Boolean(activeFootnoteDef) && nextIndent >= 4;
      const nextIsListCont = indentState.inList && nextIndent >= indentState.listContentIndent;
      const nextStartsListOrQuote =
        /^ {0,3}(?:[-*+]|\d{1,9}[.)])[ \t]/.test(nextLine) || /^ {0,3}>/.test(nextLine);
      const nextStartsTopLevelUnordered = nextIndent === 0 && /^[-*+][ \t]/.test(nextLine);
      const nextOrderedMatch = nextIndent === 0 ? /^(\d{1,9})[.)][ \t]/.exec(nextLine) : null;
      // Never split auto-numbered `1.`/`1)` loose lists (would reset <ol> counter back to 1)
      const nextStartsExplicitOrderedGt1 =
        Boolean(nextOrderedMatch) && Number.parseInt(nextOrderedMatch![1], 10) > 1;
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
        (nextStartsTopLevelUnordered || nextStartsExplicitOrderedGt1) &&
        !indentState.inIndentedCode &&
        (indentState.quoteDepth ?? 0) === 0;

      if (
        (safeNormalSplit &&
          (currentChunkLines >= CHUNK_SOFT_SPLIT_LINES || acc.chars >= CHUNK_SOFT_SPLIT_CHARS)) ||
        safeGiantListSplit
      ) {
        finalizeActiveFootnoteDef();
        flushChunk(i + 1, false);
      }
      continue;
    }

    prevLineWasBlank = false;

    // Collect GFM footnote references (`[^id]`) outside code/comments/definitions
    if (!activeFootnoteDef && raw.includes("[^")) {
      const hits = extractFootnoteRefsFromProseLine(raw);
      for (const hit of hits) {
        acc.refHits.push({ ...hit, fullLine: frontmatterLineOffset + i + 1 });
      }
    }

    if (!inGfmTable && i + 1 < totalLines && isTopLevelTableDelimiter(raw, lines[i + 1])) {
      inGfmTable = true;
    }
  }

  finalizeActiveFootnoteDef();
  const finalEndsInOpenBlock =
    fence.inFence || htmlComment.inComment || displayMath.inMath || htmlBlock.type !== 0;
  flushChunk(totalLines, finalEndsInOpenBlock);

  // Build global footnote ordering & per-chunk referenced footnote list
  const footnoteOrder: string[] = [];
  const footnoteNumberById = new Map<string, number>();
  const footnoteFirstRefLineById = new Map<string, number>();

  const chunks: MarkdownPreviewChunk[] = rawChunks.map(({ chunk, refHits }) => {
    const chunkRefIds: string[] = [];
    const seenInChunk = new Set<string>();
    for (const hit of refHits) {
      if (!footnoteDefs.has(hit.id)) continue;
      if (!footnoteNumberById.has(hit.id)) {
        footnoteOrder.push(hit.id);
        footnoteNumberById.set(hit.id, footnoteOrder.length);
        footnoteFirstRefLineById.set(hit.id, hit.fullLine);
      }
      if (!seenInChunk.has(hit.id)) {
        seenInChunk.add(hit.id);
        chunkRefIds.push(hit.id);
      }
    }
    return {
      ...chunk,
      referencedFootnotes: chunkRefIds,
    };
  });

  // Also check footnotes referenced inside other footnote definitions (transitive GFM footnotes)
  for (let idx = 0; idx < footnoteOrder.length; idx += 1) {
    const def = footnoteDefs.get(footnoteOrder[idx]);
    if (!def) continue;
    for (let li = 0; li < def.lines.length; li += 1) {
      const scanLine = li === 0 ? def.lines[li].replace(FOOTNOTE_DEF_HEAD_RE, "$2") : def.lines[li];
      for (const hit of extractFootnoteRefsFromProseLine(scanLine)) {
        if (!footnoteDefs.has(hit.id)) continue;
        if (!footnoteNumberById.has(hit.id)) {
          footnoteOrder.push(hit.id);
          footnoteNumberById.set(hit.id, footnoteOrder.length);
          footnoteFirstRefLineById.set(hit.id, footnoteFirstRefLineById.get(footnoteOrder[idx]) ?? 1);
        }
      }
    }
  }

  const footnotes: MarkdownFootnoteEntry[] = footnoteOrder.map((id) => {
    const def = footnoteDefs.get(id)!;
    // Trim trailing blank lines from definition block
    const trimmedLines = [...def.lines];
    while (trimmedLines.length > 1 && trimmedLines[trimmedLines.length - 1].trim() === "") {
      trimmedLines.pop();
    }
    return {
      id,
      rawId: def.rawId,
      definitionText: trimmedLines.join("\n"),
      firstRefLine: footnoteFirstRefLineById.get(id) ?? 1,
    };
  });

  return {
    chunks,
    headingSlugsByLine,
    definedRefLabels,
    refDefsBlock: normalizedRefDefLines.length > 0 ? normalizedRefDefLines.join("\n") : "",
    footnotes,
    footnoteNumberById,
    footnoteFirstRefLineById,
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
