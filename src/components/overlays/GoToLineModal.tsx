import { useEffect, useRef, useState, type FormEvent } from "react";
import { CornerDownLeft, Hash, X } from "lucide-react";
import type { Translator } from "../../lib/i18n";
import { parseLineColumnInput } from "../../lib/plainTextTools";
import { Modal } from "./Modal";

export interface GoToLineModalProps {
  totalLines: number;
  currentLine?: number;
  onJump: (line: number, col: number) => void;
  onClose: () => void;
  t: Translator;
}

export function GoToLineModal({
  totalLines,
  currentLine = 1,
  onJump,
  onClose,
  t,
}: GoToLineModalProps) {
  const [raw, setRaw] = useState(String(currentLine));
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, []);

  const parsed = parseLineColumnInput(raw, totalLines);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!parsed) return;
    onJump(parsed.line, parsed.col);
    onClose();
  };

  return (
    <Modal onClose={onClose} alignTop>
      <form
        className="goto-line-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t("跳转到行")}
        onSubmit={handleSubmit}
      >
        <div className="goto-line-input-row">
          <Hash size={15} strokeWidth={2} className="goto-line-icon" />
          <input
            ref={inputRef}
            type="text"
            className="goto-line-input"
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            placeholder={t("输入行号或 行:列（1–{max}）", { max: Math.max(1, totalLines) })}
            aria-label={t("跳转到行")}
            spellCheck={false}
          />
          <button
            type="submit"
            className="btn btn-primary btn-sm"
            disabled={!parsed}
          >
            <CornerDownLeft size={13} strokeWidth={2} />
            <span>{t("跳转")}</span>
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            aria-label={t("关闭")}
            onClick={onClose}
          >
            <X size={14} strokeWidth={2} />
          </button>
        </div>
        <div className="goto-line-hint">
          {parsed
            ? t("将定位至第 {line} 行，第 {col} 列（共 {total} 行）", {
                line: parsed.line,
                col: parsed.col,
                total: Math.max(1, totalLines),
              })
            : t("请输入有效行号，支持 行号 或 行:列（例如 42 或 42:8）")}
        </div>
      </form>
    </Modal>
  );
}
