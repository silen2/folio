import Papa from "papaparse";
import type { CsvGridRow, CsvTable, Locale } from "../types/workspace";

/**
 * Reconciles cached `.xlsx` formula coordinates after the active sheet's CSV content changes.
 * - Drops formulas for individual cells whose displayed value was overwritten.
 * - Clears all formulas when row/column counts change or multiple headers move (preventing coordinate drift).
 */
export function reconcileXlsxSheetFormulas(
  prevCsv: string,
  nextCsv: string,
  prevFormulas: Record<string, string> | undefined,
  forceClear = false,
): Record<string, string> | undefined {
  if (!prevFormulas || Object.keys(prevFormulas).length === 0) return undefined;
  if (forceClear) return undefined;
  if (prevCsv === nextCsv) return prevFormulas;

  const parseRaw = (text: string): string[][] => {
    const normalized = text.replace(/\r?\n$/, "");
    if (!normalized) return [];
    const res = Papa.parse<string[]>(normalized, { delimiter: ",", skipEmptyLines: false });
    return (res.data ?? []).map((row) => (Array.isArray(row) ? row.map((c) => c ?? "") : []));
  };

  const prevMatrix = parseRaw(prevCsv);
  const nextMatrix = parseRaw(nextCsv);
  if (prevMatrix.length !== nextMatrix.length) return undefined;
  for (let r = 0; r < prevMatrix.length; r += 1) {
    if (prevMatrix[r].length !== nextMatrix[r].length) return undefined;
  }
  if (prevMatrix.length > 0) {
    let changedHeaderCells = 0;
    for (let c = 0; c < prevMatrix[0].length; c += 1) {
      if (prevMatrix[0][c] !== nextMatrix[0][c]) changedHeaderCells += 1;
    }
    if (changedHeaderCells >= 2) return undefined;
  }

  const nextFormulas: Record<string, string> = {};
  for (const [key, formula] of Object.entries(prevFormulas)) {
    const [rStr, cStr] = key.split(":");
    const r = Number.parseInt(rStr, 10);
    const c = Number.parseInt(cStr, 10);
    if (
      Number.isInteger(r) &&
      Number.isInteger(c) &&
      prevMatrix[r]?.[c] === nextMatrix[r]?.[c]
    ) {
      nextFormulas[key] = formula;
    }
  }
  return Object.keys(nextFormulas).length > 0 ? nextFormulas : undefined;
}

/** Sanitize an Excel worksheet title per OOXML rules (<=31 chars, no invalid chars or edge apostrophes). */
export function sanitizeWorksheetTitle(name: string): string {
  const stripEdges = (s: string) => {
    let cur = s.trim();
    let prev = "";
    while (cur !== prev) {
      prev = cur;
      cur = cur.replace(/^'+|'+$/g, "").trim();
    }
    return cur;
  };
  // Slice by Unicode code points so non-BMP emoji near column 31 never emit unpaired UTF-16 surrogates
  const truncated = Array.from(stripEdges(name.replace(/[:\\/?*[\]]/g, "_")))
    .slice(0, 31)
    .join("");
  return stripEdges(truncated);
}

export function parseCsvTable(
  text: string,
  hasHeader: boolean,
  locale: Locale,
  delimiterOverride?: string,
): CsvTable {
  const normalized = text.replace(/\r?\n$/, "");
  const parsed =
    normalized.length === 0
      ? { data: [] as string[][], meta: { delimiter: delimiterOverride || "," } }
      : Papa.parse<string[]>(normalized, {
          skipEmptyLines: false,
          ...(delimiterOverride ? { delimiter: delimiterOverride } : {}),
        });
  const sourceRows = parsed.data.map((row) => row.map((cell) => cell ?? ""));
  let width = 1;
  for (let i = 0; i < sourceRows.length; i += 1) {
    if (sourceRows[i].length > width) width = sourceRows[i].length;
  }
  const firstRow = hasHeader ? sourceRows.shift() ?? [] : [];
  const keys = Array.from({ length: width }, (_, index) => `column_${index}`);
  const rawHeaders = hasHeader ? keys.map((_, index) => firstRow[index] ?? "") : undefined;
  const headers = keys.map(
    (_, index) =>
      firstRow[index]?.trim() ||
      (locale === "en-US"
        ? `Column ${index + 1}`
        : locale === "ko-KR"
          ? `열 ${index + 1}`
          : `列 ${index + 1}`),
  );
  const rows = sourceRows.map(
    (row, index) =>
      Object.fromEntries([
        ["__rowId", `row-${index}`],
        ...keys.map((key, column) => [key, row[column] ?? ""]),
      ]) as CsvGridRow,
  );
  return {
    keys,
    headers,
    ...(rawHeaders ? { rawHeaders } : {}),
    rows,
    delimiter: delimiterOverride || parsed.meta.delimiter || ",",
  };
}

export function serializeCsv(
  table: CsvTable,
  rows = table.rows,
  hasHeader = true,
  delimiterOverride?: string,
  options?: { newline?: "\r\n" | "\n"; trailingNewline?: boolean },
): string {
  const output = rows.map((row) => table.keys.map((key) => row[key] ?? ""));
  const serializedHeaders =
    table.rawHeaders && table.rawHeaders.length === table.keys.length
      ? table.rawHeaders
      : table.headers;
  const matrix = hasHeader ? [serializedHeaders, ...output] : output;
  const newline = options?.newline;
  let raw = Papa.unparse(matrix, {
    delimiter: delimiterOverride ?? table.delimiter,
    ...(newline ? { newline } : {}),
  });
  // Preserve explicit trailing blank rows on 1-column CSVs across EOF newline stripping
  if (
    table.keys.length === 1 &&
    output.length > 0 &&
    (output[output.length - 1]?.[0] ?? "") === ""
  ) {
    if (matrix.length === 1) {
      raw = '""';
    } else {
      raw = raw.replace(/\r?\n$/, (nl) => `${nl}""`);
    }
  }
  if (options?.trailingNewline && raw.length > 0 && !raw.endsWith("\n")) {
    raw += newline ?? "\r\n";
  }
  return raw;
}

export interface CsvColumnStats {
  header: string;
  totalRows: number;
  nonEmpty: number;
  uniqueCount: number;
  numericCount: number;
  sum?: number;
  avg?: number;
  min?: number;
  max?: number;
}

const STRICT_THOUSANDS_NUMBER_RE = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;

function parseLooseNumber(raw: string): number | null {
  const trimmed = raw.trim();
  const cleaned = STRICT_THOUSANDS_NUMBER_RE.test(trimmed)
    ? trimmed.replaceAll(",", "")
    : trimmed;
  if (!cleaned || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(cleaned)) {
    return null;
  }
  // Exclude 16+ digit Snowflake / order IDs from numeric stats to avoid IEEE-754 precision loss
  if (/^[+-]?\d{16,}$/.test(cleaned)) {
    return null;
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

export function formatStatNumber(value: number): string {
  if (Number.isInteger(value)) return value.toLocaleString("en-US");
  return Number(value.toFixed(4)).toLocaleString("en-US", { maximumFractionDigits: 4 });
}

export function computeCsvColumnStats(
  rows: CsvGridRow[],
  key: string,
  header: string,
): CsvColumnStats {
  const unique = new Set<string>();
  let nonEmpty = 0;
  let numericCount = 0;
  let sum = 0;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;

  for (const row of rows) {
    const raw = (row[key] ?? "").trim();
    if (!raw) continue;
    nonEmpty += 1;
    unique.add(raw);
    const num = parseLooseNumber(raw);
    if (num !== null) {
      numericCount += 1;
      sum += num;
      if (num < min) min = num;
      if (num > max) max = num;
    }
  }

  return {
    header,
    totalRows: rows.length,
    nonEmpty,
    uniqueCount: unique.size,
    numericCount,
    ...(numericCount > 0
      ? {
          sum,
          avg: sum / numericCount,
          min,
          max,
        }
      : {}),
  };
}

/**
 * Maps a 1-based physical line number in raw RFC 4180 CSV text to the corresponding
 * 0-based data row index in `CsvTable.rows` (returning -1 for header lines).
 * Properly accounts for embedded newlines inside quoted fields.
 */
export function mapCsvPhysicalLineToRowIndex(
  content: string,
  physicalLine: number,
  hasHeader: boolean,
  delimiter = ",",
): number {
  const targetLine = Math.max(1, physicalLine);
  const delimCode = delimiter.length > 0 ? delimiter.charCodeAt(0) : 44;
  let currentLine = 1;
  let logicalRecord = 0;
  let inQuotes = false;
  let atFieldStart = true;

  for (let i = 0; i < content.length; i += 1) {
    if (currentLine >= targetLine) {
      return logicalRecord - (hasHeader ? 1 : 0);
    }
    const ch = content.charCodeAt(i);
    if (inQuotes) {
      if (ch === 34) {
        if (content.charCodeAt(i + 1) === 34) {
          i += 1;
        } else {
          inQuotes = false;
        }
      } else if (ch === 10 || (ch === 13 && content.charCodeAt(i + 1) !== 10)) {
        currentLine += 1;
      }
      continue;
    }
    if (ch === 34 && atFieldStart) {
      inQuotes = true;
      atFieldStart = false;
    } else if (ch === delimCode) {
      atFieldStart = true;
    } else if (ch === 10 || (ch === 13 && content.charCodeAt(i + 1) !== 10)) {
      currentLine += 1;
      logicalRecord += 1;
      atFieldStart = true;
    } else if (ch !== 13) {
      atFieldStart = false;
    }
  }
  return logicalRecord - (hasHeader ? 1 : 0);
}

/**
 * Maps a raw character offset in RFC 4180 CSV text to its 0-based `(rowIndex, colIndex)`
 * in `CsvTable` (returning `rowIndex: -1` for header cells when `hasHeader` is true).
 */
export function mapCsvOffsetToCell(
  content: string,
  offset: number,
  hasHeader: boolean,
  delimiter = ",",
): { rowIndex: number; colIndex: number } {
  const limit = Math.max(0, Math.min(offset, content.length));
  const delimCode = delimiter.length > 0 ? delimiter.charCodeAt(0) : 44;
  let logicalRecord = 0;
  let colIndex = 0;
  let inQuotes = false;
  let atFieldStart = true;

  for (let i = 0; i < limit; i += 1) {
    const ch = content.charCodeAt(i);
    if (inQuotes) {
      if (ch === 34) {
        if (i + 1 < limit && content.charCodeAt(i + 1) === 34) {
          i += 1;
        } else {
          inQuotes = false;
        }
      }
      continue;
    }
    if (ch === 34 && atFieldStart) {
      inQuotes = true;
      atFieldStart = false;
    } else if (ch === delimCode) {
      colIndex += 1;
      atFieldStart = true;
    } else if (ch === 10 || (ch === 13 && content.charCodeAt(i + 1) !== 10)) {
      logicalRecord += 1;
      colIndex = 0;
      atFieldStart = true;
    } else if (ch !== 13) {
      atFieldStart = false;
    }
  }
  return { rowIndex: logicalRecord - (hasHeader ? 1 : 0), colIndex };
}

export interface CsvDelimiterScore {
  isClean: boolean;
  modeCols: number;
  uniformRatio: number;
  headerMatches: boolean;
}

/**
 * Scores how cleanly `rawText` splits into a rectangular multi-column table under `delimiter`.
 */
export function scoreCsvDelimiterParse(
  rawText: string,
  delimiter?: string,
): CsvDelimiterScore {
  const trimmed = rawText.replace(/\r?\n$/, "");
  if (!trimmed) {
    return { isClean: false, modeCols: 0, uniformRatio: 0, headerMatches: false };
  }
  const parsed = Papa.parse<string[]>(trimmed, {
    delimiter: delimiter || undefined,
    preview: 50,
    skipEmptyLines: false,
  });
  const rows = parsed.data.filter((r) => !(r.length === 1 && r[0] === ""));
  if (rows.length === 0) {
    return { isClean: false, modeCols: 0, uniformRatio: 0, headerMatches: false };
  }
  const counts = rows.map((r) => r.length);
  const freq = new Map<number, number>();
  for (const c of counts) {
    freq.set(c, (freq.get(c) ?? 0) + 1);
  }
  let modeCols = 0;
  let bestFreq = -1;
  for (const [cols, count] of freq.entries()) {
    if (count > bestFreq || (count === bestFreq && cols > modeCols)) {
      bestFreq = count;
      modeCols = cols;
    }
  }
  const uniformRatio = bestFreq / counts.length;
  const headerMatches = counts[0] === modeCols;
  return {
    isClean: modeCols >= 2 && uniformRatio >= 0.95 && headerMatches,
    modeCols,
    uniformRatio,
    headerMatches,
  };
}
