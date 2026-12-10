import { useMemo, useRef, useState } from "react";
import { AgGridReact } from "ag-grid-react";
import {
  AllCommunityModule,
  colorSchemeDark,
  colorSchemeLight,
  colorSchemeLightWarm,
  themeQuartz,
  type CellValueChangedEvent,
  type ColDef,
  type ICellRendererParams,
} from "ag-grid-community";
import {
  AlertCircle,
  BarChart3,
  Braces,
  CopyPlus,
  Download,
  Plus,
  Redo2,
  Search,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import type { ResolvedTheme } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { formatStatNumber } from "../../lib/csv";
import { diagnoseJsonSyntax, formatJsonWithDetectedIndent } from "../../lib/jsonTools";
import {
  addJsonTableRow,
  applyJsonTableCellEdit,
  buildJsonTableModel,
  coerceEditedTableValue,
  computeJsonColumnStats,
  deleteJsonTableRows,
  discoverJsonTables,
  duplicateJsonTableRow,
  type JsonTableColumn,
  type JsonTableRow,
} from "../../lib/jsonTable";
import { Modal } from "../overlays/Modal";

export interface JsonTableViewProps {
  value: string;
  resolvedTheme: ResolvedTheme;
  fontFamily: string;
  fontSize: number;
  onChange: (nextValue: string) => void;
  onSwitchToCode: () => void;
  onExportCsv?: () => void;
  onNotify: (message: string) => void;
  t: Translator;
}

function buildJsonGridTheme(resolvedTheme: ResolvedTheme, fontFamily: string, fontSize: number) {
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

interface NestedCellTarget {
  rowKey: string | number;
  field: string;
  label: string;
  initialJson: string;
}

function NestedCellModal({
  target,
  onSave,
  onClose,
  t,
}: {
  target: NestedCellTarget;
  onSave: (parsed: unknown) => void;
  onClose: () => void;
  t: Translator;
}) {
  const [draft, setDraft] = useState(target.initialJson);
  const diag = useMemo(() => diagnoseJsonSyntax(draft), [draft]);
  const isValid = diag === null && draft.trim().length > 0;

  return (
    <Modal onClose={onClose}>
      <div
        className="dialog-card json-embedded-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t("编辑嵌套 JSON 单元格")}
      >
        <div className="dialog-header">
          <div className="json-embedded-title">
            <Braces size={16} strokeWidth={2} />
            <h2>{t("编辑嵌套 JSON 单元格")}</h2>
          </div>
          <button type="button" className="icon-btn" aria-label={t("关闭")} onClick={onClose}>
            <X size={16} strokeWidth={1.9} />
          </button>
        </div>

        <div className="json-embedded-meta">
          <code className="json-embedded-path">
            [{String(target.rowKey)}].{target.label}
          </code>
          <div className="json-embedded-tools">
            <button
              type="button"
              className="tool-btn"
              disabled={!isValid}
              onClick={() => {
                try {
                  setDraft(JSON.stringify(JSON.parse(draft), null, 2));
                } catch {
                  // Invalid JSON already indicated
                }
              }}
            >
              {t("格式化")}
            </button>
          </div>
        </div>

        <textarea
          className="json-embedded-textarea"
          value={draft}
          spellCheck={false}
          aria-label={t("编辑嵌套 JSON 单元格")}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && isValid) {
              e.preventDefault();
              onSave(JSON.parse(draft));
            }
          }}
        />

        {diag && (
          <div className="json-embedded-error" role="alert">
            <AlertCircle size={13.5} strokeWidth={2} />
            <span>
              {t("第 {line} 行，第 {col} 列", { line: diag.line, col: diag.column })} — {diag.message}
            </span>
          </div>
        )}

        <div className="json-embedded-footer">
          <span />
          <div className="json-embedded-footer-right">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
              {t("取消")}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!isValid}
              onClick={() => onSave(JSON.parse(draft))}
            >
              {t("保存编辑")}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export function JsonTableView({
  value,
  resolvedTheme,
  fontFamily,
  fontSize,
  onChange,
  onSwitchToCode,
  onExportCsv,
  onNotify,
  t,
}: JsonTableViewProps) {
  const gridRef = useRef<AgGridReact<JsonTableRow>>(null);
  const [quickFilter, setQuickFilter] = useState("");
  const [selectedSourceId, setSelectedSourceId] = useState<string>("");
  const [showStats, setShowStats] = useState(false);
  const [activeStatsField, setActiveStatsField] = useState<string>("");
  const [nestedTarget, setNestedTarget] = useState<NestedCellTarget | null>(null);
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);

  const parsed = useMemo(() => {
    try {
      return { ok: true as const, data: JSON.parse(value) as unknown };
    } catch (err) {
      return { ok: false as const, error: String(err) };
    }
  }, [value]);

  const sources = useMemo(
    () => (parsed.ok ? discoverJsonTables(parsed.data) : []),
    [parsed],
  );

  const activeSource = useMemo(() => {
    if (sources.length === 0) return null;
    return sources.find((s) => s.id === selectedSourceId) ?? sources[0];
  }, [selectedSourceId, sources]);

  const model = useMemo(() => {
    if (!parsed.ok || !activeSource) return null;
    return buildJsonTableModel(parsed.data, activeSource);
  }, [activeSource, parsed]);

  const gridTheme = useMemo(
    () => buildJsonGridTheme(resolvedTheme, fontFamily, fontSize),
    [fontFamily, fontSize, resolvedTheme],
  );

  const commitNextRoot = (nextRoot: unknown) => {
    const nextText = formatJsonWithDetectedIndent(value, nextRoot);
    if (nextText === value) return;
    setUndoStack((prev) => [...prev.slice(-49), value]);
    setRedoStack([]);
    onChange(nextText);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s.slice(-49), value]);
    onChange(prev);
    onNotify(t("已撤销"));
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s.slice(-49), value]);
    onChange(next);
    onNotify(t("已重做"));
  };

  const colDefs = useMemo<ColDef<JsonTableRow>[]>(() => {
    if (!model) return [];
    return model.columns.map((col: JsonTableColumn): ColDef<JsonTableRow> => ({
      field: col.field,
      headerName: col.isKeyCol ? t("键 (Key)") : col.label,
      pinned: col.isKeyCol ? "left" : undefined,
      editable: (params) => {
        if (col.isEsMeta) return false;
        const val = params.data?.[col.field];
        return val === null || typeof val !== "object";
      },
      sortable: true,
      filter: true,
      resizable: true,
      minWidth: col.isKeyCol ? 130 : 120,
      flex: col.isKeyCol ? undefined : 1,
      valueGetter: (params) => params.data?.[col.field],
      valueFormatter: (params) => {
        const v = params.value;
        if (v === null) return "null";
        if (v === undefined) return "";
        if (typeof v === "object") {
          return Array.isArray(v) ? `[ ${v.length} ]` : `{ ${Object.keys(v as object).length} }`;
        }
        return String(v);
      },
      cellRenderer: (params: ICellRendererParams<JsonTableRow>) => {
        const v = params.value;
        if (v !== null && typeof v === "object") {
          const isArr = Array.isArray(v);
          const count = isArr ? v.length : Object.keys(v as object).length;
          return (
            <button
              type="button"
              className="json-table-nested-pill"
              title={t("点击编辑嵌套 JSON")}
              onClick={(event) => {
                event.stopPropagation();
                if (!params.data) return;
                setNestedTarget({
                  rowKey: params.data.__rowKey,
                  field: col.field,
                  label: col.label,
                  initialJson: JSON.stringify(v, null, 2),
                });
              }}
            >
              <Braces size={11} strokeWidth={2} />
              <span>{isArr ? `[ ${count} ]` : `{ ${count} }`}</span>
            </button>
          );
        }
        if (v === null) return <span className="json-val is-null">null</span>;
        if (typeof v === "boolean") {
          return <span className="json-val is-bool">{String(v)}</span>;
        }
        if (typeof v === "number") {
          return <span className="json-val is-number">{String(v)}</span>;
        }
        return <span className={col.isKeyCol ? "json-key" : ""}>{v === undefined ? "" : String(v)}</span>;
      },
    }));
  }, [model, t]);

  const activeStatsColumn = useMemo(() => {
    if (!model || model.columns.length === 0) return null;
    return (
      model.columns.find((c) => c.field === activeStatsField) ??
      model.columns.find((c) => c.inferredType === "number") ??
      model.columns[0]
    );
  }, [activeStatsField, model]);

  const stats = useMemo(() => {
    if (!showStats || !model || !activeStatsColumn) return null;
    return computeJsonColumnStats(model.rows, activeStatsColumn);
  }, [activeStatsColumn, model, showStats]);

  if (!parsed.ok || !activeSource || !model) {
    return (
      <div className="editor-empty">
        <div className="editor-empty-icon">
          <AlertCircle size={24} strokeWidth={1.7} />
        </div>
        <h2>{t("JSON 无法解析为表格结构")}</h2>
        <p>{!parsed.ok ? parsed.error : ""}</p>
        <div className="editor-empty-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={onSwitchToCode}>
            {t("返回源码修复")}
          </button>
        </div>
      </div>
    );
  }

  const handleCellValueChanged = (event: CellValueChangedEvent<JsonTableRow>) => {
    if (!event.data || !event.colDef.field) return;
    const field = event.colDef.field;
    const col = model.columns.find((c) => c.field === field);
    if (!col) return;

    if (col.isKeyCol) {
      const res = applyJsonTableCellEdit(
        parsed.data,
        activeSource,
        event.data.__rowKey,
        "__key",
        String(event.newValue ?? ""),
      );
      if (res.error) {
        onNotify(t("键名已存在或不能为空"));
        event.node.setDataValue(field, event.oldValue);
        return;
      }
      commitNextRoot(res.nextRoot);
      return;
    }

    const coerced = coerceEditedTableValue(event.newValue, event.oldValue, col.inferredType);
    if (!coerced.ok) {
      onNotify(t("此字段为数字类型，请输入有效数字"));
      event.node.setDataValue(field, event.oldValue);
      return;
    }

    const res = applyJsonTableCellEdit(
      parsed.data,
      activeSource,
      event.data.__rowKey,
      field,
      coerced.value,
    );
    commitNextRoot(res.nextRoot);
  };

  const handleAddRow = () => {
    const nextRoot = addJsonTableRow(parsed.data, activeSource);
    commitNextRoot(nextRoot);
    onNotify(t("已添加空白行"));
  };

  const handleDuplicateSelected = () => {
    const selected = gridRef.current?.api.getSelectedRows() ?? [];
    if (selected.length === 0) {
      onNotify(t("请先选择要克隆的行"));
      return;
    }
    const nextRoot = duplicateJsonTableRow(parsed.data, activeSource, selected[0].__rowKey);
    commitNextRoot(nextRoot);
    onNotify(t("已克隆选中行"));
  };

  const handleDeleteSelected = () => {
    const selected = gridRef.current?.api.getSelectedRows() ?? [];
    if (selected.length === 0) {
      onNotify(t("请先选择要删除的行"));
      return;
    }
    const nextRoot = deleteJsonTableRows(
      parsed.data,
      activeSource,
      selected.map((r) => r.__rowKey),
    );
    commitNextRoot(nextRoot);
    onNotify(t("已删除 {count} 行", { count: selected.length }));
  };

  return (
    <div
      className="csv-wrapper"
      tabIndex={-1}
      onKeyDown={(event) => {
        const targetEl = event.target as HTMLElement | null;
        if (
          targetEl &&
          (targetEl.tagName === "INPUT" ||
            targetEl.tagName === "TEXTAREA" ||
            targetEl.tagName === "SELECT")
        ) {
          return;
        }
        const mod = event.ctrlKey || event.metaKey;
        if (!mod) return;
        const k = event.key.toLowerCase();
        if (k === "z" && !event.shiftKey && undoStack.length > 0) {
          event.preventDefault();
          handleUndo();
        } else if ((k === "y" || (k === "z" && event.shiftKey)) && redoStack.length > 0) {
          event.preventDefault();
          handleRedo();
        }
      }}
    >
      <div className="csv-filter-bar json-table-toolbar">
        <Search size={13.5} strokeWidth={2} className="csv-filter-icon" />
        <input
          type="text"
          className="csv-filter-input"
          value={quickFilter}
          onChange={(e) => setQuickFilter(e.target.value)}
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

        {sources.length > 1 && (
          <>
            <span className="topbar-divider" aria-hidden="true" />
            <select
              className="godot-select is-compact"
              aria-label={t("数据来源")}
              value={activeSource.id}
              onChange={(e) => setSelectedSourceId(e.target.value)}
            >
              {sources.map((src) => (
                <option key={src.id} value={src.id}>
                  {src.label}
                </option>
              ))}
            </select>
          </>
        )}

        {activeSource.kind === "es-hits" && (
          <span className="godot-ctx-pill is-bound">
            <Sparkles size={11.5} strokeWidth={2} />
            <span>{t("ES _source 已自动解壳")}</span>
          </span>
        )}
        {activeSource.kind === "dict" && (
          <span className="godot-ctx-pill">
            <span>{t("键值对字典表")}</span>
          </span>
        )}

        <span className="json-node-count">
          {t("共 {rows} 行 · {cols} 列", { rows: model.rows.length, cols: model.columns.length })}
        </span>
        <span className="topbar-divider" aria-hidden="true" />

        <div className="tool-group">
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            title={`${t("撤销")} (Ctrl+Z)`}
            aria-label={t("撤销")}
            disabled={undoStack.length === 0}
            onClick={handleUndo}
          >
            <Undo2 size={13} strokeWidth={2} />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            title={`${t("重做")} (Ctrl+Y)`}
            aria-label={t("重做")}
            disabled={redoStack.length === 0}
            onClick={handleRedo}
          >
            <Redo2 size={13} strokeWidth={2} />
          </button>
          <span className="topbar-divider" aria-hidden="true" />
          <button type="button" className="tool-btn" onClick={handleAddRow}>
            <Plus size={13} strokeWidth={2} />
            <span>{t("添加行")}</span>
          </button>
          <button type="button" className="tool-btn" onClick={handleDuplicateSelected}>
            <CopyPlus size={12.5} strokeWidth={1.9} />
            <span>{t("克隆选中")}</span>
          </button>
          <button type="button" className="tool-btn" onClick={handleDeleteSelected}>
            <Trash2 size={12.5} strokeWidth={1.9} />
            <span>{t("删除选中")}</span>
          </button>
          <button
            type="button"
            className={`tool-btn ${showStats ? "is-active" : ""}`}
            aria-pressed={showStats}
            onClick={() => setShowStats((v) => !v)}
          >
            <BarChart3 size={12.5} strokeWidth={1.9} />
            <span>{t("列统计")}</span>
          </button>
          {onExportCsv && (
            <button
              type="button"
              className="tool-btn"
              title={t("将当前 JSON 转换为 CSV 表格导出")}
              onClick={onExportCsv}
            >
              <Download size={13} strokeWidth={1.9} />
              <span>{t("导出 CSV")}</span>
            </button>
          )}
        </div>
      </div>

      {showStats && stats && (
        <div className="godot-context-bar" role="status">
          <select
            className="godot-select is-compact"
            aria-label={t("列统计")}
            value={activeStatsColumn?.field ?? ""}
            onChange={(e) => setActiveStatsField(e.target.value)}
          >
            {model.columns.map((c) => (
              <option key={c.field} value={c.field}>
                {c.isKeyCol ? t("键 (Key)") : c.label}
              </option>
            ))}
          </select>
          <span className="godot-ctx-pill">
            {t("唯一值")}: <strong>{stats.uniqueCount}</strong> / {stats.nonEmpty}
          </span>
          {stats.numericCount > 0 && (
            <>
              <span className="godot-ctx-pill">
                {t("总和")}: <strong>{formatStatNumber(stats.sum ?? 0)}</strong>
              </span>
              <span className="godot-ctx-pill">
                {t("均值")}: <strong>{formatStatNumber(stats.avg ?? 0)}</strong>
              </span>
              <span className="godot-ctx-pill">
                Min: <strong>{formatStatNumber(stats.min ?? 0)}</strong> · Max:{" "}
                <strong>{formatStatNumber(stats.max ?? 0)}</strong>
              </span>
            </>
          )}
        </div>
      )}

      <div className="csv-stage" role="region" aria-label={t("表格")}>
        <AgGridReact<JsonTableRow>
          ref={gridRef}
          modules={[AllCommunityModule]}
          theme={gridTheme}
          rowData={model.rows}
          columnDefs={colDefs}
          getRowId={(params) => params.data.__rowId}
          quickFilterText={quickFilter}
          rowSelection={{ mode: "multiRow" }}
          stopEditingWhenCellsLoseFocus
          onCellClicked={(event) => {
            if (event.colDef.field) setActiveStatsField(event.colDef.field);
          }}
          onCellValueChanged={handleCellValueChanged}
        />
      </div>

      {nestedTarget && (
        <NestedCellModal
          target={nestedTarget}
          onClose={() => setNestedTarget(null)}
          onSave={(nextVal) => {
            const res = applyJsonTableCellEdit(
              parsed.data,
              activeSource,
              nestedTarget.rowKey,
              nestedTarget.field,
              nextVal,
            );
            commitNextRoot(res.nextRoot);
            setNestedTarget(null);
            onNotify(t("已更新嵌套单元格"));
          }}
          t={t}
        />
      )}
    </div>
  );
}
export default JsonTableView;
