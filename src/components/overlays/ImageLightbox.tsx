import { useEffect, useRef, useState } from "react";
import { RotateCcw, X, ZoomIn, ZoomOut } from "lucide-react";
import type { Translator } from "../../lib/i18n";

export interface ImageLightboxProps {
  src: string;
  alt?: string;
  onClose: () => void;
  t: Translator;
}

const MIN_SCALE = 0.5;
const MAX_SCALE = 4;
const STEP = 0.25;

function clampScale(next: number): number {
  return Math.max(MIN_SCALE, Math.min(MAX_SCALE, Number(next.toFixed(2))));
}

export function ImageLightbox({ src, alt, onClose, t }: ImageLightboxProps) {
  const [scale, setScale] = useState(1);
  const backdropRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (document.querySelector(".modal-backdrop")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        onClose();
      } else if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      } else if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        setScale((prev) => clampScale(prev + STEP));
      } else if (event.key === "-") {
        event.preventDefault();
        setScale((prev) => clampScale(prev - STEP));
      } else if (event.key === "0") {
        event.preventDefault();
        setScale(1);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  useEffect(() => {
    const el = backdropRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      if (document.querySelector(".modal-backdrop")) return;
      event.preventDefault();
      const delta = event.deltaY < 0 ? STEP : -STEP;
      setScale((prev) => clampScale(prev + delta));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <div
      ref={backdropRef}
      className="lightbox-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={alt || t("图片预览")}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="lightbox-toolbar" onMouseDown={(event) => event.stopPropagation()}>
        <div className="lightbox-caption" title={alt || ""}>
          {alt || t("图片预览")}
        </div>
        <div className="lightbox-controls">
          <button
            type="button"
            className="lightbox-btn"
            title={t("缩小图片")}
            aria-label={t("缩小图片")}
            disabled={scale <= MIN_SCALE}
            onClick={() => setScale((prev) => clampScale(prev - STEP))}
          >
            <ZoomOut size={15} strokeWidth={1.9} />
          </button>
          <button
            type="button"
            className="lightbox-zoom-pill"
            title={t("重置缩放")}
            onClick={() => setScale(1)}
          >
            {Math.round(scale * 100)}%
          </button>
          <button
            type="button"
            className="lightbox-btn"
            title={t("放大图片")}
            aria-label={t("放大图片")}
            disabled={scale >= MAX_SCALE}
            onClick={() => setScale((prev) => clampScale(prev + STEP))}
          >
            <ZoomIn size={15} strokeWidth={1.9} />
          </button>
          <button
            type="button"
            className="lightbox-btn"
            title={t("重置缩放")}
            aria-label={t("重置缩放")}
            onClick={() => setScale(1)}
          >
            <RotateCcw size={14} strokeWidth={1.9} />
          </button>
          <span className="lightbox-divider" aria-hidden="true" />
          <button
            type="button"
            className="lightbox-btn"
            title={t("关闭")}
            aria-label={t("关闭")}
            onClick={onClose}
          >
            <X size={16} strokeWidth={2} />
          </button>
        </div>
      </div>

      <div
        className="lightbox-stage"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            onClose();
          }
        }}
      >
        <img
          src={src}
          alt={alt ?? ""}
          className="lightbox-image"
          style={{ transform: `scale(${scale})` }}
          draggable={false}
          onDoubleClick={() => setScale((prev) => (prev === 1 ? 2 : 1))}
        />
      </div>
    </div>
  );
}
