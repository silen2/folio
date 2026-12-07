import { BookOpen, Monitor, Moon, Sun } from "lucide-react";
import type {
  CsvTable,
  FileKind,
  Locale,
  SaveState,
  ThemePreference,
} from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { isValidJson } from "../../lib/json";

export interface StatusBarProps {
  fileKind?: FileKind;
  content: string;
  csvTable?: CsvTable;
  isDirty: boolean;
  saveState: SaveState;
  autoSaveEnabled?: boolean;
  contentZoom?: number;
  showQuickControls: boolean;
  themePreference: ThemePreference;
  locale: Locale;
  onResetZoom?: () => void;
  onCycleTheme: () => void;
  onToggleLocale: () => void;
  t: Translator;
}

const KIND_LABELS: Record<FileKind, string> = {
  md: "Markdown",
  json: "JSON",
  csv: "CSV",
  text: "Text",
};

function themeLabelKey(theme: ThemePreference): string {
  if (theme === "light") return "纯净白";
  if (theme === "paper") return "暖纸白";
  if (theme === "dark") return "深邃暗";
  return "跟随系统";
}

function ThemeMiniIcon({ theme }: { theme: ThemePreference }) {
  if (theme === "light") return <Sun size={12} strokeWidth={2} />;
  if (theme === "paper") return <BookOpen size={12} strokeWidth={2} />;
  if (theme === "dark") return <Moon size={12} strokeWidth={2} />;
  return <Monitor size={12} strokeWidth={2} />;
}

function estimateReadingMinutes(text: string): number {
  const cjk = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const words = (text.replace(/[\u4e00-\u9fff]/g, " ").match(/[A-Za-z0-9_]+/g) ?? []).length;
  return Math.max(1, Math.ceil((cjk / 350) + (words / 220)));
}

export function StatusBar({
  fileKind,
  content,
  csvTable,
  isDirty,
  saveState,
  autoSaveEnabled = false,
  contentZoom = 100,
  showQuickControls,
  themePreference,
  locale,
  onResetZoom,
  onCycleTheme,
  onToggleLocale,
  t,
}: StatusBarProps) {
  const lineCount = content ? content.split(/\r?\n/).length : 0;
  const charCount = content.length;
  const jsonValid = fileKind === "json" ? isValidJson(content) : true;
  const delimiterLabel =
    csvTable?.delimiter === "\t" ? "Tab" : csvTable?.delimiter ?? ",";

  return (
    <footer className="canvas-footer">
      <div className="statusbar-group">
        {fileKind ? (
          <>
            <span className="statusbar-badge">
              <span className={`format-dot kind-${fileKind}`} />
              {KIND_LABELS[fileKind]}
            </span>

            {fileKind === "csv" && csvTable ? (
              <>
                <span className="statusbar-item">
                  {t("{rows} 行 · {cols} 列", {
                    rows: csvTable.rows.length,
                    cols: csvTable.headers.length,
                  })}
                </span>
                <span className="statusbar-item">
                  {t("分隔符：{delimiter}", { delimiter: delimiterLabel })}
                </span>
              </>
            ) : (
              <>
                <span className="statusbar-item">{t("{lines} 行", { lines: lineCount })}</span>
                <span className="statusbar-item">{t("{chars} 字符", { chars: charCount })}</span>
                {fileKind === "md" && content.trim().length > 0 && (
                  <span className="statusbar-item">
                    {t("约 {minutes} 分钟阅读", { minutes: estimateReadingMinutes(content) })}
                  </span>
                )}
              </>
            )}

            {fileKind === "json" && (
              <span className="statusbar-item">
                {t(jsonValid ? "JSON 格式有效" : "JSON 语法有误")}
              </span>
            )}
          </>
        ) : (
          <span className="statusbar-item">{t("未打开文件")}</span>
        )}
      </div>

      <div className="statusbar-group">
        {contentZoom !== 100 && onResetZoom && (
          <button
            type="button"
            className="statusbar-button is-zoom"
            title={t("点击恢复 100% 缩放 (Ctrl+0)")}
            onClick={onResetZoom}
          >
            {contentZoom}%
          </button>
        )}
        {autoSaveEnabled && (
          <span className="statusbar-badge">{t("已开启自动保存")}</span>
        )}
        {fileKind && (
          <span className="statusbar-item">
            <span className={`statusbar-dot ${isDirty ? "is-dirty" : "is-saved"}`} />
            {saveState === "saving"
              ? t("保存中…")
              : isDirty
                ? t("未保存")
                : t("已保存")}
          </span>
        )}

        {showQuickControls && (
          <>
            <button
              type="button"
              className="statusbar-button"
              title={t("切换主题")}
              onClick={onCycleTheme}
            >
              <ThemeMiniIcon theme={themePreference} />
              <span>{t(themeLabelKey(themePreference))}</span>
            </button>
            <button
              type="button"
              className="statusbar-button"
              title={t("界面语言")}
              onClick={onToggleLocale}
            >
              {locale === "zh-CN" ? "中文" : "EN"}
            </button>
          </>
        )}
      </div>
    </footer>
  );
}
