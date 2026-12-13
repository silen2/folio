import {
  advanceIndentedCodeState,
  countLeadingIndentColumns,
  createFenceState,
  createIndentedCodeState,
  findFrontmatterEndLine,
  resetIndentedCodeStateAfterBlock,
  updateFenceState,
} from "./markdownCore";

export interface FrontmatterEntry {
  key: string;
  value: string | string[];
}

export interface ParsedFrontmatter {
  entries: FrontmatterEntry[];
  body: string;
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

export function extractFrontmatter(markdown: string): ParsedFrontmatter | null {
  const allLines = markdown.split(/\r?\n/);
  const fmEnd = findFrontmatterEndLine(allLines);
  if (fmEnd <= 1) return null;

  const lineEnding = markdown.includes("\r\n") ? "\r\n" : "\n";
  const body = allLines.slice(fmEnd).join(lineEnding);
  const lines = allLines.slice(1, fmEnd - 1);
  const entries: FrontmatterEntry[] = [];

  let activeEntry: FrontmatterEntry | null = null;
  let activeAcceptsList = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Multi-line YAML list item ("- item" or "  - item")
    const listItemMatch = /^\s*-\s+(.+)$/.exec(rawLine);
    if (listItemMatch && activeEntry && (activeAcceptsList || /^[ \t]+/.test(rawLine))) {
      const itemVal = unquoteYamlScalar(listItemMatch[1]);
      if (Array.isArray(activeEntry.value)) {
        activeEntry.value.push(itemVal);
      } else {
        activeEntry.value = activeEntry.value
          ? [activeEntry.value, itemVal]
          : [itemVal];
      }
      continue;
    }

    // Indented continuation (block scalar or nested map line — must precede `#` comment check so block scalars keep `## ...`)
    if (/^[ \t]+/.test(rawLine) && activeEntry) {
      if (trimmed.startsWith("#") && activeAcceptsList) continue;
      if (Array.isArray(activeEntry.value)) {
        activeEntry.value.push(unquoteYamlScalar(trimmed));
      } else {
        activeEntry.value = activeEntry.value ? `${activeEntry.value} ${trimmed}` : trimmed;
      }
      continue;
    }

    if (trimmed.startsWith("#")) continue;

    const kvMatch = /^([\p{L}\p{N}_.-]+)\s*:(?:[ \t]+(.*)|[ \t]*)$/u.exec(rawLine);
    if (!kvMatch) {
      return null;
    }

    const key = kvMatch[1].trim();
    const rawValue = (kvMatch[2] ?? "").trim();

    if (!rawValue) {
      const entry: FrontmatterEntry = { key, value: [] };
      entries.push(entry);
      activeEntry = entry;
      activeAcceptsList = true;
      continue;
    }

    if (/^[|>][+-]?\d*$/.test(rawValue)) {
      const entry: FrontmatterEntry = { key, value: "" };
      entries.push(entry);
      activeEntry = entry;
      activeAcceptsList = false;
      continue;
    }

    activeAcceptsList = false;
    if (rawValue.startsWith("[") && rawValue.endsWith("]")) {
      const items = rawValue
        .slice(1, -1)
        .split(",")
        .map((part) => unquoteYamlScalar(part))
        .filter(Boolean);
      const entry: FrontmatterEntry = { key, value: items };
      entries.push(entry);
      activeEntry = entry;
    } else {
      const entry: FrontmatterEntry = { key, value: unquoteYamlScalar(rawValue) };
      entries.push(entry);
      activeEntry = entry;
    }
  }

  const validEntries = entries.filter((entry) =>
    Array.isArray(entry.value) ? entry.value.length > 0 : entry.value.length > 0,
  );
  if (validEntries.length === 0) return null;

  return { entries: validEntries, body };
}

// Linear-time GFM task patterns (zero catastrophic backtracking on repeated `> ` prefixes).
// Index scanning requires non-whitespace task text after `]` (per GFM spec), whereas
// line-targeted toggling also accepts `- [ ]\n  continuation` lines already confirmed by DOM AST.
const GFM_TASK_LINE_PATTERN = /^([ \t]*(?:>[ \t]*)*(?:[-*+]|\d+[.)])[ \t]+\[)([ xX])(\][ \t]+\S.*)$/;
const GFM_TASK_LINE_AT_LINE_PATTERN =
  /^([ \t]*(?:>[ \t]*)*(?:[-*+]|\d+[.)])[ \t]+\[)([ xX])(\](?:[ \t].*|$))$/;

export function toggleTaskListCheckboxAtLine(markdown: string, lineNumber1Based: number): string {
  if (lineNumber1Based < 1) return markdown;
  const lineEnding = markdown.includes("\r\n") ? "\r\n" : "\n";
  const lines = markdown.split(/\r?\n/);
  const idx = lineNumber1Based - 1;
  if (idx < 0 || idx >= lines.length) return markdown;
  const match = GFM_TASK_LINE_AT_LINE_PATTERN.exec(lines[idx]);
  if (!match) return markdown;
  const nextMark = match[2].toLowerCase() === "x" ? " " : "x";
  lines[idx] = `${match[1]}${nextMark}${match[3]}`;
  return lines.join(lineEnding);
}

export function toggleTaskListCheckbox(markdown: string, checkboxIndex: number): string {
  if (checkboxIndex < 0) return markdown;

  const lineEnding = markdown.includes("\r\n") ? "\r\n" : "\n";
  const lines = markdown.split(/\r?\n/);

  const startLine = findFrontmatterEndLine(lines);
  const fence = createFenceState();
  const indentState = createIndentedCodeState();
  const bqIndentState = createIndentedCodeState();
  let lastQuoteDepth = 0;
  let inHtmlComment = false;
  let count = 0;

  for (let i = startLine; i < lines.length; i += 1) {
    const line = lines[i];
    const wasListFence = (fence.minIndent ?? 0) > 0;
    if (
      !inHtmlComment &&
      updateFenceState(line, fence, {
        allowListIndent: indentState.inList,
        listContentIndent: indentState.listContentIndent,
      })
    ) {
      resetIndentedCodeStateAfterBlock(
        indentState,
        wasListFence || (fence.minIndent ?? 0) > 0,
      );
      resetIndentedCodeStateAfterBlock(bqIndentState);
      lastQuoteDepth = 0;
      continue;
    }
    if (fence.inFence) continue;

    if (inHtmlComment) {
      if (line.includes("-->")) {
        inHtmlComment = false;
      }
      continue;
    }

    if (advanceIndentedCodeState(line, indentState)) continue;
    if (countLeadingIndentColumns(line) >= 4 && !indentState.inList) continue;

    // CommonMark §4.6 type-2 HTML comment block starting at line head (supports short `<!-->` / `<!--->`)
    const blockCommentMatch = /^ {0,3}<!--/.exec(line);
    if (blockCommentMatch) {
      if (line.indexOf("-->", blockCommentMatch[0].length - 2) < 0) {
        inHtmlComment = true;
      }
      continue;
    }

    // Track indented code blocks nested inside blockquotes (e.g. `>     - [ ] code`)
    let quoteDepth = 0;
    let afterQuote = line;
    while (true) {
      const qm = /^ {0,3}>[ \t]?/.exec(afterQuote);
      if (!qm) break;
      quoteDepth += 1;
      afterQuote = afterQuote.slice(qm[0].length);
    }
    if (quoteDepth > 0) {
      if (quoteDepth !== lastQuoteDepth) {
        resetIndentedCodeStateAfterBlock(bqIndentState);
        lastQuoteDepth = quoteDepth;
      }
      if (advanceIndentedCodeState(afterQuote, bqIndentState)) continue;
      if (countLeadingIndentColumns(afterQuote) >= 4 && !bqIndentState.inList) continue;
    } else if (lastQuoteDepth > 0) {
      resetIndentedCodeStateAfterBlock(bqIndentState);
      lastQuoteDepth = 0;
    }

    const match = GFM_TASK_LINE_PATTERN.exec(line);
    if (match) {
      if (count === checkboxIndex) {
        const nextMark = match[2].toLowerCase() === "x" ? " " : "x";
        lines[i] = `${match[1]}${nextMark}${match[3]}`;
        return lines.join(lineEnding);
      }
      count += 1;
    }
  }

  return markdown;
}

export interface TextEditResult {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

export function wrapMarkdownSelection(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  prefix: string,
  suffix: string = prefix,
  placeholder = "",
): TextEditResult {
  const selected = value.slice(selectionStart, selectionEnd);
  // Toggle off if already wrapped right around selection
  const before = value.slice(Math.max(0, selectionStart - prefix.length), selectionStart);
  const after = value.slice(selectionEnd, selectionEnd + suffix.length);
  if (selected.length > 0 && before === prefix && after === suffix) {
    const nextValue =
      value.slice(0, selectionStart - prefix.length) +
      selected +
      value.slice(selectionEnd + suffix.length);
    return {
      value: nextValue,
      selectionStart: selectionStart - prefix.length,
      selectionEnd: selectionEnd - prefix.length,
    };
  }

  const inner = selected || placeholder;
  const nextValue =
    value.slice(0, selectionStart) + prefix + inner + suffix + value.slice(selectionEnd);
  return {
    value: nextValue,
    selectionStart: selectionStart + prefix.length,
    selectionEnd: selectionStart + prefix.length + inner.length,
  };
}

export function insertMarkdownLink(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  placeholder = "链接文本",
): TextEditResult {
  const selected = value.slice(selectionStart, selectionEnd);
  const isUrl = /^https?:\/\/\S+$/i.test(selected.trim());
  if (isUrl) {
    const label = placeholder;
    const inserted = `[${label}](${selected.trim()})`;
    return {
      value: value.slice(0, selectionStart) + inserted + value.slice(selectionEnd),
      selectionStart: selectionStart + 1,
      selectionEnd: selectionStart + 1 + label.length,
    };
  }
  const label = selected || placeholder;
  const urlPlaceholder = "https://";
  const inserted = `[${label}](${urlPlaceholder})`;
  const urlStart = selectionStart + label.length + 3;
  return {
    value: value.slice(0, selectionStart) + inserted + value.slice(selectionEnd),
    selectionStart: urlStart,
    selectionEnd: urlStart + urlPlaceholder.length,
  };
}

export function indentMarkdownLines(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  outdent: boolean,
  tabSize = 2,
): TextEditResult {
  const indentSpaces = " ".repeat(Math.max(1, tabSize));
  const lineStart = selectionStart <= 0 ? 0 : value.lastIndexOf("\n", selectionStart - 1) + 1;
  const lineEndRaw = value.indexOf("\n", selectionEnd);
  const lineEnd = lineEndRaw === -1 ? value.length : lineEndRaw;

  const block = value.slice(lineStart, lineEnd);
  const lines = block.split("\n");
  let firstLineDelta = 0;
  let lastLineDelta = 0;

  const nextLines = lines.map((line, index) => {
    if (!outdent) {
      if (index === 0) firstLineDelta = indentSpaces.length;
      if (index === lines.length - 1) lastLineDelta = indentSpaces.length;
      return `${indentSpaces}${line}`;
    }
    let stripped = line;
    if (line.startsWith(indentSpaces)) {
      stripped = line.slice(indentSpaces.length);
    } else if (line.startsWith("\t")) {
      stripped = line.slice(1);
    } else {
      const leadingSpaces = /^ +/.exec(line)?.[0].length ?? 0;
      const toRemove = Math.min(leadingSpaces, indentSpaces.length);
      stripped = line.slice(toRemove);
    }
    const removed = line.length - stripped.length;
    if (index === 0) firstLineDelta = -removed;
    if (index === lines.length - 1) lastLineDelta = -removed;
    return stripped;
  });

  const nextBlock = nextLines.join("\n");
  const nextValue = value.slice(0, lineStart) + nextBlock + value.slice(lineEnd);
  const origLastNl = block.lastIndexOf("\n");
  const origLastLineStart = origLastNl >= 0 ? lineStart + origLastNl + 1 : lineStart;
  const endColInLastLine = Math.max(0, selectionEnd - origLastLineStart);
  const nextLastNl = nextBlock.lastIndexOf("\n");
  const nextLastLineStart = nextLastNl >= 0 ? lineStart + nextLastNl + 1 : lineStart;
  const nextStart = Math.max(lineStart, selectionStart + firstLineDelta);
  const nextEnd = Math.max(
    nextStart,
    nextLastLineStart + Math.max(0, endColInLastLine + lastLineDelta),
  );
  return {
    value: nextValue,
    selectionStart: nextStart,
    selectionEnd: nextEnd,
  };
}

export function continueMarkdownListOnEnter(
  value: string,
  selectionStart: number,
  selectionEnd: number,
): TextEditResult | null {
  if (selectionStart !== selectionEnd) return null;
  const lineStart = selectionStart <= 0 ? 0 : value.lastIndexOf("\n", selectionStart - 1) + 1;
  // Do not auto-continue list markers inside fenced code blocks
  if (lineStart > 0) {
    const priorLines = value.slice(0, lineStart - 1).split(/\r?\n/);
    const fence = createFenceState();
    for (const ln of priorLines) {
      updateFenceState(ln, fence);
    }
    if (fence.inFence) return null;
  }
  const lineEndRaw = value.indexOf("\n", selectionStart);
  const lineEnd = lineEndRaw === -1 ? value.length : lineEndRaw;

  // Only handle Enter at or inside the current line; check text before cursor
  const beforeCursor = value.slice(lineStart, selectionStart);
  const afterCursor = value.slice(selectionStart, lineEnd);

  // Task list: "- [ ] text" or "- [x] text"
  const taskMatch = /^(\s*)([-*+])\s+\[[ xX]\]\s+(.*)$/.exec(beforeCursor);
  if (taskMatch) {
    const [, indent, marker, rest] = taskMatch;
    if (!rest.trim() && !afterCursor.trim()) {
      // Empty task item -> exit list cleanly
      const nextValue = value.slice(0, lineStart) + value.slice(lineEnd);
      return { value: nextValue, selectionStart: lineStart, selectionEnd: lineStart };
    }
    const insertion = `\n${indent}${marker} [ ] `;
    const nextValue = value.slice(0, selectionStart) + insertion + value.slice(selectionEnd);
    const pos = selectionStart + insertion.length;
    return { value: nextValue, selectionStart: pos, selectionEnd: pos };
  }

  // Unordered list: "- text", "* text", "+ text"
  const ulMatch = /^(\s*)([-*+])\s+(.*)$/.exec(beforeCursor);
  if (ulMatch) {
    const [, indent, marker, rest] = ulMatch;
    if (!rest.trim() && !afterCursor.trim()) {
      const nextValue = value.slice(0, lineStart) + value.slice(lineEnd);
      return { value: nextValue, selectionStart: lineStart, selectionEnd: lineStart };
    }
    const insertion = `\n${indent}${marker} `;
    const nextValue = value.slice(0, selectionStart) + insertion + value.slice(selectionEnd);
    const pos = selectionStart + insertion.length;
    return { value: nextValue, selectionStart: pos, selectionEnd: pos };
  }

  // Ordered list: "1. text"
  const olMatch = /^(\s*)(\d+)\.\s+(.*)$/.exec(beforeCursor);
  if (olMatch) {
    const [, indent, numStr, rest] = olMatch;
    if (!rest.trim() && !afterCursor.trim()) {
      const nextValue = value.slice(0, lineStart) + value.slice(lineEnd);
      return { value: nextValue, selectionStart: lineStart, selectionEnd: lineStart };
    }
    const nextNum = Number.parseInt(numStr, 10) + 1;
    const insertion = `\n${indent}${nextNum}. `;
    const nextValue = value.slice(0, selectionStart) + insertion + value.slice(selectionEnd);
    const pos = selectionStart + insertion.length;
    return { value: nextValue, selectionStart: pos, selectionEnd: pos };
  }

  // Blockquote: "> text"
  const quoteMatch = /^(\s*>\s+)(.*)$/.exec(beforeCursor);
  if (quoteMatch) {
    const [, prefix, rest] = quoteMatch;
    if (!rest.trim() && !afterCursor.trim()) {
      const nextValue = value.slice(0, lineStart) + value.slice(lineEnd);
      return { value: nextValue, selectionStart: lineStart, selectionEnd: lineStart };
    }
    const insertion = `\n${prefix}`;
    const nextValue = value.slice(0, selectionStart) + insertion + value.slice(selectionEnd);
    const pos = selectionStart + insertion.length;
    return { value: nextValue, selectionStart: pos, selectionEnd: pos };
  }

  return null;
}

export interface MinimalTextDiff {
  start: number;
  end: number;
  inserted: string;
}

/**
 * Computes the smallest contiguous slice replacement turning `before` into `after`,
 * allowing native `execCommand("insertText")` to preserve browser undo history cleanly.
 */
export function computeMinimalTextDiff(before: string, after: string): MinimalTextDiff {
  let start = 0;
  const minLen = Math.min(before.length, after.length);
  while (start < minLen && before.charCodeAt(start) === after.charCodeAt(start)) {
    start += 1;
  }

  let endBefore = before.length;
  let endAfter = after.length;
  while (
    endBefore > start &&
    endAfter > start &&
    before.charCodeAt(endBefore - 1) === after.charCodeAt(endAfter - 1)
  ) {
    endBefore -= 1;
    endAfter -= 1;
  }

  return {
    start,
    end: endBefore,
    inserted: after.slice(start, endAfter),
  };
}

export function toggleMarkdownLinePrefix(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  prefix: string,
): TextEditResult {
  const lineStart = selectionStart <= 0 ? 0 : value.lastIndexOf("\n", selectionStart - 1) + 1;
  const lineEndRaw = value.indexOf("\n", selectionEnd);
  const lineEnd = lineEndRaw === -1 ? value.length : lineEndRaw;

  const block = value.slice(lineStart, lineEnd);
  const lines = block.split("\n");
  const allHavePrefix = lines.every((line) => line.startsWith(prefix));

  let firstDelta = 0;
  let lastDelta = 0;
  const nextLines = lines.map((line, idx) => {
    if (allHavePrefix) {
      const stripped = line.slice(prefix.length);
      if (idx === 0) firstDelta = -prefix.length;
      if (idx === lines.length - 1) lastDelta = -prefix.length;
      return stripped;
    }
    if (idx === 0) firstDelta = prefix.length;
    if (idx === lines.length - 1) lastDelta = prefix.length;
    return `${prefix}${line}`;
  });

  const nextBlock = nextLines.join("\n");
  const nextValue = value.slice(0, lineStart) + nextBlock + value.slice(lineEnd);
  const origLastNl = block.lastIndexOf("\n");
  const origLastLineStart = origLastNl >= 0 ? lineStart + origLastNl + 1 : lineStart;
  const endColInLastLine = Math.max(0, selectionEnd - origLastLineStart);
  const nextLastNl = nextBlock.lastIndexOf("\n");
  const nextLastLineStart = nextLastNl >= 0 ? lineStart + nextLastNl + 1 : lineStart;
  const nextStart = Math.max(lineStart, selectionStart + firstDelta);
  const nextEnd = Math.max(
    nextStart,
    nextLastLineStart + Math.max(0, endColInLastLine + lastDelta),
  );
  return {
    value: nextValue,
    selectionStart: nextStart,
    selectionEnd: nextEnd,
  };
}

export function insertMarkdownCodeBlock(
  value: string,
  selectionStart: number,
  selectionEnd: number,
): TextEditResult {
  const selected = value.slice(selectionStart, selectionEnd);
  const needsLeadingNewline = selectionStart > 0 && value[selectionStart - 1] !== "\n";
  const lead = needsLeadingNewline ? "\n" : "";
  const body = selected || "code";
  const block = `${lead}\`\`\`\n${body}\n\`\`\`\n`;
  const nextValue = value.slice(0, selectionStart) + block + value.slice(selectionEnd);
  const bodyStart = selectionStart + lead.length + 4;
  return {
    value: nextValue,
    selectionStart: bodyStart,
    selectionEnd: bodyStart + body.length,
  };
}

export function insertMarkdownTable(
  value: string,
  selectionStart: number,
  selectionEnd: number,
): TextEditResult {
  const needsLeadingNewline = selectionStart > 0 && value[selectionStart - 1] !== "\n";
  const lead = needsLeadingNewline ? "\n" : "";
  const snippet = `${lead}| Col 1 | Col 2 | Col 3 |\n| --- | --- | --- |\n|  |  |  |\n`;
  const nextValue = value.slice(0, selectionStart) + snippet + value.slice(selectionEnd);
  const cursor = selectionStart + lead.length + 2;
  return {
    value: nextValue,
    selectionStart: cursor,
    selectionEnd: cursor + 5,
  };
}
