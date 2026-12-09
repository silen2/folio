import { useMemo, useRef, useState, type MouseEvent } from "react";
import {
  AlignLeft,
  ArrowLeftRight,
  Braces,
  FileText,
  Link2,
  Table,
  X,
} from "lucide-react";
import type { FileKind, Locale, OpenTab, ResolvedTheme } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { parseCsvTable } from "../../lib/csv";
import { isValidJson } from "../../lib/json";
import { relativePath } from "../../lib/paths";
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
    () => parseCsvTable(tab.content, tab.csvHasHeader, locale),
    [locale, tab.content, tab.csvHasHeader],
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

  if (kind === "md") {
    return (
      <MarkdownPreviewArticle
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
    if (isValidJson(tab.content)) {
      return (
        <JsonTreeView
          value={tab.content}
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

  const scheduleUnlock = () => {
    window.clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(() => {
      syncLockRef.current = null;
    }, 80);
  };

  const syncScrollTo = (source: "left" | "right") => {
    if (!syncScroll || (syncLockRef.current && syncLockRef.current !== source)) return;
    const fromEl = source === "left" ? leftScrollRef.current : rightScrollRef.current;
    const toEl = source === "left" ? rightScrollRef.current : leftScrollRef.current;
    if (!fromEl || !toEl) return;
    const maxFrom = fromEl.scrollHeight - fromEl.clientHeight;
    const maxTo = toEl.scrollHeight - toEl.clientHeight;
    if (maxFrom <= 0 || maxTo <= 0) return;
    syncLockRef.current = source;
    toEl.scrollTop = (fromEl.scrollTop / maxFrom) * maxTo;
    scheduleUnlock();
  };

  const handleStartDrag = (event: MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(true);

    const onMove = (moveEvent: globalThis.MouseEvent) => {
      const box = containerRef.current?.getBoundingClientRect();
      if (!box || box.width <= 0) return;
      const pct = ((moveEvent.clientX - box.left) / box.width) * 100;
      setSplitRatio(Math.max(25, Math.min(75, pct)));
    };

    const onUp = () => {
      setDragging(false);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const leftFocused = activePath === leftTab.node.path;
  const rightFocused = activePath === rightTab.node.path;
  const leftRel = relativePath(workspaceRoot, leftTab.node.path);
  const rightRel = relativePath(workspaceRoot, rightTab.node.path);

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
          onScroll={() => syncScrollTo("left")}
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
          <div className="compare-pane-actions">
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
            <button
              type="button"
              className="icon-btn icon-btn-sm"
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
              className="icon-btn icon-btn-sm"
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
          onScroll={() => syncScrollTo("right")}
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
