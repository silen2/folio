import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { AlignLeft, Braces, FileSearch, FileText, Table, X } from "lucide-react";
import type { FileKind, FileNode } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { normalizePathKey } from "../../lib/paths";
import {
  flattenWorkspaceFiles,
  rankQuickOpenFiles,
  sliceHighlightedRanges,
} from "../../lib/quickOpen";
import { Modal } from "./Modal";

function QuickKindIcon({ kind }: { kind?: FileKind }) {
  if (kind === "md") return <FileText size={14} strokeWidth={1.9} />;
  if (kind === "json") return <Braces size={14} strokeWidth={1.9} />;
  if (kind === "csv") return <Table size={14} strokeWidth={1.9} />;
  return <AlignLeft size={14} strokeWidth={1.9} />;
}

export interface QuickOpenModalProps {
  tree: FileNode[];
  workspaceRoot?: string;
  activePath?: string;
  openPaths: string[];
  recentPaths: string[];
  onSelectFile: (node: FileNode) => void;
  onClose: () => void;
  t: Translator;
}

export function QuickOpenModal({
  tree,
  workspaceRoot,
  activePath,
  openPaths,
  recentPaths,
  onSelectFile,
  onClose,
  t,
}: QuickOpenModalProps) {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  const allFiles = useMemo(
    () => flattenWorkspaceFiles(tree, workspaceRoot),
    [tree, workspaceRoot],
  );

  const openPathSet = useMemo(
    () => new Set(openPaths.map((path) => normalizePathKey(path))),
    [openPaths],
  );
  const recentOrder = useMemo(() => {
    const map = new Map<string, number>();
    recentPaths.forEach((path, idx) => {
      const key = normalizePathKey(path);
      if (!map.has(key)) map.set(key, idx);
    });
    return map;
  }, [recentPaths]);

  const rankedItems = useMemo(
    () =>
      rankQuickOpenFiles(allFiles, query, {
        activePath,
        openPaths: openPathSet,
        recentOrder,
      }),
    [activePath, allFiles, openPathSet, query, recentOrder],
  );

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, rankedItems.length]);

  useEffect(() => {
    const row = rowRefs.current.get(selectedIndex);
    if (row && typeof row.scrollIntoView === "function") {
      row.scrollIntoView({ block: "nearest" });
    }
  }, [selectedIndex]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelectedIndex((idx) =>
        rankedItems.length ? (idx + 1) % rankedItems.length : 0,
      );
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelectedIndex((idx) =>
        rankedItems.length ? (idx - 1 + rankedItems.length) % rankedItems.length : 0,
      );
      return;
    }
    if (event.key === "Enter") {
      if (event.target instanceof HTMLButtonElement) return;
      event.preventDefault();
      const target = rankedItems[selectedIndex];
      if (target) {
        onSelectFile(target.file.node);
        onClose();
      }
    }
  };

  return (
    <Modal onClose={onClose} alignTop>
      <div
        className="quick-open-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t("快速切换文件")}
        onKeyDown={handleKeyDown}
      >
        <div className="search-input-bar">
          <FileSearch size={16} strokeWidth={2} className="search-input-icon" />
          <input
            ref={inputRef}
            autoFocus
            className="search-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("输入文件名、路径或拼音首字母…")}
            spellCheck={false}
          />
          <button
            type="button"
            className="icon-btn"
            title={t("关闭")}
            aria-label={t("关闭")}
            onClick={onClose}
          >
            <X size={15} strokeWidth={2} />
          </button>
        </div>

        <div className="quick-open-list" role="listbox" aria-label={t("快速切换文件")}>
          {allFiles.length === 0 ? (
            <div className="search-empty">{t("此工作区中暂无符合筛选条件的文档。")}</div>
          ) : rankedItems.length === 0 ? (
            <div className="search-empty">{t("未找到匹配文件")}</div>
          ) : (
            rankedItems.map((item, idx) => {
              const isSelected = idx === selectedIndex;
              const nameChunks = sliceHighlightedRanges(item.file.name, item.nameMatches);
              const dirChunks = item.file.dirPath
                ? sliceHighlightedRanges(item.file.dirPath, item.dirMatches)
                : [];
              return (
                <button
                  key={item.file.node.path}
                  ref={(node) => {
                    if (node) rowRefs.current.set(idx, node);
                    else rowRefs.current.delete(idx);
                  }}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  aria-label={item.file.relPath}
                  className={`quick-open-item ${isSelected ? "is-selected" : ""}`}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => {
                    onSelectFile(item.file.node);
                    onClose();
                  }}
                >
                  <span className={`tree-icon kind-${item.file.kind ?? "text"}`}>
                    <QuickKindIcon kind={item.file.kind} />
                  </span>
                  <span className="quick-open-copy">
                    <span className="quick-open-name">
                      {nameChunks.map((chunk, cIdx) =>
                        chunk.match ? (
                          <mark key={cIdx}>{chunk.text}</mark>
                        ) : (
                          <span key={cIdx}>{chunk.text}</span>
                        ),
                      )}
                    </span>
                    {dirChunks.length > 0 && (
                      <span className="quick-open-dir">
                        {dirChunks.map((chunk, cIdx) =>
                          chunk.match ? (
                            <mark key={cIdx}>{chunk.text}</mark>
                          ) : (
                            <span key={cIdx}>{chunk.text}</span>
                          ),
                        )}
                      </span>
                    )}
                  </span>
                  {item.isActive ? (
                    <span className="quick-open-badge is-active">{t("当前")}</span>
                  ) : item.isOpen ? (
                    <span className="quick-open-badge">{t("已打开")}</span>
                  ) : null}
                </button>
              );
            })
          )}
        </div>

        <div className="search-footer">
          <span>
            {query.trim()
              ? t("匹配 {matched} / {total} 个文件", {
                  matched: rankedItems.length,
                  total: allFiles.length,
                })
              : t("共 {total} 个文件 · 最近访问优先", { total: allFiles.length })}
          </span>
          <div className="search-footer-hints">
            <span>
              <kbd className="keycap">↑↓</kbd> {t("选择")}
            </span>
            <span>
              <kbd className="keycap">Enter</kbd> {t("跳转")}
            </span>
            <span>
              <kbd className="keycap">Esc</kbd> {t("关闭")}
            </span>
          </div>
        </div>
      </div>
    </Modal>
  );
}
