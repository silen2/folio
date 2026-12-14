import {
  advanceHtmlCommentBlockState,
  advanceIndentedCodeState,
  countLeadingIndentColumns,
  createFenceState,
  createHtmlCommentBlockState,
  createIndentedCodeState,
  findFrontmatterEndLine,
  findInlineCodeSpans,
  resetIndentedCodeStateAfterBlock,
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
  const spans = findInlineCodeSpans(line);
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

const PANGU_LABEL_INNER = "(?:\\\\.|\\[(?:\\\\.|[^\\[\\]\\\\\\n])*\\]|[^\\[\\]\\\\\\n])*";
const PANGU_URL_INNER = "(?:[^()\\n]|\\([^()\\n]*\\))+";

// Non-recursive protected tokens inside simple image alt text (inline math, URLs, HTML)
const INLINE_SIMPLE_LABEL_RE =
  /(?<!\\)\$\$[^\n]+?\$\$|(?<!\\)\$(?!\s)(?:\\.|[^$\\\n])+?(?<!\s)\$|<https?:\/\/[^>\s]+>|https?:\/\/(?:\([^()\s]*\)|[^\s)>\]])+|mailto:[^\s)>\]]+|<\/?[A-Za-z][^>\n]*>/g;

function spaceSimpleLabel(label: string): { text: string; changes: number } {
  let result = "";
  let totalChanges = 0;
  let cursor = 0;

  INLINE_SIMPLE_LABEL_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INLINE_SIMPLE_LABEL_RE.exec(label)) !== null) {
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

const normalizeRefLabel = (raw: string): string =>
  raw.trim().replace(/\s+/g, " ").toLowerCase();

// Inline protected constructs inside link labels: nested inline/ref/shortcut images, math, URLs, HTML
const INLINE_LABEL_RE = new RegExp(
  "(?<!\\\\)\\$\\$[^\\n]+?\\$\\$" +
    "|(?<!\\\\)\\$(?!\\s)(?:\\\\.|[^$\\\\\\n])+?(?<!\\s)\\$" +
    `|!\\[((?:\\\\.|[^\\]\\\\\\n])*)\\]\\((${PANGU_URL_INNER})\\)` +
    `|!\\[((?:\\\\.|[^\\]\\\\\\n])*)\\]\\[([^\\[\\]\\n]*)\\](?!\\()` +
    `|!\\[([^\\[\\]\\n]+)\\](?![([:])` +
    "|<https?:\\/\\/[^>\\s]+>" +
    "|https?:\\/\\/(?:\\([^()\\s]*\\)|[^\\s)>\\]])+" +
    "|mailto:[^\\s)>\\]]+" +
    "|<\\/?[A-Za-z][^>\\n]*>",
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

  INLINE_LABEL_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INLINE_LABEL_RE.exec(label)) !== null) {
    if (match[5] !== undefined) {
      if (
        definedRefLabels.size === 0 ||
        !definedRefLabels.has(normalizeRefLabel(restoreCode(match[5])))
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
// 1. Inline KaTeX math ($$...$$ and $...$ with escaped \$ support)
// 2. WikiLinks ([[Doc#Heading|Alias]], NOT followed by `(`) & GFM Footnote refs/defs ([^id])
// 3. Linked Markdown images ([![alt](imgUrl)](linkUrl)) -> format inner alt, protect both URLs
// 4. Markdown images / links (![alt](url) or [label](url)) -> supports one level of balanced [...] in label
// 5. Reference-style links / images ([label][refId] or ![alt][refId]) -> format non-collapsed label, protect refId
// 6. Shortcut reference links / images ([refId] or ![refId]) -> keep verbatim ONLY when defined in document
// 7. Autolinks & bare URLs / emails
// 8. Raw HTML tags (<tag ...>)
const INLINE_TOKEN_RE = new RegExp(
  "(?<!\\\\)\\$\\$[^\\n]+?\\$\\$" +
    "|(?<!\\\\)\\$(?!\\s)(?:\\\\.|[^$\\\\\\n])+?(?<!\\s)\\$" +
    "|\\[\\[[^[\\]\\n]+\\]\\](?!\\()" +
    "|\\[\\^[^\\]\\s]+\\]" +
    `|\\[!\\[(${PANGU_LABEL_INNER})\\]\\((${PANGU_URL_INNER})\\)\\]\\((${PANGU_URL_INNER})\\)` +
    `|(!?)\\[(${PANGU_LABEL_INNER})\\]\\((${PANGU_URL_INNER})\\)` +
    `|(!?)\\[(${PANGU_LABEL_INNER})\\]\\[([^\\[\\]\\n]*)\\](?!\\()` +
    `|(!?)\\[([^\\[\\]\\n]+)\\](?![([:])` +
    "|<https?:\\/\\/[^>\\s]+>" +
    "|https?:\\/\\/(?:\\([^()\\s]*\\)|[^\\s)>\\]])+" +
    "|mailto:[^\\s)>\\]]+" +
    "|<\\/?[A-Za-z][^>\\n]*>",
  "g",
);

const REFERENCE_LINK_DEF_RE = /^ {0,3}\[(?!\^)([^\]]+)\]:\s*\S/;

function spaceMarkdownLine(
  line: string,
  definedRefLabels: ReadonlySet<string>,
): { text: string; changes: number } {
  const { masked, restore } = protectExactCodeSpans(line);
  let result = "";
  let totalChanges = 0;
  let cursor = 0;

  INLINE_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = INLINE_TOKEN_RE.exec(masked)) !== null) {
    if (match[11] !== undefined) {
      const bang = match[10] ?? "";
      const rawCandidate = restore(match[11]);
      if (
        definedRefLabels.size === 0 ||
        !definedRefLabels.has(normalizeRefLabel(rawCandidate))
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
      // Collapsed reference links `[文档v2][]` use the label itself as the reference identifier -> keep verbatim
      if (refId.length === 0) {
        result += full;
      } else {
        const spacedLabel = spaceLabelSegment(label, definedRefLabels, restore);
        result += `${bang}[${spacedLabel.text}][${refId}]`;
        totalChanges += spacedLabel.changes;
      }
    } else {
      // Inline math, WikiLink, footnote, defined shortcut ref link/image, URL, or HTML tag -> keep verbatim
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

function collectDefinedReferenceLabels(lines: readonly string[], startLine: number): Set<string> {
  const labels = new Set<string>();
  const fence = createFenceState();
  const indentState = createIndentedCodeState();
  const htmlComment = createHtmlCommentBlockState();
  let inBlockMath = false;

  for (let i = startLine; i < lines.length; i += 1) {
    const line = lines[i];
    if (!inBlockMath && !htmlComment.inComment) {
      const wasListFence = (fence.minIndent ?? 0) > 0;
      if (
        updateFenceState(line, fence, {
          allowListIndent: indentState.inList,
          listContentIndent: indentState.listContentIndent,
        })
      ) {
        resetIndentedCodeStateAfterBlock(
          indentState,
          fence.inFence ? (fence.minIndent ?? 0) > 0 : wasListFence,
          fence.minIndent,
        );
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
    if (htmlComment.inComment) {
      advanceHtmlCommentBlockState(line, htmlComment);
      continue;
    }
    if (advanceIndentedCodeState(line, indentState)) continue;
    if (advanceHtmlCommentBlockState(line, htmlComment)) continue;
    if (trimmed === "$$" && countLeadingIndentColumns(line) <= 3) {
      inBlockMath = true;
      resetIndentedCodeStateAfterBlock(indentState);
      continue;
    }
    if (
      countLeadingIndentColumns(line) <= 3 &&
      trimmed.startsWith("$$") &&
      trimmed.endsWith("$$") &&
      trimmed.length > 4 &&
      !trimmed.slice(2, -2).includes("$$")
    ) {
      resetIndentedCodeStateAfterBlock(indentState);
      continue;
    }
    const defMatch = REFERENCE_LINK_DEF_RE.exec(line);
    if (defMatch) {
      const normalized = normalizeRefLabel(defMatch[1]);
      if (normalized) labels.add(normalized);
    }
  }
  return labels;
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

  const definedRefLabels = collectDefinedReferenceLabels(lines, index);
  const fence = createFenceState();
  const indentState = createIndentedCodeState();
  const htmlComment = createHtmlCommentBlockState();
  let inBlockMath = false;

  for (; index < lines.length; index += 1) {
    const line = lines[index];

    // 2. Track fenced code blocks (``` or ~~~) including blockquote & list-indented fences
    if (!inBlockMath && !htmlComment.inComment) {
      const wasListFence = (fence.minIndent ?? 0) > 0;
      if (
        updateFenceState(line, fence, {
          allowListIndent: indentState.inList,
          listContentIndent: indentState.listContentIndent,
        })
      ) {
        resetIndentedCodeStateAfterBlock(
          indentState,
          fence.inFence ? (fence.minIndent ?? 0) > 0 : wasListFence,
          fence.minIndent,
        );
        outLines.push(line);
        continue;
      }
    }

    if (fence.inFence) {
      outLines.push(line);
      continue;
    }

    // 3. Track display math blocks ($$ ... $$), HTML comment blocks, and CommonMark indented code blocks
    const trimmed = line.trim();
    if (inBlockMath) {
      if (trimmed === "$$" && countLeadingIndentColumns(line) <= 3) {
        inBlockMath = false;
        resetIndentedCodeStateAfterBlock(indentState);
      }
      outLines.push(line);
      continue;
    }

    if (htmlComment.inComment) {
      advanceHtmlCommentBlockState(line, htmlComment);
      outLines.push(line);
      continue;
    }

    if (advanceIndentedCodeState(line, indentState)) {
      outLines.push(line);
      continue;
    }

    if (advanceHtmlCommentBlockState(line, htmlComment)) {
      outLines.push(line);
      continue;
    }

    if (trimmed === "$$" && countLeadingIndentColumns(line) <= 3) {
      inBlockMath = true;
      resetIndentedCodeStateAfterBlock(indentState);
      outLines.push(line);
      continue;
    }
    if (
      countLeadingIndentColumns(line) <= 3 &&
      trimmed.startsWith("$$") &&
      trimmed.endsWith("$$") &&
      trimmed.length > 4 &&
      !trimmed.slice(2, -2).includes("$$")
    ) {
      resetIndentedCodeStateAfterBlock(indentState);
      outLines.push(line);
      continue;
    }

    // 4. Preserve Markdown reference link definitions ([id]: https://... "title")
    if (REFERENCE_LINK_DEF_RE.test(line)) {
      outLines.push(line);
      continue;
    }

    // 5. Format normal Markdown prose line
    const spaced = spaceMarkdownLine(line, definedRefLabels);
    outLines.push(spaced.text);
    totalChanges += spaced.changes;
  }

  const nextText = outLines.join(lineEnding);
  return {
    text: nextText,
    changes: totalChanges,
    changed: totalChanges > 0 && nextText !== content,
  };
}
