import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Check,
  CheckCircle2,
  Columns3,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  GitCompareArrows,
  PieChart,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Table,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import type {
  CsvGridRow,
  CsvTable,
  FileEncoding,
  Locale,
  XlsxWorkbookSheet,
} from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { parseCsvTable, sanitizeWorksheetTitle, serializeCsv } from "../../lib/csv";
import { stripGodotBbcodeToPlainText } from "../../lib/bbcode";
import { saveExportedBinaryFile, saveExportedTextFile } from "../../lib/desktop";
import { baseName } from "../../lib/paths";
import {
  addCsvColumn,
  batchReplaceCsvCells,
  computeCsvGroupBy,
  computeCsvTableDiff,
  deduplicateCsvByColumn,
  deleteCsvColumn,
  exportCsvToJson,
  exportCsvToMarkdownTable,
  exportCsvToSqlInsert,
  exportCsvToSqlUpdate,
  extractPlaceholders,
  findDuplicateColumnValues,
  mergeCsvColumns,
  moveCsvColumn,
  removeEmptyCsvRows,
  renameCsvColumn,
  splitCsvColumn,
  transformCsvColumnValues,
  trimCsvWhitespace,
  validateGodotBbcodeTags,
} from "../../lib/csvWorkbench";
import { Modal } from "../overlays/Modal";
import { GodotBbcodeView } from "./GodotDialogueOverlays";

/* ============================================================================
   1. Column Manager Modal (Add / Rename / Reorder / Show-Hide / Freeze)
   ============================================================================ */

export interface CsvColumnsModalProps {
  table: CsvTable;
  hasHeader?: boolean;
  hiddenColKeys: Set<string>;
  freezeCount: number;
  onChangeTable: (next: CsvTable) => void;
  onToggleHiddenCol: (colKey: string) => void;
  onChangeFreezeCount: (count: number) => void;
  onClose: () => void;
  t: Translator;
}

export function CsvColumnsModal({
  table,
  hasHeader = true,
  hiddenColKeys,
  freezeCount,
  onChangeTable,
  onToggleHiddenCol,
  onChangeFreezeCount,
  onClose,
  t,
}: CsvColumnsModalProps) {
  const [newColName, setNewColName] = useState("");
  const [newColDefault, setNewColDefault] = useState("");
  const [headerDrafts, setHeaderDrafts] = useState<Record<string, string>>({});
  const cancellingHeaderKeyRef = useRef<string | null>(null);
  const committedHeaderKeyRef = useRef<string | null>(null);

  const commitHeaderDraft = (colKey: string) => {
    if (cancellingHeaderKeyRef.current === colKey) {
      cancellingHeaderKeyRef.current = null;
      return;
    }
    if (committedHeaderKeyRef.current === colKey) {
      committedHeaderKeyRef.current = null;
      return;
    }
    const draft = headerDrafts[colKey];
    if (draft === undefined) return;
    setHeaderDrafts((prev) => {
      const next = { ...prev };
      delete next[colKey];
      return next;
    });
    if (!hasHeader) return;
    const trimmed = draft.trim();
    const idx = table.keys.indexOf(colKey);
    if (trimmed && idx >= 0 && trimmed !== table.headers[idx]) {
      onChangeTable(renameCsvColumn(table, colKey, trimmed));
    }
  };

  const handleAddColumn = () => {
    const next = addCsvColumn(table, newColName, newColDefault);
    onChangeTable(next);
    setNewColName("");
    setNewColDefault("");
  };

  return (
    <Modal onClose={onClose}>
      <div className="csv-modal-dialog" role="dialog" aria-modal="true" aria-label={t("列管理与冻结")}>
        <div className="csv-modal-header">
          <div className="csv-modal-title">
            <Columns3 size={16} strokeWidth={1.9} />
            <h2>{t("列管理与冻结")}</h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label={t("关闭")}
            onClick={onClose}
          >
            <X size={15} strokeWidth={2} />
          </button>
        </div>

        <div className="csv-modal-body">
          <div className="csv-modal-section">
            <div className="csv-modal-label">{t("冻结前 N 列")}</div>
            <div className="csv-freeze-group">
              {[0, 1, 2, 3].map((n) => (
                <button
                  key={n}
                  type="button"
                  className={`tool-btn ${freezeCount === n ? "is-active" : ""}`}
                  onClick={() => onChangeFreezeCount(n)}
                >
                  {n === 0 ? t("不冻结") : t("前 {n} 列", { n })}
                </button>
              ))}
            </div>
          </div>

          <div className="csv-modal-section">
            <div className="csv-modal-label">{t("新增列")}</div>
            <div className="csv-inline-form">
              <input
                type="text"
                className="csv-modal-input"
                placeholder={hasHeader ? t("新列名") : t("无表头模式（自动命名）")}
                disabled={!hasHeader}
                value={hasHeader ? newColName : ""}
                onChange={(e) => setNewColName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Enter") handleAddColumn();
                }}
              />
              <input
                type="text"
                className="csv-modal-input"
                placeholder={t("默认值（可选）")}
                value={newColDefault}
                onChange={(e) => setNewColDefault(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Enter") handleAddColumn();
                }}
              />
              <button type="button" className="btn btn-primary btn-sm" onClick={handleAddColumn}>
                <Plus size={13} strokeWidth={2} />
                <span>{t("新增列")}</span>
              </button>
            </div>
          </div>

          <div className="csv-modal-section">
            <div className="csv-modal-label">{t("显示 / 隐藏列")}</div>
            <div className="csv-col-list">
              {table.keys.map((key, idx) => {
                const isHidden = hiddenColKeys.has(key);
                return (
                  <div key={key} className={`csv-col-row ${isHidden ? "is-hidden" : ""}`}>
                    <button
                      type="button"
                      className="icon-btn icon-btn-sm"
                      title={t("显示 / 隐藏列")}
                      aria-label={`${t("显示 / 隐藏列")} ${table.headers[idx]}`}
                      onClick={() => onToggleHiddenCol(key)}
                    >
                      {isHidden ? <EyeOff size={13.5} strokeWidth={1.9} /> : <Eye size={13.5} strokeWidth={1.9} />}
                    </button>
                    <input
                      type="text"
                      className="csv-col-name-input"
                      aria-label={table.headers[idx]}
                      disabled={!hasHeader}
                      title={!hasHeader ? t("当前无表头模式，请先开启首行表头后再重命名列") : undefined}
                      data-escape-scope="local"
                      value={headerDrafts[key] ?? table.headers[idx]}
                      onChange={(e) => {
                        if (committedHeaderKeyRef.current === key) {
                          committedHeaderKeyRef.current = null;
                        }
                        setHeaderDrafts((prev) => ({ ...prev, [key]: e.target.value }));
                      }}
                      onBlur={() => commitHeaderDraft(key)}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitHeaderDraft(key);
                          committedHeaderKeyRef.current = key;
                          (e.currentTarget as HTMLInputElement).blur();
                        } else if (e.key === "Escape") {
                          e.preventDefault();
                          e.stopPropagation();
                          cancellingHeaderKeyRef.current = key;
                          setHeaderDrafts((prev) => {
                            const next = { ...prev };
                            delete next[key];
                            return next;
                          });
                          (e.currentTarget as HTMLInputElement).blur();
                        }
                      }}
                    />
                    <div className="csv-col-row-actions">
                      <button
                        type="button"
                        className="icon-btn icon-btn-sm"
                        title={t("上移")}
                        aria-label={t("上移")}
                        disabled={idx === 0}
                        onClick={() => onChangeTable(moveCsvColumn(table, idx, idx - 1))}
                      >
                        <ArrowUp size={13} strokeWidth={2} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn-sm"
                        title={t("下移")}
                        aria-label={t("下移")}
                        disabled={idx === table.keys.length - 1}
                        onClick={() => onChangeTable(moveCsvColumn(table, idx, idx + 1))}
                      >
                        <ArrowDown size={13} strokeWidth={2} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn-sm is-danger"
                        title={table.keys.length <= 1 ? t("至少保留一列") : t("删除列")}
                        aria-label={`${t("删除列")} ${table.headers[idx]}`}
                        disabled={table.keys.length <= 1}
                        onClick={() => onChangeTable(deleteCsvColumn(table, key))}
                      >
                        <Trash2 size={13} strokeWidth={1.9} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="csv-modal-footer">
          <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
            {t("确认")}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ============================================================================
   2. Rich Multi-line Cell Editor Modal (with live Godot BBCode Preview)
   ============================================================================ */

export interface CsvCellEditorModalProps {
  rowNumber: number;
  colHeader: string;
  initialValue: string;
  showBbcodePreview?: boolean;
  onSave: (nextValue: string) => void;
  onClose: () => void;
  t: Translator;
}

export function CsvCellEditorModal({
  rowNumber,
  colHeader,
  initialValue,
  showBbcodePreview = false,
  onSave,
  onClose,
  t,
}: CsvCellEditorModalProps) {
  const [draft, setDraft] = useState(initialValue);
  const [bbcodeEnabled, setBbcodeEnabled] = useState(
    showBbcodePreview || /\[[a-zA-Z_]+(?:=[^\]]*)?\]/.test(initialValue),
  );

  const placeholders = useMemo(() => extractPlaceholders(draft), [draft]);
  const badBbcode = useMemo(() => validateGodotBbcodeTags(draft), [draft]);
  const plainCharCount = useMemo(
    () => Array.from(stripGodotBbcodeToPlainText(draft)).length,
    [draft],
  );

  return (
    <Modal onClose={onClose}>
      <div className="csv-modal-dialog is-wide" role="dialog" aria-modal="true" aria-label={t("单元格多行编辑器")}>
        <div className="csv-modal-header">
          <div className="csv-modal-title">
            <FileSpreadsheet size={16} strokeWidth={1.9} />
            <h2>
              {t("单元格多行编辑器")} · #{rowNumber} [{colHeader}]
            </h2>
          </div>
          <div className="csv-modal-header-actions">
            <button
              type="button"
              className={`tool-btn ${bbcodeEnabled ? "is-active" : ""}`}
              onClick={() => setBbcodeEnabled((v) => !v)}
            >
              <Sparkles size={12.5} strokeWidth={2} />
              <span>{t("实时 BBCode 预览")}</span>
            </button>
            <button type="button" className="icon-btn" aria-label={t("关闭")} onClick={onClose}>
              <X size={15} strokeWidth={2} />
            </button>
          </div>
        </div>

        <div className="csv-modal-body">
          <textarea
            className="csv-cell-textarea"
            aria-label={t("单元格多行编辑器")}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={7}
            spellCheck={false}
            autoFocus
          />

          <div className="csv-cell-meta-row">
            <span className="csv-stat-chip">
              {t("{lines} 行", { lines: draft ? draft.split(/\r?\n/).length : 0 })}
            </span>
            <span className="csv-stat-chip">
              {t("{chars} 字符", { chars: plainCharCount })}
            </span>
            {placeholders.length > 0 && (
              <span className="csv-stat-chip">
                {t("占位符检测")}: {placeholders.join(", ")}
              </span>
            )}
            {badBbcode && (
              <span className="csv-stat-chip is-danger">
                <AlertTriangle size={11.5} strokeWidth={2} />
                <span>{t("未闭合 BBCode 标签：{tag}", { tag: badBbcode })}</span>
              </span>
            )}
          </div>

          {bbcodeEnabled && (
            <div className="csv-bbcode-preview-box">
              <div className="csv-modal-label">{t("实时 BBCode 预览")}</div>
              <div className="csv-bbcode-preview-surface">
                <GodotBbcodeView text={draft} mode="rendered" t={t} />
              </div>
            </div>
          )}
        </div>

        <div className="csv-modal-footer">
          <button type="button" className="btn btn-sm" onClick={onClose}>
            {t("取消")}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              onSave(draft);
              onClose();
            }}
          >
            {t("应用更改")}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ============================================================================
   3. SQL & Data Cleaning / Transform Toolbox Modal (Module 4)
   ============================================================================ */

export interface CsvCleaningModalProps {
  table: CsvTable;
  displayedRows: CsvGridRow[];
  initialColKey: string;
  onApplyTable: (next: CsvTable, feedback: string) => void;
  onNotify?: (message: string, tone?: "info" | "success" | "warning") => void;
  onClose: () => void;
  t: Translator;
}

export function CsvCleaningModal({
  table,
  displayedRows,
  initialColKey,
  onApplyTable,
  onNotify,
  onClose,
  t,
}: CsvCleaningModalProps) {
  const [tab, setTab] = useState<"replace" | "clean">("replace");
  const [targetCol, setTargetCol] = useState<string>(initialColKey || table.keys[0] || "__all__");
  const [findText, setFindText] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [useRegex, setUseRegex] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [fillEmptyOnly, setFillEmptyOnly] = useState(false);
  const [visibleOnly, setVisibleOnly] = useState(false);
  const [cleanVisibleOnly, setCleanVisibleOnly] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Clean & Transform state
  const [cleanCol, setCleanCol] = useState<string>(initialColKey || table.keys[0] || "column_0");
  const [affixText, setAffixText] = useState("");
  const [splitSep, setSplitSep] = useState(" ");
  const [mergeColB, setMergeColB] = useState<string>(table.keys[1] ?? table.keys[0] ?? "column_0");
  const [mergeSep, setMergeSep] = useState(" ");
  const [mergeHeader, setMergeHeader] = useState("");

  const visibleRowIdSet = useMemo(
    () => (visibleOnly ? new Set(displayedRows.map((r) => r.__rowId)) : undefined),
    [displayedRows, visibleOnly],
  );
  const cleanVisibleRowIdSet = useMemo(
    () => (cleanVisibleOnly ? new Set(displayedRows.map((r) => r.__rowId)) : undefined),
    [cleanVisibleOnly, displayedRows],
  );

  const dupInfo = useMemo(
    () => findDuplicateColumnValues(table.rows, cleanCol),
    [cleanCol, table.rows],
  );

  const handleBatchReplace = () => {
    setErrorMsg(null);
    const res = batchReplaceCsvCells(table, {
      colKey: targetCol,
      find: findText,
      replace: replaceText,
      regex: useRegex,
      caseSensitive,
      fillEmptyOnly,
      rowIds: visibleRowIdSet,
    });
    if (res.error) {
      setErrorMsg(res.error);
      return;
    }
    if (res.replacedCount === 0) {
      onNotify?.(t("已更新 {count} 个单元格", { count: 0 }), "info");
      return;
    }
    onApplyTable(res.table, t("已更新 {count} 个单元格", { count: res.replacedCount }));
  };

  return (
    <Modal onClose={onClose}>
      <div className="csv-modal-dialog is-wide" role="dialog" aria-modal="true" aria-label={t("数据清洗与变换工具箱")}>
        <div className="csv-modal-header">
          <div className="csv-modal-title">
            <Wand2 size={16} strokeWidth={1.9} />
            <h2>{t("数据清洗与变换工具箱")}</h2>
          </div>
          <button type="button" className="icon-btn" aria-label={t("关闭")} onClick={onClose}>
            <X size={15} strokeWidth={2} />
          </button>
        </div>

        <div className="csv-modal-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "replace"}
            className={`csv-modal-tab ${tab === "replace" ? "is-active" : ""}`}
            onClick={() => setTab("replace")}
          >
            {t("批量替换 / 填充")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "clean"}
            className={`csv-modal-tab ${tab === "clean" ? "is-active" : ""}`}
            onClick={() => setTab("clean")}
          >
            {t("清洗与列变换")}
          </button>
        </div>

        <div className="csv-modal-body">
          {tab === "replace" ? (
            <div className="csv-clean-form">
              <div className="csv-form-row">
                <label className="csv-modal-label">{t("目标列")}</label>
                <select
                  className="csv-modal-select"
                  value={targetCol}
                  onChange={(e) => setTargetCol(e.target.value)}
                >
                  <option value="__all__">{t("所有列")}</option>
                  {table.keys.map((key, idx) => (
                    <option key={key} value={key}>
                      {table.headers[idx]}
                    </option>
                  ))}
                </select>
              </div>

              {!fillEmptyOnly && (
                <div className="csv-form-row">
                  <label className="csv-modal-label">{t("查找内容")}</label>
                  <input
                    type="text"
                    className="csv-modal-input"
                    value={findText}
                    onChange={(e) => setFindText(e.target.value)}
                    placeholder={t("查找内容")}
                  />
                </div>
              )}

              <div className="csv-form-row">
                <label className="csv-modal-label">{t("替换为 / 填充值")}</label>
                <input
                  type="text"
                  className="csv-modal-input"
                  value={replaceText}
                  onChange={(e) => setReplaceText(e.target.value)}
                  placeholder={t("替换为 / 填充值")}
                />
              </div>

              <div className="csv-checkbox-grid">
                <label className="csv-check-item">
                  <input
                    type="checkbox"
                    checked={fillEmptyOnly}
                    onChange={(e) => setFillEmptyOnly(e.target.checked)}
                  />
                  <span>{t("仅填充空白单元格")}</span>
                </label>
                <label className="csv-check-item">
                  <input
                    type="checkbox"
                    checked={visibleOnly}
                    onChange={(e) => setVisibleOnly(e.target.checked)}
                  />
                  <span>{t("仅作用于当前筛选行")}</span>
                </label>
                {!fillEmptyOnly && (
                  <>
                    <label className="csv-check-item">
                      <input
                        type="checkbox"
                        checked={caseSensitive}
                        onChange={(e) => setCaseSensitive(e.target.checked)}
                      />
                      <span>{t("区分大小写")}</span>
                    </label>
                    <label className="csv-check-item">
                      <input
                        type="checkbox"
                        checked={useRegex}
                        onChange={(e) => setUseRegex(e.target.checked)}
                      />
                      <span>{t("正则表达式")}</span>
                    </label>
                  </>
                )}
              </div>

              {errorMsg && <div className="json-schema-error-box">{errorMsg}</div>}

              <div className="csv-inline-actions">
                <button type="button" className="btn btn-primary btn-sm" onClick={handleBatchReplace}>
                  {t("执行替换")}
                </button>
              </div>
            </div>
          ) : (
            <div className="csv-clean-form">
              <div className="csv-form-row">
                <label className="csv-modal-label">{t("目标列")}</label>
                <select
                  className="csv-modal-select"
                  value={cleanCol}
                  onChange={(e) => setCleanCol(e.target.value)}
                >
                  {table.keys.map((key, idx) => (
                    <option key={key} value={key}>
                      {table.headers[idx]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="csv-quick-clean-grid">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    const res = deduplicateCsvByColumn(table, cleanCol);
                    if (res.removedCount === 0) {
                      onNotify?.(t("没有发现重复行"), "info");
                    } else {
                      onApplyTable(
                        res.table,
                        t("已移除 {count} 行重复数据", { count: res.removedCount }),
                      );
                    }
                  }}
                >
                  <span>
                    {t("按列去重")} ({dupInfo.duplicateRowCount})
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    const res = trimCsvWhitespace(table);
                    if (res.changedCells === 0) {
                      onNotify?.(t("已清理 {count} 个单元格的空白", { count: 0 }), "info");
                    } else {
                      onApplyTable(
                        res.table,
                        t("已清理 {count} 个单元格的空白", { count: res.changedCells }),
                      );
                    }
                  }}
                >
                  <span>{t("清理首尾空白 (Trim)")}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    const res = removeEmptyCsvRows(table);
                    if (res.removedCount === 0) {
                      onNotify?.(t("已删除 {count} 个空行", { count: 0 }), "info");
                    } else {
                      onApplyTable(
                        res.table,
                        t("已删除 {count} 个空行", { count: res.removedCount }),
                      );
                    }
                  }}
                >
                  <span>{t("删除全空行")}</span>
                </button>
              </div>

              <div className="csv-modal-section">
                <div className="csv-modal-label">{t("列值变换")}</div>
                <div className="csv-checkbox-grid">
                  <label className="csv-check-item">
                    <input
                      type="checkbox"
                      checked={cleanVisibleOnly}
                      onChange={(e) => setCleanVisibleOnly(e.target.checked)}
                    />
                    <span>{t("仅作用于当前筛选行")}</span>
                  </label>
                </div>
                <div className="csv-inline-form">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      const res = transformCsvColumnValues(table, cleanCol, "upper", "", cleanVisibleRowIdSet);
                      if (res.changedCells === 0) {
                        onNotify?.(t("已更新 {count} 个单元格", { count: 0 }), "info");
                      } else {
                        onApplyTable(res.table, t("已更新 {count} 个单元格", { count: res.changedCells }));
                      }
                    }}
                  >
                    {t("转大写")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      const res = transformCsvColumnValues(table, cleanCol, "lower", "", cleanVisibleRowIdSet);
                      if (res.changedCells === 0) {
                        onNotify?.(t("已更新 {count} 个单元格", { count: 0 }), "info");
                      } else {
                        onApplyTable(res.table, t("已更新 {count} 个单元格", { count: res.changedCells }));
                      }
                    }}
                  >
                    {t("转小写")}
                  </button>
                  <input
                    type="text"
                    className="csv-modal-input"
                    placeholder={t("前缀 / 后缀文本")}
                    value={affixText}
                    onChange={(e) => setAffixText(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!affixText}
                    onClick={() => {
                      const res = transformCsvColumnValues(table, cleanCol, "prefix", affixText, cleanVisibleRowIdSet);
                      if (res.changedCells === 0) {
                        onNotify?.(t("已更新 {count} 个单元格", { count: 0 }), "info");
                      } else {
                        onApplyTable(res.table, t("已更新 {count} 个单元格", { count: res.changedCells }));
                      }
                    }}
                  >
                    {t("添加前缀")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!affixText}
                    onClick={() => {
                      const res = transformCsvColumnValues(table, cleanCol, "suffix", affixText, cleanVisibleRowIdSet);
                      if (res.changedCells === 0) {
                        onNotify?.(t("已更新 {count} 个单元格", { count: 0 }), "info");
                      } else {
                        onApplyTable(res.table, t("已更新 {count} 个单元格", { count: res.changedCells }));
                      }
                    }}
                  >
                    {t("添加后缀")}
                  </button>
                </div>
              </div>

              <div className="csv-modal-section">
                <div className="csv-modal-label">{t("按分隔符拆分列")}</div>
                <div className="csv-inline-form">
                  <input
                    type="text"
                    className="csv-modal-input"
                    value={splitSep}
                    onChange={(e) => setSplitSep(e.target.value)}
                    placeholder={t("分隔符")}
                  />
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!splitSep}
                    onClick={() => {
                      const next = splitCsvColumn(table, cleanCol, splitSep);
                      const addedCols = next.keys.length - table.keys.length;
                      const splitIdx = table.keys.indexOf(cleanCol);
                      const remapKey = (key: string): string => {
                        if (key === "__all__") return key;
                        const oldIdx = table.keys.indexOf(key);
                        if (oldIdx < 0 || splitIdx < 0 || addedCols <= 0) return key;
                        const nextIdx = oldIdx > splitIdx ? oldIdx + addedCols : oldIdx;
                        return `column_${nextIdx}`;
                      };
                      if (addedCols > 0 && splitIdx >= 0) {
                        setTargetCol((prev) => remapKey(prev));
                        setMergeColB((prev) => remapKey(prev));
                      }
                      onApplyTable(next, t("按分隔符拆分列"));
                    }}
                  >
                    {t("拆分")}
                  </button>
                </div>
              </div>

              {table.keys.length >= 2 && (
                <div className="csv-modal-section">
                  <div className="csv-modal-label">{t("合并两列")}</div>
                  <div className="csv-inline-form">
                    <select
                      className="csv-modal-select"
                      value={mergeColB}
                      onChange={(e) => setMergeColB(e.target.value)}
                    >
                      {table.keys.map((key, idx) => (
                        <option key={key} value={key}>
                          {table.headers[idx]}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      className="csv-modal-input is-narrow"
                      value={mergeSep}
                      onChange={(e) => setMergeSep(e.target.value)}
                      placeholder={t("合并分隔符")}
                    />
                    <input
                      type="text"
                      className="csv-modal-input"
                      value={mergeHeader}
                      onChange={(e) => setMergeHeader(e.target.value)}
                      placeholder={t("新列名（可选）")}
                    />
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={cleanCol === mergeColB}
                      onClick={() => {
                        const next = mergeCsvColumns(table, cleanCol, mergeColB, mergeSep, mergeHeader);
                        const idxA = table.keys.indexOf(cleanCol);
                        const idxB = table.keys.indexOf(mergeColB);
                        // `mergeCsvColumns` inserts the merged column at `Math.max(idxA, idxB) + 1`,
                        // shifting every existing column at `oldIdx >= insertPos` right by +1.
                        if (idxA >= 0 && idxB >= 0 && next.keys.length > table.keys.length) {
                          const insertPos = Math.max(idxA, idxB) + 1;
                          const shiftAfterInsert = next.keys.length - table.keys.length;
                          const remapAfterMerge = (key: string): string => {
                            if (key === "__all__") return key;
                            const oldIdx = table.keys.indexOf(key);
                            if (oldIdx < 0) return key;
                            return oldIdx >= insertPos
                              ? `column_${oldIdx + shiftAfterInsert}`
                              : `column_${oldIdx}`;
                          };
                          setTargetCol((prev) => remapAfterMerge(prev));
                        }
                        onApplyTable(next, t("合并两列"));
                      }}
                    >
                      {t("合并")}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="csv-modal-footer">
          <button type="button" className="btn btn-sm" onClick={onClose}>
            {t("关闭")}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ============================================================================
   4. Multi-Format Export & Transcribe Studio Modal (Module 5)
   ============================================================================ */

type CsvExportFormat = "sql-insert" | "sql-update" | "json" | "markdown" | "csv-excel" | "xlsx";

export interface CsvExportModalProps {
  table: CsvTable;
  displayedRows: CsvGridRow[];
  visibleColKeys: string[];
  hasHeader: boolean;
  fileName?: string;
  onNotify?: (message: string, tone?: "info" | "success" | "warning") => void;
  onClose: () => void;
  t: Translator;
}

export function CsvExportModal({
  table,
  displayedRows,
  visibleColKeys,
  hasHeader,
  fileName,
  onNotify,
  onClose,
  t,
}: CsvExportModalProps) {
  const rawStem = (fileName ?? "table").replace(/\.(?:csv|tsv|xlsx)$/i, "").trim();
  const defaultTableName =
    rawStem.replace(/[^\p{L}\p{N}_]+/gu, "_").replace(/^_+|_+$/g, "") || "table_name";
  const defaultFileBase =
    rawStem.replace(/[<>:"/\\|?*\x00-\x1F]+/g, "_").replace(/^_+|_+$/g, "") || "table";
  const [format, setFormat] = useState<CsvExportFormat>("sql-insert");
  const [scope, setScope] = useState<"filtered" | "all">("filtered");
  const [tableName, setTableName] = useState(defaultTableName);
  const [batchSize, setBatchSize] = useState(50);
  const [primaryKeyCol, setPrimaryKeyCol] = useState(table.keys[0] ?? "column_0");
  const [jsonMode, setJsonMode] = useState<"array" | "dict">("array");
  const [inferJsonTypes, setInferJsonTypes] = useState(true);
  const [excelBom, setExcelBom] = useState(true);
  const [copied, setCopied] = useState(false);

  const sourceRows = scope === "filtered" ? displayedRows : table.rows;

  const outputText = useMemo(() => {
    if (format === "sql-insert") {
      return exportCsvToSqlInsert(table, sourceRows, {
        tableName,
        batchSize,
        includeKeys: visibleColKeys,
      });
    }
    if (format === "sql-update") {
      return exportCsvToSqlUpdate(table, sourceRows, {
        tableName,
        primaryKeyCol,
        includeKeys: visibleColKeys,
      });
    }
    if (format === "json") {
      return exportCsvToJson(table, sourceRows, {
        mode: jsonMode,
        keyCol: primaryKeyCol,
        inferTypes: inferJsonTypes,
        includeKeys: visibleColKeys,
      });
    }
    if (format === "markdown") {
      return exportCsvToMarkdownTable(table, sourceRows, visibleColKeys);
    }
    if (format === "xlsx") {
      return t(
        "将生成原生 Excel 工作簿（.xlsx）：共 {rows} 行 × {cols} 列，自动冻结首行表头、CJK 自适应列宽，并自动将 16–20 位 Snowflake 长 ID 与前导零编码设为文本格式，避免 Excel 打开变科学计数法。",
        { rows: sourceRows.length, cols: visibleColKeys.length },
      );
    }
    const visibleTable: CsvTable = {
      ...table,
      keys: visibleColKeys,
      headers: visibleColKeys.map((k) => {
        const idx = table.keys.indexOf(k);
        return idx >= 0 ? table.headers[idx] : k;
      }),
      ...(table.rawHeaders
        ? {
            rawHeaders: visibleColKeys.map((k) => {
              const idx = table.keys.indexOf(k);
              return idx >= 0 ? (table.rawHeaders![idx] ?? table.headers[idx]) : k;
            }),
          }
        : {}),
    };
    return serializeCsv(visibleTable, sourceRows, hasHeader, ",");
  }, [batchSize, format, hasHeader, inferJsonTypes, jsonMode, primaryKeyCol, sourceRows, t, table, tableName, visibleColKeys]);

  const hasExportPayload =
    visibleColKeys.length > 0 &&
    (format === "xlsx" ? sourceRows.length > 0 || hasHeader : outputText.length > 0);

  const previewSlice = useMemo(() => {
    const lines = outputText.split("\n");
    return lines.length > 60 ? `${lines.slice(0, 60).join("\n")}\n... (+${lines.length - 60} lines)` : outputText;
  }, [outputText]);

  const handleCopy = async () => {
    if (!hasExportPayload) return;
    try {
      await navigator.clipboard?.writeText(outputText);
      setCopied(true);
      onNotify?.(t("已复制到剪贴板"), "success");
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSaveFile = async () => {
    if (!hasExportPayload) return;
    if (format === "xlsx") {
      try {
        const { buildXlsxBase64FromCsvTable } = await import("../../lib/excelWorkbook");
        const base64Data = buildXlsxBase64FromCsvTable(table, sourceRows, {
          sheetName: sanitizeWorksheetTitle(rawStem) || "Sheet1",
          includeKeys: visibleColKeys,
          hasHeader,
        });
        const saved = await saveExportedBinaryFile({
          title: t("导出 Excel 工作簿 (.xlsx)"),
          defaultPath: `${defaultFileBase}-export.xlsx`,
          filterName: "Excel Workbook",
          extensions: ["xlsx"],
          base64Data,
          mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        });
        if (saved) {
          onNotify?.(t("已导出文件：{name}", { name: baseName(saved) }), "success");
          onClose();
        }
      } catch (reason) {
        onNotify?.(t("导出失败：{reason}", { reason: String(reason) }), "warning");
      }
      return;
    }

    const ext =
      format === "sql-insert" || format === "sql-update"
        ? "sql"
        : format === "json"
          ? "json"
          : format === "markdown"
            ? "md"
            : "csv";
    const filterName = ext.toUpperCase();
    const encoding: FileEncoding = format === "csv-excel" && excelBom ? "utf-8-bom" : "utf-8";
    try {
      const saved = await saveExportedTextFile({
        title: t("多格式导出与转写"),
        defaultPath: `${defaultFileBase}-export.${ext}`,
        filterName,
        extensions: [ext],
        content: outputText,
        encoding,
      });
      if (saved) {
        onNotify?.(t("已导出文件：{name}", { name: baseName(saved) }), "success");
        onClose();
      }
    } catch (reason) {
      onNotify?.(t("导出失败：{reason}", { reason: String(reason) }), "warning");
    }
  };

  return (
    <Modal onClose={onClose}>
      <div className="csv-modal-dialog is-wide" role="dialog" aria-modal="true" aria-label={t("多格式导出与转写")}>
        <div className="csv-modal-header">
          <div className="csv-modal-title">
            <Download size={16} strokeWidth={1.9} />
            <h2>{t("多格式导出与转写")}</h2>
          </div>
          <button type="button" className="icon-btn" aria-label={t("关闭")} onClick={onClose}>
            <X size={15} strokeWidth={2} />
          </button>
        </div>

        <div className="csv-modal-tabs" role="tablist">
          {(
            [
              ["sql-insert", "SQL INSERT"],
              ["sql-update", "SQL UPDATE"],
              ["json", "JSON"],
              ["markdown", "Markdown"],
              ["csv-excel", "Excel CSV"],
              ["xlsx", "Excel (.xlsx)"],
            ] as Array<[CsvExportFormat, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={format === id}
              className={`csv-modal-tab ${format === id ? "is-active" : ""}`}
              onClick={() => setFormat(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="csv-modal-body">
          <div className="csv-export-options">
            <div className="csv-inline-form">
              <span className="csv-modal-label">{t("导出范围")}</span>
              <button
                type="button"
                className={`tool-btn ${scope === "filtered" ? "is-active" : ""}`}
                onClick={() => setScope("filtered")}
              >
                {t("当前筛选行 ({count})", { count: displayedRows.length })}
              </button>
              <button
                type="button"
                className={`tool-btn ${scope === "all" ? "is-active" : ""}`}
                onClick={() => setScope("all")}
              >
                {t("全部行 ({count})", { count: table.rows.length })}
              </button>
            </div>

            {(format === "sql-insert" || format === "sql-update") && (
              <div className="csv-inline-form">
                <label className="csv-modal-label">{t("表名")}</label>
                <input
                  type="text"
                  className="csv-modal-input"
                  value={tableName}
                  onChange={(e) => setTableName(e.target.value)}
                />
                {format === "sql-insert" ? (
                  <>
                    <label className="csv-modal-label">{t("每批行数")}</label>
                    <select
                      className="csv-modal-select is-compact"
                      value={batchSize}
                      onChange={(e) => setBatchSize(Number(e.target.value))}
                    >
                      <option value={1}>1</option>
                      <option value={50}>50</option>
                      <option value={200}>200</option>
                    </select>
                  </>
                ) : (
                  <>
                    <label className="csv-modal-label">{t("主键列")}</label>
                    <select
                      className="csv-modal-select"
                      value={primaryKeyCol}
                      onChange={(e) => setPrimaryKeyCol(e.target.value)}
                    >
                      {table.keys.map((key, idx) => (
                        <option key={key} value={key}>
                          {table.headers[idx]}
                        </option>
                      ))}
                    </select>
                  </>
                )}
              </div>
            )}

            {format === "json" && (
              <div className="csv-export-subopts">
                <div className="csv-inline-form">
                  <span className="csv-modal-label">{t("JSON 结构")}</span>
                  <button
                    type="button"
                    className={`tool-btn ${jsonMode === "array" ? "is-active" : ""}`}
                    onClick={() => setJsonMode("array")}
                  >
                    {t("对象数组")}
                  </button>
                  <button
                    type="button"
                    className={`tool-btn ${jsonMode === "dict" ? "is-active" : ""}`}
                    onClick={() => setJsonMode("dict")}
                  >
                    {t("首列字典")}
                  </button>
                  {jsonMode === "dict" && (
                    <select
                      className="csv-modal-select"
                      value={primaryKeyCol}
                      onChange={(e) => setPrimaryKeyCol(e.target.value)}
                    >
                      {table.keys.map((key, idx) => (
                        <option key={key} value={key}>
                          {table.headers[idx]}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <label className="csv-check-item">
                  <input
                    type="checkbox"
                    checked={inferJsonTypes}
                    onChange={(e) => setInferJsonTypes(e.target.checked)}
                  />
                  <span>{t("自动推断数值与布尔类型（保留长整型 ID）")}</span>
                </label>
              </div>
            )}

            {format === "csv-excel" && (
              <label className="csv-check-item">
                <input
                  type="checkbox"
                  checked={excelBom}
                  onChange={(e) => setExcelBom(e.target.checked)}
                />
                <span>{t("Excel 兼容 UTF-8 BOM")}</span>
              </label>
            )}
          </div>

          <pre className="csv-export-preview">{previewSlice}</pre>
        </div>

        <div className="csv-modal-footer">
          {format !== "xlsx" && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={!hasExportPayload}
              onClick={() => void handleCopy()}
            >
              {copied ? <Check size={13} strokeWidth={2.2} /> : <Copy size={13} strokeWidth={1.9} />}
              <span>{copied ? t("已复制") : t("一键复制")}</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!hasExportPayload}
            onClick={() => void handleSaveFile()}
          >
            <Download size={13} strokeWidth={1.9} />
            <span>{t("导出文件…")}</span>
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ============================================================================
   5. Group By Column Aggregation Modal (Table + Pure SVG Bar / Pie Charts)
   ============================================================================ */

const CHART_COLORS = [
  "#3b82f6",
  "#10b981",
  "#f59e0b",
  "#8b5cf6",
  "#ec4899",
  "#06b6d4",
  "#f97316",
  "#84cc16",
  "#6366f1",
  "#14b8a6",
  "#ef4444",
  "#a855f7",
  "#64748b",
];

function escapeSvgText(text: string): string {
  return text
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function charVisualUnits(ch: string): number {
  const cp = ch.codePointAt(0) ?? 0;
  return cp > 0x2e7f ? 2 : 1;
}

function truncateChartLabel(label: string, maxUnits = 20): string {
  const chars = Array.from(label);
  let units = 0;
  let out = "";
  for (let i = 0; i < chars.length; i += 1) {
    const w = charVisualUnits(chars[i]);
    if (units + w > maxUnits - 1 && i < chars.length - 1) {
      return `${out}…`;
    }
    if (units + w > maxUnits) {
      return `${out}…`;
    }
    out += chars[i];
    units += w;
  }
  return out;
}

function donutCenterFontSize(text: string, base: number): number {
  const len = text.length;
  if (len > 12) return Math.max(9.5, base - 5);
  if (len > 9) return Math.max(10.5, base - 3);
  if (len > 7) return Math.max(12, base - 1.5);
  return base;
}

interface ChartDatum {
  label: string;
  rawValue: string;
  isEmpty: boolean;
  isOther?: boolean;
  value: number;
  count: number;
  ratio: number;
  color: string;
}

function buildStandaloneChartSvg(
  mode: "bar" | "pie",
  data: ChartDatum[],
  title: string,
  formatVal: (n: number) => string,
  hasNegative = false,
): string {
  if (mode === "bar") {
    const width = 720;
    const rowH = 30;
    const padTop = 44;
    const padBottom = 18;
    const labelW = 172;
    const valueW = 166;
    const barAreaW = width - labelW - valueW - 28;
    const height = padTop + data.length * rowH + padBottom;
    const safeValues = data.map((d) => (Number.isFinite(d.value) ? d.value : 0));
    const total = safeValues.reduce((acc, v) => acc + v, 0) || 1;
    const maxPos = Math.max(...safeValues.map((v) => (v > 0 ? v : 0)), 0);
    const maxNeg = Math.max(...safeValues.map((v) => (v < 0 ? -v : 0)), 0);
    const rawSpan = hasNegative ? maxPos + maxNeg : maxPos;
    const span = rawSpan > 0 ? rawSpan : 1;
    let zeroX = labelW;
    if (hasNegative) {
      if (maxPos > 0 && maxNeg > 0) {
        zeroX = Math.max(labelW + 4, Math.min(labelW + barAreaW - 4, labelW + (maxNeg / span) * barAreaW));
      } else if (maxNeg > 0) {
        zeroX = labelW + barAreaW;
      }
    }
    const leftRoom = Math.max(0, zeroX - labelW);
    const rightRoom = Math.max(0, labelW + barAreaW - zeroX);

    const rowsSvg = data
      .map((d, idx) => {
        const val = safeValues[idx];
        const y = padTop + idx * rowH;
        const pct = ((val / total) * 100).toFixed(1);
        const valueText = hasNegative ? formatVal(val) : `${formatVal(val)} (${pct}%)`;
        let rectX = labelW;
        let rectW = 0;
        let fill = d.color;
        if (hasNegative) {
          if (val > 0 && maxPos > 0 && rightRoom > 0) {
            rectX = zeroX;
            rectW = Math.min(rightRoom, Math.max(Math.min(4, rightRoom), (val / maxPos) * rightRoom));
          } else if (val < 0 && maxNeg > 0 && leftRoom > 0) {
            rectW = Math.min(leftRoom, Math.max(Math.min(4, leftRoom), (-val / maxNeg) * leftRoom));
            rectX = zeroX - rectW;
            fill = "#ef4444";
          }
        } else {
          rectW = val > 0 ? Math.min(barAreaW, Math.max(4, (val / span) * barAreaW)) : 0;
        }
        return `
  <g transform="translate(0,${y})">
    <text x="${labelW - 10}" y="19" text-anchor="end" font-size="12" fill="#334155">${escapeSvgText(truncateChartLabel(d.label, 20))}</text>
    <rect x="${labelW}" y="5" width="${barAreaW}" height="18" rx="4" fill="#f1f5f9"/>
    ${rectW > 0 ? `<rect x="${rectX.toFixed(1)}" y="5" width="${rectW.toFixed(1)}" height="18" rx="4" fill="${fill}"/>` : ""}
    <text x="${labelW + barAreaW + 10}" y="19" font-size="11.5" font-family="monospace" fill="#0f172a">${escapeSvgText(valueText)}</text>
  </g>`;
      })
      .join("");

    const zeroLineSvg = hasNegative
      ? `\n  <line x1="${zeroX.toFixed(1)}" y1="${padTop}" x2="${zeroX.toFixed(1)}" y2="${height - padBottom}" stroke="#94a3b8" stroke-width="1" stroke-dasharray="3,2"/>`
      : "";

    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="system-ui,-apple-system,sans-serif">
  <rect width="100%" height="100%" fill="#ffffff" rx="8"/>
  <text x="16" y="26" font-size="14" font-weight="600" fill="#0f172a">${escapeSvgText(title)}</text>${rowsSvg}${zeroLineSvg}
</svg>`;
  }

  // Pie / Donut SVG (strictly positive slices only)
  const positiveData = data.filter((d) => d.value > 0);
  const total = positiveData.reduce((acc, d) => acc + d.value, 0) || 1;
  const width = 680;
  const height = Math.max(300, 56 + positiveData.length * 24 + 16);
  const cx = 144;
  const cy = 165;
  const rOuter = 102;
  const rInner = 54;
  let angle = -Math.PI / 2;

  const slicesSvg = positiveData
    .map((d) => {
      const frac = d.value / total;
      const sweep = Math.max(0.001, frac * Math.PI * 2);
      if (frac >= 0.9999) {
        return `  <circle cx="${cx}" cy="${cy}" r="${(rOuter + rInner) / 2}" fill="none" stroke="${d.color}" stroke-width="${rOuter - rInner}"/>`;
      }
      const x1 = cx + rOuter * Math.cos(angle);
      const y1 = cy + rOuter * Math.sin(angle);
      const x2 = cx + rOuter * Math.cos(angle + sweep);
      const y2 = cy + rOuter * Math.sin(angle + sweep);
      const ix1 = cx + rInner * Math.cos(angle + sweep);
      const iy1 = cy + rInner * Math.sin(angle + sweep);
      const ix2 = cx + rInner * Math.cos(angle);
      const iy2 = cy + rInner * Math.sin(angle);
      const large = sweep > Math.PI ? 1 : 0;
      angle += sweep;
      const path = `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${rOuter} ${rOuter} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} L ${ix1.toFixed(2)} ${iy1.toFixed(2)} A ${rInner} ${rInner} 0 ${large} 0 ${ix2.toFixed(2)} ${iy2.toFixed(2)} Z`;
      return `  <path d="${path}" fill="${d.color}" stroke="#ffffff" stroke-width="1.5"/>`;
    })
    .join("\n");

  const legendSvg = positiveData
    .map((d, idx) => {
      const y = 58 + idx * 24;
      const pct = ((d.value / total) * 100).toFixed(1);
      return `  <g transform="translate(282,${y})">
    <rect x="0" y="0" width="12" height="12" rx="3" fill="${d.color}"/>
    <text x="18" y="10" font-size="12" fill="#334155">${escapeSvgText(truncateChartLabel(d.label, 20))}</text>
    <text x="382" y="10" text-anchor="end" font-size="11.5" font-family="monospace" fill="#0f172a">${escapeSvgText(`${formatVal(d.value)} (${pct}%)`)}</text>
  </g>`;
    })
    .join("\n");

  const totalLabel = formatVal(total);
  const centerFontSize = donutCenterFontSize(totalLabel, 13);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="system-ui,-apple-system,sans-serif">
  <rect width="100%" height="100%" fill="#ffffff" rx="8"/>
  <text x="16" y="28" font-size="14" font-weight="600" fill="#0f172a">${escapeSvgText(title)}</text>
${slicesSvg}
  <text x="${cx}" y="${cy + 5}" text-anchor="middle" font-size="${centerFontSize}" font-weight="600" fill="#0f172a">${escapeSvgText(totalLabel)}</text>
${legendSvg}
</svg>`;
}

export interface CsvGroupByModalProps {
  table: CsvTable;
  rows: CsvGridRow[];
  initialGroupColKey?: string;
  onFilterByValue: (colKey: string, value: string, isEmpty: boolean) => void;
  onNotify?: (message: string, tone?: "info" | "success" | "warning") => void;
  onClose: () => void;
  t: Translator;
}

export function CsvGroupByModal({
  table,
  rows,
  initialGroupColKey,
  onFilterByValue,
  onNotify,
  onClose,
  t,
}: CsvGroupByModalProps) {
  const [groupColKey, setGroupColKey] = useState(
    initialGroupColKey && table.keys.includes(initialGroupColKey)
      ? initialGroupColKey
      : table.keys[0] ?? "",
  );
  const [metricColKey, setMetricColKey] = useState("");
  const [viewMode, setViewMode] = useState<"table" | "bar" | "pie">("table");
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  useEffect(() => {
    setHoveredIdx(null);
  }, [groupColKey, metricColKey, viewMode]);

  const buckets = useMemo(
    () => computeCsvGroupBy(rows, groupColKey, metricColKey || undefined),
    [groupColKey, metricColKey, rows],
  );

  const useSumMetric = useMemo(
    () =>
      Boolean(metricColKey) &&
      buckets.some((b) => typeof b.sum === "number" && Number.isFinite(b.sum)),
    [buckets, metricColKey],
  );

  const chartData = useMemo<ChartDatum[]>(() => {
    const scored = buckets
      .map((b) => {
        const rawVal = useSumMetric ? (b.sum ?? 0) : b.count;
        return {
          label: b.isEmpty ? "∅ (NULL / Empty)" : b.value,
          rawValue: b.value,
          isEmpty: b.isEmpty,
          value: Number.isFinite(rawVal) ? rawVal : 0,
          count: b.count,
        };
      })
      .sort((a, b) => Math.abs(b.value) - Math.abs(a.value) || b.value - a.value);

    const MAX_SLICES = 12;
    const head = scored.slice(0, MAX_SLICES);
    const tail = scored.slice(MAX_SLICES);
    const merged: ChartDatum[] = head.map((item, idx) => ({
      ...item,
      ratio: 0,
      color: CHART_COLORS[idx % CHART_COLORS.length],
    }));
    if (tail.length > 0) {
      const otherValRaw = tail.reduce((acc, item) => acc + item.value, 0);
      const otherVal = Number.isFinite(otherValRaw) ? otherValRaw : 0;
      const otherCount = tail.reduce((acc, item) => acc + item.count, 0);
      if (otherVal !== 0 || !useSumMetric) {
        merged.push({
          label: t("其他 ({count} 项)", { count: tail.length }),
          rawValue: "",
          isEmpty: false,
          isOther: true,
          value: otherVal,
          count: otherCount,
          ratio: 0,
          color: CHART_COLORS[12],
        });
      }
    }
    const visibleHasNeg = merged.some((d) => d.value < 0);
    const visibleTotalRaw = merged.reduce(
      (acc, d) => acc + (visibleHasNeg ? Math.abs(d.value) : d.value),
      0,
    );
    const visibleTotal = Number.isFinite(visibleTotalRaw) && visibleTotalRaw > 0 ? visibleTotalRaw : 1;
    return merged.map((d) => ({
      ...d,
      ratio: (visibleHasNeg ? Math.abs(d.value) : d.value) / visibleTotal,
    }));
  }, [buckets, t, useSumMetric]);

  const hasNegativeBar = useMemo(
    () => chartData.some((d) => d.value < 0),
    [chartData],
  );

  const excludedPieCount = useMemo(
    () =>
      buckets.filter((b) => {
        const rawVal = useSumMetric ? (b.sum ?? 0) : b.count;
        return !Number.isFinite(rawVal) || rawVal <= 0;
      }).length,
    [buckets, useSumMetric],
  );

  const pieData = useMemo<ChartDatum[]>(() => {
    const positives = buckets
      .map((b) => {
        const rawVal = useSumMetric ? (b.sum ?? 0) : b.count;
        return {
          label: b.isEmpty ? "∅ (NULL / Empty)" : b.value,
          rawValue: b.value,
          isEmpty: b.isEmpty,
          value: Number.isFinite(rawVal) ? rawVal : 0,
          count: b.count,
        };
      })
      .filter((item) => item.value > 0)
      .sort((a, b) => b.value - a.value);
    const pieTotal = positives.reduce((acc, d) => acc + d.value, 0);
    if (!Number.isFinite(pieTotal) || pieTotal <= 0) return [];
    const MAX_SLICES = 12;
    const head = positives.slice(0, MAX_SLICES);
    const tail = positives.slice(MAX_SLICES);
    const result: ChartDatum[] = head.map((item, idx) => ({
      ...item,
      ratio: item.value / pieTotal,
      color: CHART_COLORS[idx % CHART_COLORS.length],
    }));
    if (tail.length > 0) {
      const otherValRaw = tail.reduce((acc, item) => acc + item.value, 0);
      const otherVal = Number.isFinite(otherValRaw) ? otherValRaw : 0;
      const otherCount = tail.reduce((acc, item) => acc + item.count, 0);
      if (otherVal > 0) {
        result.push({
          label: t("其他 ({count} 项)", { count: tail.length }),
          rawValue: "",
          isEmpty: false,
          isOther: true,
          value: otherVal,
          count: otherCount,
          ratio: otherVal / pieTotal,
          color: CHART_COLORS[12],
        });
      }
    }
    return result;
  }, [buckets, t, useSumMetric]);

  const maxCount = buckets[0]?.count ?? 1;
  const maxPosVal = Math.max(...chartData.map((d) => (d.value > 0 ? d.value : 0)), 0);
  const maxNegVal = Math.max(...chartData.map((d) => (d.value < 0 ? -d.value : 0)), 0);
  const rawBarSpan = hasNegativeBar ? maxPosVal + maxNegVal : maxPosVal;
  const barSpan = rawBarSpan > 0 ? rawBarSpan : 1;
  const totalPieVal = pieData.reduce((acc, d) => acc + d.value, 0) || 1;
  const formatNum = (n: number) =>
    Number.isInteger(n)
      ? n.toLocaleString()
      : Math.abs(n) > 0 && Math.abs(n) < 0.01
        ? n.toPrecision(3)
        : n.toFixed(2);

  const groupHeader =
    table.headers[table.keys.indexOf(groupColKey)] || groupColKey;
  const metricHeader = metricColKey
    ? table.headers[table.keys.indexOf(metricColKey)] || metricColKey
    : "";

  const canExportCurrentChart =
    (viewMode === "bar" && chartData.length > 0) || (viewMode === "pie" && pieData.length > 0);

  const handleExportSvg = async () => {
    if (viewMode === "table" || !canExportCurrentChart) return;
    const chartTitle = useSumMetric
      ? `${groupHeader} · SUM(${metricHeader})`
      : `${groupHeader} · ${t("行数")}`;
    const svgContent = buildStandaloneChartSvg(
      viewMode,
      viewMode === "pie" ? pieData : chartData,
      chartTitle,
      formatNum,
      viewMode === "bar" && hasNegativeBar,
    );
    try {
      const saved = await saveExportedTextFile({
        title: t("导出图表 SVG"),
        defaultPath: `${groupHeader.replace(/[^\w\u4e00-\u9fff-]+/g, "_") || "chart"}-${viewMode}.svg`,
        filterName: "SVG",
        extensions: ["svg"],
        content: svgContent,
      });
      if (saved) {
        onNotify?.(t("已导出图表：{name}", { name: baseName(saved) }), "success");
      }
    } catch (err) {
      onNotify?.(
        t("导出失败：{reason}", { reason: err instanceof Error ? err.message : String(err) }),
        "warning",
      );
    }
  };

  return (
    <Modal onClose={onClose}>
      <div
        className="csv-modal-dialog csv-groupby-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t("按列分组聚合统计")}
      >
        <div className="csv-modal-header">
          <div className="csv-modal-title">
            <SlidersHorizontal size={15} strokeWidth={2} />
            <h2>{t("按列分组聚合统计")}</h2>
          </div>
          <div className="csv-modal-header-actions">
            <div className="csv-chart-mode-tabs" role="tablist" aria-label={t("视图切换")}>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === "table"}
                className={`tool-btn ${viewMode === "table" ? "is-active" : ""}`}
                onClick={() => setViewMode("table")}
              >
                <Table size={12.5} strokeWidth={1.9} />
                <span>{t("表格")}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === "bar"}
                className={`tool-btn ${viewMode === "bar" ? "is-active" : ""}`}
                onClick={() => setViewMode("bar")}
              >
                <BarChart3 size={12.5} strokeWidth={1.9} />
                <span>{t("柱状图")}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === "pie"}
                className={`tool-btn ${viewMode === "pie" ? "is-active" : ""}`}
                onClick={() => setViewMode("pie")}
              >
                <PieChart size={12.5} strokeWidth={1.9} />
                <span>{t("饼图")}</span>
              </button>
            </div>
            {canExportCurrentChart && (
              <button
                type="button"
                className="tool-btn"
                title={t("导出当前图表为 SVG 矢量图")}
                onClick={() => void handleExportSvg()}
              >
                <Download size={12.5} strokeWidth={1.9} />
                <span>{t("导出 SVG")}</span>
              </button>
            )}
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              aria-label={t("关闭")}
              onClick={onClose}
            >
              <X size={15} strokeWidth={2} />
            </button>
          </div>
        </div>

        <div className="csv-groupby-controls">
          <label className="csv-groupby-field">
            <span>{t("分组列")}</span>
            <select value={groupColKey} onChange={(e) => setGroupColKey(e.target.value)}>
              {table.keys.map((key, idx) => (
                <option key={key} value={key}>
                  {table.headers[idx] || key}
                </option>
              ))}
            </select>
          </label>
          <label className="csv-groupby-field">
            <span>{t("统计数值列（可选）")}</span>
            <select value={metricColKey} onChange={(e) => setMetricColKey(e.target.value)}>
              <option value="">{t("仅计数（不聚合数值）")}</option>
              {table.keys.map((key, idx) => (
                <option key={key} value={key}>
                  {table.headers[idx] || key}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="csv-groupby-hint">
          {t("点击任意分组可快速筛选回主表格")} · {buckets.length} / {rows.length}
          {viewMode !== "table" && useSumMetric ? ` · SUM(${metricHeader})` : ""}
          {viewMode === "pie" && excludedPieCount > 0
            ? ` · ${t("已排除 {count} 个非正分组", { count: excludedPieCount })}`
            : ""}
        </div>

        {viewMode === "table" ? (
          <div className="csv-groupby-list">
            <table className="csv-groupby-table">
              <thead>
                <tr>
                  <th>{t("分组值")}</th>
                  <th className="is-num">{t("行数")}</th>
                  <th className="is-num">{t("占比")}</th>
                  {metricColKey && <th className="is-num">SUM</th>}
                  {metricColKey && <th className="is-num">AVG</th>}
                </tr>
              </thead>
              <tbody>
                {buckets.slice(0, 200).map((b, idx) => (
                  <tr
                    key={`${b.value}-${idx}`}
                    onClick={() => {
                      onFilterByValue(groupColKey, b.value, b.isEmpty);
                      onClose();
                    }}
                  >
                    <td>
                      <div className="csv-groupby-val-cell">
                        <span className={b.isEmpty ? "is-muted" : ""}>
                          {b.isEmpty ? "∅ (NULL / Empty)" : b.value}
                        </span>
                        <div className="csv-groupby-bar-track">
                          <div
                            className="csv-groupby-bar-fill"
                            style={{ width: `${Math.max(4, (b.count / maxCount) * 100)}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="is-num">{b.count.toLocaleString()}</td>
                    <td className="is-num">{(b.ratio * 100).toFixed(1)}%</td>
                    {metricColKey && (
                      <td className="is-num">
                        {b.sum !== undefined ? formatNum(b.sum) : "—"}
                      </td>
                    )}
                    {metricColKey && (
                      <td className="is-num">
                        {b.avg !== undefined ? formatNum(b.avg) : "—"}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : viewMode === "bar" ? (
          <div className="csv-chart-stage" data-testid="csv-groupby-bar-chart">
            {chartData.length === 0 ? (
              <div className="editor-empty">{t("暂无可绘制的统计数据")}</div>
            ) : (
              <svg
                className="csv-svg-bar-chart"
                viewBox={`0 0 680 ${Math.max(120, chartData.length * 32 + 16)}`}
                role="img"
                aria-label={t("柱状图")}
              >
                {(() => {
                  const barX = 168;
                  const barMaxW = 312;
                  let zeroX = barX;
                  if (hasNegativeBar) {
                    if (maxPosVal > 0 && maxNegVal > 0) {
                      zeroX = Math.max(
                        barX + 4,
                        Math.min(barX + barMaxW - 4, barX + (maxNegVal / barSpan) * barMaxW),
                      );
                    } else if (maxNegVal > 0) {
                      zeroX = barX + barMaxW;
                    }
                  }
                  const leftRoom = Math.max(0, zeroX - barX);
                  const rightRoom = Math.max(0, barX + barMaxW - zeroX);
                  return (
                    <>
                      {chartData.map((d, idx) => {
                        const y = 8 + idx * 32;
                        let rectX = barX;
                        let barW = 0;
                        let barFill = d.color;
                        if (hasNegativeBar) {
                          if (d.value > 0 && maxPosVal > 0 && rightRoom > 0) {
                            rectX = zeroX;
                            barW = Math.min(
                              rightRoom,
                              Math.max(Math.min(4, rightRoom), (d.value / maxPosVal) * rightRoom),
                            );
                          } else if (d.value < 0 && maxNegVal > 0 && leftRoom > 0) {
                            barW = Math.min(
                              leftRoom,
                              Math.max(Math.min(4, leftRoom), (-d.value / maxNegVal) * leftRoom),
                            );
                            rectX = zeroX - barW;
                            barFill = "#ef4444";
                          }
                        } else {
                          barW =
                            d.value > 0
                              ? Math.min(barMaxW, Math.max(4, (d.value / barSpan) * barMaxW))
                              : 0;
                        }
                        const isHovered = hoveredIdx === idx;
                        const valDisplay = hasNegativeBar
                          ? formatNum(d.value)
                          : `${formatNum(d.value)} (${(d.ratio * 100).toFixed(1)}%)`;
                        return (
                          <g
                            key={`${d.label}-${idx}`}
                            className={`csv-chart-hit ${d.isOther ? "is-other" : ""} ${isHovered ? "is-hovered" : ""}`}
                            transform={`translate(0, ${y})`}
                            onMouseEnter={() => setHoveredIdx(idx)}
                            onMouseLeave={() => setHoveredIdx(null)}
                            onClick={() => {
                              if (d.isOther) return;
                              onFilterByValue(groupColKey, d.rawValue, d.isEmpty);
                              onClose();
                            }}
                          >
                            <title>{`${d.label}: ${valDisplay}`}</title>
                            <text x="158" y="18" textAnchor="end" className="csv-chart-label">
                              {truncateChartLabel(d.label, 20)}
                            </text>
                            <rect
                              x={barX}
                              y="4"
                              width={barMaxW}
                              height="20"
                              rx="5"
                              className="csv-chart-track"
                            />
                            {barW > 0 && (
                              <rect
                                x={rectX}
                                y="4"
                                width={barW}
                                height="20"
                                rx="5"
                                fill={barFill}
                                opacity={hoveredIdx === null || isHovered ? 0.92 : 0.45}
                              />
                            )}
                            <text x={barX + barMaxW + 10} y="18" className="csv-chart-value">
                              {valDisplay}
                            </text>
                          </g>
                        );
                      })}
                      {hasNegativeBar && (
                        <line
                          x1={zeroX}
                          y1={6}
                          x2={zeroX}
                          y2={Math.max(114, chartData.length * 32 + 10)}
                          stroke="var(--border-default)"
                          strokeWidth="1"
                          strokeDasharray="3,2"
                        />
                      )}
                    </>
                  );
                })()}
              </svg>
            )}
          </div>
        ) : (
          <div className="csv-chart-stage is-pie" data-testid="csv-groupby-pie-chart">
            {pieData.length === 0 ? (
              <div className="editor-empty">
                {useSumMetric && chartData.length > 0
                  ? t("饼图仅支持正数占比，请切换到柱状图或取消选择数值列")
                  : t("暂无可绘制的统计数据")}
              </div>
            ) : (
              <div className="csv-pie-layout">
                <svg className="csv-svg-pie-chart" viewBox="0 0 240 240" role="img" aria-label={t("饼图")}>
                  {(() => {
                    const cx = 120;
                    const cy = 120;
                    const rOut = 98;
                    const rIn = 52;
                    let angle = -Math.PI / 2;
                    return pieData.map((d, idx) => {
                      const frac = d.value / totalPieVal;
                      const sweep = Math.max(0.001, frac * Math.PI * 2);
                      const isHovered = hoveredIdx === idx;
                      const rOuterEff = isHovered ? rOut + 5 : rOut;
                      if (frac >= 0.9999) {
                        return (
                          <circle
                            key={`${d.label}-${idx}`}
                            cx={cx}
                            cy={cy}
                            r={(rOuterEff + rIn) / 2}
                            fill="none"
                            stroke={d.color}
                            strokeWidth={rOuterEff - rIn}
                            className="csv-chart-hit"
                            opacity={hoveredIdx === null || isHovered ? 0.94 : 0.45}
                            onMouseEnter={() => setHoveredIdx(idx)}
                            onMouseLeave={() => setHoveredIdx(null)}
                            onClick={() => {
                              if (d.isOther) return;
                              onFilterByValue(groupColKey, d.rawValue, d.isEmpty);
                              onClose();
                            }}
                          >
                            <title>{`${d.label}: ${formatNum(d.value)} (${(d.ratio * 100).toFixed(1)}%)`}</title>
                          </circle>
                        );
                      }
                      const x1 = cx + rOuterEff * Math.cos(angle);
                      const y1 = cy + rOuterEff * Math.sin(angle);
                      const x2 = cx + rOuterEff * Math.cos(angle + sweep);
                      const y2 = cy + rOuterEff * Math.sin(angle + sweep);
                      const ix1 = cx + rIn * Math.cos(angle + sweep);
                      const iy1 = cy + rIn * Math.sin(angle + sweep);
                      const ix2 = cx + rIn * Math.cos(angle);
                      const iy2 = cy + rIn * Math.sin(angle);
                      const large = sweep > Math.PI ? 1 : 0;
                      angle += sweep;
                      const pathD = `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${rOuterEff} ${rOuterEff} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} L ${ix1.toFixed(2)} ${iy1.toFixed(2)} A ${rIn} ${rIn} 0 ${large} 0 ${ix2.toFixed(2)} ${iy2.toFixed(2)} Z`;
                      return (
                        <path
                          key={`${d.label}-${idx}`}
                          d={pathD}
                          fill={d.color}
                          className="csv-chart-slice"
                          opacity={hoveredIdx === null || isHovered ? 0.94 : 0.45}
                          onMouseEnter={() => setHoveredIdx(idx)}
                          onMouseLeave={() => setHoveredIdx(null)}
                          onClick={() => {
                            if (d.isOther) return;
                            onFilterByValue(groupColKey, d.rawValue, d.isEmpty);
                            onClose();
                          }}
                        >
                          <title>{`${d.label}: ${formatNum(d.value)} (${(d.ratio * 100).toFixed(1)}%)`}</title>
                        </path>
                      );
                    });
                  })()}
                  {(() => {
                    const centerText = formatNum(
                      hoveredIdx !== null && pieData[hoveredIdx]
                        ? pieData[hoveredIdx].value
                        : totalPieVal,
                    );
                    return (
                      <text
                        x="120"
                        y="116"
                        textAnchor="middle"
                        className="csv-pie-center-val"
                        style={{ fontSize: `${donutCenterFontSize(centerText, 15)}px` }}
                      >
                        {centerText}
                      </text>
                    );
                  })()}
                  <text x="120" y="134" textAnchor="middle" className="csv-pie-center-sub">
                    {hoveredIdx !== null && pieData[hoveredIdx]
                      ? `${(pieData[hoveredIdx].ratio * 100).toFixed(1)}%`
                      : t("总计")}
                  </text>
                </svg>

                <div className="csv-pie-legend">
                  {pieData.map((d, idx) => (
                    <button
                      key={`${d.label}-${idx}`}
                      type="button"
                      disabled={Boolean(d.isOther)}
                      className={`csv-pie-legend-item ${hoveredIdx === idx ? "is-hovered" : ""}`}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      onClick={() => {
                        if (d.isOther) return;
                        onFilterByValue(groupColKey, d.rawValue, d.isEmpty);
                        onClose();
                      }}
                    >
                      <span className="csv-pie-dot" style={{ background: d.color }} />
                      <span className="csv-pie-legend-label">{d.label}</span>
                      <span className="csv-pie-legend-num">
                        {formatNum(d.value)} · {(d.ratio * 100).toFixed(1)}%
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

/* ============================================================================
   6. Excel Cross-Sheet Diff Modal (Sheet A vs Sheet B)
   ============================================================================ */

export interface XlsxSheetDiffModalProps {
  sheets: XlsxWorkbookSheet[];
  activeSheetName?: string;
  hasHeader: boolean;
  locale: Locale;
  onClose: () => void;
  t: Translator;
}

export function XlsxSheetDiffModal({
  sheets,
  activeSheetName,
  hasHeader,
  locale,
  onClose,
  t,
}: XlsxSheetDiffModalProps) {
  const initialLeft =
    activeSheetName && sheets.some((s) => s.name === activeSheetName)
      ? activeSheetName
      : sheets[0]?.name ?? "";
  const initialRight =
    sheets.find((s) => s.name !== initialLeft)?.name ?? sheets[1]?.name ?? initialLeft;

  const [leftName, setLeftName] = useState(initialLeft);
  const [rightName, setRightName] = useState(initialRight);
  const [keyHeader, setKeyHeader] = useState<string | null | undefined>(undefined);
  const [onlyChanges, setOnlyChanges] = useState(true);

  useEffect(() => {
    const hasLeft = sheets.some((s) => s.name === leftName);
    const hasRight = sheets.some((s) => s.name === rightName);
    if (!hasLeft) {
      const nextLeft = sheets[0]?.name ?? "";
      setLeftName(nextLeft);
      if (!hasRight || rightName === nextLeft) {
        setRightName(sheets.find((s) => s.name !== nextLeft)?.name ?? nextLeft);
      }
      setKeyHeader(undefined);
    } else if (!hasRight) {
      setRightName(sheets.find((s) => s.name !== leftName)?.name ?? leftName);
      setKeyHeader(undefined);
    }
  }, [leftName, rightName, sheets]);

  const diff = useMemo(() => {
    const leftSheet = sheets.find((s) => s.name === leftName);
    const rightSheet = sheets.find((s) => s.name === rightName);
    if (!leftSheet || !rightSheet) return null;
    const leftTable = parseCsvTable(leftSheet.csv, hasHeader, locale, ",");
    const rightTable = parseCsvTable(rightSheet.csv, hasHeader, locale, ",");
    return computeCsvTableDiff(leftTable, rightTable, keyHeader);
  }, [hasHeader, keyHeader, leftName, locale, rightName, sheets]);

  const visibleRows = useMemo(() => {
    if (!diff) return [];
    return onlyChanges ? diff.rows.filter((r) => r.status !== "same") : diff.rows;
  }, [diff, onlyChanges]);

  const addedColSet = useMemo(() => new Set(diff?.addedCols ?? []), [diff]);
  const removedColSet = useMemo(() => new Set(diff?.removedCols ?? []), [diff]);

  const isIdentical = Boolean(
    diff &&
      diff.addedRows === 0 &&
      diff.removedRows === 0 &&
      diff.modifiedRows === 0 &&
      diff.addedCols.length === 0 &&
      diff.removedCols.length === 0,
  );

  return (
    <Modal onClose={onClose}>
      <div
        className="csv-modal-dialog is-wide xlsx-sheet-diff-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t("工作表跨表对比")}
      >
        <div className="csv-modal-header">
          <div className="csv-modal-title">
            <GitCompareArrows size={15} strokeWidth={2} />
            <h2>{t("工作表跨表对比")}</h2>
          </div>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            aria-label={t("关闭")}
            onClick={onClose}
          >
            <X size={15} strokeWidth={2} />
          </button>
        </div>

        <div className="csv-groupby-controls xlsx-sheet-diff-controls">
          <label className="csv-groupby-field">
            <span>{t("基准工作表 (A)")}</span>
            <select
              value={leftName}
              onChange={(e) => {
                setLeftName(e.target.value);
                setKeyHeader(undefined);
              }}
            >
              {sheets.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="csv-groupby-field">
            <span>{t("目标工作表 (B)")}</span>
            <select
              value={rightName}
              onChange={(e) => {
                setRightName(e.target.value);
                setKeyHeader(undefined);
              }}
            >
              {sheets.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          {diff && (
            <label className="csv-groupby-field">
              <span>{t("对齐方式")}</span>
              <select
                value={diff.activeKeyHeader ?? "__row__"}
                onChange={(e) => {
                  const v = e.target.value;
                  setKeyHeader(v === "__row__" ? null : v);
                }}
              >
                <option value="__row__">{t("按行号对齐")}</option>
                {diff.sharedKeyCandidates.map((col) => (
                  <option key={col} value={col}>
                    {t("按主键「{col}」对齐", { col })}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="csv-check-item xlsx-sheet-diff-toggle">
            <input
              type="checkbox"
              checked={onlyChanges}
              onChange={(e) => setOnlyChanges(e.target.checked)}
            />
            <span>{t("仅看差异")}</span>
          </label>
        </div>

        {diff && (
          <div className="csv-groupby-hint">
            {t("新增 {added} 行 · 删除 {removed} 行 · 修改 {modified} 行（{cells} 格）", {
              added: diff.addedRows,
              removed: diff.removedRows,
              modified: diff.modifiedRows,
              cells: diff.modifiedCells,
            })}
          </div>
        )}

        <div className="csv-table-diff-wrap xlsx-sheet-diff-body" data-testid="xlsx-sheet-diff">
          {!diff ? (
            <div className="editor-empty">
              <p>{t("请选择两张有效的工作表进行对比")}</p>
            </div>
          ) : isIdentical ? (
            <div className="editor-empty">
              <div className="editor-empty-icon">
                <CheckCircle2 size={24} strokeWidth={1.8} />
              </div>
              <p>{t("两张工作表内容完全一致")}</p>
            </div>
          ) : (
            <>
              <table className="csv-diff-table" role="table">
                <thead>
                  <tr>
                    <th>#</th>
                    {diff.headers.map((header) => (
                      <th
                        key={header}
                        className={
                          addedColSet.has(header)
                            ? "is-added"
                            : removedColSet.has(header)
                              ? "is-removed"
                              : ""
                        }
                      >
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.slice(0, 500).map((row, idx) => (
                    <tr key={`${row.rowKeyLabel}-${idx}`} className={`is-${row.status}`}>
                      <td className="csv-row-num-cell">
                        {row.status === "added"
                          ? `+${row.rightRowNumber ?? ""}`
                          : row.status === "removed"
                            ? `-${row.leftRowNumber ?? ""}`
                            : row.leftRowNumber ?? idx + 1}
                      </td>
                      {row.cells.map((cell) => (
                        <td key={cell.header} className={`csv-diff-cell is-${cell.status}`}>
                          {cell.status === "modified" ? (
                            <>
                              <span className="csv-diff-old">{cell.leftValue || "∅"}</span>
                              <span className="csv-diff-arrow">→</span>
                              <span className="csv-diff-new">{cell.rightValue || "∅"}</span>
                            </>
                          ) : cell.status === "removed" ? (
                            cell.leftValue
                          ) : (
                            cell.rightValue
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {visibleRows.length > 500 && (
                <div className="xlsx-sheet-diff-truncated">
                  {t("差异行数较多，仅展示前 {shown} / {total} 行", {
                    shown: 500,
                    total: visibleRows.length,
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
