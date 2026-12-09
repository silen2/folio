import { useLayoutEffect, useRef, type HTMLAttributes, type ReactNode } from "react";

export interface SegmentedTrackProps extends HTMLAttributes<HTMLDivElement> {
  activeKey: string | number;
  children: ReactNode;
}

export function SegmentedTrack({
  activeKey,
  className = "segmented",
  children,
  ...rest
}: SegmentedTrackProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const initializedRef = useRef(false);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const indicator = indicatorRef.current;
    if (!container || !indicator) return;

    const syncIndicator = (animate: boolean) => {
      const selected = container.querySelector<HTMLElement>(".is-selected");
      if (!selected) {
        indicator.style.opacity = "0";
        container.classList.remove("has-sliding-pill");
        return;
      }
      const width = selected.offsetWidth;
      const left = selected.offsetLeft;
      if (width <= 0) {
        // Non-layout environments (e.g. jsdom) fall back cleanly to static .is-selected styling.
        container.classList.remove("has-sliding-pill");
        indicator.style.opacity = "0";
        return;
      }

      container.classList.add("has-sliding-pill");
      if (!animate) {
        indicator.style.transition = "none";
      }
      indicator.style.width = `${width}px`;
      indicator.style.transform = `translateX(${left}px)`;
      indicator.style.opacity = "1";
      if (!animate) {
        void indicator.offsetWidth;
        indicator.style.transition = "";
      }
    };

    const shouldAnimate = initializedRef.current;
    syncIndicator(shouldAnimate);
    initializedRef.current = true;

    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => syncIndicator(false));
    observer.observe(container);
    return () => observer.disconnect();
  }, [activeKey, children]);

  return (
    <div ref={containerRef} className={className} {...rest}>
      <span ref={indicatorRef} className="segmented-indicator" aria-hidden="true" />
      {children}
    </div>
  );
}
