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
  findInlineCodeSpans,
  findInlineMathSpanEnd,
  isEscapedAt,
  isGfmTableStart,
  isGfmTableTerminatorLine,
  isInlineCommentBlockInterrupt,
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

// Non-recursive protected tokens inside simple image alt text (inline math, footnotes, URLs, HTML comments/tags)
const INLINE_SIMPLE_LABEL_RE = new RegExp(
  "\\$" +
    `|${PANGU_INLINE_COMMENT_START}` +
    "|\\[\\^[^\\]\\s]+\\]" +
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

// Inline protected constructs inside link labels: nested inline/ref/shortcut images/links, footnotes, math, URLs, HTML comments/tags
const INLINE_LABEL_RE = new RegExp(
  "\\$" +
    `|${PANGU_INLINE_COMMENT_START}` +
    "|\\[\\^[^\\]\\s]+\\]" +
    `|(!?)\\[((?:\\\\.|[^\\[\\]\\\\\\n])*)\\]\\((${PANGU_URL_INNER})\\)` +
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
    if (match[6] !== undefined) {
      if (
        definedRefLabels.size === 0 ||
        !definedRefLabels.has(normalizeMarkdownRefLabel(restoreCode(match[6])))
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
    if (match[2] !== undefined && match[3] !== undefined) {
      const bang = match[1] ?? "";
      const spacedInner = spaceSimpleLabel(match[2]);
      result += `${bang}[${spacedInner.text}](${match[3]})`;
      totalChanges += spacedInner.changes;
    } else if (match[4] !== undefined && match[5] !== undefined) {
      const lookupKey = normalizeMarkdownRefLabel(restoreCode(match[5] || match[4]));
      if (definedRefLabels.size === 0 || !definedRefLabels.has(lookupKey)) {
        result += "![";
        cursor = match.index + 2;
        INLINE_LABEL_RE.lastIndex = cursor;
        continue;
      }
      if (match[5].length === 0) {
        result += match[0];
      } else {
        const spacedAlt = spaceSimpleLabel(match[4]);
        result += `![${spacedAlt.text}][${match[5]}]`;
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
  type LinkDestPhase = "destStart" | "angleDest" | "bareDest" | "afterDest" | "title" | "afterTitle";
  interface LinkDestState {
    phase: LinkDestPhase;
    parenDepth: number;
    titleDelim: "" | '"' | "'" | "(";
  }
  let activeLinkDest: LinkDestState | null = null;
  let inGfmTable = false;

  const advanceLinkDestLine = (
    segment: string,
    initial: LinkDestState,
  ): { state: LinkDestState; closeIdx: number; invalid: boolean } => {
    let phase: LinkDestPhase = initial.phase;
    let parenDepth = initial.parenDepth;
    let titleDelim: "" | '"' | "'" | "(" = initial.titleDelim;

    for (let k = 0; k < segment.length; k += 1) {
      const ch = segment[k];
      if (phase === "destStart") {
        if (ch === " " || ch === "\t") continue;
        if (ch === ")") return { state: { phase: "afterTitle", parenDepth: 0, titleDelim: "" }, closeIdx: k, invalid: false };
        if (ch === "<") {
          phase = "angleDest";
          continue;
        }
        phase = "bareDest";
        parenDepth = 1;
        // Fall through to process current char in bareDest
      }
      if (phase === "angleDest") {
        if (ch === "\\") {
          k += 1;
          continue;
        }
        if (ch === "<") return { state: { phase, parenDepth, titleDelim }, closeIdx: -1, invalid: true };
        if (ch === ">") {
          phase = "afterDest";
        }
        continue;
      }
      if (phase === "bareDest") {
        if (ch === "\\") {
          k += 1;
          continue;
        }
        if (ch === " " || ch === "\t") {
          if (parenDepth !== 1) {
            return { state: { phase, parenDepth, titleDelim }, closeIdx: -1, invalid: true };
          }
          phase = "afterDest";
          continue;
        }
        if (ch === "(") {
          parenDepth += 1;
        } else if (ch === ")") {
          parenDepth -= 1;
          if (parenDepth === 0) {
            return { state: { phase: "afterTitle", parenDepth: 0, titleDelim: "" }, closeIdx: k, invalid: false };
          }
        }
        continue;
      }
      if (phase === "afterDest") {
        if (ch === " " || ch === "\t") continue;
        if (ch === ")") return { state: { phase: "afterTitle", parenDepth: 0, titleDelim: "" }, closeIdx: k, invalid: false };
        if (ch === '"' || ch === "'" || ch === "(") {
          phase = "title";
          titleDelim = ch;
          continue;
        }
        return { state: { phase, parenDepth, titleDelim }, closeIdx: -1, invalid: true };
      }
      if (phase === "title") {
        if (ch === "\\") {
          k += 1;
          continue;
        }
        if (titleDelim === "(") {
          if (ch === "(") return { state: { phase, parenDepth, titleDelim }, closeIdx: -1, invalid: true };
          if (ch === ")") {
            phase = "afterTitle";
            titleDelim = "";
          }
        } else if (ch === titleDelim) {
          phase = "afterTitle";
          titleDelim = "";
        }
        continue;
      }
      if (phase === "afterTitle") {
        if (ch === " " || ch === "\t") continue;
        if (ch === ")") return { state: { phase: "afterTitle", parenDepth: 0, titleDelim: "" }, closeIdx: k, invalid: false };
        return { state: { phase, parenDepth, titleDelim }, closeIdx: -1, invalid: true };
      }
    }

    // End of line transitions per CommonMark §6.3:
    // - `<...>` destinations cannot span a newline
    // - bare destinations end at EOL (requiring balanced parens, transitioning to `afterDest`)
    if (phase === "angleDest") {
      return { state: { phase, parenDepth, titleDelim }, closeIdx: -1, invalid: true };
    }
    if (phase === "bareDest") {
      if (parenDepth !== 1) {
        return { state: { phase, parenDepth, titleDelim }, closeIdx: -1, invalid: true };
      }
      phase = "afterDest";
    }
    return { state: { phase, parenDepth, titleDelim }, closeIdx: -1, invalid: false };
  };

  // Lazily cached per-paragraph last line containing `)` for strictly O(N) unclosed `](` rejection
  let paraCloseParenCache: { start: number; end: number; lastCloseParenLine: number } | null = null;

  const hasCloseParenInRestOfParagraph = (lineIdx: number): boolean => {
    if (!paraCloseParenCache || lineIdx < paraCloseParenCache.start || lineIdx > paraCloseParenCache.end) {
      let start = lineIdx;
      while (start > 0 && lines[start - 1].trim() !== "") start -= 1;
      let end = lineIdx;
      while (end + 1 < lines.length && lines[end + 1].trim() !== "") end += 1;
      let lastCloseParenLine = -1;
      for (let ln = end; ln >= start; ln -= 1) {
        if (lines[ln].includes(")")) {
          lastCloseParenLine = ln;
          break;
        }
      }
      paraCloseParenCache = { start, end, lastCloseParenLine };
    }
    return paraCloseParenCache.lastCloseParenLine > lineIdx;
  };

  const findUnclosedLinkDestOpen = (
    prose: string,
    fromLineIdx: number,
  ): { idx: number; state: LinkDestState } | null => {
    if (fromLineIdx + 1 >= lines.length || !lines[fromLineIdx + 1].trim()) return null;
    if (!prose.includes("](")) return null;
    // Mask inline code spans, inline math spans, and single-line HTML comments
    const maskedSpans: Array<{ start: number; end: number }> =
      prose.includes("`") || prose.includes("$") ? findInlineCodeAndMathSpans(prose) : [];
    if (prose.includes("<!--")) {
      let cPos = 0;
      while ((cPos = prose.indexOf("<!--", cPos)) >= 0) {
        if (!isEscapedAt(prose, cPos)) {
          const closeC = prose.indexOf("-->", cPos + 4);
          if (closeC >= 0) {
            maskedSpans.push({ start: cPos, end: closeC + 3 });
            cPos = closeC + 3;
            continue;
          }
        }
        cPos += 4;
      }
    }
    const insideMasked = (pos: number) => maskedSpans.some((s) => pos >= s.start && pos < s.end);
    // Only the last unescaped `](` outside inline code/math/comment spans can start a multiline link destination
    let markerIdx = prose.lastIndexOf("](");
    while (
      markerIdx >= 0 &&
      (insideMasked(markerIdx) || insideMasked(markerIdx + 1) || isEscapedAt(prose, markerIdx))
    ) {
      markerIdx = prose.lastIndexOf("](", markerIdx - 1);
    }
    if (markerIdx < 0) return null;
    const tail = prose.slice(markerIdx + 2);
    const tailScan = advanceLinkDestLine(tail, { phase: "destStart", parenDepth: 1, titleDelim: "" });
    if (tailScan.invalid || tailScan.closeIdx >= 0) return null;
    // Strictly O(1) fast-reject if no remaining line in this paragraph contains `)`
    if (!hasCloseParenInRestOfParagraph(fromLineIdx)) {
      return null;
    }
    let probeState = tailScan.state;
    for (let j = fromLineIdx + 1; j < lines.length; j += 1) {
      const next = lines[j];
      const nextAfter = j + 1 < lines.length ? lines[j + 1] : undefined;
      if (!next.trim() || isInlineCommentBlockInterrupt(next, nextAfter)) break;
      const nextScan = advanceLinkDestLine(next, probeState);
      if (nextScan.invalid) break;
      if (nextScan.closeIdx >= 0) {
        return { idx: markerIdx, state: tailScan.state };
      }
      probeState = nextScan.state;
    }
    return null;
  };

  for (; index < lines.length; index += 1) {
    const line = lines[index];

    if (htmlBlock.type !== 0) {
      if (advanceCommonMarkHtmlBlockState(line, htmlBlock, indentState) !== 0) {
        inGfmTable = false;
        resetMultilineInlineState(multilineInline);
        activeLinkDest = null;
        outLines.push(line);
        continue;
      }
    }

    if (!fence.inFence && !displayMath.inMath && htmlComment.inComment) {
      if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) {
        inGfmTable = false;
        activeLinkDest = null;
        outLines.push(line);
        continue;
      }
    }

    if (!fence.inFence && !htmlComment.inComment && displayMath.inMath) {
      if (advanceDisplayMathState(line, displayMath, indentState)) {
        inGfmTable = false;
        activeLinkDest = null;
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
        inGfmTable = false;
        syncIndentedCodeStateAfterFence(indentState, fence);
        resetMultilineInlineState(multilineInline);
        activeLinkDest = null;
        outLines.push(line);
        continue;
      }
    }

    if (fence.inFence) {
      inGfmTable = false;
      outLines.push(line);
      continue;
    }

    // 3. Track HTML comment blocks, CommonMark §4.6 HTML blocks, display math blocks, and indented code blocks
    if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) {
      inGfmTable = false;
      resetMultilineInlineState(multilineInline);
      activeLinkDest = null;
      outLines.push(line);
      continue;
    }

    if (advanceCommonMarkHtmlBlockState(line, htmlBlock, indentState) !== 0) {
      inGfmTable = false;
      resetMultilineInlineState(multilineInline);
      activeLinkDest = null;
      outLines.push(line);
      continue;
    }

    if (advanceDisplayMathState(line, displayMath, indentState)) {
      inGfmTable = false;
      resetMultilineInlineState(multilineInline);
      activeLinkDest = null;
      outLines.push(line);
      continue;
    }

    if (inGfmTable && !fence.inFence && !displayMath.inMath && !htmlComment.inComment && htmlBlock.type === 0) {
      if (isGfmTableTerminatorLine(line)) {
        inGfmTable = false;
        indentState.inParagraph = false;
        indentState.canStartIndentedCode = true;
      }
    }

    if (advanceIndentedCodeState(line, indentState)) {
      inGfmTable = false;
      resetMultilineInlineState(multilineInline);
      activeLinkDest = null;
      outLines.push(line);
      continue;
    }

    if (!inGfmTable && index + 1 < lines.length && isGfmTableStart(line, lines[index + 1])) {
      inGfmTable = true;
      indentState.inParagraph = false;
      indentState.canStartIndentedCode = true;
    } else if (inGfmTable) {
      indentState.inParagraph = false;
      indentState.canStartIndentedCode = true;
    }

    // 4. Preserve Markdown reference link definitions (single-line, multiline, quoted, nested-list)
    if (defLineIndices.has(index)) {
      markReferenceLinkDefConsumed(indentState);
      resetMultilineInlineState(multilineInline);
      activeLinkDest = null;
      outLines.push(line);
      continue;
    }

    if (activeLinkDest) {
      const nextAfter = index + 1 < lines.length ? lines[index + 1] : undefined;
      if (!line.trim() || isInlineCommentBlockInterrupt(line, nextAfter)) {
        activeLinkDest = null;
      } else {
        const scan = advanceLinkDestLine(line, activeLinkDest);
        if (scan.invalid) {
          activeLinkDest = null;
        } else if (scan.closeIdx < 0) {
          activeLinkDest = scan.state;
          outLines.push(line);
          continue;
        } else {
          activeLinkDest = null;
          const prefixDest = line.slice(0, scan.closeIdx + 1);
          const restAfter = line.slice(scan.closeIdx + 1);
          if (!restAfter) {
            outLines.push(prefixDest);
            continue;
          }
          // Pass `restAfter` through multiline inline partitioning so comments/tags/math opened
          // on the link's closing line (e.g. `"title") <!-- 中文\n继续 -->`) stay intact.
          const restPart = partitionLineForMultilineInline(restAfter, multilineInline, lines, index, {
            comments: true,
            tags: true,
            math: true,
          });
          if (restPart.skipEntireLine) {
            outLines.push(prefixDest + restAfter);
            continue;
          }
          const nextOpen =
            !restPart.suffixVerbatim && restPart.prose
              ? findUnclosedLinkDestOpen(restPart.prose, index)
              : null;
          if (nextOpen) {
            const beforeNextDest = restPart.prose.slice(0, nextOpen.idx + 2);
            const nextDestTail = restPart.prose.slice(nextOpen.idx + 2);
            const spacedBefore = beforeNextDest
              ? spaceMarkdownLine(beforeNextDest, definedRefLabels)
              : { text: "", changes: 0 };
            activeLinkDest = nextOpen.state;
            outLines.push(
              prefixDest + restPart.prefixVerbatim + spacedBefore.text + nextDestTail + restPart.suffixVerbatim,
            );
            totalChanges += spacedBefore.changes;
            continue;
          }
          const spacedRest = restPart.prose
            ? spaceMarkdownLine(restPart.prose, definedRefLabels)
            : { text: "", changes: 0 };
          outLines.push(
            prefixDest + restPart.prefixVerbatim + spacedRest.text + restPart.suffixVerbatim,
          );
          totalChanges += spacedRest.changes;
          continue;
        }
      }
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
    const openLink =
      !inlinePart.suffixVerbatim && inlinePart.prose
        ? findUnclosedLinkDestOpen(inlinePart.prose, index)
        : null;
    if (openLink) {
      const beforeDest = inlinePart.prose.slice(0, openLink.idx + 2);
      const destTail = inlinePart.prose.slice(openLink.idx + 2);
      const spacedBefore = beforeDest
        ? spaceMarkdownLine(beforeDest, definedRefLabels)
        : { text: "", changes: 0 };
      activeLinkDest = openLink.state;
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
