import { useEffect, useState } from "react";
import { AlertTriangle, Check, Code2, Copy, GitBranch } from "lucide-react";
import type { ResolvedTheme } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";

type MermaidApi = (typeof import("mermaid"))["default"];

let mermaidLoader: Promise<MermaidApi> | null = null;
let renderQueue: Promise<unknown> = Promise.resolve();
let renderCounter = 0;

function loadMermaid(): Promise<MermaidApi> {
  if (!mermaidLoader) {
    mermaidLoader = import("mermaid").then((mod) => mod.default);
  }
  return mermaidLoader;
}

function mermaidConfigForTheme(resolvedTheme: ResolvedTheme) {
  if (resolvedTheme === "dark") {
    return {
      theme: "dark" as const,
      themeVariables: {
        background: "transparent",
        primaryColor: "#1e293b",
        primaryTextColor: "#eef0f4",
        primaryBorderColor: "#60a5fa",
        lineColor: "#94a3b8",
        secondaryColor: "#19202d",
        tertiaryColor: "#14171c",
        fontFamily: "var(--font-sans)",
      },
    };
  }
  if (resolvedTheme === "paper") {
    return {
      theme: "base" as const,
      themeVariables: {
        background: "transparent",
        primaryColor: "#f4efe5",
        primaryTextColor: "#241f19",
        primaryBorderColor: "#2a5b8c",
        lineColor: "#5e5447",
        secondaryColor: "#eee8dc",
        tertiaryColor: "#faf7f1",
        fontFamily: "var(--font-sans)",
      },
    };
  }
  return {
    theme: "default" as const,
    themeVariables: {
      background: "transparent",
      primaryColor: "#eff6ff",
      primaryTextColor: "#14171f",
      primaryBorderColor: "#2563eb",
      lineColor: "#4e5666",
      fontFamily: "var(--font-sans)",
    },
  };
}

async function renderMermaidSvg(
  code: string,
  resolvedTheme: ResolvedTheme,
): Promise<string> {
  const task = renderQueue.then(async () => {
    const mermaid = await loadMermaid();
    const id = `folio-mermaid-${++renderCounter}`;
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      suppressErrorRendering: true,
      ...mermaidConfigForTheme(resolvedTheme),
    });
    try {
      const { svg } = await mermaid.render(id, code);
      return svg;
    } finally {
      // Remove any temporary container Mermaid may leave behind on parse errors
      document.getElementById(`d${id}`)?.remove();
    }
  });
  renderQueue = task.catch(() => {});
  return task;
}

export interface MermaidBlockProps {
  code: string;
  resolvedTheme: ResolvedTheme;
  t: Translator;
}

export function MermaidBlock({ code, resolvedTheme, t }: MermaidBlockProps) {
  const [svg, setSvg] = useState<string>("");
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [showSource, setShowSource] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const trimmed = code.trim();
    if (!trimmed) {
      setSvg("");
      setError(undefined);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    const delay = svg ? 200 : 0;
    const timer = window.setTimeout(() => {
      void renderMermaidSvg(trimmed, resolvedTheme)
        .then((rendered) => {
          if (cancelled) return;
          setSvg(rendered);
          setError(undefined);
          setLoading(false);
        })
        .catch((reason) => {
          if (cancelled) return;
          const message =
            reason instanceof Error ? reason.message : String(reason);
          setError(message);
          setLoading(false);
        });
    }, delay);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // Intentionally omit `svg` from deps so debounce triggers only on code/theme updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, resolvedTheme]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className={`md-code-card md-mermaid-card ${error ? "has-error" : ""}`}>
      <div className="md-code-header">
        <span className="md-code-lang">mermaid</span>
        <div className="md-code-actions">
          <div className="md-mermaid-toggle" role="group" aria-label="Mermaid">
            <button
              type="button"
              className={`md-mermaid-tab ${!showSource ? "is-active" : ""}`}
              onClick={() => setShowSource(false)}
            >
              <GitBranch size={12} strokeWidth={1.9} />
              <span>{t("图表")}</span>
            </button>
            <button
              type="button"
              className={`md-mermaid-tab ${showSource ? "is-active" : ""}`}
              onClick={() => setShowSource(true)}
            >
              <Code2 size={12} strokeWidth={1.9} />
              <span>{t("源码")}</span>
            </button>
          </div>
          <button
            type="button"
            className="md-code-copy"
            onClick={() => void handleCopy()}
          >
            {copied ? (
              <Check size={12.5} strokeWidth={2.2} />
            ) : (
              <Copy size={12.5} strokeWidth={1.9} />
            )}
            <span>{t(copied ? "已复制" : "复制")}</span>
          </button>
        </div>
      </div>

      {showSource ? (
        <pre>
          <code className="language-mermaid">{code}</code>
        </pre>
      ) : error ? (
        <div className="md-mermaid-error">
          <div className="md-mermaid-error-banner">
            <AlertTriangle size={13.5} strokeWidth={2} />
            <span>{t("Mermaid 语法暂无法渲染")}</span>
          </div>
          <pre>
            <code className="language-mermaid">{code}</code>
          </pre>
        </div>
      ) : svg ? (
        <div
          className="md-mermaid-canvas"
          role="img"
          aria-label={t("Mermaid 图表")}
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <div className="md-mermaid-loading">
          {loading ? t("正在渲染图表…") : ""}
        </div>
      )}
    </div>
  );
}
