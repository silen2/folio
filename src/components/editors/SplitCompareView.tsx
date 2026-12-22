import { Fragment, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import {
  AlignLeft,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Braces,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FileDiff,
  FileText,
  GitCompareArrows,
  Link2,
  SlidersHorizontal,
  Table,
  X,
} from "lucide-react";
import type { FileKind, Locale, OpenTab, ResolvedTheme } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { parseCsvTable } from "../../lib/csv";
import { parseJsonFlexible } from "../../lib/jsonFormats";
import {
  applyJsonDiffEntry,
  computeStructuredJsonDiff,
  formatDiffValuePreview,
  type JsonDiffEntry,
  type JsonDiffKind,
} from "../../lib/javaJsonTools";
import { hasJsoncCommentOutsideString } from "../../lib/jsonShared";
import { applyTextDiffHunk, computeSideBySideDiff, type TextDiffHunk } from "../../lib/textDiff";
import { computeCsvTableDiff } from "../../lib/csvWorkbench";
import { computeKvConfigDiff } from "../../lib/plainTextAnalysis";
import { detectTextSyntaxFlavor, isXlsxPath, relativePath } from "../../lib/paths";
import { MarkdownPreviewArticle, type MarkdownSearchHighlight } from "./MarkdownEditor";
import { JsonTreeView } from "./JsonTreeView";

export interface SplitCompareViewProps {
  leftTab: OpenTab;
  rightTab: OpenTab;
  activePath?: string;
  workspaceRoot: string;
  locale: Locale;
  resolvedTheme?: ResolvedTheme;
  searchHighlight?: MarkdownSearchHighlight;
  onPreviewMatchCount?: (count: number) => void;
  onFocusPane: (path: string) => void;
  onOpenLink: (sourcePath: string, href: string) => void;
  onOpenImage?: (src: string, alt?: string) => void;
  onUpdateTabContent?: (path: string, nextContent: string) => void;
  onSwapPanes: () => void;
  onExitCompare: () => void;
  onNotify: (message: string) => void;
  t: Translator;
}

function PaneKindIcon({ kind }: { kind?: FileKind }) {
  if (kind === "md") return <FileText size={13} strokeWidth={1.9} />;
  if (kind === "json") return <Braces size={13} strokeWidth={1.9} />;
  if (kind === "csv") return <Table size={13} strokeWidth={1.9} />;
  return <AlignLeft size={13} strokeWidth={1.9} />;
}

function CompareCsvReadOnly({
  tab,
  locale,
}: {
  tab: OpenTab;
  locale: Locale;
}) {
  const table = useMemo(
    () => parseCsvTable(tab.content, tab.csvHasHeader, locale, tab.csvDelimiterOverride),
    [locale, tab.content, tab.csvDelimiterOverride, tab.csvHasHeader],
  );

  return (
    <div className="compare-csv-wrap">
      <table className="compare-csv-table">
        <thead>
          <tr>
            {table.headers.map((header, idx) => (
              <th key={`${header}-${idx}`}>{header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row) => (
            <tr key={row.__rowId}>
              {table.keys.map((key) => (
                <td key={key}>{row[key] ?? ""}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ComparePaneContent({
  tab,
  workspaceRoot,
  locale,
  resolvedTheme,
  searchHighlight,
  onPreviewMatchCount,
  onOpenLink,
  onOpenImage,
  onExitCompare,
  onNotify,
  t,
}: {
  tab: OpenTab;
  workspaceRoot: string;
  locale: Locale;
  resolvedTheme: ResolvedTheme;
  searchHighlight?: MarkdownSearchHighlight;
  onPreviewMatchCount?: (count: number) => void;
  onOpenLink: (sourcePath: string, href: string) => void;
  onOpenImage?: (src: string, alt?: string) => void;
  onExitCompare: () => void;
  onNotify: (message: string) => void;
  t: Translator;
}) {
  const kind = tab.node.extension;
  const parsedJson = useMemo(
    () => (kind === "json" ? parseJsonFlexible(tab.content, tab.node.path) : null),
    [kind, tab.content, tab.node.path],
  );

  if (kind === "md") {
    return (
      <MarkdownPreviewArticle
        key={tab.node.path}
        value={tab.content}
        resolvedTheme={resolvedTheme}
        workspaceRoot={workspaceRoot}
        filePath={tab.node.path}
        onOpenLink={(href) => onOpenLink(tab.node.path, href)}
        onOpenImage={onOpenImage}
        searchHighlight={searchHighlight}
        onPreviewMatchCount={onPreviewMatchCount}
        t={t}
      />
    );
  }

  if (kind === "json") {
    if (parsedJson?.ok) {
      return (
        <JsonTreeView
          key={tab.node.path}
          value={tab.content}
          filePath={tab.node.path}
          onSwitchToCode={onExitCompare}
          onNotify={onNotify}
          t={t}
        />
      );
    }
    return (
      <div className="compare-plain-wrap">
        <div className="compare-fallback-note">{t("JSON 无法解析，以纯文本展示")}</div>
        <pre className="compare-plain-pre">{tab.content}</pre>
      </div>
    );
  }

  if (kind === "csv") {
    return <CompareCsvReadOnly tab={tab} locale={locale} />;
  }

  return (
    <div className="compare-plain-wrap">
      <pre className="compare-plain-pre">{tab.content}</pre>
    </div>
  );
}

export function SplitCompareView({
  leftTab,
  rightTab,
  activePath,
  workspaceRoot,
  locale,
  resolvedTheme = "light",
  searchHighlight,
  onPreviewMatchCount,
  onFocusPane,
  onOpenLink,
  onOpenImage,
  onUpdateTabContent,
  onSwapPanes,
  onExitCompare,
  onNotify,
  t,
}: SplitCompareViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const leftScrollRef = useRef<HTMLDivElement>(null);
  const rightScrollRef = useRef<HTMLDivElement>(null);
  const syncLockRef = useRef<"left" | "right" | null>(null);
  const syncTimerRef = useRef<number>();
  const [splitRatio, setSplitRatio] = useState(50);
  const [dragging, setDragging] = useState(false);
  const [syncScroll, setSyncScroll] = useState(false);
  const [diffMode, setDiffMode] = useState<"split" | "text" | "json" | "csv" | "kv">("split");
  const jsonDiffMode = diffMode === "json";
  const textDiffMode = diffMode === "text";
  const csvDiffMode = diffMode === "csv";
  const kvDiffMode = diffMode === "kv";
  const [kvDecodeUnicode, setKvDecodeUnicode] = useState(true);
  const [csvDiffKeyHeader, setCsvDiffKeyHeader] = useState<string | null | undefined>(undefined);
  const [activeCsvDiffIdx, setActiveCsvDiffIdx] = useState(0);
  const [onlyDiffChanges, setOnlyDiffChanges] = useState(false);
  const [activeHunkIndex, setActiveHunkIndex] = useState(0);
  const [diffFilter, setDiffFilter] = useState<"all" | "added" | "removed" | "changed">("all");
  const diffScrollRef = useRef<HTMLDivElement>(null);
  const csvDiffScrollRef = useRef<HTMLDivElement>(null);

  const bothCsv =
    leftTab.node.extension === "csv" && rightTab.node.extension === "csv";

  const bothConfig = useMemo(() => {
    if (leftTab.node.extension !== "text" || rightTab.node.extension !== "text") return false;
    const lf = detectTextSyntaxFlavor(leftTab.node.path, leftTab.content);
    const rf = detectTextSyntaxFlavor(rightTab.node.path, rightTab.content);
    return (lf === "ini" || lf === "toml") && (rf === "ini" || rf === "toml");
  }, [leftTab.content, leftTab.node.extension, leftTab.node.path, rightTab.content, rightTab.node.extension, rightTab.node.path]);

  const kvConfigDiff = useMemo(() => {
    if (!bothConfig || !kvDiffMode) return null;
    return computeKvConfigDiff(leftTab.content, rightTab.content, {
      decodeUnicode: kvDecodeUnicode,
    });
  }, [bothConfig, kvDecodeUnicode, kvDiffMode, leftTab.content, rightTab.content]);

  // Reset per-pair diff filters, key column, and incompatible diff modes whenever compared files change
  useEffect(() => {
    setCsvDiffKeyHeader(undefined);
    setDiffFilter("all");
    setActiveHunkIndex(0);
    setActiveCsvDiffIdx(0);
    setDiffMode((prev) => {
      if (prev === "csv" && !(leftTab.node.extension === "csv" && rightTab.node.extension === "csv")) {
        return "split";
      }
      if (prev === "json" && !(leftTab.node.extension === "json" && rightTab.node.extension === "json")) {
        return "split";
      }
      if (prev === "kv" && !(leftTab.node.extension === "text" && rightTab.node.extension === "text")) {
        return "split";
      }
      return prev;
    });
  }, [leftTab.node.extension, leftTab.node.path, rightTab.node.extension, rightTab.node.path]);

  const csvTableDiff = useMemo(() => {
    if (!bothCsv || !csvDiffMode) return null;
    const leftParsed = parseCsvTable(
      leftTab.content,
      leftTab.csvHasHeader,
      locale,
      leftTab.csvDelimiterOverride,
    );
    const rightParsed = parseCsvTable(
      rightTab.content,
      rightTab.csvHasHeader,
      locale,
      rightTab.csvDelimiterOverride,
    );
    return computeCsvTableDiff(leftParsed, rightParsed, csvDiffKeyHeader);
  }, [
    bothCsv,
    csvDiffKeyHeader,
    csvDiffMode,
    leftTab.content,
    leftTab.csvDelimiterOverride,
    leftTab.csvHasHeader,
    locale,
    rightTab.content,
    rightTab.csvDelimiterOverride,
    rightTab.csvHasHeader,
  ]);

  const lineDiff = useMemo(() => {
    if (!textDiffMode) return null;
    return computeSideBySideDiff(leftTab.content, rightTab.content);
  }, [leftTab.content, rightTab.content, textDiffMode]);

  const jumpToHunk = (nextIdx: number) => {
    if (!lineDiff || lineDiff.hunkStartRows.length === 0) return;
    const total = lineDiff.hunkStartRows.length;
    const wrapped = ((nextIdx % total) + total) % total;
    setActiveHunkIndex(wrapped);
    window.requestAnimationFrame(() => {
      const container = diffScrollRef.current;
      if (!container) return;
      const target = container.querySelector<HTMLElement>(`[data-hunk-start="${wrapped}"]`);
      target?.scrollIntoView?.({ block: "center", behavior: "smooth" });
    });
  };

  const leftJsonParsed = useMemo(
    () =>
      leftTab.node.extension === "json" && leftTab.content.trim()
        ? parseJsonFlexible(leftTab.content, leftTab.node.path)
        : null,
    [leftTab.content, leftTab.node.extension, leftTab.node.path],
  );
  const rightJsonParsed = useMemo(
    () =>
      rightTab.node.extension === "json" && rightTab.content.trim()
        ? parseJsonFlexible(rightTab.content, rightTab.node.path)
        : null,
    [rightTab.content, rightTab.node.extension, rightTab.node.path],
  );

  const bothValidJson = Boolean(leftJsonParsed?.ok && rightJsonParsed?.ok);

  useEffect(() => {
    if (diffMode === "json" && !bothValidJson) {
      setDiffMode("split");
    }
    if (diffMode === "kv" && !bothConfig) {
      setDiffMode("split");
    }
  }, [bothConfig, bothValidJson, diffMode]);

  const structuredDiff = useMemo(() => {
    if (!bothValidJson || !jsonDiffMode || !leftJsonParsed?.ok || !rightJsonParsed?.ok) return null;
    try {
      return computeStructuredJsonDiff(leftJsonParsed.data, rightJsonParsed.data);
    } catch {
      return null;
    }
  }, [bothValidJson, jsonDiffMode, leftJsonParsed, rightJsonParsed]);

  const filteredDiffEntries = useMemo(() => {
    if (!structuredDiff) return [];
    if (diffFilter === "all") return structuredDiff.entries;
    if (diffFilter === "changed") {
      return structuredDiff.entries.filter(
        (e) => e.kind === "changed" || e.kind === "type-changed",
      );
    }
    return structuredDiff.entries.filter((e) => e.kind === diffFilter);
  }, [diffFilter, structuredDiff]);

  const diffKindLabel = (kind: JsonDiffKind): string => {
    if (kind === "added") return t("已新增");
    if (kind === "removed") return t("已删除");
    if (kind === "type-changed") return t("类型变更");
    return t("已变更");
  };

  const scheduleUnlock = () => {
    window.clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(() => {
      syncLockRef.current = null;
    }, 80);
  };

  const resolvePaneScroller = (container: HTMLDivElement | null): HTMLElement | null => {
    if (!container) return null;
    return container.querySelector<HTMLElement>(".json-tree-scroll") ?? container;
  };

  const syncScrollTo = (source: "left" | "right", eventTarget?: EventTarget | null) => {
    if (!syncScroll || (syncLockRef.current && syncLockRef.current !== source)) return;
    const fromEl = resolvePaneScroller(source === "left" ? leftScrollRef.current : rightScrollRef.current);
    const toEl = resolvePaneScroller(source === "left" ? rightScrollRef.current : leftScrollRef.current);
    if (!fromEl || !toEl) return;
    if (eventTarget && eventTarget !== fromEl) return;
    const maxFrom = fromEl.scrollHeight - fromEl.clientHeight;
    const maxTo = toEl.scrollHeight - toEl.clientHeight;
    if (maxFrom <= 0 || maxTo <= 0) return;
    syncLockRef.current = source;
    toEl.scrollTop = (fromEl.scrollTop / maxFrom) * maxTo;
    scheduleUnlock();
  };

  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      window.clearTimeout(syncTimerRef.current);
    };
  }, []);

  const handleStartDrag = (event: MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragCleanupRef.current?.();
    setDragging(true);

    const onMove = (moveEvent: globalThis.MouseEvent) => {
      const box = containerRef.current?.getBoundingClientRect();
      if (!box || box.width <= 0) return;
      const pct = ((moveEvent.clientX - box.left) / box.width) * 100;
      setSplitRatio(Math.max(25, Math.min(75, pct)));
    };

    const cleanup = () => {
      setDragging(false);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", cleanup);
      window.removeEventListener("blur", cleanup);
      dragCleanupRef.current = null;
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", cleanup);
    window.addEventListener("blur", cleanup);
  };

  useEffect(() => {
    if (textDiffMode || jsonDiffMode || csvDiffMode || kvDiffMode) {
      onPreviewMatchCount?.(0);
    }
  }, [csvDiffMode, jsonDiffMode, kvDiffMode, onPreviewMatchCount, searchHighlight, textDiffMode]);

  const canMergeLeftText = Boolean(onUpdateTabContent) && !isXlsxPath(leftTab.node.path);
  const canMergeRightText = Boolean(onUpdateTabContent) && !isXlsxPath(rightTab.node.path);

  const handleMergeTextHunk = (hunk: TextDiffHunk, direction: "left-to-right" | "right-to-left") => {
    if (!onUpdateTabContent) return;
    const targetTab = direction === "left-to-right" ? rightTab : leftTab;
    if (isXlsxPath(targetTab.node.path)) return;
    const nextContent = applyTextDiffHunk(leftTab.content, rightTab.content, hunk, direction);
    onUpdateTabContent(targetTab.node.path, nextContent);
    onNotify(
      direction === "left-to-right"
        ? t("已将第 {num} 处差异合并到右侧", { num: hunk.index + 1 })
        : t("已将第 {num} 处差异合并到左侧", { num: hunk.index + 1 }),
    );
  };

  const canMergeLeftJson =
    Boolean(onUpdateTabContent) &&
    Boolean(leftJsonParsed?.ok && leftJsonParsed.dialect !== "jsonl") &&
    !hasJsoncCommentOutsideString(leftTab.content);
  const canMergeRightJson =
    Boolean(onUpdateTabContent) &&
    Boolean(rightJsonParsed?.ok && rightJsonParsed.dialect !== "jsonl") &&
    !hasJsoncCommentOutsideString(rightTab.content);

  const handleMergeJsonEntry = (entry: JsonDiffEntry, direction: "left-to-right" | "right-to-left") => {
    if (!onUpdateTabContent) return;
    const targetTab = direction === "left-to-right" ? rightTab : leftTab;
    try {
      const nextContent = applyJsonDiffEntry(targetTab.content, entry, direction);
      if (nextContent === targetTab.content) return;
      onUpdateTabContent(targetTab.node.path, nextContent);
      onNotify(
        direction === "left-to-right"
          ? t("已将字段 {path} 合并到右侧", { path: entry.path })
          : t("已将字段 {path} 合并到左侧", { path: entry.path }),
      );
    } catch (err) {
      if (err instanceof Error && err.message === "OUT_OF_ORDER_ARRAY_INDEX") {
        onNotify(t("请按从小到大的数组索引顺序依次合并新增元素"));
      } else {
        onNotify(t("当前 JSON 格式不支持结构合并"));
      }
    }
  };

  const leftFocused = activePath === leftTab.node.path;
  const rightFocused = activePath === rightTab.node.path;
  const leftRel = relativePath(workspaceRoot, leftTab.node.path);
  const rightRel = relativePath(workspaceRoot, rightTab.node.path);

  if (bothConfig && kvDiffMode && kvConfigDiff) {
    const visibleKvEntries = onlyDiffChanges
      ? kvConfigDiff.entries.filter((e) => e.status !== "same")
      : kvConfigDiff.entries;

    const kvStatusLabel = (status: "same" | "added" | "removed" | "changed"): string => {
      if (status === "added") return t("已新增");
      if (status === "removed") return t("已删除");
      if (status === "changed") return t("已变更");
      return t("一致");
    };

    return (
      <div
        ref={containerRef}
        className="compare-stage is-json-diff"
        data-testid="split-compare-view"
        aria-label={t("分页对比")}
      >
        <div className="compare-pane-header json-diff-header">
          <div className="compare-pane-title">
            <span className="tree-icon kind-text">
              <SlidersHorizontal size={13.5} strokeWidth={2} />
            </span>
            <strong>{leftTab.node.name}</strong>
            <span className="compare-pane-path">↔</span>
            <strong>{rightTab.node.name}</strong>
            <div className="json-diff-stats">
              <span className="godot-ctx-pill is-play">
                {t("新增 {count}", { count: kvConfigDiff.added })}
              </span>
              <span className="godot-ctx-pill is-danger">
                {t("删除 {count}", { count: kvConfigDiff.removed })}
              </span>
              <span className="godot-ctx-pill is-warn">
                {t("修改 {count}", { count: kvConfigDiff.changed })}
              </span>
            </div>
          </div>

          <div
            className="compare-pane-actions"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="compare-pane-action-strip">
              <button
                type="button"
                className={`compare-action-btn ${kvDecodeUnicode ? "is-active" : ""}`}
                aria-pressed={kvDecodeUnicode}
                title={t("自动解码 \\uXXXX (Java Properties)")}
                onClick={() => setKvDecodeUnicode((v) => !v)}
              >
                <span>\uXXXX</span>
              </button>
              <button
                type="button"
                className={`compare-action-btn ${onlyDiffChanges ? "is-active" : ""}`}
                aria-pressed={onlyDiffChanges}
                onClick={() => setOnlyDiffChanges((v) => !v)}
              >
                <span>{t("仅看差异")}</span>
              </button>
              <button
                type="button"
                className="compare-action-btn"
                onClick={() => setDiffMode("text")}
              >
                <GitCompareArrows size={12.5} strokeWidth={1.9} />
                <span>{t("文本 Diff")}</span>
              </button>
              <button
                type="button"
                className="compare-action-btn is-active"
                aria-pressed="true"
                onClick={() => setDiffMode("split")}
              >
                <SlidersHorizontal size={12.5} strokeWidth={1.9} />
                <span>{t("配置 Diff")}</span>
              </button>
            </div>
            <button
              type="button"
              className="icon-btn icon-btn-sm compare-pinned-icon"
              title={t("交换左右栏")}
              aria-label={t("交换左右栏")}
              onClick={onSwapPanes}
            >
              <ArrowLeftRight size={13} strokeWidth={1.9} />
            </button>
            <button
              type="button"
              className="icon-btn icon-btn-sm compare-pinned-icon"
              title={t("退出对比")}
              aria-label={t("退出对比")}
              onClick={onExitCompare}
            >
              <X size={13.5} strokeWidth={2} />
            </button>
          </div>
        </div>

        <div className="csv-table-diff-wrap" data-testid="kv-config-diff">
          {kvConfigDiff.identical && onlyDiffChanges ? (
            <div className="editor-empty">
              <div className="editor-empty-icon">
                <CheckCircle2 size={24} strokeWidth={1.8} />
              </div>
              <p>{t("两份配置文件的键值完全一致")}</p>
            </div>
          ) : visibleKvEntries.length === 0 ? (
            <div className="editor-empty">
              <p>{t("未检测到 key=value 或 [section] 配置项")}</p>
            </div>
          ) : (
            <table className="csv-diff-table kv-diff-table" role="table">
              <thead>
                <tr>
                  <th>{t("分组")}</th>
                  <th>{t("键名")}</th>
                  <th>{leftTab.node.name}</th>
                  <th>{rightTab.node.name}</th>
                  <th>{t("状态")}</th>
                </tr>
              </thead>
              <tbody>
                {visibleKvEntries.map((entry) => {
                  const leftVal = kvDecodeUnicode ? entry.leftDecodedValue : entry.leftRawValue;
                  const rightVal = kvDecodeUnicode ? entry.rightDecodedValue : entry.rightRawValue;
                  return (
                    <tr key={entry.id} className={`is-${entry.status}`}>
                      <td className="kv-diff-section-cell">
                        {entry.section
                          ? entry.section.startsWith("[")
                            ? entry.section
                            : `[${entry.section}]`
                          : "—"}
                      </td>
                      <td className="kv-diff-key-cell">{entry.key}</td>
                      <td className={`kv-diff-val-cell ${entry.status === "changed" ? "is-old" : ""}`}>
                        {leftVal !== undefined ? (
                          <>
                            <span>{leftVal || "∅"}</span>
                            {entry.leftLine && <span className="kv-diff-ln">L{entry.leftLine}</span>}
                          </>
                        ) : (
                          <span className="kv-diff-empty">—</span>
                        )}
                      </td>
                      <td className={`kv-diff-val-cell ${entry.status === "changed" ? "is-new" : ""}`}>
                        {rightVal !== undefined ? (
                          <>
                            <span>{rightVal || "∅"}</span>
                            {entry.rightLine && <span className="kv-diff-ln">L{entry.rightLine}</span>}
                          </>
                        ) : (
                          <span className="kv-diff-empty">—</span>
                        )}
                      </td>
                      <td className="kv-diff-status-cell">
                        <span className={`json-diff-badge is-${entry.status}`}>
                          {kvStatusLabel(entry.status)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    );
  }

  if (bothCsv && csvDiffMode && csvTableDiff) {
    const visibleCsvRows = onlyDiffChanges
      ? csvTableDiff.rows.filter((r) => r.status !== "same")
      : csvTableDiff.rows;
    const diffRowIndices = visibleCsvRows
      .map((r, idx) => (r.status !== "same" ? idx : -1))
      .filter((idx) => idx >= 0);
    const diffCount = diffRowIndices.length;
    const safeDiffIdx = diffCount > 0 ? activeCsvDiffIdx % diffCount : 0;
    const activeTargetRowIdx = diffCount > 0 ? diffRowIndices[safeDiffIdx] : -1;

    const jumpToCsvDiff = (nextIdx: number) => {
      if (diffCount === 0) return;
      const wrapped = ((nextIdx % diffCount) + diffCount) % diffCount;
      setActiveCsvDiffIdx(wrapped);
      const targetIdx = diffRowIndices[wrapped];
      window.requestAnimationFrame(() => {
        const el = csvDiffScrollRef.current?.querySelector<HTMLElement>(
          `[data-csv-diff-row="${targetIdx}"]`,
        );
        el?.scrollIntoView?.({ block: "center", behavior: "smooth" });
      });
    };

    const addedColSet = new Set(csvTableDiff.addedCols);
    const removedColSet = new Set(csvTableDiff.removedCols);
    const isIdentical =
      csvTableDiff.addedRows === 0 &&
      csvTableDiff.removedRows === 0 &&
      csvTableDiff.modifiedRows === 0 &&
      csvTableDiff.addedCols.length === 0 &&
      csvTableDiff.removedCols.length === 0;

    return (
      <div
        ref={containerRef}
        className="compare-stage is-json-diff"
        data-testid="split-compare-view"
        aria-label={t("分页对比")}
      >
        <div className="compare-pane-header json-diff-header">
          <div className="compare-pane-title">
            <span className="tree-icon kind-csv">
              <Table size={13.5} strokeWidth={2} />
            </span>
            <strong>{leftTab.node.name}</strong>
            <span className="compare-pane-path">↔</span>
            <strong>{rightTab.node.name}</strong>
            <div className="json-diff-stats">
              <span className="godot-ctx-pill is-play">
                {t("新增 {added} 行 · 删除 {removed} 行 · 修改 {modified} 行（{cells} 格）", {
                  added: csvTableDiff.addedRows,
                  removed: csvTableDiff.removedRows,
                  modified: csvTableDiff.modifiedRows,
                  cells: csvTableDiff.modifiedCells,
                })}
              </span>
            </div>
          </div>

          <div
            className="compare-pane-actions"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="compare-pane-action-strip">
              <select
                className="csv-stats-select"
                aria-label={t("对齐方式")}
                value={csvTableDiff.activeKeyHeader ?? "__row__"}
                onChange={(e) => {
                  const v = e.target.value;
                  setCsvDiffKeyHeader(v === "__row__" ? null : v);
                  setActiveCsvDiffIdx(0);
                }}
              >
                <option value="__row__">{t("按行号对齐")}</option>
                {csvTableDiff.sharedKeyCandidates.map((col) => (
                  <option key={col} value={col}>
                    {t("按主键「{col}」对齐", { col })}
                  </option>
                ))}
              </select>

              {diffCount > 0 && (
                <div className="diff-hunk-nav" role="group" aria-label={t("表格 Diff")}>
                  <button
                    type="button"
                    className="icon-btn icon-btn-sm"
                    title={t("上一处差异")}
                    aria-label={t("上一处差异")}
                    onClick={() => jumpToCsvDiff(safeDiffIdx - 1)}
                  >
                    <ChevronUp size={13} strokeWidth={2} />
                  </button>
                  <span className="diff-hunk-counter">
                    {safeDiffIdx + 1} / {diffCount}
                  </span>
                  <button
                    type="button"
                    className="icon-btn icon-btn-sm"
                    title={t("下一处差异")}
                    aria-label={t("下一处差异")}
                    onClick={() => jumpToCsvDiff(safeDiffIdx + 1)}
                  >
                    <ChevronDown size={13} strokeWidth={2} />
                  </button>
                </div>
              )}

              <button
                type="button"
                className={`compare-action-btn ${onlyDiffChanges ? "is-active" : ""}`}
                aria-pressed={onlyDiffChanges}
                onClick={() => {
                  setOnlyDiffChanges((v) => !v);
                  setActiveCsvDiffIdx(0);
                }}
              >
                <span>{t("仅看差异")}</span>
              </button>
              <button
                type="button"
                className="compare-action-btn"
                onClick={() => setDiffMode("text")}
              >
                <GitCompareArrows size={12.5} strokeWidth={1.9} />
                <span>{t("文本 Diff")}</span>
              </button>
              <button
                type="button"
                className="compare-action-btn is-active"
                aria-pressed="true"
                onClick={() => setDiffMode("split")}
              >
                <Table size={12.5} strokeWidth={1.9} />
                <span>{t("表格 Diff")}</span>
              </button>
            </div>
            <button
              type="button"
              className="icon-btn icon-btn-sm compare-pinned-icon"
              title={t("交换左右栏")}
              aria-label={t("交换左右栏")}
              onClick={onSwapPanes}
            >
              <ArrowLeftRight size={13} strokeWidth={1.9} />
            </button>
            <button
              type="button"
              className="icon-btn icon-btn-sm compare-pinned-icon"
              title={t("退出对比")}
              aria-label={t("退出对比")}
              onClick={onExitCompare}
            >
              <X size={13.5} strokeWidth={2} />
            </button>
          </div>
        </div>

        {(csvTableDiff.addedCols.length > 0 || csvTableDiff.removedCols.length > 0) && (
          <div className="csv-table-diff-meta">
            {csvTableDiff.addedCols.length > 0 && (
              <span className="godot-ctx-pill is-play">
                {t("新增列：{cols}", { cols: csvTableDiff.addedCols.join(", ") })}
              </span>
            )}
            {csvTableDiff.removedCols.length > 0 && (
              <span className="godot-ctx-pill is-danger">
                {t("删除列：{cols}", { cols: csvTableDiff.removedCols.join(", ") })}
              </span>
            )}
          </div>
        )}

        <div ref={csvDiffScrollRef} className="csv-table-diff-wrap" data-testid="csv-table-diff">
          {isIdentical ? (
            <div className="editor-empty">
              <div className="editor-empty-icon">
                <CheckCircle2 size={24} strokeWidth={1.8} />
              </div>
              <p>{t("两份文件内容完全一致")}</p>
            </div>
          ) : (
            <table className="csv-diff-table" role="table">
              <thead>
                <tr>
                  <th>#</th>
                  {csvTableDiff.headers.map((header) => (
                    <th
                      key={header}
                      className={
                        addedColSet.has(header)
                          ? "is-added"
                          : removedColSet.has(header)
                            ? "is-removed"
                            : ""
                      }
                    >
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleCsvRows.map((row, rowIdx) => (
                  <tr
                    key={`${row.rowKeyLabel}-${rowIdx}`}
                    data-csv-diff-row={rowIdx}
                    className={`is-${row.status} ${rowIdx === activeTargetRowIdx ? "is-active-diff" : ""}`}
                  >
                    <td className="csv-row-num-cell">
                      {row.status === "added"
                        ? `+${row.rightRowNumber ?? ""}`
                        : row.status === "removed"
                          ? `-${row.leftRowNumber ?? ""}`
                          : row.leftRowNumber ?? rowIdx + 1}
                    </td>
                    {row.cells.map((cell) => (
                      <td key={cell.header} className={`csv-diff-cell is-${cell.status}`}>
                        {cell.status === "modified" ? (
                          <>
                            <span className="csv-diff-old">{cell.leftValue || "∅"}</span>
                            <span className="csv-diff-arrow">→</span>
                            <span className="csv-diff-new">{cell.rightValue || "∅"}</span>
                          </>
                        ) : cell.status === "removed" ? (
                          cell.leftValue
                        ) : (
                          cell.rightValue
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    );
  }

  if (textDiffMode && lineDiff) {
    const visibleRows = onlyDiffChanges
      ? lineDiff.rows.filter((row) => row.kind !== "equal")
      : lineDiff.rows;
    const hunkCount = lineDiff.hunkStartRows.length;
    const safeHunk = hunkCount > 0 ? activeHunkIndex % hunkCount : 0;

    return (
      <div
        ref={containerRef}
        className="compare-stage is-json-diff"
        data-testid="split-compare-view"
        aria-label={t("分页对比")}
      >
        <div className="compare-pane-header json-diff-header">
          <div className="compare-pane-title">
            <span className="tree-icon kind-text">
              <GitCompareArrows size={13.5} strokeWidth={2} />
            </span>
            <strong>{leftTab.node.name}</strong>
            <span className="compare-pane-path">↔</span>
            <strong>{rightTab.node.name}</strong>
            <div className="json-diff-stats">
              <span className="godot-ctx-pill is-play">
                {t("新增 {count}", { count: lineDiff.added })}
              </span>
              <span className="godot-ctx-pill is-danger">
                {t("删除 {count}", { count: lineDiff.removed })}
              </span>
              <span className="godot-ctx-pill is-warn">
                {t("修改 {count}", { count: lineDiff.modified })}
              </span>
            </div>
          </div>

          <div
            className="compare-pane-actions"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="compare-pane-action-strip">
              {hunkCount > 0 && (
                <div className="diff-hunk-nav" role="group" aria-label={t("文本 Diff")}>
                  <button
                    type="button"
                    className="icon-btn icon-btn-sm"
                    title={t("上一处差异")}
                    aria-label={t("上一处差异")}
                    onClick={() => jumpToHunk(safeHunk - 1)}
                  >
                    <ChevronUp size={13} strokeWidth={2} />
                  </button>
                  <span className="diff-hunk-counter">
                    {safeHunk + 1} / {hunkCount}
                  </span>
                  <button
                    type="button"
                    className="icon-btn icon-btn-sm"
                    title={t("下一处差异")}
                    aria-label={t("下一处差异")}
                    onClick={() => jumpToHunk(safeHunk + 1)}
                  >
                    <ChevronDown size={13} strokeWidth={2} />
                  </button>
                </div>
              )}
              <button
                type="button"
                className={`compare-action-btn ${onlyDiffChanges ? "is-active" : ""}`}
                aria-pressed={onlyDiffChanges}
                onClick={() => setOnlyDiffChanges((v) => !v)}
              >
                <span>{t("仅看差异")}</span>
              </button>
              {bothValidJson && (
                <button
                  type="button"
                  className="compare-action-btn"
                  onClick={() => setDiffMode("json")}
                >
                  <FileDiff size={12.5} strokeWidth={1.9} />
                  <span>{t("结构 Diff")}</span>
                </button>
              )}
              {bothCsv && (
                <button
                  type="button"
                  className="compare-action-btn"
                  onClick={() => setDiffMode("csv")}
                >
                  <Table size={12.5} strokeWidth={1.9} />
                  <span>{t("表格 Diff")}</span>
                </button>
              )}
              {bothConfig && (
                <button
                  type="button"
                  className="compare-action-btn"
                  onClick={() => setDiffMode("kv")}
                >
                  <SlidersHorizontal size={12.5} strokeWidth={1.9} />
                  <span>{t("配置 Diff")}</span>
                </button>
              )}
              <button
                type="button"
                className="compare-action-btn is-active"
                aria-pressed="true"
                onClick={() => setDiffMode("split")}
              >
                <GitCompareArrows size={12.5} strokeWidth={1.9} />
                <span>{t("文本 Diff")}</span>
              </button>
            </div>
            <button
              type="button"
              className="icon-btn icon-btn-sm compare-pinned-icon"
              title={t("交换左右栏")}
              aria-label={t("交换左右栏")}
              onClick={onSwapPanes}
            >
              <ArrowLeftRight size={13} strokeWidth={1.9} />
            </button>
            <button
              type="button"
              className="icon-btn icon-btn-sm compare-pinned-icon"
              title={t("退出对比")}
              aria-label={t("退出对比")}
              onClick={onExitCompare}
            >
              <X size={13.5} strokeWidth={2} />
            </button>
          </div>
        </div>

        <div ref={diffScrollRef} className="text-diff-body">
          {lineDiff.identical ? (
            <div className="editor-empty">
              <div className="editor-empty-icon">
                <CheckCircle2 size={24} strokeWidth={1.8} />
              </div>
              <p>{t("两份文件内容完全一致")}</p>
            </div>
          ) : (
            <table className="text-diff-table" role="table">
              <colgroup>
                <col className="text-diff-col-ln" />
                <col className="text-diff-col-code" />
                <col className="text-diff-col-ln" />
                <col className="text-diff-col-code" />
              </colgroup>
              <tbody>
                {visibleRows.map((row, idx) => {
                  const isHunkStart =
                    row.hunkIndex !== undefined &&
                    (idx === 0 || visibleRows[idx - 1].hunkIndex !== row.hunkIndex);
                  const isActiveHunk =
                    row.hunkIndex !== undefined && row.hunkIndex === safeHunk;
                  const hunk =
                    isHunkStart && row.hunkIndex !== undefined
                      ? lineDiff.hunks[row.hunkIndex]
                      : undefined;
                  return (
                    <Fragment key={idx}>
                      {hunk && (canMergeLeftText || canMergeRightText) && (
                        <tr
                          className={`text-diff-hunk-bar ${isActiveHunk ? "is-active-hunk" : ""}`}
                          data-hunk-start={hunk.index}
                        >
                          <td colSpan={4}>
                            <div className="text-diff-hunk-actions">
                              <span className="text-diff-hunk-label">
                                {t("差异块 #{num}", { num: hunk.index + 1 })}
                              </span>
                              <div className="text-diff-hunk-btns">
                                {canMergeRightText && (
                                  <button
                                    type="button"
                                    className="diff-merge-btn"
                                    title={t("采用左侧到右侧")}
                                    onClick={() => handleMergeTextHunk(hunk, "left-to-right")}
                                  >
                                    <span>{t("采用左侧")}</span>
                                    <ArrowRight size={11.5} strokeWidth={2.1} />
                                  </button>
                                )}
                                {canMergeLeftText && (
                                  <button
                                    type="button"
                                    className="diff-merge-btn"
                                    title={t("采用右侧到左侧")}
                                    onClick={() => handleMergeTextHunk(hunk, "right-to-left")}
                                  >
                                    <ArrowLeft size={11.5} strokeWidth={2.1} />
                                    <span>{t("采用右侧")}</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                      <tr
                        data-hunk-start={
                          isHunkStart && !(hunk && (canMergeLeftText || canMergeRightText))
                            ? row.hunkIndex
                            : undefined
                        }
                        className={`text-diff-row is-${row.kind} ${isActiveHunk ? "is-active-hunk" : ""}`}
                      >
                        <td className="text-diff-ln is-left">{row.leftLine ?? ""}</td>
                        <td className={`text-diff-code is-left is-${row.kind}`}>
                          {row.leftText !== undefined ? row.leftText || " " : ""}
                        </td>
                        <td className="text-diff-ln is-right">{row.rightLine ?? ""}</td>
                        <td className={`text-diff-code is-right is-${row.kind}`}>
                          {row.rightText !== undefined ? row.rightText || " " : ""}
                        </td>
                      </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    );
  }

  if (bothValidJson && jsonDiffMode && structuredDiff) {
    return (
      <div
        ref={containerRef}
        className="compare-stage is-json-diff"
        data-testid="split-compare-view"
        aria-label={t("分页对比")}
      >
        <div className="compare-pane-header json-diff-header">
          <div className="compare-pane-title">
            <span className="tree-icon kind-json">
              <FileDiff size={13.5} strokeWidth={2} />
            </span>
            <strong>{leftTab.node.name}</strong>
            <span className="compare-pane-path">↔</span>
            <strong>{rightTab.node.name}</strong>
            <div className="json-diff-stats">
              <button
                type="button"
                className={`godot-ctx-pill ${diffFilter === "all" ? "is-active" : ""}`}
                onClick={() => setDiffFilter("all")}
              >
                {t("全部类型")} ({structuredDiff.entries.length})
              </button>
              <button
                type="button"
                className={`godot-ctx-pill is-play ${diffFilter === "added" ? "is-active" : ""}`}
                onClick={() => setDiffFilter("added")}
              >
                {t("新增 {count}", { count: structuredDiff.added })}
              </button>
              <button
                type="button"
                className={`godot-ctx-pill is-danger ${diffFilter === "removed" ? "is-active" : ""}`}
                onClick={() => setDiffFilter("removed")}
              >
                {t("删除 {count}", { count: structuredDiff.removed })}
              </button>
              <button
                type="button"
                className={`godot-ctx-pill is-warn ${diffFilter === "changed" ? "is-active" : ""}`}
                onClick={() => setDiffFilter("changed")}
              >
                {t("变更 {count}", { count: structuredDiff.changed })}
              </button>
            </div>
          </div>
          <div
            className="compare-pane-actions"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="compare-pane-action-strip">
              <button
                type="button"
                className="compare-action-btn is-active"
                title={t("忽略键顺序与缩进，对比两份 JSON 的结构化字段差异")}
                aria-pressed="true"
                onClick={() => setDiffMode("split")}
              >
                <FileDiff size={12.5} strokeWidth={1.9} />
                <span>{t("结构 Diff")}</span>
              </button>
            </div>
            <button
              type="button"
              className="icon-btn icon-btn-sm compare-pinned-icon"
              title={t("交换左右栏")}
              aria-label={t("交换左右栏")}
              onClick={onSwapPanes}
            >
              <ArrowLeftRight size={13} strokeWidth={1.9} />
            </button>
            <button
              type="button"
              className="icon-btn icon-btn-sm compare-pinned-icon"
              title={t("退出对比")}
              aria-label={t("退出对比")}
              onClick={onExitCompare}
            >
              <X size={13.5} strokeWidth={2} />
            </button>
          </div>
        </div>

        <div className="json-diff-body">
          {structuredDiff.identical ? (
            <div className="editor-empty">
              <div className="editor-empty-icon">
                <CheckCircle2 size={24} strokeWidth={1.8} />
              </div>
              <p>{t("两份 JSON 数据完全一致（已忽略键顺序与空白格式）")}</p>
            </div>
          ) : filteredDiffEntries.length === 0 ? (
            <div className="editor-empty">
              <p>{t("当前筛选条件下无匹配结果")}</p>
            </div>
          ) : (
            <div className="json-diff-list">
              {filteredDiffEntries.map((entry) => (
                <div key={`${entry.kind}-${entry.path}`} className={`json-diff-row is-${entry.kind}`}>
                  <span className={`json-diff-badge is-${entry.kind}`}>
                    {diffKindLabel(entry.kind)}
                  </span>
                  <code className="json-diff-path">{entry.path}</code>
                  <div className="json-diff-values">
                    {entry.leftValue !== undefined && (
                      <code className="json-diff-val is-old">
                        - {formatDiffValuePreview(entry.leftValue)}
                      </code>
                    )}
                    {entry.rightValue !== undefined && (
                      <code className="json-diff-val is-new">
                        + {formatDiffValuePreview(entry.rightValue)}
                      </code>
                    )}
                  </div>
                  <div className="json-diff-row-actions">
                    {canMergeRightJson && (
                      <button
                        type="button"
                        className="diff-merge-btn"
                        title={t("采用左侧到右侧")}
                        onClick={() => handleMergeJsonEntry(entry, "left-to-right")}
                      >
                        <span>{t("采用左侧")}</span>
                        <ArrowRight size={11} strokeWidth={2.1} />
                      </button>
                    )}
                    {canMergeLeftJson && (
                      <button
                        type="button"
                        className="diff-merge-btn"
                        title={t("采用右侧到左侧")}
                        onClick={() => handleMergeJsonEntry(entry, "right-to-left")}
                      >
                        <ArrowLeft size={11} strokeWidth={2.1} />
                        <span>{t("采用右侧")}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="json-action-pill is-icon-only"
                      title={`${t("复制路径")}: ${entry.path}`}
                      onClick={() => {
                        if (!navigator.clipboard?.writeText) {
                          onNotify(t("剪贴板写入失败"));
                          return;
                        }
                        void navigator.clipboard
                          .writeText(entry.path)
                          .then(() => onNotify(t("已复制路径")))
                          .catch(() => onNotify(t("剪贴板写入失败")));
                      }}
                    >
                      <Copy size={11} strokeWidth={2} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="compare-stage"
      data-testid="split-compare-view"
      aria-label={t("分页对比")}
    >
      <section
        className={`compare-pane ${leftFocused ? "is-focused" : ""}`}
        style={{ width: `${splitRatio}%` }}
        aria-label={leftTab.node.name}
        onMouseDown={() => onFocusPane(leftTab.node.path)}
      >
        <div className="compare-pane-header">
          <div className="compare-pane-title" title={leftTab.node.path}>
            <span className={`tree-icon kind-${leftTab.node.extension ?? "text"}`}>
              <PaneKindIcon kind={leftTab.node.extension} />
            </span>
            <strong>{leftTab.node.name}</strong>
            {leftRel !== leftTab.node.name && (
              <span className="compare-pane-path">{leftRel}</span>
            )}
          </div>
          <span className="compare-pane-badge">{t("阅读模式")}</span>
        </div>
        <div
          ref={leftScrollRef}
          className={`compare-pane-scroll ${leftTab.node.extension === "json" ? "is-tree-pane" : ""}`}
          onScrollCapture={(event) => syncScrollTo("left", event.target)}
        >
          <ComparePaneContent
            tab={leftTab}
            workspaceRoot={workspaceRoot}
            locale={locale}
            resolvedTheme={resolvedTheme}
            searchHighlight={leftFocused ? searchHighlight : undefined}
            onPreviewMatchCount={leftFocused ? onPreviewMatchCount : undefined}
            onOpenLink={onOpenLink}
            onOpenImage={onOpenImage}
            onExitCompare={onExitCompare}
            onNotify={onNotify}
            t={t}
          />
        </div>
      </section>

      <div
        className={`resize-handle ${dragging ? "is-dragging" : ""}`}
        role="separator"
        aria-orientation="vertical"
        onMouseDown={handleStartDrag}
        onDoubleClick={() => setSplitRatio(50)}
      />

      <section
        className={`compare-pane ${rightFocused ? "is-focused" : ""}`}
        aria-label={rightTab.node.name}
        onMouseDown={() => onFocusPane(rightTab.node.path)}
      >
        <div className="compare-pane-header">
          <div className="compare-pane-title" title={rightTab.node.path}>
            <span className={`tree-icon kind-${rightTab.node.extension ?? "text"}`}>
              <PaneKindIcon kind={rightTab.node.extension} />
            </span>
            <strong>{rightTab.node.name}</strong>
            {rightRel !== rightTab.node.name && (
              <span className="compare-pane-path">{rightRel}</span>
            )}
          </div>
          <div
            className="compare-pane-actions"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="compare-pane-action-strip">
              {bothCsv && (
                <button
                  type="button"
                  className={`compare-action-btn ${csvDiffMode ? "is-active" : ""}`}
                  aria-pressed={csvDiffMode}
                  onClick={(event) => {
                    event.stopPropagation();
                    setDiffMode((prev) => (prev === "csv" ? "split" : "csv"));
                  }}
                >
                  <Table size={12.5} strokeWidth={1.9} />
                  <span>{t("表格 Diff")}</span>
                </button>
              )}
              {bothConfig && (
                <button
                  type="button"
                  className={`compare-action-btn ${kvDiffMode ? "is-active" : ""}`}
                  aria-pressed={kvDiffMode}
                  title={t("按配置分组与键名结构化对比两份配置文件差异")}
                  onClick={(event) => {
                    event.stopPropagation();
                    setDiffMode((prev) => (prev === "kv" ? "split" : "kv"));
                  }}
                >
                  <SlidersHorizontal size={12.5} strokeWidth={1.9} />
                  <span>{t("配置 Diff")}</span>
                </button>
              )}
              <button
                type="button"
                className={`compare-action-btn ${textDiffMode ? "is-active" : ""}`}
                title={t("开启双栏行级差异高亮与差异跳转")}
                aria-pressed={textDiffMode}
                onClick={(event) => {
                  event.stopPropagation();
                  setDiffMode((prev) => (prev === "text" ? "split" : "text"));
                }}
              >
                <GitCompareArrows size={12.5} strokeWidth={1.9} />
                <span>{t("文本 Diff")}</span>
              </button>
              {bothValidJson && (
                <button
                  type="button"
                  className={`compare-action-btn ${jsonDiffMode ? "is-active" : ""}`}
                  title={t("忽略键顺序与缩进，对比两份 JSON 的结构化字段差异")}
                  aria-pressed={jsonDiffMode}
                  onClick={(event) => {
                    event.stopPropagation();
                    setDiffMode((prev) => (prev === "json" ? "split" : "json"));
                  }}
                >
                  <FileDiff size={12.5} strokeWidth={1.9} />
                  <span>{t("结构 Diff")}</span>
                </button>
              )}
              <button
                type="button"
                className={`compare-action-btn ${syncScroll ? "is-active" : ""}`}
                title={t("同步滚动")}
                aria-pressed={syncScroll}
                onClick={(event) => {
                  event.stopPropagation();
                  setSyncScroll((v) => !v);
                }}
              >
                <Link2 size={12.5} strokeWidth={1.9} />
                <span>{t("同步滚动")}</span>
              </button>
            </div>
            <button
              type="button"
              className="icon-btn icon-btn-sm compare-pinned-icon"
              title={t("交换左右栏")}
              aria-label={t("交换左右栏")}
              onClick={(event) => {
                event.stopPropagation();
                onSwapPanes();
              }}
            >
              <ArrowLeftRight size={13} strokeWidth={1.9} />
            </button>
            <button
              type="button"
              className="icon-btn icon-btn-sm compare-pinned-icon"
              title={t("退出对比")}
              aria-label={t("退出对比")}
              onClick={(event) => {
                event.stopPropagation();
                onExitCompare();
              }}
            >
              <X size={13.5} strokeWidth={2} />
            </button>
          </div>
        </div>
        <div
          ref={rightScrollRef}
          className={`compare-pane-scroll ${rightTab.node.extension === "json" ? "is-tree-pane" : ""}`}
          onScrollCapture={(event) => syncScrollTo("right", event.target)}
        >
          <ComparePaneContent
            tab={rightTab}
            workspaceRoot={workspaceRoot}
            locale={locale}
            resolvedTheme={resolvedTheme}
            searchHighlight={rightFocused ? searchHighlight : undefined}
            onPreviewMatchCount={rightFocused ? onPreviewMatchCount : undefined}
            onOpenLink={onOpenLink}
            onOpenImage={onOpenImage}
            onExitCompare={onExitCompare}
            onNotify={onNotify}
            t={t}
          />
        </div>
      </section>
    </div>
  );
}
