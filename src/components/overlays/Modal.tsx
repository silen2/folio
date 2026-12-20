import { useEffect, useRef, type PropsWithChildren } from "react";

export interface ModalProps extends PropsWithChildren {
  onClose: () => void;
  alignTop?: boolean;
  disableEscape?: boolean;
  disableFocusTrap?: boolean;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) => {
    if (el.getAttribute("aria-hidden") === "true" || el.closest("[hidden]")) return false;
    const style = window.getComputedStyle(el);
    return style.display !== "none" && style.visibility !== "hidden";
  });
}

export function Modal({
  onClose,
  alignTop = false,
  disableEscape = false,
  disableFocusTrap = false,
  children,
}: ModalProps) {
  const backdropRef = useRef<HTMLDivElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const capturedInitialFocusRef = useRef(false);

  // Capture pre-modal focus synchronously before React commits `autoFocus` on dialog inputs
  if (!capturedInitialFocusRef.current) {
    capturedInitialFocusRef.current = true;
    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      previouslyFocusedRef.current = document.activeElement;
    }
  }

  useEffect(() => {
    const previouslyFocused = previouslyFocusedRef.current;
    const backdrop = backdropRef.current;
    if (backdrop && !backdrop.contains(document.activeElement)) {
      const dialog = backdrop.querySelector<HTMLElement>('[role="dialog"], [role="alertdialog"]');
      const target = dialog ?? backdrop;
      if (!target.hasAttribute("tabindex")) {
        target.setAttribute("tabindex", "-1");
      }
      target.focus({ preventScroll: true });
    }
    return () => {
      if (
        previouslyFocused &&
        previouslyFocused.isConnected &&
        (!backdrop || !backdrop.contains(previouslyFocused)) &&
        (!document.activeElement ||
          document.activeElement === document.body ||
          backdrop?.contains(document.activeElement))
      ) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const backdrop = backdropRef.current;
      if (!backdrop) return;
      const backdrops = document.querySelectorAll(".modal-backdrop");
      if (backdrops.length > 1 && backdrops[backdrops.length - 1] !== backdrop) {
        return;
      }

      if (event.key === "Tab" && !disableFocusTrap) {
        const focusables = getFocusableElements(backdrop);
        if (focusables.length === 0) {
          event.preventDefault();
          backdrop.focus({ preventScroll: true });
          return;
        }
        const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!activeEl || !backdrop.contains(activeEl)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        } else if (event.shiftKey && activeEl === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && activeEl === last) {
          event.preventDefault();
          first.focus();
        }
        return;
      }

      if (disableEscape || event.key !== "Escape") return;
      if (event.isComposing || event.keyCode === 229) return;
      const activeEl = event.target instanceof HTMLElement ? event.target : document.activeElement;
      if (activeEl instanceof HTMLElement && activeEl.dataset.escapeScope === "local") {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [disableEscape, disableFocusTrap, onClose]);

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
