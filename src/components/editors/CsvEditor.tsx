import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
} from "react";
import { AgGridReact } from "ag-grid-react";
import {
  AllCommunityModule,
  type ColDef,
  type ICellRendererParams,
} from "ag-grid-community";
import { buildFolioGridTheme } from "../../lib/agGridTheme";
import {
  AlertTriangle,
  BarChart3,
  Columns3,
  Copy,
  CopyPlus,
  Download,
  FileSpreadsheet,
  GitCompareArrows,
  Languages,
  Link2,
  Maximize2,
  Plus,
  Redo2,
  Search,
  Trash2,
  Undo2,
  Wand2,
  WrapText,
  X,
} from "lucide-react";
import type {
  CsvGridRow,
  CsvTable,
  FileEncoding,
  FileNode,
  Locale,
  OpenTab,
  ResolvedTheme,
  XlsxWorkbookSheet,
} from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { computeCsvColumnStats, formatStatNumber, sanitizeWorksheetTitle } from "../../lib/csv";
import { readTextFile } from "../../lib/desktop";
import { normalizePathKey } from "../../lib/paths";
import { Modal } from "../overlays/Modal";
import {
  listWorkspaceJsonFiles,
  scanDialogueReverseReferences,
  type DialogueReverseRef,
} from "../../lib/godotLocalization";
import {
  analyzeLocalizationCsv,
  applyClipboardMatrixToTable,
  applyCsvHistoryEntry,
  clearCsvColumnWidths,
  cloneCsvRowAt,
  cloneCsvTable,
  deduplicateCsvByColumn,
  detectGodotLocalizationCsv,
  findDuplicateColumnValues,
  formatColumnAsSqlInClause,
  insertCsvRowAt,
  isMostlyNumericColumn,
  isSqlNullCell,
  loadCsvColumnWidths,
  normalizePositionalCsvTable,
  parseExcelClipboardMatrix,
  remapHiddenColumnKeys,
  saveCsvColumnWidths,
  serializeRowsToTsv,
  type CsvCellPatch,
  type CsvHistoryEntry,
  type LocalizationCellIssue,
} from "../../lib/csvWorkbench";
import {
  CsvCellEditorModal,
  CsvCleaningModal,
  CsvColumnsModal,
  CsvExportModal,
  CsvGroupByModal,
  XlsxSheetDiffModal,
} from "./CsvWorkbenchOverlays";

function serializeFilterModel(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => serializeFilterModel(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${serializeFilterModel(v)}`).join(",")}}`;
}

export interface CsvEditorProps {
  table: CsvTable;
  fileName?: string;
  filePath?: string;
  fileEncoding?: FileEncoding;
  delimiterOverride?: string;
  fastMode?: boolean;
  locale?: Locale;
  xlsxSheets?: string[];
  xlsxWorkbookSheets?: XlsxWorkbookSheet[];
  activeXlsxSheet?: string;
  onSelectXlsxSheet?: (sheetName: string) => void;
  onAddXlsxSheet?: () => void;
  onRenameXlsxSheet?: (oldName: string, newName: string) => void;
  onDuplicateXlsxSheet?: (sheetName: string) => void;
  onDeleteXlsxSheet?: (sheetName: string) => void;
  workspaceTree?: FileNode[];
  openTabs?: OpenTab[];
  onJumpToJsonRef?: (filePath: string, query: string) => void;
  resolvedTheme: ResolvedTheme;
  fontFamily: string;
  fontSize: number;
  hasHeader: boolean;
  searchHighlightCell?: { rowId: string; key: string };
  gridRef: RefObject<AgGridReact<CsvGridRow>>;
  onRowsChange: (rows: CsvGridRow[]) => void;
  onChangeTable?: (nextTable: CsvTable, meta?: { structureChanged?: boolean }) => void;
  onChangeDelimiter?: (delimiter: string | undefined) => void;
  onConvertDelimiter?: (delimiter: string) => void;
  onToggleHeader: () => void;
  onFormatCsv: () => void;
  onAddRow: () => void;
  onDeleteRows: () => void;
  onExportCsv?: (visibleRows: CsvGridRow[], encoding?: FileEncoding) => void;
  onNotify?: (message: string, tone?: "info" | "success" | "warning") => void;
  t: Translator;
}

// buildFolioGridTheme imported from ../../lib/agGridTheme

function formatQaTooltip(issues: LocalizationCellIssue[] | undefined, t: Translator): string | undefined {
  if (!issues || issues.length === 0) return undefined;
  return issues
    .map((issue) => {
      if (issue.kind === "missing") return t("漏翻");
      if (issue.kind === "duplicate-key") return `${t("重复 Key")}: ${issue.detail ?? ""}`;
      if (issue.kind === "placeholder-mismatch")
        return `${t("占位符不一致")}: ${issue.detail ?? ""}`;
      if (issue.kind === "bbcode-unclosed")
        return t("未闭合 BBCode 标签：{tag}", { tag: issue.detail ?? "" });
      if (issue.kind === "length-exceeded") return `${t("超长译文")} (${issue.detail ?? ""})`;
      return "";
    })
    .filter(Boolean)
    .join(" · ");
}

function enforceAtLeastOneVisibleColumn(hidden: Set<string>, keys: string[]): Set<string> {
  if (keys.length === 0) return hidden.size === 0 ? hidden : new Set();
  const valid = new Set(keys);
  let hasInvalid = false;
  let validHiddenCount = 0;
  for (const k of hidden) {
    if (valid.has(k)) {
      validHiddenCount += 1;
    } else {
      hasInvalid = true;
    }
  }
  const allHidden = validHiddenCount >= keys.length;
  if (!hasInvalid && !allHidden) return hidden;
  const next = new Set<string>();
  for (const k of hidden) {
    if (valid.has(k)) next.add(k);
  }
  if (next.size >= keys.length) {
    next.delete(keys[0]);
  }
  return next;
}

export function CsvEditor({
  table,
  fileName,
  filePath,
  delimiterOverride,
  fastMode = false,
  locale = "zh-CN",
  xlsxSheets,
  xlsxWorkbookSheets,
  activeXlsxSheet,
  onSelectXlsxSheet,
  onAddXlsxSheet,
  onRenameXlsxSheet,
  onDuplicateXlsxSheet,
  onDeleteXlsxSheet,
  workspaceTree,
  openTabs,
  onJumpToJsonRef,
  resolvedTheme,
  fontFamily,
  fontSize,
  hasHeader,
  searchHighlightCell,
  gridRef,
  onRowsChange,
  onChangeTable,
  onChangeDelimiter,
  onConvertDelimiter,
  onToggleHeader,
  onFormatCsv,
  onAddRow,
  onDeleteRows,
  onNotify,
  t,
}: CsvEditorProps) {
  const [quickFilter, setQuickFilter] = useState("");
  const [selectedColKey, setSelectedColKey] = useState<string>(() => table.keys[0] ?? "column_0");
  const [focusedCell, setFocusedCell] = useState<{ rowIndex: number; rowId: string; colKey: string } | null>(
    null,
  );
  const [displayedRows, setDisplayedRows] = useState<CsvGridRow[]>(table.rows);
  const [selectedRows, setSelectedRows] = useState<CsvGridRow[]>([]);
  const [hasActiveColumnFilter, setHasActiveColumnFilter] = useState(false);

  const baseStorageKey = filePath ?? fileName;
  const widthStorageKey =
    baseStorageKey && activeXlsxSheet
      ? `${baseStorageKey}::${activeXlsxSheet}`
      : baseStorageKey;
  const [savedColWidths, setSavedColWidths] = useState<Record<string, number>>(() =>
    loadCsvColumnWidths(widthStorageKey),
  );
  const [gridContextMenu, setGridContextMenu] = useState<{
    x: number;
    y: number;
    colKey: string;
    colHeader: string;
    rowId?: string;
    rowIndex?: number;
  } | null>(null);

  // Module 2: Grid editing state (columns visibility, freeze, wrap, undo/redo, cell modal)
  const [hiddenColKeys, setHiddenColKeys] = useState<Set<string>>(() => new Set());
  const [freezeCount, setFreezeCount] = useState(0);
  const [wrapCells, setWrapCells] = useState(false);
  const [columnsModalOpen, setColumnsModalOpen] = useState(false);
  const [cleaningModalOpen, setCleaningModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [groupByModalOpen, setGroupByModalOpen] = useState(false);
  const [sheetDiffModalOpen, setSheetDiffModalOpen] = useState(false);
  const [formulaExpanded, setFormulaExpanded] = useState(false);
  const [formulaDraft, setFormulaDraft] = useState("");
  const formulaEditTargetRef = useRef<{
    rowId: string;
    colKey: string;
    originalValue: string;
    draft: string;
  } | null>(null);
  const formulaInputRef = useRef<HTMLInputElement | null>(null);
  const formulaTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingFormulaFocusRef = useRef(false);
  const pendingRenamedSheetRef = useRef<{ oldKey?: string; newName: string } | null>(null);
  const committedSheetRenameRef = useRef(false);
  const [renamingSheet, setRenamingSheet] = useState<string | null>(null);
  const [renameSheetDraft, setRenameSheetDraft] = useState("");
  const [exactFilterCols, setExactFilterCols] = useState<Set<string>>(() => new Set());
  const exactFilterSignaturesRef = useRef<Map<string, string>>(new Map());
  const pendingExactFilterRef = useRef<Map<string, number>>(new Map());
  const exactFilterSeqRef = useRef(0);
  const [cellEditorTarget, setCellEditorTarget] = useState<{
    rowId: string;
    rowNumber: number;
    colKey: string;
    colHeader: string;
    value: string;
  } | null>(null);

  // Incremental cell-patch + structural undo/redo stack (RAM-safe for huge SQL tables)
  const undoStackRef = useRef<CsvHistoryEntry[]>([]);
  const redoStackRef = useRef<CsvHistoryEntry[]>([]);
  const ownMutationPendingRef = useRef(false);
  const pasteRowSeqRef = useRef(0);
  const prevTableRef = useRef(table);
  const pendingGridRemapRef = useRef<{
    filterModel?: Record<string, unknown>;
    sortState?: Array<{ colId: string; sort: "asc" | "desc" | null; sortIndex?: number | null }>;
  } | null>(null);
  const [historyVersion, setHistoryVersion] = useState(0);

  // Module 3: Godot Localization QA mode & Reverse Dialogue JSON Reference Scanner
  const detectedL10n = useMemo(() => detectGodotLocalizationCsv(table), [table]);
  const [qaEnabled, setQaEnabled] = useState<boolean>(false);
  const [qaFilter, setQaFilter] = useState<"all" | "missing" | "issues" | "unreferenced">("all");
  const [qaBaseLangKey, setQaBaseLangKey] = useState<string>(
    () => detectedL10n.langCols[0]?.key ?? table.keys[1] ?? table.keys[0] ?? "column_0",
  );
  const [qaMaxLength, setQaMaxLength] = useState<number>(0);
  const [reverseRefs, setReverseRefs] = useState<Map<string, DialogueReverseRef[]> | null>(null);
  const [scanningRefs, setScanningRefs] = useState(false);
  const reverseRefScanGenRef = useRef(0);
  const [refPopover, setRefPopover] = useState<{
    code: string;
    refs: DialogueReverseRef[];
  } | null>(null);

  // Module 4: Column highlight modes
  const [highlightDuplicates, setHighlightDuplicates] = useState(false);
  const [highlightEmpties, setHighlightEmpties] = useState(false);

  // Reset per-file / per-sheet ephemeral UI state when file or active Excel sheet switches
  // (preserving undo/filter/column-width state seamlessly during an in-place sheet rename).
  useEffect(() => {
    const pendingRename = pendingRenamedSheetRef.current;
    if (pendingRename && activeXlsxSheet === pendingRename.newName) {
      pendingRenamedSheetRef.current = null;
      if (pendingRename.oldKey && widthStorageKey) {
        const migrated = loadCsvColumnWidths(pendingRename.oldKey);
        if (Object.keys(migrated).length > 0) {
          saveCsvColumnWidths(widthStorageKey, migrated);
          setSavedColWidths(migrated);
        }
      }
      return;
    }
    pendingRenamedSheetRef.current = null;
    undoStackRef.current = [];
    redoStackRef.current = [];
    setHistoryVersion((v) => v + 1);
    setHiddenColKeys(new Set());
    setExactFilterCols(new Set());
    exactFilterSignaturesRef.current.clear();
    pendingExactFilterRef.current.clear();
    setQuickFilter("");
    setHasActiveColumnFilter(false);
    setFreezeCount(0);
    setQaEnabled(false);
    setQaFilter("all");
    setFocusedCell(null);
    setSelectedRows([]);
    setGridContextMenu(null);
    setColumnsModalOpen(false);
    setCleaningModalOpen(false);
    setExportModalOpen(false);
    setGroupByModalOpen(false);
    setSheetDiffModalOpen(false);
    setCellEditorTarget(null);
    setRenamingSheet(null);
    setRenameSheetDraft("");
    setFormulaDraft("");
    setFormulaExpanded(false);
    formulaEditTargetRef.current = null;
    setHighlightDuplicates(false);
    setHighlightEmpties(false);
    reverseRefScanGenRef.current += 1;
    setScanningRefs(false);
    setReverseRefs(null);
    setRefPopover(null);
    setSavedColWidths(loadCsvColumnWidths(widthStorageKey));
    pendingGridRemapRef.current = null;
    const api = gridRef.current?.api;
    if (api && !api.isDestroyed?.()) {
      api.setFilterModel?.(null);
      api.applyColumnState?.({ defaultState: { sort: null } });
      api.deselectAll?.();
    }
  }, [activeXlsxSheet, fileName, gridRef, widthStorageKey]);

  // Structural view changes (header toggle or delimiter re-parse) invalidate row-N Undo/Redo patches
  const prevViewSignatureRef = useRef<string>(`${hasHeader}::${delimiterOverride ?? ""}`);
  useEffect(() => {
    const sig = `${hasHeader}::${delimiterOverride ?? ""}`;
    if (prevViewSignatureRef.current === sig) return;
    prevViewSignatureRef.current = sig;
    undoStackRef.current = [];
    redoStackRef.current = [];
    formulaEditTargetRef.current = null;
    const api = gridRef.current?.api;
    if (api && !api.isDestroyed?.()) {
      api.deselectAll?.();
    }
    setSelectedRows([]);
    setHistoryVersion((v) => v + 1);
  }, [delimiterOverride, gridRef, hasHeader]);

  // Clear stale undo/redo stacks when `table` is externally replaced
  // (e.g. Find & Replace, Raw-mode edit, Format, Local History restore, or external file reload).
  // Also apply any deferred AG Grid filter/sort remap after updated columnDefs commit.
  useEffect(() => {
    const api = gridRef.current?.api;
    if (pendingGridRemapRef.current && api && !api.isDestroyed?.()) {
      const remap = pendingGridRemapRef.current;
      pendingGridRemapRef.current = null;
      if (remap.filterModel !== undefined) {
        api.setFilterModel(remap.filterModel);
      }
      if (remap.sortState !== undefined) {
        api.applyColumnState({
          state: remap.sortState,
          defaultState: { sort: null },
        });
      }
    }
    if (prevTableRef.current === table) return;
    prevTableRef.current = table;
    if (ownMutationPendingRef.current) {
      ownMutationPendingRef.current = false;
      return;
    }
    if (undoStackRef.current.length > 0 || redoStackRef.current.length > 0) {
      undoStackRef.current = [];
      redoStackRef.current = [];
      setHistoryVersion((v) => v + 1);
    }
  }, [gridRef, table]);

  // Re-evaluate active column filters after exactFilterCols updates columnDefs
  // (e.g. when a GroupBy column filter is edited in place and trimming/caseSensitive are removed).
  const prevExactFilterColsRef = useRef(exactFilterCols);
  useEffect(() => {
    if (prevExactFilterColsRef.current === exactFilterCols) return;
    prevExactFilterColsRef.current = exactFilterCols;
    const api = gridRef.current?.api;
    if (!api || api.isDestroyed?.()) return;
    if (pendingGridRemapRef.current !== null) return;
    const model = api.getFilterModel?.() ?? {};
    if (Object.keys(model).length > 0) {
      api.onFilterChanged();
    }
  }, [exactFilterCols, gridRef]);

  // Reset sheet-rename commit guard whenever rename mode starts/stops
  useEffect(() => {
    committedSheetRenameRef.current = false;
  }, [renamingSheet]);

  const effectiveHiddenColKeys = useMemo(
    () => enforceAtLeastOneVisibleColumn(hiddenColKeys, table.keys),
    [hiddenColKeys, table.keys],
  );

  const visibleColKeys = useMemo(
    () => table.keys.filter((k) => !effectiveHiddenColKeys.has(k)),
    [effectiveHiddenColKeys, table.keys],
  );

  const focusedCellRecord = useMemo(() => {
    if (!focusedCell) return null;
    if (effectiveHiddenColKeys.has(focusedCell.colKey)) {
      return null;
    }
    if (
      (displayedRows.length !== table.rows.length || hasActiveColumnFilter) &&
      !displayedRows.some((r) => r.__rowId === focusedCell.rowId)
    ) {
      return null;
    }
    const rowIdx = table.rows.findIndex((r) => r.__rowId === focusedCell.rowId);
    if (rowIdx < 0) return null;
    const colIdx = table.keys.indexOf(focusedCell.colKey);
    if (colIdx < 0) return null;
    return {
      rowIdx,
      colIdx,
      rowId: focusedCell.rowId,
      colKey: focusedCell.colKey,
      colHeader: table.headers[colIdx] || focusedCell.colKey,
      value: table.rows[rowIdx][focusedCell.colKey] ?? "",
    };
  }, [
    displayedRows,
    effectiveHiddenColKeys,
    focusedCell,
    hasActiveColumnFilter,
    table.headers,
    table.keys,
    table.rows,
  ]);

  const activeXlsxFormula = useMemo(() => {
    if (!focusedCellRecord || !xlsxWorkbookSheets || !activeXlsxSheet) return undefined;
    const sheet = xlsxWorkbookSheets.find((s) => s.name === activeXlsxSheet);
    if (!sheet?.formulas) return undefined;
    const matrixRow = hasHeader ? focusedCellRecord.rowIdx + 1 : focusedCellRecord.rowIdx;
    return sheet.formulas[`${matrixRow}:${focusedCellRecord.colIdx}`];
  }, [activeXlsxSheet, focusedCellRecord, hasHeader, xlsxWorkbookSheets]);

  const tableRef = useRef(table);
  tableRef.current = table;
  const hiddenColKeysRef = useRef(hiddenColKeys);
  hiddenColKeysRef.current = hiddenColKeys;

  const queueColumnStateRemap = useCallback(
    (keyMap: Map<string, string>) => {
      const nextSigs = new Map<string, string>();
      for (const [oldKey, sig] of exactFilterSignaturesRef.current.entries()) {
        const mapped = keyMap.get(oldKey);
        if (mapped) nextSigs.set(mapped, sig);
      }
      exactFilterSignaturesRef.current = nextSigs;
      const nextPending = new Map<string, number>();
      for (const [oldKey, tok] of pendingExactFilterRef.current.entries()) {
        const mapped = keyMap.get(oldKey);
        if (mapped) nextPending.set(mapped, tok);
      }
      pendingExactFilterRef.current = nextPending;
      setExactFilterCols((prev) => {
        if (prev.size === 0) return prev;
        const next = new Set<string>();
        for (const oldKey of prev) {
          const mapped = keyMap.get(oldKey);
          if (mapped) next.add(mapped);
        }
        return next;
      });
      setQaBaseLangKey((prev) => (prev ? (keyMap.get(prev) ?? "") : prev));
      setSavedColWidths((prev) => {
        const entries = Object.entries(prev);
        if (entries.length === 0) return prev;
        const next: Record<string, number> = {};
        for (const [oldKey, w] of entries) {
          const mapped = keyMap.get(oldKey);
          if (mapped) next[mapped] = w;
        }
        if (widthStorageKey) saveCsvColumnWidths(widthStorageKey, next);
        return next;
      });
      const api = gridRef.current?.api;
      if (!api || api.isDestroyed?.()) return;
      const oldFilters = (api.getFilterModel?.() ?? {}) as Record<string, unknown>;
      const nextFilters: Record<string, unknown> = {};
      let hasFilterChange = false;
      for (const [colId, model] of Object.entries(oldFilters)) {
        const mapped = keyMap.get(colId);
        if (mapped) {
          nextFilters[mapped] = model;
          if (mapped !== colId) hasFilterChange = true;
        } else {
          hasFilterChange = true;
        }
      }
      const oldColState = api.getColumnState?.() ?? [];
      const nextSortState: Array<{ colId: string; sort: "asc" | "desc" | null; sortIndex?: number | null }> = [];
      let hasSortChange = false;
      for (const st of oldColState) {
        if (!st.sort) continue;
        const mapped = keyMap.get(st.colId);
        if (mapped) {
          nextSortState.push({
            colId: mapped,
            sort: st.sort,
            sortIndex: st.sortIndex ?? null,
          });
          if (mapped !== st.colId) hasSortChange = true;
        } else {
          hasSortChange = true;
        }
      }
      if (hasFilterChange || hasSortChange) {
        pendingGridRemapRef.current = {
          filterModel: hasFilterChange ? nextFilters : undefined,
          sortState: hasSortChange ? nextSortState : undefined,
        };
      }
    },
    [gridRef, widthStorageKey],
  );

  const commitTableMutation = useCallback(
    (nextTable: CsvTable, recordHistory = true, cellPatches?: CsvCellPatch[]) => {
      const keysChanged =
        nextTable.keys.length !== table.keys.length ||
        nextTable.keys.some((k, idx) => k !== table.keys[idx]);
      const normalized = keysChanged
        ? normalizePositionalCsvTable(nextTable)
        : { table: nextTable, oldToNewKey: null as Map<string, string> | null, remapped: false };
      const finalTable = normalized.table;

      // Guard against no-op mutations (e.g. pasting identical 2D values, swapping identical columns,
      // or column-only changes on an empty headerless CSV) so we never push duplicate undo snapshots
      // or leave ownMutationPendingRef / pendingGridRemapRef stuck on an unchanged `table` prop.
      const finalKeysMatch =
        finalTable.keys.length === table.keys.length &&
        finalTable.keys.every((k, idx) => k === table.keys[idx]);
      const headersMatch =
        !hasHeader ||
        (finalTable.headers.length === table.headers.length &&
          finalTable.headers.every((h, idx) => h === table.headers[idx]));
      const emptyHeaderlessNoOp =
        !hasHeader &&
        finalTable.delimiter === table.delimiter &&
        finalTable.rows.length === 0 &&
        table.rows.length === 0;
      const hasEffectiveCellPatch = Boolean(
        cellPatches && cellPatches.some((p) => p.before !== p.after),
      );
      const isNoOp =
        !hasEffectiveCellPatch &&
        (emptyHeaderlessNoOp ||
          (finalKeysMatch &&
            finalTable.delimiter === table.delimiter &&
            headersMatch &&
            finalTable.rows.length === table.rows.length &&
            finalTable.rows.every((row, rIdx) => {
              const prevRow = table.rows[rIdx];
              if (!prevRow) return false;
              for (let c = 0; c < finalTable.keys.length; c += 1) {
                const k = finalTable.keys[c];
                if ((row[k] ?? "") !== (prevRow[k] ?? "")) return false;
              }
              return true;
            })));
      if (isNoOp) return false;

      const rowsStructureChanged =
        finalTable.rows.length !== table.rows.length ||
        finalTable.rows.some((r, idx) => r.__rowId !== table.rows[idx]?.__rowId);
      if (rowsStructureChanged) {
        // Clear checkbox selection before re-indexing positional row-0..N IDs so surviving rows
        // never silently inherit a deleted or shifted row's selection state.
        const api = gridRef.current?.api;
        if (api && !api.isDestroyed?.()) {
          api.deselectAll?.();
        }
      }

      let colKeyMapEntries: Array<[string, string]> | undefined;
      let removedHiddenKeys: string[] | undefined;

      if (keysChanged && normalized.oldToNewKey) {
        const keyMap = normalized.oldToNewKey;
        colKeyMapEntries = Array.from(keyMap.entries());
        removedHiddenKeys = Array.from(hiddenColKeysRef.current).filter((k) => !keyMap.has(k));
        setHiddenColKeys((prev) =>
          prev.size === 0
            ? prev
            : enforceAtLeastOneVisibleColumn(remapHiddenColumnKeys(prev, keyMap), finalTable.keys),
        );
        setSelectedColKey((prev) => keyMap.get(prev) ?? finalTable.keys[0] ?? "column_0");
        setFocusedCell((prev) => {
          if (!prev) return prev;
          const mapped = keyMap.get(prev.colKey);
          if (!mapped) return null;
          return mapped === prev.colKey ? prev : { ...prev, colKey: mapped };
        });
        queueColumnStateRemap(keyMap);
      }

      if (recordHistory) {
        if (cellPatches && cellPatches.length > 0) {
          undoStackRef.current = [
            ...undoStackRef.current.slice(-79),
            { kind: "cells", patches: cellPatches },
          ];
          redoStackRef.current = [];
          setHistoryVersion((v) => v + 1);
        } else if (!(fastMode && table.rows.length > 50_000)) {
          undoStackRef.current = [
            ...undoStackRef.current.slice(-19),
            {
              kind: "snapshot",
              before: cloneCsvTable(table),
              after: cloneCsvTable(finalTable),
              ...(colKeyMapEntries ? { colKeyMap: colKeyMapEntries } : {}),
              ...(removedHiddenKeys && removedHiddenKeys.length > 0
                ? { removedHiddenKeys }
                : {}),
            },
          ];
          redoStackRef.current = [];
          setHistoryVersion((v) => v + 1);
        } else {
          // Structural row/col mutation in fastMode invalidates positional row-N cell patches
          undoStackRef.current = [];
          redoStackRef.current = [];
          setHistoryVersion((v) => v + 1);
        }
      }
      ownMutationPendingRef.current = true;
      if (onChangeTable) {
        onChangeTable(finalTable, { structureChanged: keysChanged || rowsStructureChanged });
      } else {
        onRowsChange(finalTable.rows);
      }
      return true;
    },
    [fastMode, gridRef, hasHeader, onChangeTable, onRowsChange, queueColumnStateRemap, table],
  );

  useEffect(() => {
    // Only overwrite formulaDraft when the user is NOT actively editing another cell in the Formula Bar
    if (
      formulaEditTargetRef.current &&
      (formulaEditTargetRef.current.rowId !== focusedCellRecord?.rowId ||
        formulaEditTargetRef.current.colKey !== focusedCellRecord?.colKey)
    ) {
      return;
    }
    setFormulaDraft(focusedCellRecord?.value ?? "");
  }, [focusedCellRecord?.rowId, focusedCellRecord?.colKey, focusedCellRecord?.value]);

  const commitFormulaBarValueRef = useRef<() => void>(() => {});
  const commitFormulaBarValue = useCallback(() => {
    const captured = formulaEditTargetRef.current;
    formulaEditTargetRef.current = null;
    // Only commit when the user actually typed in the Formula Bar; otherwise an immediate
    // flush right after AG Grid stopEditing(false) would overwrite the inline edit with stale formulaDraft!
    if (!captured) return;
    const targetRowId = captured.rowId;
    const targetColKey = captured.colKey;
    const switchedFocusAway =
      captured.rowId !== focusedCellRecord?.rowId ||
      captured.colKey !== focusedCellRecord?.colKey;
    const latestTable = tableRef.current;
    const targetRow = latestTable.rows.find((r) => r.__rowId === targetRowId);
    if (!targetRow) {
      if (switchedFocusAway) {
        setFormulaDraft(focusedCellRecord?.value ?? "");
      }
      return;
    }
    const currentValue = targetRow[targetColKey] ?? "";
    const nextVal = captured.draft;
    if (nextVal !== currentValue) {
      const nextRows = latestTable.rows.map((row) =>
        row.__rowId === targetRowId ? { ...row, [targetColKey]: nextVal } : row,
      );
      const patches: CsvCellPatch[] = [
        {
          rowId: targetRowId,
          colKey: targetColKey,
          before: currentValue,
          after: nextVal,
        },
      ];
      commitTableMutation({ ...latestTable, rows: nextRows }, true, patches);
    }
    // Always resync formulaDraft to the currently focused cell when committing an earlier cell on blur,
    // preventing a subsequent Ctrl+S or blur from overwriting the newly focused cell with stale text.
    if (switchedFocusAway) {
      setFormulaDraft(focusedCellRecord?.value ?? "");
    }
  }, [
    commitTableMutation,
    focusedCellRecord?.colKey,
    focusedCellRecord?.rowId,
    focusedCellRecord?.value,
  ]);
  commitFormulaBarValueRef.current = commitFormulaBarValue;

  // Flush active Formula Bar edits when Ctrl+S triggers saveCurrent()
  useEffect(() => {
    const onFlush = () => {
      commitFormulaBarValueRef.current();
    };
    window.addEventListener("folio:flush-csv-edit", onFlush);
    return () => window.removeEventListener("folio:flush-csv-edit", onFlush);
  }, []);

  // Keep focus seamlessly when Formula Bar auto-expands from <input> to <textarea> on multiline paste
  const showFormulaTextarea = formulaExpanded || formulaDraft.includes("\n");
  useEffect(() => {
    if (!pendingFormulaFocusRef.current) return;
    pendingFormulaFocusRef.current = false;
    const el = showFormulaTextarea ? formulaTextareaRef.current : formulaInputRef.current;
    if (el) {
      el.focus();
      const len = el.value.length;
      el.setSelectionRange?.(len, len);
    }
  }, [showFormulaTextarea]);

  const flushPendingEdits = useCallback(() => {
    const api = gridRef.current?.api;
    if (api && !api.isDestroyed?.()) {
      api.stopEditing(false);
    }
    commitFormulaBarValueRef.current();
  }, [gridRef]);

  // Prune hidden column keys that were deleted from the table and guarantee >= 1 visible column
  useEffect(() => {
    setHiddenColKeys((prev) => enforceAtLeastOneVisibleColumn(prev, table.keys));
  }, [table.keys]);

  // Dismiss context menu on outside click / resize / Escape / global popover dismiss
  useEffect(() => {
    if (!gridContextMenu) return;
    const dismiss = () => setGridContextMenu(null);
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape") {
        if (document.querySelector(".modal-backdrop")) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        dismiss();
      }
    };
    window.addEventListener("mousedown", dismiss);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", dismiss);
    window.addEventListener("folio:dismiss-popovers", dismiss);
    return () => {
      window.removeEventListener("mousedown", dismiss);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("folio:dismiss-popovers", dismiss);
    };
  }, [gridContextMenu]);

  useEffect(() => {
    setSelectedColKey((prev) => (table.keys.includes(prev) ? prev : table.keys[0] ?? "column_0"));
    if (
      detectedL10n.langCols.length > 0 &&
      !detectedL10n.langCols.some((c) => c.key === qaBaseLangKey)
    ) {
      setQaBaseLangKey(detectedL10n.langCols[0].key);
    }
  }, [detectedL10n.langCols, qaBaseLangKey, table.keys]);

  const handleUndo = useCallback(() => {
    if (undoStackRef.current.length === 0) return;
    const entry = undoStackRef.current.pop()!;
    redoStackRef.current.push(entry);
    setHistoryVersion((v) => v + 1);
    const prev = applyCsvHistoryEntry(table, entry, "undo");
    if (entry.kind === "snapshot" && entry.colKeyMap) {
      const beforeKeySet = new Set(entry.before.keys);
      const newToOld = new Map<string, string>();
      for (const [oldKey, newKey] of entry.colKeyMap) {
        if (beforeKeySet.has(oldKey)) newToOld.set(newKey, oldKey);
      }
      setHiddenColKeys((curr) => {
        const next = remapHiddenColumnKeys(curr, newToOld);
        for (const restored of entry.removedHiddenKeys ?? []) {
          if (beforeKeySet.has(restored)) next.add(restored);
        }
        return enforceAtLeastOneVisibleColumn(next, prev.keys);
      });
      setSelectedColKey((curr) => newToOld.get(curr) ?? prev.keys[0] ?? "column_0");
      setFocusedCell((curr) => {
        if (!curr) return curr;
        const mapped = newToOld.get(curr.colKey);
        if (!mapped) return null;
        return mapped === curr.colKey ? curr : { ...curr, colKey: mapped };
      });
      queueColumnStateRemap(newToOld);
    }
    if (prev.rows.length !== table.rows.length) {
      const api = gridRef.current?.api;
      if (api && !api.isDestroyed?.()) {
        api.deselectAll?.();
      }
    }
    ownMutationPendingRef.current = true;
    if (onChangeTable) {
      onChangeTable(prev);
    } else {
      onRowsChange(prev.rows);
    }
  }, [gridRef, onChangeTable, onRowsChange, queueColumnStateRemap, table]);

  const handleRedo = useCallback(() => {
    if (redoStackRef.current.length === 0) return;
    const entry = redoStackRef.current.pop()!;
    undoStackRef.current.push(entry);
    setHistoryVersion((v) => v + 1);
    const next = applyCsvHistoryEntry(table, entry, "redo");
    if (entry.kind === "snapshot" && entry.colKeyMap) {
      const oldToNew = new Map<string, string>(entry.colKeyMap);
      setHiddenColKeys((curr) =>
        curr.size === 0
          ? curr
          : enforceAtLeastOneVisibleColumn(remapHiddenColumnKeys(curr, oldToNew), next.keys),
      );
      setSelectedColKey((curr) => oldToNew.get(curr) ?? next.keys[0] ?? "column_0");
      setFocusedCell((curr) => {
        if (!curr) return curr;
        const mapped = oldToNew.get(curr.colKey);
        if (!mapped) return null;
        return mapped === curr.colKey ? curr : { ...curr, colKey: mapped };
      });
      queueColumnStateRemap(oldToNew);
    }
    if (next.rows.length !== table.rows.length) {
      const api = gridRef.current?.api;
      if (api && !api.isDestroyed?.()) {
        api.deselectAll?.();
      }
    }
    ownMutationPendingRef.current = true;
    if (onChangeTable) {
      onChangeTable(next);
    } else {
      onRowsChange(next.rows);
    }
  }, [gridRef, onChangeTable, onRowsChange, queueColumnStateRemap, table]);

  // Localization QA report (computed only when QA mode is active)
  const qaReport = useMemo(() => {
    if (!qaEnabled) return null;
    return analyzeLocalizationCsv(table, {
      keyColKey: detectedL10n.keyColKey,
      baseLangKey: qaBaseLangKey,
      langColKeys: detectedL10n.langCols.map((c) => c.key),
      maxLength: qaMaxLength,
    });
  }, [detectedL10n.keyColKey, detectedL10n.langCols, qaBaseLangKey, qaEnabled, qaMaxLength, table]);

  useEffect(() => {
    return () => {
      reverseRefScanGenRef.current += 1;
    };
  }, []);

  const handleScanReverseRefs = useCallback(async () => {
    const scanGen = ++reverseRefScanGenRef.current;
    const jsonNodes = workspaceTree ? listWorkspaceJsonFiles(workspaceTree) : [];
    const openMap = new Map<string, string>();
    for (const tab of openTabs ?? []) {
      if (tab.node.extension === "json") {
        openMap.set(normalizePathKey(tab.node.path), tab.content);
      }
    }
    const candidateFiles: { path: string; name: string }[] = jsonNodes.map((n) => ({
      path: n.path,
      name: n.name,
    }));
    for (const tab of openTabs ?? []) {
      if (
        tab.node.extension === "json" &&
        !candidateFiles.some((c) => normalizePathKey(c.path) === normalizePathKey(tab.node.path))
      ) {
        candidateFiles.push({ path: tab.node.path, name: tab.node.name });
      }
    }
    if (candidateFiles.length === 0) {
      setReverseRefs(new Map());
      onNotify?.(t("当前工作区未发现可扫描的 JSON 文件"), "info");
      return;
    }

    setScanningRefs(true);
    try {
      const docs: { path: string; name: string; content: string }[] = [];
      for (const file of candidateFiles.slice(0, 120)) {
        if (reverseRefScanGenRef.current !== scanGen) return;
        const draft = openMap.get(normalizePathKey(file.path));
        if (draft !== undefined) {
          docs.push({ path: file.path, name: file.name, content: draft });
        } else {
          try {
            const diskText = await readTextFile(file.path);
            if (reverseRefScanGenRef.current !== scanGen) return;
            docs.push({ path: file.path, name: file.name, content: diskText });
          } catch {
            // Skip unreadable file
          }
        }
      }
      if (reverseRefScanGenRef.current !== scanGen) return;
      const keyCol = detectedL10n.keyColKey;
      const csvKeys = table.rows.map((r) => (r[keyCol] ?? "").trim()).filter(Boolean);
      const result = scanDialogueReverseReferences(csvKeys, docs);
      setReverseRefs(result);
      const uniqueKeyCount = new Set(csvKeys).size;
      const unusedCount = Math.max(0, uniqueKeyCount - result.size);
      onNotify?.(
        t("已扫描 {files} 个 JSON：{used} 项被引用，{unused} 项未引用", {
          files: docs.length,
          used: result.size,
          unused: unusedCount,
        }),
        unusedCount > 0 ? "warning" : "success",
      );
    } finally {
      if (reverseRefScanGenRef.current === scanGen) {
        setScanningRefs(false);
      }
    }
  }, [detectedL10n.keyColKey, onNotify, openTabs, t, table.rows, workspaceTree]);

  const unreferencedRowIds = useMemo(() => {
    const set = new Set<string>();
    if (!reverseRefs) return set;
    const keyCol = detectedL10n.keyColKey;
    for (const row of table.rows) {
      const code = (row[keyCol] ?? "").trim();
      if (code && !reverseRefs.has(code)) {
        set.add(row.__rowId);
      }
    }
    return set;
  }, [detectedL10n.keyColKey, reverseRefs, table.rows]);

  const filteredTableRows = useMemo(() => {
    const baseRows =
      !qaEnabled || !qaReport || qaFilter === "all"
        ? table.rows
        : qaFilter === "unreferenced"
          ? table.rows.filter((row) => unreferencedRowIds.has(row.__rowId))
          : table.rows.filter((row) =>
              (qaFilter === "missing" ? qaReport.missingRowIds : qaReport.issueRowIds).has(
                row.__rowId,
              ),
            );
    // Shallow-clone every row passed to AG Grid so in-place cell edits never mutate `table.rows`
    return baseRows.map((row) => ({ ...row }));
  }, [qaEnabled, qaFilter, qaReport, table.rows, unreferencedRowIds]);

  useEffect(() => {
    const api = gridRef.current?.api;
    if (!api || api.isDestroyed?.()) {
      setDisplayedRows(filteredTableRows);
      return;
    }
    const hasGridFilter = Boolean(quickFilter.trim()) || Boolean(api.isAnyFilterPresent?.());
    const hasGridSort = Boolean(api.getColumnState?.()?.some((col) => Boolean(col.sort)));
    if (!hasGridFilter && !hasGridSort) {
      setDisplayedRows(filteredTableRows);
    }
  }, [filteredTableRows, gridRef, quickFilter]);

  const activeColIndex = Math.max(0, table.keys.indexOf(selectedColKey));
  const activeColKey = table.keys[activeColIndex] ?? "column_0";
  const activeColHeader = table.headers[activeColIndex] ?? "";

  const stats = useMemo(
    () => computeCsvColumnStats(displayedRows, activeColKey, activeColHeader),
    [activeColHeader, activeColKey, displayedRows],
  );

  const selectedStats = useMemo(
    () =>
      selectedRows.length >= 2
        ? computeCsvColumnStats(selectedRows, activeColKey, activeColHeader)
        : null,
    [activeColHeader, activeColKey, selectedRows],
  );

  const activeColDuplicates = useMemo(() => {
    if (!highlightDuplicates) return new Set<string>();
    return findDuplicateColumnValues(displayedRows, activeColKey).duplicateValues;
  }, [activeColKey, displayedRows, highlightDuplicates]);

  const numericColumns = useMemo(() => {
    const sample = fastMode ? table.rows.slice(0, 200) : table.rows;
    const set = new Set<string>();
    for (const key of table.keys) {
      if (isMostlyNumericColumn(sample, key)) set.add(key);
    }
    return set;
  }, [fastMode, table.keys, table.rows]);

  const getVisibleSelectedRows = useCallback((): CsvGridRow[] => {
    const api = gridRef.current?.api;
    if (!api || api.isDestroyed?.()) return [];
    const visibleSelected: CsvGridRow[] = [];
    api.forEachNodeAfterFilterAndSort((node) => {
      if (node.isSelected() && node.data) {
        visibleSelected.push(node.data);
      }
    });
    return visibleSelected;
  }, [gridRef]);

  const syncDisplayedRows = useCallback(() => {
    const api = gridRef.current?.api;
    if (!api || api.isDestroyed?.()) return;
    const visible: CsvGridRow[] = [];
    const visibleSelected: CsvGridRow[] = [];
    api.forEachNodeAfterFilterAndSort((node) => {
      if (node.data) {
        visible.push(node.data);
        if (node.isSelected()) {
          visibleSelected.push(node.data);
        }
      }
    });
    setDisplayedRows(visible);
    setSelectedRows(visibleSelected);
    const filterModel = (api.getFilterModel?.() ?? {}) as Record<string, unknown>;
    setHasActiveColumnFilter(Object.keys(filterModel).length > 0);
  }, [gridRef]);

  const theme = useMemo(
    () => buildFolioGridTheme(resolvedTheme, fontFamily, fontSize),
    [resolvedTheme, fontFamily, fontSize],
  );

  const effectiveFreezeCount = qaEnabled ? Math.max(1, freezeCount) : freezeCount;

  const columns = useMemo<ColDef<CsvGridRow>[]>(() => {
    const displayUnits = (text: string) =>
      [...text].reduce((sum, ch) => sum + (/[^\u0000-\u00ff]/.test(ch) ? 2 : 1), 0);

    const rowNumberCol: ColDef<CsvGridRow> = {
      colId: "__row_num",
      headerName: "#",
      valueGetter: (params) => (params.node?.rowIndex != null ? params.node.rowIndex + 1 : ""),
      width: 52,
      minWidth: 46,
      maxWidth: 68,
      pinned: "left",
      editable: false,
      sortable: false,
      filter: false,
      resizable: false,
      suppressMovable: true,
      cellClass: "csv-row-num-cell",
    };

    const dataCols: ColDef<CsvGridRow>[] = [];
    let visibleIdx = 0;

    table.keys.forEach((key, index) => {
      const isHidden = effectiveHiddenColKeys.has(key);
      const isPinned = !isHidden && visibleIdx < effectiveFreezeCount;
      if (!isHidden) {
        visibleIdx += 1;
      }

      const headerUnits = displayUnits(table.headers[index] ?? "") + 3;
      const maxUnits = table.rows
        .slice(0, 40)
        .reduce((max, row) => Math.max(max, displayUnits(row[key] ?? "")), headerUnits);
      const minWidth = Math.min(260, Math.max(84, Math.round(maxUnits * 7.8 + 34)));
      const weight = Number(Math.max(0.7, Math.min(3.5, maxUnits / 8)).toFixed(2));
      const isNum = numericColumns.has(key);

      const colHeaderText = table.headers[index] ?? key;
      const savedW = savedColWidths[`h:${colHeaderText}`] ?? savedColWidths[key];
      const hasSavedW = typeof savedW === "number" && savedW >= 48;

      dataCols.push({
        field: key,
        headerName: table.headers[index],
        hide: isHidden,
        editable: true,
        sortable: true,
        filter: true,
        ...(exactFilterCols.has(key)
          ? {
              filterValueGetter: (params) => {
                const v = params.data?.[key];
                return typeof v === "string" ? v.trim() : v;
              },
            }
          : {}),
        filterParams: {
          maxNumConditions: 3,
          ...(exactFilterCols.has(key) ? { caseSensitive: true } : {}),
        },
        resizable: true,
        wrapText: wrapCells,
        autoHeight: wrapCells,
        pinned: isPinned ? "left" : null,
        minWidth,
        flex: isPinned || hasSavedW ? null : weight,
        width: hasSavedW
          ? savedW
          : isPinned
            ? Math.min(220, Math.max(110, minWidth))
            : undefined,
        tooltipValueGetter: (params) => {
          const rowId = params.data?.__rowId;
          if (!qaReport || !rowId) return undefined;
          return formatQaTooltip(qaReport.cellIssues.get(`${rowId}::${key}`), t);
        },
        cellRenderer: (params: ICellRendererParams<CsvGridRow, string>) => {
          const raw = params.value ?? "";
          if (!raw) {
            return <span className="csv-empty-pill">∅</span>;
          }
          if (isSqlNullCell(raw)) {
            return <span className="csv-null-pill">{raw.trim()}</span>;
          }
          if (qaEnabled && reverseRefs && key === detectedL10n.keyColKey) {
            const trimmed = raw.trim();
            const hits = reverseRefs.get(trimmed) ?? [];
            return (
              <span className="csv-key-with-ref">
                <span className="csv-key-text">{raw}</span>
                <button
                  type="button"
                  className={`csv-ref-badge ${hits.length > 0 ? "is-used" : "is-unused"}`}
                  title={
                    hits.length > 0
                      ? t("被 {count} 处对话 JSON 引用，点击跳转", { count: hits.length })
                      : t("工作区 JSON 中未找到对该 Key 的引用")
                  }
                  onClick={(e) => {
                    e.stopPropagation();
                    if (hits.length > 0) {
                      setRefPopover({ code: trimmed, refs: hits });
                    }
                  }}
                >
                  {hits.length > 0 ? t("{count} 处", { count: hits.length }) : t("未引用")}
                </button>
              </span>
            );
          }
          return raw;
        },
        cellClassRules: {
          "csv-search-hit": (params) =>
            searchHighlightCell?.rowId === params.data?.__rowId &&
            searchHighlightCell?.key === key,
          "csv-cell-numeric": () => isNum,
          "csv-cell-dup": (params) =>
            highlightDuplicates &&
            key === activeColKey &&
            Boolean((params.value ?? "").trim()) &&
            activeColDuplicates.has((params.value ?? "").trim()),
          "csv-cell-empty-hl": (params) =>
            highlightEmpties && key === activeColKey && !(params.value ?? "").trim(),
          "csv-cell-missing": (params) => {
            const rowId = params.data?.__rowId;
            if (!qaReport || !rowId) return false;
            return (
              qaReport.cellIssues.get(`${rowId}::${key}`)?.some((i) => i.kind === "missing") ??
              false
            );
          },
          "csv-cell-qa-error": (params) => {
            const rowId = params.data?.__rowId;
            if (!qaReport || !rowId) return false;
            return (
              qaReport.cellIssues
                .get(`${rowId}::${key}`)
                ?.some(
                  (i) =>
                    i.kind === "duplicate-key" ||
                    i.kind === "placeholder-mismatch" ||
                    i.kind === "bbcode-unclosed",
                ) ?? false
            );
          },
          "csv-cell-qa-warn": (params) => {
            const rowId = params.data?.__rowId;
            if (!qaReport || !rowId) return false;
            return (
              qaReport.cellIssues
                .get(`${rowId}::${key}`)
                ?.some((i) => i.kind === "length-exceeded") ?? false
            );
          },
        },
      });
    });

    return [rowNumberCol, ...dataCols];
  }, [
    activeColDuplicates,
    activeColKey,
    detectedL10n.keyColKey,
    effectiveFreezeCount,
    effectiveHiddenColKeys,
    exactFilterCols,
    highlightDuplicates,
    highlightEmpties,
    numericColumns,
    qaEnabled,
    qaReport,
    reverseRefs,
    savedColWidths,
    searchHighlightCell,
    t,
    table,
    wrapCells,
  ]);

  const getTargetRowIndex = (): number => {
    const selected = getVisibleSelectedRows();
    if (selected.length > 0) {
      const idx = table.rows.findIndex((r) => r.__rowId === selected[0].__rowId);
      if (idx >= 0) return idx;
    }
    const isFiltered = displayedRows.length !== table.rows.length || hasActiveColumnFilter;
    if (focusedCell && (!isFiltered || displayedRows.some((r) => r.__rowId === focusedCell.rowId))) {
      const idx = table.rows.findIndex((r) => r.__rowId === focusedCell.rowId);
      if (idx >= 0) return idx;
    }
    if (displayedRows.length > 0) {
      const lastVisible = displayedRows[displayedRows.length - 1];
      const idx = table.rows.findIndex((r) => r.__rowId === lastVisible.__rowId);
      if (idx >= 0) return idx;
    }
    return isFiltered ? -1 : Math.max(0, table.rows.length - 1);
  };

  const handleToolbarAddRow = () => {
    if (onChangeTable) {
      commitTableMutation(insertCsvRowAt(table, Math.max(0, table.rows.length - 1), "below"));
      onNotify?.(t("已插入空白行"), "success");
    } else {
      onAddRow();
    }
  };

  const handleToolbarDeleteRows = () => {
    const selected = getVisibleSelectedRows();
    if (selected.length === 0) {
      if (!onChangeTable) onDeleteRows();
      return;
    }
    if (onChangeTable) {
      const dropIds = new Set(selected.map((r) => r.__rowId));
      const api = gridRef.current?.api;
      if (api && !api.isDestroyed?.()) {
        api.deselectAll?.();
      }
      commitTableMutation({
        ...table,
        rows: table.rows.filter((r) => !dropIds.has(r.__rowId)),
      });
      onNotify?.(t("已删除 {count} 行", { count: dropIds.size }), "success");
    } else {
      const api = gridRef.current?.api;
      if (api && !api.isDestroyed?.()) {
        api.deselectAll?.();
      }
      onDeleteRows();
    }
  };

  const handleInsertRowAbove = () => {
    if (table.rows.length === 0) {
      commitTableMutation(insertCsvRowAt(table, 0, "above"));
      onNotify?.(t("已插入空白行"), "success");
      return;
    }
    const idx = getTargetRowIndex();
    if (idx < 0) return;
    commitTableMutation(insertCsvRowAt(table, idx, "above"));
    onNotify?.(t("已插入空白行"), "success");
  };

  const handleCloneRow = () => {
    if (table.rows.length === 0) return;
    const idx = getTargetRowIndex();
    if (idx < 0) return;
    commitTableMutation(cloneCsvRowAt(table, idx));
    onNotify?.(t("已克隆行"), "success");
  };

  const handleCopyTsv = async () => {
    const selected = getVisibleSelectedRows();
    const targetRows = selected.length > 0 ? selected : displayedRows;
    const tsv = serializeRowsToTsv(table, targetRows, visibleColKeys, true);
    try {
      await navigator.clipboard?.writeText(tsv);
      onNotify?.(
        t("已复制 {rows} 行为 TSV（可直接粘贴到 Excel）", { rows: targetRows.length }),
        "success",
      );
    } catch {
      // Ignore clipboard error
    }
  };

  const handleOpenCellEditor = () => {
    const rowIdx = getTargetRowIndex();
    if (rowIdx < 0) return;
    const row = table.rows[rowIdx];
    if (!row) return;
    const fallbackVisibleCol = visibleColKeys.includes(activeColKey)
      ? activeColKey
      : (visibleColKeys[0] ?? activeColKey);
    const colKey =
      focusedCell?.colKey &&
      table.keys.includes(focusedCell.colKey) &&
      !effectiveHiddenColKeys.has(focusedCell.colKey)
        ? focusedCell.colKey
        : fallbackVisibleCol;
    const colIdx = Math.max(0, table.keys.indexOf(colKey));
    setCellEditorTarget({
      rowId: row.__rowId,
      rowNumber: rowIdx + 1,
      colKey,
      colHeader: table.headers[colIdx] ?? colKey,
      value: row[colKey] ?? "",
    });
  };

  const handleFillDown = useCallback(
    (explicitRowId?: string, explicitColKey?: string) => {
      const fallbackVisibleCol = visibleColKeys.includes(activeColKey)
        ? activeColKey
        : (visibleColKeys[0] ?? activeColKey);
      const colKey =
        explicitColKey && table.keys.includes(explicitColKey)
          ? explicitColKey
          : focusedCell?.colKey &&
              table.keys.includes(focusedCell.colKey) &&
              !effectiveHiddenColKeys.has(focusedCell.colKey)
            ? focusedCell.colKey
            : fallbackVisibleCol;
      const visibleSelected = getVisibleSelectedRows();
      const rowIndexById = new Map<string, number>();
      table.rows.forEach((row, idx) => rowIndexById.set(row.__rowId, idx));

      let targetVisibleIndices: number[] = [];
      if (explicitRowId) {
        const visIdx = displayedRows.findIndex((r) => r.__rowId === explicitRowId);
        if (visIdx >= 1) {
          targetVisibleIndices = [visIdx - 1, visIdx];
        }
      } else if (visibleSelected.length >= 2) {
        const selectedIds = new Set(visibleSelected.map((r) => r.__rowId));
        displayedRows.forEach((row, visIdx) => {
          if (selectedIds.has(row.__rowId)) targetVisibleIndices.push(visIdx);
        });
      } else if (focusedCell) {
        const visIdx = displayedRows.findIndex((r) => r.__rowId === focusedCell.rowId);
        if (visIdx >= 1) {
          targetVisibleIndices = [visIdx - 1, visIdx];
        }
      }

      if (targetVisibleIndices.length < 2) return;
      const sourceRow = displayedRows[targetVisibleIndices[0]];
      if (!sourceRow) return;
      const fillVal = sourceRow[colKey] ?? "";
      const patches: CsvCellPatch[] = [];
      const nextRows = table.rows.slice();
      for (let i = 1; i < targetVisibleIndices.length; i += 1) {
        const dstVisible = displayedRows[targetVisibleIndices[i]];
        const rawIdx = dstVisible ? rowIndexById.get(dstVisible.__rowId) : undefined;
        if (rawIdx === undefined) continue;
        const before = nextRows[rawIdx][colKey] ?? "";
        if (before !== fillVal) {
          nextRows[rawIdx] = { ...nextRows[rawIdx], [colKey]: fillVal };
          patches.push({
            rowId: nextRows[rawIdx].__rowId,
            colKey,
            before,
            after: fillVal,
          });
        }
      }
      if (patches.length > 0) {
        commitTableMutation({ ...table, rows: nextRows }, true, patches);
        onNotify?.(t("已向下填充 {count} 个单元格", { count: patches.length }), "success");
      }
    },
    [
      activeColKey,
      commitTableMutation,
      displayedRows,
      effectiveHiddenColKeys,
      focusedCell,
      getVisibleSelectedRows,
      onNotify,
      t,
      table,
      visibleColKeys,
    ],
  );

  const handleCopyColumnSqlIn = useCallback(
    async (colKey: string) => {
      const selected = getVisibleSelectedRows();
      const targetRows = selected.length >= 2 ? selected : displayedRows;
      const res = formatColumnAsSqlInClause(targetRows, colKey, { deduplicate: true });
      if (res.count === 0) {
        onNotify?.(t("当前列没有可复制的非空值"), "warning");
        return;
      }
      try {
        await navigator.clipboard?.writeText(res.sql);
        onNotify?.(
          t("已复制 SQL IN 条件（去重 {count} 项）", { count: res.count }),
          "success",
        );
      } catch {
        // Ignore clipboard errors
      }
    },
    [displayedRows, getVisibleSelectedRows, onNotify, t],
  );

  const handleCopyColumnValues = useCallback(
    async (colKey: string) => {
      const selected = getVisibleSelectedRows();
      const targetRows = selected.length >= 2 ? selected : displayedRows;
      const text = targetRows.map((r) => r[colKey] ?? "").join("\n");
      try {
        await navigator.clipboard?.writeText(text);
        onNotify?.(t("已复制 {count} 项列值", { count: targetRows.length }), "success");
      } catch {
        // Ignore clipboard errors
      }
    },
    [displayedRows, getVisibleSelectedRows, onNotify, t],
  );

  const handleGridContextMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;
    const cellOrHeader = target.closest<HTMLElement>("[col-id]");
    const colId = cellOrHeader?.getAttribute("col-id");
    if (!colId || !table.keys.includes(colId)) return;

    event.preventDefault();
    const colIdx = table.keys.indexOf(colId);
    const colHeader = table.headers[colIdx] ?? colId;
    const rowEl = target.closest<HTMLElement>("[row-id]");
    const rowId = rowEl?.getAttribute("row-id") ?? undefined;
    const rowIndex = rowId ? table.rows.findIndex((r) => r.__rowId === rowId) : undefined;

    setSelectedColKey(colId);
    if (rowId && typeof rowIndex === "number" && rowIndex >= 0) {
      setFocusedCell({ rowIndex, rowId, colKey: colId });
    }

    const menuWidth = 236;
    const menuHeight = rowId ? 430 : 290;
    const clampedX = Math.min(event.clientX, Math.max(8, window.innerWidth - menuWidth - 8));
    const clampedY = Math.min(event.clientY, Math.max(8, window.innerHeight - menuHeight - 8));

    setGridContextMenu({
      x: clampedX,
      y: clampedY,
      colKey: colId,
      colHeader,
      rowId,
      rowIndex: typeof rowIndex === "number" && rowIndex >= 0 ? rowIndex : undefined,
    });
  };

  const handleWrapperKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target?.closest(".modal-backdrop")
    ) {
      return;
    }
    const mod = event.ctrlKey || event.metaKey;
    if (mod && !event.altKey) {
      const lower = event.key.toLowerCase();
      if (lower === "z" && !event.shiftKey) {
        if (undoStackRef.current.length > 0) {
          event.preventDefault();
          handleUndo();
        }
      } else if (lower === "y" || (lower === "z" && event.shiftKey)) {
        if (redoStackRef.current.length > 0) {
          event.preventDefault();
          handleRedo();
        }
      } else if (lower === "d" && !event.shiftKey) {
        event.preventDefault();
        handleFillDown();
      }
    }
  };

  const handleGridPaste = (event: ClipboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target?.closest(".modal-backdrop")
    ) {
      return;
    }
    const text = event.clipboardData?.getData("text/plain") ?? "";
    if (!text.includes("\t") && !text.includes("\n")) return;
    const matrix = parseExcelClipboardMatrix(text);
    if (matrix.length === 0) return;
    event.preventDefault();

    // Query live AG Grid row order (reflects active sort & filters), falling back to displayedRows
    const liveDisplayedRows = (() => {
      const api = gridRef.current?.api;
      if (api && !api.isDestroyed?.() && typeof api.forEachNodeAfterFilterAndSort === "function") {
        const live: CsvGridRow[] = [];
        api.forEachNodeAfterFilterAndSort((node) => {
          if (node.data) live.push(node.data);
        });
        if (live.length > 0 || Boolean(quickFilter.trim()) || Boolean(api.isAnyFilterPresent?.())) {
          return live;
        }
      }
      return displayedRows;
    })();

    // When unfiltered, unsorted, and all columns visible, use full matrix paste helper directly
    const isRowOrderAligned =
      liveDisplayedRows.length === table.rows.length &&
      liveDisplayedRows.every((row, idx) => row.__rowId === table.rows[idx]?.__rowId);
    const isFilteredOrHidden = !isRowOrderAligned || visibleColKeys.length !== table.keys.length;

    if (!isFilteredOrHidden) {
      let startRow = table.rows.length;
      if (focusedCell) {
        const idx = table.rows.findIndex((r) => r.__rowId === focusedCell.rowId);
        if (idx < 0) return; // Focused row was deleted — avoid silently overwriting row 0
        startRow = idx;
      }
      const startCol = focusedCell ? table.keys.indexOf(focusedCell.colKey) : 0;
      if (focusedCell && startCol < 0) return;
      const result = applyClipboardMatrixToTable(table, matrix, startRow, startCol, true);
      if (result.updatedCells > 0 && commitTableMutation(result.table)) {
        onNotify?.(t("已粘贴 {cells} 个单元格", { cells: result.updatedCells }), "success");
      }
      return;
    }

    // Filtered/sorted/hidden view: apply strictly to visible rows & visible columns in displayed order
    const startVisRow = focusedCell
      ? liveDisplayedRows.findIndex((r) => r.__rowId === focusedCell.rowId)
      : liveDisplayedRows.length;
    if (focusedCell && startVisRow < 0) return;
    const startVisCol = focusedCell ? visibleColKeys.indexOf(focusedCell.colKey) : 0;
    if (focusedCell && startVisCol < 0) return;
    const maxPasteCols = matrix.reduce((m, r) => Math.max(m, r.length), 0);
    const nextKeys = [...table.keys];
    const nextHeaders = [...table.headers];
    const nextRawHeaders = table.rawHeaders ? [...table.rawHeaders] : undefined;
    const effectiveVisColKeys = [...visibleColKeys];
    let addedCols = 0;
    if (effectiveHiddenColKeys.size === 0 && startVisCol + maxPasteCols > effectiveVisColKeys.length) {
      const usedKeys = new Set(nextKeys);
      while (startVisCol + maxPasteCols > effectiveVisColKeys.length) {
        let idx = nextKeys.length;
        while (usedKeys.has(`column_${idx}`)) idx += 1;
        const newKey = `column_${idx}`;
        const newHeader = `Column ${nextHeaders.length + 1}`;
        usedKeys.add(newKey);
        nextKeys.push(newKey);
        nextHeaders.push(newHeader);
        nextRawHeaders?.push(newHeader);
        effectiveVisColKeys.push(newKey);
        addedCols += 1;
      }
    }
    const rowIdxById = new Map<string, number>();
    table.rows.forEach((r, idx) => rowIdxById.set(r.__rowId, idx));
    const nextRows =
      addedCols > 0
        ? table.rows.map((r) => {
            const clone = { ...r };
            for (let k = table.keys.length; k < nextKeys.length; k += 1) {
              clone[nextKeys[k]] = "";
            }
            return clone;
          })
        : table.rows.slice();
    let updatedCells = 0;

    for (let r = 0; r < matrix.length; r += 1) {
      const pasteRow = matrix[r];
      const visRow = liveDisplayedRows[startVisRow + r];
      let targetRow: CsvGridRow;
      if (visRow) {
        const rawIdx = rowIdxById.get(visRow.__rowId);
        if (rawIdx === undefined) continue;
        targetRow = { ...nextRows[rawIdx] };
        nextRows[rawIdx] = targetRow;
      } else {
        targetRow = Object.fromEntries([
          ["__rowId", `paste-${Date.now()}-${(pasteRowSeqRef.current += 1)}-${r}`],
          ...nextKeys.map((k) => [k, ""]),
        ]) as CsvGridRow;
        nextRows.push(targetRow);
      }
      for (let c = 0; c < pasteRow.length; c += 1) {
        const colKey = effectiveVisColKeys[startVisCol + c];
        if (!colKey) break;
        targetRow[colKey] = pasteRow[c];
        updatedCells += 1;
      }
    }

    if (
      updatedCells > 0 &&
      commitTableMutation({
        ...table,
        keys: nextKeys,
        headers: nextHeaders,
        ...(nextRawHeaders ? { rawHeaders: nextRawHeaders } : {}),
        rows: nextRows,
      })
    ) {
      onNotify?.(t("已粘贴 {cells} 个单元格", { cells: updatedCells }), "success");
    }
  };

  void historyVersion; // Triggers re-render for undo/redo disabled state

  return (
    <div
      className="csv-wrapper"
      onKeyDown={handleWrapperKeyDown}
      onPaste={handleGridPaste}
    >
      <div className="csv-filter-bar">
        <Search size={13.5} strokeWidth={2} className="csv-filter-icon" />
        <input
          type="text"
          className="csv-filter-input"
          value={quickFilter}
          onChange={(event) => setQuickFilter(event.target.value)}
          placeholder={t("筛选表格内容…")}
          aria-label={t("筛选表格内容…")}
        />
        {quickFilter && (
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            title={t("清空筛选")}
            aria-label={t("清空筛选")}
            onClick={() => setQuickFilter("")}
          >
            <X size={13} strokeWidth={2} />
          </button>
        )}
        <span className="topbar-divider" aria-hidden="true" />
        <div className="tool-group">
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            title={`${t("撤销")} (Ctrl+Z)`}
            aria-label={t("撤销")}
            disabled={undoStackRef.current.length === 0}
            onClick={handleUndo}
          >
            <Undo2 size={13} strokeWidth={2} />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            title={`${t("重做")} (Ctrl+Y)`}
            aria-label={t("重做")}
            disabled={redoStackRef.current.length === 0}
            onClick={handleRedo}
          >
            <Redo2 size={13} strokeWidth={2} />
          </button>

          <span className="topbar-divider" aria-hidden="true" />

          {onChangeDelimiter && !(xlsxSheets && xlsxSheets.length > 0) && (
            <select
              className="csv-stats-select csv-delimiter-select"
              aria-label={t("分隔符")}
              title={t("分隔符")}
              value={delimiterOverride ?? ""}
              onChange={(event) => {
                const next = event.target.value || undefined;
                onChangeDelimiter(next);
              }}
            >
              <option value="">
                {`${t("自动检测")} (${table.delimiter === "\t" ? "Tab" : table.delimiter})`}
              </option>
              <option value=",">{t("逗号 (,)")}</option>
              <option value={"\t"}>{t("制表符 (Tab)")}</option>
              <option value=";">{t("分号 (;)")}</option>
              <option value="|">{t("竖线 (|)")}</option>
            </select>
          )}
          {onConvertDelimiter && delimiterOverride && !(xlsxSheets && xlsxSheets.length > 0) && (
            <button
              type="button"
              className="tool-btn"
              title={t("转换为当前分隔符")}
              onClick={() => onConvertDelimiter(delimiterOverride)}
            >
              {t("转换为当前分隔符")}
            </button>
          )}

          <button
            type="button"
            className={`tool-btn ${hasHeader ? "is-active" : ""}`}
            onClick={() => {
              flushPendingEdits();
              undoStackRef.current = [];
              redoStackRef.current = [];
              setHistoryVersion((v) => v + 1);
              onToggleHeader();
            }}
          >
            {t("首行表头")}
          </button>
          <button
            type="button"
            className="tool-btn"
            onClick={() => {
              flushPendingEdits();
              undoStackRef.current = [];
              redoStackRef.current = [];
              setHistoryVersion((v) => v + 1);
              onFormatCsv();
            }}
          >
            {t("规范化")}
          </button>

          <span className="topbar-divider" aria-hidden="true" />

          <button type="button" className="tool-btn" onClick={handleToolbarAddRow}>
            <Plus size={13} strokeWidth={2} />
            <span>{t("添加行")}</span>
          </button>
          <button
            type="button"
            className="tool-btn"
            title={t("上方插行")}
            onClick={handleInsertRowAbove}
          >
            <span>{t("上方插行")}</span>
          </button>
          <button
            type="button"
            className="tool-btn"
            title={t("克隆行")}
            onClick={handleCloneRow}
          >
            <CopyPlus size={12.5} strokeWidth={1.9} />
            <span>{t("克隆行")}</span>
          </button>
          <button type="button" className="tool-btn" onClick={handleToolbarDeleteRows}>
            <Trash2 size={13} strokeWidth={1.9} />
            <span>{t("删除选中")}</span>
          </button>

          <span className="topbar-divider" aria-hidden="true" />

          <button
            type="button"
            className={`tool-btn ${effectiveHiddenColKeys.size > 0 || freezeCount > 0 ? "is-active" : ""}`}
            onClick={() => setColumnsModalOpen(true)}
          >
            <Columns3 size={12.5} strokeWidth={1.9} />
            <span>
              {effectiveHiddenColKeys.size > 0
                ? `${t("列管理")} (${table.keys.length - effectiveHiddenColKeys.size}/${table.keys.length})`
                : t("列管理")}
            </span>
          </button>
          <button
            type="button"
            className={`tool-btn ${wrapCells ? "is-active" : ""}`}
            title={t("自动换行")}
            aria-pressed={wrapCells}
            onClick={() => setWrapCells((v) => !v)}
          >
            <WrapText size={12.5} strokeWidth={1.9} />
          </button>
          <button
            type="button"
            className="tool-btn"
            title={t("单元格多行编辑器")}
            onClick={handleOpenCellEditor}
          >
            <Maximize2 size={12} strokeWidth={1.9} />
            <span>{t("多行编辑")}</span>
          </button>
          <button
            type="button"
            className="tool-btn"
            title={t("复制 TSV")}
            onClick={() => void handleCopyTsv()}
          >
            <Copy size={12} strokeWidth={1.9} />
            <span>{t("复制 TSV")}</span>
          </button>

          <span className="topbar-divider" aria-hidden="true" />

          <button
            type="button"
            className={`tool-btn ${qaEnabled ? "is-active" : ""} ${detectedL10n.isLocalization && !qaEnabled ? "is-hint" : ""}`}
            aria-pressed={qaEnabled}
            onClick={() => setQaEnabled((v) => !v)}
          >
            <Languages size={12.5} strokeWidth={1.9} />
            <span>
              {qaEnabled && qaReport && qaReport.totalIssues > 0
                ? `${t("翻译审校")} (${qaReport.totalIssues})`
                : t("翻译审校")}
            </span>
          </button>

          <button
            type="button"
            className="tool-btn"
            onClick={() => setCleaningModalOpen(true)}
          >
            <Wand2 size={12.5} strokeWidth={1.9} />
            <span>{t("清洗工具")}</span>
          </button>

          <button
            type="button"
            className="tool-btn"
            onClick={() => setGroupByModalOpen(true)}
          >
            <BarChart3 size={12.5} strokeWidth={1.9} />
            <span>{t("分组统计")}</span>
          </button>

          <button
            type="button"
            className="tool-btn"
            onClick={() => setExportModalOpen(true)}
          >
            <Download size={12.5} strokeWidth={1.9} />
            <span>{t("多格式导出")}</span>
          </button>
        </div>
      </div>

      {/* Module 3: Godot Localization QA Dashboard */}
      {qaEnabled && qaReport && (
        <div className="csv-qa-bar" role="region" aria-label={t("翻译审校")}>
          <div className="csv-qa-group">
            {qaReport.langStats.map((stat) => (
              <span
                key={stat.key}
                className={`csv-qa-lang-pill ${stat.missing === 0 ? "is-complete" : "is-incomplete"}`}
                title={`${stat.header}: ${stat.filled}/${stat.total}`}
              >
                <span className="csv-qa-lang-name">{stat.header}</span>
                <span className="csv-qa-lang-pct">{stat.percent}%</span>
              </span>
            ))}
          </div>

          <div className="csv-qa-group">
            <label className="csv-qa-control">
              <span>{t("基准语种")}</span>
              <select
                className="csv-stats-select"
                aria-label={t("基准语种")}
                value={qaBaseLangKey}
                onChange={(e) => setQaBaseLangKey(e.target.value)}
              >
                {detectedL10n.langCols.map((col) => (
                  <option key={col.key} value={col.key}>
                    {col.header}
                  </option>
                ))}
              </select>
            </label>

            <label className="csv-qa-control">
              <span>{t("字数上限")}</span>
              <input
                type="number"
                min={0}
                max={999}
                className="csv-qa-maxlen-input"
                aria-label={t("字数上限")}
                value={qaMaxLength || ""}
                placeholder="0"
                onChange={(e) => setQaMaxLength(Math.max(0, Number(e.target.value) || 0))}
              />
            </label>

            <div className="csv-qa-filter-pills" role="group">
              {(
                [
                  ["all", t("全部行")],
                  ["missing", `${t("仅看漏翻")} (${qaReport.missingRowIds.size})`],
                  ["issues", `${t("仅看异常")} (${qaReport.issueRowIds.size})`],
                  ...(reverseRefs
                    ? ([
                        [
                          "unreferenced",
                          `${t("仅看未引用")} (${unreferencedRowIds.size})`,
                        ],
                      ] as Array<["unreferenced", string]>)
                    : []),
                ] as Array<["all" | "missing" | "issues" | "unreferenced", string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`csv-qa-filter-btn ${qaFilter === id ? "is-active" : ""}`}
                  onClick={() => setQaFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className={`tool-btn ${reverseRefs ? "is-active" : ""}`}
              disabled={scanningRefs}
              title={t("反向扫描工作区对话 JSON，找出未被引用的死键并支持回跳")}
              onClick={() => void handleScanReverseRefs()}
            >
              <Link2 size={12} strokeWidth={2} />
              <span>{scanningRefs ? t("扫描中…") : t("引用检查")}</span>
            </button>

            {qaReport.duplicateKeyCount > 0 && (
              <span className="csv-stat-chip is-danger">
                <AlertTriangle size={11} strokeWidth={2} />
                <span>
                  {t("重复 Key")} {qaReport.duplicateKeyCount}
                </span>
              </span>
            )}
            {qaReport.placeholderErrorCount > 0 && (
              <span className="csv-stat-chip is-danger">
                <AlertTriangle size={11} strokeWidth={2} />
                <span>
                  {t("占位符不一致")} {qaReport.placeholderErrorCount}
                </span>
              </span>
            )}
            {qaReport.bbcodeErrorCount > 0 && (
              <span className="csv-stat-chip is-danger">
                <AlertTriangle size={11} strokeWidth={2} />
                <span>
                  {t("BBCode 异常")} {qaReport.bbcodeErrorCount}
                </span>
              </span>
            )}
            {qaReport.lengthWarningCount > 0 && (
              <span className="csv-stat-chip is-warn">
                <span>
                  {t("超长译文")} {qaReport.lengthWarningCount}
                </span>
              </span>
            )}
          </div>
        </div>
      )}

      {table.keys.length > 0 && (
        <div className="csv-stats-bar" aria-label={t("列统计摘要")}>
          <span className="csv-stats-label">
            <BarChart3 size={12.5} strokeWidth={1.9} />
            <select
              className="csv-stats-select"
              aria-label={t("统计列")}
              value={activeColKey}
              onChange={(event) => setSelectedColKey(event.target.value)}
            >
              {table.keys.map((key, idx) => (
                <option key={key} value={key}>
                  {table.headers[idx]}
                </option>
              ))}
            </select>
          </span>
          <span className="csv-stat-chip">
            {displayedRows.length !== table.rows.length
              ? t("筛选 {shown} / {total} 行", {
                  shown: displayedRows.length,
                  total: table.rows.length,
                })
              : t("共 {total} 行", { total: table.rows.length })}
          </span>
          {(displayedRows.length !== table.rows.length ||
            hasActiveColumnFilter ||
            quickFilter.trim().length > 0 ||
            (qaEnabled && qaFilter !== "all")) && (
            <button
              type="button"
              className="csv-qa-filter-btn is-active"
              onClick={() => {
                setQuickFilter("");
                setQaFilter("all");
                setExactFilterCols(new Set());
                exactFilterSignaturesRef.current.clear();
                pendingExactFilterRef.current.clear();
                const api = gridRef.current?.api;
                if (api && !api.isDestroyed?.()) {
                  api.setFilterModel?.(null);
                  api.onFilterChanged?.();
                }
                setHasActiveColumnFilter(false);
              }}
            >
              {t("清除筛选")}
            </button>
          )}
          <span className="csv-stat-chip">
            {t("非空 {count}", { count: stats.nonEmpty })}
          </span>
          <span className="csv-stat-chip">
            {t("去重 {count}", { count: stats.uniqueCount })}
          </span>
          {stats.numericCount > 0 &&
            stats.sum !== undefined &&
            stats.avg !== undefined &&
            stats.min !== undefined &&
            stats.max !== undefined && (
              <>
                <span className="csv-stat-chip is-numeric">
                  {t("求和 {value}", { value: formatStatNumber(stats.sum) })}
                </span>
                <span className="csv-stat-chip is-numeric">
                  {t("均值 {value}", { value: formatStatNumber(stats.avg) })}
                </span>
                <span className="csv-stat-chip">
                  {t("范围 {min} ~ {max}", {
                    min: formatStatNumber(stats.min),
                    max: formatStatNumber(stats.max),
                  })}
                </span>
              </>
            )}

          {selectedStats && (
            <>
              <span className="csv-stat-chip is-selected">
                {t("已选 {count} 行", { count: selectedRows.length })}
              </span>
              {selectedStats.numericCount > 0 &&
                selectedStats.sum !== undefined &&
                selectedStats.avg !== undefined && (
                  <span className="csv-stat-chip is-selected">
                    {t("选中求和 {sum} · 均值 {avg}", {
                      sum: formatStatNumber(selectedStats.sum),
                      avg: formatStatNumber(selectedStats.avg),
                    })}
                  </span>
                )}
            </>
          )}

          <div className="csv-stats-actions">
            <button
              type="button"
              className={`csv-qa-filter-btn ${highlightDuplicates ? "is-active" : ""}`}
              onClick={() => setHighlightDuplicates((v) => !v)}
            >
              {t("高亮重复值")}
            </button>
            <button
              type="button"
              className={`csv-qa-filter-btn ${highlightEmpties ? "is-active" : ""}`}
              onClick={() => setHighlightEmpties((v) => !v)}
            >
              {t("高亮空值")}
            </button>
          </div>
        </div>
      )}

      <div className="csv-formula-bar" role="region" aria-label={t("单元格编辑栏")}>
        <span className="csv-formula-addr">
          {focusedCellRecord
            ? `#${focusedCellRecord.rowIdx + 1} · ${focusedCellRecord.colHeader}`
            : "fx"}
        </span>
        {activeXlsxFormula && (
          <button
            type="button"
            className="csv-xlsx-formula-pill"
            title={t("Excel 原始公式（只读查看，点击复制；修改值后保存将写入静态结果）")}
            onClick={() => {
              void navigator.clipboard
                ?.writeText(`=${activeXlsxFormula}`)
                .then(() => onNotify?.(t("已复制原始公式"), "success"))
                .catch(() => onNotify?.(t("剪贴板写入失败"), "warning"));
            }}
          >
            <span className="csv-xlsx-formula-tag">fx</span>
            <code>={activeXlsxFormula}</code>
          </button>
        )}
        {showFormulaTextarea ? (
          <textarea
            ref={formulaTextareaRef}
            className="csv-formula-textarea"
            rows={3}
            disabled={!focusedCellRecord}
            value={formulaDraft}
            placeholder={t("点击任意单元格在此快速编辑（Enter 提交）")}
            onChange={(e) => {
              const nextVal = e.target.value;
              if (!formulaExpanded && formulaDraft.includes("\n") && !nextVal.includes("\n")) {
                pendingFormulaFocusRef.current = true;
              }
              setFormulaDraft(nextVal);
              if (focusedCellRecord) {
                const target = formulaEditTargetRef.current;
                formulaEditTargetRef.current = target
                  ? { ...target, draft: nextVal }
                  : {
                      rowId: focusedCellRecord.rowId,
                      colKey: focusedCellRecord.colKey,
                      originalValue: focusedCellRecord.value,
                      draft: nextVal,
                    };
              }
            }}
            onBlur={() => {
              if (pendingFormulaFocusRef.current) return;
              commitFormulaBarValue();
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                commitFormulaBarValue();
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                formulaEditTargetRef.current = null;
                setFormulaDraft(focusedCellRecord?.value ?? "");
              }
            }}
          />
        ) : (
          <input
            ref={formulaInputRef}
            type="text"
            className="csv-formula-input"
            disabled={!focusedCellRecord}
            value={formulaDraft}
            placeholder={t("点击任意单元格在此快速编辑（Enter 提交）")}
            onPaste={(e) => {
              const pasted = e.clipboardData?.getData("text/plain") ?? "";
              if (!/[\r\n]/.test(pasted)) return;
              e.preventDefault();
              const input = e.currentTarget;
              const start = input.selectionStart ?? formulaDraft.length;
              const end = input.selectionEnd ?? formulaDraft.length;
              const normalized = pasted.replace(/\r\n?/g, "\n");
              const nextVal = formulaDraft.slice(0, start) + normalized + formulaDraft.slice(end);
              pendingFormulaFocusRef.current = true;
              setFormulaDraft(nextVal);
              if (focusedCellRecord) {
                const target = formulaEditTargetRef.current;
                formulaEditTargetRef.current = target
                  ? { ...target, draft: nextVal }
                  : {
                      rowId: focusedCellRecord.rowId,
                      colKey: focusedCellRecord.colKey,
                      originalValue: focusedCellRecord.value,
                      draft: nextVal,
                    };
              }
            }}
            onChange={(e) => {
              const nextVal = e.target.value;
              if (nextVal.includes("\n")) {
                pendingFormulaFocusRef.current = true;
              }
              setFormulaDraft(nextVal);
              if (focusedCellRecord) {
                const target = formulaEditTargetRef.current;
                formulaEditTargetRef.current = target
                  ? { ...target, draft: nextVal }
                  : {
                      rowId: focusedCellRecord.rowId,
                      colKey: focusedCellRecord.colKey,
                      originalValue: focusedCellRecord.value,
                      draft: nextVal,
                    };
              }
            }}
            onBlur={() => {
              if (pendingFormulaFocusRef.current) return;
              commitFormulaBarValue();
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === "Enter") {
                e.preventDefault();
                commitFormulaBarValue();
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                formulaEditTargetRef.current = null;
                setFormulaDraft(focusedCellRecord?.value ?? "");
              }
            }}
          />
        )}
        <button
          type="button"
          className={`icon-btn icon-btn-sm ${formulaExpanded ? "is-active" : ""}`}
          title={t("展开多行编辑")}
          aria-label={t("展开多行编辑")}
          onMouseDown={(e) => {
            // Prevent the formula input/textarea from blurring & prematurely committing when toggling expand
            e.preventDefault();
          }}
          onClick={() => {
            const nextExpanded = !formulaExpanded;
            const willRemountInput = (nextExpanded || formulaDraft.includes("\n")) !== showFormulaTextarea;
            if (willRemountInput) {
              pendingFormulaFocusRef.current = true;
            }
            setFormulaExpanded(nextExpanded);
          }}
        >
          <Maximize2 size={12} strokeWidth={1.9} />
        </button>
      </div>

      <div className="csv-stage" onContextMenu={handleGridContextMenu}>
        <AgGridReact<CsvGridRow>
          ref={gridRef}
          theme={theme}
          modules={[AllCommunityModule]}
          rowData={filteredTableRows}
          columnDefs={columns}
          quickFilterText={quickFilter}
          getRowId={(params) => params.data.__rowId}
          rowSelection={{ mode: "multiRow" }}
          stopEditingWhenCellsLoseFocus={true}
          suppressMovableColumns={true}
          defaultColDef={{ editable: true, sortable: true, resizable: true }}
          enableBrowserTooltips={true}
          onSelectionChanged={() => {
            setSelectedRows(getVisibleSelectedRows());
          }}
          onColumnResized={(event) => {
            if (!event.finished || !event.column || event.source !== "uiColumnResized") return;
            const colId = event.column.getColId();
            const colIdx = table.keys.indexOf(colId);
            if (colIdx < 0) return;
            const width = Math.round(event.column.getActualWidth());
            if (width < 48) return;
            const headerKey = `h:${table.headers[colIdx] ?? colId}`;
            setSavedColWidths((prev) => {
              const next = { ...prev, [headerKey]: width, [colId]: width };
              saveCsvColumnWidths(widthStorageKey, next);
              return next;
            });
          }}
          onCellClicked={(event) => {
            const colId = event.column?.getColId();
            if (colId && table.keys.includes(colId)) {
              setSelectedColKey(colId);
              if (event.data) {
                setFocusedCell({
                  rowIndex: event.rowIndex ?? 0,
                  rowId: event.data.__rowId,
                  colKey: colId,
                });
              }
            }
          }}
          onCellFocused={(event) => {
            const colId =
              typeof event.column === "string" ? event.column : event.column?.getColId();
            if (!colId || !table.keys.includes(colId)) return;
            setSelectedColKey(colId);
            if (typeof event.rowIndex === "number" && event.rowIndex >= 0) {
              const rowNode = event.api.getDisplayedRowAtIndex(event.rowIndex);
              if (rowNode?.data) {
                setFocusedCell({
                  rowIndex: event.rowIndex,
                  rowId: rowNode.data.__rowId,
                  colKey: colId,
                });
              }
            }
          }}
          onCellEditingStarted={(event) => {
            const colId = event.column?.getColId();
            if (!colId || !table.keys.includes(colId) || !event.data) return;
            const rawVal = event.data[colId] ?? "";
            if (rawVal.includes("\n") || rawVal.includes("\r")) {
              event.api.stopEditing(true);
              const colIdx = table.keys.indexOf(colId);
              const rowIdx = table.rows.findIndex((r) => r.__rowId === event.data!.__rowId);
              setCellEditorTarget({
                rowId: event.data.__rowId,
                rowNumber: (rowIdx >= 0 ? rowIdx : event.rowIndex ?? 0) + 1,
                colKey: colId,
                colHeader: table.headers[colIdx] ?? colId,
                value: rawVal,
              });
            }
          }}
          onCellDoubleClicked={(event) => {
            const colId = event.column?.getColId();
            if (!colId || !table.keys.includes(colId) || !event.data) return;
            const rawVal = event.data[colId] ?? "";
            if (rawVal.includes("\n") || rawVal.includes("\r") || rawVal.length > 80) {
              event.api.stopEditing(true);
              const colIdx = table.keys.indexOf(colId);
              const rowIdx = table.rows.findIndex((r) => r.__rowId === event.data!.__rowId);
              setCellEditorTarget({
                rowId: event.data.__rowId,
                rowNumber: (rowIdx >= 0 ? rowIdx : event.rowIndex ?? 0) + 1,
                colKey: colId,
                colHeader: table.headers[colIdx] ?? colId,
                value: rawVal,
              });
            }
          }}
          onFilterChanged={() => {
            syncDisplayedRows();
            if (pendingGridRemapRef.current !== null) return;
            const liveApi = gridRef.current?.api;
            if (!liveApi || liveApi.isDestroyed?.()) return;
            const model = (liveApi.getFilterModel?.() ?? {}) as Record<
              string,
              unknown
            >;
            setExactFilterCols((prev) => {
              if (prev.size === 0) return prev;
              let changed = false;
              const next = new Set<string>();
              for (const k of prev) {
                if (pendingExactFilterRef.current.has(k)) {
                  next.add(k);
                  continue;
                }
                const currentColModel = model[k];
                const expectedSig = exactFilterSignaturesRef.current.get(k);
                if (
                  currentColModel &&
                  expectedSig !== undefined &&
                  serializeFilterModel(currentColModel) === expectedSig
                ) {
                  next.add(k);
                } else {
                  exactFilterSignaturesRef.current.delete(k);
                  changed = true;
                }
              }
              return changed ? next : prev;
            });
          }}
          onSortChanged={syncDisplayedRows}
          onModelUpdated={syncDisplayedRows}
          onCellValueChanged={(event) => {
            if (!event.data) return;
            const changedId = event.data.__rowId;
            const colId = event.column?.getColId() ?? event.colDef?.field;
            const afterVal = event.newValue == null ? "" : String(event.newValue);
            const rowIdx = table.rows.findIndex((r) => r.__rowId === changedId);
            const beforeVal =
              (colId && rowIdx >= 0 ? table.rows[rowIdx]?.[colId] : undefined) ??
              (event.oldValue == null ? "" : String(event.oldValue));
            if (beforeVal === afterVal) return;
            if (colId && event.data[colId] == null) {
              event.data[colId] = afterVal;
            }
            const nextRows = table.rows.map((r) => {
              if (r.__rowId !== changedId) return r;
              if (colId) return { ...r, [colId]: afterVal };
              const sanitized: CsvGridRow = { __rowId: r.__rowId };
              for (const k of table.keys) {
                const raw = event.data![k];
                sanitized[k] = raw == null ? "" : String(raw);
              }
              return sanitized;
            });
            const patches: CsvCellPatch[] | undefined = colId
              ? [{ rowId: changedId, colKey: colId, before: beforeVal, after: afterVal }]
              : undefined;
            commitTableMutation({ ...table, rows: nextRows }, true, patches);
            syncDisplayedRows();
          }}
        />
      </div>

      {xlsxSheets && xlsxSheets.length > 0 && onSelectXlsxSheet && (
        <div className="csv-sheet-tabs" role="tablist" aria-label={t("Excel 工作表")}>
          <span className="csv-sheet-tabs-icon">
            <FileSpreadsheet size={13} strokeWidth={1.9} />
          </span>
          {xlsxSheets.map((sheetName) =>
            renamingSheet === sheetName ? (
              <input
                key={sheetName}
                type="text"
                autoFocus
                className="csv-sheet-rename-input"
                aria-label={t("输入新工作表名称")}
                value={renameSheetDraft}
                onChange={(e) => setRenameSheetDraft(e.target.value)}
                onBlur={() => {
                  if (committedSheetRenameRef.current) {
                    committedSheetRenameRef.current = false;
                    return;
                  }
                  committedSheetRenameRef.current = true;
                  const trimmed = renameSheetDraft.trim();
                  const cleanTitle = sanitizeWorksheetTitle(trimmed);
                  const hasConflict = Boolean(
                    xlsxSheets?.some(
                      (s) => s !== sheetName && s.toLowerCase() === cleanTitle.toLowerCase(),
                    ),
                  );
                  if (cleanTitle && cleanTitle !== sheetName) {
                    if (sheetName === activeXlsxSheet && !hasConflict) {
                      pendingRenamedSheetRef.current = {
                        oldKey: widthStorageKey,
                        newName: cleanTitle,
                      };
                    }
                    onRenameXlsxSheet?.(sheetName, trimmed);
                  }
                  setRenamingSheet(null);
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Enter") {
                    e.preventDefault();
                    committedSheetRenameRef.current = true;
                    const trimmed = renameSheetDraft.trim();
                    const cleanTitle = sanitizeWorksheetTitle(trimmed);
                    const hasConflict = Boolean(
                      xlsxSheets?.some(
                        (s) => s !== sheetName && s.toLowerCase() === cleanTitle.toLowerCase(),
                      ),
                    );
                    if (cleanTitle && cleanTitle !== sheetName) {
                      if (sheetName === activeXlsxSheet && !hasConflict) {
                        pendingRenamedSheetRef.current = {
                          oldKey: widthStorageKey,
                          newName: cleanTitle,
                        };
                      }
                      onRenameXlsxSheet?.(sheetName, trimmed);
                    }
                    setRenamingSheet(null);
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    committedSheetRenameRef.current = true;
                    setRenamingSheet(null);
                  }
                }}
              />
            ) : (
              <button
                key={sheetName}
                type="button"
                role="tab"
                aria-selected={sheetName === activeXlsxSheet}
                className={`csv-sheet-tab ${sheetName === activeXlsxSheet ? "is-active" : ""}`}
                title={onRenameXlsxSheet ? `${sheetName} (${t("重命名工作表")})` : sheetName}
                onClick={() => {
                  pendingRenamedSheetRef.current = null;
                  flushPendingEdits();
                  onSelectXlsxSheet(sheetName);
                }}
                onDoubleClick={() => {
                  if (!onRenameXlsxSheet) return;
                  flushPendingEdits();
                  setRenamingSheet(sheetName);
                  setRenameSheetDraft(sheetName);
                }}
              >
                {sheetName}
              </button>
            ),
          )}

          <div className="csv-sheet-actions">
            {xlsxWorkbookSheets && xlsxWorkbookSheets.length >= 2 && (
              <button
                type="button"
                className="csv-sheet-diff-btn"
                title={t("对比本工作簿内任意两张工作表的行列差异")}
                onClick={() => {
                  flushPendingEdits();
                  setSheetDiffModalOpen(true);
                }}
              >
                <GitCompareArrows size={12} strokeWidth={2} />
                <span>{t("跨表对比")}</span>
              </button>
            )}
            {onAddXlsxSheet && (
              <button
                type="button"
                className="csv-sheet-icon-btn"
                title={t("新建工作表")}
                aria-label={t("新建工作表")}
                onClick={() => {
                  flushPendingEdits();
                  onAddXlsxSheet();
                }}
              >
                <Plus size={12.5} strokeWidth={2.1} />
              </button>
            )}
            {onDuplicateXlsxSheet && activeXlsxSheet && (
              <button
                type="button"
                className="csv-sheet-icon-btn"
                title={t("复制工作表")}
                aria-label={t("复制工作表")}
                onClick={() => {
                  flushPendingEdits();
                  onDuplicateXlsxSheet(activeXlsxSheet);
                }}
              >
                <Copy size={11.5} strokeWidth={2} />
              </button>
            )}
            {onDeleteXlsxSheet && activeXlsxSheet && (
              <button
                type="button"
                className="csv-sheet-icon-btn is-danger"
                title={xlsxSheets.length <= 1 ? t("至少保留一个工作表") : t("删除工作表")}
                aria-label={t("删除工作表")}
                disabled={xlsxSheets.length <= 1}
                onClick={() => {
                  flushPendingEdits();
                  onDeleteXlsxSheet(activeXlsxSheet);
                }}
              >
                <Trash2 size={11.5} strokeWidth={2} />
              </button>
            )}
          </div>
        </div>
      )}

      {refPopover && (
        <Modal onClose={() => setRefPopover(null)}>
          <div className="dialog-card csv-ref-popover" role="dialog" aria-modal="true" aria-label={t("反向引用详情")}>
            <div className="csv-modal-header">
              <div className="csv-modal-title">
                <Link2 size={15} strokeWidth={2} />
                <h2>{refPopover.code}</h2>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label={t("关闭")}
                onClick={() => setRefPopover(null)}
              >
                <X size={14} strokeWidth={2} />
              </button>
            </div>
            <div className="csv-ref-list">
              {refPopover.refs.map((item, idx) => (
                <button
                  key={`${item.filePath}-${item.nodeId ?? ""}-${item.field}-${idx}`}
                  type="button"
                  className="csv-ref-item"
                  onClick={() => {
                    onJumpToJsonRef?.(item.filePath, refPopover.code);
                    setRefPopover(null);
                  }}
                >
                  <span className="csv-ref-file">{item.fileName}</span>
                  <span className="csv-ref-meta">
                    {item.nodeId ? `#${item.nodeId} · ` : ""}
                    {item.field}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </Modal>
      )}

      {gridContextMenu && (
        <div
          className="csv-context-menu"
          role="menu"
          style={{ left: gridContextMenu.x, top: gridContextMenu.y }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="csv-ctx-header">
            {gridContextMenu.rowIndex !== undefined
              ? `${gridContextMenu.colHeader} · #${gridContextMenu.rowIndex + 1}`
              : gridContextMenu.colHeader}
          </div>
          {gridContextMenu.rowId && gridContextMenu.rowIndex !== undefined && (
            <>
              <button
                type="button"
                className="csv-ctx-item"
                role="menuitem"
                onClick={() => {
                  const row = table.rows[gridContextMenu.rowIndex!];
                  if (row) {
                    setCellEditorTarget({
                      rowId: row.__rowId,
                      rowNumber: gridContextMenu.rowIndex! + 1,
                      colKey: gridContextMenu.colKey,
                      colHeader: gridContextMenu.colHeader,
                      value: row[gridContextMenu.colKey] ?? "",
                    });
                  }
                  setGridContextMenu(null);
                }}
              >
                <span>{t("多行编辑此单元格")}</span>
              </button>
              <button
                type="button"
                className="csv-ctx-item"
                role="menuitem"
                disabled={
                  displayedRows.findIndex((r) => r.__rowId === gridContextMenu.rowId) <= 0
                }
                onClick={() => {
                  handleFillDown(gridContextMenu.rowId, gridContextMenu.colKey);
                  setGridContextMenu(null);
                }}
              >
                <span>{t("向下填充")}</span>
                <kbd className="csv-ctx-kbd">Ctrl+D</kbd>
              </button>
              <button
                type="button"
                className="csv-ctx-item"
                role="menuitem"
                onClick={() => {
                  commitTableMutation(insertCsvRowAt(table, gridContextMenu.rowIndex!, "above"));
                  onNotify?.(t("已插入空白行"), "success");
                  setGridContextMenu(null);
                }}
              >
                <span>{t("上方插行")}</span>
              </button>
              <button
                type="button"
                className="csv-ctx-item"
                role="menuitem"
                onClick={() => {
                  commitTableMutation(insertCsvRowAt(table, gridContextMenu.rowIndex!, "below"));
                  onNotify?.(t("已插入空白行"), "success");
                  setGridContextMenu(null);
                }}
              >
                <span>{t("下方插行")}</span>
              </button>
              <button
                type="button"
                className="csv-ctx-item"
                role="menuitem"
                onClick={() => {
                  commitTableMutation(cloneCsvRowAt(table, gridContextMenu.rowIndex!));
                  onNotify?.(t("已克隆行"), "success");
                  setGridContextMenu(null);
                }}
              >
                <span>{t("克隆此行")}</span>
              </button>
              <button
                type="button"
                className="csv-ctx-item is-danger"
                role="menuitem"
                onClick={() => {
                  const delId = gridContextMenu.rowId;
                  commitTableMutation({
                    ...table,
                    rows: table.rows.filter((r) => r.__rowId !== delId),
                  });
                  onNotify?.(t("已删除 {count} 行", { count: 1 }), "success");
                  setGridContextMenu(null);
                }}
              >
                <span>{t("删除此行")}</span>
              </button>
              <div className="csv-ctx-sep" />
            </>
          )}
          <button
            type="button"
            className="csv-ctx-item is-accent"
            role="menuitem"
            onClick={() => {
              void handleCopyColumnSqlIn(gridContextMenu.colKey);
              setGridContextMenu(null);
            }}
          >
            <span>{t("复制此列为 SQL IN (...)")}</span>
          </button>
          <button
            type="button"
            className="csv-ctx-item"
            role="menuitem"
            onClick={() => {
              void handleCopyColumnValues(gridContextMenu.colKey);
              setGridContextMenu(null);
            }}
          >
            <span>{t("复制此列全部值")}</span>
          </button>
          <div className="csv-ctx-sep" />
          <button
            type="button"
            className="csv-ctx-item"
            role="menuitem"
            onClick={() => {
              const api = gridRef.current?.api;
              if (api && !api.isDestroyed?.()) {
                api.applyColumnState?.({
                  state: [{ colId: gridContextMenu.colKey, sort: "asc" }],
                  defaultState: { sort: null },
                });
              }
              setGridContextMenu(null);
            }}
          >
            <span>{t("升序排列此列")}</span>
          </button>
          <button
            type="button"
            className="csv-ctx-item"
            role="menuitem"
            onClick={() => {
              const api = gridRef.current?.api;
              if (api && !api.isDestroyed?.()) {
                api.applyColumnState?.({
                  state: [{ colId: gridContextMenu.colKey, sort: "desc" }],
                  defaultState: { sort: null },
                });
              }
              setGridContextMenu(null);
            }}
          >
            <span>{t("降序排列此列")}</span>
          </button>
          <button
            type="button"
            className="csv-ctx-item"
            role="menuitem"
            onClick={() => {
              const res = deduplicateCsvByColumn(table, gridContextMenu.colKey);
              if (res.removedCount > 0) {
                commitTableMutation(res.table);
                onNotify?.(
                  t("已按列「{col}」去除 {count} 条重复行", {
                    col: gridContextMenu.colHeader,
                    count: res.removedCount,
                  }),
                  "success",
                );
              } else {
                onNotify?.(t("当前列没有重复值"), "info");
              }
              setGridContextMenu(null);
            }}
          >
            <span>{t("按此列去重")}</span>
          </button>
          <button
            type="button"
            className="csv-ctx-item"
            role="menuitem"
            onClick={() => {
              setSelectedColKey(gridContextMenu.colKey);
              setHighlightDuplicates((v) => !v);
              setGridContextMenu(null);
            }}
          >
            <span>{t("高亮重复值")}</span>
          </button>
          <button
            type="button"
            className="csv-ctx-item"
            role="menuitem"
            onClick={() => {
              const visiblePos = visibleColKeys.indexOf(gridContextMenu.colKey);
              if (visiblePos >= 0) {
                setFreezeCount(Math.min(visiblePos + 1, 6));
              }
              setGridContextMenu(null);
            }}
          >
            <span>{t("冻结至此列")}</span>
          </button>
          <button
            type="button"
            className="csv-ctx-item"
            role="menuitem"
            disabled={visibleColKeys.length <= 1}
            onClick={() => {
              setHiddenColKeys((prev) => {
                const normalized = enforceAtLeastOneVisibleColumn(prev, table.keys);
                if (table.keys.length - normalized.size <= 1) return normalized;
                const next = new Set(normalized);
                next.add(gridContextMenu.colKey);
                return next;
              });
              setGridContextMenu(null);
            }}
          >
            <span>{t("隐藏此列")}</span>
          </button>
          {Object.keys(savedColWidths).length > 0 && (
            <>
              <div className="csv-ctx-sep" />
              <button
                type="button"
                className="csv-ctx-item"
                role="menuitem"
                onClick={() => {
                  clearCsvColumnWidths(widthStorageKey);
                  setSavedColWidths({});
                  onNotify?.(t("已重置自定义列宽"), "info");
                  setGridContextMenu(null);
                }}
              >
                <span>{t("重置自定义列宽")}</span>
              </button>
            </>
          )}
        </div>
      )}

      {columnsModalOpen && (
        <CsvColumnsModal
          table={table}
          hasHeader={hasHeader}
          hiddenColKeys={effectiveHiddenColKeys}
          freezeCount={freezeCount}
          onChangeTable={(next) => commitTableMutation(next)}
          onToggleHiddenCol={(colKey) =>
            setHiddenColKeys((prev) => {
              const next = new Set(enforceAtLeastOneVisibleColumn(prev, table.keys));
              if (next.has(colKey)) next.delete(colKey);
              else if (table.keys.length - next.size > 1) next.add(colKey);
              return next;
            })
          }
          onChangeFreezeCount={setFreezeCount}
          onClose={() => setColumnsModalOpen(false)}
          t={t}
        />
      )}

      {cellEditorTarget && (
        <CsvCellEditorModal
          rowNumber={cellEditorTarget.rowNumber}
          colHeader={cellEditorTarget.colHeader}
          initialValue={cellEditorTarget.value}
          showBbcodePreview={qaEnabled}
          onSave={(nextVal) => {
            const beforeVal = cellEditorTarget.value;
            if (beforeVal === nextVal) return;
            const nextRows = table.rows.map((row) =>
              row.__rowId === cellEditorTarget.rowId
                ? { ...row, [cellEditorTarget.colKey]: nextVal }
                : row,
            );
            const patches: CsvCellPatch[] | undefined =
              beforeVal !== nextVal
                ? [
                    {
                      rowId: cellEditorTarget.rowId,
                      colKey: cellEditorTarget.colKey,
                      before: beforeVal,
                      after: nextVal,
                    },
                  ]
                : undefined;
            commitTableMutation({ ...table, rows: nextRows }, true, patches);
          }}
          onClose={() => setCellEditorTarget(null)}
          t={t}
        />
      )}

      {groupByModalOpen && (
        <CsvGroupByModal
          table={table}
          rows={displayedRows}
          initialGroupColKey={activeColKey}
          onFilterByValue={(colKey, val, isEmpty) => {
            const rawApi = gridRef.current?.api;
            const api = rawApi && !rawApi.isDestroyed?.() ? rawApi : undefined;
            setHiddenColKeys((prev) => {
              if (!prev.has(colKey)) return prev;
              const next = new Set(prev);
              next.delete(colKey);
              return next;
            });
            api?.setColumnsVisible?.([colKey], true);
            if (api && typeof api.setColumnFilterModel === "function") {
              const targetModel = isEmpty
                ? {
                    filterType: "text",
                    operator: "OR",
                    conditions: [
                      { filterType: "text", type: "blank" },
                      { filterType: "text", type: "equals", filter: "NULL" },
                      { filterType: "text", type: "equals", filter: "\\N" },
                    ],
                  }
                : { filterType: "text", type: "equals", filter: val };
              exactFilterSignaturesRef.current.set(colKey, serializeFilterModel(targetModel));
              const token = (exactFilterSeqRef.current += 1);
              pendingExactFilterRef.current.set(colKey, token);
              setExactFilterCols((prev) => {
                if (prev.has(colKey)) return prev;
                const next = new Set(prev);
                next.add(colKey);
                return next;
              });
              void api
                .setColumnFilterModel(colKey, targetModel)
                .then(() => {
                  if (api.isDestroyed?.()) return;
                  if (pendingExactFilterRef.current.get(colKey) === token) {
                    const appliedModel = (
                      api.getFilterModel?.() as Record<string, unknown> | undefined
                    )?.[colKey];
                    if (appliedModel) {
                      exactFilterSignaturesRef.current.set(
                        colKey,
                        serializeFilterModel(appliedModel),
                      );
                    }
                    pendingExactFilterRef.current.delete(colKey);
                  }
                  api.onFilterChanged();
                  requestAnimationFrame(() => {
                    if (!api.isDestroyed?.()) {
                      api.onFilterChanged();
                    }
                  });
                })
                .catch(() => {
                  if (pendingExactFilterRef.current.get(colKey) === token) {
                    pendingExactFilterRef.current.delete(colKey);
                  }
                });
            } else if (!isEmpty) {
              setQuickFilter(val);
            }
            onNotify?.(
              t("已按「{value}」筛选表格", { value: isEmpty ? "∅ (NULL / Empty)" : val }),
              "info",
            );
          }}
          onNotify={onNotify}
          onClose={() => setGroupByModalOpen(false)}
          t={t}
        />
      )}

      {sheetDiffModalOpen && xlsxWorkbookSheets && xlsxWorkbookSheets.length >= 2 && (
        <XlsxSheetDiffModal
          sheets={xlsxWorkbookSheets}
          activeSheetName={activeXlsxSheet}
          hasHeader={hasHeader}
          locale={locale}
          onClose={() => setSheetDiffModalOpen(false)}
          t={t}
        />
      )}

      {cleaningModalOpen && (
        <CsvCleaningModal
          table={table}
          displayedRows={displayedRows}
          initialColKey={activeColKey}
          onApplyTable={(next, msg) => {
            commitTableMutation(next);
            onNotify?.(msg, "success");
          }}
          onNotify={onNotify}
          onClose={() => setCleaningModalOpen(false)}
          t={t}
        />
      )}

      {exportModalOpen && (
        <CsvExportModal
          table={table}
          displayedRows={displayedRows}
          visibleColKeys={visibleColKeys}
          hasHeader={hasHeader}
          fileName={fileName}
          onNotify={onNotify}
          onClose={() => setExportModalOpen(false)}
          t={t}
        />
      )}
    </div>
  );
}
