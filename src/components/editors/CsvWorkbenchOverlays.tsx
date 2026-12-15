import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Columns3,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import type { CsvGridRow, CsvTable, FileEncoding } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { sanitizeWorksheetTitle, serializeCsv } from "../../lib/csv";
import { stripGodotBbcodeToPlainText } from "../../lib/bbcode";
import { saveExportedBinaryFile, saveExportedTextFile } from "../../lib/desktop";
import { baseName } from "../../lib/paths";
import {
  addCsvColumn,
  batchReplaceCsvCells,
  computeCsvGroupBy,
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
                        title={t("向左移动")}
                        aria-label={t("向左移动")}
                        disabled={idx === 0}
                        onClick={() => onChangeTable(moveCsvColumn(table, idx, idx - 1))}
                      >
                        <ArrowUp size={13} strokeWidth={2} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn-sm"
                        title={t("向右移动")}
                        aria-label={t("向右移动")}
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
    };
    return serializeCsv(visibleTable, sourceRows, hasHeader, ",");
  }, [batchSize, format, hasHeader, inferJsonTypes, jsonMode, primaryKeyCol, sourceRows, t, table, tableName, visibleColKeys]);

  const previewSlice = useMemo(() => {
    const lines = outputText.split("\n");
    return lines.length > 60 ? `${lines.slice(0, 60).join("\n")}\n... (+${lines.length - 60} lines)` : outputText;
  }, [outputText]);

  const handleCopy = async () => {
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
            <button type="button" className="btn btn-sm" onClick={() => void handleCopy()}>
              {copied ? <Check size={13} strokeWidth={2.2} /> : <Copy size={13} strokeWidth={1.9} />}
              <span>{copied ? t("已复制") : t("一键复制")}</span>
            </button>
          )}
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleSaveFile()}>
            <Download size={13} strokeWidth={1.9} />
            <span>{t("导出文件…")}</span>
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ============================================================================
   5. Group By Column Aggregation Modal
   ============================================================================ */

export interface CsvGroupByModalProps {
  table: CsvTable;
  rows: CsvGridRow[];
  initialGroupColKey?: string;
  onFilterByValue: (colKey: string, value: string, isEmpty: boolean) => void;
  onClose: () => void;
  t: Translator;
}

export function CsvGroupByModal({
  table,
  rows,
  initialGroupColKey,
  onFilterByValue,
  onClose,
  t,
}: CsvGroupByModalProps) {
  const [groupColKey, setGroupColKey] = useState(
    initialGroupColKey && table.keys.includes(initialGroupColKey)
      ? initialGroupColKey
      : table.keys[0] ?? "",
  );
  const [metricColKey, setMetricColKey] = useState("");

  const buckets = useMemo(
    () => computeCsvGroupBy(rows, groupColKey, metricColKey || undefined),
    [groupColKey, metricColKey, rows],
  );

  const maxCount = buckets[0]?.count ?? 1;
  const formatNum = (n: number) =>
    Number.isInteger(n) ? n.toLocaleString() : n.toFixed(2);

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
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            aria-label={t("关闭")}
            onClick={onClose}
          >
            <X size={15} strokeWidth={2} />
          </button>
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
        </div>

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
      </div>
    </Modal>
  );
}
