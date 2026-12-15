import { RangeSetBuilder, StateField, type EditorState, type Extension, type Text } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";

const RAINBOW_COLUMN_COUNT = 8;
const MAX_LINE_LEN_FOR_RAINBOW = 20_000;
const MAX_DOC_LEN_FOR_MULTILINE_SCAN = 2_000_000;

export interface CsvLineSpan {
  from: number;
  to: number;
  colIndex: number;
}

export interface CsvLineScanState {
  inQuotes: boolean;
  colIndex: number;
}

const DEFAULT_LINE_STATE: CsvLineScanState = { inQuotes: false, colIndex: 0 };

/**
 * RFC 4180 quote-aware field span tokenizer for a single physical CSV/TSV line,
 * supporting multiline quoted field continuation via `startState` and avoiding
 * false quote entry on mid-field quotes (e.g. `12" monitor,299`).
 */
export function scanCsvLineWithState(
  line: string,
  delimiter: string,
  startState: CsvLineScanState = DEFAULT_LINE_STATE,
): { spans: CsvLineSpan[]; endState: CsvLineScanState } {
  const delim = delimiter || ",";
  const spans: CsvLineSpan[] = [];
  let colIndex = startState.colIndex;
  let fieldStart = 0;
  let inQuotes = startState.inQuotes;
  let atFieldStart = !inQuotes;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          i += 1; // escaped double quote inside quoted field
        } else {
          inQuotes = false;
        }
      }
      continue;
    }

    if (ch === delim) {
      if (i > fieldStart) {
        spans.push({ from: fieldStart, to: i, colIndex });
      }
      colIndex += 1;
      fieldStart = i + 1;
      atFieldStart = true;
      continue;
    }

    if (ch === '"' && atFieldStart) {
      inQuotes = true;
      atFieldStart = false;
      continue;
    }

    if (atFieldStart) {
      atFieldStart = false;
    }
  }

  if (line.length > fieldStart) {
    spans.push({ from: fieldStart, to: line.length, colIndex });
  }

  return {
    spans,
    endState: inQuotes ? { inQuotes: true, colIndex } : { inQuotes: false, colIndex: 0 },
  };
}

/**
 * RFC 4180 quote-aware field span tokenizer for a single CSV/TSV line.
 */
export function parseCsvLineFieldSpans(
  line: string,
  delimiter: string,
  startState: CsvLineScanState = DEFAULT_LINE_STATE,
): CsvLineSpan[] {
  return scanCsvLineWithState(line, delimiter, startState).spans;
}

/**
 * Computes the quote/column continuation state at the start of each line up to `targetLine`
 * (1-based) in a CodeMirror Text document.
 */
export function getCsvLineStartStateInDoc(
  doc: Text,
  targetLine: number,
  delimiter: string,
): CsvLineScanState {
  if (targetLine <= 1 || doc.length > MAX_DOC_LEN_FOR_MULTILINE_SCAN) {
    return DEFAULT_LINE_STATE;
  }
  const limit = Math.min(targetLine, doc.lines);
  let state: CsvLineScanState = DEFAULT_LINE_STATE;
  for (let ln = 1; ln < limit; ln += 1) {
    const lineText = doc.line(ln).text;
    if (!state.inQuotes && !lineText.includes('"')) {
      continue;
    }
    if (lineText.length <= MAX_LINE_LEN_FOR_RAINBOW) {
      state = scanCsvLineWithState(lineText, delimiter, state).endState;
    } else {
      state = DEFAULT_LINE_STATE;
    }
  }
  return state;
}

/**
 * Counts quote-aware CSV column index at `colPos` within a single line,
 * handling empty fields (`,,c`, `a,,,d`), mid-field quotes (`12" monitor,299`),
 * and multiline quoted continuation (`startState`) accurately.
 */
export function getCsvCursorColumnInfoFromLines(
  headerLine: string,
  currentLine: string,
  colPos: number,
  delimiter: string,
  startState: CsvLineScanState = DEFAULT_LINE_STATE,
): { colIndex: number; header: string } {
  const delim = delimiter || ",";
  const cleanHeader = headerLine.replace(/\r$/, "");
  const headerSpans = parseCsvLineFieldSpans(cleanHeader, delim);
  const headers: string[] = [];
  for (const s of headerSpans) {
    const rawHeader = cleanHeader.slice(s.from, s.to);
    const isQuoted = rawHeader.length >= 2 && rawHeader.startsWith('"') && rawHeader.endsWith('"');
    headers[s.colIndex] = (
      isQuoted ? rawHeader.slice(1, -1).replace(/""/g, '"') : rawHeader
    ).trim();
  }

  const cleanCurrent = currentLine.replace(/\r$/, "");
  const limit = Math.max(0, Math.min(colPos, cleanCurrent.length));
  let colIndex = startState.colIndex;
  let inQuotes = startState.inQuotes;
  let atFieldStart = !inQuotes;
  for (let i = 0; i < limit; i += 1) {
    const ch = cleanCurrent[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleanCurrent[i + 1] === '"') {
          i += 1;
        } else {
          inQuotes = false;
        }
      }
      continue;
    }
    if (ch === delim) {
      colIndex += 1;
      atFieldStart = true;
      continue;
    }
    if (ch === '"' && atFieldStart) {
      inQuotes = true;
      atFieldStart = false;
      continue;
    }
    if (atFieldStart) {
      atFieldStart = false;
    }
  }

  return {
    colIndex,
    header: headers[colIndex] || `Col ${colIndex + 1}`,
  };
}

export function extractCsvHeaderRecord(docText: string, delimiter: string): string {
  const delim = delimiter || ",";
  const lines = docText.split("\n");
  if (lines.length === 0) return "";
  let state: CsvLineScanState = DEFAULT_LINE_STATE;
  const recordLines: string[] = [];
  const maxHeaderLines = Math.min(lines.length, 32);
  for (let i = 0; i < maxHeaderLines; i += 1) {
    const clean = lines[i].replace(/\r$/, "");
    recordLines.push(clean);
    state = scanCsvLineWithState(clean, delim, state).endState;
    if (!state.inQuotes) break;
  }
  return recordLines.join("\n");
}

export function extractCsvHeaderRecordFromDoc(
  doc: { lines: number; line: (n: number) => { text: string } },
  delimiter: string,
): string {
  const delim = delimiter || ",";
  if (doc.lines < 1) return "";
  let state: CsvLineScanState = DEFAULT_LINE_STATE;
  const recordLines: string[] = [];
  const maxHeaderLines = Math.min(doc.lines, 32);
  for (let lineNo = 1; lineNo <= maxHeaderLines; lineNo += 1) {
    const clean = doc.line(lineNo).text.replace(/\r$/, "");
    recordLines.push(clean);
    state = scanCsvLineWithState(clean, delim, state).endState;
    if (!state.inQuotes) break;
  }
  return recordLines.join("\n");
}

export function getCsvCursorColumnInfo(
  docText: string,
  offset: number,
  delimiter: string,
): { colIndex: number; header: string } {
  const headerLine = extractCsvHeaderRecord(docText, delimiter);

  const clamped = Math.max(0, Math.min(offset, docText.length));
  const lineStart = clamped === 0 ? 0 : docText.lastIndexOf("\n", clamped - 1) + 1;
  const lineEndIdx = docText.indexOf("\n", clamped);
  const lineEnd = lineEndIdx >= 0 ? lineEndIdx : docText.length;
  const currentLine = docText.slice(lineStart, lineEnd);
  const colPos = clamped - lineStart;

  let startState: CsvLineScanState = DEFAULT_LINE_STATE;
  if (lineStart > 0 && docText.length <= MAX_DOC_LEN_FOR_MULTILINE_SCAN) {
    const beforeLines = docText.slice(0, lineStart - 1).split("\n");
    for (const rawLine of beforeLines) {
      const clean = rawLine.replace(/\r$/, "");
      if (!startState.inQuotes && !clean.includes('"')) continue;
      startState = scanCsvLineWithState(clean, delimiter, startState).endState;
    }
  }

  return getCsvCursorColumnInfoFromLines(headerLine, currentLine, colPos, delimiter, startState);
}

function computeAllCsvLineStates(doc: Text, delimiter: string): CsvLineScanState[] | null {
  if (doc.length > MAX_DOC_LEN_FOR_MULTILINE_SCAN) {
    return null;
  }
  const states: CsvLineScanState[] = new Array(doc.lines + 1);
  let cur: CsvLineScanState = DEFAULT_LINE_STATE;
  for (let ln = 1; ln <= doc.lines; ln += 1) {
    states[ln] = cur;
    const text = doc.line(ln).text;
    if (!cur.inQuotes && !text.includes('"')) {
      continue;
    }
    if (text.length <= MAX_LINE_LEN_FOR_RAINBOW) {
      cur = scanCsvLineWithState(text, delimiter, cur).endState;
    } else {
      cur = DEFAULT_LINE_STATE;
    }
  }
  return states;
}

export function createRainbowCsvSupport(
  delimiter: string,
  hasHeader = true,
): {
  extension: Extension;
  getLineStartState: (state: EditorState, lineNumber: number) => CsvLineScanState;
} {
  const delim = delimiter || ",";
  const lineStatesField = StateField.define<CsvLineScanState[] | null>({
    create(state) {
      return computeAllCsvLineStates(state.doc, delim);
    },
    update(value, tr) {
      if (!tr.docChanged) return value;
      return computeAllCsvLineStates(tr.newDoc, delim);
    },
  });

  const viewPlugin = ViewPlugin.fromClass(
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
        const lineStartStates = view.state.field(lineStatesField);

        for (const { from, to } of view.visibleRanges) {
          let pos = from;
          while (pos <= to) {
            const line = view.state.doc.lineAt(pos);
            if (!visitedLines.has(line.number)) {
              visitedLines.add(line.number);
              if (line.length > 0 && line.length <= MAX_LINE_LEN_FOR_RAINBOW) {
                const startState = lineStartStates?.[line.number] ?? DEFAULT_LINE_STATE;
                const spans = parseCsvLineFieldSpans(line.text, delim, startState);
                for (const span of spans) {
                  const colorIdx = span.colIndex % RAINBOW_COLUMN_COUNT;
                  builder.add(
                    line.from + span.from,
                    line.from + span.to,
                    Decoration.mark({
                      class: `cm-rainbow-csv-${colorIdx}${hasHeader && line.number === 1 ? " is-header" : ""}`,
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

  return {
    extension: [lineStatesField, viewPlugin],
    getLineStartState(state: EditorState, lineNumber: number): CsvLineScanState {
      const states = state.field(lineStatesField, false);
      return states?.[lineNumber] ?? DEFAULT_LINE_STATE;
    },
  };
}

export function createRainbowCsvExtension(delimiter: string, hasHeader = true): Extension {
  return createRainbowCsvSupport(delimiter, hasHeader).extension;
}
