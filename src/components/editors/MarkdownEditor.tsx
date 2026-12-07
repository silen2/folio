import {
  isValidElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import { Check, Copy, X } from "lucide-react";
import type { ResolvedTheme, ViewMode } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { splitHighlightSegments } from "../../lib/search";
import { MermaidBlock } from "./MermaidBlock";

export interface MarkdownSearchHighlight {
  query: string;
  caseSensitive: boolean;
  regex: boolean;
  activeIndex: number;
  focusNonce?: number;
}

interface HastNode {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

function hasSkippedClass(properties?: Record<string, unknown>): boolean {
  const raw = properties?.className;
  const classes = Array.isArray(raw)
    ? raw.map(String)
    : typeof raw === "string"
      ? raw.split(/\s+/)
      : [];
  return classes.some(
    (cls) =>
      cls === "katex" ||
      cls === "katex-mathml" ||
      cls === "katex-html" ||
      cls === "language-mermaid",
  );
}

function createRehypeSearchHighlight(
  query: string,
  caseSensitive: boolean,
  regex: boolean,
) {
  return () => (tree: HastNode) => {
    let matchCounter = 0;

    const visit = (node: HastNode) => {
      if (!node.children || node.children.length === 0) return;
      if (
        node.type === "element" &&
        (node.tagName === "script" ||
          node.tagName === "style" ||
          node.tagName === "math" ||
          node.tagName === "svg" ||
          hasSkippedClass(node.properties))
      ) {
        return;
      }
      const nextChildren: HastNode[] = [];
      for (const child of node.children) {
        if (child.type === "text" && child.value) {
          const segments = splitHighlightSegments(child.value, query, {
            caseSensitive,
            regex,
          });
          if (segments.length === 1 && !segments[0].match) {
            nextChildren.push(child);
            continue;
          }
          for (const seg of segments) {
            if (!seg.match) {
              nextChildren.push({ type: "text", value: seg.text });
            } else {
              const currentIdx = matchCounter;
              matchCounter += 1;
              nextChildren.push({
                type: "element",
                tagName: "mark",
                properties: {
                  className: ["md-search-mark"],
                  dataSearchIndex: String(currentIdx),
                },
                children: [{ type: "text", value: seg.text }],
              });
            }
          }
        } else {
          visit(child);
          nextChildren.push(child);
        }
      }
      node.children = nextChildren;
    };

    visit(tree);
  };
}

function extractReactText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractReactText).join("");
  if (isValidElement(node)) {
    return extractReactText((node.props as { children?: ReactNode })?.children);
  }
  return "";
}

export interface OutlineHeading {
  index: number;
  level: 1 | 2 | 3;
  text: string;
}

export function extractMarkdownHeadings(markdown: string): OutlineHeading[] {
  const headings: OutlineHeading[] = [];
  let inFence = false;
  let index = 0;

  for (const line of markdown.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (match) {
      headings.push({
        index,
        level: match[1].length as 1 | 2 | 3,
        text: match[2]
          .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
          .replace(/[*_`~]/g, ""),
      });
      index += 1;
    }
  }
  return headings;
}

export function computeActiveHeadingIndex(
  relativeTops: number[],
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
  threshold = 72,
): number {
  if (relativeTops.length === 0) return -1;
  if (scrollHeight > clientHeight + 4 && scrollTop + clientHeight >= scrollHeight - 8) {
    return relativeTops.length - 1;
  }
  let active = -1;
  for (let i = 0; i < relativeTops.length; i += 1) {
    if (relativeTops[i] <= threshold) {
      active = i;
    } else {
      break;
    }
  }
  return active >= 0 ? active : 0;
}

function CodeBlockCard({
  children,
  resolvedTheme,
  t,
}: {
  children?: ReactNode;
  resolvedTheme: ResolvedTheme;
  t: Translator;
}) {
  const [copied, setCopied] = useState(false);

  const codeChild = isValidElement(children) ? children : null;
  const className =
    codeChild && typeof codeChild.props?.className === "string"
      ? codeChild.props.className
      : "";
  const langMatch = /language-([\w-]+)/.exec(className);
  const language = langMatch ? langMatch[1] : "text";
  const rawCode =
    codeChild && codeChild.props?.children != null
      ? extractReactText(codeChild.props.children).replace(/\n$/, "")
      : "";

  if (language.toLowerCase() === "mermaid") {
    return <MermaidBlock code={rawCode} resolvedTheme={resolvedTheme} t={t} />;
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(rawCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <div className="md-code-card">
      <div className="md-code-header">
        <span className="md-code-lang">{language}</span>
        <button
          type="button"
          className="md-code-copy"
          onClick={() => void handleCopy()}
        >
          {copied ? <Check size={12.5} strokeWidth={2.2} /> : <Copy size={12.5} strokeWidth={1.9} />}
          <span>{t(copied ? "已复制" : "复制")}</span>
        </button>
      </div>
      <pre>{children}</pre>
    </div>
  );
}

export function MarkdownPreviewArticle({
  value,
  resolvedTheme = "light",
  onOpenLink,
  searchHighlight,
  onPreviewMatchCount,
  t,
}: {
  value: string;
  resolvedTheme?: ResolvedTheme;
  onOpenLink: (href: string) => void;
  searchHighlight?: MarkdownSearchHighlight;
  onPreviewMatchCount?: (count: number) => void;
  t: Translator;
}) {
  const articleRef = useRef<HTMLElement>(null);

  const handleArticleClick = (event: MouseEvent<HTMLElement>) => {
    const anchor = (event.target as Element).closest("a") as HTMLAnchorElement | null;
    const href = anchor?.getAttribute("href");
    if (!anchor || !href || /^(https?:|mailto:|#)/i.test(href)) return;
    event.preventDefault();
    onOpenLink(href);
  };

  const components = useMemo(
    () => ({
      pre: ({ children }: { children?: ReactNode }) => (
        <CodeBlockCard resolvedTheme={resolvedTheme} t={t}>
          {children}
        </CodeBlockCard>
      ),
    }),
    [resolvedTheme, t],
  );

  const activeQuery = searchHighlight?.query.trim() ? searchHighlight.query : "";
  const activeCase = Boolean(searchHighlight?.caseSensitive);
  const activeRegex = Boolean(searchHighlight?.regex);

  const remarkPlugins = useMemo(() => [remarkGfm, remarkMath], []);

  const rehypePlugins = useMemo(() => {
    const plugins: unknown[] = [
      [rehypeKatex, { throwOnError: false, strict: false }],
      [rehypeHighlight, { detect: false, ignoreMissing: true, plainText: ["mermaid"] }],
    ];
    if (activeQuery) {
      plugins.push(createRehypeSearchHighlight(activeQuery, activeCase, activeRegex));
    }
    return plugins;
  }, [activeCase, activeQuery, activeRegex]);

  useEffect(() => {
    const root = articleRef.current;
    if (!root) return;
    const marks = root.querySelectorAll<HTMLElement>("mark.md-search-mark");
    onPreviewMatchCount?.(marks.length);

    const targetIndex =
      marks.length > 0
        ? Math.max(0, Math.min(searchHighlight?.activeIndex ?? 0, marks.length - 1))
        : -1;

    marks.forEach((mark, idx) => {
      mark.classList.toggle("is-active", idx === targetIndex);
    });

    if (targetIndex >= 0) {
      const target = marks[targetIndex];
      if (target && typeof target.scrollIntoView === "function") {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
  }, [
    activeCase,
    activeQuery,
    activeRegex,
    onPreviewMatchCount,
    searchHighlight?.activeIndex,
    searchHighlight?.focusNonce,
    value,
  ]);

  return (
    <article ref={articleRef} className="markdown-article" onClick={handleArticleClick}>
      <ReactMarkdown
        remarkPlugins={remarkPlugins as never}
        rehypePlugins={rehypePlugins as never}
        components={components}
      >
        {value}
      </ReactMarkdown>
    </article>
  );
}

export interface MarkdownEditorProps {
  value: string;
  viewMode: ViewMode;
  resolvedTheme?: ResolvedTheme;
  outlineOpen: boolean;
  syncScroll?: boolean;
  searchHighlight?: MarkdownSearchHighlight;
  onPreviewMatchCount?: (count: number) => void;
  onCloseOutline: () => void;
  onChange: (value: string) => void;
  onOpenLink: (href: string) => void;
  textareaRef: RefObject<HTMLTextAreaElement>;
  t: Translator;
}

export function MarkdownEditor({
  value,
  viewMode,
  resolvedTheme = "light",
  outlineOpen,
  syncScroll = true,
  searchHighlight,
  onPreviewMatchCount,
  onCloseOutline,
  onChange,
  onOpenLink,
  textareaRef,
  t,
}: MarkdownEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const outlineRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const syncLockRef = useRef<"editor" | "preview" | null>(null);
  const syncTimerRef = useRef<number>();
  const spyRafRef = useRef<number>();
  const clickLockUntilRef = useRef<number>(0);
  const [splitRatio, setSplitRatio] = useState(50);
  const [dragging, setDragging] = useState(false);
  const [activeHeadingIndex, setActiveHeadingIndex] = useState(0);

  const headings = useMemo(() => extractMarkdownHeadings(value), [value]);

  const updateActiveHeading = useCallback(() => {
    const container = previewRef.current;
    if (!container || headings.length === 0) {
      setActiveHeadingIndex(-1);
      return;
    }
    const targets = Array.from(container.querySelectorAll<HTMLElement>("h1, h2, h3"));
    if (targets.length === 0) {
      setActiveHeadingIndex(-1);
      return;
    }
    const containerTop = container.getBoundingClientRect().top;
    const relativeTops = targets.map((el) => el.getBoundingClientRect().top - containerTop);
    const nextIdx = computeActiveHeadingIndex(
      relativeTops,
      container.scrollTop,
      container.clientHeight,
      container.scrollHeight,
    );
    setActiveHeadingIndex((prev) => (prev === nextIdx ? prev : nextIdx));
  }, [headings.length]);

  useEffect(() => {
    if (viewMode === "text") return;
    updateActiveHeading();
  }, [outlineOpen, updateActiveHeading, value, viewMode]);

  useEffect(() => {
    if (!outlineOpen || activeHeadingIndex < 0) return;
    const activeBtn = outlineRefs.current.get(activeHeadingIndex);
    if (activeBtn && typeof activeBtn.scrollIntoView === "function") {
      activeBtn.scrollIntoView({ block: "nearest" });
    }
  }, [activeHeadingIndex, outlineOpen]);

  useEffect(() => {
    return () => {
      if (spyRafRef.current !== undefined) {
        window.cancelAnimationFrame(spyRafRef.current);
      }
      window.clearTimeout(syncTimerRef.current);
    };
  }, []);

  const scheduleScrollSpy = () => {
    if (Date.now() < clickLockUntilRef.current) return;
    if (spyRafRef.current !== undefined) return;
    spyRafRef.current = window.requestAnimationFrame(() => {
      spyRafRef.current = undefined;
      updateActiveHeading();
    });
  };

  const scheduleUnlock = () => {
    window.clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(() => {
      syncLockRef.current = null;
    }, 80);
  };

  const handleEditorScroll = () => {
    if (!syncScroll || viewMode !== "split" || syncLockRef.current === "preview") return;
    const editor = textareaRef.current;
    const preview = previewRef.current;
    if (!editor || !preview) return;
    const maxEditor = editor.scrollHeight - editor.clientHeight;
    const maxPreview = preview.scrollHeight - preview.clientHeight;
    if (maxEditor <= 0 || maxPreview <= 0) return;
    syncLockRef.current = "editor";
    preview.scrollTop = (editor.scrollTop / maxEditor) * maxPreview;
    scheduleUnlock();
  };

  const handlePreviewScroll = () => {
    scheduleScrollSpy();
    if (!syncScroll || viewMode !== "split" || syncLockRef.current === "editor") return;
    const editor = textareaRef.current;
    const preview = previewRef.current;
    if (!editor || !preview) return;
    const maxEditor = editor.scrollHeight - editor.clientHeight;
    const maxPreview = preview.scrollHeight - preview.clientHeight;
    if (maxEditor <= 0 || maxPreview <= 0) return;
    syncLockRef.current = "preview";
    editor.scrollTop = (preview.scrollTop / maxPreview) * maxEditor;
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

  const jumpToHeading = (headingIndex: number) => {
    setActiveHeadingIndex(headingIndex);
    clickLockUntilRef.current = Date.now() + 450;
    const container = previewRef.current;
    if (!container) return;
    const targets = container.querySelectorAll("h1, h2, h3");
    const el = targets[headingIndex];
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return (
    <div ref={containerRef} className={`markdown-stage is-${viewMode}`}>
      {viewMode !== "preview" && (
        <div
          className="source-pane"
          style={viewMode === "split" ? { width: `${splitRatio}%` } : undefined}
        >
          <textarea
            ref={textareaRef}
            className="source-textarea"
            aria-label={t("文件编辑器")}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onScroll={handleEditorScroll}
            placeholder={t("开始输入内容…")}
            spellCheck={false}
          />
        </div>
      )}

      {viewMode === "split" && (
        <div
          className={`resize-handle ${dragging ? "is-dragging" : ""}`}
          role="separator"
          aria-orientation="vertical"
          onMouseDown={handleStartDrag}
          onDoubleClick={() => setSplitRatio(50)}
        />
      )}

      {viewMode !== "text" && (
        <div
          ref={previewRef}
          className="markdown-preview-scroll"
          onScroll={handlePreviewScroll}
        >
          <MarkdownPreviewArticle
            value={value}
            resolvedTheme={resolvedTheme}
            onOpenLink={onOpenLink}
            searchHighlight={searchHighlight}
            onPreviewMatchCount={onPreviewMatchCount}
            t={t}
          />
        </div>
      )}

      {viewMode !== "text" && outlineOpen && (
        <aside className="markdown-outline" aria-label={t("目录大纲")}>
          <div className="markdown-outline-header">
            <span>{t("目录大纲")}</span>
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              title={t("关闭")}
              aria-label={t("关闭")}
              onClick={onCloseOutline}
            >
              <X size={13} strokeWidth={2} />
            </button>
          </div>
          <div className="markdown-outline-list">
            {headings.length > 0 ? (
              headings.map((item) => {
                const isActive = item.index === activeHeadingIndex;
                return (
                  <button
                    key={`${item.index}-${item.text}`}
                    ref={(node) => {
                      if (node) outlineRefs.current.set(item.index, node);
                      else outlineRefs.current.delete(item.index);
                    }}
                    type="button"
                    className={`outline-item level-${item.level} ${isActive ? "is-active" : ""}`}
                    aria-current={isActive ? "location" : undefined}
                    title={item.text}
                    onClick={() => jumpToHeading(item.index)}
                  >
                    {item.text}
                  </button>
                );
              })
            ) : (
              <div className="outline-empty">{t("暂无标题")}</div>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
