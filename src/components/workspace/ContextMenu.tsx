import { useEffect, useRef } from "react";
import { Copy, FilePlus2, FolderOpen, Link2, Pencil, Star, Trash2 } from "lucide-react";
import type { FileNode } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";

export interface ContextMenuState {
  node: FileNode;
  x: number;
  y: number;
}

export interface ContextMenuProps {
  menu: ContextMenuState;
  isFavorite?: boolean;
  onToggleFavorite?: (node: FileNode) => void;
  onRevealInExplorer?: (node: FileNode) => void;
  onCopyPath?: (node: FileNode) => void;
  onCopyRelativePath?: (node: FileNode) => void;
  onCreate: (node: FileNode) => void;
  onRename: (node: FileNode) => void;
  onDelete: (node: FileNode) => void;
  onClose: () => void;
  t: Translator;
}

export function ContextMenu({
  menu,
  isFavorite = false,
  onToggleFavorite,
  onRevealInExplorer,
  onCopyPath,
  onCopyRelativePath,
  onCreate,
  onRename,
  onDelete,
  onClose,
  t,
}: ContextMenuProps) {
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

  const maxLeft = typeof window !== "undefined" ? Math.max(8, window.innerWidth - 220) : menu.x;
  const maxTop = typeof window !== "undefined" ? Math.max(8, window.innerHeight - 290) : menu.y;
  const left = Math.min(menu.x, maxLeft);
  const top = Math.min(menu.y, maxTop);

  return (
    <div
      ref={ref}
      className="context-menu"
      role="menu"
      style={{ left, top }}
    >
      {!menu.node.is_dir && onToggleFavorite && (
        <>
          <button
            type="button"
            className="menu-item"
            role="menuitem"
            onClick={() => {
              onToggleFavorite(menu.node);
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
          <div className="menu-separator" role="separator" />
        </>
      )}

      <button
        type="button"
        className="menu-item"
        role="menuitem"
        onClick={() => {
          onCreate(menu.node);
          onClose();
        }}
      >
        <span className="menu-item-icon"><FilePlus2 size={14} strokeWidth={1.85} /></span>
        <span className="menu-item-label">{t(menu.node.is_dir ? "在此新建…" : "新建")}</span>
      </button>

      <button
        type="button"
        className="menu-item"
        role="menuitem"
        onClick={() => {
          onRename(menu.node);
          onClose();
        }}
      >
        <span className="menu-item-icon"><Pencil size={14} strokeWidth={1.85} /></span>
        <span className="menu-item-label">{t("重命名")}</span>
      </button>

      {(onRevealInExplorer || onCopyPath || onCopyRelativePath) && (
        <>
          <div className="menu-separator" role="separator" />
          {onRevealInExplorer && (
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={() => {
                onRevealInExplorer(menu.node);
                onClose();
              }}
            >
              <span className="menu-item-icon"><FolderOpen size={14} strokeWidth={1.85} /></span>
              <span className="menu-item-label">{t("在资源管理器中显示")}</span>
            </button>
          )}
          {onCopyPath && (
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={() => {
                onCopyPath(menu.node);
                onClose();
              }}
            >
              <span className="menu-item-icon"><Copy size={14} strokeWidth={1.85} /></span>
              <span className="menu-item-label">{t("复制绝对路径")}</span>
            </button>
          )}
          {onCopyRelativePath && (
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={() => {
                onCopyRelativePath(menu.node);
                onClose();
              }}
            >
              <span className="menu-item-icon"><Link2 size={14} strokeWidth={1.85} /></span>
              <span className="menu-item-label">{t("复制相对路径")}</span>
            </button>
          )}
        </>
      )}

      <div className="menu-separator" role="separator" />

      <button
        type="button"
        className="menu-item is-danger"
        role="menuitem"
        onClick={() => {
          onDelete(menu.node);
          onClose();
        }}
      >
        <span className="menu-item-icon"><Trash2 size={14} strokeWidth={1.85} /></span>
        <span className="menu-item-label">{t("删除")}</span>
      </button>
    </div>
  );
}
