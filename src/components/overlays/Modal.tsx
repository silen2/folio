import { useEffect, useRef, type PropsWithChildren } from "react";

export interface ModalProps extends PropsWithChildren {
  onClose: () => void;
  alignTop?: boolean;
  disableEscape?: boolean;
}

export function Modal({
  onClose,
  alignTop = false,
  disableEscape = false,
  children,
}: ModalProps) {
  const backdropRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const backdrop = backdropRef.current;
    if (!backdrop) return;
    if (!backdrop.contains(document.activeElement)) {
      const dialog = backdrop.querySelector<HTMLElement>('[role="dialog"], [role="alertdialog"]');
      const target = dialog ?? backdrop;
      if (!target.hasAttribute("tabindex")) {
        target.setAttribute("tabindex", "-1");
      }
      target.focus({ preventScroll: true });
    }
  }, []);

  useEffect(() => {
    if (disableEscape) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (event.isComposing || event.keyCode === 229) return;
      const activeEl = event.target instanceof HTMLElement ? event.target : document.activeElement;
      if (activeEl instanceof HTMLElement && activeEl.dataset.escapeScope === "local") {
        return;
      }
      const backdrops = document.querySelectorAll(".modal-backdrop");
      if (backdrops.length > 1 && backdrops[backdrops.length - 1] !== backdropRef.current) {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [disableEscape, onClose]);

  return (
    <div
      ref={backdropRef}
      className={`modal-backdrop ${alignTop ? "is-top" : ""}`}
      role="presentation"
      onMouseDown={(event) => {
        if (!disableEscape && event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      {children}
    </div>
  );
}
