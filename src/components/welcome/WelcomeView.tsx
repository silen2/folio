import type { MouseEvent } from "react";
import {
  AlignLeft,
  ArrowUpCircle,
  BookOpen,
  Braces,
  ChevronDown,
  ExternalLink,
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
import type { ThemePreference } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { baseName } from "../../lib/paths";
import { currentDesktopWindow, isDesktopRuntime } from "../../lib/desktop";
import { WindowControls } from "../chrome/WindowControls";
import { SegmentedTrack } from "../chrome/SegmentedTrack";

export interface WelcomeViewProps {
  recentFolders: string[];
  themePreference: ThemePreference;
  menuOpen: boolean;
  maximized: boolean;
  availableUpdateVersion?: string;
  onOpenUpdateSettings?: () => void;
  onToggleMenu: () => void;
  onChooseFolder: () => void;
  onOpenRecent: (folder: string) => void;
  onOpenRecentNewWindow: (folder: string) => void;
  onRemoveRecent: (folder: string) => void;
  onClearRecent: () => void;
  onSelectTheme: (theme: ThemePreference) => void;
  onOpenSettings: () => void;
  onCloseWindow: () => void;
  t: Translator;
}

const THEME_OPTIONS: { id: ThemePreference; label: string; icon: typeof Sun }[] = [
  { id: "light", label: "纯净白", icon: Sun },
  { id: "paper", label: "暖纸白", icon: BookOpen },
  { id: "dark", label: "深邃暗", icon: Moon },
  { id: "system", label: "跟随系统", icon: Monitor },
];

export function WelcomeView({
  recentFolders,
  themePreference,
  menuOpen,
  maximized,
  availableUpdateVersion,
  onOpenUpdateSettings,
  onToggleMenu,
  onChooseFolder,
  onOpenRecent,
  onOpenRecentNewWindow,
  onRemoveRecent,
  onClearRecent,
  onSelectTheme,
  onOpenSettings,
  onCloseWindow,
  t,
}: WelcomeViewProps) {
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
              <button type="button" className="btn" onClick={onOpenSettings}>
                <Settings size={15} strokeWidth={1.85} />
                <span>{t("偏好设置")}</span>
              </button>
            </div>

            <div className="welcome-bento" aria-hidden="true">
              <div className="bento-tile">
                <span className="bento-icon kind-md">
                  <FileText size={15} strokeWidth={1.9} />
                </span>
                <div className="bento-copy">
                  <strong>Markdown</strong>
                  <span>{t("出版级排版、分栏与大纲导航")}</span>
                </div>
              </div>
              <div className="bento-tile">
                <span className="bento-icon kind-json">
                  <Braces size={15} strokeWidth={1.9} />
                </span>
                <div className="bento-copy">
                  <strong>JSON</strong>
                  <span>{t("语法高亮、代码折叠与一键校验")}</span>
                </div>
              </div>
              <div className="bento-tile">
                <span className="bento-icon kind-csv">
                  <Table size={15} strokeWidth={1.9} />
                </span>
                <div className="bento-copy">
                  <strong>CSV</strong>
                  <span>{t("交互表格、快速筛选与行内编辑")}</span>
                </div>
              </div>
              <div className="bento-tile">
                <span className="bento-icon kind-text">
                  <AlignLeft size={15} strokeWidth={1.9} />
                </span>
                <div className="bento-copy">
                  <strong>Plain Text</strong>
                  <span>{t("无干扰等宽排版与跨项目检索")}</span>
                </div>
              </div>
            </div>
          </section>

          <section className="welcome-recent-card">
            <div className="welcome-recent-header">
              <h2>{t("最近打开")}</h2>
              {recentFolders.length > 0 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={onClearRecent}
                >
                  {t("清除记录")}
                </button>
              )}
            </div>

            <div className="welcome-recent-body">
              {recentFolders.length > 0 ? (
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
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
