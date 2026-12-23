import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { EditorView } from "@codemirror/view";
import { BookOpen, Check, Minus, Monitor, Moon, Plus, Sun } from "lucide-react";
import type {
  CsvTable,
  FileEncoding,
  FileKind,
  Locale,
  SaveState,
  ThemePreference,
} from "../../types/workspace";
import { localeShortLabel, type Translator } from "../../lib/i18n";
import { isValidJson } from "../../lib/jsonShared";
import { isXlsxPath } from "../../lib/paths";
import { detectEol, type LineEnding } from "../../lib/plainTextTools";
import {
  CONTENT_ZOOM_PRESETS,
  CONTENT_ZOOM_SLIDER_STEP,
  CONTENT_ZOOM_STEP,
  DEFAULT_CONTENT_ZOOM,
  MAX_CONTENT_ZOOM,
  MIN_CONTENT_ZOOM,
  clampContentZoom,
  snapContentZoom,
} from "../../lib/preferences";

export interface StatusBarProps {
  fileKind?: FileKind;
  filePath?: string;
  fileEncoding?: FileEncoding;
  content: string;
  csvTable?: CsvTable;
  cursorPosition?: { line: number; col: number } | null;
  isDirty: boolean;
  saveState: SaveState;
  autoSaveEnabled?: boolean;
  contentZoom?: number;
  zenMode?: boolean;
  showQuickControls: boolean;
  themePreference: ThemePreference;
  locale: Locale;
  onOpenGoToLine?: () => void;
  onToggleEol?: (target: LineEnding) => void;
  onChangeEncoding?: (encoding: FileEncoding) => void;
  onChangeZoom?: (zoom: number) => void;
  onResetZoom?: () => void;
  onCycleTheme: () => void;
  onToggleLocale: () => void;
  t: Translator;
}

const ENCODING_OPTIONS: Array<{ value: FileEncoding; shortLabel: string; label: string }> = [
  { value: "utf-8", shortLabel: "UTF-8", label: "UTF-8" },
  { value: "utf-8-bom", shortLabel: "UTF-8 BOM", label: "UTF-8 BOM (Excel)" },
  { value: "gb18030", shortLabel: "GB18030", label: "GB18030 / GBK" },
  { value: "shift-jis", shortLabel: "Shift-JIS", label: "Shift-JIS" },
  { value: "euc-kr", shortLabel: "EUC-KR", label: "EUC-KR" },
  { value: "utf-16le", shortLabel: "UTF-16 LE", label: "UTF-16 LE" },
  { value: "utf-16be", shortLabel: "UTF-16 BE", label: "UTF-16 BE" },
];

export function formatEncodingShortLabel(encoding: FileEncoding = "utf-8"): string {
  return (
    ENCODING_OPTIONS.find((opt) => opt.value === encoding)?.shortLabel ??
    (encoding === "utf-16be" ? "UTF-16 BE" : "UTF-8")
  );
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

export interface SelectionStats {
  chars: number;
  words: number;
  lines: number;
}

export function computeSelectionStats(text: string): SelectionStats | null {
  return text ? computeSelectionStatsFromTexts([text]) : null;
}

function computeSelectionStatsFromTexts(
  texts: string[],
  totalLines?: number,
): SelectionStats | null {
  const nonEmpty = texts.filter((t) => t.length > 0);
  if (nonEmpty.length === 0) return null;
  let chars = 0;
  let words = 0;
  let lines = 0;
  for (const text of nonEmpty) {
    chars += text.length;
    const cjk = (text.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) ?? []).length;
    const latin = (
      text.replace(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, " ").match(/[A-Za-z0-9_]+/g) ?? []
    ).length;
    words += cjk + latin;
    lines += text.split(/\r?\n/).length;
  }
  return {
    chars,
    words,
    lines: totalLines ?? lines,
  };
}

function readCurrentSelectionStats(): SelectionStats | null {
  const active = document.activeElement;
  if (active instanceof HTMLInputElement) return null;
  if (active instanceof HTMLTextAreaElement) {
    const start = active.selectionStart ?? 0;
    const end = active.selectionEnd ?? 0;
    const selected = end > start ? active.value.slice(start, end) : "";
    return selected ? computeSelectionStatsFromTexts([selected]) : null;
  }
  if (active instanceof HTMLElement) {
    const cmRoot = active.closest<HTMLElement>(".cm-editor");
    const view = cmRoot ? EditorView.findFromDOM(cmRoot) : null;
    if (view) {
      const nonEmptyRanges = view.state.selection.ranges.filter((r) => !r.empty);
      if (nonEmptyRanges.length === 0) return null;
      const doc = view.state.doc;
      const lineIntervals = nonEmptyRanges
        .map((r) => {
          const startLine = doc.lineAt(r.from).number;
          const endPos = r.to > r.from ? r.to - 1 : r.to;
          const endLine = doc.lineAt(endPos).number;
          return [startLine, Math.max(startLine, endLine)] as const;
        })
        .sort((a, b) => a[0] - b[0]);
      let distinctLines = 0;
      let curStart = -1;
      let curEnd = -1;
      for (const [s, e] of lineIntervals) {
        if (curStart === -1) {
          curStart = s;
          curEnd = e;
        } else if (s <= curEnd + 1) {
          curEnd = Math.max(curEnd, e);
        } else {
          distinctLines += curEnd - curStart + 1;
          curStart = s;
          curEnd = e;
        }
      }
      if (curStart !== -1) distinctLines += curEnd - curStart + 1;
      const texts = nonEmptyRanges.map((r) => view.state.sliceDoc(r.from, r.to));
      return computeSelectionStatsFromTexts(texts, distinctLines);
    }
  }
  const domText = window.getSelection?.()?.toString() ?? "";
  return domText ? computeSelectionStatsFromTexts([domText]) : null;
}

function countLinesFast(text: string): number {
  if (!text) return 0;
  let lines = 1;
  let idx = -1;
  while ((idx = text.indexOf("\n", idx + 1)) !== -1) {
    lines += 1;
  }
  return lines;
}

function hasNonWhitespaceFast(text: string): boolean {
  return /\S/.test(text);
}

function estimateReadingMinutes(text: string): number {
  let cjk = 0;
  let words = 0;
  let inLatinWord = false;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3040 && code <= 0x30ff) ||
      (code >= 0xac00 && code <= 0xd7af)
    ) {
      cjk += 1;
      inLatinWord = false;
    } else if (
      (code >= 0x41 && code <= 0x5a) ||
      (code >= 0x61 && code <= 0x7a) ||
      (code >= 0x30 && code <= 0x39) ||
      code === 0x5f
    ) {
      if (!inLatinWord) {
        words += 1;
        inLatinWord = true;
      }
    } else {
      inLatinWord = false;
    }
  }
  return Math.max(1, Math.ceil(cjk / 350 + words / 220));
}

export function StatusBar({
  fileKind,
  filePath,
  fileEncoding = "utf-8",
  content,
  csvTable,
  cursorPosition,
  isDirty,
  saveState,
  autoSaveEnabled = false,
  contentZoom = 100,
  zenMode = false,
  showQuickControls,
  themePreference,
  locale,
  onOpenGoToLine,
  onToggleEol,
  onChangeEncoding,
  onChangeZoom,
  onResetZoom,
  onCycleTheme,
  onToggleLocale,
  t,
}: StatusBarProps) {
  const [zoomPopoverOpen, setZoomPopoverOpen] = useState(false);
  const [zoomAlignLeft, setZoomAlignLeft] = useState(false);
  const [encodingMenuOpen, setEncodingMenuOpen] = useState(false);
  const [encodingAlignLeft, setEncodingAlignLeft] = useState(false);
  const [selectionStats, setSelectionStats] = useState<SelectionStats | null>(null);
  const zoomWrapRef = useRef<HTMLDivElement>(null);
  const encodingWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let rafId = 0;
    const updateSelection = () => {
      window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        setSelectionStats(readCurrentSelectionStats());
      });
    };
    document.addEventListener("selectionchange", updateSelection);
    document.addEventListener("mouseup", updateSelection);
    document.addEventListener("keyup", updateSelection);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener("selectionchange", updateSelection);
      document.removeEventListener("mouseup", updateSelection);
      document.removeEventListener("keyup", updateSelection);
    };
  }, []);

  const canChangeEncoding = Boolean(
    fileKind && onChangeEncoding && !isXlsxPath(filePath ?? ""),
  );

  useEffect(() => {
    setEncodingMenuOpen(false);
  }, [canChangeEncoding, filePath]);

  useEffect(() => {
    if (zenMode) {
      setEncodingMenuOpen(false);
      setZoomPopoverOpen(false);
    }
  }, [zenMode]);

  useEffect(() => {
    const onDismiss = () => {
      setZoomPopoverOpen(false);
      setEncodingMenuOpen(false);
    };
    window.addEventListener("folio:dismiss-popovers", onDismiss);
    return () => window.removeEventListener("folio:dismiss-popovers", onDismiss);
  }, []);

  useEffect(() => {
    if (!zoomPopoverOpen && !encodingMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!zoomWrapRef.current || !zoomWrapRef.current.contains(event.target as Node)) {
        setZoomPopoverOpen(false);
      }
      if (!encodingWrapRef.current || !encodingWrapRef.current.contains(event.target as Node)) {
        setEncodingMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape") {
        if (document.querySelector(".modal-backdrop")) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        setZoomPopoverOpen(false);
        setEncodingMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [encodingMenuOpen, zoomPopoverOpen]);

  const zoomFillPct =
    ((contentZoom - MIN_CONTENT_ZOOM) / (MAX_CONTENT_ZOOM - MIN_CONTENT_ZOOM)) * 100;
  const zoomDefaultTickPct =
    ((DEFAULT_CONTENT_ZOOM - MIN_CONTENT_ZOOM) / (MAX_CONTENT_ZOOM - MIN_CONTENT_ZOOM)) * 100;
  const lineCount = useMemo(() => countLinesFast(content), [content]);
  const charCount = content.length;
  const readingMinutes = useMemo(
    () => (fileKind === "md" && hasNonWhitespaceFast(content) ? estimateReadingMinutes(content) : null),
    [content, fileKind],
  );
  const jsonValid: boolean | null = useMemo(
    () =>
      fileKind !== "json"
        ? null
        : content.length <= 2 * 1024 * 1024
          ? isValidJson(content, filePath)
          : null,
    [content, fileKind, filePath],
  );
  const delimiterLabel =
    csvTable?.delimiter === "\t" ? "Tab" : csvTable?.delimiter ?? ",";
  const eol: LineEnding = useMemo(() => detectEol(content), [content]);
  const eolLabel = eol === "\r\n" ? "CRLF" : "LF";
  const canToggleEol = Boolean(fileKind && onToggleEol && !isXlsxPath(filePath ?? ""));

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
                {readingMinutes !== null && (
                  <span className="statusbar-item">
                    {t("约 {minutes} 分钟阅读", { minutes: readingMinutes })}
                  </span>
                )}
              </>
            )}

            {jsonValid !== null && (
              <span className="statusbar-item">
                {t(jsonValid ? "JSON 格式有效" : "JSON 语法有误")}
              </span>
            )}

            {cursorPosition && (
              <button
                type="button"
                className="statusbar-button"
                title={t("点击跳转到指定行 (Ctrl+G)")}
                onClick={() => onOpenGoToLine?.()}
              >
                {t("行 {line}, 列 {col}", {
                  line: cursorPosition.line,
                  col: cursorPosition.col,
                })}
              </button>
            )}

            {selectionStats && (
              <span className="statusbar-selection-pill" data-testid="selection-stats">
                {selectionStats.lines > 1
                  ? t("已选 {lines} 行 · {chars} 字符 · {words} 词", {
                      lines: selectionStats.lines,
                      chars: selectionStats.chars,
                      words: selectionStats.words,
                    })
                  : t("已选 {chars} 字符 · {words} 词", {
                      chars: selectionStats.chars,
                      words: selectionStats.words,
                    })}
              </span>
            )}
          </>
        ) : (
          <span className="statusbar-item">{t("未打开文件")}</span>
        )}
      </div>

      <div className="statusbar-group">
        {canToggleEol && (
          <button
            type="button"
            className={`statusbar-button ${eol === "\r\n" ? "is-modified" : ""}`}
            title={t("点击切换换行符 ({next})", { next: eol === "\r\n" ? "LF" : "CRLF" })}
            aria-label={t("切换换行符")}
            onClick={() => onToggleEol?.(eol === "\r\n" ? "\n" : "\r\n")}
          >
            {eolLabel}
          </button>
        )}
        {fileKind && onChangeEncoding && !isXlsxPath(filePath ?? "") && (
          <div className="statusbar-zoom-wrap" ref={encodingWrapRef}>
            <button
              type="button"
              className={`statusbar-button is-zoom ${fileEncoding !== "utf-8" ? "is-modified" : ""} ${encodingMenuOpen ? "is-open" : ""}`}
              title={t("文件编码")}
              aria-label={t("文件编码")}
              aria-expanded={encodingMenuOpen}
              aria-haspopup="menu"
              onClick={(event) => {
                const next = !encodingMenuOpen;
                setZoomPopoverOpen(false);
                if (next) {
                  const btn = event.currentTarget;
                  const rect = btn.getBoundingClientRect();
                  const bounds = btn.closest(".canvas-sheet")?.getBoundingClientRect() ?? {
                    left: 0,
                    right: window.innerWidth,
                  };
                  const spaceLeft = rect.right - bounds.left;
                  const spaceRight = bounds.right - rect.left;
                  setEncodingAlignLeft(spaceLeft < 204 && spaceRight > spaceLeft);
                  window.dispatchEvent(new Event("folio:dismiss-popovers"));
                }
                setEncodingMenuOpen(next);
              }}
            >
              {formatEncodingShortLabel(fileEncoding)}
            </button>

            {encodingMenuOpen && (
              <div
                className={`encoding-popover ${encodingAlignLeft ? "is-align-left" : ""}`}
                role="menu"
                aria-label={t("文件编码")}
              >
                <div className="encoding-popover-title">{t("文件编码")}</div>
                {ENCODING_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={fileEncoding === opt.value}
                    className={`encoding-option-btn ${fileEncoding === opt.value ? "is-active" : ""}`}
                    onClick={() => {
                      setEncodingMenuOpen(false);
                      if (opt.value !== fileEncoding) {
                        onChangeEncoding(opt.value);
                      }
                    }}
                  >
                    <span>{opt.label}</span>
                    {fileEncoding === opt.value && <Check size={12.5} strokeWidth={2.2} />}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {(onChangeZoom || (contentZoom !== DEFAULT_CONTENT_ZOOM && onResetZoom)) && (
          <div className="statusbar-zoom-wrap" ref={zoomWrapRef}>
            <button
              type="button"
              className={`statusbar-button is-zoom ${contentZoom !== DEFAULT_CONTENT_ZOOM ? "is-modified" : ""} ${zoomPopoverOpen ? "is-open" : ""}`}
              title={
                onChangeZoom
                  ? t("点击调节正文缩放，双击恢复 100% (Ctrl+0)")
                  : t("点击恢复 100% 缩放 (Ctrl+0)")
              }
              aria-expanded={onChangeZoom ? zoomPopoverOpen : undefined}
              aria-haspopup={onChangeZoom ? "dialog" : undefined}
              onClick={(event) => {
                setEncodingMenuOpen(false);
                if (onChangeZoom) {
                  const next = !zoomPopoverOpen;
                  if (next) {
                    const btn = event.currentTarget;
                    const rect = btn.getBoundingClientRect();
                    const bounds = btn.closest(".canvas-sheet")?.getBoundingClientRect() ?? {
                      left: 0,
                      right: window.innerWidth,
                    };
                    const spaceLeft = rect.right - bounds.left;
                    const spaceRight = bounds.right - rect.left;
                    setZoomAlignLeft(spaceLeft < 252 && spaceRight > spaceLeft);
                    window.dispatchEvent(new Event("folio:dismiss-popovers"));
                  }
                  setZoomPopoverOpen(next);
                } else {
                  onResetZoom?.();
                }
              }}
              onDoubleClick={() => {
                onResetZoom?.();
                setZoomPopoverOpen(false);
              }}
            >
              {contentZoom}%
            </button>

            {onChangeZoom && zoomPopoverOpen && (
              <div
                className={`zoom-popover ${zoomAlignLeft ? "is-align-left" : ""}`}
                role="dialog"
                aria-label={t("正文缩放")}
              >
                <div className="zoom-popover-header">
                  <span className="zoom-popover-title">{t("正文缩放")}</span>
                  <button
                    type="button"
                    className={`zoom-popover-reset ${contentZoom === DEFAULT_CONTENT_ZOOM ? "is-default" : ""}`}
                    title={t("点击恢复 100% 缩放 (Ctrl+0)")}
                    onClick={() => onResetZoom?.()}
                  >
                    {contentZoom}%
                  </button>
                </div>

                <div className="zoom-slider-row">
                  <button
                    type="button"
                    className="zoom-step-btn"
                    title={t("缩小正文")}
                    aria-label={t("缩小正文")}
                    disabled={contentZoom <= MIN_CONTENT_ZOOM}
                    onClick={() => onChangeZoom(clampContentZoom(contentZoom - CONTENT_ZOOM_STEP))}
                  >
                    <Minus size={12.5} strokeWidth={2} />
                  </button>

                  <div
                    className="zoom-slider-track-wrap"
                    style={
                      {
                        "--zoom-fill-pct": `${zoomFillPct}%`,
                      } as CSSProperties
                    }
                  >
                    <span
                      className="zoom-default-tick"
                      style={{ left: `${zoomDefaultTickPct}%` }}
                      aria-hidden="true"
                    />
                    <input
                      type="range"
                      className="zoom-range-input"
                      min={MIN_CONTENT_ZOOM}
                      max={MAX_CONTENT_ZOOM}
                      step={CONTENT_ZOOM_SLIDER_STEP}
                      value={contentZoom}
                      aria-label={t("缩放比例滑块")}
                      onChange={(event) =>
                        onChangeZoom(snapContentZoom(Number(event.target.value)))
                      }
                    />
                  </div>

                  <button
                    type="button"
                    className="zoom-step-btn"
                    title={t("放大正文")}
                    aria-label={t("放大正文")}
                    disabled={contentZoom >= MAX_CONTENT_ZOOM}
                    onClick={() => onChangeZoom(clampContentZoom(contentZoom + CONTENT_ZOOM_STEP))}
                  >
                    <Plus size={12.5} strokeWidth={2} />
                  </button>
                </div>

                <div className="zoom-preset-row">
                  {CONTENT_ZOOM_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className={`zoom-preset-btn ${contentZoom === preset ? "is-active" : ""}`}
                      onClick={() => onChangeZoom(preset)}
                    >
                      {preset}%
                    </button>
                  ))}
                </div>

                <div className="zoom-popover-hint">
                  {t("Ctrl + 滚轮快速缩放 · 双击重置")}
                </div>
              </div>
            )}
          </div>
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
              {localeShortLabel(locale)}
            </button>
          </>
        )}
      </div>
    </footer>
  );
}
