import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlignLeft,
  BookmarkPlus,
  Braces,
  FileText,
  Folder,
  Table,
  Trash2,
  X,
} from "lucide-react";
import type { EntryKind, FileKind } from "../../types/workspace";
import type { Locale, Translator } from "../../lib/i18n";
import {
  extractSuggestedTemplateExt,
  hasValidEntryExtension,
  isEnvFileName,
} from "../../lib/paths";
import {
  deleteCustomTemplate,
  getTemplatesForKind,
  renderTemplateContent,
  trySaveCustomTemplate,
} from "../../lib/templates";
import { Modal } from "./Modal";

export interface EntryModalProps {
  mode: "create" | "rename";
  locale?: Locale;
  initialName?: string;
  initialKind?: EntryKind;
  currentDocSample?: { kind: FileKind; name: string; content: string };
  onConfirm: (name: string, kind: EntryKind, initialContent?: string) => void | Promise<void>;
  onCancel: () => void;
  t: Translator;
}

const ENTRY_OPTIONS: { kind: EntryKind; label: string; icon: typeof FileText }[] = [
  { kind: "md", label: "Markdown", icon: FileText },
  { kind: "json", label: "JSON", icon: Braces },
  { kind: "csv", label: "CSV", icon: Table },
  { kind: "text", label: "纯文本", icon: AlignLeft },
  { kind: "folder", label: "文件夹", icon: Folder },
];

export function EntryModal({
  mode,
  locale = "zh-CN",
  initialName = "",
  initialKind = "md",
  currentDocSample,
  onConfirm,
  onCancel,
  t,
}: EntryModalProps) {
  const [name, setName] = useState(initialName);
  const [kind, setKind] = useState<EntryKind>(initialKind);
  const [templateTick, setTemplateTick] = useState(0);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [customTplName, setCustomTplName] = useState("");
  const [templateError, setTemplateError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const isCreate = mode === "create";

  const templates = useMemo(
    () => (isCreate && kind !== "folder" ? getTemplatesForKind(kind, undefined, locale) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isCreate, kind, locale, templateTick],
  );

  const prevKindRef = useRef<EntryKind>(kind);
  useEffect(() => {
    if (prevKindRef.current !== kind) {
      prevKindRef.current = kind;
      setSelectedTemplateId(templates[0]?.id ?? "");
      setSavingTemplate(false);
      setTemplateError("");
      return;
    }
    setSelectedTemplateId((prev) =>
      templates.some((tpl) => tpl.id === prev) ? prev : (templates[0]?.id ?? ""),
    );
  }, [kind, templates]);

  const activeTemplate = useMemo(
    () => templates.find((tpl) => tpl.id === selectedTemplateId) ?? templates[0],
    [selectedTemplateId, templates],
  );

  const canSaveCurrentAsTemplate = Boolean(
    isCreate &&
      kind !== "folder" &&
      currentDocSample &&
      currentDocSample.kind === kind &&
      currentDocSample.content.trim().length > 0,
  );

  const handleSaveCustomTemplate = () => {
    if (!canSaveCurrentAsTemplate || !currentDocSample || kind === "folder") return;
    const tplTitle = customTplName.trim() || currentDocSample.name;
    const suggestedExt = extractSuggestedTemplateExt(currentDocSample.name, kind);
    const result = trySaveCustomTemplate({
      name: tplTitle,
      kind,
      content: currentDocSample.content,
      suggestedExt,
    });
    if (!result.ok) {
      setTemplateError(
        result.error === "too-large"
          ? t("模板内容过大（上限 128 KB），无法保存为自定义模板。")
          : t("本地模板存储空间已满，请删除旧模板后再试。"),
      );
      return;
    }
    setTemplateError("");
    setSelectedTemplateId(result.template.id);
    setTemplateTick((v) => v + 1);
    setCustomTplName("");
    setSavingTemplate(false);
  };

  const handleDeleteCustomTemplate = () => {
    if (!activeTemplate || activeTemplate.builtin) return;
    deleteCustomTemplate(activeTemplate.id);
    setTemplateTick((v) => v + 1);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      let finalName = trimmed;
      let initialContent: string | undefined;
      if (isCreate && kind !== "folder" && activeTemplate) {
        if (activeTemplate.suggestedExt) {
          if (activeTemplate.suggestedExt === ".env") {
            if (!isEnvFileName(finalName) && !hasValidEntryExtension(finalName, kind)) {
              finalName = `${finalName}.env`;
            }
          } else if (!hasValidEntryExtension(finalName, kind)) {
            finalName = `${finalName}${activeTemplate.suggestedExt}`;
          }
        }
        const lowerFinal = finalName.toLowerCase();
        const templateExt = activeTemplate.suggestedExt?.toLowerCase();
        const explicitFormat:
          | "xml"
          | "json"
          | "yaml"
          | "md"
          | "csv"
          | "toml"
          | "env"
          | "text" =
          kind === "md"
            ? "md"
            : kind === "json"
              ? "json"
              : kind === "csv"
                ? "csv"
                : lowerFinal.endsWith(".xml") || lowerFinal.endsWith(".svg") || templateExt === ".xml"
                  ? "xml"
                  : lowerFinal.endsWith(".yaml") ||
                      lowerFinal.endsWith(".yml") ||
                      templateExt === ".yaml" ||
                      templateExt === ".yml"
                    ? "yaml"
                    : lowerFinal.endsWith(".toml") || templateExt === ".toml"
                      ? "toml"
                      : isEnvFileName(finalName) ||
                          lowerFinal.endsWith(".env") ||
                          templateExt === ".env"
                        ? "env"
                        : "text";
        const rendered = renderTemplateContent(activeTemplate.content, {
          title: finalName,
          format: explicitFormat,
        });
        if (rendered.length > 0) {
          initialContent = rendered;
        }
      }
      if (initialContent !== undefined) {
        await onConfirm(finalName, kind, initialContent);
      } else {
        await onConfirm(finalName, kind);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal onClose={onCancel} disableEscape={submitting}>
      <form
        className="dialog-card dialog-form"
        role="dialog"
        aria-modal="true"
        onSubmit={handleSubmit}
      >
        <div className="dialog-header">
          <h2>{t(isCreate ? "新建文件或文件夹" : "重命名")}</h2>
          <button
            type="button"
            className="icon-btn"
            aria-label={t("关闭")}
            onClick={onCancel}
            disabled={submitting}
          >
            <X size={16} strokeWidth={1.9} />
          </button>
        </div>

        <label className="field-group">
          <span className="field-label">{t("名称")}</span>
          <input
            autoFocus
            className="field-input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={
              activeTemplate?.suggestedExt
                ? t("输入名称（将自动补全 {ext}）", { ext: activeTemplate.suggestedExt })
                : t("输入名称")
            }
          />
        </label>

        {isCreate && (
          <div className="field-group">
            <span className="field-label">{t("类型")}</span>
            <div className="entry-kind-grid" role="radiogroup" aria-label={t("类型")}>
              {ENTRY_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const selected = kind === opt.kind;
                return (
                  <button
                    key={opt.kind}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`entry-kind-btn ${selected ? "is-selected" : ""}`}
                    onClick={() => setKind(opt.kind)}
                  >
                    <Icon size={14} strokeWidth={1.9} />
                    <span>{t(opt.label)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {isCreate && kind !== "folder" && templates.length > 0 && (
          <div className="field-group">
            <div className="entry-template-label-row">
              <span className="field-label">{t("文档模板")}</span>
              {canSaveCurrentAsTemplate && !savingTemplate && (
                <button
                  type="button"
                  className="entry-template-link"
                  onClick={() => {
                    setCustomTplName(
                      currentDocSample?.name.replace(/\.[^.]+$/, "") ?? "",
                    );
                    setTemplateError("");
                    setSavingTemplate(true);
                  }}
                >
                  <BookmarkPlus size={12} strokeWidth={2} />
                  <span>{t("将当前文档存为模板")}</span>
                </button>
              )}
            </div>

            <div className="entry-template-row">
              <select
                className="field-select"
                aria-label={t("文档模板")}
                value={activeTemplate?.id ?? ""}
                onChange={(event) => setSelectedTemplateId(event.target.value)}
              >
                {templates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.builtin ? t(tpl.name) : `${t("自定义")} · ${tpl.name}`}
                  </option>
                ))}
              </select>
              {activeTemplate && !activeTemplate.builtin && (
                <button
                  type="button"
                  className="icon-btn"
                  title={t("删除此自定义模板")}
                  aria-label={t("删除此自定义模板")}
                  onClick={handleDeleteCustomTemplate}
                >
                  <Trash2 size={14} strokeWidth={1.9} />
                </button>
              )}
            </div>

            {savingTemplate && (
              <div className="entry-template-save-box">
                <input
                  type="text"
                  className="field-input"
                  data-escape-scope="local"
                  value={customTplName}
                  onChange={(e) => setCustomTplName(e.target.value)}
                  placeholder={t("输入模板名称")}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleSaveCustomTemplate();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      e.stopPropagation();
                      setSavingTemplate(false);
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={handleSaveCustomTemplate}
                >
                  {t("保存模板")}
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setSavingTemplate(false);
                    setTemplateError("");
                  }}
                >
                  {t("取消")}
                </button>
              </div>
            )}
            {templateError && (
              <p className="settings-hint" role="alert" style={{ color: "var(--danger)", marginTop: 4 }}>
                {templateError}
              </p>
            )}
          </div>
        )}

        <div className="dialog-actions">
          <button type="button" className="btn" disabled={submitting} onClick={onCancel}>
            {t("取消")}
          </button>
          <button type="submit" className="btn btn-primary" disabled={!name.trim() || submitting}>
            {t(isCreate ? "新建" : "重命名")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
