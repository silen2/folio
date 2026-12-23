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
  createInlineMathScanner,
  createMultilineInlineState,
  deepestListIndentAtOrBelow,
  detectMultilineContainer,
  extractMarkdownHeadingsCore,
  findFrontmatterEndLine,
  findInlineCodeAndMathSpans,
  findInlineMathSpanEnd,
  isEscapedAt,
  isGfmTableStart,
  isGfmTableTerminatorLine,
  isInlineCommentBlockInterrupt,
  markReferenceLinkDefConsumed,
  normalizeMarkdownRefLabel,
  parseCommonMarkHtmlTagAt,
  parseReferenceLinkDefAt,
  partitionLineForMultilineInline,
  resetIndentedCodeStateAfterBlock,
  resetMultilineInlineState,
  slugifyHeading,
  stripBlockquotePrefixes,
  stripLeadingIndentCols,
  stripMarkdownHeadingInline,
  stripMultilineContainer,
  syncIndentedCodeStateAfterFence,
  updateFenceState,
  type MarkdownHeadingItem,
  type MultilineContainerInfo,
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

export function extractMarkdownHeadings(
  markdown: string,
  precomputedDefinedRefLabels?: ReadonlySet<string>,
): ExtractedHeading[] {
  return extractMarkdownHeadingsCore(markdown, precomputedDefinedRefLabels);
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
    const strippedLabel = stripMarkdownHeadingInline(h.text, definedRefLabels);
    const hasPairedDollar = (strippedLabel.match(/\$/g)?.length ?? 0) >= 2;
    const safeLabel = strippedLabel
      .replace(/\\/g, "\\\\")
      .replace(/\[/g, "\\[")
      .replace(/\]/g, "\\]")
      .replace(/</g, "\\<")
      .replace(/([`*_~])/g, "\\$1")
      .replace(/\$/g, (m) => (hasPairedDollar ? "\\$" : m));
    const anchor = h.slug || encodeURIComponent(safeLabel);
    return `${indent}- [${safeLabel}](#${anchor})`;
  });
  const block = `${TOC_START_MARKER}${eol}${tocLines.join(eol)}${eol}${TOC_END_MARKER}`;

  // Scan lines skipping fenced code blocks, indented code blocks, display math, GFM tables, and HTML blocks/comments
  const fence = createFenceState();
  const indentState = createIndentedCodeState();
  const htmlComment = createHtmlCommentBlockState();
  const htmlBlock = createHtmlBlockState();
  const displayMath = createDisplayMathState();
  const multilineInline = createMultilineInlineState();
  let inGfmTable = false;
  let tocStartLine = -1;
  let tocEndLine = -1;
  let placeholderLine = -1;

  for (let i = fmEnd; i < lines.length; i += 1) {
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
      resetMultilineInlineState(multilineInline);
      inGfmTable = false;
      continue;
    }
    if (fence.inFence) continue;
    if (inGfmTable && isGfmTableTerminatorLine(line)) {
      inGfmTable = false;
    }
    const lineIndent = countLeadingIndentColumns(line);
    const activeListIndent = indentState.inList
      ? deepestListIndentAtOrBelow(indentState.listIndents, lineIndent, 0)
      : 0;
    const codeThreshold = activeListIndent > 0 ? activeListIndent + 4 : 4;
    const isIndentedCodeCandidate =
      lineIndent >= codeThreshold &&
      (indentState.inIndentedCode || indentState.canStartIndentedCode);
    if (!inGfmTable && !isIndentedCodeCandidate && multilineInline.activeKind === "none") {
      if (tocStartLine < 0 && TOC_START_LINE_RE.test(line)) {
        tocStartLine = i;
        resetIndentedCodeStateAfterBlock(indentState, false);
        resetMultilineInlineState(multilineInline);
        continue;
      }
      if (tocStartLine >= 0 && tocEndLine < 0 && TOC_END_LINE_RE.test(line)) {
        tocEndLine = i;
        break;
      }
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

    const inlinePart = partitionLineForMultilineInline(line, multilineInline, lines, i, {
      comments: true,
      tags: true,
      math: true,
    });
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
const LINK_PAREN_L1 = "\\((?:\\\\.|[^()\\\\\\s])*\\)";
const LINK_PAREN_L2 = `\\((?:\\\\.|${LINK_PAREN_L1}|[^()\\\\\\s])*\\)`;
const LINK_BARE_TARGET = `(?:\\\\.|${LINK_PAREN_L2}|[^()\\\\\\s])+`;
const LINK_TARGET_INNER = `(?:<((?:\\\\.|[^<>\\\\\\r\\n])*)>|(${LINK_BARE_TARGET}))`;
const LINK_TITLE_OPT =
  "(?:\\s+(?:\"(?:\\\\.|[^\"\\\\\\r\\n])*\"|'(?:\\\\.|[^'\\\\\\r\\n])*'|\\((?:\\\\.|[^()\\\\\\r\\n])*\\)))?";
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
    "|(?<mathStart>\\$)" +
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
// 1. Inline math (`$`, matched linearly via findInlineMathSpanEnd) — skipped
// 2. Inline HTML comments (`<!-- ... -->`, resolved linearly via indexOf) — skipped
// 3. Inline Markdown image/link (!?[label](target "title"))
// 4. CommonMark autolinks — skipped
// 5. Raw HTML tags (parsed linearly via parseCommonMarkHtmlTagAt; extracts <img src="...">)
// 6. WikiLink ([[Target#Heading|Alias]])
// 7. Full/collapsed reference link/image (!?[label][id] or ![label][])
// 8. Shortcut reference link/image (!?[id])
const EXTRACT_LINE_TOKEN_RE = new RegExp(
  "(?<mathStart>\\$)" +
    `|(?<htmlComment><!--)` +
    `|(?<inlineBang>!?)\\[(?<inlineLabel>${LINK_LABEL_INNER})\\]\\(\\s*(?:<(?<inlineAngle>(?:\\\\.|[^<>\\\\\\r\\n])*)>|(?<inlineBare>${LINK_BARE_TARGET}))${LINK_TITLE_OPT}\\s*\\)` +
    `|(?<autolink>${CM_AUTOLINK_TOKEN})` +
    `|(?<htmlTagStart><(?=[A-Za-z/]))` +
    `|\\[\\[(?<wiki>[^[\\]\\r\\n]+)\\]\\](?!\\()` +
    `|(?<refBang>!?)\\[(?<refLabel>${LINK_LABEL_INNER})\\]\\[(?<refId>(?:\\\\.|[^[\\]\\\\\\r\\n])*)\\](?!\\()` +
    `|(?<shortBang>!?)\\[(?!\\^)(?<shortId>(?:\\\\.|[^[\\]\\\\\\r\\n])+)\\](?![(\\[])`,
  "gi",
);

/**
 * Masks inline math (`$...$`, `$$...$$`) and inline HTML comments (`<!-- ... -->`) in strictly O(n)
 * time so nested image scanners inside link labels never extract images inside comments or math.
 */
function maskInlineCommentsAndMath(text: string): string {
  if (!text.includes("$") && !text.includes("<!--")) return text;
  const mathScanner = createInlineMathScanner();
  const noMoreCommentClose = { value: false };
  let out = "";
  let i = 0;
  const len = text.length;
  while (i < len) {
    if (text[i] === "$") {
      const mathRes = findInlineMathSpanEnd(text, i, mathScanner);
      if (mathRes.end >= 0) {
        out += " ".repeat(mathRes.end - i);
        i = mathRes.end;
      } else {
        out += text.slice(i, mathRes.advance);
        i = mathRes.advance;
      }
      continue;
    }
    if (text.startsWith("<!--", i) && !isEscapedAt(text, i)) {
      const commentEnd = findInlineHtmlCommentEnd(text, i, noMoreCommentClose);
      if (commentEnd >= 0) {
        out += " ".repeat(commentEnd - i);
        i = commentEnd;
        continue;
      }
    }
    out += text[i];
    i += 1;
  }
  return out;
}

function stripHtmlBlockLineContainer(
  rawLine: string,
  minIndent: number,
  quoteDepth: number,
): string {
  let cur = rawLine;
  let colBase = 0;
  if (minIndent > 0 && rawLine.trim() !== "") {
    cur = stripLeadingIndentCols(rawLine, minIndent);
    colBase = minIndent;
  }
  if (quoteDepth > 0) {
    const q = stripBlockquotePrefixes(cur, quoteDepth, colBase);
    if (q.depth > 0) cur = q.rest;
  }
  return cur;
}

function findRawTextCloseTagEnd(lowerHtml: string, fromIdx: number, tagName: string): number {
  const needle = `</${tagName}`;
  let scan = fromIdx;
  while (scan < lowerHtml.length) {
    const idx = lowerHtml.indexOf(needle, scan);
    if (idx < 0) return -1;
    let end = idx + needle.length;
    while (
      end < lowerHtml.length &&
      (lowerHtml[end] === " " ||
        lowerHtml[end] === "\t" ||
        lowerHtml[end] === "\n" ||
        lowerHtml[end] === "\r")
    ) {
      end += 1;
    }
    if (end < lowerHtml.length && lowerHtml[end] === ">") {
      return end + 1;
    }
    scan = idx + 2;
  }
  return -1;
}

/**
 * Strictly O(n) state-aware scanner for contiguous Type-6/7 HTML blocks:
 * skips multiline `<!-- ... -->` comments and `<script>` / `<style>` rawtext blocks,
 * and parses multiline `<img\n  src="..."\n  alt="...">` tags with accurate 1-based line numbers.
 */
function extractHtmlImagesFromBlockChunk(
  chunkLines: Array<{ lineIdx: number; text: string }>,
  refs: ExtractedReference[],
): void {
  if (chunkLines.length === 0) return;
  const lineStarts: number[] = [];
  let offset = 0;
  for (let k = 0; k < chunkLines.length; k += 1) {
    lineStarts.push(offset);
    offset += chunkLines[k].text.length + 1;
  }
  const joined = chunkLines.map((l) => l.text).join("\n");
  if (!joined.includes("<")) return;

  let cursor = 0;
  let linePtr = 0;
  let lowerJoined: string | null = null;
  const noMoreCommentClose = { value: false };

  const lineNumberAt = (pos: number): number => {
    while (linePtr + 1 < lineStarts.length && lineStarts[linePtr + 1] <= pos) {
      linePtr += 1;
    }
    return chunkLines[linePtr].lineIdx + 1;
  };

  while (cursor < joined.length) {
    const ltIdx = joined.indexOf("<", cursor);
    if (ltIdx < 0) break;
    if (joined.startsWith("<!--", ltIdx)) {
      const commentEnd = findInlineHtmlCommentEnd(joined, ltIdx, noMoreCommentClose);
      if (commentEnd < 0) break;
      cursor = commentEnd;
      continue;
    }
    const tag = parseCommonMarkHtmlTagAt(joined, ltIdx, { allowNewlines: true });
    if (!tag) {
      cursor = ltIdx + 1;
      continue;
    }
    const name = tag.tagName.toLowerCase();
    if (tag.kind === "open" && !tag.selfClosing && (name === "script" || name === "style")) {
      if (lowerJoined === null) lowerJoined = joined.toLowerCase();
      const closeEnd = findRawTextCloseTagEnd(lowerJoined, tag.end, name);
      if (closeEnd < 0) break;
      cursor = closeEnd;
      continue;
    }
    if (tag.kind === "open" && name === "img") {
      const target = (tag.attrs.get("src") ?? "").trim();
      if (target) {
        refs.push({
          kind: "image",
          target,
          line: lineNumberAt(ltIdx),
          raw: joined.slice(ltIdx, tag.end),
        });
      }
    }
    cursor = tag.end;
  }
}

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

const INNER_LINK_CHECK_RE = new RegExp(
  `(?<autolink>${CM_AUTOLINK_TOKEN})` +
    `|(?<htmlTagStart><(?=[A-Za-z/]))` +
    `|(?<inlineBang>!?)\\[(?<inlineLabel>${LINK_LABEL_INNER})\\]\\(\\s*${LINK_TARGET_INNER}${LINK_TITLE_OPT}\\s*\\)` +
    `|(?<refBang>!?)\\[(?<refLabel>${LINK_LABEL_INNER})\\]\\[(?<refId>(?:\\\\.|[^[\\]\\\\\\r\\n])*)\\](?!\\()` +
    `|(?<shortBang>!?)\\[(?!\\^)(?<shortId>(?:\\\\.|[^[\\]\\\\\\r\\n])+)\\](?![(\\[])`,
  "g",
);

/**
 * Checks CommonMark §6.3 link-nesting prohibition in linear time:
 * returns true if `label` (with code spans already sentinel-masked) contains a live inline or
 * defined reference link outside inline comments, math, HTML tags, and images.
 */
function labelContainsMarkdownLink(
  label: string,
  refDefs: ReadonlyMap<string, string>,
  restoreCode: (text: string) => string,
): boolean {
  if (!label.includes("[")) return false;
  const cleanLabel = maskInlineCommentsAndMath(label);
  if (!cleanLabel.includes("[")) return false;
  INNER_LINK_CHECK_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = INNER_LINK_CHECK_RE.exec(cleanLabel)) !== null) {
    const groups = m.groups ?? {};
    if (groups.autolink !== undefined) {
      if (isEscapedAt(cleanLabel, m.index)) {
        INNER_LINK_CHECK_RE.lastIndex = m.index + 1;
      }
      continue;
    }
    if (groups.htmlTagStart !== undefined) {
      if (isEscapedAt(cleanLabel, m.index)) {
        INNER_LINK_CHECK_RE.lastIndex = m.index + 1;
        continue;
      }
      const tag = parseCommonMarkHtmlTagAt(cleanLabel, m.index, { allowNewlines: false });
      INNER_LINK_CHECK_RE.lastIndex = tag ? tag.end : m.index + 1;
      continue;
    }
    if (isEscapedAt(cleanLabel, m.index)) {
      INNER_LINK_CHECK_RE.lastIndex = m.index + 1;
      continue;
    }
    if (groups.inlineLabel !== undefined) {
      if (groups.inlineBang !== "!") return true;
      continue;
    }
    if (groups.refLabel !== undefined && groups.refId !== undefined) {
      if (groups.refBang === "!") continue;
      const key = normalizeMarkdownRefLabel(restoreCode(groups.refId || groups.refLabel));
      if (refDefs.size > 0 && refDefs.has(key)) return true;
      INNER_LINK_CHECK_RE.lastIndex = m.index + 1;
      continue;
    }
    if (groups.shortId !== undefined) {
      if (groups.shortBang === "!") continue;
      const key = normalizeMarkdownRefLabel(restoreCode(groups.shortId));
      if (refDefs.size > 0 && refDefs.has(key)) return true;
      INNER_LINK_CHECK_RE.lastIndex = m.index + 1;
    }
  }
  return false;
}

function protectCodeSpansWithPlaceholders(line: string): {
  masked: string;
  sentinel: string;
  restore: (text: string) => string;
} {
  const spans = findInlineCodeAndMathSpans(line).filter((s) => s.kind === "code");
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
export function preprocessWikiLinks(
  markdown: string,
  precomputedDefinedRefLabels?: ReadonlySet<string>,
  options?: { skipFrontmatter?: boolean },
): string {
  if (!markdown || !markdown.includes("[[")) return markdown;
  const lineEnding = markdown.includes("\r\n") ? "\r\n" : "\n";
  const lines = markdown.split(/\r?\n/);
  const startLine = options?.skipFrontmatter === false ? 0 : findFrontmatterEndLine(lines);
  const definedRefLabels =
    precomputedDefinedRefLabels ?? collectDefinedMarkdownRefLabels(lines, startLine).labels;
  const fence = createFenceState();
  const indentState = createIndentedCodeState();
  const htmlComment = createHtmlCommentBlockState();
  const htmlBlock = createHtmlBlockState();
  const displayMath = createDisplayMathState();
  const multilineInline = createMultilineInlineState();
  let inGfmTable = false;

  const rewriteSegment = (seg: string, sentinel: string) =>
    seg.replace(/\[\[([^[\]\r\n]+)\]\](?!\()/g, (whole, body: string, offset: number, full: string) => {
      if (isEscapedAt(full, offset)) return whole;
      // Do not rewrite `![[Note]]` into `![Note](folio-wikilink://...)` which renders as a broken <img>
      if (offset > 0 && full[offset - 1] === "!" && !isEscapedAt(full, offset - 1)) {
        return whole;
      }
      const clean = body.trim();
      if (!clean || clean.toUpperCase() === "TOC") return whole;
      const pipeIdx = clean.indexOf("|");
      const targetPart = (
        pipeIdx >= 0 ? clean.slice(0, pipeIdx).replace(/\\$/, "") : clean
      ).trim();
      const aliasPart = (pipeIdx >= 0 ? clean.slice(pipeIdx + 1) : "").trim();
      // Never encode a code-span sentinel into a WikiLink target URL (e.g. `[[`API`]]`)
      if (!targetPart || (sentinel && targetPart.includes(sentinel))) return whole;
      const rawDisplay = aliasPart || targetPart;
      // Escape a trailing odd run of backslashes so `[Alias\](...)` does not escape the closing `]`
      const display = rawDisplay.replace(/\\+$/, (runs) =>
        runs.length % 2 === 1 ? `${runs}\\` : runs,
      );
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
    const mathScanner = createInlineMathScanner();
    let match: RegExpExecArray | null;
    while ((match = WIKILINK_PROTECTED_TOKEN_RE.exec(masked)) !== null) {
      const groups = match.groups ?? {};
      if (groups.mathStart !== undefined) {
        const mathRes = findInlineMathSpanEnd(masked, match.index, mathScanner);
        if (mathRes.end < 0) {
          WIKILINK_PROTECTED_TOKEN_RE.lastIndex = mathRes.advance;
          continue;
        }
        if (match.index > cursor) {
          out += rewriteSegment(masked.slice(cursor, match.index), sentinel);
        }
        out += masked.slice(match.index, mathRes.end);
        cursor = mathRes.end;
        WIKILINK_PROTECTED_TOKEN_RE.lastIndex = mathRes.end;
        continue;
      }

      const firstCh = match[0][0];
      if (
        (firstCh === "[" || firstCh === "!" || firstCh === "<") &&
        isEscapedAt(masked, match.index)
      ) {
        WIKILINK_PROTECTED_TOKEN_RE.lastIndex = match.index + 1;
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
        inGfmTable = false;
        resetMultilineInlineState(multilineInline);
        outLines.push(line);
        continue;
      }
    }
    if (!fence.inFence && !displayMath.inMath && htmlComment.inComment) {
      if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) {
        inGfmTable = false;
        outLines.push(line);
        continue;
      }
    }
    if (!fence.inFence && !htmlComment.inComment && displayMath.inMath) {
      if (advanceDisplayMathState(line, displayMath, indentState)) {
        inGfmTable = false;
        outLines.push(line);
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
      resetMultilineInlineState(multilineInline);
      outLines.push(line);
      continue;
    }
    if (fence.inFence) {
      inGfmTable = false;
      outLines.push(line);
      continue;
    }

    if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) {
      inGfmTable = false;
      resetMultilineInlineState(multilineInline);
      outLines.push(line);
      continue;
    }
    if (advanceCommonMarkHtmlBlockState(line, htmlBlock, indentState) !== 0) {
      inGfmTable = false;
      resetMultilineInlineState(multilineInline);
      outLines.push(line);
      continue;
    }
    if (advanceDisplayMathState(line, displayMath, indentState)) {
      inGfmTable = false;
      resetMultilineInlineState(multilineInline);
      outLines.push(line);
      continue;
    }
    if (inGfmTable && isGfmTableTerminatorLine(line)) {
      inGfmTable = false;
      indentState.inParagraph = false;
      indentState.canStartIndentedCode = true;
    }
    if (advanceIndentedCodeState(line, indentState)) {
      inGfmTable = false;
      resetMultilineInlineState(multilineInline);
      outLines.push(line);
      continue;
    }
    if (!inGfmTable && idx + 1 < lines.length && isGfmTableStart(line, lines[idx + 1])) {
      inGfmTable = true;
    }

    // Parse reference link definitions BEFORE multiline inline partitioning so a ref def
    // title containing `"<!--"` or `"$"` never poisons multiline inline state, and `[[...]]` inside ref defs stays untouched.
    if (multilineInline.activeKind === "none") {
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

    const inlinePart = partitionLineForMultilineInline(line, multilineInline, lines, idx, {
      comments: true,
      tags: true,
      math: true,
    });
    if (inlinePart.skipEntireLine) {
      outLines.push(line);
      continue;
    }

    if (
      !inlinePart.prefixVerbatim &&
      !inlinePart.suffixVerbatim &&
      multilineInline.activeKind === "none"
    ) {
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
  const clean = target
    .trim()
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .replace(/^(?:\.\/|\/)+/, "");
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
  const multilineInline = createMultilineInlineState();
  let inGfmTableExtract = false;

  // Pass 1: identify active prose lines and contiguous Type 6/7 raw HTML block chunks, and collect ref-link defs
  type ActiveScanItem =
    | { kind: "prose"; lineIdx: number; text: string }
    | { kind: "htmlBlock"; blockSeq: number; lines: Array<{ lineIdx: number; text: string }> };
  const activeItems: ActiveScanItem[] = [];
  let currentHtmlItem: Extract<ActiveScanItem, { kind: "htmlBlock" }> | null = null;
  const pushHtmlBlockLine = (lineIdx: number, rawLine: string) => {
    const seq = htmlBlock.blockSeq ?? 0;
    const text = stripHtmlBlockLineContainer(
      rawLine,
      htmlBlock.minIndent ?? 0,
      htmlBlock.quoteDepth ?? 0,
    );
    if (!currentHtmlItem || currentHtmlItem.blockSeq !== seq) {
      currentHtmlItem = { kind: "htmlBlock", blockSeq: seq, lines: [] };
      activeItems.push(currentHtmlItem);
    }
    currentHtmlItem.lines.push({ lineIdx, text });
  };
  const refDefs = new Map<string, string>();
  const refDefLineIndices = new Set<number>();

  for (let i = startLine; i < lines.length; i += 1) {
    const rawLine = lines[i];
    if (htmlBlock.type !== 0) {
      const activeType = advanceCommonMarkHtmlBlockState(rawLine, htmlBlock, indentState);
      if (activeType !== 0) {
        inGfmTableExtract = false;
        if (activeType === 6 || activeType === 7) {
          pushHtmlBlockLine(i, rawLine);
        } else {
          currentHtmlItem = null;
        }
        resetMultilineInlineState(multilineInline);
        continue;
      }
      currentHtmlItem = null;
    }
    if (!fence.inFence && !displayMath.inMath && htmlComment.inComment) {
      if (advanceHtmlCommentBlockState(rawLine, htmlComment, indentState)) {
        inGfmTableExtract = false;
        continue;
      }
    }
    if (!fence.inFence && !htmlComment.inComment && displayMath.inMath) {
      if (advanceDisplayMathState(rawLine, displayMath, indentState)) {
        inGfmTableExtract = false;
        continue;
      }
    }
    if (
      !displayMath.inMath &&
      !htmlComment.inComment &&
      updateFenceState(rawLine, fence, {
        allowListIndent: indentState.inList,
        listContentIndent: indentState.listContentIndent,
        maxListContentIndent: indentState.maxListContentIndent,
        listIndents: indentState.listIndents,
        indentState,
      })
    ) {
      inGfmTableExtract = false;
      syncIndentedCodeStateAfterFence(indentState, fence);
      resetMultilineInlineState(multilineInline);
      currentHtmlItem = null;
      continue;
    }
    if (fence.inFence) {
      inGfmTableExtract = false;
      continue;
    }

    if (advanceHtmlCommentBlockState(rawLine, htmlComment, indentState)) {
      inGfmTableExtract = false;
      resetMultilineInlineState(multilineInline);
      currentHtmlItem = null;
      continue;
    }
    const openedHtmlType = advanceCommonMarkHtmlBlockState(rawLine, htmlBlock, indentState);
    if (openedHtmlType !== 0) {
      inGfmTableExtract = false;
      if (openedHtmlType === 6 || openedHtmlType === 7) {
        pushHtmlBlockLine(i, rawLine);
      } else {
        currentHtmlItem = null;
      }
      resetMultilineInlineState(multilineInline);
      continue;
    }
    currentHtmlItem = null;
    if (advanceDisplayMathState(rawLine, displayMath, indentState)) {
      inGfmTableExtract = false;
      resetMultilineInlineState(multilineInline);
      continue;
    }
    if (inGfmTableExtract && isGfmTableTerminatorLine(rawLine)) {
      inGfmTableExtract = false;
      indentState.inParagraph = false;
      indentState.canStartIndentedCode = true;
    }
    if (advanceIndentedCodeState(rawLine, indentState)) {
      inGfmTableExtract = false;
      resetMultilineInlineState(multilineInline);
      continue;
    }
    if (!inGfmTableExtract && i + 1 < lines.length && isGfmTableStart(rawLine, lines[i + 1])) {
      inGfmTableExtract = true;
    }

    // Parse reference link definitions BEFORE multiline inline partitioning so a ref def
    // title containing `"<!--"` or `"$"` never poisons multiline inline state for subsequent ref defs.
    if (multilineInline.activeKind === "none") {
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

    const inlinePart = partitionLineForMultilineInline(rawLine, multilineInline, lines, i, {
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
      activeItems.push({ kind: "prose", lineIdx: i, text: inlinePart.prose });
    }
  }

  const extractInnerImages = (
    label: string,
    lineNumber: number,
    restoreCode: (text: string) => string,
    sentinel: string,
  ) => {
    const cleanLabel = maskInlineCommentsAndMath(label);
    if (cleanLabel.includes("![")) {
      INNER_IMAGE_RE.lastIndex = 0;
      let innerMatch: RegExpExecArray | null;
      while ((innerMatch = INNER_IMAGE_RE.exec(cleanLabel)) !== null) {
        if (isEscapedAt(cleanLabel, innerMatch.index)) {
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
        while ((innerRef = INNER_REF_IMAGE_RE.exec(cleanLabel)) !== null) {
          if (isEscapedAt(cleanLabel, innerRef.index)) {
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
        while ((innerShort = INNER_SHORTCUT_IMAGE_RE.exec(cleanLabel)) !== null) {
          if (isEscapedAt(cleanLabel, innerShort.index)) {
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
    if (cleanLabel.includes("<")) {
      extractHtmlImagesFromText(cleanLabel, lineNumber, restoreCode, sentinel, refs, true);
    }
  };

  // Pass 2: extract inline links/images, HTML <img> (including multiline <img> in Type-6/7 blocks & standalone prose), WikiLinks, and reference-style links/images
  let noMultilineTagCloseBeforeItem = -1;
  const scanTagFragmentQuotes = (
    text: string,
    fromIdx: number,
    initialQuote: '"' | "'" | null,
  ): {
    quote: '"' | "'" | null;
    sawUnquotedGt: boolean;
    sawAnyGt: boolean;
    sawUnquotedLt: boolean;
  } => {
    let quote = initialQuote;
    let sawAnyGt = false;
    for (let p = fromIdx; p < text.length; p += 1) {
      const ch = text[p];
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
  };

  const scanProseSegment = (
    rawLine: string,
    lineIdx: number,
    itemIdx: number,
    inheritedContainer?: MultilineContainerInfo,
  ): {
    jumpedToItemIdx: number;
    trailingText: string;
    container: MultilineContainerInfo;
  } | null => {
    const { masked: cleanLine, sentinel, restore } = protectCodeSpansWithPlaceholders(rawLine);
    EXTRACT_LINE_TOKEN_RE.lastIndex = 0;
    const noMoreCommentClose = { value: false };
    const mathScanner = createInlineMathScanner();
    let m: RegExpExecArray | null;
    while ((m = EXTRACT_LINE_TOKEN_RE.exec(cleanLine)) !== null) {
      const groups = m.groups ?? {};
      if (groups.mathStart !== undefined) {
        const mathRes = findInlineMathSpanEnd(cleanLine, m.index, mathScanner);
        EXTRACT_LINE_TOKEN_RE.lastIndex = mathRes.end >= 0 ? mathRes.end : mathRes.advance;
        continue;
      }

      if (groups.autolink !== undefined) {
        if (isEscapedAt(cleanLine, m.index)) {
          EXTRACT_LINE_TOKEN_RE.lastIndex = m.index + 1;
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
          // Support standalone CommonMark multiline `<img\n  src="...">` & `<a\n  href="...">` tags in strictly O(n) time
          if (itemIdx >= noMultilineTagCloseBeforeItem) {
            const headText = restore(cleanLine.slice(m.index));
            const headScan = scanTagFragmentQuotes(headText, 1, null);
            if (!headScan.sawUnquotedGt && !headScan.sawUnquotedLt) {
              const container =
                inheritedContainer ?? detectMultilineContainer(lines[lineIdx] ?? rawLine);
              const partTexts: string[] = [headText];
              const partItemIndices: number[] = [itemIdx];
              const partOffsets: number[] = [0];
              let totalLen = headText.length + 1;
              let endBlockIdx = itemIdx;
              let prevLineIdx = lineIdx;
              let quote = headScan.quote;
              let sawAnyGt = headScan.sawAnyGt;
              let stoppedByNestedLt = false;

              for (let k = itemIdx + 1; k < activeItems.length; k += 1) {
                const nextItem = activeItems[k];
                if (
                  nextItem.kind !== "prose" ||
                  refDefLineIndices.has(nextItem.lineIdx) ||
                  nextItem.lineIdx !== prevLineIdx + 1
                ) {
                  break;
                }
                const stripped = stripMultilineContainer(
                  nextItem.text,
                  container.minIndent,
                  container.quoteDepth,
                  container.quoteDepth > 0,
                );
                if (
                  !stripped.ok ||
                  stripped.probe.trim() === "" ||
                  isInlineCommentBlockInterrupt(stripped.probe)
                ) {
                  break;
                }
                const lineScan = scanTagFragmentQuotes(stripped.probe, 0, quote);
                if (lineScan.sawUnquotedLt) {
                  stoppedByNestedLt = true;
                  break;
                }
                partOffsets.push(totalLen);
                partTexts.push(stripped.probe);
                partItemIndices.push(k);
                totalLen += stripped.probe.length + 1;
                endBlockIdx = k;
                prevLineIdx = nextItem.lineIdx;
                quote = lineScan.quote;
                if (lineScan.sawAnyGt) sawAnyGt = true;
                if (lineScan.sawUnquotedGt) {
                  break;
                }
              }

              if (partTexts.length > 1) {
                const joined = partTexts.join("\n");
                const multiTag = parseCommonMarkHtmlTagAt(joined, 0, { allowNewlines: true });
                if (multiTag) {
                  if (multiTag.kind === "open" && multiTag.tagName.toLowerCase() === "img") {
                    const target = (multiTag.attrs.get("src") ?? "").trim();
                    if (target) {
                      refs.push({
                        kind: "image",
                        target,
                        line: lineIdx + 1,
                        raw: joined.slice(0, multiTag.end),
                      });
                    }
                  }
                  let endPart = partOffsets.length - 1;
                  while (endPart > 0 && partOffsets[endPart] >= multiTag.end) {
                    endPart -= 1;
                  }
                  const localEnd = multiTag.end - partOffsets[endPart];
                  const trailingText = partTexts[endPart].slice(localEnd);
                  return {
                    jumpedToItemIdx: partItemIndices[endPart],
                    trailingText,
                    container,
                  };
                }
                if (!sawAnyGt && !stoppedByNestedLt) {
                  noMultilineTagCloseBeforeItem = endBlockIdx + 1;
                }
              }
            }
          }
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
        // CommonMark §6.3: links cannot contain other links; rewind past '[' so inner link(s) match instead
        if (bang !== "!" && labelContainsMarkdownLink(label, refDefs, restore)) {
          EXTRACT_LINE_TOKEN_RE.lastIndex = m.index + 1;
          continue;
        }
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
        if (m.index > 0 && cleanLine[m.index - 1] === "!" && !isEscapedAt(cleanLine, m.index - 1)) {
          continue;
        }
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
        if (target !== undefined) {
          if (groups.refBang !== "!" && labelContainsMarkdownLink(groups.refLabel, refDefs, restore)) {
            EXTRACT_LINE_TOKEN_RE.lastIndex = m.index + 1;
            continue;
          }
          if (groups.refBang !== "!") {
            extractInnerImages(groups.refLabel, lineIdx + 1, restore, sentinel);
          }
          if (target) {
            refs.push({
              kind: groups.refBang === "!" ? "image" : "link",
              target,
              line: lineIdx + 1,
              raw: restore(m[0]),
            });
          }
        } else {
          // Unresolved [label][id]: rewind past '[' so nested images/links/HTML <img> inside label are still extracted
          EXTRACT_LINE_TOKEN_RE.lastIndex = m.index + 1;
        }
        continue;
      }

      if (groups.shortId !== undefined) {
        const key = normalizeMarkdownRefLabel(restore(groups.shortId));
        const target = refDefs.size > 0 ? refDefs.get(key) : undefined;
        if (target !== undefined) {
          if (target) {
            refs.push({
              kind: groups.shortBang === "!" ? "image" : "link",
              target,
              line: lineIdx + 1,
              raw: restore(m[0]),
            });
          }
        } else {
          // Unresolved [text]: rewind past '[' so nested <img src="..."> or inner syntax isn't swallowed
          EXTRACT_LINE_TOKEN_RE.lastIndex = m.index + 1;
        }
      }
    }
    return null;
  };

  for (let itemIdx = 0; itemIdx < activeItems.length; itemIdx += 1) {
    const item = activeItems[itemIdx];
    if (item.kind === "htmlBlock") {
      extractHtmlImagesFromBlockChunk(item.lines, refs);
      continue;
    }
    if (refDefLineIndices.has(item.lineIdx)) continue;
    let curItemIdx = itemIdx;
    let curLineIdx = item.lineIdx;
    let curText = item.text;
    let curContainer: MultilineContainerInfo | undefined;
    while (curText) {
      const jumped = scanProseSegment(curText, curLineIdx, curItemIdx, curContainer);
      if (!jumped) break;
      itemIdx = jumped.jumpedToItemIdx;
      curItemIdx = jumped.jumpedToItemIdx;
      const landed = activeItems[curItemIdx];
      curLineIdx = landed && landed.kind === "prose" ? landed.lineIdx : curLineIdx;
      curText = jumped.trailingText;
      curContainer = jumped.container;
    }
  }
  return refs;
}

function isExternalHref(href: string): boolean {
  const trimmed = href.trim();
  if (/^(?:\/\/|#)/.test(trimmed)) return true;
  if (/^file:/i.test(trimmed)) return false;
  // RFC 3986 scheme with 2+ chars (excludes 1-letter Windows drive paths like `C:\...`)
  return /^[A-Za-z][A-Za-z0-9+.-]+:/.test(trimmed);
}

function stripLocalLinkFragmentAndQuery(target: string): string {
  const trimmed = target.trim();
  const hashIdx = trimmed.indexOf("#");
  const withoutHash = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
  // Preserve Windows verbatim prefix `\\?\` when stripping query parameters
  const queryStart = withoutHash.startsWith("\\\\?\\") ? 4 : 0;
  const qIdx = withoutHash.indexOf("?", queryStart);
  return qIdx >= 0 ? withoutHash.slice(0, qIdx) : withoutHash;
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
      if ((ref.kind !== "image" && ref.kind !== "link") || isExternalHref(ref.target)) continue;
      const targetPath = ref.kind === "link" ? stripLocalLinkFragmentAndQuery(ref.target) : ref.target;
      if (!targetPath) continue;
      const resolved = resolveWorkspaceAssetPath(workspaceRoot, fromPath, targetPath);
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
      const cleanTarget = stripLocalLinkFragmentAndQuery(ref.target);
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
        const cleanTarget = stripLocalLinkFragmentAndQuery(ref.target);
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
