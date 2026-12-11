import { RangeSetBuilder, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";

const RAINBOW_COLUMN_COUNT = 8;
const MAX_LINE_LEN_FOR_RAINBOW = 20_000;

export interface CsvLineSpan {
  from: number;
  to: number;
  colIndex: number;
}

/**
 * RFC 4180 quote-aware field span tokenizer for a single CSV/TSV line.
 */
export function parseCsvLineFieldSpans(line: string, delimiter: string): CsvLineSpan[] {
  const delim = delimiter || ",";
  const spans: CsvLineSpan[] = [];
  let colIndex = 0;
  let fieldStart = 0;
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        i += 1; // escaped double quote
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (!inQuotes && ch === delim) {
      if (i > fieldStart) {
        spans.push({ from: fieldStart, to: i, colIndex });
      }
      colIndex += 1;
      fieldStart = i + 1;
    }
  }
  if (line.length > fieldStart) {
    spans.push({ from: fieldStart, to: line.length, colIndex });
  }
  return spans;
}

/**
 * Counts quote-aware CSV column index at `colPos` within a single line,
 * handling empty fields (`,,c`, `a,,,d`) accurately.
 */
export function getCsvCursorColumnInfoFromLines(
  headerLine: string,
  currentLine: string,
  colPos: number,
  delimiter: string,
): { colIndex: number; header: string } {
  const delim = delimiter || ",";
  const cleanHeader = headerLine.replace(/\r$/, "");
  const headerSpans = parseCsvLineFieldSpans(cleanHeader, delim);
  const headers: string[] = [];
  for (const s of headerSpans) {
    headers[s.colIndex] = cleanHeader
      .slice(s.from, s.to)
      .trim()
      .replace(/^"(.*)"$/, "$1")
      .replace(/""/g, '"');
  }

  const cleanCurrent = currentLine.replace(/\r$/, "");
  const limit = Math.max(0, Math.min(colPos, cleanCurrent.length));
  let colIndex = 0;
  let inQuotes = false;
  for (let i = 0; i < limit; i += 1) {
    const ch = cleanCurrent[i];
    if (ch === '"') {
      if (inQuotes && cleanCurrent[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (!inQuotes && ch === delim) {
      colIndex += 1;
    }
  }

  return {
    colIndex,
    header: headers[colIndex] || `Col ${colIndex + 1}`,
  };
}

export function getCsvCursorColumnInfo(
  docText: string,
  offset: number,
  delimiter: string,
): { colIndex: number; header: string } {
  const firstNewline = docText.indexOf("\n");
  const headerLine = firstNewline >= 0 ? docText.slice(0, firstNewline) : docText;

  const clamped = Math.max(0, Math.min(offset, docText.length));
  const lineStart = clamped === 0 ? 0 : docText.lastIndexOf("\n", clamped - 1) + 1;
  const lineEndIdx = docText.indexOf("\n", clamped);
  const lineEnd = lineEndIdx >= 0 ? lineEndIdx : docText.length;
  const currentLine = docText.slice(lineStart, lineEnd);
  const colPos = clamped - lineStart;

  return getCsvCursorColumnInfoFromLines(headerLine, currentLine, colPos, delimiter);
}

export function createRainbowCsvExtension(delimiter: string): Extension {
  const delim = delimiter || ",";
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = this.build(view);
      }

      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged) {
          this.decorations = this.build(update.view);
        }
      }

      private build(view: EditorView): DecorationSet {
        const builder = new RangeSetBuilder<Decoration>();
        const visitedLines = new Set<number>();

        for (const { from, to } of view.visibleRanges) {
          let pos = from;
          while (pos <= to) {
            const line = view.state.doc.lineAt(pos);
            if (!visitedLines.has(line.number)) {
              visitedLines.add(line.number);
              if (line.length > 0 && line.length <= MAX_LINE_LEN_FOR_RAINBOW) {
                const spans = parseCsvLineFieldSpans(line.text, delim);
                for (const span of spans) {
                  const colorIdx = span.colIndex % RAINBOW_COLUMN_COUNT;
                  builder.add(
                    line.from + span.from,
                    line.from + span.to,
                    Decoration.mark({
                      class: `cm-rainbow-csv-${colorIdx}${line.number === 1 ? " is-header" : ""}`,
                    }),
                  );
                }
              }
            }
            if (line.to >= to) break;
            pos = line.to + 1;
          }
        }
        return builder.finish();
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
}
