import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  AlignLeft,
  ArrowUpRight,
  Braces,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  FileText,
  ReplaceAll,
  Search,
  Table,
  X,
} from "lucide-react";
import type { FileKind, SearchMatch } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { isXlsxPath, relativePath } from "../../lib/paths";
import {
  MAX_PROJECT_SEARCH_RESULTS,
  buildCenteredSnippet,
  extractContextLines,
  groupMatchesByFile,
  splitHighlightSegments,
} from "../../lib/search";
import { Modal } from "./Modal";

const ALL_FILE_KINDS: { id: FileKind; label: string }[] = [
  { id: "md", label: "MD" },
  { id: "json", label: "JSON" },
  { id: "csv", label: "CSV" },
  { id: "text", label: "TXT" },
];

function KindIcon({ kind }: { kind?: FileKind }) {
  if (kind === "md") return <FileText size={13.5} strokeWidth={1.9} />;
  if (kind === "json") return <Braces size={13.5} strokeWidth={1.9} />;
  if (kind === "csv") return <Table size={13.5} strokeWidth={1.9} />;
  return <AlignLeft size={13.5} strokeWidth={1.9} />;
}

export interface SearchModalProps {
  scope?: "file" | "project";
  hasActiveFile: boolean;
  workspaceRoot?: string;
  query: string;
  /** The exact query string that produced the current `matches` array (used to prevent stale-query bulk replace during debounce). */
  searchedQuery?: string;
  /** True while debounced search results are out of date for the current query, flags, or kind filters. */
  searchStale?: boolean;
  matches: SearchMatch[];
  caseSensitive?: boolean;
  regex?: boolean;
  searchError?: string;
  selectedKinds?: FileKind[];
  onToggleKindFilter?: (kind: FileKind | "all") => void;
  onToggleCaseSensitive?: () => void;
  onToggleRegex?: () => void;
  onLoadFilePreview?: (path: string) => Promise<string>;
  onSwitchToInFileFind?: () => void;
  onReplaceInFiles?: (
    paths: string[],
    replacement: string,
  ) => Promise<{ filesUpdated: number; totalReplacements: number }>;
  onScopeChange?: (scope: "file" | "project") => void;
  onQueryChange: (query: string) => void;
  onSearch: () => void;
  onSelectMatch: (match: SearchMatch) => void;
  onClose: () => void;
  t: Translator;
}

export function SearchModal({
  hasActiveFile,
  workspaceRoot,
  query,
  searchedQuery,
  searchStale,
  matches,
  caseSensitive = false,
  regex = false,
  searchError,
  selectedKinds,
  onToggleKindFilter,
  onToggleCaseSensitive,
  onToggleRegex,
  onLoadFilePreview,
  onSwitchToInFileFind,
  onReplaceInFiles,
  onQueryChange,
  onSearch,
  onSelectMatch,
  onClose,
  t,
}: SearchModalProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [collapsedPaths, setCollapsedPaths] = useState<Set<string>>(() => new Set());
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [replaceValue, setReplaceValue] = useState("");
  const [excludedReplacePaths, setExcludedReplacePaths] = useState<Set<string>>(() => new Set());
  const [replacing, setReplacing] = useState(false);
  const [replaceSummary, setReplaceSummary] = useState<string | null>(null);
  const [previewState, setPreviewState] = useState<{
    path?: string;
    content?: string;
    loading: boolean;
    error: boolean;
  }>({ loading: false, error: false });

  const inputRef = useRef<HTMLInputElement>(null);
  const previewCacheRef = useRef<Map<string, string>>(new Map());
  const rowRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  const searchOptions = useMemo(
    () => ({ caseSensitive, regex }),
    [caseSensitive, regex],
  );

  const fileGroups = useMemo(
    () => groupMatchesByFile(matches, workspaceRoot),
    [matches, workspaceRoot],
  );

  const visibleMatches = useMemo(() => {
    const out: (SearchMatch & { flatIndex: number })[] = [];
    for (const group of fileGroups) {
      if (collapsedPaths.has(group.path)) continue;
      for (const item of group.matches) {
        out.push(item);
      }
    }
    return out;
  }, [collapsedPaths, fileGroups]);

  const flatIndexToVisIndex = useMemo(() => {
    const map = new Map<number, number>();
    visibleMatches.forEach((item, idx) => map.set(item.flatIndex, idx));
    return map;
  }, [visibleMatches]);

  useEffect(() => {
    const input = inputRef.current;
    if (input) {
      input.focus();
      input.select();
    }
  }, []);

  useEffect(() => {
    setSelectedIndex(0);
    setCollapsedPaths(new Set());
    setExcludedReplacePaths(new Set());
  }, [matches]);

  const replaceablePaths = useMemo(
    () =>
      fileGroups
        .map((g) => g.path)
        .filter((p) => Boolean(p) && !isXlsxPath(p) && !excludedReplacePaths.has(p)),
    [excludedReplacePaths, fileGroups],
  );

  const [previewVersion, setPreviewVersion] = useState(0);

  useEffect(() => {
    setReplaceSummary(null);
  }, [query, replaceValue]);

  const isSearchStale =
    Boolean(searchStale) || (searchedQuery !== undefined && searchedQuery !== query);

  const handleRunReplaceInFiles = async () => {
    if (!onReplaceInFiles || !query.trim() || searchError || isSearchStale || replaceablePaths.length === 0) return;
    setReplacing(true);
    setReplaceSummary(null);
    try {
      const res = await onReplaceInFiles(replaceablePaths, replaceValue);
      previewCacheRef.current.clear();
      setPreviewVersion((v) => v + 1);
      setReplaceSummary(
        t("已在 {files} 个文件中替换 {count} 处", {
          files: res.filesUpdated,
          count: res.totalReplacements,
        }),
      );
    } finally {
      setReplacing(false);
    }
  };

  useEffect(() => {
    if (visibleMatches.length === 0) {
      setSelectedIndex(0);
    } else if (selectedIndex >= visibleMatches.length) {
      setSelectedIndex(visibleMatches.length - 1);
    }
  }, [selectedIndex, visibleMatches.length]);

  const activeMatch = visibleMatches[selectedIndex] ?? matches[0];

  useEffect(() => {
    if (!activeMatch) return;
    const rowEl = rowRefs.current.get(activeMatch.flatIndex ?? 0);
    if (rowEl && typeof rowEl.scrollIntoView === "function") {
      rowEl.scrollIntoView({ block: "nearest" });
    }
  }, [activeMatch, selectedIndex]);

  useEffect(() => {
    const targetPath = activeMatch?.path;
    if (!targetPath || !onLoadFilePreview) {
      setPreviewState({ loading: false, error: false });
      return;
    }

    const cached = previewCacheRef.current.get(targetPath);
    if (cached !== undefined) {
      setPreviewState({ path: targetPath, content: cached, loading: false, error: false });
      return;
    }

    let cancelled = false;
    setPreviewState((prev) =>
      prev.path === targetPath ? prev : { path: targetPath, loading: true, error: false },
    );

    void onLoadFilePreview(targetPath)
      .then((text) => {
        if (cancelled) return;
        previewCacheRef.current.set(targetPath, text);
        setPreviewState({ path: targetPath, content: text, loading: false, error: false });
      })
      .catch(() => {
        if (cancelled) return;
        setPreviewState({ path: targetPath, loading: false, error: true });
      });

    return () => {
      cancelled = true;
    };
  }, [activeMatch?.path, onLoadFilePreview, previewVersion]);

  const contextLines = useMemo(() => {
    if (!activeMatch || previewState.path !== activeMatch.path || previewState.content === undefined) {
      return [];
    }
    return extractContextLines(previewState.content, activeMatch.line, 7);
  }, [activeMatch, previewState.content, previewState.path]);

  const allCollapsed =
    fileGroups.length > 0 && fileGroups.every((group) => collapsedPaths.has(group.path));

  const toggleGroup = (path: string) => {
    setCollapsedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const toggleCollapseAll = () => {
    if (allCollapsed) {
      setCollapsedPaths(new Set());
    } else {
      setCollapsedPaths(new Set(fileGroups.map((group) => group.path)));
    }
  };

  const emitSelectMatch = (item: SearchMatch) => {
    onSelectMatch({ path: item.path, line: item.line, text: item.text });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (activeMatch && !isSearchStale) {
        emitSelectMatch(activeMatch);
      } else {
        onSearch();
      }
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelectedIndex((idx) =>
        visibleMatches.length ? (idx + 1) % visibleMatches.length : 0,
      );
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelectedIndex((idx) =>
        visibleMatches.length ? (idx - 1 + visibleMatches.length) % visibleMatches.length : 0,
      );
    }
  };

  const allKindsActive =
    !selectedKinds || selectedKinds.length === ALL_FILE_KINDS.length;

  return (
    <Modal onClose={onClose} alignTop disableEscape={replacing}>
      <div
        className="search-dialog is-dual"
        role="dialog"
        aria-modal="true"
        aria-label={t("全项目搜索")}
      >
        <div className="search-input-bar">
          <Search size={16} strokeWidth={2} className="search-input-icon" />
          <input
            ref={inputRef}
            autoFocus
            className="search-input"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t("输入关键词搜索整个工作区…")}
            spellCheck={false}
          />

          <div className="search-flags-group">
            {onToggleCaseSensitive && (
              <button
                type="button"
                className={`search-flag-btn ${caseSensitive ? "is-active" : ""}`}
                title={t("区分大小写")}
                aria-label={t("区分大小写")}
                aria-pressed={caseSensitive}
                onClick={onToggleCaseSensitive}
              >
                Aa
              </button>
            )}
            {onToggleRegex && (
              <button
                type="button"
                className={`search-flag-btn ${regex ? "is-active" : ""}`}
                title={t("正则表达式")}
                aria-label={t("正则表达式")}
                aria-pressed={regex}
                onClick={onToggleRegex}
              >
                .*
              </button>
            )}
          </div>

          {hasActiveFile && onSwitchToInFileFind && (
            <button
              type="button"
              className="search-scope-pill"
              onClick={onSwitchToInFileFind}
            >
              {t("文件内搜索")}
            </button>
          )}

          {onReplaceInFiles && (
            <button
              type="button"
              className={`search-scope-pill ${replaceOpen ? "is-active" : ""}`}
              aria-pressed={replaceOpen}
              onClick={() => {
                setReplaceOpen((open) => !open);
                setReplaceSummary(null);
              }}
            >
              <ReplaceAll size={12.5} strokeWidth={1.9} />
              <span>{t("批量替换")}</span>
            </button>
          )}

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

        {replaceOpen && onReplaceInFiles && (
          <div className="search-replace-strip">
            <input
              type="text"
              className="search-replace-input"
              value={replaceValue}
              onChange={(e) => setReplaceValue(e.target.value)}
              placeholder={t("替换为…（将作用于勾选的匹配文件）")}
              aria-label={t("跨文件替换为")}
              spellCheck={false}
            />
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={
                replacing ||
                isSearchStale ||
                !query.trim() ||
                Boolean(searchError) ||
                replaceablePaths.length === 0
              }
              onClick={() => void handleRunReplaceInFiles()}
            >
              <ReplaceAll size={13} strokeWidth={2} />
              <span>
                {replacing
                  ? t("替换中…")
                  : t("替换所选 ({files} 个文件)", { files: replaceablePaths.length })}
              </span>
            </button>
            {replaceSummary && <span className="search-replace-done">{replaceSummary}</span>}
          </div>
        )}

        {onToggleKindFilter && (
          <div className="search-filter-strip">
            <div className="search-kind-chips" role="group" aria-label={t("筛选类型")}>
              <button
                type="button"
                className={`search-kind-chip ${allKindsActive ? "is-active" : ""}`}
                onClick={() => onToggleKindFilter("all")}
              >
                {t("全部类型")}
              </button>
              {ALL_FILE_KINDS.map((kind) => {
                const active = Boolean(selectedKinds?.includes(kind.id)) && !allKindsActive;
                return (
                  <button
                    key={kind.id}
                    type="button"
                    className={`search-kind-chip ${active ? "is-active" : ""}`}
                    aria-pressed={active}
                    onClick={() => onToggleKindFilter(kind.id)}
                  >
                    <span className={`search-kind-dot kind-${kind.id}`} aria-hidden="true" />
                    <span>{kind.label}</span>
                  </button>
                );
              })}
            </div>

            {fileGroups.length > 1 && (
              <button
                type="button"
                className="search-collapse-btn"
                title={t(allCollapsed ? "全部展开" : "全部折叠")}
                onClick={toggleCollapseAll}
              >
                {allCollapsed ? (
                  <ChevronsUpDown size={13} strokeWidth={1.9} />
                ) : (
                  <ChevronsDownUp size={13} strokeWidth={1.9} />
                )}
                <span>{t(allCollapsed ? "全部展开" : "全部折叠")}</span>
              </button>
            )}
          </div>
        )}

        <div className="search-dual-body">
          <div className="search-list-pane">
            {searchError ? (
              <div className="search-empty is-error">{t("正则表达式无效")}</div>
            ) : !query.trim() ? (
              <div className="search-empty">{t("输入关键词开始搜索")}</div>
            ) : fileGroups.length === 0 ? (
              <div className="search-empty">{t("未找到匹配内容")}</div>
            ) : (
              fileGroups.map((group) => {
                const collapsed = collapsedPaths.has(group.path);
                const isReplaceable = Boolean(group.path) && !isXlsxPath(group.path);
                const isChecked = isReplaceable && !excludedReplacePaths.has(group.path);
                return (
                  <section key={group.path || "__group__"} className="search-file-group">
                    <div className="search-group-header-row">
                      {replaceOpen && onReplaceInFiles && (
                        <input
                          type="checkbox"
                          className="search-group-checkbox"
                          checked={isChecked}
                          disabled={!isReplaceable}
                          title={isReplaceable ? t("勾选参与批量替换") : t("二进制 .xlsx 不支持文本批量替换")}
                          onChange={() => {
                            if (!isReplaceable) return;
                            setExcludedReplacePaths((prev) => {
                              const next = new Set(prev);
                              if (next.has(group.path)) next.delete(group.path);
                              else next.add(group.path);
                              return next;
                            });
                          }}
                        />
                      )}
                      <button
                        type="button"
                        className="search-group-header"
                        aria-expanded={!collapsed}
                        title={group.path}
                        onClick={() => toggleGroup(group.path)}
                      >
                        <span className="search-group-chevron" aria-hidden="true">
                          {collapsed ? (
                            <ChevronRight size={13} strokeWidth={2} />
                          ) : (
                            <ChevronDown size={13} strokeWidth={2} />
                          )}
                        </span>
                        <span className={`tree-icon kind-${group.kind ?? "text"}`}>
                          <KindIcon kind={group.kind} />
                        </span>
                        <span className="search-group-name">
                          {group.fileName || t("文件内搜索")}
                        </span>
                        {group.dirPath && (
                          <span className="search-group-dir">{group.dirPath}</span>
                        )}
                        <span className="search-group-count">{group.matches.length}</span>
                      </button>
                    </div>

                    {!collapsed && (
                      <div className="search-group-rows">
                        {group.matches.map((match) => {
                          const visIndex = flatIndexToVisIndex.get(match.flatIndex) ?? -1;
                          const isSelected = activeMatch?.flatIndex === match.flatIndex;
                          const centered = buildCenteredSnippet(
                            match.text,
                            query,
                            searchOptions,
                            92,
                          );
                          const segments = splitHighlightSegments(
                            centered.snippet,
                            query,
                            searchOptions,
                          );

                          return (
                            <button
                              key={`${match.path}:${match.line}:${match.flatIndex}`}
                              ref={(node) => {
                                if (node) rowRefs.current.set(match.flatIndex, node);
                                else rowRefs.current.delete(match.flatIndex);
                              }}
                              type="button"
                              className={`search-match-row ${isSelected ? "is-selected" : ""}`}
                              onMouseEnter={() => {
                                if (visIndex >= 0) setSelectedIndex(visIndex);
                              }}
                              onClick={() => emitSelectMatch(match)}
                            >
                              <span className="search-match-line">{match.line}</span>
                              <span className="search-match-snippet">
                                {centered.truncatedStart && (
                                  <span className="search-ellipsis">…</span>
                                )}
                                {segments.map((seg, segIdx) =>
                                  seg.match ? (
                                    <mark key={segIdx}>{seg.text}</mark>
                                  ) : (
                                    <span key={segIdx}>{seg.text}</span>
                                  ),
                                )}
                                {centered.truncatedEnd && (
                                  <span className="search-ellipsis">…</span>
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })
            )}
          </div>

          <aside className="search-preview-pane" aria-label={t("上下文预览")}>
            {!activeMatch ? (
              <div className="search-preview-empty">
                {t("选择左侧结果以预览上下文")}
              </div>
            ) : (
              <>
                <div className="search-preview-header">
                  <div className="search-preview-meta" title={activeMatch.path}>
                    <span className="search-preview-path">
                      {activeMatch.path
                        ? relativePath(workspaceRoot, activeMatch.path)
                        : t("文件内搜索")}
                    </span>
                    <span className="search-preview-line-pill">
                      {t("第 {line} 行", { line: activeMatch.line })}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="search-preview-open-btn"
                    title={t("点击打开并定位到此行")}
                    onClick={() => emitSelectMatch(activeMatch)}
                  >
                    <span>{t("跳转")}</span>
                    <ArrowUpRight size={12.5} strokeWidth={2} />
                  </button>
                </div>

                <div className="search-preview-body">
                  {previewState.loading ? (
                    <div className="search-preview-empty">{t("正在加载预览…")}</div>
                  ) : previewState.error ? (
                    <div className="search-preview-empty">{t("无法加载文件预览")}</div>
                  ) : contextLines.length > 0 ? (
                    <div className="search-preview-lines">
                      {contextLines.map((item) => {
                        const previewSnippet =
                          item.text.length > 600
                            ? buildCenteredSnippet(item.text, query, searchOptions, 400)
                            : { snippet: item.text, truncatedStart: false, truncatedEnd: false };
                        const segments = splitHighlightSegments(
                          previewSnippet.snippet,
                          query,
                          searchOptions,
                        );
                        return (
                          <button
                            key={item.lineNumber}
                            type="button"
                            className={`search-preview-line ${item.isTarget ? "is-target" : ""}`}
                            onClick={() =>
                              onSelectMatch({
                                path: activeMatch.path,
                                line: item.lineNumber,
                                text: item.text,
                              })
                            }
                          >
                            <span className="search-preview-gutter">{item.lineNumber}</span>
                            <span className="search-preview-code">
                              {item.text.length === 0 ? (
                                "\u00A0"
                              ) : (
                                <>
                                  {previewSnippet.truncatedStart && (
                                    <span className="search-ellipsis">…</span>
                                  )}
                                  {segments.map((seg, idx) =>
                                    seg.match ? (
                                      <mark key={idx}>{seg.text}</mark>
                                    ) : (
                                      <span key={idx}>{seg.text}</span>
                                    ),
                                  )}
                                  {previewSnippet.truncatedEnd && (
                                    <span className="search-ellipsis">…</span>
                                  )}
                                </>
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="search-preview-lines">
                      <button
                        type="button"
                        className="search-preview-line is-target"
                        onClick={() => emitSelectMatch(activeMatch)}
                      >
                        <span className="search-preview-gutter">{activeMatch.line}</span>
                        <span className="search-preview-code">
                          {(() => {
                            const fallbackSnippet =
                              activeMatch.text.length > 600
                                ? buildCenteredSnippet(activeMatch.text, query, searchOptions, 400)
                                : {
                                    snippet: activeMatch.text,
                                    truncatedStart: false,
                                    truncatedEnd: false,
                                  };
                            return (
                              <>
                                {fallbackSnippet.truncatedStart && (
                                  <span className="search-ellipsis">…</span>
                                )}
                                {splitHighlightSegments(
                                  fallbackSnippet.snippet,
                                  query,
                                  searchOptions,
                                ).map((seg, idx) =>
                                  seg.match ? (
                                    <mark key={idx}>{seg.text}</mark>
                                  ) : (
                                    <span key={idx}>{seg.text}</span>
                                  ),
                                )}
                                {fallbackSnippet.truncatedEnd && (
                                  <span className="search-ellipsis">…</span>
                                )}
                              </>
                            );
                          })()}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </aside>
        </div>

        <div className="search-footer">
          <div className="search-footer-summary">
            {query.trim() && !searchError && matches.length > 0 && (
              <span>
                {t("命中 {files} 个文件，共 {count} 处", {
                  files: fileGroups.length,
                  count: matches.length,
                })}
              </span>
            )}
            {matches.length >= MAX_PROJECT_SEARCH_RESULTS && (
              <span className="search-limit-badge">
                {t("已达 {limit} 条上限，可缩小关键词或筛选类型", {
                  limit: MAX_PROJECT_SEARCH_RESULTS,
                })}
              </span>
            )}
          </div>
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
