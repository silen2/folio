import { useEffect, useRef } from "react";
import {
  Columns2,
  Copy,
  CopyX,
  FolderOpen,
  Link2,
  Pin,
  PinOff,
  RotateCcw,
  SquareX,
  Star,
  Unlink2,
  X,
} from "lucide-react";
import type { Translator } from "../../lib/i18n";

export interface TabContextMenuState {
  path: string;
  x: number;
  y: number;
}

export interface TabContextMenuProps {
  menu: TabContextMenuState;
  isCompared: boolean;
  isPinned?: boolean;
  isFavorite?: boolean;
  canCompare: boolean;
  compareDisabledReason?: string;
  canCloseOthers: boolean;
  canReopenClosed?: boolean;
  onToggleCompare: (path: string) => void;
  onTogglePin?: (path: string) => void;
  onToggleFavorite?: (path: string) => void;
  onRevealInExplorer?: (path: string) => void;
  onCopyPath?: (path: string) => void;
  onCopyRelativePath?: (path: string) => void;
  onReopenClosedTab?: () => void;
  onCloseTab: (path: string) => void;
  onCloseOtherTabs: (path: string) => void;
  onCloseAllTabs: () => void;
  onClose: () => void;
  t: Translator;
}

export function TabContextMenu({
  menu,
  isCompared,
  isPinned = false,
  isFavorite = false,
  canCompare,
  compareDisabledReason,
  canCloseOthers,
  canReopenClosed = false,
  onToggleCompare,
  onTogglePin,
  onToggleFavorite,
  onRevealInExplorer,
  onCopyPath,
  onCopyRelativePath,
  onReopenClosedTab,
  onCloseTab,
  onCloseOtherTabs,
  onCloseAllTabs,
  onClose,
  t,
}: TabContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (event.isComposing || event.keyCode === 229) return;
        if (document.querySelector(".modal-backdrop")) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        onClose();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [onClose]);

  const maxLeft = typeof window !== "undefined" ? Math.max(8, window.innerWidth - 230) : menu.x;
  const maxTop = typeof window !== "undefined" ? Math.max(8, window.innerHeight - 340) : menu.y;
  const left = Math.min(menu.x, maxLeft);
  const top = Math.min(menu.y, maxTop);

  const compareDisabled = !isCompared && !canCompare;

  return (
    <div
      ref={ref}
      className="context-menu tab-context-menu"
      role="menu"
      aria-label={t("文件")}
      style={{ left, top }}
    >
      {onTogglePin && (
        <button
          type="button"
          className="menu-item"
          role="menuitem"
          onClick={() => {
            onTogglePin(menu.path);
            onClose();
          }}
        >
          <span className="menu-item-icon">
            {isPinned ? <PinOff size={14} strokeWidth={1.85} /> : <Pin size={14} strokeWidth={1.85} />}
          </span>
          <span className="menu-item-label">
            {t(isPinned ? "取消固定标签页" : "固定标签页")}
          </span>
        </button>
      )}

      <button
        type="button"
        className="menu-item"
        role="menuitem"
        disabled={compareDisabled}
        title={compareDisabled ? compareDisabledReason : undefined}
        onClick={() => {
          onToggleCompare(menu.path);
          onClose();
        }}
      >
        <span className="menu-item-icon">
          {isCompared ? (
            <Unlink2 size={14} strokeWidth={1.85} />
          ) : (
            <Columns2 size={14} strokeWidth={1.85} />
          )}
        </span>
        <span className="menu-item-label">
          {t(isCompared ? "取消分页对比" : "分页对比")}
        </span>
      </button>

      <div className="menu-separator" role="separator" />

      {(onToggleFavorite || onRevealInExplorer || onCopyPath || onCopyRelativePath) && (
        <>
          {onToggleFavorite && (
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={() => {
                onToggleFavorite(menu.path);
                onClose();
              }}
            >
              <span className="menu-item-icon">
                <Star
                  size={14}
                  strokeWidth={1.85}
                  fill={isFavorite ? "currentColor" : "none"}
                />
              </span>
              <span className="menu-item-label">
                {t(isFavorite ? "取消收藏" : "收藏文档")}
              </span>
            </button>
          )}
          {onRevealInExplorer && (
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={() => {
                onRevealInExplorer(menu.path);
                onClose();
              }}
            >
              <span className="menu-item-icon">
                <FolderOpen size={14} strokeWidth={1.85} />
              </span>
              <span className="menu-item-label">{t("在资源管理器中显示")}</span>
            </button>
          )}
          {onCopyPath && (
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={() => {
                onCopyPath(menu.path);
                onClose();
              }}
            >
              <span className="menu-item-icon">
                <Copy size={14} strokeWidth={1.85} />
              </span>
              <span className="menu-item-label">{t("复制绝对路径")}</span>
            </button>
          )}
          {onCopyRelativePath && (
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={() => {
                onCopyRelativePath(menu.path);
                onClose();
              }}
            >
              <span className="menu-item-icon">
                <Link2 size={14} strokeWidth={1.85} />
              </span>
              <span className="menu-item-label">{t("复制相对路径")}</span>
            </button>
          )}
          <div className="menu-separator" role="separator" />
        </>
      )}

      {onReopenClosedTab && (
        <>
          <button
            type="button"
            className="menu-item"
            role="menuitem"
            disabled={!canReopenClosed}
            onClick={() => {
              onReopenClosedTab();
              onClose();
            }}
          >
            <span className="menu-item-icon">
              <RotateCcw size={13.5} strokeWidth={1.85} />
            </span>
            <span className="menu-item-label">{t("恢复已关闭标签页")}</span>
            <kbd className="keycap">Ctrl+Shift+T</kbd>
          </button>
          <div className="menu-separator" role="separator" />
        </>
      )}

      <button
        type="button"
        className="menu-item"
        role="menuitem"
        onClick={() => {
          onCloseTab(menu.path);
          onClose();
        }}
      >
        <span className="menu-item-icon">
          <X size={14} strokeWidth={1.9} />
        </span>
        <span className="menu-item-label">{t("关闭当前页")}</span>
      </button>

      <button
        type="button"
        className="menu-item"
        role="menuitem"
        disabled={!canCloseOthers}
        onClick={() => {
          onCloseOtherTabs(menu.path);
          onClose();
        }}
      >
        <span className="menu-item-icon">
          <CopyX size={14} strokeWidth={1.85} />
        </span>
        <span className="menu-item-label">{t("关闭其他页")}</span>
      </button>

      <button
        type="button"
        className="menu-item"
        role="menuitem"
        onClick={() => {
          onCloseAllTabs();
          onClose();
        }}
      >
        <span className="menu-item-icon">
          <SquareX size={14} strokeWidth={1.85} />
        </span>
        <span className="menu-item-label">{t("关闭全部页")}</span>
      </button>
    </div>
  );
}
