import { createFenceState, findFrontmatterEndLine, updateFenceState } from "./markdownCore";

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
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(markdown);
  if (!match) return null;

  const yamlBlock = match[1];
  const body = markdown.slice(match[0].length);
  const lines = yamlBlock.split(/\r?\n/);
  const entries: FrontmatterEntry[] = [];

  let activeListEntry: FrontmatterEntry | null = null;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    // Multi-line YAML list item ("  - item")
    const listItemMatch = /^\s+-\s+(.+)$/.exec(rawLine);
    if (listItemMatch && activeListEntry) {
      const itemVal = unquoteYamlScalar(listItemMatch[1]);
      if (Array.isArray(activeListEntry.value)) {
        activeListEntry.value.push(itemVal);
      } else {
        activeListEntry.value = activeListEntry.value
          ? [activeListEntry.value, itemVal]
          : [itemVal];
      }
      continue;
    }

    const kvMatch = /^([A-Za-z0-9_\-\u4e00-\u9fa5.]+)\s*:\s*(.*)$/.exec(trimmed);
    if (!kvMatch) {
      activeListEntry = null;
      continue;
    }

    const key = kvMatch[1].trim();
    const rawValue = kvMatch[2].trim();

    if (!rawValue) {
      const entry: FrontmatterEntry = { key, value: [] };
      entries.push(entry);
      activeListEntry = entry;
      continue;
    }

    activeListEntry = null;
    if (rawValue.startsWith("[") && rawValue.endsWith("]")) {
      const items = rawValue
        .slice(1, -1)
        .split(",")
        .map((part) => unquoteYamlScalar(part))
        .filter(Boolean);
      entries.push({ key, value: items });
    } else {
      entries.push({ key, value: unquoteYamlScalar(rawValue) });
    }
  }

  const validEntries = entries.filter((entry) =>
    Array.isArray(entry.value) ? entry.value.length > 0 : entry.value.length > 0,
  );
  if (validEntries.length === 0) return null;

  return { entries: validEntries, body };
}

export function toggleTaskListCheckbox(markdown: string, checkboxIndex: number): string {
  if (checkboxIndex < 0) return markdown;

  const lineEnding = markdown.includes("\r\n") ? "\r\n" : "\n";
  const lines = markdown.split(/\r?\n/);

  const startLine = extractFrontmatter(markdown) ? findFrontmatterEndLine(lines) : 0;
  const fence = createFenceState();
  let count = 0;
  // Matches standard list tasks, ordered `1)` tasks, and tasks inside blockquotes / GitHub alerts
  const taskPattern = /^((?:\s*>\s*)*\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\](?:\s|$).*)$/;

  for (let i = startLine; i < lines.length; i += 1) {
    const line = lines[i];
    if (updateFenceState(line, fence)) continue;
    if (fence.inFence) continue;

    const match = taskPattern.exec(line);
    if (!match) continue;

    if (count === checkboxIndex) {
      const nextMark = match[2].toLowerCase() === "x" ? " " : "x";
      lines[i] = `${match[1]}${nextMark}${match[3]}`;
      return lines.join(lineEnding);
    }
    count += 1;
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
): TextEditResult {
  const selected = value.slice(selectionStart, selectionEnd);
  const isUrl = /^https?:\/\/\S+$/i.test(selected.trim());
  if (isUrl) {
    const label = "链接文本";
    const inserted = `[${label}](${selected.trim()})`;
    return {
      value: value.slice(0, selectionStart) + inserted + value.slice(selectionEnd),
      selectionStart: selectionStart + 1,
      selectionEnd: selectionStart + 1 + label.length,
    };
  }
  const label = selected || "链接文本";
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
  let totalDelta = 0;

  const nextLines = lines.map((line, index) => {
    if (!outdent) {
      if (index === 0) firstLineDelta = indentSpaces.length;
      totalDelta += indentSpaces.length;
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
    totalDelta -= removed;
    return stripped;
  });

  const nextValue = value.slice(0, lineStart) + nextLines.join("\n") + value.slice(lineEnd);
  return {
    value: nextValue,
    selectionStart: Math.max(lineStart, selectionStart + firstLineDelta),
    selectionEnd: Math.max(lineStart, selectionEnd + totalDelta),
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
  let totalDelta = 0;
  const nextLines = lines.map((line, idx) => {
    if (allHavePrefix) {
      const stripped = line.slice(prefix.length);
      if (idx === 0) firstDelta = -prefix.length;
      totalDelta -= prefix.length;
      return stripped;
    }
    if (idx === 0) firstDelta = prefix.length;
    totalDelta += prefix.length;
    return `${prefix}${line}`;
  });

  const nextValue = value.slice(0, lineStart) + nextLines.join("\n") + value.slice(lineEnd);
  return {
    value: nextValue,
    selectionStart: Math.max(lineStart, selectionStart + firstDelta),
    selectionEnd: Math.max(lineStart, selectionEnd + totalDelta),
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
