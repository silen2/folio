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

export interface FenceState {
  inFence: boolean;
  char: "" | "`" | "~";
  length: number;
  quoteDepth?: number;
  minIndent?: number;
  maxCloseIndent?: number;
}

export interface UpdateFenceOptions {
  allowListIndent?: boolean;
  listContentIndent?: number;
}

export function createFenceState(): FenceState {
  return { inFence: false, char: "", length: 0, quoteDepth: 0, minIndent: 0, maxCloseIndent: 3 };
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
}

export function createIndentedCodeState(): IndentedCodeState {
  return { canStartIndentedCode: true, inIndentedCode: false, inList: false, listContentIndent: 0 };
}

export function resetIndentedCodeStateAfterBlock(
  state: IndentedCodeState,
  preserveList = false,
  listContentIndent?: number,
): void {
  state.canStartIndentedCode = true;
  state.inIndentedCode = false;
  if (!preserveList) {
    state.inList = false;
    state.listContentIndent = 0;
  } else if (typeof listContentIndent === "number" && listContentIndent > 0) {
    state.inList = true;
    state.listContentIndent =
      state.listContentIndent > 0
        ? Math.min(state.listContentIndent, listContentIndent)
        : listContentIndent;
  }
}

export interface HtmlCommentBlockState {
  inComment: boolean;
}

export function createHtmlCommentBlockState(): HtmlCommentBlockState {
  return { inComment: false };
}

/**
 * Tracks CommonMark §4.6 type-2 HTML comment blocks (`^ {0,3}<!-- ... -->`),
 * including single-line comments and short forms (`<!-->`, `<!--->`).
 * Returns true if the line belongs to an HTML comment block.
 */
export function advanceHtmlCommentBlockState(
  line: string,
  state: HtmlCommentBlockState,
): boolean {
  if (state.inComment) {
    if (line.includes("-->")) {
      state.inComment = false;
    }
    return true;
  }
  const openMatch = /^ {0,3}<!--/.exec(line);
  if (!openMatch) return false;
  if (line.indexOf("-->", openMatch[0].length - 2) < 0) {
    state.inComment = true;
  }
  return true;
}

const LIST_ITEM_LINE_RE = /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;
const LIST_MARKER_MATCH_RE = /^( {0,3}(?:[-*+]|\d{1,9}[.)]))([ \t]+|$)/;
const BLOCK_BOUNDARY_LINE_RE =
  /^\s{0,3}(?:#{1,6}(?:\s|$)|(?:-\s*){3,}$|(?:\*\s*){3,}$|(?:_\s*){3,}$)/;

function computeListItemContentIndent(line: string): number {
  const m = LIST_MARKER_MATCH_RE.exec(line);
  if (!m) return 2;
  const markerEnd = m[1].length;
  const ws = m[2];
  if (!ws || m[0].length === line.length) return markerEnd + 1;
  let cols = markerEnd;
  for (let i = 0; i < ws.length; i += 1) {
    cols += ws[i] === "\t" ? 4 - (cols % 4) : 1;
  }
  // Per CommonMark §5.2, 5+ spaces after marker starts an indented code block inside the item, so content column is markerEnd + 1
  return cols - markerEnd >= 5 ? markerEnd + 1 : cols;
}

/**
 * Advances CommonMark §4.4 indented-code-block tracking for a non-fenced line.
 * Returns true when the line belongs to an indented code block (4+ leading columns
 * not continuing a paragraph or active list).
 */
export function advanceIndentedCodeState(line: string, state: IndentedCodeState): boolean {
  if (line.trim() === "") {
    state.canStartIndentedCode = true;
    return false;
  }
  const indent = countLeadingIndentColumns(line);
  if (indent >= 4) {
    if (state.inIndentedCode || (state.canStartIndentedCode && !state.inList)) {
      state.inIndentedCode = true;
      state.canStartIndentedCode = false;
      return true;
    }
    state.canStartIndentedCode = false;
    return false;
  }
  state.inIndentedCode = false;
  if (BLOCK_BOUNDARY_LINE_RE.test(line)) {
    if (!state.inList || indent < state.listContentIndent) {
      state.inList = false;
      state.listContentIndent = 0;
    }
    state.canStartIndentedCode = true;
  } else if (LIST_ITEM_LINE_RE.test(line)) {
    const nextContentIndent = computeListItemContentIndent(line);
    state.listContentIndent = state.inList
      ? Math.min(state.listContentIndent || nextContentIndent, nextContentIndent)
      : nextContentIndent;
    state.inList = true;
    state.canStartIndentedCode = false;
  } else if (/^ {0,3}>/.test(line)) {
    if (!state.inList || indent < state.listContentIndent) {
      state.inList = false;
      state.listContentIndent = 0;
    }
    state.canStartIndentedCode = false;
  } else {
    if (state.canStartIndentedCode && (!state.inList || indent < state.listContentIndent)) {
      state.inList = false;
      state.listContentIndent = 0;
    }
    state.canStartIndentedCode = false;
  }
  return false;
}

function stripBlockquotePrefixes(line: string): { depth: number; rest: string } {
  let rest = line;
  let depth = 0;
  while (true) {
    const m = /^ {0,3}>[ \t]?/.exec(rest);
    if (!m) break;
    depth += 1;
    rest = rest.slice(m[0].length);
  }
  return { depth, rest };
}

function matchListPrefixedFenceOpener(
  rest: string,
  baseListIndent: number,
): { char: "`" | "~"; length: number; contentIndent: number; extraQuoteDepth: number } | null {
  let cur = rest;
  let totalIndent = 0;

  if (baseListIndent > 0 && countLeadingIndentColumns(cur) >= baseListIndent) {
    let cols = 0;
    let idx = 0;
    while (idx < cur.length && (cur[idx] === " " || cur[idx] === "\t")) {
      cols += cur[idx] === "\t" ? 4 - (cols % 4) : 1;
      idx += 1;
    }
    totalIndent += cols;
    cur = cur.slice(idx);
  }

  let matchedMarker = false;
  let extraQuoteDepth = 0;
  while (true) {
    const m = LIST_MARKER_MATCH_RE.exec(cur);
    if (m && m[2]) {
      const markerEnd = m[1].length;
      let colsAfterMarker = 0;
      for (let i = 0; i < m[2].length; i += 1) {
        colsAfterMarker += m[2][i] === "\t" ? 4 - ((markerEnd + colsAfterMarker) % 4) : 1;
      }
      // CommonMark §5.2: 5+ columns of spaces after list marker starts an indented code block, not a fence
      if (colsAfterMarker >= 5) return null;
      totalIndent += markerEnd + colsAfterMarker;
      cur = cur.slice(m[0].length);
      matchedMarker = true;
      continue;
    }
    if (matchedMarker) {
      const q = /^ {0,3}>[ \t]?/.exec(cur);
      if (q) {
        extraQuoteDepth += 1;
        cur = cur.slice(q[0].length);
        continue;
      }
    }
    break;
  }

  if (!matchedMarker) return null;
  if (countLeadingIndentColumns(cur) > 3) return null;
  const trimmed = cur.trim();
  const open = trimmed.match(/^(`{3,}|~{3,})/);
  if (!open) return null;
  const ch = open[1][0] as "`" | "~";
  if (ch === "`" && trimmed.slice(open[1].length).includes("`")) {
    return null;
  }
  return {
    char: ch,
    length: open[1].length,
    contentIndent: totalIndent,
    extraQuoteDepth,
  };
}

/**
 * Updates fenced code block state per CommonMark §4.5 rules, including fences nested
 * inside blockquotes (`> ``` `), indented inside list items (`allowListIndent`),
 * and opened directly on a list-item line (`- ```lang`, `1. ```lang`, `- > ```lang`).
 * Returns true if this line opened or closed a fence.
 */
export function updateFenceState(
  line: string,
  state: FenceState,
  options?: UpdateFenceOptions,
): boolean {
  const { depth, rest } = stripBlockquotePrefixes(line);

  if (!state.inFence) {
    const indent = countLeadingIndentColumns(rest);
    const baseListIndent =
      depth === 0 && options?.allowListIndent ? Math.max(2, options.listContentIndent ?? 2) : 0;
    const isListNested = baseListIndent > 0 && indent >= baseListIndent;
    if (isListNested || indent <= 3) {
      const trimmed = rest.trim();
      const open = trimmed.match(/^(`{3,}|~{3,})/);
      if (open) {
        const ch = open[1][0] as "`" | "~";
        // Backtick info strings cannot contain backticks in CommonMark
        if (ch === "`" && trimmed.slice(open[1].length).includes("`")) {
          return false;
        }
        state.inFence = true;
        state.char = ch;
        state.length = open[1].length;
        state.quoteDepth = depth;
        state.minIndent = isListNested ? baseListIndent : 0;
        state.maxCloseIndent = isListNested ? Math.max(baseListIndent + 3, indent) : 3;
        return true;
      }
    }

    const listInlineFence = matchListPrefixedFenceOpener(rest, baseListIndent);
    if (listInlineFence) {
      state.inFence = true;
      state.char = listInlineFence.char;
      state.length = listInlineFence.length;
      state.quoteDepth = depth + listInlineFence.extraQuoteDepth;
      state.minIndent = depth === 0 ? listInlineFence.contentIndent : 0;
      state.maxCloseIndent =
        listInlineFence.extraQuoteDepth > 0
          ? 3
          : Math.max(listInlineFence.contentIndent + 3, 3);
      return true;
    }
    return false;
  }

  const targetQuoteDepth = state.quoteDepth ?? 0;
  const minIndent = state.minIndent ?? 0;
  const maxCloseIndent = state.maxCloseIndent ?? 3;

  if (targetQuoteDepth > 0) {
    let quoteInput = line;
    let effectiveDepth = depth;
    if (minIndent > 0) {
      const lineIndent = countLeadingIndentColumns(line);
      if (line.trim() !== "" && lineIndent < minIndent) {
        state.inFence = false;
        state.char = "";
        state.length = 0;
        state.quoteDepth = 0;
        state.minIndent = 0;
        state.maxCloseIndent = 3;
        return updateFenceState(line, state, { allowListIndent: false });
      }
      if (line.trim() === "") {
        state.inFence = false;
        state.char = "";
        state.length = 0;
        state.quoteDepth = 0;
        state.minIndent = 0;
        state.maxCloseIndent = 3;
        return false;
      }
      let cols = 0;
      let idx = 0;
      while (idx < line.length && cols < minIndent) {
        if (line[idx] === " ") cols += 1;
        else if (line[idx] === "\t") cols += 4 - (cols % 4);
        else break;
        idx += 1;
      }
      quoteInput = line.slice(idx);
      effectiveDepth = stripBlockquotePrefixes(quoteInput).depth;
    }

    if (effectiveDepth < targetQuoteDepth) {
      // Blockquote ended; close the nested fence and re-evaluate this line outside it
      state.inFence = false;
      state.char = "";
      state.length = 0;
      state.quoteDepth = 0;
      state.minIndent = 0;
      state.maxCloseIndent = 3;
      return updateFenceState(
        line,
        state,
        minIndent > 0 ? { allowListIndent: true, listContentIndent: minIndent } : options,
      );
    }
    let inner = quoteInput;
    for (let d = 0; d < targetQuoteDepth; d += 1) {
      const m = /^ {0,3}>[ \t]?/.exec(inner);
      if (!m) break;
      inner = inner.slice(m[0].length);
    }
    if (countLeadingIndentColumns(inner) <= maxCloseIndent) {
      const closeRe = state.char === "`" ? /^(`{3,})\s*$/ : /^(~{3,})\s*$/;
      const close = inner.trim().match(closeRe);
      if (close && close[1].length >= state.length) {
        state.inFence = false;
        state.char = "";
        state.length = 0;
        state.quoteDepth = 0;
        state.minIndent = 0;
        state.maxCloseIndent = 3;
        return true;
      }
    }
    return false;
  }

  const indent = countLeadingIndentColumns(line);
  if (minIndent > 0 && line.trim() !== "" && indent < minIndent) {
    // Line dedented out of the enclosing list item; terminate its nested fence and
    // re-evaluate this line at top level (so a dedented ``` opens a new top-level fence).
    state.inFence = false;
    state.char = "";
    state.length = 0;
    state.quoteDepth = 0;
    state.minIndent = 0;
    state.maxCloseIndent = 3;
    return updateFenceState(line, state, { allowListIndent: false });
  }

  if (indent > maxCloseIndent) return false;
  const closeRe = state.char === "`" ? /^(`{3,})\s*$/ : /^(~{3,})\s*$/;
  const close = line.trim().match(closeRe);
  if (close && close[1].length >= state.length) {
    state.inFence = false;
    state.char = "";
    state.length = 0;
    state.quoteDepth = 0;
    state.minIndent = 0;
    state.maxCloseIndent = 3;
    return true;
  }
  return false;
}

/**
 * Determines whether the 0-based `targetLineIndex` falls inside a CommonMark fenced code block,
 * respecting YAML frontmatter, indented code blocks, HTML comment blocks, list-nested/prefixed
 * fences, and blockquote fences.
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

  for (let i = startLine; i < limit; i += 1) {
    const line = lines[i];
    const wasListFence = (fence.minIndent ?? 0) > 0;
    if (
      !htmlComment.inComment &&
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
    if (fence.inFence) continue;
    if (htmlComment.inComment) {
      advanceHtmlCommentBlockState(line, htmlComment);
      continue;
    }
    if (advanceIndentedCodeState(line, indentState)) continue;
    advanceHtmlCommentBlockState(line, htmlComment);
  }

  if (!fence.inFence) return false;
  // Check whether the target line itself dedents out of a list/blockquote fence
  if (
    targetLineIndex < lines.length &&
    ((fence.quoteDepth ?? 0) > 0 || (fence.minIndent ?? 0) > 0)
  ) {
    const probe: FenceState = { ...fence };
    const toggled = updateFenceState(lines[targetLineIndex], probe, {
      allowListIndent: indentState.inList,
      listContentIndent: indentState.listContentIndent,
    });
    if (!toggled && !probe.inFence) {
      return false;
    }
  }
  return true;
}

/**
 * Returns the 0-based line index immediately after valid YAML frontmatter if present, else 0.
 * Strictly validates that the opening delimiter has no leading indentation, every non-blank
 * non-comment line is valid YAML (key:value, list item under a list key, or indented continuation),
 * and at least one non-empty entry exists so leading `---` rules with body prose/tasks are never swallowed.
 */
export function findFrontmatterEndLine(lines: readonly string[]): number {
  if (!lines.length || !/^---[ \t]*\r?$/.test(lines[0])) return 0;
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
        hasValue = true;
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

function isEscapedAt(text: string, idx: number): boolean {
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

  for (const closer of runs) {
    if (closer.canClose) {
      while (closer.start < closer.end) {
        let matchIdx = -1;
        for (let k = openers.length - 1; k >= 0; k -= 1) {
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
        if (matchIdx < 0) break;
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

/**
 * Strips inline Markdown syntax (links, emphasis, code spans) to produce clean heading plain text
 * while preserving intraword underscores (`snake_case`) and content inside inline code spans.
 */
export function stripMarkdownHeadingInline(text: string): string {
  const spans = findInlineCodeSpans(text);
  const codeSpans: string[] = [];
  let withCodePlaceholders = "";
  let cursor = 0;
  for (const span of spans) {
    withCodePlaceholders += text.slice(cursor, span.start);
    const idx = codeSpans.length;
    codeSpans.push(span.body);
    withCodePlaceholders += `\uE000${idx}\uE000`;
    cursor = span.end;
  }
  withCodePlaceholders += text.slice(cursor);

  const withoutLinks = withCodePlaceholders
    .replace(/!\[((?:\\.|[^\]\\])*)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, "$1")
    .replace(/\[((?:\\.|[^\]\\])+)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, "$1")
    .replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/~~(?!\s)([^\n]+?)(?<!\s)~~/g, "$1");

  const stripped = stripCommonMarkEmphasis(withoutLinks);

  return stripped
    .replace(/\uE000(\d+)\uE000/g, (_m, idxStr: string) => codeSpans[Number(idxStr)] ?? "")
    .trim();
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
export function slugifyHeading(text: string): string {
  return slugifyPlainText(stripMarkdownHeadingInline(text));
}

/**
 * Tracks duplicate heading slugs in document order (`setup`, `setup-1`, `setup-2`)
 * so identical heading texts still resolve to unique IDs.
 * Pass `plainText = true` when inputs are already rendered DOM/HAST text rather than raw Markdown.
 */
export function createSlugAllocator(plainText = false): (text: string) => string {
  const seen = new Map<string, number>();
  const used = new Set<string>();
  const slugger = plainText ? slugifyPlainText : slugifyHeading;
  return (text: string) => {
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
  };
}

/**
 * Extracts ATX headings (`#` .. `######`) outside YAML frontmatter, fenced code blocks,
 * HTML comment blocks, and CommonMark indented code blocks (including tab-indented lines).
 * Per CommonMark, optional closing `#` sequence must be preceded by whitespace so `## C#` stays `C#`.
 */
export function extractMarkdownHeadingsCore(markdown: string): MarkdownHeadingItem[] {
  const lines = markdown.split(/\r?\n/);
  const headings: MarkdownHeadingItem[] = [];
  const fence = createFenceState();
  const indentState = createIndentedCodeState();
  const htmlComment = createHtmlCommentBlockState();
  const allocSlug = createSlugAllocator();
  const startLine = findFrontmatterEndLine(lines);

  for (let i = startLine; i < lines.length; i += 1) {
    const raw = lines[i];
    const wasListFence = (fence.minIndent ?? 0) > 0;
    if (
      !htmlComment.inComment &&
      updateFenceState(raw, fence, {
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
    if (fence.inFence) continue;
    if (htmlComment.inComment) {
      advanceHtmlCommentBlockState(raw, htmlComment);
      continue;
    }
    const leadingIndent = countLeadingIndentColumns(raw);
    const isListNestedLine = indentState.inList && leadingIndent >= indentState.listContentIndent;
    if (advanceIndentedCodeState(raw, indentState)) continue;
    if (advanceHtmlCommentBlockState(raw, htmlComment)) continue;
    if (leadingIndent > 3 || isListNestedLine) continue;

    // CommonMark ATX heading: up to 3 leading spaces (never a tab), 1-6 '#', whitespace, content, optional space + closing '#'s
    const m = raw.match(/^ {0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/);
    if (m) {
      const text = m[2].trim();
      if (!text) continue;
      headings.push({
        level: m[1].length,
        text,
        slug: allocSlug(text),
        line: i + 1,
      });
    }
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
