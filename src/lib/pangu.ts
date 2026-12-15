import {
  advanceCommonMarkHtmlBlockState,
  advanceDisplayMathState,
  advanceHtmlCommentBlockState,
  advanceIndentedCodeState,
  collectDefinedMarkdownRefLabels,
  createDisplayMathState,
  createFenceState,
  createHtmlBlockState,
  createHtmlCommentBlockState,
  createIndentedCodeState,
  createInlineMathScanner,
  createMultilineInlineState,
  findFrontmatterEndLine,
  findInlineCodeAndMathSpans,
  findInlineMathSpanEnd,
  isEscapedAt,
  markReferenceLinkDefConsumed,
  normalizeMarkdownRefLabel,
  parseCommonMarkHtmlTagAt,
  partitionLineForMultilineInline,
  resetMultilineInlineState,
  syncIndentedCodeStateAfterFence,
  updateFenceState,
} from "./markdownCore";

export interface PanguResult {
  text: string;
  changes: number;
  changed: boolean;
}

const CJK =
  "[\\u2e80-\\u2eff\\u2f00-\\u2fdf\\u3040-\\u309f\\u30a0-\\u30ff\\u3100-\\u312f\\u3200-\\u32ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff]";

const CJK_BEFORE_ANS = new RegExp(`(${CJK})([A-Za-z0-9])`, "g");
const ANS_BEFORE_CJK = new RegExp(`([A-Za-z0-9%])(${CJK})`, "g");
const CJK_BEFORE_OPEN_PAREN = new RegExp(`(${CJK})(\\([A-Za-z0-9])`, "g");
const CLOSE_PAREN_BEFORE_CJK = new RegExp(`([A-Za-z0-9%]\\))(${CJK})`, "g");

function spacePlainSegment(segment: string): { text: string; changes: number } {
  let changes = 0;
  let out = segment;

  const apply = (pattern: RegExp) => {
    out = out.replace(pattern, (_match, left: string, right: string) => {
      changes += 1;
      return `${left} ${right}`;
    });
  };

  apply(CJK_BEFORE_ANS);
  apply(ANS_BEFORE_CJK);
  apply(CJK_BEFORE_OPEN_PAREN);
  apply(CLOSE_PAREN_BEFORE_CJK);

  return { text: out, changes };
}

function protectExactCodeSpans(line: string): {
  masked: string;
  restore: (text: string) => string;
} {
  const spans = findInlineCodeAndMathSpans(line).filter((s) => s.kind === "code");
  if (spans.length === 0) {
    return { masked: line, restore: (text) => text };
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
    restore: (text: string) =>
      text.replace(restoreRe, (_m, idxStr: string) => originals[Number(idxStr)] ?? ""),
  };
}

const PANGU_BRACKET_L1 = "\\[(?:\\\\.|[^\\[\\]\\\\\\n])*\\]";
const PANGU_BRACKET_L2 = `\\[(?:\\\\.|${PANGU_BRACKET_L1}|[^\\[\\]\\\\\\n])*\\]`;
const PANGU_LABEL_INNER = `(?:\\\\.|${PANGU_BRACKET_L2}|[^\\[\\]\\\\\\n])*`;
const PANGU_LINK_TITLE_OPT =
  "(?:\\s+(?:\"(?:\\\\.|[^\"\\\\\\n])*\"|'(?:\\\\.|[^'\\\\\\n])*'|\\((?:\\\\.|[^()\\\\\\n])*\\)))?";
const PANGU_PAREN_L1 = "\\((?:\\\\.|[^()\\\\\\s])*\\)";
const PANGU_PAREN_L2 = `\\((?:\\\\.|${PANGU_PAREN_L1}|[^()\\\\\\s])*\\)`;
const PANGU_URL_INNER =
  `\\s*(?:<(?:\\\\.|[^<>\\\\\\n])*>|(?:\\\\.|${PANGU_PAREN_L2}|[^()\\\\\\s])+)${PANGU_LINK_TITLE_OPT}\\s*`;
// Stop bare URLs before whitespace, quotes, emphasis/code delimiters, sentinels, or CJK/fullwidth punctuation (keep CJK ideographs valid in IRIs)
const PANGU_BARE_URL_STOP = "\\s)>\\]\"'`*~$<\\uE000-\\uE00F\\u3000-\\u303f\\uff00-\\uffef";
const PANGU_BARE_HTTP_RE = `https?:\\/\\/(?:\\([^()${PANGU_BARE_URL_STOP}]*\\)|[^(${PANGU_BARE_URL_STOP}])+`;
const PANGU_BARE_WWW_RE =
  `(?<![A-Za-z0-9_.-])www\\.[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)+(?:\\([^()${PANGU_BARE_URL_STOP}]*\\)|[^(${PANGU_BARE_URL_STOP}])*`;
const PANGU_BARE_MAILTO_RE = `mailto:[^${PANGU_BARE_URL_STOP}]+`;
const PANGU_AUTOLINK_RE =
  "<[A-Za-z][A-Za-z0-9+.-]{1,31}:[^\\s<>\\r\\n]*>" +
  "|<[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*>";
const PANGU_INLINE_COMMENT_START = "<!--";

function findPanguInlineCommentEnd(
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

// Non-recursive protected tokens inside simple image alt text (inline math, URLs, HTML comments/tags)
const INLINE_SIMPLE_LABEL_RE = new RegExp(
  "\\$" +
    `|${PANGU_INLINE_COMMENT_START}` +
    `|${PANGU_AUTOLINK_RE}` +
    `|${PANGU_BARE_HTTP_RE}` +
    `|${PANGU_BARE_WWW_RE}` +
    `|${PANGU_BARE_MAILTO_RE}` +
    "|<(?=[A-Za-z/])",
  "g",
);

function spaceSimpleLabel(label: string): { text: string; changes: number } {
  let result = "";
  let totalChanges = 0;
  let cursor = 0;
  const noMoreCommentClose = { value: false };
  const mathScanner = createInlineMathScanner();

  INLINE_SIMPLE_LABEL_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INLINE_SIMPLE_LABEL_RE.exec(label)) !== null) {
    if (match[0] === "$") {
      const mathRes = findInlineMathSpanEnd(label, match.index, mathScanner);
      if (mathRes.end < 0) {
        INLINE_SIMPLE_LABEL_RE.lastIndex = mathRes.advance;
        continue;
      }
      if (match.index > cursor) {
        const spaced = spacePlainSegment(label.slice(cursor, match.index));
        result += spaced.text;
        totalChanges += spaced.changes;
      }
      result += label.slice(match.index, mathRes.end);
      cursor = mathRes.end;
      INLINE_SIMPLE_LABEL_RE.lastIndex = mathRes.end;
      continue;
    }
    if (match[0][0] === "<" && isEscapedAt(label, match.index)) {
      INLINE_SIMPLE_LABEL_RE.lastIndex = match.index + 1;
      continue;
    }
    if (match[0] === "<!--") {
      const commentEnd = findPanguInlineCommentEnd(label, match.index, noMoreCommentClose);
      if (commentEnd < 0) {
        INLINE_SIMPLE_LABEL_RE.lastIndex = match.index + 4;
        continue;
      }
      if (match.index > cursor) {
        const spaced = spacePlainSegment(label.slice(cursor, match.index));
        result += spaced.text;
        totalChanges += spaced.changes;
      }
      result += label.slice(match.index, commentEnd);
      cursor = commentEnd;
      INLINE_SIMPLE_LABEL_RE.lastIndex = commentEnd;
      continue;
    }
    if (match[0] === "<") {
      const tag = parseCommonMarkHtmlTagAt(label, match.index, { allowNewlines: false });
      if (!tag) {
        INLINE_SIMPLE_LABEL_RE.lastIndex = match.index + 1;
        continue;
      }
      if (match.index > cursor) {
        const spaced = spacePlainSegment(label.slice(cursor, match.index));
        result += spaced.text;
        totalChanges += spaced.changes;
      }
      result += label.slice(match.index, tag.end);
      cursor = tag.end;
      INLINE_SIMPLE_LABEL_RE.lastIndex = tag.end;
      continue;
    }
    if (match.index > cursor) {
      const spaced = spacePlainSegment(label.slice(cursor, match.index));
      result += spaced.text;
      totalChanges += spaced.changes;
    }
    result += match[0];
    cursor = match.index + match[0].length;
  }

  if (cursor < label.length) {
    const spaced = spacePlainSegment(label.slice(cursor));
    result += spaced.text;
    totalChanges += spaced.changes;
  }

  return { text: result, changes: totalChanges };
}

// Inline protected constructs inside link labels: nested inline/ref/shortcut images, math, URLs, HTML comments/tags
const INLINE_LABEL_RE = new RegExp(
  "\\$" +
    `|${PANGU_INLINE_COMMENT_START}` +
    `|!\\[((?:\\\\.|[^\\]\\\\\\n])*)\\]\\((${PANGU_URL_INNER})\\)` +
    `|!\\[((?:\\\\.|[^\\]\\\\\\n])*)\\]\\[((?:\\\\.|[^\\[\\]\\\\\\n])*)\\](?!\\()` +
    `|!\\[((?:\\\\.|[^\\[\\]\\\\\\n])+)\\](?![(\\[])` +
    `|${PANGU_AUTOLINK_RE}` +
    `|${PANGU_BARE_HTTP_RE}` +
    `|${PANGU_BARE_WWW_RE}` +
    `|${PANGU_BARE_MAILTO_RE}` +
    "|<(?=[A-Za-z/])",
  "g",
);

function spaceLabelSegment(
  label: string,
  definedRefLabels: ReadonlySet<string>,
  restoreCode: (text: string) => string,
): { text: string; changes: number } {
  let result = "";
  let totalChanges = 0;
  let cursor = 0;
  const noMoreCommentClose = { value: false };
  const mathScanner = createInlineMathScanner();

  INLINE_LABEL_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INLINE_LABEL_RE.exec(label)) !== null) {
    if (match[0] === "$") {
      const mathRes = findInlineMathSpanEnd(label, match.index, mathScanner);
      if (mathRes.end < 0) {
        INLINE_LABEL_RE.lastIndex = mathRes.advance;
        continue;
      }
      if (match.index > cursor) {
        const spaced = spacePlainSegment(label.slice(cursor, match.index));
        result += spaced.text;
        totalChanges += spaced.changes;
      }
      result += label.slice(match.index, mathRes.end);
      cursor = mathRes.end;
      INLINE_LABEL_RE.lastIndex = mathRes.end;
      continue;
    }
    if (match[0][0] === "<" && isEscapedAt(label, match.index)) {
      INLINE_LABEL_RE.lastIndex = match.index + 1;
      continue;
    }
    if (match[0] === "<!--") {
      const commentEnd = findPanguInlineCommentEnd(label, match.index, noMoreCommentClose);
      if (commentEnd < 0) {
        INLINE_LABEL_RE.lastIndex = match.index + 4;
        continue;
      }
      if (match.index > cursor) {
        const spaced = spacePlainSegment(label.slice(cursor, match.index));
        result += spaced.text;
        totalChanges += spaced.changes;
      }
      result += label.slice(match.index, commentEnd);
      cursor = commentEnd;
      INLINE_LABEL_RE.lastIndex = commentEnd;
      continue;
    }
    if (match[0] === "<") {
      const tag = parseCommonMarkHtmlTagAt(label, match.index, { allowNewlines: false });
      if (!tag) {
        INLINE_LABEL_RE.lastIndex = match.index + 1;
        continue;
      }
      if (match.index > cursor) {
        const spaced = spacePlainSegment(label.slice(cursor, match.index));
        result += spaced.text;
        totalChanges += spaced.changes;
      }
      result += label.slice(match.index, tag.end);
      cursor = tag.end;
      INLINE_LABEL_RE.lastIndex = tag.end;
      continue;
    }
    if (match[5] !== undefined) {
      if (
        definedRefLabels.size === 0 ||
        !definedRefLabels.has(normalizeMarkdownRefLabel(restoreCode(match[5])))
      ) {
        if (match.index > cursor) {
          const spaced = spacePlainSegment(label.slice(cursor, match.index));
          result += spaced.text;
          totalChanges += spaced.changes;
        }
        result += "![";
        cursor = match.index + 2;
        INLINE_LABEL_RE.lastIndex = cursor;
        continue;
      }
    }
    if (match.index > cursor) {
      const spaced = spacePlainSegment(label.slice(cursor, match.index));
      result += spaced.text;
      totalChanges += spaced.changes;
    }
    if (match[1] !== undefined && match[2] !== undefined) {
      const spacedAlt = spaceSimpleLabel(match[1]);
      result += `![${spacedAlt.text}](${match[2]})`;
      totalChanges += spacedAlt.changes;
    } else if (match[3] !== undefined && match[4] !== undefined) {
      const lookupKey = normalizeMarkdownRefLabel(restoreCode(match[4] || match[3]));
      if (definedRefLabels.size === 0 || !definedRefLabels.has(lookupKey)) {
        result += "![";
        cursor = match.index + 2;
        INLINE_LABEL_RE.lastIndex = cursor;
        continue;
      }
      if (match[4].length === 0) {
        result += match[0];
      } else {
        const spacedAlt = spaceSimpleLabel(match[3]);
        result += `![${spacedAlt.text}][${match[4]}]`;
        totalChanges += spacedAlt.changes;
      }
    } else {
      result += match[0];
    }
    cursor = match.index + match[0].length;
  }

  if (cursor < label.length) {
    const spaced = spacePlainSegment(label.slice(cursor));
    result += spaced.text;
    totalChanges += spaced.changes;
  }

  return { text: result, changes: totalChanges };
}

// Inline protected constructs in Markdown (code spans are pre-masked per CommonMark §6.1):
// 1. Inline KaTeX math ($$...$$ and $...$ with escaped \$ support) & inline HTML comments
// 2. WikiLinks ([[Doc#Heading|Alias]], NOT followed by `(`) & GFM Footnote refs/defs ([^id])
// 3. Linked Markdown images ([![alt](imgUrl)](linkUrl)) -> format inner alt, protect both URLs
// 4. Markdown images / links (![alt](url) or [label](url)) -> supports one level of balanced [...] in label
// 5. Reference-style links / images ([label][refId] or ![alt][refId]) -> format non-collapsed label, protect refId
// 6. Shortcut reference links / images ([refId] or ![refId]) -> keep verbatim ONLY when defined in document
// 7. Autolinks & bare URLs / emails
// 8. Raw HTML tags (<tag ...>, parsed linearly via parseCommonMarkHtmlTagAt)
const INLINE_TOKEN_RE = new RegExp(
  "\\$" +
    `|${PANGU_INLINE_COMMENT_START}` +
    "|\\[\\[[^[\\]\\n]+\\]\\](?!\\()" +
    "|\\[\\^[^\\]\\s]+\\]" +
    `|\\[!\\[(${PANGU_LABEL_INNER})\\]\\((${PANGU_URL_INNER})\\)\\]\\((${PANGU_URL_INNER})\\)` +
    `|(!?)\\[(${PANGU_LABEL_INNER})\\]\\((${PANGU_URL_INNER})\\)` +
    `|(!?)\\[(${PANGU_LABEL_INNER})\\]\\[((?:\\\\.|[^\\[\\]\\\\\\n])*)\\](?!\\()` +
    `|(!?)\\[((?:\\\\.|[^\\[\\]\\\\\\n])+)\\](?![(\\[])` +
    `|${PANGU_AUTOLINK_RE}` +
    `|${PANGU_BARE_HTTP_RE}` +
    `|${PANGU_BARE_WWW_RE}` +
    `|${PANGU_BARE_MAILTO_RE}` +
    "|<(?=[A-Za-z/])",
  "g",
);

function spaceMarkdownLine(
  line: string,
  definedRefLabels: ReadonlySet<string>,
): { text: string; changes: number } {
  const { masked, restore } = protectExactCodeSpans(line);
  let result = "";
  let totalChanges = 0;
  let cursor = 0;
  const noMoreCommentClose = { value: false };
  const mathScanner = createInlineMathScanner();

  INLINE_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = INLINE_TOKEN_RE.exec(masked)) !== null) {
    if (match[0] === "$") {
      const mathRes = findInlineMathSpanEnd(masked, match.index, mathScanner);
      if (mathRes.end < 0) {
        INLINE_TOKEN_RE.lastIndex = mathRes.advance;
        continue;
      }
      if (match.index > cursor) {
        const spaced = spacePlainSegment(masked.slice(cursor, match.index));
        result += spaced.text;
        totalChanges += spaced.changes;
      }
      result += masked.slice(match.index, mathRes.end);
      cursor = mathRes.end;
      INLINE_TOKEN_RE.lastIndex = mathRes.end;
      continue;
    }
    if (match[0][0] === "<" && isEscapedAt(masked, match.index)) {
      INLINE_TOKEN_RE.lastIndex = match.index + 1;
      continue;
    }
    if (match[0] === "<!--") {
      const commentEnd = findPanguInlineCommentEnd(masked, match.index, noMoreCommentClose);
      if (commentEnd < 0) {
        INLINE_TOKEN_RE.lastIndex = match.index + 4;
        continue;
      }
      if (match.index > cursor) {
        const spaced = spacePlainSegment(masked.slice(cursor, match.index));
        result += spaced.text;
        totalChanges += spaced.changes;
      }
      result += masked.slice(match.index, commentEnd);
      cursor = commentEnd;
      INLINE_TOKEN_RE.lastIndex = commentEnd;
      continue;
    }
    if (match[0] === "<") {
      const tag = parseCommonMarkHtmlTagAt(masked, match.index, { allowNewlines: false });
      if (!tag) {
        INLINE_TOKEN_RE.lastIndex = match.index + 1;
        continue;
      }
      if (match.index > cursor) {
        const spaced = spacePlainSegment(masked.slice(cursor, match.index));
        result += spaced.text;
        totalChanges += spaced.changes;
      }
      result += masked.slice(match.index, tag.end);
      cursor = tag.end;
      INLINE_TOKEN_RE.lastIndex = tag.end;
      continue;
    }
    if (match[11] !== undefined) {
      const bang = match[10] ?? "";
      const rawCandidate = restore(match[11]);
      if (
        definedRefLabels.size === 0 ||
        !definedRefLabels.has(normalizeMarkdownRefLabel(rawCandidate))
      ) {
        if (match.index > cursor) {
          const spaced = spacePlainSegment(masked.slice(cursor, match.index));
          result += spaced.text;
          totalChanges += spaced.changes;
        }
        result += `${bang}[`;
        cursor = match.index + bang.length + 1;
        INLINE_TOKEN_RE.lastIndex = cursor;
        continue;
      }
    }

    if (match.index > cursor) {
      const spaced = spacePlainSegment(masked.slice(cursor, match.index));
      result += spaced.text;
      totalChanges += spaced.changes;
    }

    const full = match[0];
    if (match[1] !== undefined && match[2] !== undefined && match[3] !== undefined) {
      const spacedAlt = spaceLabelSegment(match[1], definedRefLabels, restore);
      result += `[![${spacedAlt.text}](${match[2]})](${match[3]})`;
      totalChanges += spacedAlt.changes;
    } else if (match[5] !== undefined && match[6] !== undefined) {
      const bang = match[4] ?? "";
      const label = match[5];
      const href = match[6];
      const spacedLabel = spaceLabelSegment(label, definedRefLabels, restore);
      result += `${bang}[${spacedLabel.text}](${href})`;
      totalChanges += spacedLabel.changes;
    } else if (match[8] !== undefined && match[9] !== undefined) {
      const bang = match[7] ?? "";
      const label = match[8];
      const refId = match[9];
      const lookupKey = normalizeMarkdownRefLabel(restore(refId || label));
      if (definedRefLabels.size === 0 || !definedRefLabels.has(lookupKey)) {
        // Undefined `[中文1][未定义v2]` is plain text, not a reference link -> rewind past `[` and format normally
        result += `${bang}[`;
        cursor = match.index + bang.length + 1;
        INLINE_TOKEN_RE.lastIndex = cursor;
        continue;
      }
      // Collapsed reference links `[文档v2][]` use the label itself as the reference identifier -> keep verbatim
      if (refId.length === 0) {
        result += full;
      } else {
        const spacedLabel = spaceLabelSegment(label, definedRefLabels, restore);
        result += `${bang}[${spacedLabel.text}][${refId}]`;
        totalChanges += spacedLabel.changes;
      }
    } else {
      // Inline math, inline HTML comment, WikiLink, footnote, defined shortcut ref link/image, URL, or HTML tag -> keep verbatim
      result += full;
    }

    cursor = match.index + full.length;
  }

  if (cursor < masked.length) {
    const spaced = spacePlainSegment(masked.slice(cursor));
    result += spaced.text;
    totalChanges += spaced.changes;
  }

  return { text: restore(result), changes: totalChanges };
}

/**
 * Formats CJK-Latin/digit spacing ("盘古之白").
 * When `markdownAware` is true, automatically preserves YAML frontmatter,
 * fenced code blocks (``` / ~~~), block math ($$...$$), inline code, inline math,
 * URLs, and raw HTML tags.
 */
export function formatPanguSpacing(
  content: string,
  markdownAware = true,
): PanguResult {
  if (!content) {
    return { text: content, changes: 0, changed: false };
  }

  if (!markdownAware) {
    const spaced = spacePlainSegment(content);
    return {
      text: spaced.text,
      changes: spaced.changes,
      changed: spaced.changes > 0,
    };
  }

  const lineEnding = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.split(/\r?\n/);
  const outLines: string[] = [];
  let totalChanges = 0;

  let index = 0;

  // 1. Preserve YAML frontmatter at top of document (including trailing-space delimiters)
  const fmEnd = findFrontmatterEndLine(lines);
  if (fmEnd > 0) {
    for (let i = 0; i < fmEnd; i += 1) {
      outLines.push(lines[i]);
    }
    index = fmEnd;
  }

  const { labels: definedRefLabels, defLineIndices } = collectDefinedMarkdownRefLabels(lines, index);
  const fence = createFenceState();
  const indentState = createIndentedCodeState();
  const htmlComment = createHtmlCommentBlockState();
  const htmlBlock = createHtmlBlockState();
  const displayMath = createDisplayMathState();
  const multilineInline = createMultilineInlineState();
  let inMultilineLinkDest = false;

  const findUnclosedLinkDestOpen = (prose: string, fromLineIdx: number): number => {
    const markerIdx = prose.lastIndexOf("](");
    if (markerIdx < 0) return -1;
    const tail = prose.slice(markerIdx + 2);
    // Single-line destination already closed
    if (tail.includes(")")) return -1;
    // Verify a closing `)` appears on a subsequent non-blank line before a paragraph break
    for (let j = fromLineIdx + 1; j < lines.length; j += 1) {
      const next = lines[j];
      if (!next.trim()) return -1;
      if (next.includes(")")) return markerIdx;
    }
    return -1;
  };

  for (; index < lines.length; index += 1) {
    const line = lines[index];

    if (htmlBlock.type !== 0) {
      if (advanceCommonMarkHtmlBlockState(line, htmlBlock, indentState) !== 0) {
        resetMultilineInlineState(multilineInline);
        inMultilineLinkDest = false;
        outLines.push(line);
        continue;
      }
    }

    if (!fence.inFence && !displayMath.inMath && htmlComment.inComment) {
      if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) {
        inMultilineLinkDest = false;
        outLines.push(line);
        continue;
      }
    }

    if (!fence.inFence && !htmlComment.inComment && displayMath.inMath) {
      if (advanceDisplayMathState(line, displayMath, indentState)) {
        inMultilineLinkDest = false;
        outLines.push(line);
        continue;
      }
    }

    // 2. Track fenced code blocks (``` or ~~~) including blockquote & list-indented fences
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
        inMultilineLinkDest = false;
        outLines.push(line);
        continue;
      }
    }

    if (fence.inFence) {
      outLines.push(line);
      continue;
    }

    // 3. Track HTML comment blocks, CommonMark §4.6 HTML blocks, display math blocks, and indented code blocks
    if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) {
      resetMultilineInlineState(multilineInline);
      inMultilineLinkDest = false;
      outLines.push(line);
      continue;
    }

    if (advanceCommonMarkHtmlBlockState(line, htmlBlock, indentState) !== 0) {
      resetMultilineInlineState(multilineInline);
      inMultilineLinkDest = false;
      outLines.push(line);
      continue;
    }

    if (advanceDisplayMathState(line, displayMath, indentState)) {
      resetMultilineInlineState(multilineInline);
      inMultilineLinkDest = false;
      outLines.push(line);
      continue;
    }

    if (advanceIndentedCodeState(line, indentState)) {
      resetMultilineInlineState(multilineInline);
      inMultilineLinkDest = false;
      outLines.push(line);
      continue;
    }

    // 4. Preserve Markdown reference link definitions (single-line, multiline, quoted, nested-list)
    if (defLineIndices.has(index)) {
      markReferenceLinkDefConsumed(indentState);
      resetMultilineInlineState(multilineInline);
      inMultilineLinkDest = false;
      outLines.push(line);
      continue;
    }

    if (inMultilineLinkDest) {
      if (!line.trim()) {
        inMultilineLinkDest = false;
        outLines.push(line);
        continue;
      }
      const closeParenIdx = line.indexOf(")");
      if (closeParenIdx < 0) {
        outLines.push(line);
        continue;
      }
      inMultilineLinkDest = false;
      const prefixDest = line.slice(0, closeParenIdx + 1);
      const restAfter = line.slice(closeParenIdx + 1);
      const spacedRest = restAfter
        ? spaceMarkdownLine(restAfter, definedRefLabels)
        : { text: "", changes: 0 };
      outLines.push(prefixDest + spacedRest.text);
      totalChanges += spacedRest.changes;
      continue;
    }

    // 5. Preserve CommonMark §6.6 multiline inline HTML comments/tags & remark-math multiline inline math
    const inlinePart = partitionLineForMultilineInline(line, multilineInline, lines, index, {
      comments: true,
      tags: true,
      math: true,
    });
    if (inlinePart.skipEntireLine) {
      outLines.push(line);
      continue;
    }

    // 6. Format normal Markdown prose segment (protecting unclosed multiline link destinations)
    const openLinkIdx =
      !inlinePart.suffixVerbatim && inlinePart.prose
        ? findUnclosedLinkDestOpen(inlinePart.prose, index)
        : -1;
    if (openLinkIdx >= 0) {
      const beforeDest = inlinePart.prose.slice(0, openLinkIdx + 2);
      const destTail = inlinePart.prose.slice(openLinkIdx + 2);
      const spacedBefore = beforeDest
        ? spaceMarkdownLine(beforeDest, definedRefLabels)
        : { text: "", changes: 0 };
      inMultilineLinkDest = true;
      outLines.push(inlinePart.prefixVerbatim + spacedBefore.text + destTail);
      totalChanges += spacedBefore.changes;
      continue;
    }
    const spaced = inlinePart.prose
      ? spaceMarkdownLine(inlinePart.prose, definedRefLabels)
      : { text: "", changes: 0 };
    outLines.push(inlinePart.prefixVerbatim + spaced.text + inlinePart.suffixVerbatim);
    totalChanges += spaced.changes;
  }

  const nextText = outLines.join(lineEnding);
  return {
    text: nextText,
    changes: totalChanges,
    changed: totalChanges > 0 && nextText !== content,
  };
}
