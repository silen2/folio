import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  ArrowUpCircle,
  BookOpen,
  ChevronRight,
  ClipboardCopy,
  Clock,
  Code2,
  Columns2,
  Download,
  FolderTree,
  Keyboard,
  ListTree,
  Maximize2,
  Menu,
  Minus,
  MoreHorizontal,
  PanelLeftOpen,
  Pin,
  Plus,
  Printer,
  Save,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Table,
  Unlink2,
} from "lucide-react";
import type {
  CsvViewMode,
  FileKind,
  JsonViewMode,
  PageWidth,
  SaveState,
  TextViewMode,
  ViewMode,
} from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { breadcrumbSegments } from "../../lib/paths";
import {
  CONTENT_ZOOM_SLIDER_STEP,
  DEFAULT_CONTENT_ZOOM,
  MAX_CONTENT_ZOOM,
  MIN_CONTENT_ZOOM,
  snapContentZoom,
} from "../../lib/preferences";
import { WindowControls } from "../chrome/WindowControls";
import { SegmentedTrack } from "../chrome/SegmentedTrack";
import { PageWidthPicker } from "./PageWidthPicker";

export interface EditorHeaderProps {
  workspaceRoot: string;
  currentPath?: string;
  fileKind?: FileKind;
  sidebarVisible: boolean;
  menuOpen: boolean;
  maximized: boolean;
  viewMode: ViewMode;
  compareMode?: boolean;
  outlineOpen: boolean;
  jsonViewMode: JsonViewMode;
  csvViewMode: CsvViewMode;
  textViewMode?: TextViewMode;
  toolFeedback?: string;
  isDirty: boolean;
  saveState: SaveState;
  pageWidth?: PageWidth;
  contentZoom?: number;
  alwaysOnTop?: boolean;
  zenMode?: boolean;
  availableUpdateVersion?: string;
  onOpenUpdateSettings?: () => void;
  onChangePageWidth?: (width: PageWidth) => void;
  onChangeZoom?: (zoom: number) => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onResetZoom?: () => void;
  onToggleAlwaysOnTop?: () => void;
  onToggleZenMode?: () => void;
  onFormatPangu?: () => void;
  onExportPdf?: () => void;
  onExportHtml?: () => void;
  onCopyRichText?: (preset?: "tech" | "wechat" | "feishu") => void;
  onOpenShortcuts?: () => void;
  onOpenManual?: () => void;
  onOpenLocalHistory?: () => void;
  onOpenMdHealth?: () => void;
  onInsertMdToc?: () => void;
  onExpandSidebar: () => void;
  onToggleMenu: () => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
  onSave: () => void;
  onMarkdownMode: (mode: ViewMode) => void;
  onExitCompare?: () => void;
  onToggleOutline: () => void;
  onJsonViewMode: (mode: JsonViewMode) => void;
  onCsvViewMode: (mode: CsvViewMode) => void;
  onTextViewMode?: (mode: TextViewMode) => void;
  onCloseWindow: () => void;
  t: Translator;
}

export function EditorHeader({
  workspaceRoot,
  currentPath,
  fileKind,
  sidebarVisible,
  menuOpen,
  maximized,
  viewMode,
  compareMode = false,
  outlineOpen,
  jsonViewMode,
  csvViewMode,
  textViewMode = "edit",
  toolFeedback,
  isDirty,
  saveState,
  pageWidth = "default",
  contentZoom = 100,
  alwaysOnTop = false,
  zenMode = false,
  availableUpdateVersion,
  onOpenUpdateSettings,
  onChangePageWidth,
  onChangeZoom,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  onToggleAlwaysOnTop,
  onToggleZenMode,
  onFormatPangu,
  onExportPdf,
  onExportHtml,
  onCopyRichText,
  onOpenShortcuts,
  onOpenManual,
  onOpenLocalHistory,
  onOpenMdHealth,
  onInsertMdToc,
  onExpandSidebar,
  onToggleMenu,
  onOpenSearch,
  onOpenSettings,
  onSave,
  onMarkdownMode,
  onExitCompare,
  onToggleOutline,
  onJsonViewMode,
  onCsvViewMode,
  onTextViewMode,
  onCloseWindow,
  t,
}: EditorHeaderProps) {
  const segments = currentPath ? breadcrumbSegments(workspaceRoot, currentPath) : [];
  const [docMenuOpen, setDocMenuOpen] = useState(false);
  const docMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (zenMode) {
      setDocMenuOpen(false);
    }
  }, [zenMode]);

  useEffect(() => {
    const onDismiss = () => setDocMenuOpen(false);
    window.addEventListener("folio:dismiss-popovers", onDismiss);
    return () => window.removeEventListener("folio:dismiss-popovers", onDismiss);
  }, []);

  useEffect(() => {
    if (!docMenuOpen) return;
    const onPointerDown = (event: globalThis.MouseEvent) => {
      if (docMenuRef.current && !docMenuRef.current.contains(event.target as Node)) {
        setDocMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape") {
        if (document.querySelector(".modal-backdrop")) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        setDocMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [docMenuOpen]);

  return (
    <header className="canvas-topbar">
      <div className="canvas-topbar-left">
        {!sidebarVisible && (
          <>
            <button
              type="button"
              className={`icon-btn topbar-menu-btn ${menuOpen ? "is-active" : ""}`}
              title={t("主菜单")}
              aria-label={t("主菜单")}
              onClick={onToggleMenu}
            >
              <Menu size={15} strokeWidth={1.9} />
            </button>
            <button
              type="button"
              className="icon-btn"
              title={t("展开侧边栏")}
              aria-label={t("展开侧边栏")}
              onClick={onExpandSidebar}
            >
              <PanelLeftOpen size={15} strokeWidth={1.9} />
            </button>
            <span className="topbar-divider" aria-hidden="true" />
          </>
        )}

        <div className="editor-breadcrumb" title={currentPath ?? ""}>
          {segments.length > 0 ? (
            segments.map((segment, index) => {
              const isLast = index === segments.length - 1;
              return (
                <span key={`${segment}-${index}`} className="breadcrumb-item">
                  {index > 0 && <ChevronRight size={13} className="breadcrumb-sep" />}
                  <span className={`breadcrumb-segment ${isLast ? "is-current" : ""}`}>
                    {segment}
                  </span>
                </span>
              );
            })
          ) : (
            <span className="breadcrumb-segment">{t("未打开文件")}</span>
          )}
          {isDirty && (
            <span
              className="dirty-indicator"
              title={t("有未保存的更改")}
              aria-label={t("有未保存的更改")}
            />
          )}
        </div>
      </div>

      <div className="canvas-drag-spacer" data-tauri-drag-region />

      <div className="canvas-topbar-right">
        {toolFeedback && <span className="tool-feedback">{toolFeedback}</span>}

        {fileKind === "md" && (
          <>
            <SegmentedTrack
              activeKey={compareMode ? "preview" : viewMode}
              className="segmented"
              role="group"
              aria-label={t("Markdown 视图模式")}
            >
              <button
                type="button"
                className={`segmented-item ${!compareMode && viewMode === "text" ? "is-selected" : ""}`}
                disabled={compareMode}
                title={compareMode ? t("分页对比模式下不可切换") : undefined}
                onClick={() => onMarkdownMode("text")}
              >
                <Code2 size={13} strokeWidth={1.9} />
                <span>{t("源码模式")}</span>
              </button>
              <button
                type="button"
                className={`segmented-item ${!compareMode && viewMode === "split" ? "is-selected" : ""}`}
                disabled={compareMode}
                title={compareMode ? t("分页对比模式下不可切换") : undefined}
                onClick={() => onMarkdownMode("split")}
              >
                <Columns2 size={13} strokeWidth={1.9} />
                <span>{t("分栏")}</span>
              </button>
              <button
                type="button"
                className={`segmented-item ${compareMode || viewMode === "preview" ? "is-selected" : ""}`}
                onClick={() => onMarkdownMode("preview")}
              >
                <BookOpen size={13} strokeWidth={1.9} />
                <span>{t("阅读")}</span>
              </button>
            </SegmentedTrack>
            {!compareMode && viewMode !== "text" && (
              <button
                type="button"
                className={`icon-btn ${outlineOpen ? "is-active" : ""}`}
                title={t("显示或隐藏目录大纲")}
                aria-label={t("目录大纲")}
                aria-pressed={outlineOpen}
                onClick={onToggleOutline}
              >
                <ListTree size={15} strokeWidth={1.9} />
              </button>
            )}
          </>
        )}

        {fileKind === "json" && (
          <SegmentedTrack
            activeKey={compareMode ? "tree" : jsonViewMode}
            className="segmented"
            role="group"
            aria-label={t("JSON 工具")}
          >
            <button
              type="button"
              className={`segmented-item ${!compareMode && jsonViewMode === "code" ? "is-selected" : ""}`}
              disabled={compareMode}
              title={compareMode ? t("分页对比模式下不可切换") : undefined}
              onClick={() => onJsonViewMode("code")}
            >
              <Code2 size={13} strokeWidth={1.9} />
              <span>{t("源码")}</span>
            </button>
            <button
              type="button"
              className={`segmented-item ${compareMode || jsonViewMode === "tree" ? "is-selected" : ""}`}
              onClick={() => onJsonViewMode("tree")}
            >
              <FolderTree size={13} strokeWidth={1.9} />
              <span>{t("树形")}</span>
            </button>
            <button
              type="button"
              className={`segmented-item ${!compareMode && jsonViewMode === "table" ? "is-selected" : ""}`}
              disabled={compareMode}
              title={compareMode ? t("分页对比模式下不可切换") : undefined}
              onClick={() => onJsonViewMode("table")}
            >
              <Table size={13} strokeWidth={1.9} />
              <span>{t("表格")}</span>
            </button>
          </SegmentedTrack>
        )}

        {fileKind === "csv" && (
          <SegmentedTrack
            activeKey={compareMode ? "table" : csvViewMode}
            className="segmented"
            role="group"
            aria-label={t("CSV 工具")}
          >
            <button
              type="button"
              className={`segmented-item ${compareMode || csvViewMode === "table" ? "is-selected" : ""}`}
              onClick={() => onCsvViewMode("table")}
            >
              <Table size={13} strokeWidth={1.9} />
              <span>{t("表格")}</span>
            </button>
            <button
              type="button"
              className={`segmented-item ${!compareMode && csvViewMode === "text" ? "is-selected" : ""}`}
              disabled={compareMode}
              title={compareMode ? t("分页对比模式下不可切换") : undefined}
              onClick={() => onCsvViewMode("text")}
            >
              <Code2 size={13} strokeWidth={1.9} />
              <span>{t("源码")}</span>
            </button>
          </SegmentedTrack>
        )}

        {fileKind === "text" && onTextViewMode && (
          <SegmentedTrack
            activeKey={compareMode ? "edit" : textViewMode}
            className="segmented"
            role="group"
            aria-label={t("文本分析视图")}
          >
            <button
              type="button"
              className={`segmented-item ${compareMode || textViewMode === "edit" ? "is-selected" : ""}`}
              onClick={() => onTextViewMode("edit")}
            >
              <Code2 size={13} strokeWidth={1.9} />
              <span>{t("编辑")}</span>
            </button>
            <button
              type="button"
              className={`segmented-item ${!compareMode && textViewMode === "analyze" ? "is-selected" : ""}`}
              disabled={compareMode}
              title={compareMode ? t("分页对比模式下不可切换") : undefined}
              onClick={() => onTextViewMode("analyze")}
            >
              <BookOpen size={13} strokeWidth={1.9} />
              <span>{t("分析阅读")}</span>
            </button>
          </SegmentedTrack>
        )}

        {compareMode && onExitCompare && (
          <button
            type="button"
            className="tool-btn"
            title={t("取消分页对比")}
            aria-label={t("退出对比")}
            onClick={onExitCompare}
          >
            <Unlink2 size={13} strokeWidth={1.9} />
            <span>{t("退出对比")}</span>
          </button>
        )}

        {currentPath && (
          <button
            type="button"
            className={`tool-btn ${isDirty ? "is-save-dirty" : ""}`}
            title={t(isDirty ? "有未保存的更改" : "已保存")}
            aria-label={t("保存")}
            disabled={!isDirty || saveState === "saving"}
            onClick={onSave}
          >
            <Save size={13.5} strokeWidth={1.9} />
            <span>{saveState === "saving" ? t("保存中…") : t("保存")}</span>
          </button>
        )}

        {alwaysOnTop && onToggleAlwaysOnTop && (
          <button
            type="button"
            className="icon-btn is-active"
            title={t("取消窗口置顶")}
            aria-label={t("取消窗口置顶")}
            aria-pressed="true"
            onClick={onToggleAlwaysOnTop}
          >
            <Pin size={14} strokeWidth={2} />
          </button>
        )}

        <div className="doc-menu-wrap" ref={docMenuRef}>
          <button
            type="button"
            className={`icon-btn ${docMenuOpen ? "is-active" : ""}`}
            title={t("文档菜单")}
            aria-label={t("文档菜单")}
            aria-haspopup="dialog"
            aria-expanded={docMenuOpen}
            onClick={() => {
              const next = !docMenuOpen;
              if (next) {
                window.dispatchEvent(new Event("folio:dismiss-popovers"));
              }
              setDocMenuOpen(next);
            }}
          >
            <MoreHorizontal size={15.5} strokeWidth={1.9} />
          </button>

          {docMenuOpen && (
            <div className="doc-menu-popover" role="dialog" aria-label={t("文档菜单")}>
              <div className="doc-menu-section">
                <div className="doc-menu-header">
                  <span className="doc-menu-title">{t("页宽设置")}</span>
                  <span className="doc-menu-hint">{t("为当前窗口选择合适页宽")}</span>
                </div>
                <PageWidthPicker
                  value={pageWidth}
                  onChange={(nextWidth) => onChangePageWidth?.(nextWidth)}
                  t={t}
                />
              </div>

              {(onZoomOut || onZoomIn || onResetZoom) && (
                <>
                  <div className="menu-separator" />
                  <div className="doc-menu-row">
                    <span className="doc-menu-row-label">{t("正文缩放")}</span>
                    <div className="zoom-stepper" role="group" aria-label={t("正文缩放")}>
                      <button
                        type="button"
                        className="zoom-step-btn"
                        title={t("缩小正文")}
                        aria-label={t("缩小正文")}
                        disabled={contentZoom <= MIN_CONTENT_ZOOM}
                        onClick={onZoomOut}
                      >
                        <Minus size={12.5} strokeWidth={2} />
                      </button>
                      <button
                        type="button"
                        className="zoom-value-btn"
                        title={t("恢复默认缩放")}
                        aria-label={t("恢复默认缩放")}
                        onClick={onResetZoom}
                      >
                        {contentZoom}%
                      </button>
                      <button
                        type="button"
                        className="zoom-step-btn"
                        title={t("放大正文")}
                        aria-label={t("放大正文")}
                        disabled={contentZoom >= MAX_CONTENT_ZOOM}
                        onClick={onZoomIn}
                      >
                        <Plus size={12.5} strokeWidth={2} />
                      </button>
                    </div>
                  </div>
                  {onChangeZoom && (
                    <div className="doc-menu-zoom-slider">
                      <div
                        className="zoom-slider-track-wrap"
                        style={
                          {
                            "--zoom-fill-pct": `${((contentZoom - MIN_CONTENT_ZOOM) / (MAX_CONTENT_ZOOM - MIN_CONTENT_ZOOM)) * 100}%`,
                          } as CSSProperties
                        }
                      >
                        <span
                          className="zoom-default-tick"
                          style={{
                            left: `${((DEFAULT_CONTENT_ZOOM - MIN_CONTENT_ZOOM) / (MAX_CONTENT_ZOOM - MIN_CONTENT_ZOOM)) * 100}%`,
                          }}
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
                    </div>
                  )}
                </>
              )}

              {onToggleAlwaysOnTop && (
                <div className="doc-menu-row">
                  <span className="doc-menu-row-label">
                    <Pin size={13.5} strokeWidth={1.9} className="doc-menu-row-icon" />
                    <span>{t("窗口置顶")}</span>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={alwaysOnTop}
                    aria-label={t("窗口置顶")}
                    className={`toggle-switch is-compact ${alwaysOnTop ? "is-on" : ""}`}
                    onClick={onToggleAlwaysOnTop}
                  >
                    <span className="toggle-thumb" />
                  </button>
                </div>
              )}

              {onToggleZenMode && (
                <div className="doc-menu-row">
                  <span className="doc-menu-row-label">
                    <Maximize2 size={13.5} strokeWidth={1.9} className="doc-menu-row-icon" />
                    <span>{t("专注模式")}</span>
                    <kbd className="keycap">F11</kbd>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={zenMode}
                    aria-label={t("专注模式")}
                    className={`toggle-switch is-compact ${zenMode ? "is-on" : ""}`}
                    onClick={() => {
                      setDocMenuOpen(false);
                      onToggleZenMode();
                    }}
                  >
                    <span className="toggle-thumb" />
                  </button>
                </div>
              )}

              {onFormatPangu && (fileKind === "md" || fileKind === "text") && (
                <>
                  <div className="menu-separator" />
                  <button
                    type="button"
                    className="menu-item"
                    disabled={compareMode}
                    title={
                      compareMode
                        ? t("分页对比模式下暂不支持排版优化")
                        : t("自动在中英文与数字之间补齐空格，跳过代码与链接")
                    }
                    onClick={() => {
                      setDocMenuOpen(false);
                      onFormatPangu();
                    }}
                  >
                    <span className="menu-item-icon">
                      <Sparkles size={14} strokeWidth={1.85} />
                    </span>
                    <span className="menu-item-label">{t("盘古之白（中英文加空格）")}</span>
                  </button>
                </>
              )}

              {!compareMode &&
                fileKind === "md" &&
                (onExportPdf || onExportHtml || onCopyRichText) && (
                  <>
                    <div className="menu-separator" />
                    <div className="menu-section-label">{t("导出与分享")}</div>
                    {onExportPdf && (
                      <button
                        type="button"
                        className="menu-item"
                        onClick={() => {
                          setDocMenuOpen(false);
                          onExportPdf();
                        }}
                      >
                        <span className="menu-item-icon">
                          <Printer size={14} strokeWidth={1.85} />
                        </span>
                        <span className="menu-item-label">{t("打印 / 导出 PDF")}</span>
                      </button>
                    )}
                    {onExportHtml && (
                      <button
                        type="button"
                        className="menu-item"
                        onClick={() => {
                          setDocMenuOpen(false);
                          onExportHtml();
                        }}
                      >
                        <span className="menu-item-icon">
                          <Download size={14} strokeWidth={1.85} />
                        </span>
                        <span className="menu-item-label">{t("导出独立 HTML…")}</span>
                      </button>
                    )}
                    {onCopyRichText && (
                      <>
                        <button
                          type="button"
                          className="menu-item"
                          onClick={() => {
                            setDocMenuOpen(false);
                            onCopyRichText("tech");
                          }}
                        >
                          <span className="menu-item-icon">
                            <ClipboardCopy size={14} strokeWidth={1.85} />
                          </span>
                          <span className="menu-item-label">{t("复制为富文本")}</span>
                        </button>
                        <div className="menu-preset-row" role="group" aria-label={t("富文本排版样式")}>
                          {(
                            [
                              ["tech", t("技术风")],
                              ["wechat", t("公众号")],
                              ["feishu", t("飞书")],
                            ] as const
                          ).map(([preset, label]) => (
                            <button
                              key={preset}
                              type="button"
                              className="menu-preset-pill"
                              onClick={() => {
                                setDocMenuOpen(false);
                                onCopyRichText(preset);
                              }}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </>
                )}

              <div className="menu-separator" />
              {onOpenLocalHistory && !compareMode && currentPath && (
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    setDocMenuOpen(false);
                    onOpenLocalHistory();
                  }}
                >
                  <span className="menu-item-icon">
                    <Clock size={14} strokeWidth={1.85} />
                  </span>
                  <span className="menu-item-label">{t("本地修改历史…")}</span>
                </button>
              )}
              {onInsertMdToc && !compareMode && fileKind === "md" && (
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    setDocMenuOpen(false);
                    onInsertMdToc();
                  }}
                >
                  <span className="menu-item-icon">
                    <ListTree size={14} strokeWidth={1.85} />
                  </span>
                  <span className="menu-item-label">{t("插入 / 更新目录（TOC）")}</span>
                </button>
              )}
              {onOpenMdHealth && !compareMode && fileKind === "md" && (
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    setDocMenuOpen(false);
                    onOpenMdHealth();
                  }}
                >
                  <span className="menu-item-icon">
                    <Sparkles size={14} strokeWidth={1.85} />
                  </span>
                  <span className="menu-item-label">{t("文档链接与图片体检…")}</span>
                </button>
              )}
              {onOpenShortcuts && (
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    setDocMenuOpen(false);
                    onOpenShortcuts();
                  }}
                >
                  <span className="menu-item-icon">
                    <Keyboard size={14} strokeWidth={1.85} />
                  </span>
                  <span className="menu-item-label">{t("快捷键速查")}</span>
                  <kbd className="keycap">Ctrl+/</kbd>
                </button>
              )}
              {onOpenManual && (
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    setDocMenuOpen(false);
                    onOpenManual();
                  }}
                >
                  <span className="menu-item-icon">
                    <BookOpen size={14} strokeWidth={1.85} />
                  </span>
                  <span className="menu-item-label">{t("使用手册")}</span>
                </button>
              )}
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  setDocMenuOpen(false);
                  onOpenSettings();
                }}
              >
                <span className="menu-item-icon">
                  <SlidersHorizontal size={14} strokeWidth={1.85} />
                </span>
                <span className="menu-item-label">{t("更多外观设置…")}</span>
              </button>
            </div>
          )}
        </div>

        {availableUpdateVersion && onOpenUpdateSettings && (
          <button
            type="button"
            className="update-available-pill"
            title={t("发现 Folio {version}，点击查看并静默更新", {
              version: availableUpdateVersion,
            })}
            aria-label={t("发现 Folio {version}，点击查看并静默更新", {
              version: availableUpdateVersion,
            })}
            onClick={onOpenUpdateSettings}
          >
            <ArrowUpCircle size={13} strokeWidth={2.1} />
            <span>v{availableUpdateVersion}</span>
          </button>
        )}

        {!sidebarVisible && (
          <>
            <span className="topbar-divider" aria-hidden="true" />
            <button
              type="button"
              className="icon-btn"
              title={t("搜索")}
              aria-label={t("搜索")}
              onClick={onOpenSearch}
            >
              <Search size={14.5} strokeWidth={1.9} />
            </button>
            <button
              type="button"
              className="icon-btn"
              title={t("设置")}
              aria-label={t("设置")}
              onClick={onOpenSettings}
            >
              <Settings size={14.5} strokeWidth={1.9} />
            </button>
          </>
        )}

        <span className="topbar-divider" aria-hidden="true" />
        <WindowControls
          maximized={maximized}
          onCloseWindow={onCloseWindow}
          t={t}
        />
      </div>
    </header>
  );
}
