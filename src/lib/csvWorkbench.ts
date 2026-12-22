import Papa from "papaparse";
import type { CsvGridRow, CsvTable } from "../types/workspace";
import { stripGodotBbcodeToPlainText, validateGodotBbcodeTags } from "./bbcode";
import { setOwnProp } from "./jsonShared";

export { validateGodotBbcodeTags };

let generatedRowSeq = 1;

function nextRowId(prefix = "row"): string {
  generatedRowSeq += 1;
  return `${prefix}-${Date.now()}-${generatedRowSeq}`;
}

export function cloneCsvTable(table: CsvTable): CsvTable {
  return {
    keys: [...table.keys],
    headers: [...table.headers],
    ...(table.rawHeaders ? { rawHeaders: [...table.rawHeaders] } : {}),
    rows: table.rows.map((row) => ({ ...row })),
    delimiter: table.delimiter,
  };
}

function nextColumnKey(existingKeys: string[]): string {
  const used = new Set(existingKeys);
  let idx = existingKeys.length;
  while (used.has(`column_${idx}`)) {
    idx += 1;
  }
  return `column_${idx}`;
}

// ============================================================================
// Module 2: Column/Row Operations, Smart Cloning & Excel 2D Clipboard
// ============================================================================

export function addCsvColumn(
  table: CsvTable,
  headerName: string,
  defaultValue = "",
  insertAtIndex?: number,
): CsvTable {
  const cleanHeader = headerName.trim() || `Column ${table.keys.length + 1}`;
  const newKey = nextColumnKey(table.keys);
  const pos =
    insertAtIndex === undefined
      ? table.keys.length
      : Math.max(0, Math.min(table.keys.length, insertAtIndex));

  const keys = [...table.keys];
  keys.splice(pos, 0, newKey);
  const headers = [...table.headers];
  headers.splice(pos, 0, cleanHeader);
  const rawHeaders = table.rawHeaders ? [...table.rawHeaders] : undefined;
  rawHeaders?.splice(pos, 0, cleanHeader);
  const rows = table.rows.map((row) => ({
    ...row,
    [newKey]: defaultValue,
  }));

  return { ...table, keys, headers, ...(rawHeaders ? { rawHeaders } : {}), rows };
}

export function renameCsvColumn(
  table: CsvTable,
  colKey: string,
  nextHeader: string,
): CsvTable {
  const idx = table.keys.indexOf(colKey);
  if (idx < 0) return table;
  const trimmed = nextHeader.trim();
  if (!trimmed) return table;
  const headers = [...table.headers];
  headers[idx] = trimmed;
  const rawHeaders = table.rawHeaders ? [...table.rawHeaders] : undefined;
  if (rawHeaders && idx < rawHeaders.length) rawHeaders[idx] = trimmed;
  return { ...table, headers, ...(rawHeaders ? { rawHeaders } : {}) };
}

export function deleteCsvColumn(table: CsvTable, colKey: string): CsvTable {
  if (table.keys.length <= 1) return table;
  const idx = table.keys.indexOf(colKey);
  if (idx < 0) return table;
  const keys = table.keys.filter((k) => k !== colKey);
  const headers = table.headers.filter((_, i) => i !== idx);
  const rawHeaders = table.rawHeaders?.filter((_, i) => i !== idx);
  const rows = table.rows.map((row) => {
    const next = { ...row };
    delete next[colKey];
    return next;
  });
  return { ...table, keys, headers, ...(rawHeaders ? { rawHeaders } : {}), rows };
}

export function moveCsvColumn(
  table: CsvTable,
  fromIndex: number,
  toIndex: number,
): CsvTable {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= table.keys.length ||
    toIndex >= table.keys.length ||
    fromIndex === toIndex
  ) {
    return table;
  }
  const keys = [...table.keys];
  const headers = [...table.headers];
  const rawHeaders = table.rawHeaders ? [...table.rawHeaders] : undefined;
  const [movedKey] = keys.splice(fromIndex, 1);
  const [movedHeader] = headers.splice(fromIndex, 1);
  keys.splice(toIndex, 0, movedKey);
  headers.splice(toIndex, 0, movedHeader);
  if (rawHeaders) {
    const [movedRaw] = rawHeaders.splice(fromIndex, 1);
    rawHeaders.splice(toIndex, 0, movedRaw);
  }
  return { ...table, keys, headers, ...(rawHeaders ? { rawHeaders } : {}) };
}

export function insertCsvRowAt(
  table: CsvTable,
  rowIndex: number,
  position: "above" | "below" = "below",
): CsvTable {
  const blankRow = Object.fromEntries([
    ["__rowId", nextRowId("ins")],
    ...table.keys.map((k) => [k, ""]),
  ]) as CsvGridRow;
  const rows = [...table.rows];
  const clamped = Math.max(0, Math.min(rows.length, rowIndex));
  const target = position === "above" ? clamped : Math.min(rows.length, clamped + 1);
  rows.splice(target, 0, blankRow);
  return { ...table, rows };
}

/**
 * Smartly increments IDs or numbered dialogue codes:
 * - "1001" -> "1002"
 * - "DLG_010" -> "DLG_020" (if divisible by 10 >= 10) or "DLG_001" -> "DLG_002"
 */
export function smartIncrementCellValue(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return raw;
  if (/^\d+$/.test(trimmed)) {
    const width = trimmed.length;
    try {
      const next = (BigInt(trimmed) + 1n).toString();
      return trimmed.startsWith("0") && next.length < width ? next.padStart(width, "0") : next;
    } catch {
      return raw;
    }
  }
  const match = /^(.*?)(\d+)$/.exec(trimmed);
  if (!match) return raw;
  const [, prefix, digits] = match;
  try {
    const num = BigInt(digits);
    const step = num >= 10n && num % 10n === 0n ? 10n : 1n;
    const nextNum = (num + step).toString().padStart(digits.length, "0");
    return `${prefix}${nextNum}`;
  } catch {
    return raw;
  }
}

export function cloneCsvRowAt(table: CsvTable, rowIndex: number): CsvTable {
  if (rowIndex < 0 || rowIndex >= table.rows.length) return table;
  const source = table.rows[rowIndex];
  const cloned: CsvGridRow = {
    ...source,
    __rowId: nextRowId("clone"),
  };
  const firstKey = table.keys[0];
  if (firstKey && source[firstKey]) {
    const rawKey = source[firstKey];
    const incremented = smartIncrementCellValue(rawKey);
    if (incremented !== rawKey) {
      // Avoid colliding with an already-existing key in the first column.
      // Try the immediate next value first; if already taken, jump directly past
      // the largest matching numeric suffix in O(N) so large tables (>100 rows)
      // never collide.
      const existing = new Set(table.rows.map((r) => (r[firstKey] ?? "").trim()));
      let candidate = incremented;
      if (existing.has(candidate)) {
        const trimmed = rawKey.trim();
        if (/^\d+$/.test(trimmed)) {
          try {
            const width = trimmed.length;
            const preserveZero = trimmed.startsWith("0");
            let maxVal = BigInt(trimmed);
            for (const val of existing) {
              const tVal = val.trim();
              if (/^\d+$/.test(tVal)) {
                const n = BigInt(tVal);
                if (n > maxVal) maxVal = n;
              }
            }
            let next = maxVal + 1n;
            const formatPure = (n: bigint) => {
              const s = n.toString();
              return preserveZero && s.length < width ? s.padStart(width, "0") : s;
            };
            candidate = formatPure(next);
            while (existing.has(candidate)) {
              next += 1n;
              candidate = formatPure(next);
            }
          } catch {
            // Fall back to incremented candidate if BigInt conversion unexpectedly fails
          }
        } else {
          const match = /^(.*?)(\d+)$/.exec(trimmed);
          if (match) {
            const [, prefix, digits] = match;
            try {
              const baseNum = BigInt(digits);
              const step = baseNum >= 10n && baseNum % 10n === 0n ? 10n : 1n;
              let maxVal = baseNum;
              for (const val of existing) {
                const tVal = val.trim();
                if (!tVal.startsWith(prefix)) continue;
                const rest = tVal.slice(prefix.length);
                if (/^\d+$/.test(rest)) {
                  const n = BigInt(rest);
                  if (n > maxVal) maxVal = n;
                }
              }
              let next = step === 10n ? (maxVal / 10n + 1n) * 10n : maxVal + 1n;
              candidate = `${prefix}${next.toString().padStart(digits.length, "0")}`;
              while (existing.has(candidate)) {
                next += step;
                candidate = `${prefix}${next.toString().padStart(digits.length, "0")}`;
              }
            } catch {
              // Fall back to incremented candidate
            }
          }
        }
      }
      cloned[firstKey] = candidate;
    }
  }
  const rows = [...table.rows];
  rows.splice(rowIndex + 1, 0, cloned);
  return { ...table, rows };
}

export function parseExcelClipboardMatrix(rawText: string): string[][] {
  if (!rawText) return [];
  const normalized = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  // Trim single trailing newline Excel appends to copied ranges
  const cleaned = normalized.endsWith("\n") ? normalized.slice(0, -1) : normalized;
  if (!cleaned) return [];
  const parsed = Papa.parse<string[]>(cleaned, {
    delimiter: "\t",
    skipEmptyLines: false,
  });
  return parsed.data.map((row) => row.map((cell) => cell ?? ""));
}

export function applyClipboardMatrixToTable(
  table: CsvTable,
  matrix: string[][],
  startRowIndex: number,
  startColIndex: number,
  expandColumns = true,
): { table: CsvTable; updatedCells: number; addedRows: number; addedCols: number } {
  if (matrix.length === 0) {
    return { table, updatedCells: 0, addedRows: 0, addedCols: 0 };
  }
  let working = cloneCsvTable(table);
  const maxPasteWidth = Math.max(...matrix.map((r) => r.length));
  const safeRowStart = Math.max(0, startRowIndex);
  const safeColStart = Math.max(0, Math.min(working.keys.length, startColIndex));

  let addedCols = 0;
  if (expandColumns) {
    const neededCols = safeColStart + maxPasteWidth;
    while (working.keys.length < neededCols) {
      working = addCsvColumn(working, `Column ${working.keys.length + 1}`, "");
      addedCols += 1;
    }
  }

  let addedRows = 0;
  const neededRows = safeRowStart + matrix.length;
  while (working.rows.length < neededRows) {
    const blankRow = Object.fromEntries([
      ["__rowId", nextRowId("paste")],
      ...working.keys.map((k) => [k, ""]),
    ]) as CsvGridRow;
    working.rows.push(blankRow);
    addedRows += 1;
  }

  let updatedCells = 0;
  for (let r = 0; r < matrix.length; r += 1) {
    const targetRow = working.rows[safeRowStart + r];
    const pasteRow = matrix[r];
    for (let c = 0; c < pasteRow.length; c += 1) {
      const colKey = working.keys[safeColStart + c];
      if (!colKey) break;
      targetRow[colKey] = pasteRow[c];
      updatedCells += 1;
    }
  }

  return { table: working, updatedCells, addedRows, addedCols };
}

export function serializeRowsToTsv(
  table: CsvTable,
  rows: CsvGridRow[],
  visibleKeys?: string[],
  includeHeader = true,
): string {
  const keys = visibleKeys && visibleKeys.length > 0 ? visibleKeys : table.keys;
  const headers = keys.map((k) => {
    const idx = table.keys.indexOf(k);
    return idx >= 0 ? table.headers[idx] : k;
  });
  const body = rows.map((row) => keys.map((k) => row[k] ?? ""));
  return Papa.unparse(includeHeader ? [headers, ...body] : body, {
    delimiter: "\t",
  });
}

// ============================================================================
// Module 3: Godot Localization CSV QA Engine
// ============================================================================

export interface DetectedLocalizationTable {
  isLocalization: boolean;
  keyColKey: string;
  keyColHeader: string;
  langCols: Array<{ key: string; header: string; index: number }>;
}

export type LocalizationIssueKind =
  | "missing"
  | "duplicate-key"
  | "placeholder-mismatch"
  | "bbcode-unclosed"
  | "length-exceeded";

export interface LocalizationCellIssue {
  kind: LocalizationIssueKind;
  detail?: string;
}

export interface LocalizationLangStat {
  key: string;
  header: string;
  filled: number;
  total: number;
  missing: number;
  percent: number;
}

export interface LocalizationQaReport {
  totalActiveRows: number;
  langStats: LocalizationLangStat[];
  cellIssues: Map<string, LocalizationCellIssue[]>;
  missingRowIds: Set<string>;
  issueRowIds: Set<string>;
  duplicateKeyCount: number;
  placeholderErrorCount: number;
  bbcodeErrorCount: number;
  lengthWarningCount: number;
  totalIssues: number;
}

const KEY_COL_NAMES = new Set([
  "keys",
  "key",
  "id",
  "code",
  "text_id",
  "msg_id",
  "string_id",
  "dialogue_id",
]);

const LANG_COL_PATTERN =
  /^(zh|en|ja|jp|ko|kr|fr|de|es|pt|ru|it|th|vi|ar|tr|pl|nl|tw|hk|chs|cht)(?:[_-][a-z]{2,4})?$/i;

export function detectGodotLocalizationCsv(table: CsvTable): DetectedLocalizationTable {
  const firstKey = table.keys[0] ?? "column_0";
  const firstHeader = table.headers[0] ?? "";
  const firstMatchesKey = KEY_COL_NAMES.has(firstHeader.trim().toLowerCase());

  const langCols: Array<{ key: string; header: string; index: number }> = [];
  for (let i = 1; i < table.keys.length; i += 1) {
    const header = table.headers[i] ?? "";
    if (LANG_COL_PATTERN.test(header.trim())) {
      langCols.push({ key: table.keys[i], header, index: i });
    }
  }

  return {
    isLocalization: firstMatchesKey && langCols.length >= 1,
    keyColKey: firstKey,
    keyColHeader: firstHeader,
    langCols:
      langCols.length > 0
        ? langCols
        : table.keys.slice(1).map((key, idx) => ({
            key,
            header: table.headers[idx + 1] ?? key,
            index: idx + 1,
          })),
  };
}

export function extractPlaceholders(text: string): string[] {
  const found: string[] = [];
  // Brace placeholders: {name}, {0}, {count:02d} — skip escaped {{ and }}
  const braceRe = /\{\{|\}\}|(\{[A-Za-z0-9_.-]+(?::[^}]+)?\})/g;
  let m: RegExpExecArray | null;
  while ((m = braceRe.exec(text)) !== null) {
    if (m[1]) found.push(m[1]);
  }
  // Printf-style placeholders: %s, %d, %.2f, %1$s — skip literal %%
  const printfRe = /%%|(%(?:\d+\$)?[+-]?\d*(?:\.\d+)?[sdifuxXo])/g;
  while ((m = printfRe.exec(text)) !== null) {
    if (m[1]) found.push(m[1]);
  }
  return found.sort();
}

// validateGodotBbcodeTags is re-exported from ./bbcode (unified Godot RichTextLabel whitelist)

export function analyzeLocalizationCsv(
  table: CsvTable,
  options: {
    keyColKey: string;
    baseLangKey?: string;
    langColKeys: string[];
    maxLength?: number;
  },
): LocalizationQaReport {
  const cellIssues = new Map<string, LocalizationCellIssue[]>();
  const missingRowIds = new Set<string>();
  const issueRowIds = new Set<string>();
  const keyCounts = new Map<string, number>();

  const pushCellIssue = (rowId: string, colKey: string, issue: LocalizationCellIssue) => {
    const id = `${rowId}::${colKey}`;
    const list = cellIssues.get(id) ?? [];
    list.push(issue);
    cellIssues.set(id, list);
    issueRowIds.add(rowId);
  };

  for (const row of table.rows) {
    const keyVal = (row[options.keyColKey] ?? "").trim();
    if (keyVal) {
      keyCounts.set(keyVal, (keyCounts.get(keyVal) ?? 0) + 1);
    }
  }

  const filledCounts = new Map<string, number>();
  for (const lk of options.langColKeys) filledCounts.set(lk, 0);

  let totalActiveRows = 0;
  let duplicateKeyCount = 0;
  let placeholderErrorCount = 0;
  let bbcodeErrorCount = 0;
  let lengthWarningCount = 0;
  const maxLen = options.maxLength && options.maxLength > 0 ? options.maxLength : 0;

  for (const row of table.rows) {
    const keyVal = (row[options.keyColKey] ?? "").trim();
    if (!keyVal) continue;
    totalActiveRows += 1;

    if ((keyCounts.get(keyVal) ?? 0) > 1) {
      duplicateKeyCount += 1;
      pushCellIssue(row.__rowId, options.keyColKey, {
        kind: "duplicate-key",
        detail: keyVal,
      });
    }

    const baseText = options.baseLangKey ? (row[options.baseLangKey] ?? "") : "";
    const basePlaceholders = baseText ? extractPlaceholders(baseText) : [];

    for (const langKey of options.langColKeys) {
      const cellText = row[langKey] ?? "";
      const trimmed = cellText.trim();
      if (!trimmed) {
        missingRowIds.add(row.__rowId);
        pushCellIssue(row.__rowId, langKey, { kind: "missing" });
        continue;
      }

      filledCounts.set(langKey, (filledCounts.get(langKey) ?? 0) + 1);

      if (options.baseLangKey && langKey !== options.baseLangKey && baseText.trim().length > 0) {
        const targetPlaceholders = extractPlaceholders(cellText);
        const baseCounts = new Map<string, number>();
        for (const p of basePlaceholders) baseCounts.set(p, (baseCounts.get(p) ?? 0) + 1);
        const targetCounts = new Map<string, number>();
        for (const p of targetPlaceholders) targetCounts.set(p, (targetCounts.get(p) ?? 0) + 1);
        const missingPh: string[] = [];
        const extraPh: string[] = [];
        for (const [p, bCount] of baseCounts) {
          const diff = bCount - (targetCounts.get(p) ?? 0);
          for (let d = 0; d < diff; d += 1) missingPh.push(p);
        }
        for (const [p, tCount] of targetCounts) {
          const diff = tCount - (baseCounts.get(p) ?? 0);
          for (let d = 0; d < diff; d += 1) extraPh.push(p);
        }
        if (missingPh.length > 0 || extraPh.length > 0) {
          placeholderErrorCount += 1;
          pushCellIssue(row.__rowId, langKey, {
            kind: "placeholder-mismatch",
            detail: [...missingPh.map((p) => `-${p}`), ...extraPh.map((p) => `+${p}`)].join(", "),
          });
        }
      }

      const badBbcode = validateGodotBbcodeTags(cellText);
      if (badBbcode) {
        bbcodeErrorCount += 1;
        pushCellIssue(row.__rowId, langKey, {
          kind: "bbcode-unclosed",
          detail: badBbcode,
        });
      }

      if (maxLen > 0) {
        const plainLen = Array.from(stripGodotBbcodeToPlainText(cellText)).length;
        if (plainLen > maxLen) {
          lengthWarningCount += 1;
          pushCellIssue(row.__rowId, langKey, {
            kind: "length-exceeded",
            detail: `${plainLen}/${maxLen}`,
          });
        }
      }
    }
  }

  const langStats: LocalizationLangStat[] = options.langColKeys.map((key) => {
    const idx = table.keys.indexOf(key);
    const header = idx >= 0 ? table.headers[idx] : key;
    const filled = filledCounts.get(key) ?? 0;
    const missing = Math.max(0, totalActiveRows - filled);
    const percent = totalActiveRows > 0 ? Math.round((filled / totalActiveRows) * 100) : 100;
    return { key, header, filled, total: totalActiveRows, missing, percent };
  });

  let totalIssues = 0;
  for (const list of cellIssues.values()) totalIssues += list.length;

  return {
    totalActiveRows,
    langStats,
    cellIssues,
    missingRowIds,
    issueRowIds,
    duplicateKeyCount,
    placeholderErrorCount,
    bbcodeErrorCount,
    lengthWarningCount,
    totalIssues,
  };
}

// ============================================================================
// Module 4: SQL Data Wrangling & Cleaning Toolbox
// ============================================================================

export function isSqlNullCell(raw: string): boolean {
  const trimmed = raw.trim();
  return trimmed === "NULL" || trimmed === "\\N";
}

export function isSnowflakeLikeId(raw: string): boolean {
  return /^\d{16,20}$/.test(raw.trim());
}

export function isMostlyNumericColumn(rows: CsvGridRow[], colKey: string): boolean {
  let checked = 0;
  let numeric = 0;
  const sample = rows.slice(0, 80);
  for (const row of sample) {
    const trimmed = (row[colKey] ?? "").trim();
    if (!trimmed || isSqlNullCell(trimmed)) continue;
    checked += 1;
    if (isSnowflakeLikeId(trimmed)) continue;
    const cleaned = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(trimmed)
      ? trimmed.replaceAll(",", "")
      : trimmed;
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(cleaned) && Number.isFinite(Number(cleaned))) {
      numeric += 1;
    }
  }
  return checked >= 2 && numeric / checked >= 0.8;
}

export function findDuplicateColumnValues(
  rows: CsvGridRow[],
  colKey: string,
): { duplicateValues: Set<string>; duplicateRowCount: number } {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const val = (row[colKey] ?? "").trim();
    if (!val) continue;
    counts.set(val, (counts.get(val) ?? 0) + 1);
  }
  const duplicateValues = new Set<string>();
  let duplicateRowCount = 0;
  for (const [val, count] of counts.entries()) {
    if (count > 1) {
      duplicateValues.add(val);
      duplicateRowCount += count - 1;
    }
  }
  return { duplicateValues, duplicateRowCount };
}

export function deduplicateCsvByColumn(
  table: CsvTable,
  colKey: string,
): { table: CsvTable; removedCount: number } {
  const seen = new Set<string>();
  const kept: CsvGridRow[] = [];
  let removedCount = 0;
  for (const row of table.rows) {
    const val = (row[colKey] ?? "").trim();
    if (val && seen.has(val)) {
      removedCount += 1;
      continue;
    }
    if (val) seen.add(val);
    kept.push(row);
  }
  return { table: { ...table, rows: kept }, removedCount };
}

export function trimCsvWhitespace(
  table: CsvTable,
  colKey?: string,
): { table: CsvTable; changedCells: number } {
  const targetKeys = colKey ? [colKey] : table.keys;
  let changedCells = 0;
  const rows = table.rows.map((row) => {
    let mutated = false;
    const next = { ...row };
    for (const k of targetKeys) {
      const val = next[k] ?? "";
      const trimmed = val.trim();
      if (trimmed !== val) {
        next[k] = trimmed;
        mutated = true;
        changedCells += 1;
      }
    }
    return mutated ? next : row;
  });
  return { table: { ...table, rows }, changedCells };
}

export function removeEmptyCsvRows(
  table: CsvTable,
): { table: CsvTable; removedCount: number } {
  const kept = table.rows.filter((row) =>
    table.keys.some((k) => (row[k] ?? "").trim().length > 0),
  );
  return {
    table: { ...table, rows: kept },
    removedCount: table.rows.length - kept.length,
  };
}

export function batchReplaceCsvCells(
  table: CsvTable,
  options: {
    colKey: string | "__all__";
    find: string;
    replace: string;
    regex?: boolean;
    caseSensitive?: boolean;
    fillEmptyOnly?: boolean;
    rowIds?: Set<string>;
  },
): { table: CsvTable; replacedCount: number; error?: string } {
  const targetKeys = options.colKey === "__all__" ? table.keys : [options.colKey];
  let matcher: RegExp | null = null;
  if (!options.fillEmptyOnly) {
    if (!options.find) {
      return { table, replacedCount: 0 };
    }
    try {
      const flags = options.caseSensitive ? "g" : "gi";
      const source = options.regex
        ? options.find
        : options.find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      matcher = new RegExp(source, flags);
    } catch (reason) {
      return { table, replacedCount: 0, error: String(reason) };
    }
  }

  let replacedCount = 0;
  const rows = table.rows.map((row) => {
    if (options.rowIds && !options.rowIds.has(row.__rowId)) return row;
    let mutated = false;
    const next = { ...row };
    for (const k of targetKeys) {
      const currentVal = next[k] ?? "";
      if (options.fillEmptyOnly) {
        if (!currentVal.trim() && currentVal !== options.replace) {
          next[k] = options.replace;
          mutated = true;
          replacedCount += 1;
        }
      } else if (matcher) {
        matcher.lastIndex = 0;
        const nextVal = options.regex
          ? currentVal.replace(matcher, options.replace)
          : currentVal.replace(matcher, () => options.replace);
        if (nextVal !== currentVal) {
          next[k] = nextVal;
          mutated = true;
          replacedCount += 1;
        }
      }
    }
    return mutated ? next : row;
  });

  return { table: { ...table, rows }, replacedCount };
}

export function transformCsvColumnValues(
  table: CsvTable,
  colKey: string,
  mode: "upper" | "lower" | "prefix" | "suffix",
  affix = "",
  rowIds?: Set<string>,
): { table: CsvTable; changedCells: number } {
  let changedCells = 0;
  const rows = table.rows.map((row) => {
    if (rowIds && !rowIds.has(row.__rowId)) return row;
    const current = row[colKey] ?? "";
    let nextVal = current;
    if (mode === "upper") nextVal = current.toUpperCase();
    else if (mode === "lower") nextVal = current.toLowerCase();
    else if (mode === "prefix") nextVal = current ? `${affix}${current}` : current;
    else if (mode === "suffix") nextVal = current ? `${current}${affix}` : current;
    if (nextVal === current) return row;
    changedCells += 1;
    return { ...row, [colKey]: nextVal };
  });
  return { table: { ...table, rows }, changedCells };
}

export function splitCsvColumn(
  table: CsvTable,
  colKey: string,
  separator: string,
): CsvTable {
  const idx = table.keys.indexOf(colKey);
  if (idx < 0 || !separator) return table;
  const baseHeader = table.headers[idx];
  const keyA = nextColumnKey(table.keys);
  const keyB = nextColumnKey([...table.keys, keyA]);
  const keys = [...table.keys];
  keys.splice(idx + 1, 0, keyA, keyB);
  const headers = [...table.headers];
  headers.splice(idx + 1, 0, `${baseHeader}_1`, `${baseHeader}_2`);
  const rawHeaders = table.rawHeaders ? [...table.rawHeaders] : undefined;
  rawHeaders?.splice(idx + 1, 0, `${baseHeader}_1`, `${baseHeader}_2`);
  const rows = table.rows.map((row) => {
    const raw = row[colKey] ?? "";
    const sepIdx = raw.indexOf(separator);
    const left = sepIdx >= 0 ? raw.slice(0, sepIdx) : raw;
    const right = sepIdx >= 0 ? raw.slice(sepIdx + separator.length) : "";
    return { ...row, [keyA]: left, [keyB]: right };
  });
  return { ...table, keys, headers, ...(rawHeaders ? { rawHeaders } : {}), rows };
}

export function mergeCsvColumns(
  table: CsvTable,
  colKeyA: string,
  colKeyB: string,
  separator: string,
  mergedHeader: string,
): CsvTable {
  const idxA = table.keys.indexOf(colKeyA);
  const idxB = table.keys.indexOf(colKeyB);
  if (idxA < 0 || idxB < 0 || colKeyA === colKeyB) return table;
  const newKey = nextColumnKey(table.keys);
  const insertPos = Math.max(idxA, idxB) + 1;
  const keys = [...table.keys];
  keys.splice(insertPos, 0, newKey);
  const headers = [...table.headers];
  const nextMergedHeader = mergedHeader.trim() || `${table.headers[idxA]}_${table.headers[idxB]}`;
  headers.splice(insertPos, 0, nextMergedHeader);
  const rawHeaders = table.rawHeaders ? [...table.rawHeaders] : undefined;
  rawHeaders?.splice(insertPos, 0, nextMergedHeader);
  const rows = table.rows.map((row) => {
    const a = row[colKeyA] ?? "";
    const b = row[colKeyB] ?? "";
    const merged = a && b ? `${a}${separator}${b}` : a || b;
    return { ...row, [newKey]: merged };
  });
  return { ...table, keys, headers, ...(rawHeaders ? { rawHeaders } : {}), rows };
}

// ============================================================================
// Module 5: Multi-Format Export (SQL INSERT / SQL UPDATE / JSON / Markdown)
// ============================================================================

function formatSqlIdentifier(name: string): string {
  const cleaned = name.trim() || "col";
  return `\`${cleaned.replace(/`/g, "``")}\``;
}

function isSqlSafeNumericLiteral(trimmed: string): boolean {
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(trimmed)) return false;
  if (trimmed.includes(".")) {
    return Number.isFinite(Number(trimmed));
  }
  // Signed 64-bit BIGINT bounds: [-9223372036854775808, 9223372036854775807]
  if (trimmed.length > 20) return false;
  try {
    const val = BigInt(trimmed);
    return val >= -9223372036854775808n && val <= 9223372036854775807n;
  } catch {
    return false;
  }
}

function escapeSqlStringValue(raw: string): string {
  return raw
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "''")
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n");
}

function formatSqlLiteral(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || isSqlNullCell(trimmed)) return "NULL";
  if (trimmed === "true" || trimmed === "false") return trimmed.toUpperCase();
  // Safe integers/decimals (including 18-19 digit Snowflake IDs within signed 64-bit BIGINT range)
  if (isSqlSafeNumericLiteral(trimmed)) {
    return trimmed;
  }
  return `'${escapeSqlStringValue(raw)}'`;
}

export function exportCsvToSqlInsert(
  table: CsvTable,
  rows: CsvGridRow[],
  options: {
    tableName: string;
    batchSize?: number;
    includeKeys?: string[];
  },
): string {
  const keys =
    options.includeKeys && options.includeKeys.length > 0 ? options.includeKeys : table.keys;
  if (rows.length === 0 || keys.length === 0) return "";
  const tbl = formatSqlIdentifier(options.tableName || "table_name");
  const cols = keys
    .map((k) => {
      const idx = table.keys.indexOf(k);
      return formatSqlIdentifier(idx >= 0 ? table.headers[idx] : k);
    })
    .join(", ");

  const batchSize = Number.isFinite(options.batchSize)
    ? Math.max(1, Math.floor(options.batchSize!))
    : 50;
  const statements: string[] = [];
  for (let i = 0; i < rows.length; i += batchSize) {
    const chunk = rows.slice(i, i + batchSize);
    const valuesSql = chunk
      .map((row) => `  (${keys.map((k) => formatSqlLiteral(row[k] ?? "")).join(", ")})`)
      .join(",\n");
    statements.push(`INSERT INTO ${tbl} (${cols})\nVALUES\n${valuesSql};`);
  }
  return statements.join("\n\n");
}

export function exportCsvToSqlUpdate(
  table: CsvTable,
  rows: CsvGridRow[],
  options: {
    tableName: string;
    primaryKeyCol: string;
    includeKeys?: string[];
  },
): string {
  const keys =
    options.includeKeys && options.includeKeys.length > 0 ? options.includeKeys : table.keys;
  const pkCol = options.primaryKeyCol;
  const setKeys = keys.filter((k) => k !== pkCol);
  if (rows.length === 0 || setKeys.length === 0 || !table.keys.includes(pkCol)) return "";
  const tbl = formatSqlIdentifier(options.tableName || "table_name");
  const pkIdx = table.keys.indexOf(pkCol);
  const pkSql = formatSqlIdentifier(pkIdx >= 0 ? table.headers[pkIdx] : pkCol);

  return rows
    .map((row) => {
      const assignments = setKeys
        .map((k) => {
          const idx = table.keys.indexOf(k);
          const colSql = formatSqlIdentifier(idx >= 0 ? table.headers[idx] : k);
          return `${colSql} = ${formatSqlLiteral(row[k] ?? "")}`;
        })
        .join(", ");
      const pkLiteral = formatSqlLiteral(row[pkCol] ?? "");
      const whereClause = pkLiteral === "NULL" ? `${pkSql} IS NULL` : `${pkSql} = ${pkLiteral}`;
      return `UPDATE ${tbl} SET ${assignments} WHERE ${whereClause};`;
    })
    .join("\n");
}

function inferJsonCellValue(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (isSqlNullCell(trimmed)) return null;
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  // Never cast 16+ digit Snowflake IDs to JS Number (would lose precision beyond 2^53-1!)
  if (isSnowflakeLikeId(trimmed)) return trimmed;
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(trimmed)) {
    const n = Number(trimmed);
    if (Number.isSafeInteger(n) || (!Number.isInteger(n) && Number.isFinite(n))) {
      return n;
    }
  }
  return raw;
}

function disambiguateHeaders(rawHeaders: readonly string[]): string[] {
  const used = new Set<string>();
  return rawHeaders.map((raw) => {
    if (!used.has(raw)) {
      used.add(raw);
      return raw;
    }
    let suffix = 2;
    let candidate = `${raw} (${suffix})`;
    while (used.has(candidate)) {
      suffix += 1;
      candidate = `${raw} (${suffix})`;
    }
    used.add(candidate);
    return candidate;
  });
}

export function exportCsvToJson(
  table: CsvTable,
  rows: CsvGridRow[],
  options: {
    mode: "array" | "dict";
    keyCol?: string;
    inferTypes?: boolean;
    includeKeys?: string[];
  },
): string {
  const keys =
    options.includeKeys && options.includeKeys.length > 0 ? options.includeKeys : table.keys;
  const uniqueHeaders = disambiguateHeaders(table.headers);
  const headerOf = (k: string) => {
    const idx = table.keys.indexOf(k);
    return idx >= 0 ? uniqueHeaders[idx] : k;
  };
  const cellValue = (raw: string) => (options.inferTypes ? inferJsonCellValue(raw) : raw);

  if (options.mode === "dict") {
    const dictKeyCol = options.keyCol && table.keys.includes(options.keyCol) ? options.keyCol : keys[0];
    const valueKeys = keys.filter((k) => k !== dictKeyCol);
    const out: Record<string, Record<string, unknown>> = {};
    const usedKeys = new Set<string>();
    rows.forEach((row, index) => {
      const baseKey = (row[dictKeyCol] ?? "").trim() || `row_${index + 1}`;
      let kName = baseKey;
      if (usedKeys.has(kName)) {
        let suffix = 2;
        kName = `${baseKey}_${suffix}`;
        while (usedKeys.has(kName)) {
          suffix += 1;
          kName = `${baseKey}_${suffix}`;
        }
      }
      usedKeys.add(kName);
      const entry: Record<string, unknown> = {};
      for (const vk of valueKeys) {
        setOwnProp(entry, headerOf(vk), cellValue(row[vk] ?? ""));
      }
      setOwnProp(out, kName, entry);
    });
    return JSON.stringify(out, null, 2);
  }

  const list = rows.map((row) => {
    const obj: Record<string, unknown> = {};
    for (const k of keys) {
      setOwnProp(obj, headerOf(k), cellValue(row[k] ?? ""));
    }
    return obj;
  });
  return JSON.stringify(list, null, 2);
}

export function exportCsvToMarkdownTable(
  table: CsvTable,
  rows: CsvGridRow[],
  includeKeys?: string[],
): string {
  const keys = includeKeys && includeKeys.length > 0 ? includeKeys : table.keys;
  if (keys.length === 0) return "";
  const escapeMdCell = (val: string) =>
    val
      .replace(/(\\*)\|/g, (_m, slashes: string) => `${slashes}${slashes}\\|`)
      .replace(/\r?\n/g, "<br>");
  const headers = keys.map((k) => {
    const idx = table.keys.indexOf(k);
    return escapeMdCell(idx >= 0 ? table.headers[idx] : k);
  });
  const headerLine = `| ${headers.join(" | ")} |`;
  const sepLine = `| ${headers.map(() => "---").join(" | ")} |`;
  const bodyLines = rows.map(
    (row) => `| ${keys.map((k) => escapeMdCell(row[k] ?? "")).join(" | ")} |`,
  );
  return [headerLine, sepLine, ...bodyLines].join("\n");
}

// ============================================================================
// Module 6: Table-Level CSV Cell Diff (Primary Key or Row Index Aligned)
// ============================================================================

export type CsvDiffStatus = "same" | "added" | "removed" | "modified";

export interface CsvDiffCell {
  header: string;
  status: CsvDiffStatus;
  leftValue: string;
  rightValue: string;
}

export interface CsvDiffRow {
  rowKeyLabel: string;
  leftRowNumber?: number;
  rightRowNumber?: number;
  status: CsvDiffStatus;
  cells: CsvDiffCell[];
}

export interface CsvTableDiffResult {
  headers: string[];
  addedCols: string[];
  removedCols: string[];
  sharedKeyCandidates: string[];
  activeKeyHeader: string | null;
  rows: CsvDiffRow[];
  addedRows: number;
  removedRows: number;
  modifiedRows: number;
  modifiedCells: number;
}

export function computeCsvTableDiff(
  leftTable: CsvTable,
  rightTable: CsvTable,
  keyColumnHeader?: string | null,
): CsvTableDiffResult {
  const leftHeaders = disambiguateHeaders(leftTable.headers);
  const rightHeaders = disambiguateHeaders(rightTable.headers);
  const leftHeaderMap = new Map<string, string>();
  leftHeaders.forEach((h, idx) => leftHeaderMap.set(h, leftTable.keys[idx]));
  const rightHeaderMap = new Map<string, string>();
  rightHeaders.forEach((h, idx) => rightHeaderMap.set(h, rightTable.keys[idx]));

  const headers: string[] = [...leftHeaders];
  const addedCols: string[] = [];
  const removedCols: string[] = [];
  for (const h of rightHeaders) {
    if (!leftHeaderMap.has(h)) {
      headers.push(h);
      addedCols.push(h);
    }
  }
  for (const h of leftHeaders) {
    if (!rightHeaderMap.has(h)) {
      removedCols.push(h);
    }
  }

  const sharedKeyCandidates = leftHeaders.filter((h) => rightHeaderMap.has(h));
  let activeKeyHeader: string | null = null;
  if (keyColumnHeader === undefined) {
    // Auto-select obvious primary key column if present and mostly unique
    const autoCandidate = sharedKeyCandidates.find((h) =>
      KEY_COL_NAMES.has(h.trim().toLowerCase()),
    );
    if (autoCandidate) {
      activeKeyHeader = autoCandidate;
    }
  } else if (keyColumnHeader && leftHeaderMap.has(keyColumnHeader) && rightHeaderMap.has(keyColumnHeader)) {
    activeKeyHeader = keyColumnHeader;
  }

  const readCell = (
    row: CsvGridRow | undefined,
    headerMap: Map<string, string>,
    header: string,
  ): string => {
    if (!row) return "";
    const key = headerMap.get(header);
    return key ? (row[key] ?? "") : "";
  };

  const diffRows: CsvDiffRow[] = [];
  let addedRows = 0;
  let removedRows = 0;
  let modifiedRows = 0;
  let modifiedCells = 0;

  if (activeKeyHeader) {
    const leftKeyCol = leftHeaderMap.get(activeKeyHeader)!;
    const rightKeyCol = rightHeaderMap.get(activeKeyHeader)!;
    const rightByKey = new Map<string, { row: CsvGridRow; index: number }[]>();

    rightTable.rows.forEach((row, index) => {
      const k = (row[rightKeyCol] ?? "").trim() || `__row_${index}`;
      const bucket = rightByKey.get(k) ?? [];
      bucket.push({ row, index });
      rightByKey.set(k, bucket);
    });

    const consumedRight = new Set<number>();
    const rightCursor = new Map<string, number>();

    leftTable.rows.forEach((leftRow, leftIdx) => {
      const k = (leftRow[leftKeyCol] ?? "").trim() || `__row_${leftIdx}`;
      const bucket = rightByKey.get(k);
      let match: { row: CsvGridRow; index: number } | undefined;
      if (bucket) {
        let cursor = rightCursor.get(k) ?? 0;
        while (cursor < bucket.length && consumedRight.has(bucket[cursor].index)) {
          cursor += 1;
        }
        if (cursor < bucket.length) {
          match = bucket[cursor];
          rightCursor.set(k, cursor + 1);
        } else {
          rightCursor.set(k, cursor);
        }
      }

      if (!match) {
        removedRows += 1;
        diffRows.push({
          rowKeyLabel: k,
          leftRowNumber: leftIdx + 1,
          status: "removed",
          cells: headers.map((header) => ({
            header,
            status: "removed",
            leftValue: readCell(leftRow, leftHeaderMap, header),
            rightValue: "",
          })),
        });
        return;
      }

      consumedRight.add(match.index);
      let rowHasDiff = false;
      const cells: CsvDiffCell[] = headers.map((header) => {
        const lVal = readCell(leftRow, leftHeaderMap, header);
        const rVal = readCell(match.row, rightHeaderMap, header);
        const inLeft = leftHeaderMap.has(header);
        const inRight = rightHeaderMap.has(header);
        let status: CsvDiffStatus = "same";
        if (!inLeft && inRight) status = "added";
        else if (inLeft && !inRight) status = "removed";
        else if (lVal !== rVal) status = "modified";

        if (status !== "same") {
          rowHasDiff = true;
          if (status === "modified") modifiedCells += 1;
        }
        return { header, status, leftValue: lVal, rightValue: rVal };
      });

      if (rowHasDiff) modifiedRows += 1;
      diffRows.push({
        rowKeyLabel: k,
        leftRowNumber: leftIdx + 1,
        rightRowNumber: match.index + 1,
        status: rowHasDiff ? "modified" : "same",
        cells,
      });
    });

    rightTable.rows.forEach((rightRow, rightIdx) => {
      if (consumedRight.has(rightIdx)) return;
      const k = (rightRow[rightKeyCol] ?? "").trim() || `__row_${rightIdx}`;
      addedRows += 1;
      diffRows.push({
        rowKeyLabel: k,
        rightRowNumber: rightIdx + 1,
        status: "added",
        cells: headers.map((header) => ({
          header,
          status: "added",
          leftValue: "",
          rightValue: readCell(rightRow, rightHeaderMap, header),
        })),
      });
    });
  } else {
    const maxLen = Math.max(leftTable.rows.length, rightTable.rows.length);
    for (let i = 0; i < maxLen; i += 1) {
      const leftRow = leftTable.rows[i];
      const rightRow = rightTable.rows[i];
      if (!leftRow && rightRow) {
        addedRows += 1;
        diffRows.push({
          rowKeyLabel: `#${i + 1}`,
          rightRowNumber: i + 1,
          status: "added",
          cells: headers.map((header) => ({
            header,
            status: "added",
            leftValue: "",
            rightValue: readCell(rightRow, rightHeaderMap, header),
          })),
        });
      } else if (leftRow && !rightRow) {
        removedRows += 1;
        diffRows.push({
          rowKeyLabel: `#${i + 1}`,
          leftRowNumber: i + 1,
          status: "removed",
          cells: headers.map((header) => ({
            header,
            status: "removed",
            leftValue: readCell(leftRow, leftHeaderMap, header),
            rightValue: "",
          })),
        });
      } else if (leftRow && rightRow) {
        let rowHasDiff = false;
        const cells: CsvDiffCell[] = headers.map((header) => {
          const lVal = readCell(leftRow, leftHeaderMap, header);
          const rVal = readCell(rightRow, rightHeaderMap, header);
          const inLeft = leftHeaderMap.has(header);
          const inRight = rightHeaderMap.has(header);
          let status: CsvDiffStatus = "same";
          if (!inLeft && inRight) status = "added";
          else if (inLeft && !inRight) status = "removed";
          else if (lVal !== rVal) status = "modified";
          if (status !== "same") {
            rowHasDiff = true;
            if (status === "modified") modifiedCells += 1;
          }
          return { header, status, leftValue: lVal, rightValue: rVal };
        });
        if (rowHasDiff) modifiedRows += 1;
        diffRows.push({
          rowKeyLabel: `#${i + 1}`,
          leftRowNumber: i + 1,
          rightRowNumber: i + 1,
          status: rowHasDiff ? "modified" : "same",
          cells,
        });
      }
    }
  }

  return {
    headers,
    addedCols,
    removedCols,
    sharedKeyCandidates,
    activeKeyHeader,
    rows: diffRows,
    addedRows,
    removedRows,
    modifiedRows,
    modifiedCells,
  };
}

/* ============================================================================
   7. SQL IN (...) Formatter, Excel Fill Down, Incremental Patch Undo & Col Widths
   ============================================================================ */

export interface SqlInResult {
  sql: string;
  count: number;
  isNumeric: boolean;
}

export function formatColumnAsSqlInClause(
  rows: CsvGridRow[],
  colKey: string,
  options?: { deduplicate?: boolean; columnName?: string },
): SqlInResult {
  const deduplicate = options?.deduplicate ?? true;
  const seen = new Set<string>();
  const values: string[] = [];

  for (const row of rows) {
    const raw = (row[colKey] ?? "").trim();
    if (!raw || isSqlNullCell(raw)) continue;
    if (deduplicate) {
      if (seen.has(raw)) continue;
      seen.add(raw);
    }
    values.push(raw);
  }

  if (values.length === 0) {
    return { sql: "", count: 0, isNumeric: false };
  }

  // Numeric unless a value has leading zeros like "00123", non-numeric chars, or overflows 64-bit BIGINT
  const allNumeric = values.every((v) => isSqlSafeNumericLiteral(v));
  const formatted = values.map((v) => (allNumeric ? v : `'${escapeSqlStringValue(v)}'`));
  const clause = `IN (${formatted.join(", ")})`;
  const prefix = options?.columnName?.trim()
    ? `${formatSqlIdentifier(options.columnName.trim())} `
    : "";

  return {
    sql: `${prefix}${clause}`,
    count: values.length,
    isNumeric: allNumeric,
  };
}

export interface CsvCellPatch {
  rowId: string;
  colKey: string;
  before: string;
  after: string;
}

export type CsvHistoryEntry =
  | { kind: "cells"; patches: CsvCellPatch[] }
  | {
      kind: "snapshot";
      before: CsvTable;
      after: CsvTable;
      colKeyMap?: Array<[string, string]>;
      removedHiddenKeys?: string[];
    };

export function applyCsvHistoryEntry(
  table: CsvTable,
  entry: CsvHistoryEntry,
  direction: "undo" | "redo",
): CsvTable {
  if (entry.kind === "snapshot") {
    return cloneCsvTable(direction === "undo" ? entry.before : entry.after);
  }
  if (entry.patches.length === 0) return table;
  const byRow = new Map<string, CsvCellPatch[]>();
  for (const patch of entry.patches) {
    const list = byRow.get(patch.rowId);
    if (list) list.push(patch);
    else byRow.set(patch.rowId, [patch]);
  }
  const nextRows = table.rows.map((row) => {
    const list = byRow.get(row.__rowId);
    if (!list) return row;
    const copy: CsvGridRow = { ...row };
    for (const p of list) {
      copy[p.colKey] = direction === "undo" ? p.before : p.after;
    }
    return copy;
  });
  return { ...table, rows: nextRows };
}

export function fillDownCsvCells(
  table: CsvTable,
  targetRowIndices: number[],
  colKey: string,
): { table: CsvTable; patches: CsvCellPatch[]; updatedCount: number } {
  if (!table.keys.includes(colKey) || targetRowIndices.length === 0 || table.rows.length === 0) {
    return { table, patches: [], updatedCount: 0 };
  }
  const uniqueSorted = [...new Set(targetRowIndices)]
    .filter((i) => i >= 0 && i < table.rows.length)
    .sort((a, b) => a - b);
  if (uniqueSorted.length === 0) return { table, patches: [], updatedCount: 0 };

  let sourceValue: string;
  let applyIndices: number[];

  if (uniqueSorted.length === 1) {
    const idx = uniqueSorted[0];
    if (idx === 0) return { table, patches: [], updatedCount: 0 };
    sourceValue = table.rows[idx - 1][colKey] ?? "";
    applyIndices = [idx];
  } else {
    // Excel Ctrl+D multi-row selection: top selected row fills all selected rows below it
    sourceValue = table.rows[uniqueSorted[0]][colKey] ?? "";
    applyIndices = uniqueSorted.slice(1);
  }

  const applySet = new Set(applyIndices);
  const patches: CsvCellPatch[] = [];
  const nextRows = table.rows.map((row, idx) => {
    if (!applySet.has(idx)) return row;
    const before = row[colKey] ?? "";
    if (before === sourceValue) return row;
    patches.push({ rowId: row.__rowId, colKey, before, after: sourceValue });
    return { ...row, [colKey]: sourceValue };
  });

  return {
    table: patches.length > 0 ? { ...table, rows: nextRows } : table,
    patches,
    updatedCount: patches.length,
  };
}

const CSV_COL_WIDTHS_STORAGE_KEY = "folio.csv-col-widths.v1";
const MAX_STORED_WIDTH_FILES = 60;

type StoredWidthMap = Record<string, Record<string, number>>;

function readStoredWidthMap(): StoredWidthMap {
  try {
    const raw = window.localStorage.getItem(CSV_COL_WIDTHS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as StoredWidthMap;
    }
  } catch {
    // Ignore storage errors
  }
  return {};
}

export function loadCsvColumnWidths(fileKey?: string): Record<string, number> {
  if (!fileKey) return {};
  const map = readStoredWidthMap();
  const entry = map[fileKey.toLowerCase()];
  return entry && typeof entry === "object" ? { ...entry } : {};
}

export function saveCsvColumnWidths(fileKey: string | undefined, widths: Record<string, number>): void {
  if (!fileKey) return;
  try {
    const map = readStoredWidthMap();
    const norm = fileKey.toLowerCase();
    delete map[norm];
    map[norm] = widths;
    const keys = Object.keys(map);
    if (keys.length > MAX_STORED_WIDTH_FILES) {
      for (const stale of keys.slice(0, keys.length - MAX_STORED_WIDTH_FILES)) {
        delete map[stale];
      }
    }
    window.localStorage.setItem(CSV_COL_WIDTHS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearCsvColumnWidths(fileKey?: string): void {
  if (!fileKey) return;
  try {
    const map = readStoredWidthMap();
    delete map[fileKey.toLowerCase()];
    window.localStorage.setItem(CSV_COL_WIDTHS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore
  }
}

export interface CsvGroupByBucket {
  value: string;
  isEmpty: boolean;
  count: number;
  ratio: number;
  numericCount: number;
  sum?: number;
  avg?: number;
}

export function computeCsvGroupBy(
  rows: CsvGridRow[],
  groupColKey: string,
  metricColKey?: string,
): CsvGroupByBucket[] {
  const total = rows.length;
  if (total === 0 || !groupColKey) return [];

  const map = new Map<
    string,
    { value: string; isEmpty: boolean; count: number; numericCount: number; sum: number }
  >();

  for (const row of rows) {
    const raw = (row[groupColKey] ?? "").trim();
    const isEmpty = raw.length === 0 || isSqlNullCell(raw);
    const key = isEmpty ? "__FOLIO_EMPTY__" : raw;
    let bucket = map.get(key);
    if (!bucket) {
      bucket = { value: isEmpty ? "" : raw, isEmpty, count: 0, numericCount: 0, sum: 0 };
      map.set(key, bucket);
    }
    bucket.count += 1;

    if (metricColKey) {
      const rawMetric = (row[metricColKey] ?? "").trim();
      const mRaw = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(rawMetric)
        ? rawMetric.replace(/,/g, "")
        : rawMetric;
      if (
        mRaw &&
        !isSnowflakeLikeId(mRaw) &&
        !/^[+-]?\d{16,}$/.test(mRaw) &&
        /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(mRaw)
      ) {
        const num = Number(mRaw);
        if (Number.isFinite(num)) {
          bucket.numericCount += 1;
          bucket.sum += num;
        }
      }
    }
  }

  return Array.from(map.values())
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
    .map((b) => ({
      value: b.value,
      isEmpty: b.isEmpty,
      count: b.count,
      ratio: b.count / total,
      numericCount: b.numericCount,
      sum: b.numericCount > 0 && Number.isFinite(b.sum) ? b.sum : undefined,
      avg:
        b.numericCount > 0 && Number.isFinite(b.sum / b.numericCount)
          ? b.sum / b.numericCount
          : undefined,
    }));
}

/**
 * Re-indexes a mutated CsvTable's column keys back to positional `column_0..N-1`
 * (matching `parseCsv` output) while returning the old-key -> new-key mapping
 * so callers can keep `hiddenColKeys` and focus state accurately synchronized
 * across delete / move / split / merge operations on both small and >= 200 KB CSVs.
 */
export function normalizePositionalCsvTable(table: CsvTable): {
  table: CsvTable;
  oldToNewKey: Map<string, string>;
  remapped: boolean;
} {
  const alreadyPositional = table.keys.every((k, i) => k === `column_${i}`);
  const oldToNewKey = new Map<string, string>();
  if (alreadyPositional) {
    table.keys.forEach((k) => oldToNewKey.set(k, k));
    return { table, oldToNewKey, remapped: false };
  }
  const newKeys = table.keys.map((_, i) => `column_${i}`);
  table.keys.forEach((oldKey, i) => oldToNewKey.set(oldKey, newKeys[i]));
  const rows = table.rows.map((row) => {
    const nextRow: CsvGridRow = { __rowId: row.__rowId };
    table.keys.forEach((oldKey, i) => {
      nextRow[newKeys[i]] = row[oldKey] ?? "";
    });
    return nextRow;
  });
  return {
    table: { ...table, keys: newKeys, rows },
    oldToNewKey,
    remapped: true,
  };
}

export function remapHiddenColumnKeys(
  prevHidden: Set<string>,
  oldToNewKey: Map<string, string>,
): Set<string> {
  const next = new Set<string>();
  for (const key of prevHidden) {
    const mapped = oldToNewKey.get(key);
    if (mapped) next.add(mapped);
  }
  return next;
}
