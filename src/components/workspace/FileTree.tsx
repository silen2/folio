import {
  useMemo,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type MutableRefObject,
} from "react";
import {
  AlignLeft,
  Braces,
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
  MoreHorizontal,
  Table,
} from "lucide-react";
import type { FileKind, FileNode } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { samePath } from "../../lib/paths";

export interface VisibleTreeItem {
  node: FileNode;
  parentPath?: string;
}

export function flattenVisibleTree(
  nodes: FileNode[],
  expanded: Set<string>,
  parentPath?: string,
  out: VisibleTreeItem[] = [],
): VisibleTreeItem[] {
  for (const node of nodes) {
    out.push({ node, parentPath });
    if (node.is_dir && expanded.has(node.path) && node.children && node.children.length > 0) {
      flattenVisibleTree(node.children, expanded, node.path, out);
    }
  }
  return out;
}

export interface FileTreeProps {
  nodes: FileNode[];
  expanded: Set<string>;
  activePath?: string;
  contextNodePath?: string;
  onToggleDir: (path: string) => void;
  onOpenFile: (node: FileNode) => void;
  onOpenContextMenu: (node: FileNode, x: number, y: number) => void;
  onRenameNode?: (node: FileNode) => void;
  onDeleteNode?: (node: FileNode) => void;
  t: Translator;
  nested?: boolean;
  rowRefs?: MutableRefObject<Map<string, HTMLButtonElement>>;
}

function FileKindIcon({ kind }: { kind?: FileKind }) {
  if (kind === "md") return <FileText size={14} strokeWidth={1.85} />;
  if (kind === "json") return <Braces size={14} strokeWidth={1.85} />;
  if (kind === "csv") return <Table size={14} strokeWidth={1.85} />;
  return <AlignLeft size={14} strokeWidth={1.85} />;
}

export function FileTree({
  nodes,
  expanded,
  activePath,
  contextNodePath,
  onToggleDir,
  onOpenFile,
  onOpenContextMenu,
  onRenameNode,
  onDeleteNode,
  t,
  nested = false,
  rowRefs: externalRowRefs,
}: FileTreeProps) {
  const internalRowRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const sharedRowRefs = externalRowRefs ?? internalRowRefs;

  const visibleItems = useMemo(
    () => (nested ? [] : flattenVisibleTree(nodes, expanded)),
    [expanded, nested, nodes],
  );

  const focusPath = (targetPath: string) => {
    const btn = sharedRowRefs.current.get(targetPath);
    if (!btn) return;
    btn.focus();
    if (typeof btn.scrollIntoView === "function") {
      btn.scrollIntoView({ block: "nearest" });
    }
  };

  const handleTreeKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    if (nested || visibleItems.length === 0) return;
    const rowEl = (event.target as HTMLElement).closest<HTMLElement>("[data-tree-path]");
    const currentPath = rowEl?.dataset.treePath;
    if (!currentPath) return;
    const idx = visibleItems.findIndex((item) => item.node.path === currentPath);
    if (idx < 0) return;
    const current = visibleItems[idx];

    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = visibleItems[Math.min(visibleItems.length - 1, idx + 1)];
      if (next) focusPath(next.node.path);
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      const prev = visibleItems[Math.max(0, idx - 1)];
      if (prev) focusPath(prev.node.path);
      return;
    }

    if (event.key === "Home") {
      event.preventDefault();
      focusPath(visibleItems[0].node.path);
      return;
    }

    if (event.key === "End") {
      event.preventDefault();
      focusPath(visibleItems[visibleItems.length - 1].node.path);
      return;
    }

    if (event.key === "ArrowRight") {
      event.preventDefault();
      if (current.node.is_dir) {
        if (!expanded.has(current.node.path)) {
          onToggleDir(current.node.path);
        } else if (current.node.children && current.node.children.length > 0) {
          focusPath(current.node.children[0].path);
        }
      }
      return;
    }

    if (event.key === "ArrowLeft") {
      event.preventDefault();
      if (current.node.is_dir && expanded.has(current.node.path)) {
        onToggleDir(current.node.path);
      } else if (current.parentPath) {
        focusPath(current.parentPath);
      }
      return;
    }

    const noModifier = !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;

    if (event.key === "F2" && noModifier && onRenameNode) {
      event.preventDefault();
      onRenameNode(current.node);
      return;
    }

    if (event.key === "Delete" && noModifier && onDeleteNode) {
      event.preventDefault();
      onDeleteNode(current.node);
    }
  };

  const triggerMenuFromContext = (event: MouseEvent, node: FileNode) => {
    event.preventDefault();
    onOpenContextMenu(node, event.clientX, event.clientY);
  };

  const triggerMenuFromButton = (event: MouseEvent<HTMLButtonElement>, node: FileNode) => {
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    onOpenContextMenu(node, rect.right, rect.bottom + 4);
  };

  return (
    <ul
      className={nested ? "tree-children" : "tree-list"}
      role={nested ? "group" : "tree"}
      aria-label={nested ? undefined : t("文件")}
      onKeyDown={nested ? undefined : handleTreeKeyDown}
    >
      {nodes.map((node) => {
        const isOpen = node.is_dir && expanded.has(node.path);
        const isActive = !node.is_dir && samePath(activePath, node.path);
        const isMenuOpen = samePath(contextNodePath, node.path);

        return (
          <li key={node.path} role="none">
            <div
              className={`tree-item ${isActive ? "is-active" : ""} ${isMenuOpen ? "is-menu-open" : ""}`}
              onContextMenu={(event) => triggerMenuFromContext(event, node)}
            >
              {node.is_dir ? (
                <button
                  ref={(el) => {
                    if (el) sharedRowRefs.current.set(node.path, el);
                    else sharedRowRefs.current.delete(node.path);
                  }}
                  type="button"
                  className="tree-row"
                  data-tree-path={node.path}
                  aria-expanded={isOpen}
                  onClick={() => onToggleDir(node.path)}
                >
                  <span className={`tree-chevron ${isOpen ? "is-open" : ""}`}>
                    <ChevronRight size={13} strokeWidth={2} />
                  </span>
                  <span className="tree-icon is-folder">
                    {isOpen ? (
                      <FolderOpen size={14} strokeWidth={1.85} />
                    ) : (
                      <Folder size={14} strokeWidth={1.85} />
                    )}
                  </span>
                  <span className="tree-label">{node.name}</span>
                </button>
              ) : (
                <button
                  ref={(el) => {
                    if (el) sharedRowRefs.current.set(node.path, el);
                    else sharedRowRefs.current.delete(node.path);
                  }}
                  type="button"
                  className="tree-row"
                  data-tree-path={node.path}
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => onOpenFile(node)}
                >
                  <span className={`tree-icon kind-${node.extension ?? "text"}`}>
                    <FileKindIcon kind={node.extension} />
                  </span>
                  <span className="tree-label">{node.name}</span>
                </button>
              )}

              <button
                type="button"
                className="tree-more-btn"
                title={t("更多操作")}
                aria-label={`${node.name} ${t("更多操作")}`}
                onClick={(event) => triggerMenuFromButton(event, node)}
              >
                <MoreHorizontal size={14} strokeWidth={1.9} />
              </button>
            </div>

            {isOpen && node.children && node.children.length > 0 && (
              <FileTree
                nodes={node.children}
                expanded={expanded}
                activePath={activePath}
                contextNodePath={contextNodePath}
                onToggleDir={onToggleDir}
                onOpenFile={onOpenFile}
                onOpenContextMenu={onOpenContextMenu}
                onRenameNode={onRenameNode}
                onDeleteNode={onDeleteNode}
                t={t}
                nested
                rowRefs={sharedRowRefs}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}
