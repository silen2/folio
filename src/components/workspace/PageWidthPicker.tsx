import type { PageWidth } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";

export interface PageWidthPickerProps {
  value: PageWidth;
  onChange: (width: PageWidth) => void;
  t: Translator;
}

const OPTIONS: { id: PageWidth; label: string }[] = [
  { id: "default", label: "默认" },
  { id: "wide", label: "较宽" },
  { id: "full", label: "全宽" },
];

export function PageWidthPicker({ value, onChange, t }: PageWidthPickerProps) {
  return (
    <div className="page-width-grid" role="radiogroup" aria-label={t("页宽设置")}>
      {OPTIONS.map((option) => {
        const selected = value === option.id;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={selected}
            className={`page-width-card ${selected ? "is-selected" : ""}`}
            onClick={() => onChange(option.id)}
          >
            <span className={`page-width-glyph is-${option.id}`} aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span className="page-width-label">{t(option.label)}</span>
          </button>
        );
      })}
    </div>
  );
}
