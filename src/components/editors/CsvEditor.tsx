import { useEffect, useMemo, useState, type RefObject } from "react";
import { AgGridReact } from "ag-grid-react";
import {
  AllCommunityModule,
  colorSchemeDark,
  colorSchemeLight,
  colorSchemeLightWarm,
  themeQuartz,
  type ColDef,
} from "ag-grid-community";
import { BarChart3, Download, Plus, Search, Trash2, X } from "lucide-react";
import type {
  CsvGridRow,
  CsvTable,
  ResolvedTheme,
} from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { computeCsvColumnStats, formatStatNumber } from "../../lib/csv";

export interface CsvEditorProps {
  table: CsvTable;
  resolvedTheme: ResolvedTheme;
  fontFamily: string;
  fontSize: number;
  hasHeader: boolean;
  searchHighlightCell?: { rowId: string; key: string };
  gridRef: RefObject<AgGridReact<CsvGridRow>>;
  onRowsChange: (rows: CsvGridRow[]) => void;
  onToggleHeader: () => void;
  onFormatCsv: () => void;
  onAddRow: () => void;
  onDeleteRows: () => void;
  onExportCsv?: (visibleRows: CsvGridRow[]) => void;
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

export function CsvEditor({
  table,
  resolvedTheme,
  fontFamily,
  fontSize,
  hasHeader,
  searchHighlightCell,
  gridRef,
  onRowsChange,
  onToggleHeader,
  onFormatCsv,
  onAddRow,
  onDeleteRows,
  onExportCsv,
  t,
}: CsvEditorProps) {
  const [quickFilter, setQuickFilter] = useState("");
  const [selectedColKey, setSelectedColKey] = useState<string>(() => table.keys[0] ?? "column_0");
  const [displayedRows, setDisplayedRows] = useState<CsvGridRow[]>(table.rows);

  useEffect(() => {
    setDisplayedRows(table.rows);
    setSelectedColKey((prev) => (table.keys.includes(prev) ? prev : table.keys[0] ?? "column_0"));
  }, [table.keys, table.rows]);

  const activeColIndex = Math.max(0, table.keys.indexOf(selectedColKey));
  const activeColKey = table.keys[activeColIndex] ?? "column_0";
  const activeColHeader = table.headers[activeColIndex] ?? "";

  const stats = useMemo(
    () => computeCsvColumnStats(displayedRows, activeColKey, activeColHeader),
    [activeColHeader, activeColKey, displayedRows],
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

  const columns = useMemo<ColDef<CsvGridRow>[]>(() => {
    const displayUnits = (text: string) =>
      [...text].reduce((sum, ch) => sum + (/[^\u0000-\u00ff]/.test(ch) ? 2 : 1), 0);

    return table.keys.map((key, index) => {
      const headerUnits = displayUnits(table.headers[index] ?? "") + 3;
      const maxUnits = table.rows
        .slice(0, 40)
        .reduce((max, row) => Math.max(max, displayUnits(row[key] ?? "")), headerUnits);
      const minWidth = Math.min(260, Math.max(82, Math.round(maxUnits * 7.8 + 34)));
      const weight = Number(Math.max(0.7, Math.min(3.5, maxUnits / 8)).toFixed(2));
      return {
        field: key,
        headerName: table.headers[index],
        editable: true,
        sortable: true,
        filter: true,
        resizable: true,
        minWidth,
        flex: weight,
        cellClassRules: {
          "csv-search-hit": (params) =>
            searchHighlightCell?.rowId === params.data?.__rowId &&
            searchHighlightCell?.key === key,
        },
      };
    });
  }, [searchHighlightCell, table]);

  return (
    <div className="csv-wrapper">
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
            className={`tool-btn ${hasHeader ? "is-active" : ""}`}
            onClick={onToggleHeader}
          >
            {t("首行表头")}
          </button>
          <button type="button" className="tool-btn" onClick={onFormatCsv}>
            {t("规范化")}
          </button>
          <button type="button" className="tool-btn" onClick={onAddRow}>
            <Plus size={13} strokeWidth={2} />
            <span>{t("添加行")}</span>
          </button>
          <button type="button" className="tool-btn" onClick={onDeleteRows}>
            <Trash2 size={13} strokeWidth={1.9} />
            <span>{t("删除选中")}</span>
          </button>
          {onExportCsv && (
            <button
              type="button"
              className="tool-btn"
              title={t("导出当前筛选结果为 CSV")}
              onClick={() => onExportCsv(displayedRows)}
            >
              <Download size={13} strokeWidth={1.9} />
              <span>{t("导出 CSV")}</span>
            </button>
          )}
        </div>
      </div>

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
        </div>
      )}

      <div className="csv-stage">
        <AgGridReact<CsvGridRow>
          ref={gridRef}
          theme={theme}
          modules={[AllCommunityModule]}
          rowData={table.rows}
          columnDefs={columns}
          quickFilterText={quickFilter}
          getRowId={(params) => params.data.__rowId}
          rowSelection={{ mode: "multiRow" }}
          defaultColDef={{ editable: true, sortable: true, resizable: true }}
          onCellClicked={(event) => {
            const colId = event.column?.getColId();
            if (colId && table.keys.includes(colId)) {
              setSelectedColKey(colId);
            }
          }}
          onFilterChanged={syncDisplayedRows}
          onSortChanged={syncDisplayedRows}
          onModelUpdated={syncDisplayedRows}
          onCellValueChanged={(event) => {
            const rows: CsvGridRow[] = [];
            event.api.forEachNode((node) => {
              if (node.data) rows.push(node.data);
            });
            onRowsChange(rows);
            syncDisplayedRows();
          }}
        />
      </div>
    </div>
  );
}
