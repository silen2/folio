import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { AgGridReact } from "ag-grid-react";
import {
  AllCommunityModule,
  colorSchemeDark,
  colorSchemeLight,
  colorSchemeLightWarm,
  themeQuartz,
  type ColDef,
  type ICellRendererParams,
} from "ag-grid-community";
import {
  AlertTriangle,
  BarChart3,
  Columns3,
  Copy,
  CopyPlus,
  Download,
  Languages,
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
  ResolvedTheme,
} from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { computeCsvColumnStats, formatStatNumber } from "../../lib/csv";
import {
  analyzeLocalizationCsv,
  applyClipboardMatrixToTable,
  cloneCsvRowAt,
  cloneCsvTable,
  detectGodotLocalizationCsv,
  findDuplicateColumnValues,
  insertCsvRowAt,
  isMostlyNumericColumn,
  isSqlNullCell,
  parseExcelClipboardMatrix,
  serializeRowsToTsv,
  type LocalizationCellIssue,
} from "../../lib/csvWorkbench";
import {
  CsvCellEditorModal,
  CsvCleaningModal,
  CsvColumnsModal,
  CsvExportModal,
} from "./CsvWorkbenchOverlays";

export interface CsvEditorProps {
  table: CsvTable;
  fileName?: string;
  fileEncoding?: FileEncoding;
  delimiterOverride?: string;
  resolvedTheme: ResolvedTheme;
  fontFamily: string;
  fontSize: number;
  hasHeader: boolean;
  searchHighlightCell?: { rowId: string; key: string };
  gridRef: RefObject<AgGridReact<CsvGridRow>>;
  onRowsChange: (rows: CsvGridRow[]) => void;
  onChangeTable?: (nextTable: CsvTable) => void;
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

function buildGridTheme(resolvedTheme: ResolvedTheme, fontFamily: string, fontSize: number) {
  const fontStack = `${fontFamily}, "JetBrains Mono", Consolas, monospace`;
  const rowHeight = Math.round(Math.max(28, fontSize * 2.55));
  const headerHeight = Math.round(Math.max(32, fontSize * 2.7));

  if (resolvedTheme === "dark") {
    return themeQuartz.withPart(colorSchemeDark).withParams({
      fontFamily: fontStack,
      fontSize,
      headerFontSize: Math.max(11, Math.round(fontSize * 0.92)),
      rowHeight,
      headerHeight,
      backgroundColor: "#14171c",
      foregroundColor: "#eef0f4",
      headerBackgroundColor: "#101318",
      headerTextColor: "#c5cbd6",
      borderColor: "rgba(255, 255, 255, 0.075)",
      oddRowBackgroundColor: "#171b21",
      rowHoverColor: "rgba(96, 165, 250, 0.09)",
      selectedRowBackgroundColor: "rgba(96, 165, 250, 0.16)",
      accentColor: "#60a5fa",
      browserColorScheme: "dark",
      wrapperBorderRadius: 0,
    });
  }

  if (resolvedTheme === "paper") {
    return themeQuartz.withPart(colorSchemeLightWarm).withParams({
      fontFamily: fontStack,
      fontSize,
      headerFontSize: Math.max(11, Math.round(fontSize * 0.92)),
      rowHeight,
      headerHeight,
      backgroundColor: "#faf7f1",
      foregroundColor: "#241f19",
      headerBackgroundColor: "#f4efe5",
      headerTextColor: "#4a4238",
      borderColor: "rgba(66, 51, 32, 0.09)",
      oddRowBackgroundColor: "#f6f2e9",
      rowHoverColor: "rgba(42, 91, 140, 0.06)",
      selectedRowBackgroundColor: "rgba(42, 91, 140, 0.11)",
      accentColor: "#2a5b8c",
      browserColorScheme: "light",
      wrapperBorderRadius: 0,
    });
  }

  return themeQuartz.withPart(colorSchemeLight).withParams({
    fontFamily: fontStack,
    fontSize,
    headerFontSize: Math.max(11, Math.round(fontSize * 0.92)),
    rowHeight,
    headerHeight,
    backgroundColor: "#ffffff",
    foregroundColor: "#14171f",
    headerBackgroundColor: "#f7f8fb",
    headerTextColor: "#3f4654",
    borderColor: "rgba(15, 23, 42, 0.075)",
    oddRowBackgroundColor: "#fafbfd",
    rowHoverColor: "rgba(37, 99, 235, 0.05)",
    selectedRowBackgroundColor: "rgba(37, 99, 235, 0.095)",
    accentColor: "#2563eb",
    browserColorScheme: "light",
    wrapperBorderRadius: 0,
  });
}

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

export function CsvEditor({
  table,
  fileName,
  delimiterOverride,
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

  // Module 2: Grid editing state (columns visibility, freeze, wrap, undo/redo, cell modal)
  const [hiddenColKeys, setHiddenColKeys] = useState<Set<string>>(() => new Set());
  const [freezeCount, setFreezeCount] = useState(0);
  const [wrapCells, setWrapCells] = useState(false);
  const [columnsModalOpen, setColumnsModalOpen] = useState(false);
  const [cleaningModalOpen, setCleaningModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [cellEditorTarget, setCellEditorTarget] = useState<{
    rowId: string;
    rowNumber: number;
    colKey: string;
    colHeader: string;
    value: string;
  } | null>(null);

  const undoStackRef = useRef<CsvTable[]>([]);
  const redoStackRef = useRef<CsvTable[]>([]);
  const [historyVersion, setHistoryVersion] = useState(0);

  // Module 3: Godot Localization QA mode
  const detectedL10n = useMemo(() => detectGodotLocalizationCsv(table), [table]);
  const [qaEnabled, setQaEnabled] = useState<boolean>(false);
  const [qaFilter, setQaFilter] = useState<"all" | "missing" | "issues">("all");
  const [qaBaseLangKey, setQaBaseLangKey] = useState<string>(
    () => detectedL10n.langCols[0]?.key ?? table.keys[1] ?? table.keys[0] ?? "column_0",
  );
  const [qaMaxLength, setQaMaxLength] = useState<number>(0);

  // Module 4: Column highlight modes
  const [highlightDuplicates, setHighlightDuplicates] = useState(false);
  const [highlightEmpties, setHighlightEmpties] = useState(false);

  // Reset per-file ephemeral UI state when file switches
  useEffect(() => {
    undoStackRef.current = [];
    redoStackRef.current = [];
    setHistoryVersion((v) => v + 1);
    setHiddenColKeys(new Set());
    setQaFilter("all");
    setFocusedCell(null);
  }, [fileName]);

  useEffect(() => {
    setSelectedColKey((prev) => (table.keys.includes(prev) ? prev : table.keys[0] ?? "column_0"));
    if (
      detectedL10n.langCols.length > 0 &&
      !detectedL10n.langCols.some((c) => c.key === qaBaseLangKey)
    ) {
      setQaBaseLangKey(detectedL10n.langCols[0].key);
    }
  }, [detectedL10n.langCols, qaBaseLangKey, table.keys]);

  const commitTableMutation = useCallback(
    (nextTable: CsvTable, recordHistory = true) => {
      if (recordHistory) {
        undoStackRef.current = [...undoStackRef.current.slice(-39), cloneCsvTable(table)];
        redoStackRef.current = [];
        setHistoryVersion((v) => v + 1);
      }
      if (onChangeTable) {
        onChangeTable(nextTable);
      } else {
        onRowsChange(nextTable.rows);
      }
    },
    [onChangeTable, onRowsChange, table],
  );

  const handleUndo = useCallback(() => {
    if (undoStackRef.current.length === 0) return;
    const prev = undoStackRef.current.pop()!;
    redoStackRef.current.push(cloneCsvTable(table));
    setHistoryVersion((v) => v + 1);
    if (onChangeTable) {
      onChangeTable(prev);
    } else {
      onRowsChange(prev.rows);
    }
  }, [onChangeTable, onRowsChange, table]);

  const handleRedo = useCallback(() => {
    if (redoStackRef.current.length === 0) return;
    const next = redoStackRef.current.pop()!;
    undoStackRef.current.push(cloneCsvTable(table));
    setHistoryVersion((v) => v + 1);
    if (onChangeTable) {
      onChangeTable(next);
    } else {
      onRowsChange(next.rows);
    }
  }, [onChangeTable, onRowsChange, table]);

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

  const filteredTableRows = useMemo(() => {
    if (!qaEnabled || !qaReport || qaFilter === "all") return table.rows;
    const targetIds = qaFilter === "missing" ? qaReport.missingRowIds : qaReport.issueRowIds;
    return table.rows.filter((row) => targetIds.has(row.__rowId));
  }, [qaEnabled, qaFilter, qaReport, table.rows]);

  useEffect(() => {
    setDisplayedRows(filteredTableRows);
  }, [filteredTableRows]);

  const activeColIndex = Math.max(0, table.keys.indexOf(selectedColKey));
  const activeColKey = table.keys[activeColIndex] ?? "column_0";
  const activeColHeader = table.headers[activeColIndex] ?? "";

  const stats = useMemo(
    () => computeCsvColumnStats(displayedRows, activeColKey, activeColHeader),
    [activeColHeader, activeColKey, displayedRows],
  );

  const activeColDuplicates = useMemo(() => {
    if (!highlightDuplicates) return new Set<string>();
    return findDuplicateColumnValues(displayedRows, activeColKey).duplicateValues;
  }, [activeColKey, displayedRows, highlightDuplicates]);

  const numericColumns = useMemo(() => {
    const set = new Set<string>();
    for (const key of table.keys) {
      if (isMostlyNumericColumn(table.rows, key)) set.add(key);
    }
    return set;
  }, [table.keys, table.rows]);

  const visibleColKeys = useMemo(
    () => table.keys.filter((k) => !hiddenColKeys.has(k)),
    [hiddenColKeys, table.keys],
  );

  const syncDisplayedRows = () => {
    const api = gridRef.current?.api;
    if (!api) return;
    const visible: CsvGridRow[] = [];
    api.forEachNodeAfterFilterAndSort((node) => {
      if (node.data) visible.push(node.data);
    });
    setDisplayedRows(visible);
  };

  const theme = useMemo(
    () => buildGridTheme(resolvedTheme, fontFamily, fontSize),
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
      if (hiddenColKeys.has(key)) return;
      const isPinned = visibleIdx < effectiveFreezeCount;
      visibleIdx += 1;

      const headerUnits = displayUnits(table.headers[index] ?? "") + 3;
      const maxUnits = table.rows
        .slice(0, 40)
        .reduce((max, row) => Math.max(max, displayUnits(row[key] ?? "")), headerUnits);
      const minWidth = Math.min(260, Math.max(84, Math.round(maxUnits * 7.8 + 34)));
      const weight = Number(Math.max(0.7, Math.min(3.5, maxUnits / 8)).toFixed(2));
      const isNum = numericColumns.has(key);

      dataCols.push({
        field: key,
        headerName: table.headers[index],
        editable: true,
        sortable: true,
        filter: true,
        resizable: true,
        wrapText: wrapCells,
        autoHeight: wrapCells,
        pinned: isPinned ? "left" : undefined,
        minWidth,
        flex: isPinned ? undefined : weight,
        width: isPinned ? Math.min(220, Math.max(110, minWidth)) : undefined,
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
    effectiveFreezeCount,
    hiddenColKeys,
    highlightDuplicates,
    highlightEmpties,
    numericColumns,
    qaReport,
    searchHighlightCell,
    t,
    table,
    wrapCells,
  ]);

  const getTargetRowIndex = (): number => {
    const selected = gridRef.current?.api.getSelectedRows() ?? [];
    if (selected.length > 0) {
      const idx = table.rows.findIndex((r) => r.__rowId === selected[0].__rowId);
      if (idx >= 0) return idx;
    }
    if (focusedCell) {
      const idx = table.rows.findIndex((r) => r.__rowId === focusedCell.rowId);
      if (idx >= 0) return idx;
    }
    return Math.max(0, table.rows.length - 1);
  };

  const handleInsertRowAbove = () => {
    const idx = getTargetRowIndex();
    commitTableMutation(insertCsvRowAt(table, idx, "above"));
    onNotify?.(t("已插入空白行"), "success");
  };

  const handleCloneRow = () => {
    if (table.rows.length === 0) return;
    const idx = getTargetRowIndex();
    commitTableMutation(cloneCsvRowAt(table, idx));
    onNotify?.(t("已克隆行"), "success");
  };

  const handleCopyTsv = async () => {
    const selected = gridRef.current?.api.getSelectedRows() ?? [];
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
    const row = table.rows[rowIdx];
    if (!row) return;
    const colKey = focusedCell?.colKey && table.keys.includes(focusedCell.colKey)
      ? focusedCell.colKey
      : activeColKey;
    const colIdx = Math.max(0, table.keys.indexOf(colKey));
    setCellEditorTarget({
      rowId: row.__rowId,
      rowNumber: rowIdx + 1,
      colKey,
      colHeader: table.headers[colIdx] ?? colKey,
      value: row[colKey] ?? "",
    });
  };

  const handleWrapperKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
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
      }
    }
  };

  const handleGridPaste = (event: ClipboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
    const text = event.clipboardData?.getData("text/plain") ?? "";
    if (!text.includes("\t") && !text.includes("\n")) return;
    const matrix = parseExcelClipboardMatrix(text);
    if (matrix.length === 0) return;
    event.preventDefault();
    const startRow = focusedCell
      ? Math.max(0, table.rows.findIndex((r) => r.__rowId === focusedCell.rowId))
      : table.rows.length;
    const startCol = focusedCell ? Math.max(0, table.keys.indexOf(focusedCell.colKey)) : 0;
    const result = applyClipboardMatrixToTable(table, matrix, startRow, startCol, true);
    if (result.updatedCells > 0) {
      commitTableMutation(result.table);
      onNotify?.(t("已粘贴 {cells} 个单元格", { cells: result.updatedCells }), "success");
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

          {onChangeDelimiter && (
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
          {onConvertDelimiter && delimiterOverride && (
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
            onClick={onToggleHeader}
          >
            {t("首行表头")}
          </button>
          <button type="button" className="tool-btn" onClick={onFormatCsv}>
            {t("规范化")}
          </button>

          <span className="topbar-divider" aria-hidden="true" />

          <button type="button" className="tool-btn" onClick={onAddRow}>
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
          <button type="button" className="tool-btn" onClick={onDeleteRows}>
            <Trash2 size={13} strokeWidth={1.9} />
            <span>{t("删除选中")}</span>
          </button>

          <span className="topbar-divider" aria-hidden="true" />

          <button
            type="button"
            className={`tool-btn ${hiddenColKeys.size > 0 || freezeCount > 0 ? "is-active" : ""}`}
            onClick={() => setColumnsModalOpen(true)}
          >
            <Columns3 size={12.5} strokeWidth={1.9} />
            <span>
              {hiddenColKeys.size > 0
                ? `${t("列管理")} (${table.keys.length - hiddenColKeys.size}/${table.keys.length})`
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
                ] as Array<["all" | "missing" | "issues", string]>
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

      <div className="csv-stage">
        <AgGridReact<CsvGridRow>
          ref={gridRef}
          theme={theme}
          modules={[AllCommunityModule]}
          rowData={filteredTableRows}
          columnDefs={columns}
          quickFilterText={quickFilter}
          getRowId={(params) => params.data.__rowId}
          rowSelection={{ mode: "multiRow" }}
          defaultColDef={{ editable: true, sortable: true, resizable: true }}
          enableBrowserTooltips={true}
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
          onCellDoubleClicked={(event) => {
            const colId = event.column?.getColId();
            if (!colId || !table.keys.includes(colId) || !event.data) return;
            const rawVal = event.data[colId] ?? "";
            if (rawVal.includes("\n") || rawVal.length > 80) {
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
          onFilterChanged={syncDisplayedRows}
          onSortChanged={syncDisplayedRows}
          onModelUpdated={syncDisplayedRows}
          onCellValueChanged={(event) => {
            if (!event.data) return;
            const changedId = event.data.__rowId;
            const nextRows = table.rows.map((r) => (r.__rowId === changedId ? { ...event.data! } : r));
            commitTableMutation({ ...table, rows: nextRows });
            syncDisplayedRows();
          }}
        />
      </div>

      {columnsModalOpen && (
        <CsvColumnsModal
          table={table}
          hiddenColKeys={hiddenColKeys}
          freezeCount={freezeCount}
          onChangeTable={(next) => commitTableMutation(next)}
          onToggleHiddenCol={(colKey) =>
            setHiddenColKeys((prev) => {
              const next = new Set(prev);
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
            const nextRows = table.rows.map((row) =>
              row.__rowId === cellEditorTarget.rowId
                ? { ...row, [cellEditorTarget.colKey]: nextVal }
                : row,
            );
            commitTableMutation({ ...table, rows: nextRows });
          }}
          onClose={() => setCellEditorTarget(null)}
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
