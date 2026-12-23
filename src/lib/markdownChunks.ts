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
  createMultilineInlineState,
  extractMarkdownHeadingsCore,
  getActiveBqIndentedCodeState,
  isCommonMarkHtmlBlockInterrupt,
  isEscapedAt,
  isGfmTableStart,
  isGfmTableTerminatorLine,
  isInlineCommentBlockInterrupt,
  markReferenceLinkDefConsumed,
  matchListMarkerAt,
  parseCommonMarkHtmlTagAt,
  parseReferenceLinkDefAt,
  partitionLineForMultilineInline,
  resetIndentedCodeStateAfterBlock,
  resetMultilineInlineState,
  stripBlockquotePrefixes,
  syncIndentedCodeStateAfterFence,
  updateFenceState,
  type IndentedCodeState,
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
  /** True when the chunk ends inside an unclosed fence/comment/HTML/math block. */
  endsInOpenBlock: boolean;
  /** Closing delimiter sequence to safely terminate an unclosed block before appending refDefs/footnotes. */
  openBlockCloser?: string;
  /** Normalized footnote IDs referenced in this chunk (resolved via global footnoteDefs). */
  referencedFootnotes: string[];
  /** Number of body references to each footnote ID that occurred in earlier chunks (for unique fnref IDs). */
  footnotePriorRefCounts: Record<string, number>;
}

export interface MarkdownFootnoteEntry {
  /** Normalized lowercase footnote identifier (matching remark-gfm id normalization). */
  id: string;
  /** Original casing identifier used in `[^rawId]` */
  rawId: string;
  /** Full top-level footnote definition block (`[^rawId]: ...`) */
  definitionText: string;
  /** 1-based full-document start line of the footnote definition */
  startLine: number;
  /** 1-based full-document source line of first reference (for back-jump from unified footnotes) */
  firstRefLine: number;
  /** 1-based full-document source lines for every body reference occurrence */
  refLines: number[];
  /** Count of references in body chunks (0 if referenced only transitively inside other footnotes) */
  bodyRefCount: number;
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
  /** Normalized footnote id -> 1-based full-document lines for each body reference occurrence */
  footnoteRefLinesById: Map<string, number[]>;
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

function formatNormalizedRefDef(rawLabel: string, target: string, title?: string): string {
  const safeDest =
    !target || /[\s()<>\\]/.test(target)
      ? `<${target.replace(/\\/g, "\\\\").replace(/[<>]/g, "\\$&")}>`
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

const FOOTNOTE_DEF_HEAD_RE = /^ {0,3}\[\^([^\[\]\s\r\n]+)\]:(?:[ \t]*(.*))?$/;

/**
 * Single-pass CommonMark/GFM/remark-math inline scanner that extracts `[^id]` footnote references
 * while strictly respecting token precedence across backslash escapes, inline code spans, inline
 * HTML comments, raw HTML tags/attributes, GFM autolink literals, inline link destinations, and
 * exact-delimiter inline math.
 */
function extractFootnoteRefsFromProseLine(
  line: string,
  allowLeadingDefLike = false,
  bracketState?: { openCount: number },
): Array<{ id: string; rawId: string }> {
  const hasFootnoteMarker = line.includes("[^");
  if (!hasFootnoteMarker && !bracketState) return [];
  if (!hasFootnoteMarker && !line.includes("[") && !(bracketState && bracketState.openCount > 0 && line.includes("]("))) {
    return [];
  }
  const out: Array<{ id: string; rawId: string }> = [];
  const len = line.length;
  let i = 0;
  let openBrackets = bracketState?.openCount ?? 0;
  let noCloseParenRunEnd = -1;
  let noAngleCloseAfter = -1;

  while (i < len) {
    const ch = line[i];

    // 1. Backslash escape
    if (ch === "\\") {
      i += 2;
      continue;
    }

    // 2. Inline code span (`...` / ``...`` with matching run length)
    if (ch === "`") {
      let run = 1;
      while (i + run < len && line[i + run] === "`") run += 1;
      let j = i + run;
      let closed = -1;
      while (j < len) {
        if (line[j] === "`") {
          let closeRun = 1;
          while (j + closeRun < len && line[j + closeRun] === "`") closeRun += 1;
          if (closeRun === run) {
            closed = j + closeRun;
            break;
          }
          j += closeRun;
          continue;
        }
        j += 1;
      }
      i = closed >= 0 ? closed : i + run;
      continue;
    }

    // 3. Inline HTML comment (`<!-- ... -->`), raw HTML tag (`<span title="[^2]">`), or URI/email autolink (`<https://.../[^1]>`)
    if (ch === "<") {
      if (line.startsWith("<!--", i)) {
        if (line.startsWith("<!-->", i)) {
          i += 5;
          continue;
        }
        if (line.startsWith("<!--->", i)) {
          i += 6;
          continue;
        }
        const closeComment = line.indexOf("-->", i + 4);
        if (closeComment >= 0) {
          i = closeComment + 3;
          continue;
        }
      }
      const tag = parseCommonMarkHtmlTagAt(line, i, { allowNewlines: false });
      if (tag) {
        i = tag.end;
        continue;
      }
      const restAngle = line.slice(i);
      const autolink =
        /^<[A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*>/.exec(restAngle) ??
        /^<[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*>/.exec(restAngle);
      if (autolink) {
        i += autolink[0].length;
        continue;
      }
      i += 1;
      continue;
    }

    // 4. Inline math (`$...$` / `$$...$$` requiring exact matching delimiter run length)
    if (ch === "$") {
      let run = 1;
      while (i + run < len && line[i + run] === "$") run += 1;
      let j = i + run;
      let closed = -1;
      while (j < len) {
        if (line[j] === "\\") {
          j += 2;
          continue;
        }
        if (line[j] === "$") {
          let closeRun = 1;
          while (j + closeRun < len && line[j + closeRun] === "$") closeRun += 1;
          if (closeRun === run) {
            closed = j + closeRun;
            break;
          }
          j += closeRun;
          continue;
        }
        j += 1;
      }
      i = closed >= 0 ? closed : i + run;
      continue;
    }

    // 4b. GFM §6.5 bare autolink literals (`https://...`, `http://...`, `www....`)
    if (
      (ch === "h" || ch === "H" || ch === "w" || ch === "W") &&
      (i === 0 || /[\s(*_~[]/.test(line[i - 1]))
    ) {
      const bareUrl = /^(?:https?:\/\/|www\.)[^\s<]+/i.exec(line.slice(i));
      if (bareUrl) {
        let urlStr = bareUrl[0];
        // Strip GFM trailing punctuation (`?!.,:*_~`) and unbalanced trailing `)`
        while (urlStr.length > 0) {
          const last = urlStr[urlStr.length - 1];
          if ("?!.,:*_~".includes(last)) {
            urlStr = urlStr.slice(0, -1);
          } else if (last === ")") {
            let opens = 0;
            let closes = 0;
            for (let u = 0; u < urlStr.length; u += 1) {
              if (urlStr[u] === "(") opens += 1;
              else if (urlStr[u] === ")") closes += 1;
            }
            if (closes > opens) {
              urlStr = urlStr.slice(0, -1);
            } else {
              break;
            }
          } else {
            break;
          }
        }
        if (urlStr.length > 0) {
          i += urlStr.length;
          continue;
        }
      }
    }

    // 5. CommonMark inline link/image destination `](dest "title")` — only when a preceding `[` opened a label
    if (
      ch === "]" &&
      i + 1 < len &&
      line[i + 1] === "(" &&
      openBrackets > 0 &&
      i >= noCloseParenRunEnd
    ) {
      let j = i + 2;
      while (j < len && (line[j] === " " || line[j] === "\t")) j += 1;
      const tryScanOptionalTitleAndClose = (pos: number, hadWsBeforeTitle: boolean): number => {
        let p = pos;
        while (p < len && (line[p] === " " || line[p] === "\t")) p += 1;
        if (p < len && line[p] === ")") return p + 1;
        if (!hadWsBeforeTitle || p >= len) return -1;
        const delim = line[p];
        if (delim !== '"' && delim !== "'" && delim !== "(") return -1;
        const closeDelim = delim === "(" ? ")" : delim;
        p += 1;
        while (p < len && line[p] !== closeDelim) {
          if (line[p] === "\\") p += 2;
          else if (delim === "(" && line[p] === "(") return -1;
          else p += 1;
        }
        if (p >= len || line[p] !== closeDelim) return -1;
        p += 1;
        while (p < len && (line[p] === " " || line[p] === "\t")) p += 1;
        return p < len && line[p] === ")" ? p + 1 : -1;
      };

      if (j < len && line[j] === "<" && (noAngleCloseAfter < 0 || j < noAngleCloseAfter)) {
        let k = j + 1;
        let angleValid = true;
        while (k < len && line[k] !== ">") {
          if (line[k] === "\\") k += 2;
          else if (line[k] === "<") {
            angleValid = false;
            break;
          } else k += 1;
        }
        if (angleValid && k < len && line[k] === ">") {
          const afterAngle = k + 1;
          const hasWs = afterAngle < len && (line[afterAngle] === " " || line[afterAngle] === "\t");
          const endPos = tryScanOptionalTitleAndClose(afterAngle, hasWs);
          if (endPos > 0) {
            openBrackets = Math.max(0, openBrackets - 1);
            i = endPos;
            continue;
          }
        } else if (k >= len) {
          noAngleCloseAfter = j;
        }
      } else if (j < len) {
        // Bare CommonMark destination: cannot contain unescaped whitespace; quotes inside URLs (e.g. Newton's_law) are literal
        let depth = 1;
        let sawClose = false;
        let sawAnyCloseParen = false;
        while (j < len && depth > 0) {
          const c = line[j];
          if (c === "\\") {
            j += 2;
            continue;
          }
          if (c === " " || c === "\t") break;
          if (c === "(") {
            depth += 1;
          } else if (c === ")") {
            sawAnyCloseParen = true;
            depth -= 1;
            if (depth === 0) {
              sawClose = true;
              j += 1;
              break;
            }
          }
          j += 1;
        }
        if (sawClose) {
          openBrackets = Math.max(0, openBrackets - 1);
          i = j;
          continue;
        }
        if (depth === 1 && j < len && (line[j] === " " || line[j] === "\t")) {
          const endPos = tryScanOptionalTitleAndClose(j, true);
          if (endPos > 0) {
            openBrackets = Math.max(0, openBrackets - 1);
            i = endPos;
            continue;
          }
        } else if (!sawAnyCloseParen) {
          // Contiguous non-whitespace run with zero `)` — no inner `](` before `j` can close either
          noCloseParenRunEnd = j;
        }
      }
      openBrackets = Math.max(0, openBrackets - 1);
      i += 1;
      continue;
    }

    if (ch === "]") {
      openBrackets = Math.max(0, openBrackets - 1);
      i += 1;
      continue;
    }

    // 6. GFM Footnote reference `[^id]` (nested `[` is disallowed inside footnote identifiers)
    if (ch === "[" && i + 1 < len && line[i + 1] === "^") {
      let j = i + 2;
      while (
        j < len &&
        line[j] !== "]" &&
        line[j] !== "[" &&
        line[j] !== " " &&
        line[j] !== "\t" &&
        line[j] !== "\r" &&
        line[j] !== "\n"
      ) {
        j += 1;
      }
      if (j > i + 2 && j < len && line[j] === "]") {
        const isLeadingDefHead =
          !allowLeadingDefLike &&
          line[j + 1] === ":" &&
          /^(?:[ \t>]|(?:[-*+]|\d{1,9}[.)])[ \t])*$/.test(line.slice(0, i));
        if (!isLeadingDefHead) {
          const rawId = line.slice(i + 2, j);
          const id = normalizeFootnoteId(rawId);
          if (id) out.push({ id, rawId });
        }
        i = j + 1;
        continue;
      }
    }

    if (ch === "[") {
      openBrackets += 1;
    }

    i += 1;
  }

  if (bracketState) {
    bracketState.openCount = openBrackets;
  }
  return out;
}

type FootnoteContainerStep = { kind: "quote" } | { kind: "indent"; cols: number };

function stripIndentColsWithVirtual(
  line: string,
  targetCols: number,
  startCol = 0,
): { matched: boolean; rest: string } {
  let cols = startCol;
  let idx = 0;
  const targetAbs = startCol + targetCols;
  while (idx < line.length && cols < targetAbs) {
    const ch = line[idx];
    if (ch === " ") {
      cols += 1;
    } else if (ch === "\t") {
      cols += 4 - (cols % 4);
    } else {
      break;
    }
    idx += 1;
  }
  if (cols < targetAbs) {
    return { matched: false, rest: line };
  }
  let extraSpaces = cols - targetAbs;
  // Expand any immediately following leading whitespace from the true raw column `cols`
  // so tab stops (e.g. `  \t` after `- `) keep their exact CommonMark column width.
  while (idx < line.length) {
    const ch = line[idx];
    if (ch === " ") {
      extraSpaces += 1;
      cols += 1;
      idx += 1;
    } else if (ch === "\t") {
      const tabW = 4 - (cols % 4);
      extraSpaces += tabW;
      cols += tabW;
      idx += 1;
    } else {
      break;
    }
  }
  return {
    matched: true,
    rest: (extraSpaces > 0 ? " ".repeat(extraSpaces) : "") + line.slice(idx),
  };
}

function peelContainerPrefixForFootnote(
  raw: string,
  indentState: IndentedCodeState,
): { rest: string; steps: FootnoteContainerStep[] } {
  let cur = raw;
  const steps: FootnoteContainerStep[] = [];
  let colBase = 0;
  let bqBaseIndent = 0;
  let bqDepthPeeled = 0;
  let inActiveParagraph = Boolean(indentState.inParagraph);
  let consumedExistingListIndent = false;

  for (let guard = 0; guard < 16; guard += 1) {
    const activeContainerState =
      bqDepthPeeled === 0
        ? indentState
        : getActiveBqIndentedCodeState(indentState, bqBaseIndent, bqDepthPeeled);

    // 1. If already inside an active list (at root OR inside a blockquote), allow list continuation indent
    if (
      !consumedExistingListIndent &&
      activeContainerState?.inList &&
      activeContainerState.listIndents.length > 0
    ) {
      const leadCols = countLeadingIndentColumns(cur);
      let matchedIndent = 0;
      for (let idx = activeContainerState.listIndents.length - 1; idx >= 0; idx -= 1) {
        const li = activeContainerState.listIndents[idx];
        if (leadCols >= li && leadCols < li + 4) {
          matchedIndent = li;
          break;
        }
      }
      if (matchedIndent > 0) {
        const stripped = stripIndentColsWithVirtual(cur, matchedIndent, colBase);
        if (stripped.matched) {
          consumedExistingListIndent = true;
          steps.push({ kind: "indent", cols: matchedIndent });
          cur = stripped.rest;
          colBase += matchedIndent;
          if (FOOTNOTE_DEF_HEAD_RE.test(cur)) break;
          continue;
        }
      }
    }

    if (FOOTNOTE_DEF_HEAD_RE.test(cur)) break;

    // 2. Blockquote prefix `>`
    if (/^ {0,3}>/.test(cur)) {
      const bq = stripBlockquotePrefixes(cur, 1, colBase);
      if (bq.depth === 1) {
        steps.push({ kind: "quote" });
        if (bqDepthPeeled === 0) bqBaseIndent = colBase;
        cur = bq.rest;
        colBase = 0;
        bqDepthPeeled += 1;
        consumedExistingListIndent = false;
        const innerBq = getActiveBqIndentedCodeState(indentState, bqBaseIndent, bqDepthPeeled);
        inActiveParagraph = Boolean(innerBq?.inParagraph);
        continue;
      }
    }

    // 3. List marker (`- `, `* `, `+ `, `1. `) respecting CommonMark §5.2 paragraph interruption rules
    const lm = matchListMarkerAt(cur, 0, colBase);
    if (lm) {
      const canInterrupt = !lm.isEmpty && (!lm.isOrdered || lm.marker === "1." || lm.marker === "1)");
      if (inActiveParagraph && !canInterrupt) {
        break;
      }
      const stepCols = lm.contentCols - colBase;
      const wsLeftover = lm.nextCol - lm.contentCols;
      const tail = (wsLeftover > 0 ? " ".repeat(wsLeftover) : "") + cur.slice(lm.wsEndPos);
      steps.push({ kind: "indent", cols: Math.max(1, stepCols) });
      cur = tail;
      colBase += Math.max(1, stepCols);
      consumedExistingListIndent = false;
      inActiveParagraph = false;
      if (FOOTNOTE_DEF_HEAD_RE.test(cur)) break;
      continue;
    }

    break;
  }

  return { rest: cur, steps };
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
  const multilineInline = createMultilineInlineState();
  const seenRefKeys = new Set<string>();
  const normalizedRefDefLines: string[] = [];

  const collectRefDefsFromFootnoteLines = (fnRawLines: string[]) => {
    const fnBodyLines = fnRawLines.map((ln, idx) =>
      idx === 0 ? ln.replace(FOOTNOTE_DEF_HEAD_RE, "$2") : stripIndentColsWithVirtual(ln, 4).rest,
    );
    const fnFence = createFenceState();
    const fnIndent = createIndentedCodeState();
    const fnComment = createHtmlCommentBlockState();
    const fnHtml = createHtmlBlockState();
    const fnMath = createDisplayMathState();
    for (let fi = 0; fi < fnBodyLines.length; fi += 1) {
      const fln = fnBodyLines[fi];
      if (fnHtml.type !== 0 && advanceCommonMarkHtmlBlockState(fln, fnHtml, fnIndent) !== 0) continue;
      if (!fnFence.inFence && !fnMath.inMath && fnComment.inComment && advanceHtmlCommentBlockState(fln, fnComment, fnIndent)) continue;
      if (!fnFence.inFence && !fnComment.inComment && fnMath.inMath && advanceDisplayMathState(fln, fnMath, fnIndent)) continue;
      if (
        !fnMath.inMath &&
        !fnComment.inComment &&
        updateFenceState(fln, fnFence, {
          allowListIndent: fnIndent.inList,
          listContentIndent: fnIndent.listContentIndent,
          maxListContentIndent: fnIndent.maxListContentIndent,
          listIndents: fnIndent.listIndents,
          indentState: fnIndent,
        })
      ) {
        syncIndentedCodeStateAfterFence(fnIndent, fnFence);
        continue;
      }
      if (fnFence.inFence) continue;
      if (advanceHtmlCommentBlockState(fln, fnComment, fnIndent)) continue;
      if (advanceCommonMarkHtmlBlockState(fln, fnHtml, fnIndent) !== 0) continue;
      if (advanceDisplayMathState(fln, fnMath, fnIndent)) continue;
      if (advanceIndentedCodeState(fln, fnIndent)) continue;
      if (fln.includes("]:")) {
        const refDef = parseReferenceLinkDefAt(fnBodyLines, fi, fnIndent);
        if (refDef) {
          if (!seenRefKeys.has(refDef.key)) {
            seenRefKeys.add(refDef.key);
            normalizedRefDefLines.push(
              formatNormalizedRefDef(refDef.rawLabel ?? refDef.key, refDef.target, refDef.title),
            );
          }
          markReferenceLinkDefConsumed(fnIndent);
          fi = refDef.endIdx;
        }
      }
    }
  };

  const isFnNonParagraphLine = (bodyText: string): boolean => {
    const t = bodyText.trim();
    if (!t) return true;
    return (
      /^ {0,3}(?:#{1,6}(?:[ \t]|$)|`{3,}[^`]*$|~{3,}|<!--|\${2,}[^$]*$|(?:-[ \t]*){3,}$|(?:\*[ \t]*){3,}$|(?:_[ \t]*){3,}$)/.test(
        bodyText,
      ) || isCommonMarkHtmlBlockInterrupt(bodyText)
    );
  };

  // Footnote definitions collected across full document (first-definition-wins)
  const footnoteDefs = new Map<string, { rawId: string; startLine: number; lines: string[] }>();
  let activeFootnoteDef: {
    id: string;
    rawId: string;
    startLine: number;
    steps: FootnoteContainerStep[];
    prevBlankInContainer: boolean;
    canLazyContinue: boolean;
    inGfmTable: boolean;
    fnFence: ReturnType<typeof createFenceState>;
    fnIndent: ReturnType<typeof createIndentedCodeState>;
    fnComment: ReturnType<typeof createHtmlCommentBlockState>;
    fnHtml: ReturnType<typeof createHtmlBlockState>;
    fnMath: ReturnType<typeof createDisplayMathState>;
    lines: string[];
  } | null = null;
  const peelLineForFootnoteSteps = (
    rawLine: string,
    steps: FootnoteContainerStep[],
    requireIndented4: boolean,
  ): string | null => {
    let cur = rawLine;
    for (const step of steps) {
      if (step.kind === "quote") {
        const bq = stripBlockquotePrefixes(cur, 1, 0);
        if (bq.depth < 1) return null;
        cur = bq.rest;
      } else {
        if (cur.trim() === "") return "";
        const stripped = stripIndentColsWithVirtual(cur, step.cols);
        if (!stripped.matched) return null;
        cur = stripped.rest;
      }
    }
    if (requireIndented4) {
      if (countLeadingIndentColumns(cur) < 4) return null;
      return stripIndentColsWithVirtual(cur, 4).rest;
    }
    return cur;
  };
  const createActiveFootnote = (
    id: string,
    rawId: string,
    startLine: number,
    steps: FootnoteContainerStep[],
    firstLine: string,
    lineIdx: number,
  ) => {
    const headRest = firstLine.replace(FOOTNOTE_DEF_HEAD_RE, "$2");
    const fnFence = createFenceState();
    const fnIndent = createIndentedCodeState();
    const fnComment = createHtmlCommentBlockState();
    const fnHtml = createHtmlBlockState();
    const fnMath = createDisplayMathState();
    let canLazyContinue = false;
    let fnInGfmTable = false;
    if (headRest.trim() !== "") {
      const openedFence = updateFenceState(headRest, fnFence, { indentState: fnIndent });
      if (openedFence) {
        syncIndentedCodeStateAfterFence(fnIndent, fnFence);
      } else if (
        !advanceHtmlCommentBlockState(headRest, fnComment, fnIndent) &&
        advanceCommonMarkHtmlBlockState(headRest, fnHtml, fnIndent) === 0 &&
        !advanceDisplayMathState(headRest, fnMath, fnIndent) &&
        !advanceIndentedCodeState(headRest, fnIndent)
      ) {
        const nextInner =
          lineIdx + 1 < totalLines
            ? peelLineForFootnoteSteps(lines[lineIdx + 1], steps, true)
            : null;
        if (nextInner !== null && isGfmTableStart(headRest, nextInner)) {
          fnInGfmTable = true;
          canLazyContinue = false;
          fnIndent.inParagraph = false;
          fnIndent.canStartIndentedCode = true;
        } else {
          canLazyContinue = !isFnNonParagraphLine(headRest);
        }
      }
    }
    return {
      id,
      rawId,
      startLine,
      steps,
      prevBlankInContainer: false,
      canLazyContinue,
      inGfmTable: fnInGfmTable,
      fnFence,
      fnIndent,
      fnComment,
      fnHtml,
      fnMath,
      lines: [firstLine],
    };
  };
  const finalizeActiveFootnoteDef = () => {
    if (activeFootnoteDef) {
      // Collect ref defs in exact document order so first-definition-wins holds across footnote & body defs
      collectRefDefsFromFootnoteLines(activeFootnoteDef.lines);
      if (!footnoteDefs.has(activeFootnoteDef.id)) {
        footnoteDefs.set(activeFootnoteDef.id, {
          rawId: activeFootnoteDef.rawId,
          startLine: activeFootnoteDef.startLine,
          lines: [...activeFootnoteDef.lines],
        });
      }
      activeFootnoteDef = null;
    }
  };

  const rawChunks: Array<{
    chunk: Omit<MarkdownPreviewChunk, "referencedFootnotes" | "footnotePriorRefCounts">;
    refHits: Array<{ id: string; rawId: string; fullLine: number }>;
  }> = [];
  let acc = createChunkAccumulator(0);
  let inGfmTable = false;
  let prevLineWasBlank = true;
  const paraBracketState = { openCount: 0 };

  const flushChunk = (endIdxExclusive: number, endsInOpenBlock: boolean, openBlockCloser?: string) => {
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
        ...(openBlockCloser ? { openBlockCloser } : {}),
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

    // Reset inGfmTable on any GFM block-interrupting line (heading, blockquote, list, HR, footnote def)
    if (inGfmTable && isGfmTableTerminatorLine(raw)) {
      inGfmTable = false;
      indentState.inParagraph = false;
      indentState.canStartIndentedCode = true;
    }

    // Close an active footnote definition when a non-blank line terminates it:
    // - Inside containers (`>` / list), blank lines inside the container (e.g. bare `>`) set prevBlankInContainer.
    // - Indented >= 4 columns inside the footnote continues the footnote even for math/HTML/comments/lists/code.
    // - At < 4 columns, a blank line or any block-interrupting syntax closes it.
    let justClosedFootnoteDef = false;
    let peeledContLine = raw;
    if (activeFootnoteDef) {
      let curCont = raw;
      let containerBroken = false;
      let lazyFromQuote = false;
      for (const step of activeFootnoteDef.steps) {
        if (step.kind === "quote") {
          const bq = stripBlockquotePrefixes(curCont, 1, 0);
          if (bq.depth < 1) {
            const nextRawLine = i + 1 < totalLines ? lines[i + 1] : undefined;
            // CommonMark blockquote lazy continuation: an un-prefixed plain paragraph line continues
            // an open blockquote-nested footnote paragraph (e.g. `> [^1]: Note\nLazy col0 [^2]`).
            if (
              activeFootnoteDef.canLazyContinue &&
              !activeFootnoteDef.prevBlankInContainer &&
              curCont.trim() !== "" &&
              !FOOTNOTE_DEF_HEAD_RE.test(curCont) &&
              !isInlineCommentBlockInterrupt(curCont, nextRawLine)
            ) {
              lazyFromQuote = true;
              break;
            }
            containerBroken = true;
            break;
          }
          curCont = bq.rest;
        } else {
          if (curCont.trim() === "") {
            curCont = "";
            continue;
          }
          const stripped = stripIndentColsWithVirtual(curCont, step.cols);
          if (stripped.matched) {
            curCont = stripped.rest;
          } else if (activeFootnoteDef.prevBlankInContainer) {
            containerBroken = true;
            break;
          }
        }
      }
      if (containerBroken) {
        finalizeActiveFootnoteDef();
        justClosedFootnoteDef = true;
      } else {
        peeledContLine = curCont;
        if (peeledContLine.trim() === "") {
          activeFootnoteDef.prevBlankInContainer = true;
          activeFootnoteDef.canLazyContinue = false;
          activeFootnoteDef.inGfmTable = false;
          const fn = activeFootnoteDef;
          if (fn.fnHtml.type !== 0) advanceCommonMarkHtmlBlockState("", fn.fnHtml, fn.fnIndent);
          if (!fn.fnFence.inFence) advanceIndentedCodeState("", fn.fnIndent);
        } else if (lazyFromQuote) {
          activeFootnoteDef.prevBlankInContainer = false;
        } else {
          const contIndent = countLeadingIndentColumns(peeledContLine);
          const insideIndentedCont = contIndent >= 4;
          const nextFnHead = !insideIndentedCont ? FOOTNOTE_DEF_HEAD_RE.exec(peeledContLine) : null;
          const interruptsFootnote =
            !insideIndentedCont &&
            (Boolean(nextFnHead) ||
              /^ {0,3}(?:#{1,6}(?:[ \t]|$)|`{3,}[^`]*$|~{3,}|>|<!--|\${2,}[^$]*$|(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)|(?:-[ \t]*){3,}$|(?:\*[ \t]*){3,}$|(?:_[ \t]*){3,}$)/.test(
                peeledContLine,
              ) ||
              isCommonMarkHtmlBlockInterrupt(peeledContLine));
          if (
            interruptsFootnote ||
            (!insideIndentedCont && (activeFootnoteDef.prevBlankInContainer || !activeFootnoteDef.canLazyContinue))
          ) {
            finalizeActiveFootnoteDef();
            justClosedFootnoteDef = true;
          } else {
            activeFootnoteDef.prevBlankInContainer = false;
            if (insideIndentedCont) {
              const inner = stripIndentColsWithVirtual(peeledContLine, 4).rest;
              const fn = activeFootnoteDef;
              if (fn.inGfmTable && isGfmTableTerminatorLine(inner)) {
                fn.inGfmTable = false;
                fn.fnIndent.inParagraph = false;
                fn.fnIndent.canStartIndentedCode = true;
              }
              if (fn.fnHtml.type !== 0 && advanceCommonMarkHtmlBlockState(inner, fn.fnHtml, fn.fnIndent) !== 0) {
                fn.canLazyContinue = false;
                fn.inGfmTable = false;
              } else if (!fn.fnFence.inFence && !fn.fnMath.inMath && fn.fnComment.inComment && advanceHtmlCommentBlockState(inner, fn.fnComment, fn.fnIndent)) {
                fn.canLazyContinue = false;
                fn.inGfmTable = false;
              } else if (!fn.fnFence.inFence && !fn.fnComment.inComment && fn.fnMath.inMath && advanceDisplayMathState(inner, fn.fnMath, fn.fnIndent)) {
                fn.canLazyContinue = false;
                fn.inGfmTable = false;
              } else if (
                !fn.fnMath.inMath &&
                !fn.fnComment.inComment &&
                updateFenceState(inner, fn.fnFence, {
                  allowListIndent: fn.fnIndent.inList,
                  listContentIndent: fn.fnIndent.listContentIndent,
                  maxListContentIndent: fn.fnIndent.maxListContentIndent,
                  listIndents: fn.fnIndent.listIndents,
                  indentState: fn.fnIndent,
                })
              ) {
                syncIndentedCodeStateAfterFence(fn.fnIndent, fn.fnFence);
                fn.canLazyContinue = false;
                fn.inGfmTable = false;
              } else if (fn.fnFence.inFence) {
                fn.canLazyContinue = false;
                fn.inGfmTable = false;
              } else if (
                advanceHtmlCommentBlockState(inner, fn.fnComment, fn.fnIndent) ||
                advanceCommonMarkHtmlBlockState(inner, fn.fnHtml, fn.fnIndent) !== 0 ||
                advanceDisplayMathState(inner, fn.fnMath, fn.fnIndent) ||
                advanceIndentedCodeState(inner, fn.fnIndent)
              ) {
                fn.canLazyContinue = false;
                fn.inGfmTable = false;
              } else if (fn.canLazyContinue && /^ {0,3}(?:=+|-+)[ \t]*$/.test(inner)) {
                // Setext heading underline inside footnote closes the heading; subsequent col-0 lines cannot lazy-continue it
                fn.canLazyContinue = false;
                fn.inGfmTable = false;
                resetIndentedCodeStateAfterBlock(fn.fnIndent);
              } else if (fn.inGfmTable) {
                fn.canLazyContinue = false;
                fn.fnIndent.inParagraph = false;
                fn.fnIndent.canStartIndentedCode = true;
              } else {
                const nextInner =
                  i + 1 < totalLines
                    ? peelLineForFootnoteSteps(lines[i + 1], fn.steps, true)
                    : null;
                if (nextInner !== null && isGfmTableStart(inner, nextInner)) {
                  fn.inGfmTable = true;
                  fn.canLazyContinue = false;
                  fn.fnIndent.inParagraph = false;
                  fn.fnIndent.canStartIndentedCode = true;
                } else {
                  fn.canLazyContinue = !isFnNonParagraphLine(inner);
                }
              }
            }
          }
        }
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

    const isCompletelyTopLevel: boolean =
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

    // Track multi-line footnote definitions (top-level AND inside nested blockquotes/lists)
    if (
      !fence.inFence &&
      !displayMath.inMath &&
      !htmlComment.inComment &&
      htmlBlock.type === 0 &&
      exitsIndentedCodeOnThisLine &&
      !inGfmTable &&
      !activeFootnoteDef
    ) {
      // A col 0-3 `[^id]:` interrupts any preceding blockquote, so gate top-level check on `exitsListOnThisLine`
      // rather than previous line's `indentState.quoteDepth`.
      const topFnHead: RegExpExecArray | null = exitsListOnThisLine ? FOOTNOTE_DEF_HEAD_RE.exec(raw) : null;
      if (topFnHead) {
        activeFootnoteDef = createActiveFootnote(
          normalizeFootnoteId(topFnHead[1]),
          topFnHead[1],
          frontmatterLineOffset + i + 1,
          [],
          raw,
          i,
        );
      } else if (raw.includes("[^") && raw.includes("]:")) {
        const peeled = peelContainerPrefixForFootnote(raw, indentState);
        if (peeled.steps.length > 0) {
          const nestedFnHead = FOOTNOTE_DEF_HEAD_RE.exec(peeled.rest);
          if (nestedFnHead) {
            activeFootnoteDef = createActiveFootnote(
              normalizeFootnoteId(nestedFnHead[1]),
              nestedFnHead[1],
              frontmatterLineOffset + i + 1,
              peeled.steps,
              peeled.rest,
              i,
            );
          }
        }
      }
    } else if (activeFootnoteDef) {
      activeFootnoteDef.lines.push(peeledContLine);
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
      resetMultilineInlineState(multilineInline);
      inGfmTable = false;
      prevLineWasBlank = false;
      continue;
    }
    if (
      advanceCommonMarkHtmlBlockState(raw, htmlBlock, indentState, {
        canStartType7: !inGfmTable && !indentState.inParagraph && !indentState.inQuoteParagraph,
      }) !== 0
    ) {
      resetMultilineInlineState(multilineInline);
      inGfmTable = false;
      prevLineWasBlank = false;
      continue;
    }
    if (advanceDisplayMathState(raw, displayMath, indentState)) {
      resetMultilineInlineState(multilineInline);
      inGfmTable = false;
      prevLineWasBlank = false;
      continue;
    }
    if (advanceIndentedCodeState(raw, indentState)) {
      resetMultilineInlineState(multilineInline);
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
      paraBracketState.openCount = 0;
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
        /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/.test(nextLine) || /^ {0,3}>/.test(nextLine);
      const nextStartsTopLevelUnordered = nextIndent === 0 && /^[-*+](?:[ \t]|$)/.test(nextLine);
      const nextOrderedMatch = nextIndent === 0 ? /^(\d{1,9})[.)](?:[ \t]|$)/.exec(nextLine) : null;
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

    // Track multiline inline HTML comments/tags/math so `<!-- comment\n[^1]\n-->` never emits ghost footnotes
    const inlinePart = partitionLineForMultilineInline(raw, multilineInline, lines, i, {
      comments: true,
      tags: true,
      math: true,
    });

    // Collect GFM footnote references (`[^id]`) outside code/comments/math/definitions
    if (isInlineCommentBlockInterrupt(raw)) {
      paraBracketState.openCount = 0;
    }
    if (!activeFootnoteDef && !inlinePart.skipEntireLine) {
      const hits = extractFootnoteRefsFromProseLine(inlinePart.prose, false, paraBracketState);
      for (const hit of hits) {
        acc.refHits.push({ ...hit, fullLine: frontmatterLineOffset + i + 1 });
      }
    }

    if (!inGfmTable && i + 1 < totalLines && isGfmTableStart(raw, lines[i + 1])) {
      inGfmTable = true;
      indentState.inParagraph = false;
      indentState.canStartIndentedCode = true;
      paraBracketState.openCount = 0;
    } else if (inGfmTable) {
      indentState.inParagraph = false;
      indentState.canStartIndentedCode = true;
    }
  }

  finalizeActiveFootnoteDef();

  // Only emit an explicit closer for top-level unclosed blocks that a blank line cannot terminate.
  // Blockquote/list-nested fences/math/comments and Type-6/7 HTML blocks terminate cleanly on `\n\n`.
  const isTopLevelFence =
    fence.inFence &&
    (fence.quoteDepth ?? 0) === 0 &&
    (fence.listIndents?.length ?? 0) === 0 &&
    (fence.innerListIndents?.length ?? 0) === 0;
  const isTopLevelComment =
    htmlComment.inComment &&
    (htmlComment.quoteDepth ?? 0) === 0 &&
    (htmlComment.listIndents?.length ?? 0) === 0 &&
    (htmlComment.innerListIndents?.length ?? 0) === 0;
  const isTopLevelMath =
    displayMath.inMath &&
    (displayMath.quoteDepth ?? 0) === 0 &&
    (displayMath.listIndents?.length ?? 0) === 0 &&
    (displayMath.innerListIndents?.length ?? 0) === 0;
  const isNonBlankTerminableHtmlBlock =
    htmlBlock.type >= 1 &&
    htmlBlock.type <= 5 &&
    (htmlBlock.quoteDepth ?? 0) === 0 &&
    (htmlBlock.listIndents?.length ?? 0) === 0 &&
    (htmlBlock.innerListIndents?.length ?? 0) === 0;

  const finalEndsInOpenBlock =
    isTopLevelFence || isTopLevelComment || isTopLevelMath || isNonBlankTerminableHtmlBlock;
  let finalOpenBlockCloser: string | undefined;
  if (isTopLevelFence) {
    finalOpenBlockCloser = (fence.char || "`").repeat(Math.max(3, fence.length || 3));
  } else if (isTopLevelComment) {
    finalOpenBlockCloser = "-->";
  } else if (isTopLevelMath) {
    finalOpenBlockCloser = "$".repeat(Math.max(2, displayMath.fenceLength || 2));
  }
  flushChunk(totalLines, finalEndsInOpenBlock, finalOpenBlockCloser);

  // Build global footnote ordering, per-chunk referenced footnote list & running prior counts
  const footnoteOrder: string[] = [];
  const footnoteNumberById = new Map<string, number>();
  const footnoteFirstRefLineById = new Map<string, number>();
  const footnoteRefLinesById = new Map<string, number[]>();
  const runningBodyRefCounts = new Map<string, number>();

  const chunks: MarkdownPreviewChunk[] = rawChunks.map(({ chunk, refHits }) => {
    const chunkRefIds: string[] = [];
    const seenInChunk = new Set<string>();
    const priorCounts: Record<string, number> = {};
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
        const prior = runningBodyRefCounts.get(hit.id) ?? 0;
        if (prior > 0) {
          priorCounts[hit.id] = prior;
        }
      }
      runningBodyRefCounts.set(hit.id, (runningBodyRefCounts.get(hit.id) ?? 0) + 1);
      const list = footnoteRefLinesById.get(hit.id);
      if (list) list.push(hit.fullLine);
      else footnoteRefLinesById.set(hit.id, [hit.fullLine]);
    }
    return {
      ...chunk,
      referencedFootnotes: chunkRefIds,
      footnotePriorRefCounts: priorCounts,
    };
  });

  // Also check footnotes referenced inside other footnote definitions (transitive GFM footnotes),
  // tracking code fences, indented code, HTML comments/blocks, and display math inside each footnote body.
  for (let idx = 0; idx < footnoteOrder.length; idx += 1) {
    const def = footnoteDefs.get(footnoteOrder[idx]);
    if (!def) continue;
    const fnBodyLines = def.lines.map((ln, li) =>
      li === 0 ? ln.replace(FOOTNOTE_DEF_HEAD_RE, "$2") : stripIndentColsWithVirtual(ln, 4).rest,
    );
    const fnFence = createFenceState();
    const fnIndent = createIndentedCodeState();
    const fnComment = createHtmlCommentBlockState();
    const fnHtml = createHtmlBlockState();
    const fnMath = createDisplayMathState();
    const fnInline = createMultilineInlineState();
    for (let li = 0; li < fnBodyLines.length; li += 1) {
      const scanLine = fnBodyLines[li];
      if (fnHtml.type !== 0 && advanceCommonMarkHtmlBlockState(scanLine, fnHtml, fnIndent) !== 0) {
        resetMultilineInlineState(fnInline);
        continue;
      }
      if (!fnFence.inFence && !fnMath.inMath && fnComment.inComment && advanceHtmlCommentBlockState(scanLine, fnComment, fnIndent)) {
        resetMultilineInlineState(fnInline);
        continue;
      }
      if (!fnFence.inFence && !fnComment.inComment && fnMath.inMath && advanceDisplayMathState(scanLine, fnMath, fnIndent)) {
        resetMultilineInlineState(fnInline);
        continue;
      }
      if (
        !fnMath.inMath &&
        !fnComment.inComment &&
        updateFenceState(scanLine, fnFence, {
          allowListIndent: fnIndent.inList,
          listContentIndent: fnIndent.listContentIndent,
          maxListContentIndent: fnIndent.maxListContentIndent,
          listIndents: fnIndent.listIndents,
          indentState: fnIndent,
        })
      ) {
        syncIndentedCodeStateAfterFence(fnIndent, fnFence);
        resetMultilineInlineState(fnInline);
        continue;
      }
      if (fnFence.inFence) continue;
      if (advanceHtmlCommentBlockState(scanLine, fnComment, fnIndent)) {
        resetMultilineInlineState(fnInline);
        continue;
      }
      if (advanceCommonMarkHtmlBlockState(scanLine, fnHtml, fnIndent) !== 0) {
        resetMultilineInlineState(fnInline);
        continue;
      }
      if (advanceDisplayMathState(scanLine, fnMath, fnIndent)) {
        resetMultilineInlineState(fnInline);
        continue;
      }
      if (advanceIndentedCodeState(scanLine, fnIndent)) {
        resetMultilineInlineState(fnInline);
        continue;
      }
      if (scanLine.includes("]:")) {
        const refDef = parseReferenceLinkDefAt(fnBodyLines, li, fnIndent);
        if (refDef) {
          markReferenceLinkDefConsumed(fnIndent);
          resetMultilineInlineState(fnInline);
          li = refDef.endIdx;
          continue;
        }
      }
      const part = partitionLineForMultilineInline(scanLine, fnInline, fnBodyLines, li, {
        comments: true,
        tags: true,
        math: true,
      });
      if (part.skipEntireLine || !part.prose.includes("[^")) continue;
      for (const hit of extractFootnoteRefsFromProseLine(part.prose, li === 0)) {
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
    const refLines = footnoteRefLinesById.get(id) ?? [];
    return {
      id,
      rawId: def.rawId,
      definitionText: trimmedLines.join("\n"),
      startLine: def.startLine,
      firstRefLine: footnoteFirstRefLineById.get(id) ?? 1,
      refLines,
      bodyRefCount: runningBodyRefCounts.get(id) ?? 0,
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
    footnoteRefLinesById,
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
