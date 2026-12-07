import { useEffect, useRef } from "react";
import { Columns2, CopyX, RotateCcw, SquareX, Unlink2, X } from "lucide-react";
import type { Translator } from "../../lib/i18n";

export interface TabContextMenuState {
  path: string;
  x: number;
  y: number;
}

export interface TabContextMenuProps {
  menu: TabContextMenuState;
  isCompared: boolean;
  canCompare: boolean;
  compareDisabledReason?: string;
  canCloseOthers: boolean;
  canReopenClosed?: boolean;
  onToggleCompare: (path: string) => void;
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
  canCompare,
  compareDisabledReason,
  canCloseOthers,
  canReopenClosed = false,
  onToggleCompare,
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
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  const maxLeft = typeof window !== "undefined" ? Math.max(8, window.innerWidth - 220) : menu.x;
  const maxTop = typeof window !== "undefined" ? Math.max(8, window.innerHeight - 190) : menu.y;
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
