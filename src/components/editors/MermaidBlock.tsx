import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  GitBranch,
  Image as ImageIcon,
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import type { ResolvedTheme } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { saveExportedBinaryFile, saveExportedTextFile } from "../../lib/desktop";

type MermaidApi = (typeof import("mermaid"))["default"];

let mermaidLoader: Promise<MermaidApi> | null = null;
let renderQueue: Promise<unknown> = Promise.resolve();
let renderCounter = 0;

function loadMermaid(): Promise<MermaidApi> {
  if (!mermaidLoader) {
    mermaidLoader = import("mermaid")
      .then((mod) => mod.default)
      .catch((err) => {
        mermaidLoader = null;
        throw err;
      });
  }
  return mermaidLoader;
}

const MERMAID_FONT_STACK =
  '"Inter", "SF Pro Text", "Segoe UI Variable Text", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif';

function mermaidConfigForTheme(resolvedTheme: ResolvedTheme, htmlLabels = true) {
  if (resolvedTheme === "dark") {
    return {
      theme: "dark" as const,
      htmlLabels,
      flowchart: { htmlLabels },
      class: { htmlLabels },
      themeVariables: {
        background: "transparent",
        primaryColor: "#1e293b",
        primaryTextColor: "#eef0f4",
        primaryBorderColor: "#60a5fa",
        lineColor: "#94a3b8",
        secondaryColor: "#19202d",
        tertiaryColor: "#14171c",
        fontFamily: MERMAID_FONT_STACK,
      },
    };
  }
  if (resolvedTheme === "paper") {
    return {
      theme: "base" as const,
      htmlLabels,
      flowchart: { htmlLabels },
      class: { htmlLabels },
      themeVariables: {
        background: "transparent",
        primaryColor: "#f4efe5",
        primaryTextColor: "#241f19",
        primaryBorderColor: "#2a5b8c",
        lineColor: "#5e5447",
        secondaryColor: "#eee8dc",
        tertiaryColor: "#faf7f1",
        fontFamily: MERMAID_FONT_STACK,
      },
    };
  }
  return {
    theme: "default" as const,
    htmlLabels,
    flowchart: { htmlLabels },
    class: { htmlLabels },
    themeVariables: {
      background: "transparent",
      primaryColor: "#eff6ff",
      primaryTextColor: "#14171f",
      primaryBorderColor: "#2563eb",
      lineColor: "#4e5666",
      fontFamily: MERMAID_FONT_STACK,
    },
  };
}

async function renderMermaidSvg(
  code: string,
  resolvedTheme: ResolvedTheme,
  options?: { htmlLabels?: boolean },
): Promise<string> {
  const htmlLabels = options?.htmlLabels ?? true;
  const task = renderQueue.then(async () => {
    const mermaid = await loadMermaid();
    const id = `folio-mermaid-${++renderCounter}`;
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      suppressErrorRendering: true,
      ...mermaidConfigForTheme(resolvedTheme, htmlLabels),
    });
    try {
      const { svg } = await mermaid.render(id, code);
      return svg;
    } finally {
      document.getElementById(`d${id}`)?.remove();
    }
  });
  renderQueue = task.catch(() => {});
  return task;
}

function namespaceSvgIds(svgMarkup: string, prefix: string): string {
  const ids = new Set<string>();
  const idRe = /\bid="([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = idRe.exec(svgMarkup)) !== null) {
    ids.add(m[1]);
  }
  if (ids.size === 0) return svgMarkup;

  let out = svgMarkup
    .replace(/\bid="([^"]+)"/g, (whole, id: string) =>
      ids.has(id) ? `id="${prefix}${id}"` : whole,
    )
    .replace(/url\(\s*(["']?)#([^)"'\s]+)\1\s*\)/g, (whole, quote: string, id: string) =>
      ids.has(id) ? `url(${quote}#${prefix}${id}${quote})` : whole,
    )
    .replace(
      /(xlink:)?href="#([^"]+)"/g,
      (whole, xlinkPrefix: string | undefined, id: string) =>
        ids.has(id) ? `${xlinkPrefix ?? ""}href="#${prefix}${id}"` : whole,
    );

  // Rewrite Mermaid v12 scoped CSS ID selectors inside <style> blocks in a single O(N) pass
  out = out.replace(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi, (_whole, attrs: string, css: string) => {
    const rewritten = css.replace(/#([A-Za-z0-9_-]+)(?=[\s{:.,>+~[\)])/g, (whole, id: string) =>
      ids.has(id) ? `#${prefix}${id}` : whole,
    );
    return `<style${attrs}>${rewritten}</style>`;
  });
  return out;
}

async function rasterizeSvgToPngBase64(
  svgMarkup: string,
  resolvedTheme: ResolvedTheme,
  sourceCode: string,
  scale = 2,
): Promise<string> {
  // Mermaid v12 emits <foreignObject> with htmlLabels:true which taints Chromium/WebView2 canvas;
  // re-render as pure SVG <text> (htmlLabels: false) when foreignObject is present!
  let safeSvg = svgMarkup;
  if (/<foreignObject\b/i.test(svgMarkup) && sourceCode.trim()) {
    try {
      safeSvg = await renderMermaidSvg(sourceCode.trim(), resolvedTheme, { htmlLabels: false });
    } catch {
      // Fall back to original SVG if pure-SVG re-render fails
    }
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(safeSvg, "image/svg+xml");
  const svgEl = doc.documentElement;
  if (!svgEl.getAttribute("xmlns")) {
    svgEl.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  }
  if (!svgEl.getAttribute("xmlns:xlink")) {
    svgEl.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
  }

  let width = 800;
  let height = 600;
  const viewBox = svgEl.getAttribute("viewBox");
  if (viewBox) {
    const parts = viewBox.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      width = Math.ceil(parts[2]);
      height = Math.ceil(parts[3]);
    }
  } else {
    const wAttr = Number.parseFloat(svgEl.getAttribute("width") ?? "");
    const hAttr = Number.parseFloat(svgEl.getAttribute("height") ?? "");
    if (Number.isFinite(wAttr) && wAttr > 0) width = Math.ceil(wAttr);
    if (Number.isFinite(hAttr) && hAttr > 0) height = Math.ceil(hAttr);
  }

  svgEl.setAttribute("width", String(width));
  svgEl.setAttribute("height", String(height));
  const serialized = new XMLSerializer().serializeToString(svgEl);
  // Use UTF-8 data URI instead of blob: URL to avoid WebView2 canvas origin tainting
  const dataUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`;

  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Failed to rasterize SVG"));
    img.src = dataUri;
  });

  const pad = 24;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round((width + pad * 2) * scale);
  canvas.height = Math.round((height + pad * 2) * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");
  ctx.scale(scale, scale);
  ctx.fillStyle =
    resolvedTheme === "dark" ? "#14171c" : resolvedTheme === "paper" ? "#faf7f1" : "#ffffff";
  ctx.fillRect(0, 0, width + pad * 2, height + pad * 2);
  ctx.drawImage(img, pad, pad, width, height);
  const dataUrl = canvas.toDataURL("image/png");
  const commaIdx = dataUrl.indexOf(",");
  return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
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

  // Fullscreen pan/zoom lightbox state
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    startedOnStage: boolean;
  } | null>(null);
  const lightboxStageRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const lightboxSvg = useMemo(() => (lightboxOpen && svg ? namespaceSvgIds(svg, "lb-") : ""), [lightboxOpen, svg]);

  useEffect(() => {
    setExportError(null);
    const trimmed = code.trim();
    if (!trimmed) {
      setSvg("");
      setError(undefined);
      setLoading(false);
      setLightboxOpen(false);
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
          const message = reason instanceof Error ? reason.message : String(reason);
          setError(message);
          setLoading(false);
          setLightboxOpen(false);
        });
    }, delay);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, resolvedTheme]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (document.querySelector(".modal-backdrop")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        setLightboxOpen(false);
      } else if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      } else if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        setZoom((z) => Math.min(5, Number((z + 0.25).toFixed(2))));
      } else if (event.key === "-") {
        event.preventDefault();
        setZoom((z) => Math.max(0.25, Number((z - 0.25).toFixed(2))));
      } else if (event.key === "0") {
        event.preventDefault();
        setZoom(1);
        setOffset({ x: 0, y: 0 });
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [lightboxOpen]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleExportSvg = async () => {
    if (!svg) return;
    try {
      await saveExportedTextFile({
        title: t("导出 Mermaid SVG"),
        defaultPath: "mermaid-diagram.svg",
        filterName: "SVG",
        extensions: ["svg"],
        content: svg,
      });
    } catch {
      // Ignore user cancel / export error
    }
  };

  useEffect(() => {
    if (!lightboxOpen) return;
    const stageEl = lightboxStageRef.current;
    if (!stageEl) return;
    const onNativeWheel = (event: globalThis.WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const delta = event.deltaY < 0 ? 0.15 : -0.15;
      setZoom((prev) => Math.max(0.25, Math.min(5, Number((prev + delta).toFixed(2)))));
    };
    stageEl.addEventListener("wheel", onNativeWheel, { passive: false });
    return () => stageEl.removeEventListener("wheel", onNativeWheel);
  }, [lightboxOpen]);

  const handleExportPng = async () => {
    if (!svg) return;
    setExportError(null);
    try {
      const base64Data = await rasterizeSvgToPngBase64(svg, resolvedTheme, code, 2);
      await saveExportedBinaryFile({
        title: t("导出 Mermaid 高清 PNG"),
        defaultPath: "mermaid-diagram.png",
        filterName: "PNG",
        extensions: ["png"],
        base64Data,
        mimeType: "image/png",
      });
    } catch (reason) {
      setExportError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const openLightbox = () => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setLightboxOpen(true);
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      origX: offset.x,
      origY: offset.y,
      startedOnStage: event.target === event.currentTarget,
    };
    setDragging(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    setOffset({
      x: dragRef.current.origX + (event.clientX - dragRef.current.startX),
      y: dragRef.current.origY + (event.clientY - dragRef.current.startY),
    });
  };

  const handlePointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const start = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    if (
      start?.startedOnStage &&
      Math.hypot(event.clientX - start.startX, event.clientY - start.startY) < 5
    ) {
      setLightboxOpen(false);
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

          {svg && !showSource && !error && (
            <>
              <button
                type="button"
                className="md-code-copy"
                title={t("全屏缩放查看")}
                onClick={openLightbox}
              >
                <Maximize2 size={12} strokeWidth={1.9} />
                <span>{t("全屏")}</span>
              </button>
              <button
                type="button"
                className="md-code-copy"
                title={t("导出 Mermaid SVG")}
                onClick={() => void handleExportSvg()}
              >
                <Download size={12} strokeWidth={1.9} />
                <span>SVG</span>
              </button>
              <button
                type="button"
                className="md-code-copy"
                title={t("导出 Mermaid 高清 PNG")}
                onClick={() => void handleExportPng()}
              >
                <ImageIcon size={12} strokeWidth={1.9} />
                <span>PNG</span>
              </button>
            </>
          )}

          <button
            type="button"
            className="md-code-copy"
            onClick={() => void handleCopy()}
          >
            {copied ? <Check size={12.5} strokeWidth={2.2} /> : <Copy size={12.5} strokeWidth={1.9} />}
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
          className="md-mermaid-canvas is-zoomable"
          role="img"
          aria-label={t("Mermaid 图表")}
          title={t("点击全屏拖拽缩放")}
          onClick={openLightbox}
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : loading ? (
        <div className="md-mermaid-loading">{t("正在渲染图表…")}</div>
      ) : (
        <div className="md-mermaid-empty" />
      )}

      {exportError && (
        <div className="md-mermaid-error-banner" role="alert">
          <AlertTriangle size={13} strokeWidth={2} />
          <span>{t("导出失败：{reason}", { reason: exportError })}</span>
        </div>
      )}

      {lightboxOpen && lightboxSvg && createPortal(
        <div
          className="mermaid-lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={t("Mermaid 全屏缩放查看")}
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxOpen(false);
          }}
        >
          <div className="mermaid-lightbox-toolbar">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              aria-label={t("缩小")}
              onClick={() => setZoom((z) => Math.max(0.25, Number((z - 0.25).toFixed(2))))}
            >
              <Minus size={14} strokeWidth={2} />
            </button>
            <span className="mermaid-lightbox-zoom">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              aria-label={t("放大")}
              onClick={() => setZoom((z) => Math.min(5, Number((z + 0.25).toFixed(2))))}
            >
              <Plus size={14} strokeWidth={2} />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              title={t("复位视图")}
              onClick={() => {
                setZoom(1);
                setOffset({ x: 0, y: 0 });
              }}
            >
              <RotateCcw size={13.5} strokeWidth={2} />
              <span>100%</span>
            </button>
            <span className="topbar-divider" aria-hidden="true" />
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => void handleExportSvg()}
            >
              <Download size={13.5} strokeWidth={1.9} />
              <span>SVG</span>
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => void handleExportPng()}
            >
              <ImageIcon size={13.5} strokeWidth={1.9} />
              <span>PNG (2x)</span>
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={t("关闭")}
              onClick={() => setLightboxOpen(false)}
            >
              <X size={16} strokeWidth={2} />
            </button>
          </div>
          {exportError && (
            <div className="md-mermaid-error-banner" role="alert">
              <AlertTriangle size={13} strokeWidth={2} />
              <span>{t("导出失败：{reason}", { reason: exportError })}</span>
            </div>
          )}
          <div
            ref={lightboxStageRef}
            className={`mermaid-lightbox-stage ${dragging ? "is-dragging" : ""}`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={() => {
              dragRef.current = null;
              setDragging(false);
            }}
          >
            <div
              className="mermaid-lightbox-svg"
              style={{
                transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
              }}
              dangerouslySetInnerHTML={{ __html: lightboxSvg }}
            />
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
