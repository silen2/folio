import { useState } from "react";
import {
  BookOpen,
  ChevronRight,
  Clock,
  ExternalLink,
  File,
  FilePlus2,
  FolderOpen,
  Home,
  Settings,
  Terminal,
} from "lucide-react";
import type { Translator } from "../../lib/i18n";
import { baseName } from "../../lib/paths";

export interface MainMenuProps {
  hasWorkspace: boolean;
  recentFolders: string[];
  onNewEntry: () => void;
  onOpenFolder: () => void;
  onOpenFile?: () => void;
  onOpenFolderNewWindow: () => void;
  onOpenRecent: (folder: string) => void;
  onReturnWelcome: () => void;
  onOpenManual?: () => void;
  onOpenCommandPalette?: () => void;
  onOpenSettings: () => void;
  t: Translator;
}

export function MainMenu({
  hasWorkspace,
  recentFolders,
  onNewEntry,
  onOpenFolder,
  onOpenFile,
  onOpenFolderNewWindow,
  onOpenRecent,
  onReturnWelcome,
  onOpenManual,
  onOpenCommandPalette,
  onOpenSettings,
  t,
}: MainMenuProps) {
  const [recentOpen, setRecentOpen] = useState(false);

  const closeRecent = () => setRecentOpen(false);

  return (
    <div className="menu-popover" role="menu" onMouseLeave={closeRecent}>
      <button
        type="button"
        className="menu-item"
        role="menuitem"
        disabled={!hasWorkspace}
        onMouseEnter={closeRecent}
        onClick={onNewEntry}
      >
        <span className="menu-item-icon"><FilePlus2 size={15} strokeWidth={1.85} /></span>
        <span className="menu-item-label">{t("新建文件或文件夹")}</span>
      </button>

      <button type="button" className="menu-item" role="menuitem" onMouseEnter={closeRecent} onClick={onOpenFolder}>
        <span className="menu-item-icon"><FolderOpen size={15} strokeWidth={1.85} /></span>
        <span className="menu-item-label">{t("打开文件夹…")}</span>
      </button>

      {onOpenFile && (
        <button type="button" className="menu-item" role="menuitem" onMouseEnter={closeRecent} onClick={onOpenFile}>
          <span className="menu-item-icon"><File size={15} strokeWidth={1.85} /></span>
          <span className="menu-item-label">{t("打开文件…")}</span>
        </button>
      )}

      <button type="button" className="menu-item" role="menuitem" onMouseEnter={closeRecent} onClick={onOpenFolderNewWindow}>
        <span className="menu-item-icon"><ExternalLink size={15} strokeWidth={1.85} /></span>
        <span className="menu-item-label">{t("在新窗口中打开文件夹…")}</span>
      </button>

      <div className="menu-submenu-item">
        <button
          type="button"
          className="menu-item"
          role="menuitem"
          aria-expanded={recentOpen}
          onClick={() => setRecentOpen((open) => !open)}
          onMouseEnter={() => setRecentOpen(true)}
        >
          <span className="menu-item-icon"><Clock size={15} strokeWidth={1.85} /></span>
          <span className="menu-item-label">{t("最近的工作区")}</span>
          <ChevronRight size={14} strokeWidth={1.85} />
        </button>

        {recentOpen && (
          <div className="menu-submenu-anchor">
            <div className="menu-submenu" role="menu">
              {recentFolders.length > 0 ? (
                recentFolders.map((folder) => (
                  <button
                    key={folder}
                    type="button"
                    className="menu-recent-item"
                    role="menuitem"
                    title={folder}
                    onClick={() => onOpenRecent(folder)}
                  >
                    <strong>{baseName(folder)}</strong>
                    <span>{folder}</span>
                  </button>
                ))
              ) : (
                <div className="menu-empty">{t("暂无最近工作区")}</div>
              )}
            </div>
          </div>
        )}
      </div>

      {hasWorkspace && (
        <>
          <div className="menu-separator" role="separator" />
          <button type="button" className="menu-item" role="menuitem" onMouseEnter={closeRecent} onClick={onReturnWelcome}>
            <span className="menu-item-icon"><Home size={15} strokeWidth={1.85} /></span>
            <span className="menu-item-label">{t("返回欢迎页")}</span>
          </button>
        </>
      )}

      <div className="menu-separator" role="separator" />

      {onOpenCommandPalette && (
        <button type="button" className="menu-item" role="menuitem" onMouseEnter={closeRecent} onClick={onOpenCommandPalette}>
          <span className="menu-item-icon"><Terminal size={15} strokeWidth={1.85} /></span>
          <span className="menu-item-label">{t("命令面板")}</span>
          <kbd className="keycap">Ctrl+Shift+P</kbd>
        </button>
      )}

      {onOpenManual && (
        <button type="button" className="menu-item" role="menuitem" onMouseEnter={closeRecent} onClick={onOpenManual}>
          <span className="menu-item-icon"><BookOpen size={15} strokeWidth={1.85} /></span>
          <span className="menu-item-label">{t("使用手册")}</span>
          <ExternalLink size={12.5} strokeWidth={1.85} style={{ opacity: 0.6 }} />
        </button>
      )}

      <button type="button" className="menu-item" role="menuitem" onMouseEnter={closeRecent} onClick={onOpenSettings}>
        <span className="menu-item-icon"><Settings size={15} strokeWidth={1.85} /></span>
        <span className="menu-item-label">{t("偏好设置")}</span>
        <kbd className="keycap">Ctrl+,</kbd>
      </button>
    </div>
  );
}
