import Papa from "papaparse";
import type { CsvGridRow, CsvTable, Locale } from "../types/workspace";

/** Sanitize an Excel worksheet title per OOXML rules (<=31 chars, no invalid chars or edge apostrophes). */
export function sanitizeWorksheetTitle(name: string): string {
  return name
    .replace(/[:\\/?*[\]]/g, "_")
    .trim()
    .replace(/^'+|'+$/g, "")
    .slice(0, 31)
    .replace(/^'+|'+$/g, "");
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
    rows,
    delimiter: delimiterOverride || parsed.meta.delimiter || ",",
  };
}

export function serializeCsv(
  table: CsvTable,
  rows = table.rows,
  hasHeader = true,
  delimiterOverride?: string,
): string {
  const output = rows.map((row) => table.keys.map((key) => row[key] ?? ""));
  const matrix = hasHeader ? [table.headers, ...output] : output;
  const raw = Papa.unparse(matrix, {
    delimiter: delimiterOverride ?? table.delimiter,
  });
  // Preserve explicit trailing blank rows on 1-column CSVs across EOF newline stripping
  if (
    table.keys.length === 1 &&
    output.length > 0 &&
    (output[output.length - 1]?.[0] ?? "") === ""
  ) {
    if (matrix.length === 1) return '""';
    return raw.replace(/\r?\n$/, (nl) => `${nl}""`);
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

function parseLooseNumber(raw: string): number | null {
  const cleaned = raw.trim().replaceAll(",", "");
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
