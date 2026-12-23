import {
  isValidElement,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type MutableRefObject,
  type ReactNode,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import CodeMirror, { type ReactCodeMirrorRef } from "@uiw/react-codemirror";
import {
  autocompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import {
  HighlightStyle,
  foldAll,
  syntaxHighlighting,
  unfoldAll,
} from "@codemirror/language";
import { Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { Modal } from "../overlays/Modal";
import {
  createCursorPositionExtension,
  createSharedEditorExtensions,
  type CursorPosition,
} from "../../lib/cmShared";
import { tags } from "@lezer/highlight";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import { CURATED_HLJS_LANGUAGES } from "../../lib/highlightLanguages";
import {
  AlertCircle,
  AlertTriangle,
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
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
  Plus,
  Quote,
  ShieldAlert,
  Sparkles,
  Strikethrough,
  Table2,
  Tag,
  Trash2,
  WrapText,
  X,
} from "lucide-react";
import type { FileNode, OpenTab, ResolvedTheme, ViewMode } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { openExternalUrl, readTextFile, readWorkspaceImage } from "../../lib/desktop";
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
  toggleTaskListCheckboxAtLine,
  wrapMarkdownSelection,
  type FrontmatterEntry,
  type TextEditResult,
} from "../../lib/markdownHelpers";
import {
  WIKILINK_PROTOCOL,
  extractMarkdownHeadings as extractMdHeadingsWithSlug,
  findWorkspaceBacklinks,
  listWorkspaceMarkdownFiles,
  preprocessWikiLinks,
  type BacklinkHit,
} from "../../lib/markdownKnowledge";
import {
  isPathInsideWorkspace,
  normalizePathKey,
  parentDir,
  relativePath,
  relativePosixPath,
  resolveWorkspaceAssetPath,
  samePath,
} from "../../lib/paths";
import {
  advanceDisplayMathState,
  advanceHtmlCommentBlockState,
  advanceIndentedCodeState,
  collectDefinedMarkdownRefLabels,
  countLeadingIndentColumns,
  createDisplayMathState,
  createFenceState,
  createHtmlCommentBlockState,
  createIndentedCodeState,
  createMultilineInlineState,
  createSlugAllocator,
  extractMarkdownHeadingsCore,
  findFrontmatterEndLine,
  interpolateReverseScrollLine,
  interpolateScrollAnchor,
  isCommonMarkHtmlBlockInterrupt,
  isInlineCommentBlockInterrupt,
  isLineIndexInsideFence,
  markReferenceLinkDefConsumed,
  parseCommonMarkHtmlTagAt,
  parseReferenceLinkDefAt,
  partitionLineForMultilineInline,
  resetMultilineInlineState,
  slugifyHeading,
  slugifyPlainText,
  stripBlockquotePrefixes,
  stripLeadingIndentCols,
  stripMarkdownHeadingInline,
  syncIndentedCodeStateAfterFence,
  updateFenceState,
  type MarkdownHeadingItem,
  type ScrollLineAnchor,
} from "../../lib/markdownCore";
import {
  LARGE_MD_CHUNK_CHARS,
  findChunkIndexAtOffset,
  findChunkIndexForSourceLine,
  hasPotentialMarkdownMath,
  partitionMarkdownForPreview,
  shouldUseChunkedMarkdownPreview,
  type MarkdownFootnoteEntry,
  type MarkdownPreviewChunk,
} from "../../lib/markdownChunks";
import { splitHighlightSegments } from "../../lib/search";
import {
  deleteMdTableColumn,
  deleteMdTableRow,
  findMarkdownTableAtOffset,
  formatAllMarkdownTables,
  formatMarkdownTable,
  insertMdTableColumn,
  insertMdTableRow,
  setMdTableColumnAlign,
  type MdTableAlign,
  type ParsedMdTable,
} from "../../lib/markdownTable";
import { MermaidBlock } from "./MermaidBlock";

export interface MarkdownSearchHighlight {
  query: string;
  caseSensitive: boolean;
  regex: boolean;
  wholeWord?: boolean;
  activeIndex: number;
  focusNonce?: number;
}

interface HastNode {
  type: string;
  value?: string;
  tagName?: string;
  position?: {
    start?: { line?: number; column?: number; offset?: number };
    end?: { line?: number; column?: number; offset?: number };
  };
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

const SOURCE_LINE_BLOCK_TAGS = new Set([
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "pre",
  "blockquote",
  "ul",
  "ol",
  "li",
  "table",
  "tr",
  "hr",
]);

function createRehypeSourceLines(lineOffset: number) {
  return () => (tree: HastNode) => {
    const visit = (node: HastNode) => {
      if (
        node.type === "element" &&
        node.tagName &&
        SOURCE_LINE_BLOCK_TAGS.has(node.tagName) &&
        typeof node.position?.start?.line === "number"
      ) {
        node.properties = {
          ...(node.properties ?? {}),
          "data-source-line": node.position.start.line + lineOffset,
        };
      }
      if (node.children) {
        for (const child of node.children) visit(child);
      }
    };
    visit(tree);
  };
}

type GithubAlertKind = "note" | "tip" | "important" | "warning" | "caution";

const GITHUB_ALERT_PATTERN = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]([ \t]*\r?\n|[ \t]+|$)/i;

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

export function rehypeGithubAlerts() {
  return (tree: HastNode, file?: { value?: unknown }) => {
    const rawSource = typeof file?.value === "string" ? file.value : undefined;
    const visit = (node: HastNode) => {
      if (!node.children || node.children.length === 0) return;

      if (node.type === "element" && node.tagName === "blockquote") {
        // GitHub Alerts only apply when the FIRST non-whitespace child of <blockquote> is <p>
        const firstMeaningfulIdx = node.children.findIndex(
          (child) => !(child.type === "text" && (!child.value || !child.value.trim())),
        );
        if (
          firstMeaningfulIdx >= 0 &&
          node.children[firstMeaningfulIdx].type === "element" &&
          node.children[firstMeaningfulIdx].tagName === "p"
        ) {
          const paragraph = node.children[firstMeaningfulIdx];
          const pChildren = paragraph.children ?? [];
          const firstChild = pChildren[0];
          if (firstChild && firstChild.type === "text" && typeof firstChild.value === "string") {
            const match = GITHUB_ALERT_PATTERN.exec(firstChild.value);
            if (match) {
              // Verify raw Markdown source did not escape `[!KIND]` (e.g. `> \[!NOTE]` or `> [!NOTE\]`)
              let unescapedInSource = true;
              const startOffset = firstChild.position?.start?.offset;
              if (rawSource !== undefined && typeof startOffset === "number" && startOffset >= 0) {
                const endOffset =
                  typeof firstChild.position?.end?.offset === "number"
                    ? Math.min(rawSource.length, firstChild.position.end.offset)
                    : Math.min(rawSource.length, startOffset + 32);
                const rawSlice = rawSource.slice(startOffset, endOffset);
                unescapedInSource = GITHUB_ALERT_PATTERN.test(rawSlice);
              }
              const separator = match[2];
              const nextSibling = pChildren[1];
              const followedByBr =
                nextSibling?.type === "element" && nextSibling.tagName === "br";
              // Reject when `[!NOTE]` matched `$` (no newline/whitespace) while immediately
              // followed on the same line by another inline element (`> [!NOTE]**bold**`, `> [!NOTE][link](url)`).
              const validEnding =
                unescapedInSource &&
                (separator.length > 0 || pChildren.length === 1 || followedByBr);
              if (validEnding) {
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
                  node.children.splice(firstMeaningfulIdx, 1);
                }
                node.properties = {
                  ...(node.properties ?? {}),
                  "data-alert": kind,
                };
              }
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
  wholeWord = false,
  startIndex = 0,
) {
  return () => (tree: HastNode) => {
    let matchCounter = startIndex;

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
            wholeWord,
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

function formatMarkdownImageDestination(relSrc: string): string {
  // Percent-encode `#`, `?`, `%`, `<`, `>` so filenames like `C# Notes.md` or `fig#1.png`
  // aren't truncated at fragment/query boundaries by Markdown link/asset resolvers.
  const encoded = relSrc.replace(/[%#?<>]/g, (ch) => encodeURIComponent(ch));
  // Wrap in angle brackets if path has whitespace or parentheses so GFM renders it reliably
  if (/[\s()]/.test(encoded)) {
    return `<${encoded}>`;
  }
  return encoded;
}

function escapeMarkdownAlt(alt: string): string {
  return alt.replace(/[[\]]/g, "\\$&");
}

function extractHastText(node: HastNode): string {
  if (node.type === "text") return node.value ?? "";
  if (node.type === "element" && node.tagName === "img") {
    return typeof node.properties?.alt === "string" ? node.properties.alt : "";
  }
  if (node.children) return node.children.map(extractHastText).join("");
  return "";
}

function createRehypeHeadingSlugs(
  precomputedSlugsByLine?: ReadonlyMap<number, string>,
  lineOffset = 0,
) {
  return () => (tree: HastNode) => {
    // Plain-text slug allocator avoids double-stripping Markdown syntax inside code spans.
    // First reserve all pre-existing IDs (such as remark-gfm's `footnote-label`) so generated IDs
    // never collide; then assign top-level headings first so duplicate suffixes match Outline/TOC 1:1.
    const allocSlug = createSlugAllocator(true);
    const existingIds = new Set<string>();
    const reserveExisting = (node: HastNode) => {
      if (node.type === "element" && node.properties?.id) {
        const id = String(node.properties.id);
        existingIds.add(id);
        allocSlug.reserve(id);
      }
      if (node.children) {
        for (const child of node.children) reserveExisting(child);
      }
    };
    reserveExisting(tree);

    const assignHeadingSlug = (node: HastNode) => {
      const rawLine = node.position?.start?.line;
      const precomputed =
        precomputedSlugsByLine && typeof rawLine === "number"
          ? precomputedSlugsByLine.get(rawLine + lineOffset)
          : undefined;
      if (precomputed && !existingIds.has(precomputed)) {
        node.properties = node.properties ?? {};
        if (!node.properties.id) {
          node.properties.id = precomputed;
        }
        existingIds.add(precomputed);
        allocSlug.reserve(precomputed);
        return;
      }
      const text = extractHastText(node).trim();
      if (text) {
        node.properties = node.properties ?? {};
        if (!node.properties.id) {
          const allocated = allocSlug(text);
          node.properties.id = allocated;
          existingIds.add(allocated);
        }
      }
    };

    const nestedHeadings: HastNode[] = [];
    const visit = (node: HastNode, inContainer: boolean) => {
      const isHeading = node.type === "element" && node.tagName && /^h[1-6]$/.test(node.tagName);
      if (isHeading) {
        if (inContainer) {
          nestedHeadings.push(node);
        } else {
          assignHeadingSlug(node);
        }
      }
      const nextInContainer =
        inContainer || (node.type === "element" && (node.tagName === "blockquote" || node.tagName === "li"));
      if (node.children) {
        for (const child of node.children) visit(child, nextInContainer);
      }
    };
    visit(tree, false);
    for (const node of nestedHeadings) {
      assignHeadingSlug(node);
    }
  };
}

export interface OutlineHeading {
  index: number;
  level: 1 | 2 | 3;
  text: string;
  line: number;
  slug: string;
}

interface MarkdownDocAnalysis {
  allHeadings: MarkdownHeadingItem[];
  outlineHeadings: OutlineHeading[];
  definedRefLabels: ReadonlySet<string>;
}

function analyzeMarkdownDoc(markdown: string): MarkdownDocAnalysis {
  const lines = markdown.split(/\r?\n/);
  const { labels: definedRefLabels } = collectDefinedMarkdownRefLabels(
    lines,
    findFrontmatterEndLine(lines),
  );
  const allHeadings = extractMarkdownHeadingsCore(markdown, definedRefLabels);
  const outlineHeadings: OutlineHeading[] = [];
  for (const h of allHeadings) {
    if (h.level <= 3) {
      outlineHeadings.push({
        index: outlineHeadings.length,
        level: h.level as 1 | 2 | 3,
        text: stripMarkdownHeadingInline(h.text, definedRefLabels),
        line: h.line,
        slug: h.slug,
      });
    }
  }
  return { allHeadings, outlineHeadings, definedRefLabels };
}

export function extractMarkdownHeadings(markdown: string): OutlineHeading[] {
  return analyzeMarkdownDoc(markdown).outlineHeadings;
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
  sourceLine,
  t,
}: {
  children?: ReactNode;
  resolvedTheme: ResolvedTheme;
  sourceLine?: number | string;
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
  const isMermaid = language.toLowerCase() === "mermaid";

  if (isMermaid) {
    const rawCode =
      codeChild && codeChild.props?.children != null
        ? extractReactText(codeChild.props.children).replace(/\n$/, "")
        : "";
    return (
      <div data-source-line={sourceLine}>
        <MermaidBlock code={rawCode} resolvedTheme={resolvedTheme} t={t} />
      </div>
    );
  }

  const handleCopy = async () => {
    const rawCode =
      codeChild && codeChild.props?.children != null
        ? extractReactText(codeChild.props.children).replace(/\n$/, "")
        : "";
    try {
      await navigator.clipboard?.writeText(rawCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <div className="md-code-card" data-source-line={sourceLine}>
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
  const effectiveImageRoot = useMemo(
    () =>
      filePath && (!workspaceRoot || !isPathInsideWorkspace(workspaceRoot, filePath))
        ? parentDir(filePath)
        : workspaceRoot,
    [filePath, workspaceRoot],
  );
  const localPath = useMemo(
    () => resolveWorkspaceAssetPath(effectiveImageRoot, filePath, src),
    [effectiveImageRoot, filePath, src],
  );
  const [resolvedSrc, setResolvedSrc] = useState<string | undefined>(() =>
    localPath ? undefined : src?.trim() || undefined,
  );
  const [failed, setFailed] = useState(() => !localPath && !src?.trim());

  useEffect(() => {
    if (!localPath || !effectiveImageRoot) {
      const cleanSrc = src?.trim() || undefined;
      setResolvedSrc(cleanSrc);
      setFailed(!cleanSrc);
      return;
    }
    let active = true;
    setFailed(false);
    setResolvedSrc(undefined);
    void readWorkspaceImage(effectiveImageRoot, localPath)
      .then((dataUrl) => {
        if (active) setResolvedSrc(dataUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [effectiveImageRoot, localPath, src]);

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

export interface MarkdownPreviewHandle {
  isChunked: () => boolean;
  scrollToHeading: (line: number, slug: string) => void;
  getScrollAnchors: () => ScrollLineAnchor[];
  getVisibleSourceLine: (threshold?: number) => number | null;
}

const CHUNK_OVERSCAN_BEFORE = 3;
const CHUNK_OVERSCAN_AFTER = 4;

function isFootnotesSectionNode(node: HastNode): boolean {
  if (node.type !== "element" || node.tagName !== "section") return false;
  if (node.properties?.dataFootnotes !== undefined) return true;
  const cls = node.properties?.className;
  if (Array.isArray(cls)) return cls.some((c) => String(c) === "footnotes");
  return typeof cls === "string" && cls.split(/\s+/).includes("footnotes");
}

/**
 * Strips per-chunk generated `<section class="footnotes">` (rendered once globally at article end),
 * rewrites superscript `<a data-footnote-ref>` labels to their true full-document 1..N index,
 * and offsets duplicate `user-content-fnref-*` IDs using `priorRefCounts` so DOM IDs remain unique across chunks.
 */
function createRehypeChunkFootnotes(
  footnoteNumberById: ReadonlyMap<string, number>,
  priorRefCounts?: Readonly<Record<string, number>>,
) {
  return () => (tree: HastNode) => {
    const seenInChunk = new Map<string, number>();
    const visit = (node: HastNode) => {
      if (!node.children || node.children.length === 0) return;
      const nextChildren: HastNode[] = [];
      for (const child of node.children) {
        if (isFootnotesSectionNode(child)) continue;
        if (
          child.type === "element" &&
          child.tagName === "a" &&
          child.properties?.dataFootnoteRef !== undefined
        ) {
          const href = typeof child.properties.href === "string" ? child.properties.href : "";
          const match = /^#(?:user-content-)?fn-(.+)$/i.exec(href);
          if (match) {
            const rawIdPart = match[1];
            let decodedIdPart = rawIdPart;
            try {
              decodedIdPart = decodeURIComponent(rawIdPart);
            } catch {
              // Keep raw
            }
            // Prefer exact raw match first so IDs containing literal `%20` (`[^a%20b]`) resolve properly
            const normalizedKey = footnoteNumberById.has(rawIdPart.toLowerCase())
              ? rawIdPart.toLowerCase()
              : decodedIdPart.toLowerCase();
            const globalNum = footnoteNumberById.get(normalizedKey);
            if (globalNum !== undefined) {
              child.children = [{ type: "text", value: String(globalNum) }];
            }
            const prior = priorRefCounts?.[normalizedKey] ?? 0;
            const localIdx = (seenInChunk.get(normalizedKey) ?? 0) + 1;
            seenInChunk.set(normalizedKey, localIdx);
            const globalOcc = prior + localIdx;
            if (globalOcc > 1) {
              const curId = typeof child.properties.id === "string" ? child.properties.id : "";
              const baseId = curId
                ? curId.replace(/-\d+$/, (suffix) =>
                    localIdx > 1 && suffix === `-${localIdx}` ? "" : suffix,
                  )
                : `user-content-fnref-${rawIdPart}`;
              child.properties.id = `${baseId}-${globalOcc}`;
            }
          }
        }
        visit(child);
        nextChildren.push(child);
      }
      node.children = nextChildren;
    };
    visit(tree);
  };
}

function rehypeKeepOnlyFootnotes() {
  return (tree: HastNode) => {
    if (!tree.children) return;
    tree.children = tree.children.filter((child) => isFootnotesSectionNode(child));
  };
}

function createRehypeMappedSourceLines(lineMap: readonly number[]) {
  return () => (tree: HastNode) => {
    const visit = (node: HastNode) => {
      if (node.type === "element") {
        const rawLine = node.position?.start?.line;
        if (typeof rawLine === "number" && rawLine >= 1 && rawLine <= lineMap.length) {
          const mapped = lineMap[rawLine - 1];
          if (mapped >= 1) {
            node.properties = node.properties ?? {};
            node.properties["data-source-line"] = mapped;
          }
        }
      }
      if (node.children) {
        for (const child of node.children) visit(child);
      }
    };
    visit(tree);
  };
}

/**
 * Normalizes CRLF and strips non-visible Markdown syntax (link destinations, fence info strings,
 * single- and multi-line HTML comments, mermaid/math blocks, alert tags, reference link definitions,
 * and footnote definition blocks including indented continuations) so chunk-level preview search counts
 * align closely with rendered DOM `<mark>` elements.
 */
function stripFootnoteDefinitionIndentForSearch(definitionText: string): string {
  const lf = definitionText.includes("\r")
    ? definitionText.replace(/\r\n/g, "\n").replace(/\r/g, "\n")
    : definitionText;
  const lines = lf.split("\n");
  if (lines.length === 0) return "";
  lines[0] = lines[0].replace(/^ {0,3}\[\^[^\[\]\s\r\n]+\]:[ \t]*/, "");
  for (let i = 1; i < lines.length; i += 1) {
    if (countLeadingIndentColumns(lines[i]) >= 4) {
      lines[i] = stripLeadingIndentCols(lines[i], 4);
    }
  }
  return lines.join("\n");
}

function normalizeChunkTextForPreviewSearch(
  rawText: string,
  options?: { keepFootnoteBodies?: boolean },
): string {
  const lf = rawText.includes("\r") ? rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n") : rawText;
  const lines = lf.split("\n");
  const out: string[] = [];
  const fence = createFenceState();
  const indentState = createIndentedCodeState();
  const htmlComment = createHtmlCommentBlockState();
  const displayMath = createDisplayMathState();
  const multilineInline = createMultilineInlineState();
  let inMermaid = false;
  let inFootnoteDef = false;
  let fnQuoteDepth = 0;
  let prevBlankInFn = true;
  let fnCanLazyContinue = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    // Handle active footnote-definition suppression BEFORE top-level fence/display-math checks so
    // fences or display math inside a 4-space indented footnote body never reset `inFootnoteDef`.
    if (!options?.keepFootnoteBodies && inFootnoteDef && !fence.inFence && !displayMath.inMath) {
      const bq =
        fnQuoteDepth > 0
          ? stripBlockquotePrefixes(line, fnQuoteDepth, 0)
          : { depth: 0, rest: line };
      if (bq.depth < fnQuoteDepth) {
        const nextLn = i + 1 < lines.length ? lines[i + 1] : undefined;
        if (
          fnCanLazyContinue &&
          !prevBlankInFn &&
          trimmed !== "" &&
          !/^ {0,3}\[\^[^\[\]\s\r\n]+\]:/.test(line) &&
          !isInlineCommentBlockInterrupt(line, nextLn)
        ) {
          prevBlankInFn = false;
          out.push("");
          continue;
        }
        inFootnoteDef = false;
        fnCanLazyContinue = false;
      } else {
        const fnBody = bq.rest;
        if (fnBody.trim() === "") {
          prevBlankInFn = true;
          fnCanLazyContinue = false;
          advanceIndentedCodeState(line, indentState);
          out.push("");
          continue;
        }
        const cols = countLeadingIndentColumns(fnBody);
        const startsNewBlock =
          cols < 4 &&
          (/^ {0,3}(?:\[\^[^\[\]\s\r\n]+\]:|#{1,6}(?:[ \t]|$)|`{3,}[^`]*$|~{3,}|>|<!--|\${2,}[^$]*$|(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)|(?:-[ \t]*){3,}$|(?:\*[ \t]*){3,}$|(?:_[ \t]*){3,}$)/.test(
            fnBody,
          ) ||
            isCommonMarkHtmlBlockInterrupt(fnBody));
        if (startsNewBlock || (cols < 4 && (prevBlankInFn || !fnCanLazyContinue))) {
          inFootnoteDef = false;
          fnCanLazyContinue = false;
        } else {
          prevBlankInFn = false;
          if (cols >= 4) {
            const inner = stripLeadingIndentCols(fnBody, 4);
            fnCanLazyContinue =
              inner.trim() !== "" &&
              !/^ {0,3}(?:#{1,6}(?:[ \t]|$)|`{3,}[^`]*$|~{3,}|<!--|\${2,}[^$]*$|(?:=+|-+)[ \t]*$|(?:-[ \t]*){3,}$|(?:\*[ \t]*){3,}$|(?:_[ \t]*){3,}$)/.test(
                inner,
              ) &&
              !isCommonMarkHtmlBlockInterrupt(inner);
          }
          advanceIndentedCodeState(line, indentState);
          out.push("");
          continue;
        }
      }
    }

    if (!fence.inFence && !displayMath.inMath && htmlComment.inComment) {
      if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) {
        resetMultilineInlineState(multilineInline);
        out.push("");
        continue;
      }
    }

    const wasInFence = fence.inFence;
    if (
      !displayMath.inMath &&
      !htmlComment.inComment &&
      updateFenceState(line, fence, {
        allowListIndent: indentState.inList,
        listContentIndent: indentState.listContentIndent,
        maxListContentIndent: indentState.maxListContentIndent,
        listIndents: indentState.listIndents,
        indentState,
      })
    ) {
      syncIndentedCodeStateAfterFence(indentState, fence);
      resetMultilineInlineState(multilineInline);
      inFootnoteDef = false;
      fnCanLazyContinue = false;
      if (!wasInFence && fence.inFence) {
        const strippedForInfo = line
          .replace(/^(?:[ \t]*>[ \t]?)+/, "")
          .replace(/^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+/, "")
          .trim();
        const infoMatch = /^(?:`{3,}|~{3,})(.*)$/.exec(strippedForInfo);
        inMermaid = Boolean(infoMatch && /^\s*mermaid(?:\s|$)/i.test(infoMatch[1] ?? ""));
      } else if (wasInFence && !fence.inFence) {
        inMermaid = false;
      }
      out.push("");
      continue;
    }
    if (fence.inFence) {
      out.push(inMermaid ? "" : line);
      continue;
    }

    if (advanceHtmlCommentBlockState(line, htmlComment, indentState)) {
      resetMultilineInlineState(multilineInline);
      inFootnoteDef = false;
      fnCanLazyContinue = false;
      out.push("");
      continue;
    }

    if (advanceDisplayMathState(line, displayMath, indentState)) {
      resetMultilineInlineState(multilineInline);
      inFootnoteDef = false;
      fnCanLazyContinue = false;
      out.push("");
      continue;
    }

    if (!trimmed) {
      resetMultilineInlineState(multilineInline);
      advanceIndentedCodeState(line, indentState);
      out.push("");
      continue;
    }

    if (!options?.keepFootnoteBodies) {
      const bqProbe = stripBlockquotePrefixes(line, 16, 0);
      const listPeel = bqProbe.rest.replace(/^ {0,3}(?:[-*+]|\d{1,9}[.)])[ \t]+/, "");
      const fnHeadMatch =
        /^ {0,3}\[\^[^\[\]\s\r\n]+\]:(?:[ \t]*(.*))?$/.exec(bqProbe.rest) ??
        /^ {0,3}\[\^[^\[\]\s\r\n]+\]:(?:[ \t]*(.*))?$/.exec(listPeel);
      if (!indentState.inIndentedCode && fnHeadMatch) {
        inFootnoteDef = true;
        fnQuoteDepth = bqProbe.depth;
        prevBlankInFn = false;
        const headBody = (fnHeadMatch[1] ?? "").trim();
        fnCanLazyContinue =
          headBody !== "" &&
          !/^ {0,3}(?:#{1,6}(?:[ \t]|$)|`{3,}[^`]*$|~{3,}|<!--|\${2,}[^$]*$|(?:-[ \t]*){3,}$|(?:\*[ \t]*){3,}$|(?:_[ \t]*){3,}$)/.test(
            headBody,
          ) &&
          !isCommonMarkHtmlBlockInterrupt(headBody);
        resetMultilineInlineState(multilineInline);
        advanceIndentedCodeState(line, indentState);
        out.push("");
        continue;
      }
    }

    if (advanceIndentedCodeState(line, indentState)) {
      resetMultilineInlineState(multilineInline);
      out.push(line);
      continue;
    }

    // Strip CommonMark reference link definitions (single- and multi-line) honoring `indentState`
    if (multilineInline.activeKind === "none" && line.includes("]:")) {
      const refDef = parseReferenceLinkDefAt(lines, i, indentState);
      if (refDef) {
        markReferenceLinkDefConsumed(indentState);
        for (let k = i; k <= refDef.endIdx; k += 1) {
          out.push("");
        }
        i = refDef.endIdx;
        continue;
      }
    }

    // CommonMark multiline inline comments/tags reset cleanly on blank lines & block interrupters
    const inlinePart = partitionLineForMultilineInline(line, multilineInline, lines, i, {
      comments: true,
      tags: true,
      math: false,
    });
    if (inlinePart.skipEntireLine) {
      out.push("");
      continue;
    }
    const proseLine = inlinePart.prose;

    // Single-pass left-to-right scan honoring CommonMark precedence across inline code spans,
    // inline HTML comments, and raw CommonMark HTML tags (stripping tag markup & attributes).
    const codeStash: string[] = [];
    let working = "";
    let ci = 0;
    while (ci < proseLine.length) {
      const ch = proseLine[ci];
      if (ch === "\\" && ci + 1 < proseLine.length) {
        working += proseLine.slice(ci, ci + 2);
        ci += 2;
        continue;
      }
      if (ch === "`") {
        let run = 1;
        while (ci + run < proseLine.length && proseLine[ci + run] === "`") run += 1;
        let j = ci + run;
        let closed = -1;
        while (j < proseLine.length) {
          if (proseLine[j] === "`") {
            let closeRun = 1;
            while (j + closeRun < proseLine.length && proseLine[j + closeRun] === "`") closeRun += 1;
            if (closeRun === run) {
              closed = j + closeRun;
              break;
            }
            j += closeRun;
            continue;
          }
          j += 1;
        }
        if (closed >= 0) {
          const token = `\uE000CODE${codeStash.length}\uE001`;
          codeStash.push(proseLine.slice(ci, closed));
          working += token;
          ci = closed;
          continue;
        }
        working += proseLine.slice(ci, ci + run);
        ci += run;
        continue;
      }
      if (ch === "<") {
        if (proseLine.startsWith("<!--", ci)) {
          if (proseLine.startsWith("<!-->", ci)) {
            working += " ";
            ci += 5;
            continue;
          }
          if (proseLine.startsWith("<!--->", ci)) {
            working += " ";
            ci += 6;
            continue;
          }
          const closeC = proseLine.indexOf("-->", ci + 4);
          if (closeC >= 0) {
            working += " ";
            ci = closeC + 3;
            continue;
          }
        }
        const rawTag = parseCommonMarkHtmlTagAt(proseLine, ci, { allowNewlines: false });
        if (rawTag) {
          working += " ";
          ci = rawTag.end;
          continue;
        }
      }
      working += ch;
      ci += 1;
    }
    const restore = (s: string) =>
      codeStash.length === 0
        ? s
        : s.replace(/\uE000CODE(\d+)\uE001/g, (_m: string, idxStr: string) => codeStash[Number(idxStr)] ?? "");

    // Strip GitHub alert markers, WikiLink targets (keep visible alias), images (alt is not a DOM text node),
    // inline link destinations (both bare & angle-bracket `<...>`), and inline math (`$$...$$` before `$...$`)
    const cleaned = working
      .replace(/^(\s*(?:>\s*)+)\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\s+|$)/i, "$1")
      .replace(/\[\[([^[\]\r\n]+)\]\](?!\()/g, (_whole: string, body: string) => {
        const pipeIdx = body.indexOf("|");
        return (pipeIdx >= 0 ? body.slice(pipeIdx + 1) : body).trim();
      })
      .replace(
        /!\[[^[\]\r\n]*\]\(\s*(?:<[^<>\r\n]*>|[^()\s]+(?:\([^()]*\)[^()\s]*)*)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g,
        " ",
      )
      .replace(
        /\[([^[\]\r\n]*)\]\(\s*(?:<[^<>\r\n]*>|[^()\s]+(?:\([^()]*\)[^()\s]*)*)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g,
        "$1",
      )
      .replace(/(?<!\\)\$\$[\s\S]*?(?<!\\)\$\$/g, " ")
      .replace(/(?<!\\)\$[^$\n]+(?<!\\)\$/g, " ");
    out.push(restore(cleaned));
  }
  return out.join("\n");
}

const UnifiedFootnotesSection = memo(function UnifiedFootnotesSection({
  footnotes,
  refDefsBlock,
  definedRefLabels,
  components,
  remarkRehypeOptions,
  urlTransform,
  fastMode,
  activeQuery,
  activeCase,
  activeRegex,
  activeWholeWord,
  searchStartIndex,
}: {
  footnotes: readonly MarkdownFootnoteEntry[];
  refDefsBlock: string;
  definedRefLabels: ReadonlySet<string>;
  components: Record<string, unknown>;
  remarkRehypeOptions: { footnoteLabel: string; footnoteBackLabel: string };
  urlTransform: (url: string, key: string, node?: HastNode) => string;
  fastMode: boolean;
  activeQuery: string;
  activeCase: boolean;
  activeRegex: boolean;
  activeWholeWord: boolean;
  searchStartIndex: number;
}) {
  const { fnMarkdown, lineMap } = useMemo(() => {
    if (footnotes.length === 0) return { fnMarkdown: "", lineMap: [] as number[] };
    // Emit each body-referenced footnote N times (matching bodyRefCount) for accurate ↩ / ↩² back-links,
    // and omit transitive-only footnotes (bodyRefCount === 0) from stubLine so they don't gain a spurious ghost ↩ link.
    const stubTokens: string[] = [];
    for (const fn of footnotes) {
      for (let c = 0; c < fn.bodyRefCount; c += 1) {
        stubTokens.push(`[^${fn.rawId}]`);
      }
    }
    const stubLine = stubTokens.join(" ");
    const outLines: string[] = [];
    const map: number[] = [];
    if (stubLine) {
      outLines.push(stubLine, "");
      map.push(0, 0);
    }
    for (let idx = 0; idx < footnotes.length; idx += 1) {
      const fn = footnotes[idx];
      const defWithWiki = fn.definitionText.includes("[[")
        ? preprocessWikiLinks(fn.definitionText, definedRefLabels, { skipFrontmatter: false })
        : fn.definitionText;
      const defLines = defWithWiki.split(/\r?\n/);
      for (let li = 0; li < defLines.length; li += 1) {
        outLines.push(defLines[li]);
        map.push(fn.startLine + li);
      }
      if (idx + 1 < footnotes.length) {
        outLines.push("");
        map.push(0);
      }
    }
    if (refDefsBlock) {
      outLines.push("");
      map.push(0);
      const refLines = refDefsBlock.split(/\r?\n/);
      for (const rl of refLines) {
        outLines.push(rl);
        map.push(0);
      }
    }
    return { fnMarkdown: outLines.join("\n"), lineMap: map };
  }, [definedRefLabels, footnotes, refDefsBlock]);

  const hasMath = useMemo(() => hasPotentialMarkdownMath(fnMarkdown), [fnMarkdown]);
  const remarkPlugins = useMemo(
    () => (hasMath ? [remarkGfm, remarkMath] : [remarkGfm]),
    [hasMath],
  );
  const rehypePlugins = useMemo(() => {
    const plugins: unknown[] = [
      rehypeKeepOnlyFootnotes,
      rehypeGithubAlerts,
      createRehypeMappedSourceLines(lineMap),
    ];
    if (hasMath) {
      plugins.push([rehypeKatex, { throwOnError: false, strict: false }]);
    }
    if (!fastMode) {
      plugins.push([
        rehypeHighlight,
        {
          detect: false,
          ignoreMissing: true,
          plainText: ["mermaid"],
          languages: CURATED_HLJS_LANGUAGES,
        },
      ]);
    }
    if (activeQuery) {
      plugins.push(
        createRehypeSearchHighlight(
          activeQuery,
          activeCase,
          activeRegex,
          activeWholeWord,
          searchStartIndex,
        ),
      );
    }
    return plugins;
  }, [activeCase, activeQuery, activeRegex, activeWholeWord, fastMode, hasMath, lineMap, searchStartIndex]);

  if (!fnMarkdown) return null;
  return (
    <div className="md-unified-footnotes">
      <ReactMarkdown
        remarkPlugins={remarkPlugins as never}
        remarkRehypeOptions={remarkRehypeOptions}
        rehypePlugins={rehypePlugins as never}
        urlTransform={urlTransform as never}
        components={components as never}
      >
        {fnMarkdown}
      </ReactMarkdown>
    </div>
  );
});

const MarkdownChunkView = memo(function MarkdownChunkView({
  chunk,
  refDefsBlock,
  definedRefLabels,
  headingSlugsByLine,
  footnoteNumberById,
  footnoteRawIdById,
  components,
  remarkRehypeOptions,
  urlTransform,
  fastMode,
  activeQuery,
  activeCase,
  activeRegex,
  activeWholeWord,
  searchStartIndex,
  onMeasure,
}: {
  chunk: MarkdownPreviewChunk;
  refDefsBlock: string;
  definedRefLabels: ReadonlySet<string>;
  headingSlugsByLine: ReadonlyMap<number, string>;
  footnoteNumberById: ReadonlyMap<string, number>;
  footnoteRawIdById: ReadonlyMap<string, string>;
  components: Record<string, unknown>;
  remarkRehypeOptions: { footnoteLabel: string; footnoteBackLabel: string };
  urlTransform: (url: string, key: string, node?: HastNode) => string;
  fastMode: boolean;
  activeQuery: string;
  activeCase: boolean;
  activeRegex: boolean;
  activeWholeWord: boolean;
  searchStartIndex: number;
  onMeasure: (chunkIndex: number, height: number) => void;
}) {
  const wrapperRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const report = () => {
      const h = el.getBoundingClientRect().height || el.offsetHeight;
      if (h > 0) onMeasure(chunk.index, h);
    };
    report();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => ro.disconnect();
  }, [chunk.index, chunk.text, onMeasure]);

  const chunkBody = useMemo(() => {
    const withWiki = chunk.hasWikiLink
      ? preprocessWikiLinks(chunk.text, definedRefLabels, { skipFrontmatter: false })
      : chunk.text;
    const trailers: string[] = [];
    if (refDefsBlock && chunk.hasBracket) {
      trailers.push(refDefsBlock);
    }
    if (chunk.referencedFootnotes.length > 0) {
      const stubs = chunk.referencedFootnotes.map((id) => {
        const rawId = footnoteRawIdById.get(id) ?? id;
        return `[^${rawId}]: .`;
      });
      trailers.push(stubs.join("\n"));
    }
    if (trailers.length === 0) return withWiki;
    if (chunk.endsInOpenBlock) {
      if (!chunk.openBlockCloser) return withWiki;
      return `${withWiki}\n${chunk.openBlockCloser}\n\n${trailers.join("\n\n")}`;
    }
    return `${withWiki}\n\n${trailers.join("\n\n")}`;
  }, [
    chunk.endsInOpenBlock,
    chunk.hasBracket,
    chunk.hasWikiLink,
    chunk.openBlockCloser,
    chunk.referencedFootnotes,
    chunk.text,
    definedRefLabels,
    footnoteRawIdById,
    refDefsBlock,
  ]);

  const remarkPlugins = useMemo(
    () => (chunk.hasPotentialMath ? [remarkGfm, remarkMath] : [remarkGfm]),
    [chunk.hasPotentialMath],
  );

  const rehypePlugins = useMemo(() => {
    const plugins: unknown[] = [
      rehypeGithubAlerts,
      createRehypeHeadingSlugs(headingSlugsByLine, chunk.lineOffset),
      createRehypeSourceLines(chunk.lineOffset),
    ];
    if (footnoteNumberById.size > 0) {
      plugins.push(createRehypeChunkFootnotes(footnoteNumberById, chunk.footnotePriorRefCounts));
    }
    if (chunk.hasPotentialMath) {
      plugins.push([rehypeKatex, { throwOnError: false, strict: false }]);
    }
    if (!fastMode && chunk.hasCodeBlock) {
      plugins.push([
        rehypeHighlight,
        {
          detect: false,
          ignoreMissing: true,
          plainText: ["mermaid"],
          languages: CURATED_HLJS_LANGUAGES,
        },
      ]);
    }
    if (activeQuery) {
      plugins.push(
        createRehypeSearchHighlight(
          activeQuery,
          activeCase,
          activeRegex,
          activeWholeWord,
          searchStartIndex,
        ),
      );
    }
    return plugins;
  }, [
    activeCase,
    activeQuery,
    activeRegex,
    activeWholeWord,
    chunk.footnotePriorRefCounts,
    chunk.hasCodeBlock,
    chunk.hasPotentialMath,
    chunk.lineOffset,
    fastMode,
    footnoteNumberById,
    headingSlugsByLine,
    searchStartIndex,
  ]);

  const fullStartLine = chunk.lineOffset + 1;
  const fullEndLine = chunk.lineOffset + (chunk.endLine - chunk.startLine + 1);

  return (
    <div
      ref={wrapperRef}
      className="md-preview-chunk"
      data-chunk-index={chunk.index}
      data-chunk-start-line={fullStartLine}
      data-chunk-end-line={fullEndLine}
    >
      <ReactMarkdown
        remarkPlugins={remarkPlugins as never}
        remarkRehypeOptions={remarkRehypeOptions}
        rehypePlugins={rehypePlugins as never}
        urlTransform={urlTransform as never}
        components={components as never}
      >
        {chunkBody}
      </ReactMarkdown>
    </div>
  );
});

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
  fastMode = false,
  scrollContainerRef,
  previewHandleRef,
  precomputedHeadings,
  precomputedRefLabels,
  t,
}: {
  value: string;
  resolvedTheme?: ResolvedTheme;
  workspaceRoot?: string;
  filePath?: string;
  onOpenLink: (href: string) => void;
  onOpenImage?: (src: string, alt?: string) => void;
  onToggleTask?: (checkboxIndex: number, sourceLine?: number) => void;
  searchHighlight?: MarkdownSearchHighlight;
  onPreviewMatchCount?: (count: number) => void;
  fastMode?: boolean;
  scrollContainerRef?: RefObject<HTMLElement>;
  previewHandleRef?: MutableRefObject<MarkdownPreviewHandle | null>;
  precomputedHeadings?: readonly MarkdownHeadingItem[];
  precomputedRefLabels?: ReadonlySet<string>;
  t: Translator;
}) {
  const articleRef = useRef<HTMLElement>(null);
  const onOpenImageRef = useRef(onOpenImage);
  onOpenImageRef.current = onOpenImage;
  const onToggleTaskRef = useRef(onToggleTask);
  onToggleTaskRef.current = onToggleTask;
  const hasTaskToggle = Boolean(onToggleTask);
  const parsedFrontmatter = useMemo(() => extractFrontmatter(value), [value]);
  const rawBody = parsedFrontmatter ? parsedFrontmatter.body : value;
  const frontmatterLineOffset = useMemo(
    () => (parsedFrontmatter ? findFrontmatterEndLine(value.replace(/\r\n/g, "\n").split("\n")) : 0),
    [parsedFrontmatter, value],
  );

  const shouldChunk = useMemo(() => shouldUseChunkedMarkdownPreview(rawBody), [rawBody]);
  const partition = useMemo(
    () =>
      shouldChunk
        ? partitionMarkdownForPreview(
            rawBody,
            frontmatterLineOffset,
            precomputedHeadings,
            precomputedRefLabels,
          )
        : null,
    [shouldChunk, rawBody, frontmatterLineOffset, precomputedHeadings, precomputedRefLabels],
  );
  const isChunkedActive = Boolean(partition && partition.chunks.length > 1);
  const chunks = partition?.chunks ?? [];

  const markdownBody = useMemo(
    () =>
      isChunkedActive
        ? ""
        : preprocessWikiLinks(rawBody, precomputedRefLabels, { skipFrontmatter: false }),
    [isChunkedActive, precomputedRefLabels, rawBody],
  );
  const nonChunkHasMath = useMemo(
    () => (isChunkedActive ? false : hasPotentialMarkdownMath(markdownBody)),
    [isChunkedActive, markdownBody],
  );

  // Align non-chunked DOM heading IDs with extractMarkdownHeadingsCore / Outline / TOC slugs
  const nonChunkHeadingSlugsByLine = useMemo(() => {
    if (isChunkedActive) return undefined;
    const list =
      precomputedHeadings ??
      extractMarkdownHeadingsCore(rawBody, precomputedRefLabels, { skipFrontmatter: false });
    const map = new Map<number, string>();
    for (const h of list) {
      const fullLine = precomputedHeadings ? h.line : h.line + frontmatterLineOffset;
      if (!map.has(fullLine)) map.set(fullLine, h.slug);
    }
    return map;
  }, [frontmatterLineOffset, isChunkedActive, precomputedHeadings, precomputedRefLabels, rawBody]);

  const footnoteRawIdById = useMemo(() => {
    const map = new Map<string, string>();
    if (partition) {
      for (const fn of partition.footnotes) map.set(fn.id, fn.rawId);
    }
    return map;
  }, [partition]);

  // Windowed virtualized chunk state (used only when isChunkedActive)
  const measuredHeightsRef = useRef<Map<number, number>>(new Map());
  const prevChunksRef = useRef<readonly MarkdownPreviewChunk[]>([]);
  const prevChunkFileRef = useRef<string | undefined>(filePath);
  const lastLayoutMetricsRef = useRef<{ width: number; fontSize: string }>({
    width: 0,
    fontSize: "",
  });
  const visibleFirstChunkRef = useRef<number>(0);
  const programmaticJumpUntilRef = useRef<number>(0);
  const pendingJumpRef = useRef<{
    line: number;
    slug: string;
    rawSlug?: string;
    chunkIdx: number;
  } | null>(null);
  const [jumpNonce, setJumpNonce] = useState(0);
  const [forceRenderAll, setForceRenderAll] = useState(false);
  const [windowRange, setWindowRange] = useState<{ start: number; end: number }>({
    start: 0,
    end: CHUNK_OVERSCAN_AFTER + 2,
  });

  const getScrollContainer = useCallback((): HTMLElement | null => {
    if (scrollContainerRef?.current) return scrollContainerRef.current;
    const article = articleRef.current;
    if (!article) return null;
    const known = article.closest<HTMLElement>(".markdown-preview-scroll, .compare-pane-scroll");
    if (known) return known;
    let cur = article.parentElement;
    while (cur) {
      const style = window.getComputedStyle(cur);
      if (style.overflowY === "auto" || style.overflowY === "scroll") return cur;
      cur = cur.parentElement;
    }
    return null;
  }, [scrollContainerRef]);

  // StrictMode-safe height reconciliation & full state reset on filePath change
  useLayoutEffect(() => {
    if (!isChunkedActive) {
      measuredHeightsRef.current.clear();
      prevChunksRef.current = [];
      prevChunkFileRef.current = filePath;
      pendingJumpRef.current = null;
      return;
    }
    if (prevChunkFileRef.current !== filePath) {
      measuredHeightsRef.current.clear();
      prevChunkFileRef.current = filePath;
      visibleFirstChunkRef.current = 0;
      pendingJumpRef.current = null;
      lastScrollNavKeyRef.current = "";
      const scroller = getScrollContainer();
      if (scroller) scroller.scrollTop = 0;
      setWindowRange({
        start: 0,
        end: Math.min(chunks.length - 1, CHUNK_OVERSCAN_AFTER + 2),
      });
    } else if (prevChunksRef.current.length > 0) {
      const nextMap = new Map<number, number>();
      const prev = prevChunksRef.current;
      const limit = Math.min(prev.length, chunks.length);
      for (let i = 0; i < limit; i += 1) {
        if (prev[i].text === chunks[i].text) {
          const h = measuredHeightsRef.current.get(i);
          if (h !== undefined) nextMap.set(i, h);
        }
      }
      measuredHeightsRef.current = nextMap;
    }
    prevChunksRef.current = chunks;
  }, [chunks, filePath, getScrollContainer, isChunkedActive]);

  // Invalidate stale offscreen measured heights when article width or --content-zoom fontSize changes
  useEffect(() => {
    if (!isChunkedActive) return;
    const article = articleRef.current;
    if (!article) return;
    const checkMetrics = () => {
      const width = Math.round(article.getBoundingClientRect().width);
      const fontSize = window.getComputedStyle(article).fontSize;
      const prev = lastLayoutMetricsRef.current;
      if (prev.width > 0 && (Math.abs(prev.width - width) > 4 || prev.fontSize !== fontSize)) {
        measuredHeightsRef.current.clear();
      }
      lastLayoutMetricsRef.current = { width, fontSize };
    };
    checkMetrics();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(checkMetrics);
    ro.observe(article);
    return () => ro.disconnect();
  }, [isChunkedActive]);

  // Automatically mount all chunks for native print / PDF export, and support programmatic full-render export
  useEffect(() => {
    if (!isChunkedActive) {
      setForceRenderAll(false);
      return;
    }
    const handleBeforePrint = () => {
      try {
        flushSync(() => setForceRenderAll(true));
      } catch {
        setForceRenderAll(true);
      }
    };
    const handleAfterPrint = () => {
      setForceRenderAll(false);
    };
    const handlePrepareExport = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        resolve?: (payload: { article: HTMLElement; restore: () => void }) => void;
        registerRestore?: (fn: () => void) => void;
      }>).detail;
      const article = articleRef.current;
      if (!detail?.resolve || !article || !article.closest(".markdown-preview-scroll")) return;
      ev.preventDefault();
      const restore = () => setForceRenderAll(false);
      detail.registerRestore?.(restore);
      try {
        flushSync(() => setForceRenderAll(true));
      } catch {
        setForceRenderAll(true);
      }
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          const currentArticle = articleRef.current;
          if (!currentArticle) {
            setForceRenderAll(false);
            return;
          }
          detail.resolve!({
            article: currentArticle,
            restore,
          });
        });
      });
    };
    window.addEventListener("beforeprint", handleBeforePrint);
    window.addEventListener("afterprint", handleAfterPrint);
    window.addEventListener("folio:prepare-md-export", handlePrepareExport);
    return () => {
      window.removeEventListener("beforeprint", handleBeforePrint);
      window.removeEventListener("afterprint", handleAfterPrint);
      window.removeEventListener("folio:prepare-md-export", handlePrepareExport);
    };
  }, [isChunkedActive]);

  const chunksRef = useRef(chunks);
  chunksRef.current = chunks;
  const frontmatterLineOffsetRef = useRef(frontmatterLineOffset);
  frontmatterLineOffsetRef.current = frontmatterLineOffset;

  const getChunkHeight = useCallback((idx: number): number => {
    const ch = chunksRef.current[idx];
    if (!ch) return 0;
    return measuredHeightsRef.current.get(idx) ?? ch.estimatedHeight;
  }, []);

  const computeChunkTops = useCallback((): number[] => {
    const list = chunksRef.current;
    const tops = new Array<number>(list.length);
    let acc = 0;
    for (let i = 0; i < list.length; i += 1) {
      tops[i] = acc;
      acc += measuredHeightsRef.current.get(i) ?? list[i].estimatedHeight;
    }
    return tops;
  }, []);

  const getArticleHeaderOffset = useCallback((scroller: HTMLElement | null): number => {
    const article = articleRef.current;
    if (!article) return 0;
    const firstChunkEl = article.querySelector<HTMLElement>("[data-chunk-index]");
    if (firstChunkEl && scroller) {
      const firstIdx = Number.parseInt(firstChunkEl.dataset.chunkIndex ?? "0", 10);
      if (firstIdx === 0) {
        const sRect = scroller.getBoundingClientRect();
        const fRect = firstChunkEl.getBoundingClientRect();
        return Math.max(0, fRect.top - sRect.top + scroller.scrollTop);
      }
    }
    const fmEl = article.querySelector<HTMLElement>(".frontmatter-card");
    const padTop = Number.parseFloat(window.getComputedStyle(article).paddingTop) || 38;
    return padTop + (fmEl ? fmEl.offsetHeight + 18 : 0);
  }, []);

  const handleChunkMeasure = useCallback(
    (chunkIndex: number, actualHeight: number) => {
      const list = chunksRef.current;
      const ch = list[chunkIndex];
      if (!ch) return;
      const prevHeight = measuredHeightsRef.current.get(chunkIndex) ?? ch.estimatedHeight;
      if (Math.abs(actualHeight - prevHeight) < 1) return;
      measuredHeightsRef.current.set(chunkIndex, actualHeight);

      // Compensate scrollTop when an offscreen chunk strictly above the viewport changes height
      if (
        chunkIndex < visibleFirstChunkRef.current &&
        Date.now() > programmaticJumpUntilRef.current
      ) {
        const scroller = getScrollContainer();
        if (scroller && scroller.scrollTop > 0) {
          scroller.scrollTop += actualHeight - prevHeight;
        }
      }
    },
    [getScrollContainer],
  );

  // Keep visible window synchronized with scroll container
  useEffect(() => {
    if (!isChunkedActive) return;
    const scroller = getScrollContainer();
    const total = chunks.length;

    const syncWindow = () => {
      const list = chunksRef.current;
      if (list.length === 0) return;
      const tops = computeChunkTops();
      const scrollTop = scroller ? scroller.scrollTop : 0;
      const viewportH = scroller && scroller.clientHeight > 0 ? scroller.clientHeight : 900;
      const headerOffset = getArticleHeaderOffset(scroller);
      const relTop = Math.max(0, scrollTop - headerOffset);
      const firstVis = findChunkIndexAtOffset(tops, relTop);
      const lastVis = findChunkIndexAtOffset(tops, relTop + viewportH);
      visibleFirstChunkRef.current = firstVis;
      const nextStart = Math.max(0, firstVis - CHUNK_OVERSCAN_BEFORE);
      const nextEnd = Math.min(list.length - 1, lastVis + CHUNK_OVERSCAN_AFTER);
      setWindowRange((prev) =>
        prev.start === nextStart && prev.end === nextEnd ? prev : { start: nextStart, end: nextEnd },
      );
    };

    syncWindow();
    if (!scroller) {
      setWindowRange({
        start: 0,
        end: Math.min(total - 1, CHUNK_OVERSCAN_AFTER + 2),
      });
      return;
    }

    let rafId = 0;
    const scheduleSync = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        syncWindow();
      });
    };

    scroller.addEventListener("scroll", scheduleSync, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(scheduleSync);
      ro.observe(scroller);
    }
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      scroller.removeEventListener("scroll", scheduleSync);
      ro?.disconnect();
    };
  }, [chunks.length, computeChunkTops, filePath, getArticleHeaderOffset, getScrollContainer, isChunkedActive]);

  const scrollToHeadingInChunks = useCallback(
    (line: number, slug: string, rawSlug?: string) => {
      const list = chunksRef.current;
      if (list.length === 0) return;
      const chunkIdx = findChunkIndexForSourceLine(list, line, frontmatterLineOffsetRef.current);
      if (chunkIdx < 0) return;
      programmaticJumpUntilRef.current = Date.now() + 650;
      const scroller = getScrollContainer();
      const tops = computeChunkTops();
      const headerOffset = getArticleHeaderOffset(scroller);
      if (scroller) {
        scroller.scrollTop = Math.max(0, headerOffset + (tops[chunkIdx] ?? 0));
      }
      visibleFirstChunkRef.current = chunkIdx;
      pendingJumpRef.current = { line, slug, rawSlug, chunkIdx };
      const nextStart = Math.max(0, chunkIdx - CHUNK_OVERSCAN_BEFORE);
      const nextEnd = Math.min(list.length - 1, chunkIdx + CHUNK_OVERSCAN_AFTER);
      setWindowRange({ start: nextStart, end: nextEnd });
      setJumpNonce((n) => n + 1);
    },
    [computeChunkTops, getArticleHeaderOffset, getScrollContainer],
  );

  // Fulfill pending jump right after the target chunk mounts
  useEffect(() => {
    const pending = pendingJumpRef.current;
    if (!pending || !isChunkedActive) return;
    const article = articleRef.current;
    if (!article) return;
    const chunkEl = article.querySelector<HTMLElement>(
      `.md-preview-chunk[data-chunk-index="${pending.chunkIdx}"]`,
    );
    if (!chunkEl) return;

    const byId =
      pending.slug || pending.rawSlug
        ? Array.from(chunkEl.querySelectorAll<HTMLElement>("[id]")).find(
            (el) => el.id === pending.slug || (pending.rawSlug ? el.id === pending.rawSlug : false),
          )
        : null;
    const byLine =
      !byId
        ? chunkEl.querySelector<HTMLElement>(
            `h1[data-source-line="${pending.line}"], h2[data-source-line="${pending.line}"], h3[data-source-line="${pending.line}"], h4[data-source-line="${pending.line}"], h5[data-source-line="${pending.line}"], h6[data-source-line="${pending.line}"], [data-source-line="${pending.line}"]`,
          )
        : null;
    const target = byId ?? byLine ?? chunkEl;
    pendingJumpRef.current = null;
    if (typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ behavior: "auto", block: "start" });
    }
    // Re-enable upward scroll compensation shortly after landing so async images/Mermaid above keep heading steady
    programmaticJumpUntilRef.current = Date.now() + 60;
  }, [isChunkedActive, jumpNonce, windowRange]);

  // Handle cross-document / same-document WikiLink heading jumps (`[[#Heading]]`, `[[Doc#Heading]]`)
  useEffect(() => {
    const onScrollMdHeading = (ev: Event) => {
      const detail = (ev as CustomEvent<{ heading?: string; filePath?: string }>).detail;
      const headingQuery = detail?.heading?.trim();
      if (detail?.filePath && filePath && !samePath(detail.filePath, filePath)) {
        return;
      }
      const article = articleRef.current;
      if (
        !headingQuery ||
        !article ||
        !article.closest(".markdown-preview-scroll, .compare-pane-scroll")
      ) {
        return;
      }
      const targetSlug = slugifyHeading(headingQuery);
      const plainSlug = slugifyPlainText(headingQuery);
      const lowerQuery = headingQuery.toLowerCase();

      const mountedHeadings = Array.from(
        article.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6"),
      );
      const mountedMatch = mountedHeadings.find(
        (el) =>
          el.id === targetSlug ||
          el.id === plainSlug ||
          el.id === headingQuery ||
          el.id === lowerQuery ||
          slugifyPlainText(el.textContent ?? "") === targetSlug ||
          slugifyPlainText(el.textContent ?? "") === plainSlug ||
          (el.textContent ?? "").trim().toLowerCase() === lowerQuery,
      );
      if (mountedMatch && typeof mountedMatch.scrollIntoView === "function") {
        mountedMatch.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      if (isChunkedActive && partition) {
        for (const [line, slug] of partition.headingSlugsByLine.entries()) {
          if (
            slug === targetSlug ||
            slug === plainSlug ||
            slug === headingQuery ||
            slug === lowerQuery
          ) {
            scrollToHeadingInChunks(line, slug);
            return;
          }
        }
      }
    };
    window.addEventListener("folio:scroll-md-heading", onScrollMdHeading);
    return () => window.removeEventListener("folio:scroll-md-heading", onScrollMdHeading);
  }, [filePath, isChunkedActive, partition, scrollToHeadingInChunks]);

  // Expose imperative handle to MarkdownEditor for O(log N) scroll spy, sync scroll & jumping
  useLayoutEffect(() => {
    if (!previewHandleRef) return;
    previewHandleRef.current = {
      isChunked: () => isChunkedActive,
      scrollToHeading: scrollToHeadingInChunks,
      getScrollAnchors: () => {
        if (!isChunkedActive) return [];
        const scroller = getScrollContainer();
        const article = articleRef.current;
        const list = chunksRef.current;
        if (!scroller || !article || list.length === 0) return [];
        const tops = computeChunkTops();
        const headerOffset = getArticleHeaderOffset(scroller);
        const sRect = scroller.getBoundingClientRect();
        const anchors: ScrollLineAnchor[] = [];

        const mountedMap = new Map<number, HTMLElement>();
        article.querySelectorAll<HTMLElement>(".md-preview-chunk[data-chunk-index]").forEach((el) => {
          const idx = Number.parseInt(el.dataset.chunkIndex ?? "-1", 10);
          if (idx >= 0) mountedMap.set(idx, el);
        });

        for (let i = 0; i < list.length; i += 1) {
          const ch = list[i];
          const mountedEl = mountedMap.get(i);
          if (mountedEl) {
            const nodes = mountedEl.querySelectorAll<HTMLElement>("[data-source-line]");
            let addedFromMounted = false;
            for (const node of nodes) {
              const ln = Number.parseInt(node.dataset.sourceLine ?? "", 10);
              if (!Number.isFinite(ln) || ln < 1) continue;
              const top = Math.max(0, node.getBoundingClientRect().top - sRect.top + scroller.scrollTop);
              if (anchors.length === 0 || ln > anchors[anchors.length - 1].line) {
                anchors.push({ line: ln, top });
                addedFromMounted = true;
              }
            }
            if (addedFromMounted) continue;
          }
          const line = ch.lineOffset + 1;
          const top = Math.max(0, headerOffset + (tops[i] ?? 0));
          if (anchors.length === 0 || line > anchors[anchors.length - 1].line) {
            anchors.push({ line, top });
          }
        }
        return anchors;
      },
      getVisibleSourceLine: (threshold = 72) => {
        if (!isChunkedActive) return null;
        const scroller = getScrollContainer();
        const article = articleRef.current;
        const list = chunksRef.current;
        if (!scroller || !article || list.length === 0) return null;
        const tops = computeChunkTops();
        const headerOffset = getArticleHeaderOffset(scroller);
        const relThresholdY = Math.max(0, scroller.scrollTop + threshold - headerOffset);
        const chunkIdx = findChunkIndexAtOffset(tops, relThresholdY);
        const scrollerTop = scroller.getBoundingClientRect().top;

        let bestLine: number | null = null;
        const scanStart = Math.max(0, chunkIdx - 1);
        const scanEnd = Math.min(list.length - 1, chunkIdx + 1);
        for (let c = scanStart; c <= scanEnd; c += 1) {
          const chunkEl = article.querySelector<HTMLElement>(
            `.md-preview-chunk[data-chunk-index="${c}"]`,
          );
          if (!chunkEl) continue;
          const nodes = chunkEl.querySelectorAll<HTMLElement>("[data-source-line]");
          for (const node of nodes) {
            const relTop = node.getBoundingClientRect().top - scrollerTop;
            if (relTop <= threshold) {
              const ln = Number.parseInt(node.dataset.sourceLine ?? "", 10);
              if (Number.isFinite(ln) && ln >= 1) bestLine = ln;
            } else {
              break;
            }
          }
        }
        if (bestLine !== null) return bestLine;

        const ch = list[chunkIdx];
        if (!ch) return 1;
        const h = Math.max(1, getChunkHeight(chunkIdx));
        const frac = Math.max(0, Math.min(1, (relThresholdY - (tops[chunkIdx] ?? 0)) / h));
        const span = Math.max(0, ch.endLine - ch.startLine);
        return Math.round(ch.lineOffset + 1 + frac * span);
      },
    };
    return () => {
      if (previewHandleRef.current) previewHandleRef.current = null;
    };
  }, [
    computeChunkTops,
    getArticleHeaderOffset,
    getChunkHeight,
    getScrollContainer,
    isChunkedActive,
    previewHandleRef,
    scrollToHeadingInChunks,
  ]);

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
      const targetSlug = slugifyHeading(decoded);
      const headings = Array.from(
        articleRef.current?.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6") ?? [],
      );
      const targetHeading = headings.find(
        (el) =>
          el.id === decoded ||
          el.id === targetSlug ||
          slugifyPlainText(el.textContent ?? "") === targetSlug ||
          (el.textContent ?? "").trim().toLowerCase() === decoded.trim().toLowerCase(),
      );
      if (targetHeading && typeof targetHeading.scrollIntoView === "function") {
        targetHeading.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      // In chunked mode, resolve anchors pointing to offscreen headings or footnote back-references
      if (isChunkedActive && partition) {
        const rawFnPrefix = /^(?:user-content-)?fnref-(.+)$/i.exec(rawAnchor);
        const decFnPrefix = /^(?:user-content-)?fnref-(.+)$/i.exec(decoded);
        if (decFnPrefix || rawFnPrefix) {
          const candidates: Array<{ id: string; occIdx: number }> = [];
          for (const tail of [rawFnPrefix?.[1], decFnPrefix?.[1]]) {
            if (!tail) continue;
            // Exact ID first (preserves `[^note-1]` / `[^ref-2]`) before trying `-<occ>` suffix
            candidates.push({ id: tail.toLowerCase(), occIdx: 0 });
            const occMatch = /^(.+)-(\d+)$/.exec(tail);
            if (occMatch) {
              const occNum = Number.parseInt(occMatch[2], 10);
              if (occNum >= 2) {
                candidates.push({ id: occMatch[1].toLowerCase(), occIdx: occNum - 1 });
              }
            }
          }
          for (const cand of candidates) {
            const refLines = partition.footnoteRefLinesById.get(cand.id);
            const refLine =
              refLines && refLines.length > 0
                ? (refLines[Math.min(cand.occIdx, refLines.length - 1)] ?? refLines[0])
                : partition.footnoteFirstRefLineById.get(cand.id);
            if (refLine !== undefined) {
              scrollToHeadingInChunks(refLine, decoded, rawAnchor);
              return;
            }
          }
        }
        for (const [line, slug] of partition.headingSlugsByLine.entries()) {
          if (slug === decoded || slug === rawAnchor || slug === targetSlug) {
            scrollToHeadingInChunks(line, slug, rawAnchor);
            return;
          }
        }
      }
      return;
    }

    event.preventDefault();
    onOpenLink(href);
  };

  const stableOpenImage = useCallback((src: string, alt?: string) => {
    onOpenImageRef.current?.(src, alt);
  }, []);

  const stableUrlTransform = useCallback((url: string, key: string, node?: HastNode) => {
    if (key === "href" && url.startsWith(WIKILINK_PROTOCOL)) return url;
    const trimmed = url.trim();
    if (
      (key === "href" || key === "src") &&
      (/^file:\/\//i.test(trimmed) || /^[A-Za-z]:[\\/]/.test(trimmed))
    ) {
      return trimmed;
    }
    if (
      key === "src" &&
      node?.tagName === "img" &&
      /^data:image\/(?:png|jpe?g|gif|webp|bmp|avif|x-icon|vnd\.microsoft\.icon);base64,/i.test(
        trimmed,
      )
    ) {
      return trimmed;
    }
    return defaultUrlTransform(url);
  }, []);

  const components = useMemo(
    () => ({
      blockquote: ({
        children,
        ...props
      }: {
        children?: ReactNode;
        "data-alert"?: GithubAlertKind;
        "data-source-line"?: number | string;
      }) => {
        const alertKind = props["data-alert"];
        const sourceLine = props["data-source-line"];
        if (alertKind && alertKind in GITHUB_ALERT_META) {
          const { label, Icon } = GITHUB_ALERT_META[alertKind];
          return (
            <div
              className={`md-alert is-${alertKind}`}
              data-alert-type={alertKind}
              data-source-line={sourceLine}
              role="note"
            >
              <div className="md-alert-title">
                <Icon size={15} strokeWidth={2.1} aria-hidden="true" />
                <span>{t(label)}</span>
              </div>
              <div className="md-alert-body">{children}</div>
            </div>
          );
        }
        return <blockquote data-source-line={sourceLine}>{children}</blockquote>;
      },
      a: ({
        href,
        children,
        node: _node,
        ...props
      }: {
        href?: string;
        children?: ReactNode;
        node?: unknown;
      }) => {
        const isWiki = Boolean(href?.startsWith(WIKILINK_PROTOCOL));
        return (
          <a href={href} className={isWiki ? "md-wikilink" : undefined} {...props}>
            {children}
          </a>
        );
      },
      pre: ({
        children,
        ...props
      }: {
        children?: ReactNode;
        "data-source-line"?: number | string;
      }) => (
        <CodeBlockCard
          resolvedTheme={resolvedTheme}
          sourceLine={props["data-source-line"]}
          t={t}
        >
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
          onOpenImage={stableOpenImage}
          t={t}
        />
      ),
      input: ({
        type,
        checked,
        disabled,
        node: _node,
        ...rest
      }: {
        type?: string;
        checked?: boolean;
        disabled?: boolean;
        className?: string;
        node?: unknown;
      }) => {
        if (type === "checkbox" && hasTaskToggle) {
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
                const liEl = event.currentTarget.closest<HTMLElement>("li[data-source-line]");
                const parsedLine = liEl
                  ? Number.parseInt(liEl.dataset.sourceLine ?? "", 10)
                  : NaN;
                const sourceLine = Number.isFinite(parsedLine) && parsedLine >= 1 ? parsedLine : undefined;
                if (isChunkedActive) {
                  onToggleTaskRef.current?.(-1, sourceLine);
                  return;
                }
                const boxes = Array.from(
                  container.querySelectorAll<HTMLInputElement>('input.md-task-checkbox'),
                );
                const idx = boxes.indexOf(event.currentTarget);
                if (idx >= 0) {
                  onToggleTaskRef.current?.(idx, sourceLine);
                }
              }}
            />
          );
        }
        return <input {...rest} type={type} checked={checked} disabled={disabled} readOnly />;
      },
    }),
    [filePath, hasTaskToggle, isChunkedActive, resolvedTheme, stableOpenImage, t, workspaceRoot],
  );

  const activeQuery = searchHighlight && searchHighlight.query.length > 0 ? searchHighlight.query : "";
  const activeCase = Boolean(searchHighlight?.caseSensitive);
  const activeRegex = Boolean(searchHighlight?.regex);
  const activeWholeWord = Boolean(searchHighlight?.wholeWord);

  // Full-document chunked search index (CRLF-normalized & stripped of non-visible Markdown syntax,
  // including `<UnifiedFootnotesSection>` matches appended after all body chunks)
  const chunkSearchPlan = useMemo(() => {
    if (!isChunkedActive || !activeQuery) return null;
    const counts = new Array<number>(chunks.length);
    const offsets = new Array<number>(chunks.length);
    let total = 0;
    for (let i = 0; i < chunks.length; i += 1) {
      offsets[i] = total;
      const probeText = normalizeChunkTextForPreviewSearch(chunks[i].text);
      const segs = splitHighlightSegments(probeText, activeQuery, {
        caseSensitive: activeCase,
        regex: activeRegex,
        wholeWord: activeWholeWord,
      });
      let count = 0;
      for (const s of segs) {
        if (s.match) count += 1;
      }
      counts[i] = count;
      total += count;
    }
    const footnotesOffset = total;
    let footnotesCount = 0;
    if (partition && partition.footnotes.length > 0) {
      const fnProbeText = partition.footnotes
        .map((fn) =>
          normalizeChunkTextForPreviewSearch(
            stripFootnoteDefinitionIndentForSearch(fn.definitionText),
            { keepFootnoteBodies: true },
          ),
        )
        .join("\n");
      const fnSegs = splitHighlightSegments(fnProbeText, activeQuery, {
        caseSensitive: activeCase,
        regex: activeRegex,
        wholeWord: activeWholeWord,
      });
      for (const s of fnSegs) {
        if (s.match) footnotesCount += 1;
      }
      total += footnotesCount;
    }
    return { counts, offsets, footnotesOffset, footnotesCount, total };
  }, [activeCase, activeQuery, activeRegex, activeWholeWord, chunks, isChunkedActive, partition]);

  const remarkPlugins = useMemo(
    () => (nonChunkHasMath ? [remarkGfm, remarkMath] : [remarkGfm]),
    [nonChunkHasMath],
  );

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
      createRehypeHeadingSlugs(nonChunkHeadingSlugsByLine, frontmatterLineOffset),
      createRehypeSourceLines(frontmatterLineOffset),
    ];
    if (nonChunkHasMath) {
      plugins.push([rehypeKatex, { throwOnError: false, strict: false }]);
    }
    if (!fastMode) {
      plugins.push([
        rehypeHighlight,
        {
          detect: false,
          ignoreMissing: true,
          plainText: ["mermaid"],
          languages: CURATED_HLJS_LANGUAGES,
        },
      ]);
    }
    if (activeQuery) {
      plugins.push(
        createRehypeSearchHighlight(activeQuery, activeCase, activeRegex, activeWholeWord),
      );
    }
    return plugins;
  }, [
    activeCase,
    activeQuery,
    activeRegex,
    activeWholeWord,
    fastMode,
    frontmatterLineOffset,
    nonChunkHasMath,
    nonChunkHeadingSlugsByLine,
  ]);

  const lastScrollNavKeyRef = useRef<string>("");

  useEffect(() => {
    const root = articleRef.current;
    if (!root) return;

    if (isChunkedActive) {
      if (!activeQuery || !chunkSearchPlan) {
        onPreviewMatchCount?.(0);
        lastScrollNavKeyRef.current = "";
        return;
      }
      onPreviewMatchCount?.(chunkSearchPlan.total);
      if (chunkSearchPlan.total <= 0) {
        root.querySelectorAll<HTMLElement>("mark.md-search-mark.is-active").forEach((m) => {
          m.classList.remove("is-active");
        });
        return;
      }
      const globalIdx = Math.max(
        0,
        Math.min(searchHighlight?.activeIndex ?? 0, chunkSearchPlan.total - 1),
      );
      const navKey = `${activeQuery}\0${activeCase ? 1 : 0}\0${activeRegex ? 1 : 0}\0${activeWholeWord ? 1 : 0}\0${globalIdx}\0${searchHighlight?.focusNonce ?? 0}`;
      const shouldScroll = navKey !== lastScrollNavKeyRef.current;

      // Matches inside the global UnifiedFootnotesSection (always mounted at bottom of article)
      if (chunkSearchPlan.footnotesCount > 0 && globalIdx >= chunkSearchPlan.footnotesOffset) {
        root.querySelectorAll<HTMLElement>("mark.md-search-mark.is-active").forEach((m) => {
          m.classList.remove("is-active");
        });
        const fnContainer = root.querySelector<HTMLElement>(".md-unified-footnotes");
        if (fnContainer) {
          const fnMarks = fnContainer.querySelectorAll<HTMLElement>("mark.md-search-mark");
          const localIdx =
            fnMarks.length > 0
              ? Math.max(0, Math.min(globalIdx - chunkSearchPlan.footnotesOffset, fnMarks.length - 1))
              : -1;
          const target = localIdx >= 0 ? fnMarks[localIdx] : fnContainer;
          if (localIdx >= 0) target.classList.add("is-active");
          if (shouldScroll) {
            lastScrollNavKeyRef.current = navKey;
            if (typeof target.scrollIntoView === "function") {
              target.scrollIntoView({ behavior: "auto", block: "center" });
            }
          }
        }
        return;
      }

      // Locate owning chunk via binary search over prefix offsets
      let lo = 0;
      let hi = chunkSearchPlan.offsets.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (chunkSearchPlan.offsets[mid] <= globalIdx) lo = mid;
        else hi = mid - 1;
      }
      // Advance if empty chunks share the same offset
      let targetChunkIdx = lo;
      while (
        targetChunkIdx < chunkSearchPlan.counts.length - 1 &&
        chunkSearchPlan.counts[targetChunkIdx] === 0
      ) {
        targetChunkIdx += 1;
      }

      const chunkEl = root.querySelector<HTMLElement>(
        `.md-preview-chunk[data-chunk-index="${targetChunkIdx}"]`,
      );
      if (!chunkEl) {
        if (shouldScroll) {
          programmaticJumpUntilRef.current = Date.now() + 650;
          const scroller = getScrollContainer();
          const tops = computeChunkTops();
          const headerOffset = getArticleHeaderOffset(scroller);
          if (scroller) {
            scroller.scrollTop = Math.max(0, headerOffset + (tops[targetChunkIdx] ?? 0));
          }
          visibleFirstChunkRef.current = targetChunkIdx;
          setWindowRange({
            start: Math.max(0, targetChunkIdx - CHUNK_OVERSCAN_BEFORE),
            end: Math.min(chunks.length - 1, targetChunkIdx + CHUNK_OVERSCAN_AFTER),
          });
        }
        return;
      }

      root.querySelectorAll<HTMLElement>("mark.md-search-mark.is-active").forEach((m) => {
        m.classList.remove("is-active");
      });
      const chunkMarks = chunkEl.querySelectorAll<HTMLElement>("mark.md-search-mark");
      const localIdx =
        chunkMarks.length > 0
          ? Math.max(
              0,
              Math.min(globalIdx - chunkSearchPlan.offsets[targetChunkIdx], chunkMarks.length - 1),
            )
          : -1;
      if (localIdx >= 0) {
        const target = chunkMarks[localIdx];
        target.classList.add("is-active");
        if (shouldScroll) {
          lastScrollNavKeyRef.current = navKey;
          if (typeof target.scrollIntoView === "function") {
            target.scrollIntoView({ behavior: "auto", block: "center" });
          }
        }
      } else if (shouldScroll) {
        lastScrollNavKeyRef.current = navKey;
        if (typeof chunkEl.scrollIntoView === "function") {
          chunkEl.scrollIntoView({ behavior: "auto", block: "center" });
        }
      }
      return;
    }

    const marks = root.querySelectorAll<HTMLElement>("mark.md-search-mark");
    onPreviewMatchCount?.(marks.length);

    const targetIndex =
      marks.length > 0
        ? Math.max(0, Math.min(searchHighlight?.activeIndex ?? 0, marks.length - 1))
        : -1;

    marks.forEach((mark, idx) => {
      mark.classList.toggle("is-active", idx === targetIndex);
    });

    const navKey = activeQuery
      ? `${activeQuery}\0${activeCase ? 1 : 0}\0${activeRegex ? 1 : 0}\0${activeWholeWord ? 1 : 0}\0${searchHighlight?.activeIndex ?? 0}\0${searchHighlight?.focusNonce ?? 0}`
      : "";
    const shouldScroll = Boolean(navKey) && navKey !== lastScrollNavKeyRef.current;
    lastScrollNavKeyRef.current = navKey;

    if (shouldScroll && targetIndex >= 0) {
      const target = marks[targetIndex];
      if (target && typeof target.scrollIntoView === "function") {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
  }, [
    activeCase,
    activeQuery,
    activeRegex,
    activeWholeWord,
    chunkSearchPlan,
    chunks.length,
    computeChunkTops,
    fastMode,
    getArticleHeaderOffset,
    getScrollContainer,
    isChunkedActive,
    onPreviewMatchCount,
    searchHighlight?.activeIndex,
    searchHighlight?.focusNonce,
    value,
    windowRange,
  ]);

  const effectiveStart = Math.max(0, Math.min(windowRange.start, Math.max(0, chunks.length - 1)));
  const effectiveEnd = Math.max(effectiveStart, Math.min(windowRange.end, Math.max(0, chunks.length - 1)));

  return (
    <article
      ref={articleRef}
      className={`markdown-article${isChunkedActive ? " is-chunked" : ""}`}
      onClick={handleArticleClick}
    >
      {parsedFrontmatter && (
        <FrontmatterCard entries={parsedFrontmatter.entries} t={t} />
      )}
      {isChunkedActive && partition ? (
        <>
          {chunks.map((chunk) => {
            const isMounted =
              forceRenderAll || (chunk.index >= effectiveStart && chunk.index <= effectiveEnd);
            if (!isMounted) {
              const h = measuredHeightsRef.current.get(chunk.index) ?? chunk.estimatedHeight;
              return (
                <div
                  key={chunk.index}
                  className="md-chunk-placeholder"
                  data-chunk-index={chunk.index}
                  data-chunk-start-line={chunk.lineOffset + 1}
                  style={{ height: `${Math.round(h)}px` }}
                  aria-hidden="true"
                />
              );
            }
            return (
              <MarkdownChunkView
                key={chunk.index}
                chunk={chunk}
                refDefsBlock={partition.refDefsBlock}
                definedRefLabels={partition.definedRefLabels}
                headingSlugsByLine={partition.headingSlugsByLine}
                footnoteNumberById={partition.footnoteNumberById}
                footnoteRawIdById={footnoteRawIdById}
                components={components as Record<string, unknown>}
                remarkRehypeOptions={remarkRehypeOptions}
                urlTransform={stableUrlTransform}
                fastMode={fastMode}
                activeQuery={activeQuery}
                activeCase={activeCase}
                activeRegex={activeRegex}
                activeWholeWord={activeWholeWord}
                searchStartIndex={chunkSearchPlan?.offsets[chunk.index] ?? 0}
                onMeasure={handleChunkMeasure}
              />
            );
          })}
          {partition.footnotes.length > 0 && (
            <UnifiedFootnotesSection
              footnotes={partition.footnotes}
              refDefsBlock={partition.refDefsBlock}
              definedRefLabels={partition.definedRefLabels}
              components={components as Record<string, unknown>}
              remarkRehypeOptions={remarkRehypeOptions}
              urlTransform={stableUrlTransform}
              fastMode={fastMode}
              activeQuery={activeQuery}
              activeCase={activeCase}
              activeRegex={activeRegex}
              activeWholeWord={activeWholeWord}
              searchStartIndex={chunkSearchPlan?.footnotesOffset ?? 0}
            />
          )}
        </>
      ) : (
        <ReactMarkdown
          remarkPlugins={remarkPlugins as never}
          remarkRehypeOptions={remarkRehypeOptions}
          rehypePlugins={rehypePlugins as never}
          urlTransform={stableUrlTransform as never}
          components={components as never}
        >
          {markdownBody}
        </ReactMarkdown>
      )}
    </article>
  );
}

export interface MarkdownEditorProps {
  value: string;
  viewMode: ViewMode;
  resolvedTheme?: ResolvedTheme;
  workspaceRoot?: string;
  workspaceTree?: FileNode[];
  openTabs?: OpenTab[];
  filePath?: string;
  outlineOpen: boolean;
  syncScroll?: boolean;
  searchHighlight?: MarkdownSearchHighlight;
  onPreviewMatchCount?: (count: number) => void;
  onCloseOutline: () => void;
  onChange: (value: string) => void;
  onOpenLink: (href: string) => void;
  onOpenBacklink?: (path: string, line: number) => void;
  onRequestSplitMode?: () => void;
  onOpenImage?: (src: string, alt?: string) => void;
  onPasteImage?: (payload: { base64Data: string; ext: string }) => Promise<string | null>;
  editorRef?: RefObject<ReactCodeMirrorRef>;
  textareaRef?: RefObject<HTMLTextAreaElement>;
  defaultWordWrap?: boolean;
  onChangeWordWrap?: (next: boolean) => void;
  showWhitespace?: boolean;
  tabSize?: 2 | 4;
  fastMode?: boolean;
  onCursorChange?: (pos: CursorPosition) => void;
  onNotify?: (message: string, tone?: "info" | "success" | "warning") => void;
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
  workspaceTree,
  openTabs,
  filePath,
  outlineOpen,
  syncScroll = true,
  searchHighlight,
  onPreviewMatchCount,
  onCloseOutline,
  onChange,
  onOpenLink,
  onOpenBacklink,
  onRequestSplitMode,
  onOpenImage,
  onPasteImage,
  editorRef,
  defaultWordWrap = true,
  onChangeWordWrap,
  showWhitespace = false,
  tabSize = 2,
  fastMode = false,
  onCursorChange,
  onNotify,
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
  const lineEndingRef = useRef<"\r\n" | "\n">(value.includes("\r\n") ? "\r\n" : "\n");
  if (value.includes("\r\n")) {
    lineEndingRef.current = "\r\n";
  } else if (value.includes("\n") && !value.includes("\r\n")) {
    lineEndingRef.current = "\n";
  }
  const lfValue = useMemo(() => (value.includes("\r\n") ? value.replace(/\r\n/g, "\n") : value), [value]);
  const valueRef = useRef(value);
  valueRef.current = value;
  const lfValueRef = useRef(lfValue);
  lfValueRef.current = lfValue;
  const lastLocalDocRef = useRef(lfValue);
  const suppressExternalEmitRef = useRef(false);
  const isSourceMounted = viewMode !== "preview";
  // Pass only an initial doc snapshot per file/mount so @uiw/react-codemirror's internal
  // 200ms typingLatch never collides with our minimal-diff external sync dispatcher.
  const initialCmDoc = useMemo(
    () => lfValueRef.current,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filePath, isSourceMounted],
  );
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const openTabsRef = useRef(openTabs);
  openTabsRef.current = openTabs;
  const dragCleanupRef = useRef<(() => void) | null>(null);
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
  const [wordWrap, setWordWrap] = useState(defaultWordWrap);
  const onChangeWordWrapRef = useRef(onChangeWordWrap);
  onChangeWordWrapRef.current = onChangeWordWrap;
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);
  const toggleWordWrap = useCallback(() => {
    setWordWrap((prev) => {
      const next = !prev;
      onChangeWordWrapRef.current?.(next);
      return next;
    });
  }, []);
  const onCursorChangeRef = useRef(onCursorChange);
  onCursorChangeRef.current = onCursorChange;
  useEffect(() => {
    setWordWrap(defaultWordWrap);
  }, [defaultWordWrap]);
  const [showLineNumbers, setShowLineNumbers] = useState(true);
  const [typewriterMode, setTypewriterMode] = useState(false);
  const typewriterModeRef = useRef(false);
  typewriterModeRef.current = typewriterMode;
  const tabSizeRef = useRef(tabSize);
  tabSizeRef.current = tabSize;
  const [bubblePos, setBubblePos] = useState<{ top: number; left: number } | null>(null);
  const bubbleHideTimerRef = useRef<number | null>(null);
  const pendingPreviewJumpLineRef = useRef<number | null>(null);

  useEffect(() => {
    setBubblePos(null);
    return () => {
      if (bubbleHideTimerRef.current !== null) {
        window.clearTimeout(bubbleHideTimerRef.current);
        bubbleHideTimerRef.current = null;
      }
    };
  }, [filePath, viewMode]);
  const [cmReadyTick, setCmReadyTick] = useState(0);
  const [cursorOffset, setCursorOffset] = useState(0);
  const [backlinks, setBacklinks] = useState<BacklinkHit[]>([]);
  const [backlinksOpen, setBacklinksOpen] = useState(true);
  const workspaceTreeRef = useRef<FileNode[] | undefined>(workspaceTree);
  workspaceTreeRef.current = workspaceTree;
  const workspaceRootRef = useRef<string | undefined>(workspaceRoot);
  workspaceRootRef.current = workspaceRoot;
  const [tableModalDraft, setTableModalDraft] = useState<{
    startOffset: number;
    endOffset: number;
    originalTableText: string;
    table: ParsedMdTable;
  } | null>(null);

  // Reset modal & line-ending state when filePath switches
  useEffect(() => {
    setTableModalDraft(null);
    lineEndingRef.current = valueRef.current.includes("\r\n") ? "\r\n" : "\n";
  }, [filePath]);

  // Dismiss Bubble Menu on global popover-dismiss broadcast
  useEffect(() => {
    const onDismissPopovers = () => {
      if (bubbleHideTimerRef.current !== null) {
        window.clearTimeout(bubbleHideTimerRef.current);
        bubbleHideTimerRef.current = null;
      }
      setBubblePos(null);
    };
    window.addEventListener("folio:dismiss-popovers", onDismissPopovers);
    return () => window.removeEventListener("folio:dismiss-popovers", onDismissPopovers);
  }, []);

  // Dismiss Bubble Menu on Escape without leaking to Zen Mode (guard IME composition)
  useEffect(() => {
    if (!bubblePos) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape") {
        if (document.querySelector(".modal-backdrop")) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        setBubblePos(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [bubblePos]);

  // Fingerprint ONLY OTHER open Markdown tabs so typing in the active file NEVER triggers disk scans!
  const otherOpenMdFingerprint = useMemo(() => {
    if (!openTabs || !filePath) return "";
    const curKey = normalizePathKey(filePath);
    return openTabs
      .filter((tab) => tab.node.extension === "md" && normalizePathKey(tab.node.path) !== curKey)
      .map(
        (tab) =>
          `${tab.node.path}:${tab.content.length}:${tab.content.slice(0, 48)}:${tab.content.slice(-48)}`,
      )
      .join("|");
  }, [filePath, openTabs]);

  const isLargeMarkdown = value.length >= LARGE_MD_CHUNK_CHARS;
  const shouldDebouncePreview = (fastMode || isLargeMarkdown) && viewMode !== "preview";
  const [debouncedPreviewState, setDebouncedPreviewState] = useState<{
    filePath: string | undefined;
    value: string;
  }>({ filePath, value });
  const prevPreviewFileRef = useRef<string | undefined>(filePath);
  useEffect(() => {
    const fileSwitched = prevPreviewFileRef.current !== filePath;
    prevPreviewFileRef.current = filePath;
    if (!shouldDebouncePreview || fileSwitched) {
      setDebouncedPreviewState({ filePath, value });
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedPreviewState({ filePath, value });
    }, fastMode ? 350 : 250);
    return () => window.clearTimeout(timer);
  }, [fastMode, filePath, shouldDebouncePreview, value]);
  const effectivePreviewValue =
    !shouldDebouncePreview || debouncedPreviewState.filePath !== filePath
      ? value
      : debouncedPreviewState.value;

  // Scan workspace backlinks lazily & debounced whenever the Outline drawer is open
  useEffect(() => {
    if (fastMode || !outlineOpen || !filePath || !workspaceRoot || !workspaceTree) {
      setBacklinks([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const mdFiles = listWorkspaceMarkdownFiles(workspaceTree).filter(
        (n) => normalizePathKey(n.path) !== normalizePathKey(filePath),
      );
      const openMap = new Map<string, string>();
      for (const tab of openTabsRef.current ?? []) {
        if (tab.node.extension === "md") {
          openMap.set(normalizePathKey(tab.node.path), tab.content);
        }
      }
      void (async () => {
        const docs: { path: string; name: string; content: string }[] = [];
        for (const file of mdFiles.slice(0, 120)) {
          if (cancelled) return;
          const draft = openMap.get(normalizePathKey(file.path));
          if (draft !== undefined) {
            docs.push({ path: file.path, name: file.name, content: draft });
          } else {
            try {
              const diskText = await readTextFile(file.path);
              docs.push({ path: file.path, name: file.name, content: diskText });
            } catch {
              // Skip unreadable file
            }
          }
        }
        if (!cancelled) {
          setBacklinks(findWorkspaceBacklinks(filePath, workspaceRoot, docs));
        }
      })();
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [fastMode, filePath, otherOpenMdFingerprint, outlineOpen, workspaceRoot, workspaceTree]);

  const previewHandleRef = useRef<MarkdownPreviewHandle | null>(null);
  const outlineListRef = useRef<HTMLDivElement>(null);
  const [outlineScrollTop, setOutlineScrollTop] = useState(0);
  const [outlineViewportHeight, setOutlineViewportHeight] = useState(480);

  // Single shared document analysis (all headings + outline H1-H3 + defined ref labels)
  // Runs against `effectivePreviewValue` so large docs don't re-scan 40k lines on every keystroke.
  const docAnalysis = useMemo(
    () => analyzeMarkdownDoc(effectivePreviewValue),
    [effectivePreviewValue],
  );
  const headings = docAnalysis.outlineHeadings;

  // Cached heading elements & scroll anchors for non-chunked docs (eliminates O(H*DOM) & scroll reflow storms)
  const cachedHeadingElsRef = useRef<Array<HTMLElement | null> | null>(null);
  const cachedLineAnchorsRef = useRef<ScrollLineAnchor[] | null>(null);

  useEffect(() => {
    cachedHeadingElsRef.current = null;
    cachedLineAnchorsRef.current = null;
  }, [effectivePreviewValue, fastMode, splitRatio, viewMode]);

  useEffect(() => {
    const preview = previewRef.current;
    if (!preview || viewMode === "text" || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      cachedLineAnchorsRef.current = null;
    });
    ro.observe(preview);
    const articleEl = preview.querySelector<HTMLElement>(".markdown-article");
    if (articleEl) ro.observe(articleEl);
    return () => ro.disconnect();
  }, [filePath, viewMode]);

  // Measure outline scroll container height when open & virtualized
  const OUTLINE_VIRTUAL_THRESHOLD = 120;
  const OUTLINE_ROW_PITCH = 31;
  const outlineVirtualized = outlineOpen && headings.length > OUTLINE_VIRTUAL_THRESHOLD;

  useEffect(() => {
    if (!outlineVirtualized) return;
    const el = outlineListRef.current;
    if (!el) return;
    const measure = () => {
      const h = el.clientHeight;
      if (h > 0) setOutlineViewportHeight(h);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [outlineVirtualized]);

  const resolveHeadingElements = useCallback(
    (container: HTMLElement): Array<HTMLElement | null> => {
      if (cachedHeadingElsRef.current && cachedHeadingElsRef.current.length === headings.length) {
        const firstNonNull = cachedHeadingElsRef.current.find(Boolean);
        if (!firstNonNull || firstNonNull.isConnected) {
          return cachedHeadingElsRef.current;
        }
      }
      // Single O(DOM) pass building a lookup map instead of O(H * DOM) repeated querySelector calls
      const fallbackNodes: HTMLElement[] = [];
      const byTagAndLine = new Map<string, HTMLElement>();
      const allHeadingEls = container.querySelectorAll<HTMLElement>("h1, h2, h3");
      for (const el of allHeadingEls) {
        if (el.closest(".footnotes")) continue;
        fallbackNodes.push(el);
        const line = el.dataset.sourceLine;
        if (line) {
          const key = `${el.tagName.toLowerCase()}:${line}`;
          if (!byTagAndLine.has(key)) byTagAndLine.set(key, el);
        }
      }
      const resolved = headings.map((h, idx) => {
        const matched = byTagAndLine.get(`h${h.level}:${h.line}`);
        return matched ?? fallbackNodes[idx] ?? null;
      });
      cachedHeadingElsRef.current = resolved;
      return resolved;
    },
    [headings],
  );

  const updateActiveHeading = useCallback(() => {
    const container = previewRef.current;
    if (!container || headings.length === 0) {
      setActiveHeadingIndex(-1);
      return;
    }
    if (previewHandleRef.current?.isChunked()) {
      if (
        container.scrollHeight > container.clientHeight + 4 &&
        container.scrollTop + container.clientHeight >= container.scrollHeight - 8
      ) {
        const lastIdx = headings.length - 1;
        setActiveHeadingIndex((prev) => (prev === lastIdx ? prev : lastIdx));
        return;
      }
      const visibleLine = previewHandleRef.current.getVisibleSourceLine(72);
      if (visibleLine === null) {
        setActiveHeadingIndex(0);
        return;
      }
      // Binary search last heading with h.line <= visibleLine in O(log H)
      let lo = 0;
      let hi = headings.length - 1;
      let active = 0;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (headings[mid].line <= visibleLine) {
          active = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      setActiveHeadingIndex((prev) => (prev === active ? prev : active));
      return;
    }

    const targets = resolveHeadingElements(container);
    if (!targets.some(Boolean)) {
      setActiveHeadingIndex(-1);
      return;
    }
    const containerTop = container.getBoundingClientRect().top;
    const relativeTops = targets.map((el) =>
      el ? el.getBoundingClientRect().top - containerTop : Number.POSITIVE_INFINITY,
    );
    const nextIdx = computeActiveHeadingIndex(
      relativeTops,
      container.scrollTop,
      container.clientHeight,
      container.scrollHeight,
    );
    setActiveHeadingIndex((prev) => (prev === nextIdx ? prev : nextIdx));
  }, [headings, resolveHeadingElements]);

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
  }, [effectivePreviewValue, outlineOpen, updateActiveHeading, updateReadingProgress, value, viewMode]);

  useEffect(() => {
    const listEl = outlineListRef.current;
    const maxScroll = Math.max(0, headings.length * OUTLINE_ROW_PITCH - outlineViewportHeight);
    if (outlineScrollTop > maxScroll) {
      if (listEl) listEl.scrollTop = maxScroll;
      setOutlineScrollTop(maxScroll);
    }
  }, [headings.length, outlineScrollTop, outlineViewportHeight]);

  useEffect(() => {
    if (!outlineOpen || activeHeadingIndex < 0) return;
    if (outlineVirtualized) {
      const listEl = outlineListRef.current;
      if (!listEl) return;
      const itemTop = activeHeadingIndex * OUTLINE_ROW_PITCH;
      const itemBottom = itemTop + OUTLINE_ROW_PITCH;
      if (itemTop < listEl.scrollTop) {
        listEl.scrollTop = itemTop;
        setOutlineScrollTop(itemTop);
      } else if (itemBottom > listEl.scrollTop + listEl.clientHeight) {
        const nextTop = Math.max(0, itemBottom - listEl.clientHeight);
        listEl.scrollTop = nextTop;
        setOutlineScrollTop(nextTop);
      }
      return;
    }
    const activeBtn = outlineRefs.current.get(activeHeadingIndex);
    if (activeBtn && typeof activeBtn.scrollIntoView === "function") {
      activeBtn.scrollIntoView({ block: "nearest" });
    }
  }, [activeHeadingIndex, outlineOpen, outlineVirtualized]);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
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

  const collectPreviewLineAnchors = useCallback((): ScrollLineAnchor[] => {
    if (previewHandleRef.current?.isChunked()) {
      return previewHandleRef.current.getScrollAnchors();
    }
    if (cachedLineAnchorsRef.current) {
      return cachedLineAnchorsRef.current;
    }
    const preview = previewRef.current;
    if (!preview) return [];
    const previewRect = preview.getBoundingClientRect();
    const nodes = preview.querySelectorAll<HTMLElement>("[data-source-line]");
    const anchors: ScrollLineAnchor[] = [];
    for (const el of nodes) {
      const line = Number.parseInt(el.dataset.sourceLine ?? "", 10);
      if (!Number.isFinite(line) || line < 1) continue;
      const top = Math.max(0, el.getBoundingClientRect().top - previewRect.top + preview.scrollTop);
      if (anchors.length === 0 || line > anchors[anchors.length - 1].line) {
        anchors.push({ line, top });
      }
    }
    cachedLineAnchorsRef.current = anchors;
    return anchors;
  }, []);

  const handleEditorScroll = useCallback(() => {
    if (!syncScrollRef.current || viewModeRef.current !== "split" || syncLockRef.current === "preview") {
      return;
    }
    const view = activeEditorRef.current?.view;
    const scroller = view?.scrollDOM;
    const preview = previewRef.current;
    if (!view || !scroller || !preview) return;
    const maxEditor = scroller.scrollHeight - scroller.clientHeight;
    const maxPreview = preview.scrollHeight - preview.clientHeight;
    if (maxEditor <= 0 || maxPreview <= 0) return;

    syncLockRef.current = "editor";
    if (scroller.scrollTop <= 1) {
      preview.scrollTop = 0;
    } else if (scroller.scrollTop >= maxEditor - 1) {
      preview.scrollTop = maxPreview;
    } else {
      const anchors = collectPreviewLineAnchors();
      if (anchors.length >= 2) {
        const topBlock = view.lineBlockAtHeight(scroller.scrollTop);
        const topLine = view.state.doc.lineAt(topBlock.from).number;
        const fraction =
          topBlock.height > 0 ? Math.max(0, Math.min(1, (scroller.scrollTop - topBlock.top) / topBlock.height)) : 0;
        preview.scrollTop = interpolateScrollAnchor(
          anchors,
          topLine + fraction,
          view.state.doc.lines,
          maxPreview,
        );
      } else {
        preview.scrollTop = (scroller.scrollTop / maxEditor) * maxPreview;
      }
    }
    scheduleUnlock();
  }, [activeEditorRef, collectPreviewLineAnchors]);

  useEffect(() => {
    const scroller = activeEditorRef.current?.view?.scrollDOM;
    if (!scroller) return;
    const onScroll = () => {
      setBubblePos(null);
      handleEditorScroll();
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, [activeEditorRef, cmReadyTick, filePath, handleEditorScroll, viewMode]);

  const handlePreviewScroll = () => {
    scheduleScrollSpy();
    if (!syncScroll || viewMode !== "split" || syncLockRef.current === "editor") return;
    const view = activeEditorRef.current?.view;
    const scroller = view?.scrollDOM;
    const preview = previewRef.current;
    if (!view || !scroller || !preview) return;
    const maxEditor = scroller.scrollHeight - scroller.clientHeight;
    const maxPreview = preview.scrollHeight - preview.clientHeight;
    if (maxEditor <= 0 || maxPreview <= 0) return;
    syncLockRef.current = "preview";
    if (preview.scrollTop <= 1) {
      scroller.scrollTop = 0;
    } else if (preview.scrollTop >= maxPreview - 1) {
      scroller.scrollTop = maxEditor;
    } else {
      const anchors = collectPreviewLineAnchors();
      if (anchors.length >= 2) {
        const targetLineFloat = interpolateReverseScrollLine(
          anchors,
          preview.scrollTop,
          view.state.doc.lines,
          maxPreview,
        );
        const lineNum = Math.max(1, Math.min(view.state.doc.lines, Math.floor(targetLineFloat)));
        const lineObj = view.state.doc.line(lineNum);
        const block = view.lineBlockAt(lineObj.from);
        const sub = targetLineFloat - lineNum;
        scroller.scrollTop = Math.max(0, Math.min(maxEditor, block.top + sub * block.height));
      } else {
        scroller.scrollTop = (preview.scrollTop / maxPreview) * maxEditor;
      }
    }
    scheduleUnlock();
  };

  // Execute pending preview double-click jump after switching to split mode
  useEffect(() => {
    if (viewMode === "preview" || pendingPreviewJumpLineRef.current === null) return;
    const lineNum = pendingPreviewJumpLineRef.current;
    const rafId = requestAnimationFrame(() => {
      const view = activeEditorRef.current?.view;
      if (!view) return;
      pendingPreviewJumpLineRef.current = null;
      const clamped = Math.min(Math.max(1, lineNum), view.state.doc.lines);
      const lineObj = view.state.doc.line(clamped);
      view.dispatch({
        selection: { anchor: lineObj.from },
        effects: EditorView.scrollIntoView(lineObj.from, { y: "center" }),
      });
      view.focus();
    });
    return () => cancelAnimationFrame(rafId);
  }, [activeEditorRef, cmReadyTick, viewMode]);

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

  const jumpToHeading = (headingIndex: number) => {
    setActiveHeadingIndex(headingIndex);
    clickLockUntilRef.current = Date.now() + 450;
    const container = previewRef.current;
    if (!container) return;
    if (previewHandleRef.current?.isChunked()) {
      const heading = headings[headingIndex];
      if (heading) {
        previewHandleRef.current.scrollToHeading(heading.line, heading.slug);
      }
      return;
    }
    const targets = resolveHeadingElements(container);
    const el = targets[headingIndex];
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const emitWithLineEnding = useCallback((lfText: string) => {
    const restored =
      lineEndingRef.current === "\r\n" ? lfText.replace(/\r?\n/g, "\r\n") : lfText;
    if (restored === valueRef.current) return;
    onChangeRef.current(restored);
  }, []);

  useEffect(() => {
    const view = activeEditorRef.current?.view;
    if (!view) {
      lastLocalDocRef.current = lfValue;
      return;
    }
    // Fast-path: skip materializing full CodeMirror doc string on local edits
    if (lfValue === lastLocalDocRef.current) return;
    const currentDoc = view.state.doc.toString();
    if (lfValue !== currentDoc) {
      lastLocalDocRef.current = lfValue;
      const diff = computeMinimalTextDiff(currentDoc, lfValue);
      suppressExternalEmitRef.current = true;
      try {
        view.dispatch({
          changes: { from: diff.start, to: diff.end, insert: diff.inserted },
        });
      } finally {
        suppressExternalEmitRef.current = false;
      }
    }
  }, [activeEditorRef, cmReadyTick, lfValue]);

  const applyTextEdit = useCallback(
    (result: TextEditResult, targetView?: EditorView) => {
      const view = targetView ?? activeEditorRef.current?.view;
      if (view) {
        const currentDoc = view.state.doc.toString();
        const normalizedTarget = result.value.replace(/\r\n/g, "\n");
        const diff = computeMinimalTextDiff(currentDoc, normalizedTarget);
        view.dispatch({
          changes: { from: diff.start, to: diff.end, insert: diff.inserted },
          selection: { anchor: result.selectionStart, head: result.selectionEnd },
          scrollIntoView: true,
        });
        view.focus();
        return;
      }
      emitWithLineEnding(result.value);
    },
    [activeEditorRef, emitWithLineEnding],
  );

  const applyTextEditRef = useRef(applyTextEdit);
  applyTextEditRef.current = applyTextEdit;

  const runToolbarEdit = useCallback(
    (builder: (text: string, start: number, end: number) => TextEditResult) => {
      const view = activeEditorRef.current?.view;
      const doc = view ? view.state.doc.toString() : lfValueRef.current;
      const start = view ? view.state.selection.main.from : doc.length;
      const end = view ? view.state.selection.main.to : doc.length;
      applyTextEdit(builder(doc, start, end), view ?? undefined);
    },
    [activeEditorRef, applyTextEdit],
  );

  const activeMdTable = useMemo(() => {
    if (viewMode === "preview") return null;
    // Fast-path: if the document has no table separator pipes at all, skip full-doc CommonMark scan
    if (!lfValue.includes("|")) return null;
    // Locality guard: walk upward only through the current contiguous non-blank block
    // (stopping on blank line or block interrupter) so pipeless GFM table body rows stay supported
    // while avoiding full-document scans on ordinary prose cursor moves.
    const lineStart = lfValue.lastIndexOf("\n", Math.max(0, cursorOffset - 1)) + 1;
    const rawEnd = lfValue.indexOf("\n", cursorOffset);
    const lineEnd = rawEnd < 0 ? lfValue.length : rawEnd;
    const curLine = lfValue.slice(lineStart, lineEnd);
    const trimmedCur = curLine.trim();
    if (!trimmedCur) return null;
    const isTableCandidateLine = (ln: string) =>
      ln.includes("|") || /^:?-{1,}:?$/.test(ln.trim());
    let hasBlockTableSignal = isTableCandidateLine(curLine);
    if (!hasBlockTableSignal) {
      let scanEnd = lineStart > 0 ? lineStart - 1 : -1;
      let steps = 0;
      while (scanEnd >= 0 && steps < 200) {
        const scanStart = scanEnd > 0 ? lfValue.lastIndexOf("\n", scanEnd - 1) + 1 : 0;
        const ln = lfValue.slice(scanStart, scanEnd);
        const tr = ln.trim();
        if (!tr || /^ {0,3}(?:`{3,}|~{3,}|#{1,6}(?:\s|$)|>)/.test(ln)) break;
        if (isTableCandidateLine(ln)) {
          hasBlockTableSignal = true;
          break;
        }
        scanEnd = scanStart > 0 ? scanStart - 1 : -1;
        steps += 1;
      }
    }
    if (!hasBlockTableSignal) return null;
    return findMarkdownTableAtOffset(lfValue, cursorOffset);
  }, [cursorOffset, lfValue, viewMode]);

  const replaceTableRange = useCallback(
    (
      startOffset: number,
      endOffset: number,
      nextTable: ParsedMdTable,
      targetRowIndex?: number,
      targetColIndex?: number,
    ) => {
      const view = activeEditorRef.current?.view;
      const doc = view ? view.state.doc.toString() : lfValueRef.current;
      const safeStart = Math.max(0, Math.min(startOffset, doc.length));
      const safeEnd = Math.max(safeStart, Math.min(endOffset, doc.length));
      const leadingIndent = /^([ \t]*)/.exec(doc.slice(safeStart, safeEnd))?.[1] ?? "";
      const formatted = formatMarkdownTable(nextTable)
        .split("\n")
        .map((ln) => `${leadingIndent}${ln}`)
        .join("\n");
      const nextDoc = doc.slice(0, safeStart) + formatted + doc.slice(safeEnd);

      let nextPos = safeStart + leadingIndent.length + 2;
      if (targetRowIndex !== undefined || targetColIndex !== undefined) {
        const fmtLines = formatted.split("\n");
        const lineOffsetIdx =
          targetRowIndex === undefined
            ? 0
            : targetRowIndex === -1
              ? 0
              : targetRowIndex === -2
                ? 1
                : Math.min(fmtLines.length - 1, Math.max(2, targetRowIndex + 2));
        let acc = safeStart;
        for (let i = 0; i < lineOffsetIdx; i += 1) {
          acc += fmtLines[i].length + 1;
        }
        const targetLine = fmtLines[lineOffsetIdx] ?? "";
        const colIdx = Math.max(0, targetColIndex ?? 0);
        let pipeCount = 0;
        let colPos = 2;
        for (let c = 0; c < targetLine.length; c += 1) {
          if (targetLine[c] === "|") {
            let backslashes = 0;
            for (let b = c - 1; b >= 0 && targetLine[b] === "\\"; b -= 1) {
              backslashes += 1;
            }
            if (backslashes % 2 === 0) {
              if (pipeCount === colIdx) {
                colPos = Math.min(targetLine.length, c + 2);
                break;
              }
              pipeCount += 1;
            }
          }
        }
        nextPos = Math.min(nextDoc.length, acc + colPos);
      }

      applyTextEdit(
        {
          value: nextDoc,
          selectionStart: nextPos,
          selectionEnd: nextPos,
        },
        view ?? undefined,
      );
    },
    [activeEditorRef, applyTextEdit],
  );

  const handleFormatAllTables = useCallback(() => {
    const view = activeEditorRef.current?.view;
    const doc = view ? view.state.doc.toString() : lfValueRef.current;
    const res = formatAllMarkdownTables(doc);
    if (res.text !== doc) {
      const pos = view ? Math.min(view.state.selection.main.head, res.text.length) : 0;
      applyTextEdit({ value: res.text, selectionStart: pos, selectionEnd: pos }, view ?? undefined);
    }
  }, [activeEditorRef, applyTextEdit]);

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
    // Register Markdown writing shortcuts via Prec.high(keymap.of(...)) BEFORE markdown()
    // so Mod-i overrides defaultKeymap's selectParentSyntax, Tab overrides indentWithTab,
    // and Enter overrides markdownKeymap's insertNewlineContinueMarkup (preserving `- [ ] `),
    // while @codemirror/autocomplete (Prec.highest) still accepts Slash/WikiLink completions first.
    const markdownWritingKeymap = Prec.high(
      keymap.of([
        {
          key: "Mod-b",
          run: (view) => {
            if (view.composing) return false;
            const doc = view.state.doc.toString();
            const { from, to } = view.state.selection.main;
            applyTextEditRef.current(
              wrapMarkdownSelection(doc, from, to, "**", "**", tRef.current("粗体")),
              view,
            );
            return true;
          },
        },
        {
          key: "Mod-i",
          run: (view) => {
            if (view.composing) return false;
            const doc = view.state.doc.toString();
            const { from, to } = view.state.selection.main;
            applyTextEditRef.current(
              wrapMarkdownSelection(doc, from, to, "*", "*", tRef.current("斜体")),
              view,
            );
            return true;
          },
        },
        {
          key: "Mod-k",
          run: (view) => {
            if (view.composing) return false;
            const doc = view.state.doc.toString();
            const { from, to } = view.state.selection.main;
            applyTextEditRef.current(
              insertMarkdownLink(doc, from, to, tRef.current("链接文本")),
              view,
            );
            return true;
          },
        },
        {
          key: "Mod-`",
          run: (view) => {
            if (view.composing) return false;
            const doc = view.state.doc.toString();
            const { from, to } = view.state.selection.main;
            applyTextEditRef.current(wrapMarkdownSelection(doc, from, to, "`", "`", "code"), view);
            return true;
          },
        },
        {
          key: "Mod-Shift-x",
          run: (view) => {
            if (view.composing) return false;
            const doc = view.state.doc.toString();
            const { from, to } = view.state.selection.main;
            applyTextEditRef.current(
              wrapMarkdownSelection(doc, from, to, "~~", "~~", tRef.current("删除线")),
              view,
            );
            return true;
          },
        },
        {
          key: "Tab",
          run: (view) => {
            if (view.composing) return false;
            const doc = view.state.doc.toString();
            const { from, to } = view.state.selection.main;
            applyTextEditRef.current(
              indentMarkdownLines(doc, from, to, false, tabSizeRef.current),
              view,
            );
            return true;
          },
        },
        {
          key: "Shift-Tab",
          run: (view) => {
            if (view.composing) return false;
            const doc = view.state.doc.toString();
            const { from, to } = view.state.selection.main;
            applyTextEditRef.current(
              indentMarkdownLines(doc, from, to, true, tabSizeRef.current),
              view,
            );
            return true;
          },
        },
        {
          key: "Enter",
          run: (view) => {
            if (view.composing) return false;
            const doc = view.state.doc.toString();
            const { from, to } = view.state.selection.main;
            const continued = continueMarkdownListOnEnter(doc, from, to);
            if (!continued) return false;
            applyTextEditRef.current(continued, view);
            return true;
          },
        },
      ]),
    );

    const domHandlers = EditorView.domEventHandlers({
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
        const originView = view;
        const initialVal = view.state.doc.toString();
        const start = view.state.selection.main.from;
        const end = view.state.selection.main.to;
        const rawExt = file.type.split("/")[1]?.toLowerCase() ?? "png";
        const ext =
          rawExt === "jpeg"
            ? "jpg"
            : rawExt.includes("svg")
              ? "svg"
              : rawExt === "x-icon" || rawExt === "vnd.microsoft.icon"
                ? "ico"
                : ["png", "jpg", "gif", "webp", "bmp", "avif"].includes(rawExt)
                  ? rawExt
                  : "png";

        const reader = new FileReader();
        reader.onload = () => {
          if (
            !isMountedRef.current ||
            filePathRef.current !== originFilePath ||
            activeEditorRef.current?.view !== originView
          ) {
            return;
          }
          const result = typeof reader.result === "string" ? reader.result : "";
          const commaIdx = result.indexOf(",");
          const base64Data = commaIdx >= 0 ? result.slice(commaIdx + 1) : "";
          if (!base64Data) return;

          void pasteCb({ base64Data, ext })
            .then((relSrc) => {
              if (
                !relSrc ||
                !isMountedRef.current ||
                filePathRef.current !== originFilePath ||
                activeEditorRef.current?.view !== originView
              ) {
                return;
              }
              const liveView = originView;
              const currentVal = liveView.state.doc.toString();
              const markdownImg = `![${escapeMarkdownAlt(tRef.current("截图"))}](${formatMarkdownImageDestination(relSrc)})`;
              const docChanged = currentVal !== initialVal;
              const rawStart = docChanged ? liveView.state.selection.main.from : start;
              const rawEnd = docChanged ? liveView.state.selection.main.to : end;
              const safeStart = Math.max(0, Math.min(rawStart, currentVal.length));
              const safeEnd = Math.max(safeStart, Math.min(rawEnd, currentVal.length));
              const nextValue =
                currentVal.slice(0, safeStart) + markdownImg + currentVal.slice(safeEnd);
              const nextPos = safeStart + markdownImg.length;
              applyTextEditRef.current(
                {
                  value: nextValue,
                  selectionStart: nextPos,
                  selectionEnd: nextPos,
                },
                liveView,
              );
            })
            .catch(() => {
              // Ignore paste image save failure gracefully
            });
        };
        reader.readAsDataURL(file);
        return true;
      },
      drop: (event, view) => {
        const pasteCb = onPasteImageRef.current;
        if (!pasteCb || !event.dataTransfer) return false;
        const files = Array.from(event.dataTransfer.files ?? []).filter((f) =>
          f.type.startsWith("image/"),
        );
        if (files.length === 0) return false;
        event.preventDefault();
        const originView = view;
        const initialDropVal = view.state.doc.toString();
        const initialDropPos =
          view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? view.state.selection.main.from;
        const originFilePath = filePathRef.current;

        const readAsBase64 = (file: File) =>
          new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => {
              const result = typeof reader.result === "string" ? reader.result : "";
              const commaIdx = result.indexOf(",");
              resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : "");
            };
            reader.onerror = () => resolve("");
            reader.readAsDataURL(file);
          });

        void (async () => {
          try {
            const snippets: string[] = [];
            for (const file of files) {
              if (
                !isMountedRef.current ||
                filePathRef.current !== originFilePath ||
                activeEditorRef.current?.view !== originView
              ) {
                return;
              }
              const extMatch = file.type.match(/^image\/([a-z0-9+.-]+)$/i);
              const rawExt = (extMatch?.[1] ?? "png").toLowerCase();
              const ext =
                rawExt === "jpeg"
                  ? "jpg"
                  : rawExt.includes("svg")
                    ? "svg"
                    : rawExt === "x-icon" || rawExt === "vnd.microsoft.icon"
                      ? "ico"
                      : rawExt;
              const base64Data = await readAsBase64(file);
              if (!base64Data) continue;
              if (
                !isMountedRef.current ||
                filePathRef.current !== originFilePath ||
                activeEditorRef.current?.view !== originView
              ) {
                return;
              }
              const relSrc = await pasteCb({ base64Data, ext });
              if (
                !isMountedRef.current ||
                filePathRef.current !== originFilePath ||
                activeEditorRef.current?.view !== originView
              ) {
                return;
              }
              if (!relSrc) continue;
              const altName = escapeMarkdownAlt(
                file.name.replace(/\.[^.]+$/, "") || tRef.current("截图"),
              );
              snippets.push(`![${altName}](${formatMarkdownImageDestination(relSrc)})`);
            }
            if (
              snippets.length === 0 ||
              !isMountedRef.current ||
              filePathRef.current !== originFilePath ||
              activeEditorRef.current?.view !== originView
            ) {
              return;
            }
            const liveView = originView;
            const currentVal = liveView.state.doc.toString();
            const insertion = `${snippets.join("\n")}\n`;
            const rawPos =
              currentVal !== initialDropVal
                ? liveView.state.selection.main.from
                : initialDropPos;
            const safePos = Math.max(0, Math.min(rawPos, currentVal.length));
            const nextValue = currentVal.slice(0, safePos) + insertion + currentVal.slice(safePos);
            applyTextEditRef.current(
              {
                value: nextValue,
                selectionStart: safePos + insertion.length,
                selectionEnd: safePos + insertion.length,
              },
              liveView,
            );
          } catch {
            // Ignore drop image save failure gracefully
          }
        })();
        return true;
      },
    });

    const linkAutocomplete = autocompletion({
      activateOnTyping: true,
      override: [
        (context: CompletionContext): CompletionResult | null => {
          const line = context.state.doc.lineAt(context.pos);
          const col = context.pos - line.from;
          const textBefore = line.text.slice(0, col);
          const textAfter = line.text.slice(col);

          // CommonMark fence check across prior lines so WikiLinks, Markdown links, and
          // Slash commands never trigger inside fenced code blocks (frontmatter & list-fence aware).
          const isInsideFence = (): boolean =>
            isLineIndexInsideFence(context.state.doc.toString().split(/\r?\n/), line.number - 1);

          const wikiMatch = textBefore.match(/\[\[([^[\]]*)$/);
          if (wikiMatch) {
            if (isInsideFence()) return null;
            const query = wikiMatch[1];
            const from = context.pos - query.length;
            const tree = workspaceTreeRef.current;
            const rootDir = workspaceRootRef.current;
            const closeSuffix = textAfter.startsWith("]]") ? "" : textAfter.startsWith("]") ? "]" : "]]";
            const options: Completion[] = [];

            if (query.startsWith("#")) {
              const docText = context.state.doc.toString();
              const docLines = docText.split(/\r?\n/);
              const { labels: definedRefLabels } = collectDefinedMarkdownRefLabels(
                docLines,
                findFrontmatterEndLine(docLines),
              );
              const headings = extractMdHeadingsWithSlug(docText, definedRefLabels);
              const rawHeadingCounts = new Map<string, number>();
              const prepared = headings
                .map((h) => {
                  const rawHeading = stripMarkdownHeadingInline(h.text, definedRefLabels)
                    .replace(/[[\]]/g, "")
                    .trim();
                  if (rawHeading) {
                    const key = rawHeading.toLowerCase();
                    rawHeadingCounts.set(key, (rawHeadingCounts.get(key) ?? 0) + 1);
                  }
                  return { h, rawHeading };
                })
                .filter((item) => item.rawHeading.length > 0);
              for (const { h, rawHeading } of prepared) {
                const isDup = (rawHeadingCounts.get(rawHeading.toLowerCase()) ?? 0) > 1;
                const hasUnsafeWikiChars = /[|<>$`]/.test(rawHeading);
                const applyTarget = hasUnsafeWikiChars
                  ? `#${h.slug}`
                  : isDup
                    ? `#${h.slug}|${rawHeading}`
                    : `#${rawHeading}`;
                options.push({
                  label: isDup ? `#${rawHeading} (${h.slug})` : `#${rawHeading}`,
                  apply: `${applyTarget}${closeSuffix}`,
                  type: "keyword",
                  detail: `H${h.level}`,
                });
              }
              return options.length > 0 ? { from, options, validFor: /^#[^[\]]*$/ } : null;
            }
            if (tree) {
              const mdFiles = listWorkspaceMarkdownFiles(tree);
              const stemCounts = new Map<string, number>();
              for (const f of mdFiles) {
                const stem = f.name.replace(/\.(md|markdown)$/i, "").toLowerCase();
                stemCounts.set(stem, (stemCounts.get(stem) ?? 0) + 1);
              }
              for (const f of mdFiles) {
                const stem = f.name.replace(/\.(md|markdown)$/i, "");
                const rel = rootDir ? relativePath(rootDir, f.path).replace(/\\/g, "/") : f.name;
                const isDup = (stemCounts.get(stem.toLowerCase()) ?? 0) > 1;
                const wikiTarget = isDup ? rel.replace(/\.(md|markdown)$/i, "") : stem;
                options.push({
                  label: wikiTarget,
                  apply: `${wikiTarget}${closeSuffix}`,
                  type: "file",
                  detail: rel,
                });
              }
            }
            return options.length > 0 ? { from, options, validFor: /^[^[\]#]*$/ } : null;
          }

          const mdLinkMatch = textBefore.match(/\]\(([^()]*)$/);
          if (mdLinkMatch) {
            if (isInsideFence()) return null;
            const query = mdLinkMatch[1];
            const from = context.pos - query.length;
            const closeSuffix = textAfter.startsWith(")") ? "" : ")";
            const options: Completion[] = [];
            if (query.startsWith("#")) {
              const headings = extractMdHeadingsWithSlug(context.state.doc.toString());
              for (const h of headings) {
                options.push({
                  label: `#${h.slug || h.text}`,
                  apply: `#${h.slug || h.text}${closeSuffix}`,
                  type: "keyword",
                  detail: h.text,
                });
              }
              return options.length > 0 ? { from, options, validFor: /^#[^()]*$/ } : null;
            }
            if (workspaceTreeRef.current && workspaceRootRef.current) {
              const mdFiles = listWorkspaceMarkdownFiles(workspaceTreeRef.current);
              const activePath = filePathRef.current;
              for (const f of mdFiles) {
                const relFromRoot = relativePath(workspaceRootRef.current, f.path).replace(/\\/g, "/");
                const relTarget = activePath ? relativePosixPath(activePath, f.path) : relFromRoot;
                const safeTarget = formatMarkdownImageDestination(relTarget);
                options.push({
                  label: relTarget,
                  apply: `${safeTarget}${closeSuffix}`,
                  type: "file",
                  detail: relFromRoot,
                });
              }
            }
            return options.length > 0 ? { from, options, validFor: /^[^()#]*$/ } : null;
          }
          // Slash commands only at start of line (and outside fenced code blocks)
          const slashMatch = textBefore.match(/^\s*(\/[a-zA-Z]*)$/);
          if (slashMatch) {
            if (isInsideFence()) return null;
            const token = slashMatch[1];
            const from = context.pos - token.length;
            const slashOptions: Completion[] = [
              {
                label: "/table",
                detail: t("斜杠命令：插入标准 GFM 表格"),
                type: "keyword",
                apply: "| Column 1 | Column 2 | Column 3 |\n| --- | --- | --- |\n| Value 1 | Value 2 | Value 3 |\n",
              },
              {
                label: "/mermaid",
                detail: t("斜杠命令：插入 Mermaid 流程图"),
                type: "keyword",
                apply: "```mermaid\nflowchart TD\n  A[Start] --> B[Done]\n```\n",
              },
              {
                label: "/math",
                detail: t("斜杠命令：插入 KaTeX 数学公式块"),
                type: "keyword",
                apply: "$$\nE = mc^2\n$$\n",
              },
              {
                label: "/note",
                detail: `${t("斜杠命令：插入 GitHub 提示警示块")} (NOTE)`,
                type: "keyword",
                apply: "> [!NOTE]\n> ",
              },
              {
                label: "/tip",
                detail: `${t("斜杠命令：插入 GitHub 提示警示块")} (TIP)`,
                type: "keyword",
                apply: "> [!TIP]\n> ",
              },
              {
                label: "/warning",
                detail: `${t("斜杠命令：插入 GitHub 提示警示块")} (WARNING)`,
                type: "keyword",
                apply: "> [!WARNING]\n> ",
              },
              {
                label: "/code",
                detail: t("斜杠命令：插入代码块"),
                type: "keyword",
                apply: "```ts\n\n```\n",
              },
              {
                label: "/task",
                detail: t("斜杠命令：插入任务清单"),
                type: "keyword",
                apply: "- [ ] ",
              },
              {
                label: "/toc",
                detail: t("斜杠命令：插入目录标记 [[TOC]]"),
                type: "keyword",
                apply: "[[TOC]]\n",
              },
              {
                label: "/hr",
                detail: t("斜杠命令：插入分割线"),
                type: "keyword",
                apply: "---\n",
              },
            ];
            return { from, options: slashOptions, validFor: /^\/[a-zA-Z]*$/ };
          }

          return null;
        },
      ],
    });

    const cursorTracker = EditorView.updateListener.of((update) => {
      if (update.selectionSet || update.docChanged) {
        const main = update.state.selection.main;
        setCursorOffset(main.head);

        // Typewriter scroll: keep active cursor vertically centered
        if (typewriterModeRef.current && update.view.hasFocus) {
          try {
            const block = update.view.lineBlockAt(main.head);
            const targetTop = Math.max(0, block.top - update.view.scrollDOM.clientHeight / 2 + block.height / 2);
            update.view.scrollDOM.scrollTop = targetTop;
          } catch {
            // Ignore measurement errors in test environments
          }
        }

        // Selection Bubble Menu coordinates
        if (bubbleHideTimerRef.current !== null) {
          window.clearTimeout(bubbleHideTimerRef.current);
          bubbleHideTimerRef.current = null;
        }
        if (
          main.to > main.from &&
          update.state.selection.ranges.length === 1 &&
          update.view.hasFocus &&
          !update.view.composing
        ) {
          try {
            const coords = update.view.coordsAtPos(main.from);
            const scrollRect = update.view.scrollDOM.getBoundingClientRect();
            if (
              coords &&
              coords.bottom >= scrollRect.top &&
              coords.top <= scrollRect.bottom
            ) {
              const menuWidth = 186;
              const preferredTop = coords.top - 38;
              const top =
                preferredTop < scrollRect.top + 4
                  ? Math.min(scrollRect.bottom - 36, coords.bottom + 6)
                  : preferredTop;
              setBubblePos({
                top: Math.max(48, top),
                left: Math.max(12, Math.min(coords.left, window.innerWidth - menuWidth - 12)),
              });
            } else {
              setBubblePos(null);
            }
          } catch {
            setBubblePos(null);
          }
        } else {
          setBubblePos(null);
        }
      } else if (update.focusChanged) {
        if (bubbleHideTimerRef.current !== null) {
          window.clearTimeout(bubbleHideTimerRef.current);
          bubbleHideTimerRef.current = null;
        }
        if (!update.view.hasFocus) {
          bubbleHideTimerRef.current = window.setTimeout(() => {
            bubbleHideTimerRef.current = null;
            setBubblePos(null);
          }, 160);
        }
      }
    });

    const exts = [
      markdownWritingKeymap,
      ...(fastMode
        ? []
        : [markdown({ base: markdownLanguage }), syntaxHighlighting(markdownHighlightStyle)]),
      EditorView.contentAttributes.of({
        "aria-label": editorLabel,
        "data-editor-kind": "markdown-cm",
      }),
      ...createSharedEditorExtensions({
        wordWrap,
        showWhitespace,
        tabSize,
        enableMultiCursor: true,
      }),
      createCursorPositionExtension(onCursorChangeRef),
      keymap.of([
        {
          key: "Alt-z",
          run: () => {
            toggleWordWrap();
            return true;
          },
        },
      ]),
      linkAutocomplete,
      cursorTracker,
      domHandlers,
    ];
    return exts;
  }, [activeEditorRef, fastMode, showWhitespace, t, tabSize, wordWrap]);

  const cmBasicSetup = useMemo(
    () => ({
      lineNumbers: showLineNumbers,
      foldGutter: true,
      highlightActiveLine: true,
      highlightActiveLineGutter: showLineNumbers,
      bracketMatching: true,
      closeBrackets: true,
      autocompletion: false,
      searchKeymap: false,
      indentOnInput: true,
    }),
    [showLineNumbers],
  );

  const handleCmCreateEditor = useCallback((view: EditorView) => {
    lastLocalDocRef.current = view.state.doc.toString();
    setCmReadyTick((n) => n + 1);
  }, []);

  const handleCmChange = useCallback(
    (nextLf: string) => {
      if (suppressExternalEmitRef.current) return;
      if (nextLf === lastLocalDocRef.current && nextLf === lfValueRef.current) return;
      lastLocalDocRef.current = nextLf;
      emitWithLineEnding(nextLf);
    },
    [emitWithLineEnding],
  );

  const handleToggleTask = useCallback((idx: number, sourceLine?: number) => {
    const currentVal = valueRef.current;
    if (typeof sourceLine === "number" && sourceLine >= 1) {
      const byLine = toggleTaskListCheckboxAtLine(currentVal, sourceLine);
      if (byLine !== currentVal) {
        onChangeRef.current(byLine);
        return;
      }
    }
    if (idx < 0) return;
    const byIndex = toggleTaskListCheckbox(currentVal, idx);
    if (byIndex !== currentVal) {
      onChangeRef.current(byIndex);
    }
  }, []);

  return (
    <div ref={containerRef} className={`markdown-stage is-${viewMode}${!wordWrap ? " is-nowrap" : ""}`}>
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
                onClick={() =>
                  runToolbarEdit((txt, s, e) => insertMarkdownLink(txt, s, e, t("链接文本")))
                }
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
              <button
                type="button"
                className="md-fmt-btn"
                title={t("一键对齐全部表格（CJK 等宽）")}
                aria-label={t("对齐全部表格")}
                onClick={handleFormatAllTables}
              >
                <Sparkles size={13} strokeWidth={2} />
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
                onClick={toggleWordWrap}
              >
                <WrapText size={13} strokeWidth={2} />
              </button>
              <button
                type="button"
                className={`md-fmt-btn ${typewriterMode ? "is-active" : ""}`}
                title={t("打字机滚动模式")}
                aria-label={t("打字机滚动模式")}
                aria-pressed={typewriterMode}
                onClick={() => {
                  setTypewriterMode((prev) => {
                    const next = !prev;
                    if (next) {
                      requestAnimationFrame(() => {
                        const view = activeEditorRef.current?.view;
                        if (!view) return;
                        view.focus();
                        try {
                          const block = view.lineBlockAt(view.state.selection.main.head);
                          view.scrollDOM.scrollTop = Math.max(
                            0,
                            block.top - view.scrollDOM.clientHeight / 2 + block.height / 2,
                          );
                        } catch {
                          // Ignore in test environments
                        }
                      });
                    }
                    return next;
                  });
                }}
              >
                <AlignVerticalJustifyCenter size={13} strokeWidth={2} />
              </button>
            </div>
          </div>

          {activeMdTable && (
            <div className="md-table-context-bar" role="toolbar" aria-label={t("表格快捷工具")}>
              <span className="md-table-ctx-badge">
                <Table2 size={12} strokeWidth={2} />
                <span>
                  {t("表格")} {activeMdTable.table.rows.length}×{activeMdTable.table.headers.length}
                </span>
              </span>
              <button
                type="button"
                className="tool-btn"
                onClick={() =>
                  replaceTableRange(
                    activeMdTable.startOffset,
                    activeMdTable.endOffset,
                    activeMdTable.table,
                    activeMdTable.activeRowIndex,
                    activeMdTable.activeColIndex,
                  )
                }
              >
                {t("对齐此表")}
              </button>
              <button
                type="button"
                className="tool-btn"
                onClick={() => {
                  const targetRow =
                    activeMdTable.activeRowIndex < 0 ? 0 : activeMdTable.activeRowIndex + 1;
                  replaceTableRange(
                    activeMdTable.startOffset,
                    activeMdTable.endOffset,
                    insertMdTableRow(activeMdTable.table, activeMdTable.activeRowIndex, "below"),
                    targetRow,
                    activeMdTable.activeColIndex,
                  );
                }}
              >
                <Plus size={11.5} strokeWidth={2} />
                <span>{t("行")}</span>
              </button>
              <button
                type="button"
                className="tool-btn"
                disabled={activeMdTable.table.rows.length <= 1 || activeMdTable.activeRowIndex < 0}
                onClick={() =>
                  replaceTableRange(
                    activeMdTable.startOffset,
                    activeMdTable.endOffset,
                    deleteMdTableRow(activeMdTable.table, activeMdTable.activeRowIndex),
                    Math.max(0, activeMdTable.activeRowIndex - 1),
                    activeMdTable.activeColIndex,
                  )
                }
              >
                <Trash2 size={11.5} strokeWidth={2} />
                <span>{t("删行")}</span>
              </button>
              <button
                type="button"
                className="tool-btn"
                onClick={() =>
                  replaceTableRange(
                    activeMdTable.startOffset,
                    activeMdTable.endOffset,
                    insertMdTableColumn(
                      activeMdTable.table,
                      activeMdTable.activeColIndex,
                      "right",
                      t("新列"),
                    ),
                    activeMdTable.activeRowIndex,
                    activeMdTable.activeColIndex + 1,
                  )
                }
              >
                <Plus size={11.5} strokeWidth={2} />
                <span>{t("列")}</span>
              </button>
              <button
                type="button"
                className="tool-btn"
                disabled={activeMdTable.table.headers.length <= 1}
                onClick={() =>
                  replaceTableRange(
                    activeMdTable.startOffset,
                    activeMdTable.endOffset,
                    deleteMdTableColumn(activeMdTable.table, activeMdTable.activeColIndex),
                    activeMdTable.activeRowIndex,
                    Math.max(0, activeMdTable.activeColIndex - 1),
                  )
                }
              >
                <Trash2 size={11.5} strokeWidth={2} />
                <span>{t("删列")}</span>
              </button>
              <span className="topbar-divider" aria-hidden="true" />
              {(
                [
                  ["left", AlignLeft, t("左对齐")],
                  ["center", AlignCenter, t("居中对齐")],
                  ["right", AlignRight, t("右对齐")],
                ] as Array<[MdTableAlign, typeof AlignLeft, string]>
              ).map(([align, Icon, label]) => (
                <button
                  key={align}
                  type="button"
                  className={`md-fmt-btn ${
                    activeMdTable.table.alignments[activeMdTable.activeColIndex] === align
                      ? "is-active"
                      : ""
                  }`}
                  title={label}
                  aria-label={label}
                  onClick={() =>
                    replaceTableRange(
                      activeMdTable.startOffset,
                      activeMdTable.endOffset,
                      setMdTableColumnAlign(
                        activeMdTable.table,
                        activeMdTable.activeColIndex,
                        align,
                      ),
                      activeMdTable.activeRowIndex,
                      activeMdTable.activeColIndex,
                    )
                  }
                >
                  <Icon size={12.5} strokeWidth={2} />
                </button>
              ))}
              <button
                type="button"
                className="tool-btn is-active"
                onClick={() => {
                  const view = activeEditorRef.current?.view;
                  const doc = view ? view.state.doc.toString() : lfValueRef.current;
                  setTableModalDraft({
                    startOffset: activeMdTable.startOffset,
                    endOffset: activeMdTable.endOffset,
                    originalTableText: doc.slice(activeMdTable.startOffset, activeMdTable.endOffset),
                    table: {
                      headers: [...activeMdTable.table.headers],
                      alignments: [...activeMdTable.table.alignments],
                      rows: activeMdTable.table.rows.map((r) => [...r]),
                    },
                  });
                }}
              >
                {t("可视化编辑")}
              </button>
            </div>
          )}

          <div className="source-editor-body">
            {bubblePos && (
              <div
                className="md-bubble-menu"
                style={{ top: bubblePos.top, left: bubblePos.left }}
                role="toolbar"
                aria-label={t("Markdown 格式工具栏")}
                onMouseDown={(e) => e.preventDefault()}
              >
                <button
                  type="button"
                  className="md-fmt-btn"
                  title={`${t("粗体")} (Ctrl+B)`}
                  aria-label={t("粗体")}
                  onClick={() => runToolbarEdit((txt, s, e) => wrapMarkdownSelection(txt, s, e, "**", "**", "bold"))}
                >
                  <Bold size={13} strokeWidth={2.2} />
                </button>
                <button
                  type="button"
                  className="md-fmt-btn"
                  title={`${t("斜体")} (Ctrl+I)`}
                  aria-label={t("斜体")}
                  onClick={() => runToolbarEdit((txt, s, e) => wrapMarkdownSelection(txt, s, e, "*", "*", "italic"))}
                >
                  <Italic size={13} strokeWidth={2} />
                </button>
                <button
                  type="button"
                  className="md-fmt-btn"
                  title={`${t("删除线")} (Ctrl+Shift+X)`}
                  aria-label={t("删除线")}
                  onClick={() => runToolbarEdit((txt, s, e) => wrapMarkdownSelection(txt, s, e, "~~", "~~", "text"))}
                >
                  <Strikethrough size={13} strokeWidth={2} />
                </button>
                <button
                  type="button"
                  className="md-fmt-btn"
                  title={t("行内代码")}
                  aria-label={t("行内代码")}
                  onClick={() => runToolbarEdit((txt, s, e) => wrapMarkdownSelection(txt, s, e, "`", "`", "code"))}
                >
                  <Code size={13} strokeWidth={2} />
                </button>
                <button
                  type="button"
                  className="md-fmt-btn"
                  title={`${t("链接")} (Ctrl+K)`}
                  aria-label={t("链接")}
                  onClick={() =>
                    runToolbarEdit((txt, s, e) => insertMarkdownLink(txt, s, e, t("链接文本")))
                  }
                >
                  <Link2 size={13} strokeWidth={2} />
                </button>
              </div>
            )}
            <CodeMirror
              key={filePath ?? "markdown-doc"}
              ref={activeEditorRef}
              value={initialCmDoc}
              height="100%"
              className={`markdown-cm-editor ${showLineNumbers ? "has-line-numbers" : "no-line-numbers"} ${typewriterMode ? "is-typewriter" : ""}`}
              theme="none"
              placeholder={t("开始输入内容…")}
              extensions={cmExtensions}
              basicSetup={cmBasicSetup}
              onCreateEditor={handleCmCreateEditor}
              onChange={handleCmChange}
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
            onDoubleClick={(event) => {
              const rawTarget = event.target as HTMLElement | null;
              if (rawTarget?.closest("input, button, a, summary, select, textarea")) {
                return;
              }
              const target = rawTarget?.closest<HTMLElement>(
                "[data-source-line]",
              );
              if (!target) return;
              const lineNum = Number.parseInt(target.dataset.sourceLine ?? "", 10);
              if (!Number.isFinite(lineNum) || lineNum < 1) return;
              if (viewMode === "preview") {
                pendingPreviewJumpLineRef.current = lineNum;
                onRequestSplitMode?.();
                return;
              }
              const view = activeEditorRef.current?.view;
              if (!view) return;
              const clamped = Math.min(Math.max(1, lineNum), view.state.doc.lines);
              const lineObj = view.state.doc.line(clamped);
              view.dispatch({
                selection: { anchor: lineObj.from },
                effects: EditorView.scrollIntoView(lineObj.from, { y: "center" }),
              });
              view.focus();
            }}
          >
            <MarkdownPreviewArticle
              value={effectivePreviewValue}
              resolvedTheme={resolvedTheme}
              workspaceRoot={workspaceRoot}
              filePath={filePath}
              fastMode={fastMode}
              scrollContainerRef={previewRef}
              previewHandleRef={previewHandleRef}
              precomputedHeadings={docAnalysis.allHeadings}
              precomputedRefLabels={docAnalysis.definedRefLabels}
              onOpenLink={onOpenLink}
              onOpenImage={onOpenImage}
              onToggleTask={handleToggleTask}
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
            <div
              ref={outlineListRef}
              className="markdown-outline-list"
              onScroll={
                outlineVirtualized
                  ? (e) => setOutlineScrollTop(e.currentTarget.scrollTop)
                  : undefined
              }
            >
              {outlineOpen && (
                <>
                  {headings.length > 0 ? (
                    outlineVirtualized ? (() => {
                      const totalHeight = headings.length * OUTLINE_ROW_PITCH;
                      const overscan = 12;
                      const startIdx = Math.max(
                        0,
                        Math.floor(outlineScrollTop / OUTLINE_ROW_PITCH) - overscan,
                      );
                      const endIdx = Math.min(
                        headings.length,
                        Math.ceil((outlineScrollTop + outlineViewportHeight) / OUTLINE_ROW_PITCH) +
                          overscan,
                      );
                      return (
                        <div
                          className="markdown-outline-virtual-viewport"
                          style={{ height: `${totalHeight}px` }}
                        >
                          {headings.slice(startIdx, endIdx).map((item) => {
                            const isActive = item.index === activeHeadingIndex;
                            return (
                              <button
                                key={`${item.index}-${item.line}`}
                                type="button"
                                tabIndex={0}
                                className={`outline-item level-${item.level} ${isActive ? "is-active" : ""}`}
                                style={{ top: `${item.index * OUTLINE_ROW_PITCH}px` }}
                                aria-current={isActive ? "location" : undefined}
                                title={item.text}
                                onClick={() => jumpToHeading(item.index)}
                              >
                                {item.text}
                              </button>
                            );
                          })}
                        </div>
                      );
                    })() : (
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
                            tabIndex={0}
                            className={`outline-item level-${item.level} ${isActive ? "is-active" : ""}`}
                            aria-current={isActive ? "location" : undefined}
                            title={item.text}
                            onClick={() => jumpToHeading(item.index)}
                          >
                            {item.text}
                          </button>
                        );
                      })
                    )
                  ) : (
                    <div className="outline-empty">{t("暂无标题")}</div>
                  )}

                  {filePath && workspaceTree && (
                    <div className="md-backlinks-section">
                      <button
                        type="button"
                        className="md-backlinks-header"
                        onClick={() => setBacklinksOpen((v) => !v)}
                      >
                        {backlinksOpen ? (
                          <ChevronDown size={12.5} strokeWidth={2} />
                        ) : (
                          <ChevronRight size={12.5} strokeWidth={2} />
                        )}
                        <span>
                          {t("反向链接")} ({backlinks.length})
                        </span>
                      </button>
                      {backlinksOpen && (
                        <div className="md-backlinks-list">
                          {backlinks.length === 0 ? (
                            <div className="md-backlinks-empty">
                              {t("暂无其他文档链接到本篇")}
                            </div>
                          ) : (
                            backlinks.map((hit) => (
                              <button
                                key={hit.sourcePath}
                                type="button"
                                className="md-backlink-item"
                                title={hit.excerpt}
                                onClick={() => onOpenBacklink?.(hit.sourcePath, hit.line)}
                              >
                                <span className="md-backlink-name">{hit.sourceName}</span>
                                <span className="md-backlink-line">L{hit.line}</span>
                              </button>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </aside>
        </div>
      )}

      {tableModalDraft && (
        <Modal onClose={() => setTableModalDraft(null)}>
          <div
            className="dialog-card md-table-editor-modal"
            role="dialog"
            aria-modal="true"
            aria-label={t("Markdown 表格可视化编辑")}
          >
            <div className="csv-modal-header">
              <div className="csv-modal-title">
                <Table2 size={15} strokeWidth={2} />
                <h2>{t("Markdown 表格可视化编辑")}</h2>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label={t("关闭")}
                onClick={() => setTableModalDraft(null)}
              >
                <X size={15} strokeWidth={2} />
              </button>
            </div>
            <div className="md-table-editor-body">
              <div className="md-table-editor-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() =>
                    setTableModalDraft((prev) =>
                      prev
                        ? {
                            ...prev,
                            table: insertMdTableRow(prev.table, prev.table.rows.length - 1, "below"),
                          }
                        : null,
                    )
                  }
                >
                  <Plus size={12.5} strokeWidth={2} />
                  <span>{t("添加行")}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() =>
                    setTableModalDraft((prev) =>
                      prev
                        ? {
                            ...prev,
                            table: insertMdTableColumn(
                              prev.table,
                              prev.table.headers.length - 1,
                              "right",
                              t("新列"),
                            ),
                          }
                        : null,
                    )
                  }
                >
                  <Plus size={12.5} strokeWidth={2} />
                  <span>{t("新增列")}</span>
                </button>
              </div>
              <div className="md-table-editor-grid-wrap">
                <table className="md-table-editor-grid">
                  <thead>
                    <tr>
                      {tableModalDraft.table.headers.map((header, cIdx) => (
                        <th key={cIdx}>
                          <div className="md-table-th-cell">
                            <input
                              type="text"
                              className="md-table-cell-input is-header"
                              value={header}
                              onChange={(e) => {
                                const val = e.target.value;
                                setTableModalDraft((prev) => {
                                  if (!prev) return null;
                                  const headers = [...prev.table.headers];
                                  headers[cIdx] = val;
                                  return { ...prev, table: { ...prev.table, headers } };
                                });
                              }}
                            />
                            {tableModalDraft.table.headers.length > 1 && (
                              <button
                                type="button"
                                className="icon-btn icon-btn-sm"
                                title={t("删列")}
                                onClick={() =>
                                  setTableModalDraft((prev) =>
                                    prev ? { ...prev, table: deleteMdTableColumn(prev.table, cIdx) } : null,
                                  )
                                }
                              >
                                <X size={11} strokeWidth={2} />
                              </button>
                            )}
                          </div>
                        </th>
                      ))}
                      <th className="md-table-op-col" />
                    </tr>
                  </thead>
                  <tbody>
                    {tableModalDraft.table.rows.map((row, rIdx) => (
                      <tr key={rIdx}>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx}>
                            <input
                              type="text"
                              className="md-table-cell-input"
                              value={cell}
                              onChange={(e) => {
                                const val = e.target.value;
                                setTableModalDraft((prev) => {
                                  if (!prev) return null;
                                  const rows = prev.table.rows.map((r, ri) =>
                                    ri === rIdx ? r.map((v, ci) => (ci === cIdx ? val : v)) : r,
                                  );
                                  return { ...prev, table: { ...prev.table, rows } };
                                });
                              }}
                            />
                          </td>
                        ))}
                        <td className="md-table-op-col">
                          <button
                            type="button"
                            className="icon-btn icon-btn-sm"
                            disabled={tableModalDraft.table.rows.length <= 1}
                            title={t("删行")}
                            onClick={() =>
                              setTableModalDraft((prev) =>
                                prev ? { ...prev, table: deleteMdTableRow(prev.table, rIdx) } : null,
                              )
                            }
                          >
                            <Trash2 size={12} strokeWidth={1.9} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="csv-modal-footer">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setTableModalDraft(null)}
              >
                {t("取消")}
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  const view = activeEditorRef.current?.view;
                  const doc = view ? view.state.doc.toString() : lfValueRef.current;
                  let start = tableModalDraft.startOffset;
                  let end = tableModalDraft.endOffset;
                  if (doc.slice(start, end) !== tableModalDraft.originalTableText) {
                    const relocated = tableModalDraft.originalTableText
                      ? doc.indexOf(tableModalDraft.originalTableText)
                      : -1;
                    if (relocated < 0) {
                      onNotify?.(t("文档内容在编辑表格期间已变化，已取消写回以免错位覆盖"), "warning");
                      setTableModalDraft(null);
                      return;
                    }
                    start = relocated;
                    end = relocated + tableModalDraft.originalTableText.length;
                  }
                  replaceTableRange(start, end, tableModalDraft.table);
                  setTableModalDraft(null);
                }}
              >
                {t("写回 Markdown")}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
