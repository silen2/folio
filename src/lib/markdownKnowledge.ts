import type { FileNode } from "../types/workspace";
import {
  baseName,
  normalizePathKey,
  parentDir,
  resolveWorkspaceAssetPath,
  resolveWorkspaceLink,
} from "./paths";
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
  createInlineHtmlCommentState,
  deepestListIndentAtOrBelow,
  extractMarkdownHeadingsCore,
  findFrontmatterEndLine,
  findInlineCodeSpans,
  isEscapedAt,
  markReferenceLinkDefConsumed,
  normalizeMarkdownRefLabel,
  parseCommonMarkHtmlTagAt,
  parseReferenceLinkDefAt,
  partitionLineForInlineHtmlComment,
  resetIndentedCodeStateAfterBlock,
  resetInlineHtmlCommentState,
  slugifyHeading,
  stripMarkdownHeadingInline,
  updateFenceState,
  type MarkdownHeadingItem,
} from "./markdownCore";

export { slugifyHeading };

export const WIKILINK_PROTOCOL = "folio-wikilink://";
const TOC_START_MARKER = "<!-- FOLIO-TOC-START -->";
const TOC_END_MARKER = "<!-- FOLIO-TOC-END -->";
const TOC_START_LINE_RE = /^ {0,3}<!--\s*FOLIO-TOC-START\s*-->[ \t]*$/;
const TOC_END_LINE_RE = /^ {0,3}<!--\s*FOLIO-TOC-END\s*-->[ \t]*$/;

export type ExtractedHeading = MarkdownHeadingItem;

export interface ExtractedReference {
  kind: "link" | "image" | "wikilink";
  target: string;
  line: number;
  raw: string;
}

export interface BacklinkHit {
  sourcePath: string;
  sourceName: string;
  line: number;
  excerpt: string;
}

export interface MarkdownHealthIssue {
  kind: "broken-link" | "missing-image";
  target: string;
  line: number;
}

export interface MarkdownHealthReport {
  brokenLinks: MarkdownHealthIssue[];
  missingImages: MarkdownHealthIssue[];
  orphanAssets: string[];
  totalLinks: number;
  totalImages: number;
}

// slugifyHeading is re-exported from ./markdownCore

export function listWorkspaceMarkdownFiles(tree: FileNode[]): FileNode[] {
  const out: FileNode[] = [];
  const walk = (nodes: FileNode[]) => {
    for (const node of nodes) {
      if (node.is_dir) {
        if (node.children) walk(node.children);
      } else if (
        node.extension === "md" ||
        node.name.toLowerCase().endsWith(".md") ||
        node.name.toLowerCase().endsWith(".markdown")
      ) {
        out.push(node);
      }
    }
  };
  walk(tree);
  return out;
}

function listAllWorkspaceFilePaths(tree: FileNode[]): Set<string> {
  const set = new Set<string>();
  const walk = (nodes: FileNode[]) => {
    for (const node of nodes) {
      if (node.is_dir) {
        if (node.children) walk(node.children);
      } else {
        set.add(normalizePathKey(node.path));
      }
    }
  };
  walk(tree);
  return set;
}

export function extractMarkdownHeadings(markdown: string): ExtractedHeading[] {
  return extractMarkdownHeadingsCore(markdown);
}

export function insertOrUpdateMarkdownToc(markdown: string): {
  text: string;
  headingCount: number;
} {
  const headings = extractMarkdownHeadings(markdown).filter((h) => h.level >= 2 && h.level <= 4);
  const effective = headings.length > 0 ? headings : extractMarkdownHeadings(markdown);
  if (effective.length === 0) {
    return { text: markdown, headingCount: 0 };
  }
  const eol = markdown.includes("\r\n") ? "\r\n" : "\n";
  const lines = markdown.split(/\r?\n/);
  const fmEnd = findFrontmatterEndLine(lines);
  const { labels: definedRefLabels } = collectDefinedMarkdownRefLabels(lines, fmEnd);
  const minLevel = Math.min(...effective.map((h) => h.level));
  const tocLines = effective.map((h) => {
    const indent = "  ".repeat(Math.max(0, h.level - minLevel));
    const safeLabel = stripMarkdownHeadingInline(h.text, definedRefLabels).replace(/([[\]])/g, "\\$1");
    const anchor = h.slug || encodeURIComponent(safeLabel);
    return `${indent}- [${safeLabel}](#${anchor})`;
  });
  const block = `${TOC_START_MARKER}${eol}${tocLines.join(eol)}${eol}${TOC_END_MARKER}`;

  // Scan lines skipping fenced code blocks, indented code blocks, display math, and HTML blocks/comments
  const fence = createFenceState();
  const indentState = createIndentedCodeState();
  const htmlComment = createHtmlCommentBlockState();
  const htmlBlock = createHtmlBlockState();
  const displayMath = createDisplayMathState();
  const inlineComment = createInlineHtmlCommentState();
  let tocStartLine = -1;
  let tocEndLine = -1;
  let placeholderLine = -1;

  for (let i = fmEnd; i < lines.length; i += 1) {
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
      resetInlineHtmlCommentState(inlineComment);
      continue;
    }
    if (fence.inFence) continue;
    const lineIndent = countLeadingIndentColumns(line);
    const activeListIndent = indentState.inList
      ? deepestListIndentAtOrBelow(indentState.listIndents, lineIndent, 0)
      : 0;
    const codeThreshold = activeListIndent > 0 ? activeListIndent + 4 : 4;
    const isIndentedCodeCandidate =
      lineIndent >= codeThreshold &&
      (indentState.inIndentedCode || indentState.canStartIndentedCode);
    if (!isIndentedCodeCandidate && !inlineComment.inInlineComment) {
      if (tocStartLine < 0 && TOC_START_LINE_RE.test(line)) {
        tocStartLine = i;
        resetIndentedCodeStateAfterBlock(indentState, false);
        resetInlineHtmlCommentState(inlineComment);
        continue;
      }
      if (tocStartLine >= 0 && tocEndLine < 0 && TOC_END_LINE_RE.test(line)) {
        tocEndLine = i;
        break;
      }
    }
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

    const inlinePart = partitionLineForInlineHtmlComment(line, inlineComment, lines, i);
    if (inlinePart.skipEntireLine) continue;

    if (
      placeholderLine < 0 &&
      !inlinePart.prefixVerbatim &&
      !inlinePart.suffixVerbatim &&
      /^[ \t]*\[\[TOC\]\][ \t]*$/i.test(inlinePart.prose)
    ) {
      placeholderLine = i;
    }
  }

  if (tocStartLine >= 0 && tocEndLine >= tocStartLine) {
    const nextLines = [...lines.slice(0, tocStartLine), block, ...lines.slice(tocEndLine + 1)];
    return { text: nextLines.join(eol), headingCount: effective.length };
  }

  if (placeholderLine >= 0) {
    const nextLines = [...lines.slice(0, placeholderLine), block, ...lines.slice(placeholderLine + 1)];
    return { text: nextLines.join(eol), headingCount: effective.length };
  }

  // Otherwise insert right after frontmatter & first H1 (if any)
  let insertLine = fmEnd;
  while (insertLine < lines.length && lines[insertLine].trim() === "") {
    insertLine += 1;
  }
  if (lines[insertLine]?.startsWith("# ")) {
    insertLine += 1;
  }

  const before = lines.slice(0, insertLine).join(eol);
  const after = lines.slice(insertLine).join(eol);
  const prefix = before ? `${before}${eol}${eol}` : "";
  const suffix = after ? `${eol}${eol}${after.replace(/^(?:\r?\n)+/, "")}` : eol;
  return { text: `${prefix}${block}${suffix}`, headingCount: effective.length };
}

const BRACKET_L1 = "\\[(?:\\\\.|[^\\[\\]\\\\\\r\\n])*\\]";
const BRACKET_L2 = `\\[(?:\\\\.|${BRACKET_L1}|[^\\[\\]\\\\\\r\\n])*\\]`;
const LINK_LABEL_INNER = `(?:\\\\.|${BRACKET_L2}|[^\\[\\]\\\\\\r\\n])*`;
const LINK_BARE_TARGET = "(?:\\\\.|[^()\\\\\\s]|\\((?:\\\\.|[^()\\\\\\s])*\\))+";
const LINK_TARGET_INNER = `(?:<((?:\\\\.|[^<>\\\\\\r\\n])+)>|(${LINK_BARE_TARGET}))`;
const LINK_TITLE_OPT =
  "(?:\\s+(?:\"(?:\\\\.|[^\"\\\\\\r\\n])*\"|'(?:\\\\.|[^'\\\\\\r\\n])*'|\\((?:\\\\.|[^)\\\\\\r\\n])*\\)))?";
const INLINE_MATH_TOKEN =
  "\\$\\$[^\\n]+?\\$\\$|\\$(?!\\s)(?:\\\\.|[^$\\\\\\n])+?(?<!\\s)\\$";
const CM_AUTOLINK_TOKEN =
  "<[A-Za-z][A-Za-z0-9+.-]{1,31}:[^\\s<>\\r\\n]*>" +
  "|<[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*>";
const LINK_DEST_ESCAPE_RE = /\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g;

function unescapeLinkDest(raw: string): string {
  return raw.trim().replace(LINK_DEST_ESCAPE_RE, "$1");
}

function findInlineHtmlCommentEnd(
  text: string,
  openIdx: number,
  noMoreCloseRef: { value: boolean },
): number {
  if (text[openIdx + 4] === ">") return openIdx + 5;
  if (text.startsWith("->", openIdx + 4)) return openIdx + 6;
  if (noMoreCloseRef.value) return -1;
  const closeIdx = text.indexOf("-->", openIdx + 4);
  if (closeIdx < 0) {
    noMoreCloseRef.value = true;
    return -1;
  }
  return closeIdx + 3;
}

const WIKILINK_PROTECTED_TOKEN_RE = new RegExp(
  `(?<inlineLink>!?\\[${LINK_LABEL_INNER}\\]\\(\\s*${LINK_TARGET_INNER}${LINK_TITLE_OPT}\\s*\\))` +
    `|(?<refBang>!?)\\[(?<refLabel>${LINK_LABEL_INNER})\\]\\[(?<refId>(?:\\\\.|[^[\\]\\\\\\r\\n])*)\\](?!\\()` +
    `|(?<math>${INLINE_MATH_TOKEN})` +
    `|(?<htmlComment><!--)` +
    `|(?<autolink>${CM_AUTOLINK_TOKEN})` +
    `|(?<htmlTagStart><(?=[A-Za-z/]))`,
  "g",
);

const INNER_IMAGE_RE = new RegExp(
  `!\\[(?:\\\\.|[^\\]\\\\\\r\\n])*\\]\\(\\s*${LINK_TARGET_INNER}${LINK_TITLE_OPT}\\s*\\)`,
  "g",
);

const INNER_REF_IMAGE_RE = /!\[((?:\\.|[^\]\\\r\n])*)\]\[((?:\\.|[^[\]\\\r\n])*)\]/g;
const INNER_SHORTCUT_IMAGE_RE = /!\[((?:\\.|[^[\]\\\r\n])+)\](?![(\[])/g;

// Single left-to-right strictly linear O(n) scanner on code-span-protected lines:
// 1. Inline math ($$...$$ or $...$) — skipped
// 2. Inline HTML comments (`<!-- ... -->`, resolved linearly via indexOf) — skipped
// 3. Inline Markdown image/link (!?[label](target "title"))
// 4. CommonMark autolinks — skipped
// 5. Raw HTML tags (parsed linearly via parseCommonMarkHtmlTagAt; extracts <img src="...">)
// 6. WikiLink ([[Target#Heading|Alias]])
// 7. Full/collapsed reference link/image (!?[label][id] or ![label][])
// 8. Shortcut reference link/image (!?[id])
const EXTRACT_LINE_TOKEN_RE = new RegExp(
  `(?<math>${INLINE_MATH_TOKEN})` +
    `|(?<htmlComment><!--)` +
    `|(?<inlineBang>!?)\\[(?<inlineLabel>${LINK_LABEL_INNER})\\]\\(\\s*(?:<(?<inlineAngle>(?:\\\\.|[^<>\\\\\\r\\n])+)>|(?<inlineBare>${LINK_BARE_TARGET}))${LINK_TITLE_OPT}\\s*\\)` +
    `|(?<autolink>${CM_AUTOLINK_TOKEN})` +
    `|(?<htmlTagStart><(?=[A-Za-z/]))` +
    `|\\[\\[(?<wiki>[^[\\]\\r\\n]+)\\]\\](?!\\()` +
    `|(?<refBang>!?)\\[(?<refLabel>${LINK_LABEL_INNER})\\]\\[(?<refId>(?:\\\\.|[^[\\]\\\\\\r\\n])*)\\](?!\\()` +
    `|(?<shortBang>!?)\\[(?!\\^)(?<shortId>(?:\\\\.|[^[\\]\\\\\\r\\n])+)\\](?![(\\[])`,
  "gi",
);

/**
 * Strictly O(n) quote-aware extractor for HTML `<img ...>` tags in raw HTML blocks or link labels.
 * Handles `alt="a > b"`, skips inline `<!-- ... -->` comments linearly, and honors `\<img` escapes.
 */
function extractHtmlImagesFromText(
  text: string,
  lineNumber: number,
  restoreCode: (raw: string) => string,
  sentinel: string,
  refs: ExtractedReference[],
  respectEscapes = true,
): void {
  if (!text.includes("<")) return;
  let cursor = 0;
  const noMoreCommentClose = { value: false };
  while (cursor < text.length) {
    const ltIdx = text.indexOf("<", cursor);
    if (ltIdx < 0) break;
    if (respectEscapes && isEscapedAt(text, ltIdx)) {
      cursor = ltIdx + 1;
      continue;
    }
    if (text.startsWith("<!--", ltIdx)) {
      const commentEnd = findInlineHtmlCommentEnd(text, ltIdx, noMoreCommentClose);
      cursor = commentEnd >= 0 ? commentEnd : ltIdx + 4;
      continue;
    }
    const tag = parseCommonMarkHtmlTagAt(text, ltIdx, { allowNewlines: false });
    if (!tag) {
      cursor = ltIdx + 1;
      continue;
    }
    if (tag.kind === "open" && tag.tagName.toLowerCase() === "img") {
      const target = (tag.attrs.get("src") ?? "").trim();
      if (target && !(sentinel && target.includes(sentinel))) {
        refs.push({
          kind: "image",
          target,
          line: lineNumber,
          raw: restoreCode(text.slice(ltIdx, tag.end)),
        });
      }
    }
    cursor = tag.end;
  }
}

function protectCodeSpansWithPlaceholders(line: string): {
  masked: string;
  sentinel: string;
  restore: (text: string) => string;
} {
  const spans = findInlineCodeSpans(line);
  if (spans.length === 0) {
    return { masked: line, sentinel: "", restore: (text) => text };
  }
  const originals: string[] = [];
  let sentinel = "\uE001";
  while (line.includes(sentinel)) sentinel += "\uE002";
  let masked = "";
  let cursor = 0;
  for (const span of spans) {
    masked += line.slice(cursor, span.start);
    const idx = originals.length;
    originals.push(line.slice(span.start, span.end));
    masked += `${sentinel}${idx}${sentinel}`;
    cursor = span.end;
  }
  masked += line.slice(cursor);
  const restoreRe = new RegExp(`${sentinel}(\\d+)${sentinel}`, "g");
  return {
    masked,
    sentinel,
    restore: (text: string) =>
      text.replace(restoreRe, (_m, idxStr: string) => originals[Number(idxStr)] ?? ""),
  };
}

/**
 * Rewrites [[DocName]], [[DocName#Heading]], and [[DocName|Alias]] outside code blocks,
 * math blocks/spans, indented code blocks, HTML blocks/comments, and standard/reference Markdown links into `folio-wikilink://`.
 */
export function preprocessWikiLinks(markdown: string): string {
  if (!markdown) return "";
  const lineEnding = markdown.includes("\r\n") ? "\r\n" : "\n";
  const lines = markdown.split(/\r?\n/);
  const startLine = findFrontmatterEndLine(lines);
  const { labels: definedRefLabels } = collectDefinedMarkdownRefLabels(lines, startLine);
  const fence = createFenceState();
  const indentState = createIndentedCodeState();
  const htmlComment = createHtmlCommentBlockState();
  const htmlBlock = createHtmlBlockState();
  const displayMath = createDisplayMathState();
  const inlineComment = createInlineHtmlCommentState();

  const rewriteSegment = (seg: string, sentinel: string) =>
    seg.replace(/\[\[([^[\]\r\n]+)\]\](?!\()/g, (whole, body: string, offset: number, full: string) => {
      if (isEscapedAt(full, offset)) return whole;
      const clean = body.trim();
      if (!clean || clean.toUpperCase() === "TOC") return whole;
      const pipeIdx = clean.indexOf("|");
      const targetPart = (
        pipeIdx >= 0 ? clean.slice(0, pipeIdx).replace(/\\$/, "") : clean
      ).trim();
      const aliasPart = (pipeIdx >= 0 ? clean.slice(pipeIdx + 1) : "").trim();
      // Never encode a code-span sentinel into a WikiLink target URL (e.g. `[[`API`]]`)
      if (!targetPart || (sentinel && targetPart.includes(sentinel))) return whole;
      const display = aliasPart || targetPart;
      const encodedTarget = encodeURIComponent(targetPart)
        .replace(/\(/g, "%28")
        .replace(/\)/g, "%29");
      return `[${display}](${WIKILINK_PROTOCOL}${encodedTarget})`;
    });

  const rewriteProsePart = (prose: string): string => {
    if (!prose.includes("[[")) return prose;
    const { masked, sentinel, restore } = protectCodeSpansWithPlaceholders(prose);
    if (!masked.includes("[[")) return prose;

    WIKILINK_PROTECTED_TOKEN_RE.lastIndex = 0;
    let out = "";
    let cursor = 0;
    const noMoreCommentClose = { value: false };
    let match: RegExpExecArray | null;
    while ((match = WIKILINK_PROTECTED_TOKEN_RE.exec(masked)) !== null) {
      const groups = match.groups ?? {};
      const firstCh = match[0][0];
      if (
        (firstCh === "[" || firstCh === "!" || firstCh === "$" || firstCh === "<") &&
        isEscapedAt(masked, match.index)
      ) {
        WIKILINK_PROTECTED_TOKEN_RE.lastIndex =
          match.index + (match[0].startsWith("$$") ? 2 : 1);
        continue;
      }

      if (groups.htmlComment !== undefined) {
        const commentEnd = findInlineHtmlCommentEnd(masked, match.index, noMoreCommentClose);
        if (commentEnd < 0) {
          WIKILINK_PROTECTED_TOKEN_RE.lastIndex = match.index + 4;
          continue;
        }
        if (match.index > cursor) {
          out += rewriteSegment(masked.slice(cursor, match.index), sentinel);
        }
        out += masked.slice(match.index, commentEnd);
        cursor = commentEnd;
        WIKILINK_PROTECTED_TOKEN_RE.lastIndex = commentEnd;
        continue;
      }

      if (groups.htmlTagStart !== undefined) {
        const tag = parseCommonMarkHtmlTagAt(masked, match.index, { allowNewlines: false });
        if (!tag) {
          WIKILINK_PROTECTED_TOKEN_RE.lastIndex = match.index + 1;
          continue;
        }
        if (match.index > cursor) {
          out += rewriteSegment(masked.slice(cursor, match.index), sentinel);
        }
        out += masked.slice(match.index, tag.end);
        cursor = tag.end;
        WIKILINK_PROTECTED_TOKEN_RE.lastIndex = tag.end;
        continue;
      }

      if (groups.refLabel !== undefined && groups.refId !== undefined) {
        const lookupKey = normalizeMarkdownRefLabel(restore(groups.refId || groups.refLabel));
        if (definedRefLabels.size === 0 || !definedRefLabels.has(lookupKey)) {
          WIKILINK_PROTECTED_TOKEN_RE.lastIndex = match.index + 1;
          continue;
        }
      }

      if (match.index > cursor) {
        out += rewriteSegment(masked.slice(cursor, match.index), sentinel);
      }
      out += match[0];
      cursor = match.index + match[0].length;
    }
    if (cursor < masked.length) {
      out += rewriteSegment(masked.slice(cursor), sentinel);
    }
    return restore(out);
  };

  const outLines: string[] = [];
  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx];
    if (idx < startLine) {
      outLines.push(line);
      continue;
    }
    if (htmlBlock.type !== 0) {
      if (advanceCommonMarkHtmlBlockState(line, htmlBlock, indentState) !== 0) {
        resetInlineHtmlCommentState(inlineComment);
        outLines.push(line);
        continue;
      }
    }
    if (!fence.inFence && !displayMath.inMath && htmlComment.inComment) {
      if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) {
        outLines.push(line);
        continue;
      }
    }
    if (!fence.inFence && !htmlComment.inComment && displayMath.inMath) {
      if (advanceDisplayMathState(line, displayMath, indentState)) {
        outLines.push(line);
        continue;
      }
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
      resetInlineHtmlCommentState(inlineComment);
      outLines.push(line);
      continue;
    }
    if (fence.inFence) {
      outLines.push(line);
      continue;
    }

    if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) {
      resetInlineHtmlCommentState(inlineComment);
      outLines.push(line);
      continue;
    }
    if (advanceCommonMarkHtmlBlockState(line, htmlBlock, indentState) !== 0) {
      resetInlineHtmlCommentState(inlineComment);
      outLines.push(line);
      continue;
    }
    if (advanceDisplayMathState(line, displayMath, indentState)) {
      resetInlineHtmlCommentState(inlineComment);
      outLines.push(line);
      continue;
    }
    if (advanceIndentedCodeState(line, indentState)) {
      resetInlineHtmlCommentState(inlineComment);
      outLines.push(line);
      continue;
    }

    // Parse reference link definitions BEFORE inline HTML comment partitioning so a ref def
    // title containing `"<!--"` never poisons `inlineComment`, and `[[...]]` inside ref defs stays untouched.
    if (!inlineComment.inInlineComment) {
      const def = parseReferenceLinkDefAt(lines, idx, indentState);
      if (def) {
        for (let d = idx; d <= def.endIdx; d += 1) {
          outLines.push(lines[d]);
        }
        markReferenceLinkDefConsumed(indentState);
        idx = def.endIdx;
        continue;
      }
    }

    const inlinePart = partitionLineForInlineHtmlComment(line, inlineComment, lines, idx);
    if (inlinePart.skipEntireLine) {
      outLines.push(line);
      continue;
    }

    if (!inlinePart.prefixVerbatim && !inlinePart.suffixVerbatim && !inlineComment.inInlineComment) {
      const def = parseReferenceLinkDefAt(lines, idx, indentState);
      if (def) {
        for (let d = idx; d <= def.endIdx; d += 1) {
          outLines.push(lines[d]);
        }
        markReferenceLinkDefConsumed(indentState);
        idx = def.endIdx;
        continue;
      }
    }

    outLines.push(
      inlinePart.prefixVerbatim + rewriteProsePart(inlinePart.prose) + inlinePart.suffixVerbatim,
    );
  }
  return outLines.join(lineEnding);
}

export function parseWikiLinkHref(href: string): { target: string; heading?: string } | null {
  if (!href.startsWith(WIKILINK_PROTOCOL)) return null;
  const raw = href.slice(WIKILINK_PROTOCOL.length);
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // Keep raw target when percent-encoding is malformed
  }
  decoded = decoded.trim();
  if (!decoded) return null;
  const hashIdx = decoded.indexOf("#");
  if (hashIdx >= 0) {
    return {
      target: decoded.slice(0, hashIdx).trim(),
      heading: decoded.slice(hashIdx + 1).trim() || undefined,
    };
  }
  return { target: decoded };
}

export function resolveWikiLinkTarget(
  target: string,
  tree: FileNode[],
  currentPath?: string,
): FileNode | null {
  const clean = target.trim().replace(/\\/g, "/");
  if (!clean) return null;
  const mdFiles = listWorkspaceMarkdownFiles(tree);
  const lower = clean.toLowerCase();
  const hasExt = lower.endsWith(".md") || lower.endsWith(".markdown");
  const withMd = hasExt ? lower : `${lower}.md`;
  const withMarkdown = hasExt ? lower : `${lower}.markdown`;

  // 1. Exact basename match (with or without .md / .markdown)
  const exactMatches = mdFiles.filter((f) => {
    const nameLower = f.name.toLowerCase();
    const stemLower = nameLower.replace(/\.(md|markdown)$/, "");
    return (
      nameLower === lower ||
      nameLower === withMd ||
      nameLower === withMarkdown ||
      stemLower === lower
    );
  });
  if (exactMatches.length === 1) return exactMatches[0];
  if (exactMatches.length > 1) {
    exactMatches.sort((a, b) => normalizePathKey(a.path).localeCompare(normalizePathKey(b.path)));
    if (currentPath) {
      const curDir = normalizePathKey(parentDir(currentPath));
      const sameDir = exactMatches.find((f) => normalizePathKey(parentDir(f.path)) === curDir);
      if (sameDir) return sameDir;
    }
    return exactMatches[0];
  }

  // 2. Relative path suffix match (e.g. "guide/setup"), canonically sorted so navigation & Backlinks agree
  const suffixMatches = mdFiles.filter((f) => {
    const norm = f.path.replace(/\\/g, "/").toLowerCase();
    return (
      norm.endsWith(`/${lower}`) ||
      norm.endsWith(`/${withMd}`) ||
      norm.endsWith(`/${withMarkdown}`)
    );
  });
  if (suffixMatches.length > 1) {
    suffixMatches.sort((a, b) => normalizePathKey(a.path).localeCompare(normalizePathKey(b.path)));
  }
  return suffixMatches[0] ?? null;
}

export function extractMarkdownLinksAndImages(markdown: string): ExtractedReference[] {
  const lines = markdown.split(/\r?\n/);
  const refs: ExtractedReference[] = [];
  const startLine = findFrontmatterEndLine(lines);
  const fence = createFenceState();
  const indentState = createIndentedCodeState();
  const htmlComment = createHtmlCommentBlockState();
  const htmlBlock = createHtmlBlockState();
  const displayMath = createDisplayMathState();
  const inlineComment = createInlineHtmlCommentState();

  // Pass 1: identify active prose lines (and Type 6/7 raw HTML lines for <img>) and collect ref-link defs
  const activeLines: Array<{ lineIdx: number; text: string; htmlOnly?: boolean }> = [];
  const refDefs = new Map<string, string>();
  const refDefLineIndices = new Set<number>();

  for (let i = startLine; i < lines.length; i += 1) {
    const rawLine = lines[i];
    if (htmlBlock.type !== 0) {
      const activeType = advanceCommonMarkHtmlBlockState(rawLine, htmlBlock, indentState);
      if (activeType !== 0) {
        if ((activeType === 6 || activeType === 7) && rawLine.includes("<")) {
          activeLines.push({ lineIdx: i, text: rawLine, htmlOnly: true });
        }
        resetInlineHtmlCommentState(inlineComment);
        continue;
      }
    }
    if (!fence.inFence && !displayMath.inMath && htmlComment.inComment) {
      if (advanceHtmlCommentBlockState(rawLine, htmlComment, indentState)) continue;
    }
    if (!fence.inFence && !htmlComment.inComment && displayMath.inMath) {
      if (advanceDisplayMathState(rawLine, displayMath, indentState)) continue;
    }
    const wasListFence = (fence.minIndent ?? 0) > 0;
    const prevFenceMinIndent = fence.minIndent;
    const prevFenceListIndents = fence.listIndents;
    if (
      !displayMath.inMath &&
      !htmlComment.inComment &&
      updateFenceState(rawLine, fence, {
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
    if (fence.inFence) continue;

    if (advanceHtmlCommentBlockState(rawLine, htmlComment, indentState)) {
      resetInlineHtmlCommentState(inlineComment);
      continue;
    }
    const openedHtmlType = advanceCommonMarkHtmlBlockState(rawLine, htmlBlock, indentState);
    if (openedHtmlType !== 0) {
      if ((openedHtmlType === 6 || openedHtmlType === 7) && rawLine.includes("<")) {
        activeLines.push({ lineIdx: i, text: rawLine, htmlOnly: true });
      }
      resetInlineHtmlCommentState(inlineComment);
      continue;
    }
    if (advanceDisplayMathState(rawLine, displayMath, indentState)) {
      resetInlineHtmlCommentState(inlineComment);
      continue;
    }
    if (advanceIndentedCodeState(rawLine, indentState)) {
      resetInlineHtmlCommentState(inlineComment);
      continue;
    }

    // Parse reference link definitions BEFORE inline HTML comment partitioning so a ref def
    // title containing `"<!--"` never poisons `inlineComment` for subsequent ref defs.
    if (!inlineComment.inInlineComment) {
      const def = parseReferenceLinkDefAt(lines, i, indentState);
      if (def) {
        if (!refDefs.has(def.key)) {
          refDefs.set(def.key, def.target);
        }
        for (let d = i; d <= def.endIdx; d += 1) {
          refDefLineIndices.add(d);
        }
        markReferenceLinkDefConsumed(indentState);
        i = def.endIdx;
        continue;
      }
    }

    const inlinePart = partitionLineForInlineHtmlComment(rawLine, inlineComment, lines, i);
    if (inlinePart.skipEntireLine) continue;

    if (!inlinePart.prefixVerbatim && !inlinePart.suffixVerbatim && !inlineComment.inInlineComment) {
      const def = parseReferenceLinkDefAt(lines, i, indentState);
      if (def) {
        if (!refDefs.has(def.key)) {
          refDefs.set(def.key, def.target);
        }
        for (let d = i; d <= def.endIdx; d += 1) {
          refDefLineIndices.add(d);
        }
        markReferenceLinkDefConsumed(indentState);
        i = def.endIdx;
        continue;
      }
    }

    if (inlinePart.prose) {
      activeLines.push({ lineIdx: i, text: inlinePart.prose });
    }
  }

  const extractInnerImages = (
    label: string,
    lineNumber: number,
    restoreCode: (text: string) => string,
    sentinel: string,
  ) => {
    if (label.includes("![")) {
      INNER_IMAGE_RE.lastIndex = 0;
      let innerMatch: RegExpExecArray | null;
      while ((innerMatch = INNER_IMAGE_RE.exec(label)) !== null) {
        if (isEscapedAt(label, innerMatch.index)) {
          INNER_IMAGE_RE.lastIndex = innerMatch.index + 1;
          continue;
        }
        const imgTarget = unescapeLinkDest(innerMatch[1] ?? innerMatch[2] ?? "");
        if (imgTarget && !(sentinel && imgTarget.includes(sentinel))) {
          refs.push({
            kind: "image",
            target: imgTarget,
            line: lineNumber,
            raw: restoreCode(innerMatch[0]),
          });
        }
      }
      if (refDefs.size > 0) {
        INNER_REF_IMAGE_RE.lastIndex = 0;
        let innerRef: RegExpExecArray | null;
        while ((innerRef = INNER_REF_IMAGE_RE.exec(label)) !== null) {
          if (isEscapedAt(label, innerRef.index)) {
            INNER_REF_IMAGE_RE.lastIndex = innerRef.index + 1;
            continue;
          }
          const key = normalizeMarkdownRefLabel(restoreCode(innerRef[2] || innerRef[1]));
          const resolved = refDefs.get(key);
          if (resolved) {
            refs.push({
              kind: "image",
              target: resolved,
              line: lineNumber,
              raw: restoreCode(innerRef[0]),
            });
          }
        }
        INNER_SHORTCUT_IMAGE_RE.lastIndex = 0;
        let innerShort: RegExpExecArray | null;
        while ((innerShort = INNER_SHORTCUT_IMAGE_RE.exec(label)) !== null) {
          if (isEscapedAt(label, innerShort.index)) {
            INNER_SHORTCUT_IMAGE_RE.lastIndex = innerShort.index + 1;
            continue;
          }
          const key = normalizeMarkdownRefLabel(restoreCode(innerShort[1]));
          const resolved = refDefs.get(key);
          if (resolved) {
            refs.push({
              kind: "image",
              target: resolved,
              line: lineNumber,
              raw: restoreCode(innerShort[0]),
            });
          }
        }
      }
    }
    if (label.includes("<")) {
      extractHtmlImagesFromText(label, lineNumber, restoreCode, sentinel, refs, true);
    }
  };

  // Pass 2: extract inline links/images, HTML <img>, WikiLinks, and reference-style links/images
  for (const { lineIdx, text: rawLine, htmlOnly } of activeLines) {
    if (refDefLineIndices.has(lineIdx)) continue;
    if (htmlOnly) {
      extractHtmlImagesFromText(rawLine, lineIdx + 1, (s) => s, "", refs, false);
      continue;
    }
    const { masked: cleanLine, sentinel, restore } = protectCodeSpansWithPlaceholders(rawLine);
    EXTRACT_LINE_TOKEN_RE.lastIndex = 0;
    const noMoreCommentClose = { value: false };
    let m: RegExpExecArray | null;
    while ((m = EXTRACT_LINE_TOKEN_RE.exec(cleanLine)) !== null) {
      const groups = m.groups ?? {};
      if (groups.math !== undefined || groups.autolink !== undefined) {
        if (isEscapedAt(cleanLine, m.index)) {
          EXTRACT_LINE_TOKEN_RE.lastIndex =
            m.index + (m[0].startsWith("$$") ? 2 : 1);
        }
        continue;
      }

      if (groups.htmlComment !== undefined) {
        if (isEscapedAt(cleanLine, m.index)) {
          EXTRACT_LINE_TOKEN_RE.lastIndex = m.index + 1;
          continue;
        }
        const commentEnd = findInlineHtmlCommentEnd(cleanLine, m.index, noMoreCommentClose);
        EXTRACT_LINE_TOKEN_RE.lastIndex = commentEnd >= 0 ? commentEnd : m.index + 4;
        continue;
      }

      if (groups.htmlTagStart !== undefined) {
        if (isEscapedAt(cleanLine, m.index)) {
          EXTRACT_LINE_TOKEN_RE.lastIndex = m.index + 1;
          continue;
        }
        const tag = parseCommonMarkHtmlTagAt(cleanLine, m.index, { allowNewlines: false });
        if (!tag) {
          EXTRACT_LINE_TOKEN_RE.lastIndex = m.index + 1;
          continue;
        }
        if (tag.kind === "open" && tag.tagName.toLowerCase() === "img") {
          const target = (tag.attrs.get("src") ?? "").trim();
          if (target && !(sentinel && target.includes(sentinel))) {
            refs.push({
              kind: "image",
              target,
              line: lineIdx + 1,
              raw: restore(cleanLine.slice(m.index, tag.end)),
            });
          }
        }
        EXTRACT_LINE_TOKEN_RE.lastIndex = tag.end;
        continue;
      }

      // Skip backslash-escaped `\[`, `\!`, and `\[[` (CommonMark §2.4): advance by 1 so `\![alt](url)`
      // re-matches as `[alt](url)` link while `\[text](url)` and `\[[Note]]` are skipped cleanly.
      if (isEscapedAt(cleanLine, m.index)) {
        EXTRACT_LINE_TOKEN_RE.lastIndex = m.index + 1;
        continue;
      }

      if (groups.inlineAngle !== undefined || groups.inlineBare !== undefined) {
        const bang = groups.inlineBang ?? "";
        const label = groups.inlineLabel ?? "";
        const target = unescapeLinkDest(groups.inlineAngle ?? groups.inlineBare ?? "");
        if (bang !== "!") {
          extractInnerImages(label, lineIdx + 1, restore, sentinel);
        }
        if (target && !(sentinel && target.includes(sentinel))) {
          refs.push({
            kind: bang === "!" ? "image" : "link",
            target,
            line: lineIdx + 1,
            raw: restore(m[0]),
          });
        }
        continue;
      }

      if (groups.wiki !== undefined) {
        const body = groups.wiki.trim();
        if (!body || body.toUpperCase() === "TOC" || (sentinel && body.includes(sentinel))) continue;
        const target = body.split("|")[0].replace(/\\$/, "").split("#")[0].trim();
        if (target) {
          refs.push({
            kind: "wikilink",
            target,
            line: lineIdx + 1,
            raw: restore(m[0]),
          });
        }
        continue;
      }

      if (groups.refLabel !== undefined && groups.refId !== undefined) {
        const key = normalizeMarkdownRefLabel(restore(groups.refId || groups.refLabel));
        const target = refDefs.size > 0 ? refDefs.get(key) : undefined;
        if (target) {
          if (groups.refBang !== "!") {
            extractInnerImages(groups.refLabel, lineIdx + 1, restore, sentinel);
          }
          refs.push({
            kind: groups.refBang === "!" ? "image" : "link",
            target,
            line: lineIdx + 1,
            raw: restore(m[0]),
          });
        } else {
          // Unresolved [label][id]: rewind past '[' so nested images/links/HTML <img> inside label are still extracted
          EXTRACT_LINE_TOKEN_RE.lastIndex = m.index + 1;
        }
        continue;
      }

      if (groups.shortId !== undefined) {
        const key = normalizeMarkdownRefLabel(restore(groups.shortId));
        const target = refDefs.size > 0 ? refDefs.get(key) : undefined;
        if (target) {
          refs.push({
            kind: groups.shortBang === "!" ? "image" : "link",
            target,
            line: lineIdx + 1,
            raw: restore(m[0]),
          });
        } else {
          // Unresolved [text]: rewind past '[' so nested <img src="..."> or inner syntax isn't swallowed
          EXTRACT_LINE_TOKEN_RE.lastIndex = m.index + 1;
        }
      }
    }
  }
  return refs;
}

function isExternalHref(href: string): boolean {
  return /^(https?:|mailto:|tel:|data:|blob:|asset:|\/\/|#)/i.test(href.trim());
}

export function auditMarkdownDocumentHealth(options: {
  doc: string;
  docPath: string;
  workspaceRoot: string;
  workspaceTree: FileNode[];
  assetsFiles: string[];
  allWorkspaceImages?: string[];
  siblingDocs?: { path: string; content: string }[];
}): MarkdownHealthReport {
  const {
    doc,
    docPath,
    workspaceRoot,
    workspaceTree,
    assetsFiles,
    allWorkspaceImages = [],
    siblingDocs = [],
  } = options;
  const refs = extractMarkdownLinksAndImages(doc);
  const allFileKeys = listAllWorkspaceFilePaths(workspaceTree);
  const assetKeySet = new Set([
    ...assetsFiles.map((p) => normalizePathKey(p)),
    ...allWorkspaceImages.map((p) => normalizePathKey(p)),
  ]);

  const brokenLinks: MarkdownHealthIssue[] = [];
  const missingImages: MarkdownHealthIssue[] = [];
  let totalLinks = 0;
  let totalImages = 0;

  const referencedAssets = new Set<string>();
  const collectAssetRefs = (content: string, fromPath: string) => {
    for (const ref of extractMarkdownLinksAndImages(content)) {
      if (ref.kind !== "image" || isExternalHref(ref.target)) continue;
      const resolved = resolveWorkspaceAssetPath(workspaceRoot, fromPath, ref.target);
      if (resolved) referencedAssets.add(normalizePathKey(resolved));
    }
  };

  collectAssetRefs(doc, docPath);
  for (const sib of siblingDocs) {
    if (normalizePathKey(sib.path) === normalizePathKey(docPath)) continue;
    collectAssetRefs(sib.content, sib.path);
  }

  for (const ref of refs) {
    if (ref.kind === "image") {
      totalImages += 1;
      if (isExternalHref(ref.target)) continue;
      const resolved = resolveWorkspaceAssetPath(workspaceRoot, docPath, ref.target);
      const norm = resolved ? normalizePathKey(resolved) : "";
      if (!norm || (!assetKeySet.has(norm) && !allFileKeys.has(norm))) {
        missingImages.push({ kind: "missing-image", target: ref.target, line: ref.line });
      }
    } else if (ref.kind === "wikilink") {
      totalLinks += 1;
      const resolved = resolveWikiLinkTarget(ref.target, workspaceTree, docPath);
      if (!resolved) {
        brokenLinks.push({ kind: "broken-link", target: `[[${ref.target}]]`, line: ref.line });
      }
    } else {
      totalLinks += 1;
      if (isExternalHref(ref.target)) continue;
      const cleanTarget = ref.target.split("#")[0].split("?")[0];
      if (!cleanTarget) continue;
      const resolved = resolveWorkspaceLink(docPath, cleanTarget, workspaceRoot);
      const norm = resolved ? normalizePathKey(resolved) : "";
      if (!norm || (!allFileKeys.has(norm) && !assetKeySet.has(norm))) {
        brokenLinks.push({ kind: "broken-link", target: ref.target, line: ref.line });
      }
    }
  }

  const orphanAssets = assetsFiles.filter((p) => !referencedAssets.has(normalizePathKey(p)));

  return {
    brokenLinks,
    missingImages,
    orphanAssets,
    totalLinks,
    totalImages,
  };
}

export function findWorkspaceBacklinks(
  targetPath: string,
  workspaceRoot: string,
  docs: { path: string; name: string; content: string }[],
): BacklinkHit[] {
  const targetNorm = normalizePathKey(targetPath);
  const docNodes: FileNode[] = docs.map((d) => ({
    name: d.name || baseName(d.path),
    path: d.path,
    is_dir: false,
    extension: "md",
  }));
  if (!docNodes.some((n) => normalizePathKey(n.path) === targetNorm)) {
    docNodes.push({
      name: baseName(targetPath),
      path: targetPath,
      is_dir: false,
      extension: "md",
    });
  }
  docNodes.sort((a, b) => normalizePathKey(a.path).localeCompare(normalizePathKey(b.path)));
  const hits: BacklinkHit[] = [];

  for (const doc of docs) {
    if (normalizePathKey(doc.path) === targetNorm) continue;
    const refs = extractMarkdownLinksAndImages(doc.content);
    const lines = doc.content.split(/\r?\n/);

    for (const ref of refs) {
      if (ref.kind === "image") continue;
      let matched = false;
      if (ref.kind === "wikilink") {
        const resolved = resolveWikiLinkTarget(ref.target, docNodes, doc.path);
        matched = Boolean(resolved && normalizePathKey(resolved.path) === targetNorm);
      } else if (!isExternalHref(ref.target)) {
        const cleanTarget = ref.target.split("#")[0].split("?")[0];
        if (cleanTarget) {
          const resolved = resolveWorkspaceLink(doc.path, cleanTarget, workspaceRoot);
          if (resolved && normalizePathKey(resolved) === targetNorm) {
            matched = true;
          }
        }
      }

      if (matched) {
        const rawLine = (lines[ref.line - 1] ?? "").trim();
        hits.push({
          sourcePath: doc.path,
          sourceName: doc.name,
          line: ref.line,
          excerpt: rawLine.length > 90 ? `${rawLine.slice(0, 90)}…` : rawLine,
        });
        break; // One representative hit per file keeps Backlinks concise
      }
    }
  }

  return hits;
}
