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
import CodeMirror, { type ReactCodeMirrorRef } from "@uiw/react-codemirror";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import {
  HighlightStyle,
  foldAll,
  syntaxHighlighting,
  unfoldAll,
} from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import { CURATED_HLJS_LANGUAGES } from "../../lib/highlightLanguages";
import {
  AlertCircle,
  AlertTriangle,
  Bold,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Code,
  Copy,
  FileCode2,
  Hash,
  Heading2,
  ImageOff,
  Info,
  Italic,
  Lightbulb,
  Link2,
  List,
  ListChecks,
  Quote,
  ShieldAlert,
  Strikethrough,
  Table2,
  Tag,
  WrapText,
  X,
} from "lucide-react";
import type { ResolvedTheme, ViewMode } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { openExternalUrl, readWorkspaceImage } from "../../lib/desktop";
import {
  computeMinimalTextDiff,
  continueMarkdownListOnEnter,
  extractFrontmatter,
  indentMarkdownLines,
  insertMarkdownCodeBlock,
  insertMarkdownLink,
  insertMarkdownTable,
  toggleMarkdownLinePrefix,
  toggleTaskListCheckbox,
  wrapMarkdownSelection,
  type FrontmatterEntry,
  type TextEditResult,
} from "../../lib/markdownHelpers";
import { resolveWorkspaceAssetPath } from "../../lib/paths";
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

type GithubAlertKind = "note" | "tip" | "important" | "warning" | "caution";

const GITHUB_ALERT_PATTERN = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[ \t]*\r?\n|[ \t]+|$)/i;

const GITHUB_ALERT_META: Record<
  GithubAlertKind,
  { label: string; Icon: typeof Info }
> = {
  note: { label: "说明", Icon: Info },
  tip: { label: "技巧", Icon: Lightbulb },
  important: { label: "重要", Icon: AlertCircle },
  warning: { label: "警告", Icon: AlertTriangle },
  caution: { label: "注意", Icon: ShieldAlert },
};

function rehypeGithubAlerts() {
  return (tree: HastNode) => {
    const visit = (node: HastNode) => {
      if (!node.children || node.children.length === 0) return;

      if (node.type === "element" && node.tagName === "blockquote") {
        const firstParagraphIdx = node.children.findIndex(
          (child) => child.type === "element" && child.tagName === "p",
        );
        if (firstParagraphIdx >= 0) {
          const paragraph = node.children[firstParagraphIdx];
          const pChildren = paragraph.children ?? [];
          const firstChild = pChildren[0];
          if (firstChild && firstChild.type === "text" && typeof firstChild.value === "string") {
            const match = GITHUB_ALERT_PATTERN.exec(firstChild.value);
            if (match) {
              const kind = match[1].toLowerCase() as GithubAlertKind;
              const remainder = firstChild.value.slice(match[0].length);
              if (remainder.length > 0) {
                firstChild.value = remainder;
              } else {
                pChildren.shift();
                if (pChildren[0]?.type === "element" && pChildren[0].tagName === "br") {
                  pChildren.shift();
                }
              }
              if (pChildren.length === 0) {
                node.children.splice(firstParagraphIdx, 1);
              }
              node.properties = {
                ...(node.properties ?? {}),
                "data-alert": kind,
              };
            }
          }
        }
      }

      for (const child of node.children) {
        visit(child);
      }
    };

    visit(tree);
  };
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
  const parsedFm = extractFrontmatter(markdown);
  const content = parsedFm ? parsedFm.body : markdown;
  let inFence = false;
  let index = 0;

  for (const line of content.split(/\r?\n/)) {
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
          className={`md-code-copy ${copied ? "is-copied" : ""}`}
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

function LocalMarkdownImage({
  src,
  alt,
  title,
  workspaceRoot,
  filePath,
  onOpenImage,
  t,
}: {
  src?: string;
  alt?: string;
  title?: string;
  workspaceRoot?: string;
  filePath?: string;
  onOpenImage?: (resolvedSrc: string, alt?: string) => void;
  t: Translator;
}) {
  const localPath = useMemo(
    () => resolveWorkspaceAssetPath(workspaceRoot, filePath, src),
    [filePath, src, workspaceRoot],
  );
  const [resolvedSrc, setResolvedSrc] = useState<string | undefined>(() =>
    localPath ? undefined : src,
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!localPath || !workspaceRoot) {
      setResolvedSrc(src);
      setFailed(false);
      return;
    }
    let active = true;
    setFailed(false);
    setResolvedSrc(undefined);
    void readWorkspaceImage(workspaceRoot, localPath)
      .then((dataUrl) => {
        if (active) setResolvedSrc(dataUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [localPath, src, workspaceRoot]);

  if (failed) {
    return (
      <span className="md-image-fallback" title={src || alt || ""}>
        <ImageOff size={14} strokeWidth={1.85} />
        <span>{t("无法加载图片：{name}", { name: alt || src || "" })}</span>
      </span>
    );
  }

  if (!resolvedSrc) {
    return <span className="md-image-loading">{t("加载图片…")}</span>;
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt ?? ""}
      title={title || alt || t("点击放大查看图片")}
      className="md-zoomable-image"
      onClick={(event) => {
        if (!onOpenImage) return;
        event.preventDefault();
        event.stopPropagation();
        onOpenImage(resolvedSrc, alt || title);
      }}
      onError={() => setFailed(true)}
    />
  );
}

function FrontmatterCard({
  entries,
  t,
}: {
  entries: FrontmatterEntry[];
  t: Translator;
}) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <section className="frontmatter-card" aria-label={t("文档属性")}>
      <div className="frontmatter-header">
        <span className="frontmatter-title">
          <Tag size={12.5} strokeWidth={1.9} />
          <span>{t("文档属性")}</span>
          <span className="frontmatter-count">{entries.length}</span>
        </span>
        <button
          type="button"
          className="frontmatter-toggle-btn"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((v) => !v)}
        >
          {collapsed ? <ChevronRight size={13} strokeWidth={2} /> : <ChevronDown size={13} strokeWidth={2} />}
          <span>{collapsed ? t("展开") : t("收起")}</span>
        </button>
      </div>
      {!collapsed && (
        <div className="frontmatter-grid">
          {entries.map((entry) => (
            <div key={entry.key} className="frontmatter-row">
              <span className="frontmatter-key">{entry.key}</span>
              <div className="frontmatter-val">
                {Array.isArray(entry.value) ? (
                  <div className="frontmatter-tags">
                    {entry.value.map((tag, idx) => (
                      <span key={`${tag}-${idx}`} className="frontmatter-tag">
                        {tag}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span>{entry.value}</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function MarkdownPreviewArticle({
  value,
  resolvedTheme = "light",
  workspaceRoot,
  filePath,
  onOpenLink,
  onOpenImage,
  onToggleTask,
  searchHighlight,
  onPreviewMatchCount,
  t,
}: {
  value: string;
  resolvedTheme?: ResolvedTheme;
  workspaceRoot?: string;
  filePath?: string;
  onOpenLink: (href: string) => void;
  onOpenImage?: (src: string, alt?: string) => void;
  onToggleTask?: (checkboxIndex: number) => void;
  searchHighlight?: MarkdownSearchHighlight;
  onPreviewMatchCount?: (count: number) => void;
  t: Translator;
}) {
  const articleRef = useRef<HTMLElement>(null);
  const parsedFrontmatter = useMemo(() => extractFrontmatter(value), [value]);
  const markdownBody = parsedFrontmatter ? parsedFrontmatter.body : value;

  const handleArticleClick = (event: MouseEvent<HTMLElement>) => {
    const anchor = (event.target as Element).closest("a") as HTMLAnchorElement | null;
    const href = anchor?.getAttribute("href")?.trim();
    if (!anchor || !href) return;

    if (/^(https?:|mailto:)/i.test(href)) {
      event.preventDefault();
      void openExternalUrl(href).catch(() => {});
      return;
    }

    if (href.startsWith("#")) {
      event.preventDefault();
      const rawAnchor = href.slice(1);
      let decoded = rawAnchor;
      try {
        decoded = decodeURIComponent(rawAnchor);
      } catch {
        // Keep raw anchor if malformed percent-encoding.
      }
      const slugify = (text: string) =>
        text
          .trim()
          .toLowerCase()
          .replace(/[^\p{L}\p{N}\s-]/gu, "")
          .replace(/\s+/g, "-");
      const allIdentified = Array.from(
        articleRef.current?.querySelectorAll<HTMLElement>("[id]") ?? [],
      );
      const exactTarget = allIdentified.find(
        (el) => el.id === decoded || el.id === rawAnchor,
      );
      if (exactTarget && typeof exactTarget.scrollIntoView === "function") {
        exactTarget.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
      const targetSlug = slugify(decoded);
      const headings = Array.from(
        articleRef.current?.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6") ?? [],
      );
      const targetHeading = headings.find(
        (el) =>
          el.id === decoded ||
          slugify(el.textContent ?? "") === targetSlug ||
          (el.textContent ?? "").trim().toLowerCase() === decoded.trim().toLowerCase(),
      );
      if (targetHeading && typeof targetHeading.scrollIntoView === "function") {
        targetHeading.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      return;
    }

    event.preventDefault();
    onOpenLink(href);
  };

  const components = useMemo(
    () => ({
      blockquote: ({
        children,
        ...props
      }: {
        children?: ReactNode;
        "data-alert"?: GithubAlertKind;
      }) => {
        const alertKind = props["data-alert"];
        if (alertKind && alertKind in GITHUB_ALERT_META) {
          const { label, Icon } = GITHUB_ALERT_META[alertKind];
          return (
            <div className={`md-alert is-${alertKind}`} data-alert-type={alertKind} role="note">
              <div className="md-alert-title">
                <Icon size={15} strokeWidth={2.1} aria-hidden="true" />
                <span>{t(label)}</span>
              </div>
              <div className="md-alert-body">{children}</div>
            </div>
          );
        }
        return <blockquote>{children}</blockquote>;
      },
      pre: ({ children }: { children?: ReactNode }) => (
        <CodeBlockCard resolvedTheme={resolvedTheme} t={t}>
          {children}
        </CodeBlockCard>
      ),
      img: ({ src, alt, title }: { src?: string; alt?: string; title?: string }) => (
        <LocalMarkdownImage
          src={src}
          alt={alt}
          title={title}
          workspaceRoot={workspaceRoot}
          filePath={filePath}
          onOpenImage={onOpenImage}
          t={t}
        />
      ),
      input: ({
        type,
        checked,
        disabled,
        ...rest
      }: {
        type?: string;
        checked?: boolean;
        disabled?: boolean;
        className?: string;
      }) => {
        if (type === "checkbox" && onToggleTask) {
          return (
            <input
              {...rest}
              type="checkbox"
              checked={Boolean(checked)}
              disabled={false}
              className="md-task-checkbox"
              onChange={(event) => {
                const container = articleRef.current;
                if (!container) return;
                const boxes = Array.from(
                  container.querySelectorAll<HTMLInputElement>('input.md-task-checkbox'),
                );
                const idx = boxes.indexOf(event.currentTarget);
                if (idx >= 0) {
                  onToggleTask(idx);
                }
              }}
            />
          );
        }
        return <input {...rest} type={type} checked={checked} disabled={disabled} readOnly />;
      },
    }),
    [filePath, onOpenImage, onToggleTask, resolvedTheme, t, workspaceRoot],
  );

  const activeQuery = searchHighlight?.query.trim() ? searchHighlight.query : "";
  const activeCase = Boolean(searchHighlight?.caseSensitive);
  const activeRegex = Boolean(searchHighlight?.regex);

  const remarkPlugins = useMemo(() => [remarkGfm, remarkMath], []);

  const remarkRehypeOptions = useMemo(
    () => ({
      footnoteLabel: t("脚注"),
      footnoteBackLabel: t("返回正文"),
    }),
    [t],
  );

  const rehypePlugins = useMemo(() => {
    const plugins: unknown[] = [
      rehypeGithubAlerts,
      [rehypeKatex, { throwOnError: false, strict: false }],
      [
        rehypeHighlight,
        {
          detect: false,
          ignoreMissing: true,
          plainText: ["mermaid"],
          languages: CURATED_HLJS_LANGUAGES,
        },
      ],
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
      {parsedFrontmatter && (
        <FrontmatterCard entries={parsedFrontmatter.entries} t={t} />
      )}
      <ReactMarkdown
        remarkPlugins={remarkPlugins as never}
        remarkRehypeOptions={remarkRehypeOptions}
        rehypePlugins={rehypePlugins as never}
        components={components as never}
      >
        {markdownBody}
      </ReactMarkdown>
    </article>
  );
}

export interface MarkdownEditorProps {
  value: string;
  viewMode: ViewMode;
  resolvedTheme?: ResolvedTheme;
  workspaceRoot?: string;
  filePath?: string;
  outlineOpen: boolean;
  syncScroll?: boolean;
  searchHighlight?: MarkdownSearchHighlight;
  onPreviewMatchCount?: (count: number) => void;
  onCloseOutline: () => void;
  onChange: (value: string) => void;
  onOpenLink: (href: string) => void;
  onOpenImage?: (src: string, alt?: string) => void;
  onPasteImage?: (payload: { base64Data: string; ext: string }) => Promise<string | null>;
  editorRef?: RefObject<ReactCodeMirrorRef>;
  textareaRef?: RefObject<HTMLTextAreaElement>;
  t: Translator;
}

const markdownHighlightStyle = HighlightStyle.define([
  { tag: tags.heading1, color: "var(--accent)", fontWeight: "700", fontSize: "1.18em" },
  { tag: tags.heading2, color: "var(--accent)", fontWeight: "700", fontSize: "1.1em" },
  { tag: tags.heading3, color: "var(--accent)", fontWeight: "680", fontSize: "1.04em" },
  { tag: [tags.heading4, tags.heading5, tags.heading6, tags.heading], color: "var(--accent)", fontWeight: "650" },
  { tag: tags.strong, fontWeight: "700", color: "var(--text-primary)" },
  { tag: tags.emphasis, fontStyle: "italic", color: "var(--text-primary)" },
  { tag: tags.strikethrough, textDecoration: "line-through", color: "var(--text-muted)" },
  { tag: [tags.link, tags.url], color: "var(--accent)", textDecoration: "underline" },
  { tag: tags.monospace, color: "var(--hl-string)", backgroundColor: "var(--bg-code)", borderRadius: "3px" },
  { tag: tags.quote, color: "var(--text-secondary)", fontStyle: "italic" },
  { tag: [tags.list, tags.keyword], color: "var(--hl-keyword)", fontWeight: "600" },
  { tag: [tags.processingInstruction, tags.meta, tags.contentSeparator, tags.punctuation], color: "var(--text-muted)" },
  { tag: tags.string, color: "var(--hl-string)" },
  { tag: tags.comment, color: "var(--hl-comment)", fontStyle: "italic" },
]);

export function MarkdownEditor({
  value,
  viewMode,
  resolvedTheme = "light",
  workspaceRoot,
  filePath,
  outlineOpen,
  syncScroll = true,
  searchHighlight,
  onPreviewMatchCount,
  onCloseOutline,
  onChange,
  onOpenLink,
  onOpenImage,
  onPasteImage,
  editorRef,
  t,
}: MarkdownEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const internalEditorRef = useRef<ReactCodeMirrorRef>(null);
  const activeEditorRef = editorRef ?? internalEditorRef;
  const outlineRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const syncLockRef = useRef<"editor" | "preview" | null>(null);
  const syncTimerRef = useRef<number>();
  const spyRafRef = useRef<number>();
  const clickLockUntilRef = useRef<number>(0);
  const filePathRef = useRef<string | undefined>(filePath);
  filePathRef.current = filePath;
  const valueRef = useRef(value);
  valueRef.current = value;
  const lastLocalDocRef = useRef(value);
  const syncScrollRef = useRef(syncScroll);
  syncScrollRef.current = syncScroll;
  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;
  const onPasteImageRef = useRef(onPasteImage);
  onPasteImageRef.current = onPasteImage;
  const tRef = useRef(t);
  tRef.current = t;
  const [splitRatio, setSplitRatio] = useState(50);
  const [dragging, setDragging] = useState(false);
  const [activeHeadingIndex, setActiveHeadingIndex] = useState(0);
  const [wordWrap, setWordWrap] = useState(true);
  const [showLineNumbers, setShowLineNumbers] = useState(true);
  const [cmReadyTick, setCmReadyTick] = useState(0);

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

  const updateReadingProgress = useCallback(() => {
    const container = previewRef.current;
    const bar = progressBarRef.current;
    if (!container || !bar) return;
    const maxScroll = container.scrollHeight - container.clientHeight;
    if (maxScroll <= 24) {
      bar.style.opacity = "0";
      bar.style.transform = "scaleX(0)";
      return;
    }
    const ratio = Math.max(0, Math.min(1, container.scrollTop / maxScroll));
    bar.style.opacity = ratio > 0.004 ? "1" : "0";
    bar.style.transform = `scaleX(${ratio.toFixed(4)})`;
  }, []);

  useEffect(() => {
    if (viewMode === "text") return;
    updateActiveHeading();
    updateReadingProgress();
  }, [outlineOpen, updateActiveHeading, updateReadingProgress, value, viewMode]);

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
    updateReadingProgress();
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

  const handleEditorScroll = useCallback(() => {
    if (!syncScrollRef.current || viewModeRef.current !== "split" || syncLockRef.current === "preview") {
      return;
    }
    const scroller = activeEditorRef.current?.view?.scrollDOM;
    const preview = previewRef.current;
    if (!scroller || !preview) return;
    const maxEditor = scroller.scrollHeight - scroller.clientHeight;
    const maxPreview = preview.scrollHeight - preview.clientHeight;
    if (maxEditor <= 0 || maxPreview <= 0) return;
    syncLockRef.current = "editor";
    preview.scrollTop = (scroller.scrollTop / maxEditor) * maxPreview;
    scheduleUnlock();
  }, [activeEditorRef]);

  useEffect(() => {
    const scroller = activeEditorRef.current?.view?.scrollDOM;
    if (!scroller) return;
    scroller.addEventListener("scroll", handleEditorScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", handleEditorScroll);
  }, [activeEditorRef, cmReadyTick, filePath, handleEditorScroll, viewMode]);

  const handlePreviewScroll = () => {
    scheduleScrollSpy();
    if (!syncScroll || viewMode !== "split" || syncLockRef.current === "editor") return;
    const scroller = activeEditorRef.current?.view?.scrollDOM;
    const preview = previewRef.current;
    if (!scroller || !preview) return;
    const maxEditor = scroller.scrollHeight - scroller.clientHeight;
    const maxPreview = preview.scrollHeight - preview.clientHeight;
    if (maxEditor <= 0 || maxPreview <= 0) return;
    syncLockRef.current = "preview";
    scroller.scrollTop = (preview.scrollTop / maxPreview) * maxEditor;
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

  useEffect(() => {
    const view = activeEditorRef.current?.view;
    if (!view) {
      lastLocalDocRef.current = value;
      return;
    }
    const currentDoc = view.state.doc.toString();
    if (value !== currentDoc && value !== lastLocalDocRef.current) {
      lastLocalDocRef.current = value;
      const diff = computeMinimalTextDiff(currentDoc, value);
      view.dispatch({
        changes: { from: diff.start, to: diff.end, insert: diff.inserted },
      });
    }
  }, [activeEditorRef, cmReadyTick, value]);

  const applyTextEdit = useCallback(
    (result: TextEditResult, targetView?: EditorView) => {
      const view = targetView ?? activeEditorRef.current?.view;
      if (view) {
        const currentDoc = view.state.doc.toString();
        const diff = computeMinimalTextDiff(currentDoc, result.value);
        view.dispatch({
          changes: { from: diff.start, to: diff.end, insert: diff.inserted },
          selection: { anchor: result.selectionStart, head: result.selectionEnd },
          scrollIntoView: true,
        });
        view.focus();
        return;
      }
      onChange(result.value);
    },
    [activeEditorRef, onChange],
  );

  const applyTextEditRef = useRef(applyTextEdit);
  applyTextEditRef.current = applyTextEdit;

  const runToolbarEdit = useCallback(
    (builder: (text: string, start: number, end: number) => TextEditResult) => {
      const view = activeEditorRef.current?.view;
      const doc = view ? view.state.doc.toString() : valueRef.current;
      const start = view ? view.state.selection.main.from : doc.length;
      const end = view ? view.state.selection.main.to : doc.length;
      applyTextEdit(builder(doc, start, end), view ?? undefined);
    },
    [activeEditorRef, applyTextEdit],
  );

  const handleFoldAll = useCallback(() => {
    const view = activeEditorRef.current?.view;
    if (view) {
      foldAll(view);
      view.focus();
    }
  }, [activeEditorRef]);

  const handleUnfoldAll = useCallback(() => {
    const view = activeEditorRef.current?.view;
    if (view) {
      unfoldAll(view);
      view.focus();
    }
  }, [activeEditorRef]);

  const cmExtensions = useMemo(() => {
    const editorLabel = t("文件编辑器");
    const domHandlers = EditorView.domEventHandlers({
      keydown: (event, view) => {
        if (event.isComposing || event.keyCode === 229) return false;
        const doc = view.state.doc.toString();
        const start = view.state.selection.main.from;
        const end = view.state.selection.main.to;
        const mod = event.ctrlKey || event.metaKey;
        const translateFn = tRef.current;

        if (mod && !event.altKey && !event.shiftKey) {
          const lower = event.key.toLowerCase();
          if (lower === "b") {
            event.preventDefault();
            event.stopPropagation();
            applyTextEditRef.current(
              wrapMarkdownSelection(doc, start, end, "**", "**", translateFn("粗体")),
              view,
            );
            return true;
          }
          if (lower === "i") {
            event.preventDefault();
            event.stopPropagation();
            applyTextEditRef.current(
              wrapMarkdownSelection(doc, start, end, "*", "*", translateFn("斜体")),
              view,
            );
            return true;
          }
          if (lower === "k") {
            event.preventDefault();
            event.stopPropagation();
            applyTextEditRef.current(insertMarkdownLink(doc, start, end), view);
            return true;
          }
          if (event.key === "`") {
            event.preventDefault();
            event.stopPropagation();
            applyTextEditRef.current(
              wrapMarkdownSelection(doc, start, end, "`", "`", "code"),
              view,
            );
            return true;
          }
        }

        if (mod && event.shiftKey && !event.altKey && event.key.toLowerCase() === "x") {
          event.preventDefault();
          event.stopPropagation();
          applyTextEditRef.current(
            wrapMarkdownSelection(doc, start, end, "~~", "~~", translateFn("删除线")),
            view,
          );
          return true;
        }

        if (event.key === "Tab" && !mod && !event.altKey) {
          event.preventDefault();
          event.stopPropagation();
          applyTextEditRef.current(indentMarkdownLines(doc, start, end, event.shiftKey), view);
          return true;
        }

        if (event.key === "Enter" && !mod && !event.altKey && !event.shiftKey) {
          const continued = continueMarkdownListOnEnter(doc, start, end);
          if (continued) {
            event.preventDefault();
            event.stopPropagation();
            applyTextEditRef.current(continued, view);
            return true;
          }
        }

        return false;
      },
      paste: (event, view) => {
        const pasteCb = onPasteImageRef.current;
        if (!pasteCb) return false;
        const items = Array.from(event.clipboardData?.items ?? []);
        const imageItem = items.find((item) => item.type.startsWith("image/"));
        if (!imageItem) return false;

        const file = imageItem.getAsFile();
        if (!file) return false;

        event.preventDefault();
        const originFilePath = filePathRef.current;
        const start = view.state.selection.main.from;
        const end = view.state.selection.main.to;
        const rawExt = file.type.split("/")[1]?.toLowerCase() ?? "png";
        const ext =
          rawExt === "jpeg"
            ? "jpg"
            : ["png", "jpg", "gif", "webp"].includes(rawExt)
              ? rawExt
              : "png";

        const reader = new FileReader();
        reader.onload = () => {
          if (filePathRef.current !== originFilePath) return;
          const result = typeof reader.result === "string" ? reader.result : "";
          const commaIdx = result.indexOf(",");
          const base64Data = commaIdx >= 0 ? result.slice(commaIdx + 1) : "";
          if (!base64Data) return;

          void pasteCb({ base64Data, ext }).then((relSrc) => {
            if (!relSrc || filePathRef.current !== originFilePath) return;
            const liveView = activeEditorRef.current?.view;
            const currentVal = liveView ? liveView.state.doc.toString() : valueRef.current;
            const markdownImg = `![${tRef.current("截图")}](${relSrc})`;
            const safeStart = Math.min(start, currentVal.length);
            const safeEnd = Math.min(end, currentVal.length);
            const nextValue =
              currentVal.slice(0, safeStart) + markdownImg + currentVal.slice(safeEnd);
            const nextPos = safeStart + markdownImg.length;
            applyTextEditRef.current(
              {
                value: nextValue,
                selectionStart: nextPos,
                selectionEnd: nextPos,
              },
              liveView ?? undefined,
            );
          });
        };
        reader.readAsDataURL(file);
        return true;
      },
    });

    const exts = [
      markdown({ base: markdownLanguage }),
      syntaxHighlighting(markdownHighlightStyle),
      EditorView.contentAttributes.of({
        "aria-label": editorLabel,
        "data-editor-kind": "markdown-cm",
      }),
      domHandlers,
    ];
    if (wordWrap) {
      exts.push(EditorView.lineWrapping);
    }
    return exts;
  }, [activeEditorRef, t, wordWrap]);

  return (
    <div ref={containerRef} className={`markdown-stage is-${viewMode}`}>
      {viewMode !== "preview" && (
        <div
          className="source-pane"
          style={viewMode === "split" ? { width: `${splitRatio}%` } : undefined}
        >
          <div className="md-source-toolbar" role="toolbar" aria-label={t("Markdown 格式工具栏")}>
            <div className="md-toolbar-group">
              <button
                type="button"
                className="md-fmt-btn"
                title={t("标题")}
                aria-label={t("标题")}
                onClick={() => runToolbarEdit((txt, s, e) => toggleMarkdownLinePrefix(txt, s, e, "## "))}
              >
                <Heading2 size={13.5} strokeWidth={2} />
              </button>
              <button
                type="button"
                className="md-fmt-btn"
                title={`${t("粗体")} (Ctrl+B)`}
                aria-label={t("粗体")}
                onClick={() => runToolbarEdit((txt, s, e) => wrapMarkdownSelection(txt, s, e, "**", "**", t("粗体")))}
              >
                <Bold size={13} strokeWidth={2.2} />
              </button>
              <button
                type="button"
                className="md-fmt-btn"
                title={`${t("斜体")} (Ctrl+I)`}
                aria-label={t("斜体")}
                onClick={() => runToolbarEdit((txt, s, e) => wrapMarkdownSelection(txt, s, e, "*", "*", t("斜体")))}
              >
                <Italic size={13} strokeWidth={2.1} />
              </button>
              <button
                type="button"
                className="md-fmt-btn"
                title={`${t("删除线")} (Ctrl+Shift+X)`}
                aria-label={t("删除线")}
                onClick={() => runToolbarEdit((txt, s, e) => wrapMarkdownSelection(txt, s, e, "~~", "~~", t("删除线")))}
              >
                <Strikethrough size={13} strokeWidth={2} />
              </button>
              <button
                type="button"
                className="md-fmt-btn"
                title={`${t("行内代码")} (Ctrl+\`)`}
                aria-label={t("行内代码")}
                onClick={() => runToolbarEdit((txt, s, e) => wrapMarkdownSelection(txt, s, e, "`", "`", "code"))}
              >
                <Code size={13.5} strokeWidth={2} />
              </button>
              <span className="topbar-divider" aria-hidden="true" />
              <button
                type="button"
                className="md-fmt-btn"
                title={t("引用")}
                aria-label={t("引用")}
                onClick={() => runToolbarEdit((txt, s, e) => toggleMarkdownLinePrefix(txt, s, e, "> "))}
              >
                <Quote size={13} strokeWidth={2} />
              </button>
              <button
                type="button"
                className="md-fmt-btn"
                title={t("无序列表")}
                aria-label={t("无序列表")}
                onClick={() => runToolbarEdit((txt, s, e) => toggleMarkdownLinePrefix(txt, s, e, "- "))}
              >
                <List size={13.5} strokeWidth={2} />
              </button>
              <button
                type="button"
                className="md-fmt-btn"
                title={t("任务列表")}
                aria-label={t("任务列表")}
                onClick={() => runToolbarEdit((txt, s, e) => toggleMarkdownLinePrefix(txt, s, e, "- [ ] "))}
              >
                <ListChecks size={13.5} strokeWidth={2} />
              </button>
              <button
                type="button"
                className="md-fmt-btn"
                title={`${t("链接")} (Ctrl+K)`}
                aria-label={t("链接")}
                onClick={() => runToolbarEdit((txt, s, e) => insertMarkdownLink(txt, s, e))}
              >
                <Link2 size={13.5} strokeWidth={2} />
              </button>
              <button
                type="button"
                className="md-fmt-btn"
                title={t("代码块")}
                aria-label={t("代码块")}
                onClick={() => runToolbarEdit((txt, s, e) => insertMarkdownCodeBlock(txt, s, e))}
              >
                <FileCode2 size={13.5} strokeWidth={2} />
              </button>
              <button
                type="button"
                className="md-fmt-btn"
                title={t("插入表格")}
                aria-label={t("插入表格")}
                onClick={() => runToolbarEdit((txt, s, e) => insertMarkdownTable(txt, s, e))}
              >
                <Table2 size={13.5} strokeWidth={2} />
              </button>
            </div>
            <div className="md-toolbar-group is-right">
              <button
                type="button"
                className="md-fmt-btn"
                title={t("全部折叠")}
                aria-label={t("全部折叠")}
                onClick={handleFoldAll}
              >
                <ChevronsDownUp size={13} strokeWidth={2} />
              </button>
              <button
                type="button"
                className="md-fmt-btn"
                title={t("全部展开")}
                aria-label={t("全部展开")}
                onClick={handleUnfoldAll}
              >
                <ChevronsUpDown size={13} strokeWidth={2} />
              </button>
              <span className="topbar-divider" aria-hidden="true" />
              <button
                type="button"
                className={`md-fmt-btn ${showLineNumbers ? "is-active" : ""}`}
                title={t("行号")}
                aria-label={t("行号")}
                aria-pressed={showLineNumbers}
                onClick={() => setShowLineNumbers((v) => !v)}
              >
                <Hash size={12.5} strokeWidth={2} />
              </button>
              <button
                type="button"
                className={`md-fmt-btn ${wordWrap ? "is-active" : ""}`}
                title={t("自动换行")}
                aria-label={t("自动换行")}
                aria-pressed={wordWrap}
                onClick={() => setWordWrap((v) => !v)}
              >
                <WrapText size={13} strokeWidth={2} />
              </button>
            </div>
          </div>

          <div className="source-editor-body">
            <CodeMirror
              key={filePath ?? "markdown-doc"}
              ref={activeEditorRef}
              value={value}
              height="100%"
              className={`markdown-cm-editor ${showLineNumbers ? "has-line-numbers" : "no-line-numbers"}`}
              theme="none"
              placeholder={t("开始输入内容…")}
              extensions={cmExtensions}
              basicSetup={{
                lineNumbers: showLineNumbers,
                foldGutter: true,
                highlightActiveLine: true,
                highlightActiveLineGutter: showLineNumbers,
                bracketMatching: true,
                closeBrackets: true,
                autocompletion: false,
                searchKeymap: false,
                indentOnInput: true,
              }}
              onCreateEditor={(view) => {
                lastLocalDocRef.current = view.state.doc.toString();
                setCmReadyTick((n) => n + 1);
              }}
              onChange={(nextVal) => {
                if (nextVal === lastLocalDocRef.current && nextVal === valueRef.current) return;
                lastLocalDocRef.current = nextVal;
                onChange(nextVal);
              }}
            />
          </div>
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
        <div className="markdown-preview-pane">
          <div className="reading-progress-track" aria-hidden="true">
            <div ref={progressBarRef} className="reading-progress-fill" />
          </div>
          <div
            ref={previewRef}
            className="markdown-preview-scroll"
            onScroll={handlePreviewScroll}
          >
            <MarkdownPreviewArticle
              value={value}
              resolvedTheme={resolvedTheme}
              workspaceRoot={workspaceRoot}
              filePath={filePath}
              onOpenLink={onOpenLink}
              onOpenImage={onOpenImage}
              onToggleTask={(idx) => onChange(toggleTaskListCheckbox(value, idx))}
              searchHighlight={searchHighlight}
              onPreviewMatchCount={onPreviewMatchCount}
              t={t}
            />
          </div>
        </div>
      )}

      {viewMode !== "text" && (
        <div
          ref={(el) => {
            if (el && "inert" in el) {
              (el as HTMLDivElement & { inert: boolean }).inert = !outlineOpen;
            }
          }}
          className={`markdown-outline-drawer ${outlineOpen ? "is-open" : "is-collapsed"}`}
          aria-hidden={!outlineOpen}
        >
          <aside
            className="markdown-outline"
            aria-label={outlineOpen ? t("目录大纲") : undefined}
          >
            <div className="markdown-outline-header">
              <span>{t("目录大纲")}</span>
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                title={t("关闭")}
                aria-label={t("关闭")}
                tabIndex={outlineOpen ? 0 : -1}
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
                      tabIndex={outlineOpen ? 0 : -1}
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
        </div>
      )}
    </div>
  );
}
