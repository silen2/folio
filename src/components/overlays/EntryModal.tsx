import { useState, type FormEvent } from "react";
import { AlignLeft, Braces, FileText, Folder, Table, X } from "lucide-react";
import type { EntryKind } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { Modal } from "./Modal";

export interface EntryModalProps {
  mode: "create" | "rename";
  initialName?: string;
  initialKind?: EntryKind;
  onConfirm: (name: string, kind: EntryKind) => void | Promise<void>;
  onCancel: () => void;
  t: Translator;
}

const ENTRY_OPTIONS: { kind: EntryKind; label: string; icon: typeof FileText }[] = [
  { kind: "md", label: "Markdown", icon: FileText },
  { kind: "json", label: "JSON", icon: Braces },
  { kind: "csv", label: "CSV", icon: Table },
  { kind: "text", label: "Text", icon: AlignLeft },
  { kind: "folder", label: "文件夹", icon: Folder },
];

export function EntryModal({
  mode,
  initialName = "",
  initialKind = "md",
  onConfirm,
  onCancel,
  t,
}: EntryModalProps) {
  const [name, setName] = useState(initialName);
  const [kind, setKind] = useState<EntryKind>(initialKind);
  const [submitting, setSubmitting] = useState(false);
  const isCreate = mode === "create";

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onConfirm(name.trim(), kind);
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
            placeholder={t("输入名称")}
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
