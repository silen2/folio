import { Fragment, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  FileSpreadsheet,
  Folder,
  Languages,
  MapPin,
  Play,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import type { FileNode } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { relativePath, samePath } from "../../lib/paths";
import {
  BBCODE_EFFECT_TAGS,
  extractPlaythroughStep,
  parseGodotBbcode,
  sanitizeBbcodeColor,
  type BbcodeNode,
  type CsvBindingConfig,
  type CsvFolderTarget,
  type DialogueGraphAnalysis,
  type LocalizationEntry,
  type LocalizationIndex,
} from "../../lib/godotLocalization";
import { Modal } from "../overlays/Modal";

/* ============================================================================
   1. Godot RichTextLabel BBCode Dual-Mode Renderer
   ============================================================================ */

function renderBbcodeNodes(nodes: BbcodeNode[], keyPrefix = "bb"): ReactNode {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (node.type === "text") {
      return <Fragment key={key}>{node.text}</Fragment>;
    }
    if (node.type === "linebreak") {
      return <span key={key} className="godot-bb-br">↵</span>;
    }
    if (node.type === "hr") {
      return <span key={key} className="godot-bb-hr" role="separator" aria-hidden="true" />;
    }
    if (node.type === "tab") {
      return <span key={key} className="godot-bb-tab" aria-hidden="true">{"\u00A0\u00A0\u00A0\u00A0"}</span>;
    }
    if (node.type === "var") {
      return (
        <span key={key} className="godot-bb-var">
          {node.raw}
        </span>
      );
    }

    const children = renderBbcodeNodes(node.children, key);
    const { tag, arg } = node;

    if (tag === "b") return <strong key={key}>{children}</strong>;
    if (tag === "i") return <em key={key}>{children}</em>;
    if (tag === "u") return <u key={key}>{children}</u>;
    if (tag === "s") return <s key={key}>{children}</s>;
    if (tag === "code") return <code key={key} className="godot-bb-code">{children}</code>;

    if (tag === "color" || tag === "fgcolor") {
      const safeColor = sanitizeBbcodeColor(arg);
      return (
        <span key={key} style={safeColor ? { color: safeColor } : undefined}>
          {children}
        </span>
      );
    }

    if (tag === "bgcolor") {
      const safeBg = sanitizeBbcodeColor(arg);
      return (
        <span
          key={key}
          className="godot-bb-bgcolor"
          style={safeBg ? { backgroundColor: safeBg } : undefined}
        >
          {children}
        </span>
      );
    }

    if (tag === "font_size") {
      const parsedSize = arg ? Number.parseInt(arg, 10) : NaN;
      const style: CSSProperties | undefined =
        Number.isFinite(parsedSize) && parsedSize >= 8 && parsedSize <= 48
          ? { fontSize: `${Math.min(1.45, Math.max(0.75, parsedSize / 16))}em` }
          : undefined;
      return (
        <span key={key} style={style}>
          {children}
        </span>
      );
    }

    if (BBCODE_EFFECT_TAGS.has(tag)) {
      return (
        <span key={key} className={`godot-bb-fx is-fx-${tag}`}>
          <span className="godot-bb-fx-badge">{tag}</span>
          {children}
        </span>
      );
    }

    return <span key={key}>{children}</span>;
  });
}

export function GodotBbcodeView({
  text,
  mode,
  compact = false,
  t,
}: {
  text: string;
  mode: "rendered" | "raw";
  compact?: boolean;
  t: Translator;
}) {
  const parsed = useMemo(() => parseGodotBbcode(text), [text]);

  if (mode === "raw") {
    return (
      <span className={`godot-bb-raw ${compact ? "is-compact" : ""}`}>
        <code>{text}</code>
        {parsed.errors.length > 0 && (
          <span
            className="godot-bb-err-dot"
            title={t("BBCode 标签异常：{reason}", { reason: parsed.errors.join("; ") })}
          >
            <AlertTriangle size={11} strokeWidth={2.2} />
          </span>
        )}
      </span>
    );
  }

  return (
    <span className={`godot-bb-rendered ${compact ? "is-compact" : ""}`}>
      {renderBbcodeNodes(parsed.nodes)}
      {parsed.errors.length > 0 && (
        <span
          className="godot-bb-err-dot"
          title={t("BBCode 标签异常：{reason}", { reason: parsed.errors.join("; ") })}
        >
          <AlertTriangle size={11} strokeWidth={2.2} />
        </span>
      )}
    </span>
  );
}

/* ============================================================================
   2. Workspace CSV Binding Modal (Single, Multi-CSV & Folder Aggregation)
   ============================================================================ */

export interface CsvBindingModalProps {
  workspaceRoot?: string;
  csvFiles: FileNode[];
  csvFolders: CsvFolderTarget[];
  config: CsvBindingConfig;
  locIndex: LocalizationIndex | null;
  onChangeConfig: (next: CsvBindingConfig) => void;
  onClose: () => void;
  t: Translator;
}

export function CsvBindingModal({
  workspaceRoot,
  csvFiles,
  csvFolders,
  config,
  locIndex,
  onChangeConfig,
  onClose,
  t,
}: CsvBindingModalProps) {
  const toggleFolder = (folderPath: string) => {
    const exists = config.folders.some((f) => samePath(f, folderPath));
    const nextFolders = exists
      ? config.folders.filter((f) => !samePath(f, folderPath))
      : [...config.folders, folderPath];
    onChangeConfig({ ...config, folders: nextFolders });
  };

  const toggleFile = (filePath: string) => {
    const exists = config.files.some((f) => samePath(f, filePath));
    const nextFiles = exists
      ? config.files.filter((f) => !samePath(f, filePath))
      : [...config.files, filePath];
    onChangeConfig({ ...config, files: nextFiles });
  };

  const rel = (path: string) => (workspaceRoot ? relativePath(workspaceRoot, path) : path);

  return (
    <Modal onClose={onClose}>
      <div
        className="dialog-card godot-csv-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t("绑定 Godot 翻译 CSV")}
      >
        <div className="dialog-header">
          <div className="json-embedded-title">
            <Languages size={16} strokeWidth={2} />
            <h2>{t("绑定 Godot 翻译 CSV")}</h2>
          </div>
          <button type="button" className="icon-btn" aria-label={t("关闭")} onClick={onClose}>
            <X size={16} strokeWidth={1.9} />
          </button>
        </div>

        {csvFiles.length === 0 ? (
          <div className="godot-csv-empty">
            <FileSpreadsheet size={24} strokeWidth={1.6} />
            <p>{t("当前工作区未发现 .csv 文件")}</p>
          </div>
        ) : (
          <div className="godot-csv-body">
            {csvFolders.length > 0 && (
              <div className="godot-csv-section">
                <div className="godot-csv-section-title">
                  {t("选择整个目录（自动聚合目录下所有 CSV）")}
                </div>
                <div className="godot-csv-list">
                  {csvFolders.map((folder) => {
                    const checked = config.folders.some((f) => samePath(f, folder.path));
                    return (
                      <label
                        key={folder.path}
                        className={`godot-csv-item ${checked ? "is-checked" : ""}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleFolder(folder.path)}
                        />
                        <Folder size={13.5} strokeWidth={1.9} />
                        <span className="godot-csv-item-name">{rel(folder.path)}</span>
                        <span className="godot-csv-item-badge">{folder.csvCount} CSV</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="godot-csv-section">
              <div className="godot-csv-section-title">{t("或勾选单个 CSV 文件")}</div>
              <div className="godot-csv-list">
                {csvFiles.map((file) => {
                  const checked = config.files.some((f) => samePath(f, file.path));
                  return (
                    <label
                      key={file.path}
                      className={`godot-csv-item ${checked ? "is-checked" : ""}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleFile(file.path)}
                      />
                      <FileSpreadsheet size={13.5} strokeWidth={1.9} />
                      <span className="godot-csv-item-name">{rel(file.path)}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {locIndex && locIndex.availableColumns.length > 0 && (
              <div className="godot-csv-key-row">
                <label className="godot-csv-key-label" htmlFor="godot-csv-key-col">
                  {t("主键列（Code 列）")}
                </label>
                <select
                  id="godot-csv-key-col"
                  className="godot-select"
                  value={
                    config.keyColumn && locIndex.availableColumns.includes(config.keyColumn)
                      ? config.keyColumn
                      : locIndex.keyColumn
                  }
                  onChange={(e) => onChangeConfig({ ...config, keyColumn: e.target.value })}
                >
                  {locIndex.availableColumns.map((col) => (
                    <option key={col} value={col}>
                      {col}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {locIndex && locIndex.conflicts.length > 0 && (
              <div className="godot-csv-conflicts" role="alert">
                <div className="godot-csv-conflicts-head">
                  <AlertTriangle size={13.5} strokeWidth={2} />
                  <span>
                    {t("检测到跨表重复 code 冲突")} ({locIndex.conflicts.length})
                  </span>
                </div>
                <ul className="godot-csv-conflicts-list">
                  {locIndex.conflicts.slice(0, 8).map((conflict) => (
                    <li key={conflict.code}>
                      <code>{conflict.code}</code>
                      <span>
                        {conflict.sources
                          .map((s) => `${s.fileName}:${s.rowIndex + 2}`)
                          .join(" / ")}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        <div className="json-embedded-footer">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={config.files.length === 0 && config.folders.length === 0}
            onClick={() =>
              onChangeConfig({
                ...config,
                files: [],
                folders: [],
                keyColumn: undefined,
                activeLang: undefined,
              })
            }
          >
            {t("清空绑定")}
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
            {t("完成绑定")}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ============================================================================
   3. Inline Multi-Language Translation Editor Modal (Writes Back to Exact CSV)
   ============================================================================ */

export interface CsvTranslationEditModalProps {
  code: string;
  entry?: LocalizationEntry;
  langColumns: string[];
  boundFiles: FileNode[];
  onSave: (
    targetFilePath: string,
    updates: Record<string, string>,
    createIfMissing: boolean,
  ) => Promise<boolean | void>;
  onOpenInCsv?: (filePath: string, line: number) => void;
  onClose: () => void;
  t: Translator;
}

export function CsvTranslationEditModal({
  code,
  entry,
  langColumns,
  boundFiles,
  onSave,
  onOpenInCsv,
  onClose,
  t,
}: CsvTranslationEditModalProps) {
  const isNew = !entry;
  const [targetPath, setTargetPath] = useState(entry?.filePath ?? boundFiles[0]?.path ?? "");
  const [saving, setSaving] = useState(false);
  const [values, setValues] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = Object.create(null) as Record<string, string>;
    for (const lang of langColumns) {
      const raw =
        entry && Object.prototype.hasOwnProperty.call(entry.translations, lang)
          ? entry.translations[lang]
          : "";
      init[lang] = typeof raw === "string" ? raw : "";
    }
    return init;
  });

  const handleSubmit = async () => {
    if (!targetPath || saving) return;
    setSaving(true);
    try {
      const ok = await onSave(targetPath, values, isNew);
      if (ok !== false) {
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal onClose={onClose} disableEscape={saving}>
      <div
        className="dialog-card godot-edit-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={isNew ? t("新增台词译文") : t("编辑多语种台词")}
      >
        <div className="dialog-header">
          <div className="json-embedded-title">
            <Languages size={16} strokeWidth={2} />
            <h2>{isNew ? t("新增台词译文") : t("编辑多语种台词")}</h2>
          </div>
          <button type="button" className="icon-btn" aria-label={t("关闭")} onClick={onClose}>
            <X size={16} strokeWidth={1.9} />
          </button>
        </div>

        <div className="json-embedded-meta">
          <code className="json-embedded-path">{code}</code>
          {entry ? (
            <span className="json-embedded-layers">
              {entry.fileName} · L{entry.rowIndex + 2}
            </span>
          ) : (
            boundFiles.length > 0 && (
              <label className="godot-target-csv-pick">
                <span>{t("目标 CSV 文件")}</span>
                <select
                  className="godot-select"
                  value={targetPath}
                  onChange={(e) => setTargetPath(e.target.value)}
                >
                  {boundFiles.map((f) => (
                    <option key={f.path} value={f.path}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
            )
          )}
        </div>

        <div className="godot-lang-fields">
          {langColumns.map((lang) => {
            const val = values[lang] ?? "";
            const bbInfo = parseGodotBbcode(val);
            return (
              <div key={lang} className="godot-lang-field">
                <div className="godot-lang-field-head">
                  <label htmlFor={`godot-lang-${lang}`} className="godot-lang-tag">
                    {lang}
                  </label>
                  {bbInfo.errors.length > 0 && (
                    <span className="godot-lang-bb-err">
                      <AlertTriangle size={11.5} strokeWidth={2} />
                      <span>{bbInfo.errors[0]}</span>
                    </span>
                  )}
                </div>
                <textarea
                  id={`godot-lang-${lang}`}
                  className="godot-lang-textarea"
                  rows={2}
                  value={val}
                  onChange={(e) =>
                    setValues((prev) => ({
                      ...prev,
                      [lang]: e.target.value,
                    }))
                  }
                />
                {bbInfo.hasBbcode && (
                  <div className="godot-lang-preview">
                    <Sparkles size={11} strokeWidth={2} />
                    <GodotBbcodeView text={val} mode="rendered" t={t} />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="json-embedded-footer">
          {entry && onOpenInCsv ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                onOpenInCsv(entry.filePath, entry.rowIndex + 2);
                onClose();
              }}
            >
              <ExternalLink size={13} strokeWidth={1.9} />
              <span>{t("在 CSV 中打开")}</span>
            </button>
          ) : (
            <span />
          )}
          <div className="json-embedded-footer-right">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
              {t("取消")}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!targetPath || saving}
              onClick={() => void handleSubmit()}
            >
              {t("保存回写 CSV")}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* ============================================================================
   4. Lightweight Godot Dialogue Playthrough Preview Modal
   ============================================================================ */

export interface DialoguePlaythroughModalProps {
  graph: DialogueGraphAnalysis;
  initialNodeId: string;
  locIndex: LocalizationIndex | null;
  activeLang: string;
  onChangeLang: (lang: string) => void;
  onLocateNode: (nodeId: string) => void;
  onClose: () => void;
  t: Translator;
}

export function DialoguePlaythroughModal({
  graph,
  initialNodeId,
  locIndex,
  activeLang,
  onChangeLang,
  onLocateNode,
  onClose,
  t,
}: DialoguePlaythroughModalProps) {
  const [history, setHistory] = useState<string[]>([initialNodeId]);
  const [endedByChoice, setEndedByChoice] = useState(false);
  const currentId = history[history.length - 1];
  const target = graph.nodesById.get(currentId);
  const step = useMemo(
    () => (target ? extractPlaythroughStep(target, locIndex, activeLang) : null),
    [activeLang, locIndex, target],
  );

  const goTo = (nextId: string) => {
    if (!graph.nodesById.has(nextId)) return;
    setEndedByChoice(false);
    setHistory((prev) => [...prev, nextId]);
  };

  const goBack = () => {
    if (endedByChoice) {
      setEndedByChoice(false);
      return;
    }
    setHistory((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  };

  const restart = () => {
    setEndedByChoice(false);
    setHistory([initialNodeId]);
  };

  return (
    <Modal onClose={onClose}>
      <div
        className="dialog-card godot-playtest-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t("Godot 对话走查试读")}
      >
        <div className="dialog-header">
          <div className="json-embedded-title">
            <Play size={15} strokeWidth={2} />
            <h2>{t("Godot 对话走查试读")}</h2>
          </div>
          <button type="button" className="icon-btn" aria-label={t("关闭")} onClick={onClose}>
            <X size={16} strokeWidth={1.9} />
          </button>
        </div>

        <div className="json-embedded-meta">
          <code className="json-embedded-path">{currentId}</code>
          <span className="json-embedded-layers">#{history.length}</span>
          {locIndex && locIndex.langColumns.length > 0 && (
            <select
              className="godot-select"
              aria-label={t("语言列")}
              value={activeLang}
              onChange={(e) => onChangeLang(e.target.value)}
            >
              {locIndex.langColumns.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>
          )}
          <div className="json-embedded-tools">
            <button
              type="button"
              className="tool-btn"
              disabled={history.length <= 1 && !endedByChoice}
              onClick={goBack}
            >
              <ArrowLeft size={12} strokeWidth={2} />
              <span>{t("上一步")}</span>
            </button>
            <button type="button" className="tool-btn" onClick={restart}>
              <RotateCcw size={12} strokeWidth={2} />
              <span>{t("重头开始")}</span>
            </button>
            <button
              type="button"
              className="tool-btn"
              disabled={!target}
              onClick={() => {
                if (!target) return;
                onLocateNode(currentId);
                onClose();
              }}
            >
              <MapPin size={12} strokeWidth={2} />
              <span>{t("定位到此节点")}</span>
            </button>
          </div>
        </div>

        {endedByChoice ? (
          <div className="godot-playtest-stage">
            <div className="godot-playtest-end">{t("对话结束")}</div>
          </div>
        ) : step ? (
          <div className="godot-playtest-stage">
            {step.speaker && <div className="godot-playtest-speaker">{step.speaker}</div>}
            <div className="godot-playtest-box">
              {step.lines.length > 0 ? (
                step.lines.map((line, i) => (
                  <p key={`${line.codeOrRaw}-${i}`} className={line.missing ? "is-missing" : ""}>
                    <GodotBbcodeView text={line.text} mode="rendered" t={t} />
                  </p>
                ))
              ) : (
                <p className="godot-playtest-empty">{t("当前节点暂无台词文本")}</p>
              )}
            </div>

            {step.choices.length > 0 ? (
              <div className="godot-playtest-choices">
                {step.choices.map((choice, idx) => {
                  const canJump = Boolean(
                    choice.endsDialogue || (choice.nextId && graph.nodesById.has(choice.nextId)),
                  );
                  return (
                    <button
                      key={`${choice.labelRaw}-${idx}`}
                      type="button"
                      className="godot-playtest-choice-btn"
                      disabled={!canJump}
                      onClick={() => {
                        if (choice.endsDialogue) {
                          setEndedByChoice(true);
                        } else if (choice.nextId) {
                          goTo(choice.nextId);
                        }
                      }}
                    >
                      <span className="godot-playtest-choice-label">
                        <GodotBbcodeView text={choice.labelResolved} mode="rendered" t={t} />
                      </span>
                      {choice.endsDialogue ? (
                        <span className="godot-playtest-choice-target">
                          <ArrowRight size={11.5} strokeWidth={2} />
                          <span>{t("对话结束")}</span>
                        </span>
                      ) : (
                        choice.nextId && (
                          <span className={`godot-playtest-choice-target ${canJump ? "" : "is-broken"}`}>
                            <ArrowRight size={11.5} strokeWidth={2} />
                            <span>{choice.nextId}</span>
                          </span>
                        )
                      )}
                    </button>
                  );
                })}
              </div>
            ) : step.nextId && graph.nodesById.has(step.nextId) ? (
              <div className="godot-playtest-next-row">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => goTo(step.nextId!)}
                >
                  <span>{t("下一句")}</span>
                  <ArrowRight size={13} strokeWidth={2} />
                </button>
              </div>
            ) : step.nextId ? (
              <div className="godot-playtest-end is-broken" role="alert">
                <AlertTriangle size={13} strokeWidth={2} />
                <span>{t("目标节点不存在：{id}", { id: step.nextId })}</span>
              </div>
            ) : (
              <div className="godot-playtest-end">{t("对话结束")}</div>
            )}
          </div>
        ) : (
          <div className="godot-playtest-stage">
            <div className="godot-playtest-end is-broken" role="alert">
              <AlertTriangle size={13} strokeWidth={2} />
              <span>{t("当前对话节点已不存在，请返回上一步或重头开始")}</span>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
