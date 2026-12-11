import { useState, type MouseEvent } from "react";
import {
  AlignLeft,
  ArrowUpCircle,
  ArrowUpRight,
  BookOpen,
  Braces,
  ChevronDown,
  ExternalLink,
  File,
  FileText,
  Folder,
  FolderOpen,
  Monitor,
  Moon,
  Settings,
  Sun,
  Table,
  X,
} from "lucide-react";
import appIcon from "../../assets/folio-icon.png";
import type { FileKind, ThemePreference } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { baseName, parentDir, supportedFileKind } from "../../lib/paths";
import { currentDesktopWindow, isDesktopRuntime } from "../../lib/desktop";
import { WindowControls } from "../chrome/WindowControls";
import { SegmentedTrack } from "../chrome/SegmentedTrack";

export interface WelcomeViewProps {
  recentFolders: string[];
  recentFiles?: string[];
  themePreference: ThemePreference;
  menuOpen: boolean;
  maximized: boolean;
  availableUpdateVersion?: string;
  onOpenUpdateSettings?: () => void;
  onToggleMenu: () => void;
  onChooseFolder: () => void;
  onChooseFile?: () => void;
  onOpenRecent: (folder: string) => void;
  onOpenRecentNewWindow: (folder: string) => void;
  onRemoveRecent: (folder: string) => void;
  onClearRecent: () => void;
  onOpenRecentFile?: (filePath: string) => void;
  onRemoveRecentFile?: (filePath: string) => void;
  onClearRecentFiles?: () => void;
  onOpenSample?: (kind: FileKind) => void;
  onSelectTheme: (theme: ThemePreference) => void;
  onOpenSettings: () => void;
  onCloseWindow: () => void;
  t: Translator;
}

function RecentFileIcon({ kind }: { kind?: FileKind }) {
  if (kind === "md") return <FileText size={15} strokeWidth={1.85} />;
  if (kind === "json") return <Braces size={15} strokeWidth={1.85} />;
  if (kind === "csv") return <Table size={15} strokeWidth={1.85} />;
  return <AlignLeft size={15} strokeWidth={1.85} />;
}

const THEME_OPTIONS: { id: ThemePreference; label: string; icon: typeof Sun }[] = [
  { id: "light", label: "纯净白", icon: Sun },
  { id: "paper", label: "暖纸白", icon: BookOpen },
  { id: "dark", label: "深邃暗", icon: Moon },
  { id: "system", label: "跟随系统", icon: Monitor },
];

export function WelcomeView({
  recentFolders,
  recentFiles = [],
  themePreference,
  menuOpen,
  maximized,
  availableUpdateVersion,
  onOpenUpdateSettings,
  onToggleMenu,
  onChooseFolder,
  onChooseFile,
  onOpenRecent,
  onOpenRecentNewWindow,
  onRemoveRecent,
  onClearRecent,
  onOpenRecentFile,
  onRemoveRecentFile,
  onClearRecentFiles,
  onOpenSample,
  onSelectTheme,
  onOpenSettings,
  onCloseWindow,
  t,
}: WelcomeViewProps) {
  const [recentTab, setRecentTab] = useState<"folders" | "files">("folders");
  const handleDragMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    if (event.button === 0 && event.detail === 1 && isDesktopRuntime()) {
      void currentDesktopWindow().startDragging();
    }
  };

  const handleDragDoubleClick = () => {
    if (isDesktopRuntime()) {
      void currentDesktopWindow().toggleMaximize();
    }
  };

  return (
    <div className="welcome-shell">
      <header className="welcome-topbar">
        <button
          type="button"
          className={`welcome-brand-trigger ${menuOpen ? "is-active" : ""}`}
          title={t("主菜单")}
          aria-label={t("主菜单")}
          aria-expanded={menuOpen}
          onClick={onToggleMenu}
        >
          <img src={appIcon} alt="Folio" />
          <span>Folio</span>
          <ChevronDown size={13} strokeWidth={2} style={{ color: "var(--text-muted)" }} />
        </button>

        <div
          className="welcome-drag"
          data-tauri-drag-region
          onMouseDown={handleDragMouseDown}
          onDoubleClick={handleDragDoubleClick}
        />

        <div className="welcome-topbar-right">
          <SegmentedTrack
            activeKey={themePreference}
            className="segmented"
            role="radiogroup"
            aria-label={t("主题风格")}
          >
            {THEME_OPTIONS.map((option) => {
              const Icon = option.icon;
              const selected = themePreference === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`segmented-item ${selected ? "is-selected" : ""}`}
                  onClick={() => onSelectTheme(option.id)}
                >
                  <Icon size={12.5} strokeWidth={1.9} />
                  <span>{t(option.label)}</span>
                </button>
              );
            })}
          </SegmentedTrack>

          {availableUpdateVersion && onOpenUpdateSettings && (
            <button
              type="button"
              className="update-available-pill"
              title={t("发现 Folio {version}，点击查看并静默更新", {
                version: availableUpdateVersion,
              })}
              onClick={onOpenUpdateSettings}
            >
              <ArrowUpCircle size={13} strokeWidth={2.1} />
              <span>v{availableUpdateVersion}</span>
            </button>
          )}

          <button
            type="button"
            className="icon-btn"
            title={t("设置")}
            aria-label={t("设置")}
            onClick={onOpenSettings}
          >
            <Settings size={15} strokeWidth={1.85} />
          </button>

          <span className="topbar-divider" aria-hidden="true" />
          <WindowControls
            maximized={maximized}
            onCloseWindow={onCloseWindow}
            t={t}
          />
        </div>
      </header>

      <div className="welcome-scroll">
        <div className="welcome-grid">
          <section className="welcome-editorial">
            <div className="welcome-badge-row">
              <div className="welcome-emblem">
                <img src={appIcon} alt="Folio" />
              </div>
              <span className="welcome-eyebrow">{t("本地文档阅读工作台")}</span>
            </div>

            <h1>{t("安静阅读与编辑你的本地文档")}</h1>

            <p className="welcome-subtitle">
              {t("专为本地 Markdown、JSON、CSV 与纯文本打造的轻量桌面阅读器与编辑器。")}
            </p>

            <div className="welcome-actions">
              <button type="button" className="btn btn-primary" onClick={onChooseFolder}>
                <FolderOpen size={16} strokeWidth={2} />
                <span>{t("打开文件夹")}</span>
              </button>
              {onChooseFile && (
                <button type="button" className="btn" onClick={onChooseFile}>
                  <File size={15} strokeWidth={1.9} />
                  <span>{t("打开文件")}</span>
                </button>
              )}
              <button type="button" className="btn" onClick={onOpenSettings}>
                <Settings size={15} strokeWidth={1.85} />
                <span>{t("偏好设置")}</span>
              </button>
            </div>

            <div className="welcome-bento" role="group" aria-label={t("体验四种格式示例")}>
              {(
                [
                  {
                    kind: "md" as const,
                    title: "Markdown",
                    iconClass: "kind-md",
                    Icon: FileText,
                    desc: "排版、Callout、Mermaid、公式与大纲",
                  },
                  {
                    kind: "json" as const,
                    title: "JSON",
                    iconClass: "kind-json",
                    Icon: Braces,
                    desc: "树/表视图、JSONPath、校验与互转",
                  },
                  {
                    kind: "csv" as const,
                    title: "CSV / Excel",
                    iconClass: "kind-csv",
                    Icon: Table,
                    desc: "交互表格、彩虹列、分组聚合与本地化",
                  },
                  {
                    kind: "text" as const,
                    title: "Text / Log",
                    iconClass: "kind-text",
                    Icon: AlignLeft,
                    desc: "日志分析、堆栈折叠、书签与行处理",
                  },
                ] as const
              ).map(({ kind, title, iconClass, Icon, desc }) => (
                <button
                  key={kind}
                  type="button"
                  className={`bento-tile ${onOpenSample ? "is-interactive" : ""}`}
                  disabled={!onOpenSample}
                  title={t("点击打开 {format} 交互示例（仅内存运行）", { format: title })}
                  onClick={() => onOpenSample?.(kind)}
                >
                  <span className={`bento-icon ${iconClass}`}>
                    <Icon size={15} strokeWidth={1.9} />
                  </span>
                  <div className="bento-copy">
                    <div className="bento-copy-head">
                      <strong>{title}</strong>
                      {onOpenSample && (
                        <span className="bento-try-pill">
                          <span>{t("示例")}</span>
                          <ArrowUpRight size={11} strokeWidth={2.2} />
                        </span>
                      )}
                    </div>
                    <span className="bento-copy-desc">{t(desc)}</span>
                  </div>
                </button>
              ))}
            </div>
          </section>

          <section className="welcome-recent-card">
            <div className="welcome-recent-header">
              <div style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                <h2>{t("最近打开")}</h2>
                {onOpenRecentFile && (
                  <SegmentedTrack activeKey={recentTab} className="segmented" role="tablist">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={recentTab === "folders"}
                      className={`segmented-item ${recentTab === "folders" ? "is-selected" : ""}`}
                      onClick={() => setRecentTab("folders")}
                    >
                      <span>{t("文件夹")}</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={recentTab === "files"}
                      className={`segmented-item ${recentTab === "files" ? "is-selected" : ""}`}
                      onClick={() => setRecentTab("files")}
                    >
                      <span>{t("文档")}</span>
                    </button>
                  </SegmentedTrack>
                )}
              </div>
              {recentTab === "folders" && recentFolders.length > 0 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={onClearRecent}
                >
                  {t("清除记录")}
                </button>
              )}
              {recentTab === "files" && recentFiles.length > 0 && onClearRecentFiles && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={onClearRecentFiles}
                >
                  {t("清除记录")}
                </button>
              )}
            </div>

            <div className="welcome-recent-body">
              {recentTab === "folders" ? (
                recentFolders.length > 0 ? (
                  recentFolders.map((folder) => (
                    <div key={folder} className="recent-row">
                      <button
                        type="button"
                        className="recent-row-main"
                        onClick={() => onOpenRecent(folder)}
                      >
                        <span className="recent-folder-badge">
                          <Folder size={16} strokeWidth={1.85} />
                        </span>
                        <span className="recent-folder-meta">
                          <strong>{baseName(folder)}</strong>
                          <span>{folder}</span>
                        </span>
                      </button>
                      <div className="recent-row-actions">
                        <button
                          type="button"
                          className="icon-btn"
                          title={t("在新窗口中打开")}
                          aria-label={t("在新窗口中打开")}
                          onClick={() => onOpenRecentNewWindow(folder)}
                        >
                          <ExternalLink size={14} strokeWidth={1.85} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title={t("从列表中移除")}
                          aria-label={t("从列表中移除")}
                          onClick={() => onRemoveRecent(folder)}
                        >
                          <X size={14} strokeWidth={1.85} />
                        </button>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="welcome-empty-recent">
                    <span className="welcome-empty-badge">
                      <FolderOpen size={20} strokeWidth={1.7} />
                    </span>
                    <span>{t("尚未打开过文件夹。历史记录仅保存在本机。")}</span>
                  </div>
                )
              ) : recentFiles.length > 0 ? (
                recentFiles.map((filePath) => {
                  const kind = supportedFileKind(filePath);
                  return (
                    <div key={filePath} className="recent-row">
                      <button
                        type="button"
                        className="recent-row-main"
                        onClick={() => onOpenRecentFile?.(filePath)}
                      >
                        <span className={`recent-folder-badge kind-${kind ?? "text"}`}>
                          <RecentFileIcon kind={kind} />
                        </span>
                        <span className="recent-folder-meta">
                          <strong>{baseName(filePath)}</strong>
                          <span>{parentDir(filePath)}</span>
                        </span>
                      </button>
                      {onRemoveRecentFile && (
                        <div className="recent-row-actions">
                          <button
                            type="button"
                            className="icon-btn"
                            title={t("从列表中移除")}
                            aria-label={t("从列表中移除")}
                            onClick={() => onRemoveRecentFile(filePath)}
                          >
                            <X size={14} strokeWidth={1.85} />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              ) : (
                <div className="welcome-empty-recent">
                  <span className="welcome-empty-badge">
                    <File size={20} strokeWidth={1.7} />
                  </span>
                  <span>{t("尚未打开过文档。历史记录仅保存在本机。")}</span>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
