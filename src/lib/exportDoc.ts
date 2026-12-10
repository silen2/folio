import type { Locale, ResolvedTheme } from "../types/workspace";

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function cleanArticleForExport(article: HTMLElement): { html: string; text: string } {
  const clone = article.cloneNode(true) as HTMLElement;

  // Strip interactive editor/preview chrome buttons
  clone
    .querySelectorAll(
      ".code-block-copy, .md-code-copy, .mermaid-toolbar, .md-image-loading, .frontmatter-toggle-btn",
    )
    .forEach((node) => node.remove());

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
        if (rule.cssText.includes(".katex")) {
          rules.push(rule.cssText);
        }
      }
    }
  } catch {
    // Ignore restricted stylesheet access.
  }
  return rules.join("\n");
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

  return `<!doctype html>
<html lang="${locale}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root { color-scheme: ${theme === "dark" ? "dark" : "light"}; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 40px 24px 72px;
      background: ${p.bg};
      color: ${p.text};
      font-family: "SF Pro Text", "Segoe UI Variable Text", "Inter", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif;
      font-size: 15.5px;
      line-height: 1.8;
    }
    article { max-width: 780px; margin: 0 auto; }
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
    .code-block-card {
      margin: 1.1em 0;
      border-radius: 10px;
      border: 1px solid ${p.border};
      background: ${p.codeBg};
      overflow: hidden;
    }
    .code-block-header {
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
    @media print {
      body { padding: 0; background: #ffffff; color: #14171f; }
      article { max-width: 100%; }
      pre, table, blockquote, img { break-inside: avoid; }
      h1, h2, h3 { break-after: avoid; }
    }
    ${katexCss}
  </style>
</head>
<body>
  <article>
${articleHtml}
  </article>
</body>
</html>`;
}

export async function copyArticleAsRichText(article: HTMLElement): Promise<void> {
  const { html, text } = cleanArticleForExport(article);
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.write === "function" &&
    typeof ClipboardItem !== "undefined"
  ) {
    const htmlBlob = new Blob([html], { type: "text/html" });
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
