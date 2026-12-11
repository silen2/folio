import { useCallback, useEffect, useRef, useState } from "react";
import type { ToastItem, ToastTone } from "../components/chrome/ToastStack";

/**
 * Manages transient stacked toast notifications with group coalescing,
 * a 4-item ceiling, and clean timeout teardown on unmount.
 */
export function useToasts() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastsRef = useRef<ToastItem[]>([]);
  const toastIdRef = useRef(0);
  const toastTimersRef = useRef<Map<number, number>>(new Map());

  const dismissToast = useCallback((id: number) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    const next = toastsRef.current.filter((item) => item.id !== id);
    toastsRef.current = next;
    setToasts(next);
  }, []);

  const showToolFeedback = useCallback(
    (message: string, tone: ToastTone = "info", groupKey?: string) => {
      const currentList = toastsRef.current;
      const existing = groupKey
        ? currentList.find((item) => item.groupKey === groupKey)
        : undefined;

      let targetId: number;
      let next: ToastItem[];

      if (existing) {
        targetId = existing.id;
        next = currentList.map((item) =>
          item.id === existing.id ? { ...item, message, tone } : item,
        );
      } else {
        targetId = ++toastIdRef.current;
        const appended = [...currentList, { id: targetId, message, tone, groupKey }];
        if (appended.length > 4) {
          const evicted = appended.slice(0, appended.length - 4);
          evicted.forEach((item) => {
            const oldTimer = toastTimersRef.current.get(item.id);
            if (oldTimer !== undefined) {
              window.clearTimeout(oldTimer);
              toastTimersRef.current.delete(item.id);
            }
          });
          next = appended.slice(-4);
        } else {
          next = appended;
        }
      }

      toastsRef.current = next;
      setToasts(next);

      const oldTimer = toastTimersRef.current.get(targetId);
      if (oldTimer !== undefined) window.clearTimeout(oldTimer);
      const timer = window.setTimeout(() => {
        toastTimersRef.current.delete(targetId);
        const filtered = toastsRef.current.filter((item) => item.id !== targetId);
        toastsRef.current = filtered;
        setToasts(filtered);
      }, 2800);
      toastTimersRef.current.set(targetId, timer);
    },
    [],
  );

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, []);

  return { toasts, dismissToast, showToolFeedback };
}
