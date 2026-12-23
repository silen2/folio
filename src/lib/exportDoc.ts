import type { Locale, ResolvedTheme } from "../types/workspace";
import { createSlugAllocator, parseCommonMarkHtmlTagAt } from "./markdownCore";
import { WIKILINK_PROTOCOL } from "./markdownKnowledge";

export type RichTextStylePreset = "tech" | "wechat" | "feishu";

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function cleanArticleForExport(article: HTMLElement): { html: string; text: string } {
  const clone = article.cloneNode(true) as HTMLElement;

  // Strip interactive editor/preview chrome, code language headers, and virtualized spacers
  clone
    .querySelectorAll(
      ".code-block-copy, .md-code-copy, .md-code-header, .mermaid-toolbar, .md-mermaid-toggle, .md-mermaid-loading, .md-image-loading, .frontmatter-toggle-btn, .mermaid-lightbox-backdrop, .md-chunk-placeholder",
    )
    .forEach((node) => node.remove());

  // Neutralize internal folio-wikilink:// links so exported HTML/Rich-Text has no dead custom scheme
  clone.querySelectorAll<HTMLAnchorElement>(`a[href^="${WIKILINK_PROTOCOL}"]`).forEach((anchor) => {
    const span = document.createElement("span");
    span.className = "md-wikilink-export";
    span.textContent = anchor.textContent ?? "";
    anchor.replaceWith(span);
  });

  // Unwrap search highlight <mark> tags so exported documents stay clean
  clone.querySelectorAll("mark.md-search-mark").forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    while (mark.firstChild) {
      parent.insertBefore(mark.firstChild, mark);
    }
    parent.removeChild(mark);
  });

  // Ensure checkboxes carry checked attribute in serialized HTML
  clone.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((input) => {
    if (input.checked) input.setAttribute("checked", "");
    else input.removeAttribute("checked");
    input.setAttribute("disabled", "");
  });

  return {
    html: clone.innerHTML,
    text: clone.textContent?.trim() ?? "",
  };
}

function collectKatexStylesIfNeeded(html: string): string {
  if (!html.includes("katex")) return "";
  const rules: string[] = [];
  try {
    for (const sheet of Array.from(document.styleSheets)) {
      let cssRules: CSSRuleList;
      try {
        cssRules = sheet.cssRules;
      } catch {
        continue;
      }
      for (const rule of Array.from(cssRules)) {
        if (rule.cssText.includes(".katex") || (rule.cssText.startsWith("@font-face") && rule.cssText.includes("KaTeX"))) {
          rules.push(rule.cssText);
        }
      }
    }
  } catch {
    // Ignore restricted stylesheet access.
  }
  return rules.join("\n");
}

function decodeBasicHtmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

function skipHtmlCommentAt(
  html: string,
  ltIdx: number,
  noMoreCloseRef: { value: boolean },
): number {
  if (html[ltIdx + 4] === ">") return ltIdx + 5;
  if (html.startsWith("->", ltIdx + 4)) return ltIdx + 6;
  if (noMoreCloseRef.value) return ltIdx + 4;
  const closeIdx = html.indexOf("-->", ltIdx + 4);
  if (closeIdx < 0) {
    noMoreCloseRef.value = true;
    return ltIdx + 4;
  }
  return closeIdx + 3;
}

/**
 * Extracts visible plain text from rendered heading inner HTML in strictly O(n) time:
 * skips KaTeX `<math>...</math>` duplicates and HTML comments, replaces quote-aware `<img ...>`
 * tags with their `alt` text (properly honoring `>` inside attributes like `title="a > b"`),
 * and strips remaining HTML tags cleanly.
 */
function extractPlainTextFromHeadingInnerHtml(inner: string): string {
  let out = "";
  let cursor = 0;
  let mathDepth = 0;
  const noMoreCommentClose = { value: false };

  while (cursor < inner.length) {
    const ltIdx = inner.indexOf("<", cursor);
    if (ltIdx < 0) {
      if (mathDepth === 0) out += inner.slice(cursor);
      break;
    }
    if (mathDepth === 0) {
      out += inner.slice(cursor, ltIdx);
    }
    if (inner.startsWith("<!--", ltIdx)) {
      cursor = skipHtmlCommentAt(inner, ltIdx, noMoreCommentClose);
      continue;
    }
    const tag = parseCommonMarkHtmlTagAt(inner, ltIdx, { allowNewlines: true });
    if (!tag) {
      if (mathDepth === 0) out += "<";
      cursor = ltIdx + 1;
      continue;
    }
    const name = tag.tagName.toLowerCase();
    if (name === "math") {
      if (tag.kind === "open" && !tag.selfClosing) {
        mathDepth += 1;
      } else if (tag.kind === "close" && mathDepth > 0) {
        mathDepth -= 1;
      }
      cursor = tag.end;
      continue;
    }
    if (mathDepth === 0 && tag.kind === "open" && name === "img") {
      const alt = tag.attrs.get("alt");
      if (alt) out += alt;
    }
    cursor = tag.end;
  }

  return decodeBasicHtmlEntities(out).trim();
}

function hasClassToken(classAttr: string | undefined, token: string): boolean {
  if (!classAttr) return false;
  return classAttr.split(/\s+/).includes(token);
}

interface ScannedHtmlHeading {
  openStart: number;
  openEnd: number;
  level: number;
  existingId: string;
  hasIdAttr: boolean;
  attrsClass: string;
  inner: string;
}

function injectHtmlHeadingIdsAndToc(articleHtml: string): {
  htmlWithIds: string;
  tocNavHtml: string;
} {
  const headings: ScannedHtmlHeading[] = [];
  let cursor = 0;
  let svgDepth = 0;
  let mermaidTagName = "";
  let mermaidDepth = 0;
  const noMoreCommentClose = { value: false };
  const noMoreClose = new Set<string>();

  while (cursor < articleHtml.length) {
    const ltIdx = articleHtml.indexOf("<", cursor);
    if (ltIdx < 0) break;
    if (articleHtml.startsWith("<!--", ltIdx)) {
      cursor = skipHtmlCommentAt(articleHtml, ltIdx, noMoreCommentClose);
      continue;
    }
    const tag = parseCommonMarkHtmlTagAt(articleHtml, ltIdx, { allowNewlines: true });
    if (!tag) {
      cursor = ltIdx + 1;
      continue;
    }
    const name = tag.tagName.toLowerCase();

    if (name === "svg") {
      if (tag.kind === "open" && !tag.selfClosing) svgDepth += 1;
      else if (tag.kind === "close" && svgDepth > 0) svgDepth -= 1;
      cursor = tag.end;
      continue;
    }

    if (mermaidDepth > 0) {
      if (name === mermaidTagName) {
        if (tag.kind === "open" && !tag.selfClosing) mermaidDepth += 1;
        else if (tag.kind === "close") mermaidDepth -= 1;
      }
      cursor = tag.end;
      continue;
    }

    if (
      svgDepth === 0 &&
      tag.kind === "open" &&
      !tag.selfClosing &&
      hasClassToken(tag.attrs.get("class"), "md-mermaid-canvas")
    ) {
      mermaidTagName = name;
      mermaidDepth = 1;
      cursor = tag.end;
      continue;
    }

    if (
      svgDepth === 0 &&
      tag.kind === "open" &&
      !tag.selfClosing &&
      name.length === 2 &&
      name[0] === "h" &&
      name[1] >= "1" &&
      name[1] <= "6" &&
      !noMoreClose.has(name)
    ) {
      let scan = tag.end;
      let closeStart = -1;
      let closeEnd = -1;
      while (scan < articleHtml.length) {
        const innerLt = articleHtml.indexOf("<", scan);
        if (innerLt < 0) break;
        if (articleHtml.startsWith("<!--", innerLt)) {
          scan = skipHtmlCommentAt(articleHtml, innerLt, noMoreCommentClose);
          continue;
        }
        const innerTag = parseCommonMarkHtmlTagAt(articleHtml, innerLt, { allowNewlines: true });
        if (!innerTag) {
          scan = innerLt + 1;
          continue;
        }
        if (innerTag.kind === "close" && innerTag.tagName.toLowerCase() === name) {
          closeStart = innerLt;
          closeEnd = innerTag.end;
          break;
        }
        scan = innerTag.end;
      }
      if (closeStart >= 0) {
        headings.push({
          openStart: ltIdx,
          openEnd: tag.end,
          level: Number(name[1]),
          existingId: tag.attrs.get("id") ?? "",
          hasIdAttr: tag.attrs.has("id"),
          attrsClass: tag.attrs.get("class") ?? "",
          inner: articleHtml.slice(tag.end, closeStart),
        });
        cursor = closeEnd;
        continue;
      }
      noMoreClose.add(name);
    }

    cursor = tag.end;
  }

  const tocItems: { level: number; id: string; text: string }[] = [];
  const allocSlug = createSlugAllocator(true);

  // Pass 1: Reserve all pre-existing heading IDs so newly allocated slugs never collide.
  for (const h of headings) {
    if (h.existingId) allocSlug.reserve(h.existingId);
  }

  // Pass 2: Inject missing IDs and collect TOC items in document order.
  let htmlWithIds = "";
  let outCursor = 0;
  for (const h of headings) {
    const plain = extractPlainTextFromHeadingInnerHtml(h.inner);
    if (!plain) continue;
    const id = h.existingId || allocSlug(plain);
    const isHiddenFootnoteHeading =
      /\bsr-only\b/i.test(h.attrsClass) || h.existingId === "footnote-label";
    if (h.level <= 3 && !isHiddenFootnoteHeading) {
      tocItems.push({ level: h.level, id, text: plain });
    }
    if (!h.existingId) {
      if (h.hasIdAttr) {
        const openTag = articleHtml.slice(h.openStart, h.openEnd);
        // Quote-aware attribute scan so words like `id` inside `title="the id value"` are never mutated
        let replacedOpen = openTag;
        const nameEndMatch = /^<h[1-6]\b/i.exec(openTag);
        let pos = nameEndMatch ? nameEndMatch[0].length : 0;
        const tagLen = openTag.length;
        while (pos < tagLen) {
          while (pos < tagLen && /\s/.test(openTag[pos])) pos += 1;
          if (pos >= tagLen || openTag[pos] === ">" || openTag[pos] === "/") break;
          const attrStart = pos;
          while (pos < tagLen && !/[\s=/>]/.test(openTag[pos])) pos += 1;
          const attrName = openTag.slice(attrStart, pos);
          let wsAfterName = pos;
          while (wsAfterName < tagLen && /\s/.test(openTag[wsAfterName])) wsAfterName += 1;
          let attrEnd = pos;
          if (wsAfterName < tagLen && openTag[wsAfterName] === "=") {
            let valPos = wsAfterName + 1;
            while (valPos < tagLen && /\s/.test(openTag[valPos])) valPos += 1;
            if (valPos < tagLen && (openTag[valPos] === '"' || openTag[valPos] === "'")) {
              const q = openTag[valPos];
              const closeQ = openTag.indexOf(q, valPos + 1);
              attrEnd = closeQ >= 0 ? closeQ + 1 : tagLen;
            } else {
              while (valPos < tagLen && !/[\s>]/.test(openTag[valPos])) valPos += 1;
              attrEnd = valPos;
            }
          }
          if (attrName.toLowerCase() === "id") {
            replacedOpen =
              openTag.slice(0, attrStart) + `id="${escapeHtml(id)}"` + openTag.slice(attrEnd);
            break;
          }
          pos = attrEnd;
        }
        htmlWithIds += articleHtml.slice(outCursor, h.openStart) + replacedOpen;
        outCursor = h.openEnd;
      } else {
        const insertAt = h.openEnd - 1;
        htmlWithIds += articleHtml.slice(outCursor, insertAt);
        htmlWithIds += ` id="${escapeHtml(id)}"`;
        outCursor = insertAt;
      }
    }
  }
  htmlWithIds += articleHtml.slice(outCursor);

  if (tocItems.length < 2) {
    return { htmlWithIds, tocNavHtml: "" };
  }

  const listHtml = tocItems
    .map(
      (item) =>
        `<a class="folio-toc-link lv-${item.level}" href="#${escapeHtml(item.id)}">${escapeHtml(item.text)}</a>`,
    )
    .join("\n        ");

  return {
    htmlWithIds,
    tocNavHtml: `<aside class="folio-toc" aria-label="Table of Contents">
      <div class="folio-toc-title">TOC</div>
      <nav class="folio-toc-list">
        ${listHtml}
      </nav>
    </aside>`,
  };
}

const THEME_PALETTES: Record<
  ResolvedTheme,
  { bg: string; surface: string; codeBg: string; text: string; secondary: string; border: string; accent: string }
> = {
  light: {
    bg: "#ffffff",
    surface: "#f7f8fb",
    codeBg: "#f6f8fb",
    text: "#14171f",
    secondary: "#4e5666",
    border: "rgba(15, 23, 42, 0.1)",
    accent: "#2563eb",
  },
  paper: {
    bg: "#faf7f1",
    surface: "#f4efe5",
    codeBg: "#f2ece1",
    text: "#241f19",
    secondary: "#5e5447",
    border: "rgba(66, 51, 32, 0.14)",
    accent: "#2a5b8c",
  },
  dark: {
    bg: "#16191f",
    surface: "#1e222b",
    codeBg: "#111419",
    text: "#e6eaf2",
    secondary: "#a1aab9",
    border: "rgba(255, 255, 255, 0.1)",
    accent: "#60a5fa",
  },
};

export function buildStandaloneHtmlDocument(
  title: string,
  articleHtml: string,
  theme: ResolvedTheme = "light",
  locale: Locale = "zh-CN",
): string {
  const p = THEME_PALETTES[theme];
  const katexCss = collectKatexStylesIfNeeded(articleHtml);
  const { htmlWithIds, tocNavHtml } = injectHtmlHeadingIdsAndToc(articleHtml);

  return `<!doctype html>
<html lang="${locale}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root { color-scheme: ${theme === "dark" ? "dark" : "light"}; }
    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body {
      margin: 0;
      padding: 40px 24px 72px;
      background: ${p.bg};
      color: ${p.text};
      font-family: "SF Pro Text", "Segoe UI Variable Text", "Inter", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif;
      font-size: 15.5px;
      line-height: 1.8;
    }
    .folio-export-layout {
      max-width: ${tocNavHtml ? "1060px" : "780px"};
      margin: 0 auto;
      display: flex;
      gap: 32px;
      align-items: flex-start;
    }
    .folio-toc {
      position: sticky;
      top: 28px;
      width: 224px;
      flex-shrink: 0;
      max-height: calc(100vh - 56px);
      overflow-y: auto;
      padding: 14px 12px;
      border-radius: 10px;
      border: 1px solid ${p.border};
      background: ${p.surface};
      font-size: 13px;
    }
    .folio-toc-title {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: ${p.secondary};
      margin-bottom: 8px;
    }
    .folio-toc-list { display: flex; flex-direction: column; gap: 4px; }
    .folio-toc-link {
      color: ${p.secondary};
      text-decoration: none;
      line-height: 1.45;
      padding: 2px 4px;
      border-radius: 4px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .folio-toc-link:hover { color: ${p.accent}; background: ${p.bg}; text-decoration: none; }
    .folio-toc-link.lv-2 { padding-left: 12px; }
    .folio-toc-link.lv-3 { padding-left: 22px; font-size: 12px; }
    article { flex: 1; min-width: 0; max-width: 780px; margin: 0 auto; }
    h1, h2, h3, h4 { color: ${p.text}; line-height: 1.35; letter-spacing: -0.02em; margin: 1.6em 0 0.6em; }
    h1 { font-size: 2em; padding-bottom: 0.35em; border-bottom: 1px solid ${p.border}; }
    h2 { font-size: 1.48em; }
    h3 { font-size: 1.2em; }
    p, ul, ol, blockquote, table, pre { margin: 0 0 1.05em; }
    a { color: ${p.accent}; text-decoration: none; }
    a:hover { text-decoration: underline; }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }
    .footnotes {
      margin-top: 2.2em;
      padding-top: 1em;
      border-top: 1px solid ${p.border};
      font-size: 0.9em;
      color: ${p.secondary};
    }
    .footnotes > h2#footnote-label,
    .footnotes > h2.sr-only {
      position: static;
      width: auto;
      height: auto;
      margin: 0 0 0.6em;
      padding: 0;
      overflow: visible;
      clip: auto;
      font-size: 0.85em;
      font-weight: 600;
      letter-spacing: 0.04em;
      color: ${p.secondary};
      border: 0;
    }
    .footnotes ol { margin: 0; padding-left: 1.5em; }
    .footnotes li { margin: 0.35em 0; }
    .footnotes li p { margin: 0 0 0.4em; }
    code {
      font-family: "JetBrains Mono", "Cascadia Code", Consolas, monospace;
      font-size: 0.88em;
      padding: 2px 5px;
      border-radius: 5px;
      background: ${p.codeBg};
      border: 1px solid ${p.border};
    }
    .code-block-card, .md-code-card {
      margin: 1.1em 0;
      border-radius: 10px;
      border: 1px solid ${p.border};
      background: ${p.codeBg};
      overflow: hidden;
    }
    .code-block-header, .md-code-header {
      padding: 7px 12px;
      font-size: 11.5px;
      font-family: "JetBrains Mono", Consolas, monospace;
      color: ${p.secondary};
      background: ${p.surface};
      border-bottom: 1px solid ${p.border};
    }
    pre {
      margin: 0;
      padding: 14px 16px;
      overflow-x: auto;
      background: ${p.codeBg};
      border-radius: 8px;
      line-height: 1.6;
    }
    pre code { border: 0; padding: 0; background: transparent; }
    blockquote {
      margin-left: 0;
      padding: 10px 16px;
      border-left: 3px solid ${p.accent};
      background: ${p.surface};
      color: ${p.secondary};
      border-radius: 0 8px 8px 0;
    }
    table { width: 100%; border-collapse: collapse; }
    th, td { padding: 8px 12px; border: 1px solid ${p.border}; text-align: left; }
    th { background: ${p.surface}; font-weight: 600; }
    img, svg { max-width: 100%; height: auto; border-radius: 8px; }
    hr { border: 0; border-top: 1px solid ${p.border}; margin: 1.8em 0; }
    .frontmatter-card {
      margin: 0 0 24px;
      padding: 12px 16px;
      border-radius: 10px;
      border: 1px solid ${p.border};
      background: ${p.surface};
      font-size: 13px;
    }
    .frontmatter-row { display: flex; gap: 10px; padding: 3px 0; }
    .frontmatter-key { color: ${p.secondary}; min-width: 84px; font-weight: 600; }
    .frontmatter-tag {
      display: inline-block;
      padding: 1px 8px;
      margin-right: 6px;
      border-radius: 999px;
      border: 1px solid ${p.border};
      background: ${p.bg};
      font-size: 12px;
    }
    .md-alert {
      margin: 1.1em 0;
      padding: 12px 16px;
      border-left: 3.5px solid ${p.accent};
      border-radius: 0 8px 8px 0;
      background: ${p.surface};
    }
    .md-alert-title {
      display: flex;
      align-items: center;
      gap: 6px;
      font-weight: 700;
      font-size: 0.92em;
      margin-bottom: 6px;
      color: ${p.accent};
    }
    .md-alert.is-tip { border-left-color: #16a34a; }
    .md-alert.is-tip .md-alert-title { color: #16a34a; }
    .md-alert.is-important { border-left-color: #7c3aed; }
    .md-alert.is-important .md-alert-title { color: #7c3aed; }
    .md-alert.is-warning { border-left-color: #d97706; }
    .md-alert.is-warning .md-alert-title { color: #d97706; }
    .md-alert.is-caution { border-left-color: #dc2626; }
    .md-alert.is-caution .md-alert-title { color: #dc2626; }
    .hljs-keyword, .hljs-selector-tag, .hljs-built_in { color: ${theme === "dark" ? "#c084fc" : "#7c3aed"}; }
    .hljs-string, .hljs-attr, .hljs-addition { color: ${theme === "dark" ? "#86efac" : "#15803d"}; }
    .hljs-number, .hljs-literal, .hljs-type { color: ${theme === "dark" ? "#fbbf24" : "#b45309"}; }
    .hljs-comment, .hljs-quote { color: ${p.secondary}; font-style: italic; }
    .hljs-title, .hljs-function, .hljs-section { color: ${p.accent}; }
    @media (max-width: 860px) {
      .folio-toc { display: none; }
    }
    @media print {
      :root { color-scheme: light; }
      body { padding: 0; background: #ffffff; color: #14171f; }
      .folio-toc { display: none; }
      article { max-width: 100%; }
      h1, h2, h3, h4, h5, h6 { color: #14171f; break-after: avoid; }
      h1 { border-bottom-color: rgba(15, 23, 42, 0.14); }
      a { color: #1d4ed8; }
      code, pre, .code-block-card, .md-code-card {
        background: #f6f8fb;
        color: #14171f;
        border-color: rgba(15, 23, 42, 0.14);
      }
      .code-block-header, .md-code-header, th, blockquote, .frontmatter-card, .md-alert {
        background: #f7f8fb;
        color: #14171f;
        border-color: rgba(15, 23, 42, 0.14);
      }
      .frontmatter-key { color: #4e5666; }
      .frontmatter-tag { background: #ffffff; color: #14171f; border-color: rgba(15, 23, 42, 0.16); }
      th, td { border-color: rgba(15, 23, 42, 0.14); }
      hr { border-top-color: rgba(15, 23, 42, 0.16); }
      .hljs-keyword, .hljs-selector-tag, .hljs-built_in { color: #7c3aed; }
      .hljs-string, .hljs-attr, .hljs-addition { color: #15803d; }
      .hljs-number, .hljs-literal, .hljs-type { color: #b45309; }
      .hljs-comment, .hljs-quote { color: #4e5666; }
      .hljs-title, .hljs-function, .hljs-section { color: #1d4ed8; }
      pre, table, blockquote, img, .md-code-card, .md-alert { break-inside: avoid; }
      .md-mermaid-canvas svg { filter: ${theme === "dark" ? "invert(0.92) hue-rotate(180deg)" : "none"}; }
    }
    ${katexCss}
  </style>
</head>
<body>
  <div class="folio-export-layout">
    ${tocNavHtml}
    <article>
${htmlWithIds}
    </article>
  </div>
</body>
</html>`;
}

export function applyRichTextPresetHtml(html: string, preset: RichTextStylePreset): string {
  const styles: Record<
    RichTextStylePreset,
    { font: string; text: string; accent: string; quoteBg: string; codeBg: string; h2Border: string }
  > = {
    tech: {
      font: "system-ui, -apple-system, 'Segoe UI', 'PingFang SC', sans-serif",
      text: "#1e293b",
      accent: "#2563eb",
      quoteBg: "#f8fafc",
      codeBg: "#f1f5f9",
      h2Border: "1px solid #e2e8f0",
    },
    wechat: {
      font: "'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif",
      text: "#2c2a29",
      accent: "#07c160",
      quoteBg: "#f6faf7",
      codeBg: "#f7f5f0",
      h2Border: "2px solid #07c160",
    },
    feishu: {
      font: "'Inter', 'PingFang SC', 'Microsoft YaHei UI', sans-serif",
      text: "#1f2329",
      accent: "#3370ff",
      quoteBg: "#f0f4ff",
      codeBg: "#f5f6f7",
      h2Border: "1px solid #dee0e3",
    },
  };
  const s = styles[preset];
  const container = document.createElement("div");
  container.innerHTML = html;

  const isInsideSvgDiagram = (el: Element) => Boolean(el.closest("svg, .md-mermaid-canvas"));

  container.querySelectorAll("h1").forEach((el) => {
    if (isInsideSvgDiagram(el)) return;
    (el as HTMLElement).style.cssText = `font-size:22px;font-weight:700;color:${s.text};margin:18px 0 12px;padding-bottom:6px;border-bottom:${s.h2Border};`;
  });
  container.querySelectorAll("h2").forEach((el) => {
    if (isInsideSvgDiagram(el)) return;
    if (el.classList.contains("sr-only") || el.id === "footnote-label") {
      (el as HTMLElement).style.cssText = `font-size:13px;font-weight:600;color:#64748b;margin:16px 0 6px;padding-top:10px;border-top:1px solid #e2e8f0;`;
      return;
    }
    (el as HTMLElement).style.cssText = `font-size:18px;font-weight:700;color:${s.text};margin:18px 0 10px;padding-left:10px;border-left:4px solid ${s.accent};`;
  });
  container.querySelectorAll("h3").forEach((el) => {
    if (isInsideSvgDiagram(el)) return;
    (el as HTMLElement).style.cssText = `font-size:16px;font-weight:600;color:${s.text};margin:14px 0 8px;`;
  });
  container.querySelectorAll("p").forEach((el) => {
    if (isInsideSvgDiagram(el)) return;
    (el as HTMLElement).style.cssText = `font-size:15px;line-height:1.8;color:${s.text};margin:0 0 12px;`;
  });
  container.querySelectorAll("blockquote").forEach((el) => {
    if (isInsideSvgDiagram(el)) return;
    if (el.classList.contains("md-alert")) return;
    (el as HTMLElement).style.cssText = `margin:12px 0;padding:10px 14px;border-left:3px solid ${s.accent};background:${s.quoteBg};color:#4b5563;border-radius:0 6px 6px 0;`;
  });
  const alertColors: Record<string, string> = {
    "is-note": s.accent,
    "is-tip": "#16a34a",
    "is-important": "#7c3aed",
    "is-warning": "#d97706",
    "is-caution": "#dc2626",
  };
  container.querySelectorAll(".md-alert").forEach((el) => {
    if (isInsideSvgDiagram(el)) return;
    const matchedCls = Object.keys(alertColors).find((cls) => el.classList.contains(cls));
    const color = matchedCls ? alertColors[matchedCls] : s.accent;
    (el as HTMLElement).style.cssText = `margin:12px 0;padding:10px 14px;border-left:3.5px solid ${color};background:${s.quoteBg};color:${s.text};border-radius:0 6px 6px 0;`;
    const titleEl = el.querySelector(".md-alert-title") as HTMLElement | null;
    if (titleEl) {
      titleEl.style.cssText = `font-weight:700;font-size:14px;color:${color};margin-bottom:6px;`;
    }
  });
  container.querySelectorAll(".frontmatter-card").forEach((el) => {
    if (isInsideSvgDiagram(el)) return;
    (el as HTMLElement).style.cssText = `margin:0 0 16px;padding:10px 14px;border:1px solid #e5e7eb;background:${s.quoteBg};border-radius:8px;font-size:13px;color:${s.text};`;
  });
  container.querySelectorAll("a").forEach((el) => {
    if (isInsideSvgDiagram(el)) return;
    (el as HTMLElement).style.cssText = `color:${s.accent};text-decoration:none;`;
  });
  container.querySelectorAll("code").forEach((el) => {
    if (isInsideSvgDiagram(el)) return;
    if (el.parentElement?.tagName === "PRE") return;
    (el as HTMLElement).style.cssText = `font-family:Consolas,Menlo,monospace;font-size:13px;background:${s.codeBg};color:${s.accent};padding:2px 5px;border-radius:4px;`;
  });
  container.querySelectorAll("pre").forEach((el) => {
    if (isInsideSvgDiagram(el)) return;
    (el as HTMLElement).style.cssText = `font-family:Consolas,Menlo,monospace;font-size:13px;line-height:1.6;background:${s.codeBg};padding:12px 14px;border-radius:8px;overflow-x:auto;margin:12px 0;`;
  });
  container.querySelectorAll("table").forEach((el) => {
    if (isInsideSvgDiagram(el)) return;
    (el as HTMLElement).style.cssText = "width:100%;border-collapse:collapse;margin:12px 0;font-size:14px;";
  });
  container.querySelectorAll("th, td").forEach((el) => {
    if (isInsideSvgDiagram(el)) return;
    const htmlEl = el as HTMLElement;
    const align = htmlEl.style.textAlign || el.getAttribute("align") || "left";
    htmlEl.style.cssText = `border:1px solid #e5e7eb;padding:7px 10px;text-align:${align};`;
  });
  container.querySelectorAll("th").forEach((el) => {
    if (isInsideSvgDiagram(el)) return;
    (el as HTMLElement).style.backgroundColor = s.codeBg;
    (el as HTMLElement).style.fontWeight = "600";
  });
  // Ensure Mermaid SVGs copied from dark theme remain visible on light rich-text paste surfaces
  container.querySelectorAll(".md-mermaid-canvas").forEach((el) => {
    const htmlEl = el as HTMLElement;
    if (document.documentElement.dataset.theme === "dark") {
      htmlEl.style.backgroundColor = "#14171c";
      htmlEl.style.padding = "12px";
      htmlEl.style.borderRadius = "8px";
    }
  });

  return `<section style="font-family:${s.font};color:${s.text};line-height:1.8;">${container.innerHTML}</section>`;
}

export async function copyArticleAsRichText(
  article: HTMLElement,
  preset: RichTextStylePreset = "tech",
): Promise<void> {
  const { html, text } = cleanArticleForExport(article);
  const styledHtml = applyRichTextPresetHtml(html, preset);
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.write === "function" &&
    typeof ClipboardItem !== "undefined"
  ) {
    const htmlBlob = new Blob([styledHtml], { type: "text/html" });
    const textBlob = new Blob([text], { type: "text/plain" });
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": htmlBlob,
        "text/plain": textBlob,
      }),
    ]);
    return;
  }
  await navigator.clipboard.writeText(text);
}
