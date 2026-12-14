import {
  advanceHtmlCommentBlockState,
  advanceIndentedCodeState,
  countLeadingIndentColumns,
  createFenceState,
  createHtmlCommentBlockState,
  createIndentedCodeState,
  deepestListIndentAtOrBelow,
  findFrontmatterEndLine,
  resetIndentedCodeStateAfterBlock,
  updateFenceState,
} from "./markdownCore";

export type MdTableAlign = "none" | "left" | "center" | "right";

export interface ParsedMdTable {
  headers: string[];
  alignments: MdTableAlign[];
  rows: string[][];
}

export interface MdTableMatch {
  startLine: number;
  endLine: number;
  startOffset: number;
  endOffset: number;
  activeRowIndex: number; // -1 = header, -2 = separator, >= 0 = body row index
  activeColIndex: number;
  table: ParsedMdTable;
}

/**
 * Computes monospace visual display width where CJK / fullwidth characters count as 2.
 */
export function visualCellWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    const isWide =
      (code >= 0x1100 && code <= 0x115f) ||
      (code >= 0x2e80 && code <= 0x9fff) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe10 && code <= 0xfe6f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6) ||
      (code >= 0x20000 && code <= 0x2fffd) ||
      (code >= 0x30000 && code <= 0x3fffd);
    width += isWide ? 2 : 1;
  }
  return width;
}

function padVisualEnd(text: string, targetWidth: number): string {
  const diff = targetWidth - visualCellWidth(text);
  return diff > 0 ? text + " ".repeat(diff) : text;
}

function padVisualCenter(text: string, targetWidth: number): string {
  const diff = targetWidth - visualCellWidth(text);
  if (diff <= 0) return text;
  const left = Math.floor(diff / 2);
  const right = diff - left;
  return " ".repeat(left) + text + " ".repeat(right);
}

function padVisualStart(text: string, targetWidth: number): string {
  const diff = targetWidth - visualCellWidth(text);
  return diff > 0 ? " ".repeat(diff) + text : text;
}

function hasMatchingBackticks(text: string, from: number, count: number): boolean {
  for (let i = from; i < text.length; i += 1) {
    if (text[i] === "`") {
      let runEnd = i + 1;
      while (runEnd < text.length && text[runEnd] === "`") runEnd += 1;
      if (runEnd - i === count) return true;
      i = runEnd - 1;
    }
  }
  return false;
}

function stripUnescapedOuterPipes(trimmed: string): string {
  let stripped = trimmed.startsWith("|") ? trimmed.slice(1) : trimmed;
  if (stripped.endsWith("|")) {
    let backslashes = 0;
    for (let i = stripped.length - 2; i >= 0 && stripped[i] === "\\"; i -= 1) {
      backslashes += 1;
    }
    if (backslashes % 2 === 0) {
      stripped = stripped.slice(0, -1);
    }
  }
  return stripped;
}

function splitMdTableRow(line: string): string[] {
  const trimmed = line.trim();
  const stripped = stripUnescapedOuterPipes(trimmed);
  const cells: string[] = [];
  let cur = "";
  let escaped = false;
  let codeTicks = 0;

  for (let i = 0; i < stripped.length; i += 1) {
    const ch = stripped[i];
    if (escaped) {
      cur += `\\${ch}`;
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      if (codeTicks > 0) {
        if (stripped[i + 1] === "|") {
          cur += "\\|";
          i += 1;
        } else {
          cur += "\\";
        }
      } else {
        escaped = true;
      }
      continue;
    }
    if (ch === "`") {
      let runEnd = i + 1;
      while (runEnd < stripped.length && stripped[runEnd] === "`") runEnd += 1;
      const runLen = runEnd - i;
      if (codeTicks === 0) {
        if (hasMatchingBackticks(stripped, runEnd, runLen)) {
          codeTicks = runLen;
        }
      } else if (runLen === codeTicks) {
        codeTicks = 0;
      }
      cur += stripped.slice(i, runEnd);
      i = runEnd - 1;
      continue;
    }
    if (ch === "|" && codeTicks === 0) {
      cells.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (escaped) cur += "\\";
  cells.push(cur.trim());
  return cells;
}

function isSeparatorLine(line: string, headerCellCount?: number, headerLine?: string): boolean {
  const trimmed = line.trim();
  const hasPipe = trimmed.includes("|");
  if (!hasPipe && !/^:?-{1,}:?$/.test(trimmed)) return false;
  const cells = splitMdTableRow(trimmed);
  if (cells.length === 0) return false;
  if (!cells.every((cell) => /^:?-{1,}:?$/.test(cell))) return false;
  // Per GFM §4.10, header row and delimiter row must ALWAYS have identical column counts
  if (headerCellCount !== undefined && headerCellCount !== cells.length) return false;
  // Prevent Setext H2 headings (`| Col |\n---`) or YAML block-scalar keys (`description: |\n---`) from being treated as tables
  if (!hasPipe) {
    if (/^-+$/.test(trimmed)) return false;
    if (headerLine !== undefined) {
      const ht = headerLine.trim();
      if (!(ht.startsWith("|") && ht.endsWith("|"))) return false;
    }
  }
  return true;
}

function parseAlignments(line: string): MdTableAlign[] {
  return splitMdTableRow(line).map((cell) => {
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    if (left && right) return "center";
    if (left) return "left";
    if (right) return "right";
    return "none";
  });
}

function isLikelyTableRow(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || !trimmed.includes("|")) return false;
  return true;
}

export function parseMarkdownTableLines(lines: string[]): ParsedMdTable | null {
  if (lines.length < 2) return null;
  if (!isLikelyTableRow(lines[0])) return null;

  const rawHeaders = splitMdTableRow(lines[0]);
  if (!isSeparatorLine(lines[1], rawHeaders.length, lines[0])) return null;
  const rawAligns = parseAlignments(lines[1]);
  // Per GFM §4.10, header row and delimiter row must have identical column counts
  if (rawAligns.length !== rawHeaders.length) return null;
  const rawRows = lines.slice(2).map((l) => splitMdTableRow(l));
  const colCount = Math.max(
    rawHeaders.length,
    rawAligns.length,
    ...rawRows.map((r) => r.length),
  );
  if (colCount === 0) return null;

  const normalizeRow = (row: string[]) =>
    Array.from({ length: colCount }, (_, i) => row[i] ?? "");

  return {
    headers: normalizeRow(rawHeaders),
    alignments: Array.from({ length: colCount }, (_, i) => rawAligns[i] ?? "none"),
    rows: rawRows.map(normalizeRow),
  };
}

function escapePipesForMarkdownTable(text: string): string {
  // GFM §4.10 splits table cells on unescaped '|' BEFORE parsing inline code spans,
  // so every unescaped '|' (even inside backticks) must be escaped as '\|'.
  let out = "";
  let backslashes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "\\") {
      backslashes += 1;
      out += ch;
      continue;
    }
    if (ch === "|" && backslashes % 2 === 0) {
      out += "\\|";
      backslashes = 0;
      continue;
    }
    backslashes = 0;
    out += ch;
  }
  return out;
}

export function formatMarkdownTable(table: ParsedMdTable): string {
  const colCount = Math.max(1, table.headers.length);
  const sanitize = (raw: string) =>
    escapePipesForMarkdownTable(raw.replace(/\r?\n/g, " "));
  const cleanHeaders = Array.from({ length: colCount }, (_, c) => sanitize(table.headers[c] ?? ""));
  const cleanRows = table.rows.map((row) =>
    Array.from({ length: colCount }, (_, c) => sanitize(row[c] ?? "")),
  );

  const widths = Array.from({ length: colCount }, (_, c) => {
    const align = table.alignments[c] ?? "none";
    const minSepW = align === "center" ? 5 : align === "left" || align === "right" ? 4 : 3;
    let maxW = Math.max(minSepW, visualCellWidth(cleanHeaders[c]));
    for (const row of cleanRows) {
      const w = visualCellWidth(row[c]);
      if (w > maxW) maxW = w;
    }
    return maxW;
  });

  const formatCell = (clean: string, c: number) => {
    const align = table.alignments[c] ?? "none";
    if (align === "right") return padVisualStart(clean, widths[c]);
    if (align === "center") return padVisualCenter(clean, widths[c]);
    return padVisualEnd(clean, widths[c]);
  };

  const headerLine = `| ${widths.map((_, c) => formatCell(cleanHeaders[c], c)).join(" | ")} |`;
  const sepLine = `| ${widths
    .map((w, c) => {
      const align = table.alignments[c] ?? "none";
      if (align === "center") return `:${"-".repeat(Math.max(3, w - 2))}:`;
      if (align === "left") return `:${"-".repeat(Math.max(3, w - 1))}`;
      if (align === "right") return `${"-".repeat(Math.max(3, w - 1))}:`;
      return "-".repeat(Math.max(3, w));
    })
    .join(" | ")} |`;

  const bodyLines = cleanRows.map(
    (row) => `| ${widths.map((_, c) => formatCell(row[c], c)).join(" | ")} |`,
  );

  return [headerLine, sepLine, ...bodyLines].join("\n");
}

interface LineSpan {
  text: string;
  start: number;
  end: number;
}

function getLineSpans(doc: string): LineSpan[] {
  const spans: LineSpan[] = [];
  let start = 0;
  for (let i = 0; i <= doc.length; i += 1) {
    if (i === doc.length || doc[i] === "\n") {
      const rawEnd = i > start && doc[i - 1] === "\r" ? i - 1 : i;
      spans.push({ text: doc.slice(start, rawEnd), start, end: rawEnd });
      start = i + 1;
    }
  }
  return spans;
}

function isDisplayMathLine(line: string): boolean {
  if (countLeadingIndentColumns(line) > 3) return false;
  const trimmed = line.trim();
  if (trimmed === "$$") return true;
  return (
    trimmed.startsWith("$$") &&
    trimmed.endsWith("$$") &&
    trimmed.length > 4 &&
    !trimmed.slice(2, -2).includes("$$")
  );
}

function isBlockInterruptingLine(line: string, stripCols = 0): boolean {
  let probe = line;
  if (stripCols > 0) {
    let cols = 0;
    let idx = 0;
    while (idx < line.length && cols < stripCols) {
      if (line[idx] === " ") cols += 1;
      else if (line[idx] === "\t") cols += 4 - (cols % 4);
      else break;
      idx += 1;
    }
    probe = line.slice(idx);
  }
  if (/^\s{0,3}(?:`{3,}|~{3,})/.test(probe)) return true;
  if (/^ {0,3}<!--/.test(probe)) return true;
  if (isDisplayMathLine(probe)) return true;
  if (/^\s{0,3}#{1,6}(?:\s|$)/.test(probe)) return true;
  if (/^\s{0,3}>/.test(probe)) return true;
  if (/^\s{0,3}(?:[-*+]|\d{1,9}[.)])\s+/.test(probe)) return true;
  if (/^\s{0,3}(?:-\s*){3,}$|^\s{0,3}(?:\*\s*){3,}$|^\s{0,3}(?:_\s*){3,}$/.test(probe)) return true;
  return false;
}

function findAllTableBlocks(
  spans: LineSpan[],
): Array<{ startLine: number; endLine: number; table: ParsedMdTable }> {
  const blocks: Array<{ startLine: number; endLine: number; table: ParsedMdTable }> = [];
  const startLine = findFrontmatterEndLine(spans.map((s) => s.text));
  const fence = createFenceState();
  const indentState = createIndentedCodeState();
  const htmlComment = createHtmlCommentBlockState();
  let inBlockMath = false;

  for (let i = startLine; i < spans.length; i += 1) {
    const raw = spans[i].text;
    if (!fence.inFence && !inBlockMath && htmlComment.inComment) {
      if (advanceHtmlCommentBlockState(raw, htmlComment, indentState)) continue;
    }
    const wasListFence = (fence.minIndent ?? 0) > 0;
    const prevFenceMinIndent = fence.minIndent;
    if (
      !inBlockMath &&
      !htmlComment.inComment &&
      updateFenceState(raw, fence, {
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
      );
      continue;
    }
    if (fence.inFence) continue;
    const trimmed = raw.trim();
    if (inBlockMath) {
      if (trimmed === "$$" && countLeadingIndentColumns(raw) <= 3) {
        inBlockMath = false;
        resetIndentedCodeStateAfterBlock(indentState);
      }
      continue;
    }
    if (advanceHtmlCommentBlockState(raw, htmlComment, indentState)) continue;
    if (advanceIndentedCodeState(raw, indentState)) continue;
    if (trimmed === "$$" && countLeadingIndentColumns(raw) <= 3) {
      inBlockMath = true;
      resetIndentedCodeStateAfterBlock(indentState);
      continue;
    }
    if (isDisplayMathLine(raw)) {
      resetIndentedCodeStateAfterBlock(indentState);
      continue;
    }
    const rawIndent = countLeadingIndentColumns(raw);
    const activeListIndent = indentState.inList
      ? deepestListIndentAtOrBelow(indentState.listIndents, rawIndent, 0)
      : 0;
    const tableIndentLimit = activeListIndent > 0 ? activeListIndent + 4 : 4;
    if (rawIndent >= tableIndentLimit) continue;
    // Per CommonMark/GFM, a line indented less than an active list item's content column
    // immediately after a paragraph line is a lazy continuation, NOT a GFM table.
    if (
      indentState.inList &&
      indentState.wasInParagraphBeforeLine &&
      rawIndent < indentState.maxListContentIndent
    ) {
      continue;
    }
    const stripCols = activeListIndent;
    if (isBlockInterruptingLine(raw, stripCols)) continue;

    if (
      i + 1 < spans.length &&
      countLeadingIndentColumns(spans[i + 1].text) >= activeListIndent &&
      countLeadingIndentColumns(spans[i + 1].text) < tableIndentLimit &&
      isLikelyTableRow(raw) &&
      isSeparatorLine(spans[i + 1].text, splitMdTableRow(raw).length, raw)
    ) {
      let endLine = i + 1;
      while (
        endLine + 1 < spans.length &&
        countLeadingIndentColumns(spans[endLine + 1].text) >= activeListIndent &&
        countLeadingIndentColumns(spans[endLine + 1].text) < tableIndentLimit &&
        !isBlockInterruptingLine(spans[endLine + 1].text, stripCols) &&
        isLikelyTableRow(spans[endLine + 1].text)
      ) {
        endLine += 1;
      }
      const parsed = parseMarkdownTableLines(
        spans.slice(i, endLine + 1).map((s) => s.text),
      );
      if (parsed) {
        blocks.push({ startLine: i, endLine, table: parsed });
        resetIndentedCodeStateAfterBlock(
          indentState,
          activeListIndent > 0,
          activeListIndent > 0 ? activeListIndent : undefined,
        );
        i = endLine;
      }
    }
  }

  return blocks;
}

export function findMarkdownTableAtOffset(doc: string, offset: number): MdTableMatch | null {
  const spans = getLineSpans(doc);
  const blocks = findAllTableBlocks(spans);
  const clamped = Math.max(0, Math.min(offset, doc.length));

  for (const block of blocks) {
    const startOffset = spans[block.startLine].start;
    const endOffset = spans[block.endLine].end;
    if (clamped >= startOffset && clamped <= endOffset) {
      let lineIdx = block.startLine;
      for (let i = block.startLine; i <= block.endLine; i += 1) {
        if (clamped >= spans[i].start && (i === block.endLine || clamped < spans[i + 1].start)) {
          lineIdx = i;
          break;
        }
      }
      const lineText = spans[lineIdx].text;
      const colInLine = Math.max(0, clamped - spans[lineIdx].start);
      // Count unescaped '|' outside inline code spans before cursor (ignoring leading '|')
      let pipes = 0;
      let codeTicks = 0;
      let escaped = false;
      const trimmedLead = lineText.indexOf("|");
      const scanStart =
        trimmedLead >= 0 && lineText.slice(0, trimmedLead).trim() === "" ? trimmedLead + 1 : 0;
      const scanLimit = Math.min(colInLine, lineText.length);
      for (let c = scanStart; c < scanLimit; c += 1) {
        const ch = lineText[c];
        if (escaped) {
          escaped = false;
          continue;
        }
        if (ch === "\\") {
          if (codeTicks > 0) {
            if (lineText[c + 1] === "|") c += 1;
          } else {
            escaped = true;
          }
          continue;
        }
        if (ch === "`") {
          let runEnd = c + 1;
          while (runEnd < lineText.length && lineText[runEnd] === "`") runEnd += 1;
          const runLen = runEnd - c;
          if (codeTicks === 0) {
            if (hasMatchingBackticks(lineText, runEnd, runLen)) {
              codeTicks = runLen;
            }
          } else if (runLen === codeTicks) {
            codeTicks = 0;
          }
          c = runEnd - 1;
          continue;
        }
        if (ch === "|" && codeTicks === 0) pipes += 1;
      }
      const activeColIndex = Math.max(0, Math.min(block.table.headers.length - 1, pipes));
      const rel = lineIdx - block.startLine;
      const activeRowIndex = rel === 0 ? -1 : rel === 1 ? -2 : rel - 2;

      return {
        startLine: block.startLine,
        endLine: block.endLine,
        startOffset,
        endOffset,
        activeRowIndex,
        activeColIndex,
        table: block.table,
      };
    }
  }
  return null;
}

export function formatAllMarkdownTables(doc: string): { text: string; formattedCount: number } {
  const spans = getLineSpans(doc);
  const blocks = findAllTableBlocks(spans);
  if (blocks.length === 0) return { text: doc, formattedCount: 0 };

  const eol = doc.includes("\r\n") ? "\r\n" : "\n";
  let out = "";
  let cursor = 0;
  let formattedCount = 0;

  for (const block of blocks) {
    const startOffset = spans[block.startLine].start;
    const endOffset = spans[block.endLine].end;
    const original = doc.slice(startOffset, endOffset);
    const leadingIndent = /^([ \t]*)/.exec(spans[block.startLine].text)?.[1] ?? "";
    const formatted = formatMarkdownTable(block.table)
      .split("\n")
      .map((ln) => `${leadingIndent}${ln}`)
      .join(eol);
    out += doc.slice(cursor, startOffset) + formatted;
    if (formatted !== original) formattedCount += 1;
    cursor = endOffset;
  }
  out += doc.slice(cursor);
  return { text: out, formattedCount };
}

export function insertMdTableRow(
  table: ParsedMdTable,
  bodyRowIndex: number,
  position: "above" | "below" = "below",
): ParsedMdTable {
  const blank = Array.from({ length: table.headers.length }, () => "");
  const rows = [...table.rows];
  const insertAt =
    bodyRowIndex < 0
      ? 0
      : position === "above"
        ? Math.max(0, Math.min(rows.length, bodyRowIndex))
        : Math.max(0, Math.min(rows.length, bodyRowIndex + 1));
  rows.splice(insertAt, 0, blank);
  return { ...table, rows };
}

export function deleteMdTableRow(table: ParsedMdTable, bodyRowIndex: number): ParsedMdTable {
  if (table.rows.length <= 1 || bodyRowIndex < 0 || bodyRowIndex >= table.rows.length) {
    return table;
  }
  return {
    ...table,
    rows: table.rows.filter((_, idx) => idx !== bodyRowIndex),
  };
}

export function insertMdTableColumn(
  table: ParsedMdTable,
  colIndex: number,
  position: "left" | "right" = "right",
  headerLabel = "Column",
): ParsedMdTable {
  const insertAt =
    position === "left"
      ? Math.max(0, Math.min(table.headers.length, colIndex))
      : Math.max(0, Math.min(table.headers.length, colIndex + 1));
  const headers = [...table.headers];
  headers.splice(insertAt, 0, headerLabel);
  const alignments = [...table.alignments];
  alignments.splice(insertAt, 0, "none");
  const rows = table.rows.map((r) => {
    const copy = [...r];
    copy.splice(insertAt, 0, "");
    return copy;
  });
  return { headers, alignments, rows };
}

export function deleteMdTableColumn(table: ParsedMdTable, colIndex: number): ParsedMdTable {
  if (table.headers.length <= 1 || colIndex < 0 || colIndex >= table.headers.length) {
    return table;
  }
  return {
    headers: table.headers.filter((_, i) => i !== colIndex),
    alignments: table.alignments.filter((_, i) => i !== colIndex),
    rows: table.rows.map((r) => r.filter((_, i) => i !== colIndex)),
  };
}

export function setMdTableColumnAlign(
  table: ParsedMdTable,
  colIndex: number,
  align: MdTableAlign,
): ParsedMdTable {
  if (colIndex < 0 || colIndex >= table.alignments.length) return table;
  const alignments = [...table.alignments];
  alignments[colIndex] = align;
  return { ...table, alignments };
}
