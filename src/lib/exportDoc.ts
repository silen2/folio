import type { Locale, ResolvedTheme } from "../types/workspace";
import { createSlugAllocator } from "./markdownCore";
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

  // Strip interactive editor/preview chrome & code language headers
  clone
    .querySelectorAll(
      ".code-block-copy, .md-code-copy, .md-code-header, .mermaid-toolbar, .md-mermaid-toggle, .md-image-loading, .frontmatter-toggle-btn, .mermaid-lightbox-backdrop",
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

function injectHtmlHeadingIdsAndToc(articleHtml: string): {
  htmlWithIds: string;
  tocNavHtml: string;
} {
  const tocItems: { level: number; id: string; text: string }[] = [];
  const allocSlug = createSlugAllocator(true);

  // Pass 1: Reserve all pre-existing heading IDs so newly allocated slugs never collide.
  const headingTagRe = /<h([1-6])([^>]*)>([\s\S]*?)<\/h\1>/gi;
  let preMatch: RegExpExecArray | null;
  while ((preMatch = headingTagRe.exec(articleHtml)) !== null) {
    const existingId = preMatch[2].match(/\sid\s*=\s*["']([^"']+)["']/i)?.[1];
    if (existingId) allocSlug.reserve(existingId);
  }

  const htmlWithIds = articleHtml.replace(
    /<h([1-6])([^>]*)>([\s\S]*?)<\/h\1>/gi,
    (match, levelStr: string, attrs: string, inner: string) => {
      // Strip KaTeX MathML duplicate (<math>...</math>), extract <img alt>, then strip remaining tags
      const cleanedInner = inner
        .replace(/<math\b[^>]*>[\s\S]*?<\/math>/gi, "")
        .replace(/<img\b[^>]*?\balt\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>/gi, "$1$2");
      const plain = decodeBasicHtmlEntities(cleanedInner.replace(/<[^>]+>/g, "").trim());
      if (!plain) return match;
      const existingId = attrs.match(/\sid\s*=\s*["']([^"']+)["']/i)?.[1];
      const id = existingId || allocSlug(plain);
      const level = Number(levelStr);
      const isHiddenFootnoteHeading =
        /\bsr-only\b/i.test(attrs) || existingId === "footnote-label";
      if (level <= 3 && !isHiddenFootnoteHeading) {
        tocItems.push({ level, id, text: plain });
      }
      if (existingId) return match;
      return `<h${levelStr}${attrs} id="${escapeHtml(id)}">${inner}</h${levelStr}>`;
    },
  );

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
      body { padding: 0; background: #ffffff; color: #14171f; }
      .folio-toc { display: none; }
      article { max-width: 100%; }
      pre, table, blockquote, img, .md-code-card, .md-alert { break-inside: avoid; }
      h1, h2, h3, h4 { break-after: avoid; }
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
    (el as HTMLElement).style.cssText = `margin:12px 0;padding:10px 14px;border-left:3px solid ${s.accent};background:${s.quoteBg};color:#4b5563;border-radius:0 6px 6px 0;`;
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
