import { CheckCircle2, Info, AlertTriangle, X } from "lucide-react";
import type { Translator } from "../../lib/i18n";

export type ToastTone = "info" | "success" | "warning";

export interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
  groupKey?: string;
}

export interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
  t: Translator;
}

function ToastIcon({ tone }: { tone: ToastTone }) {
  if (tone === "success") {
    return <CheckCircle2 size={14.5} strokeWidth={2} className="toast-icon is-success" />;
  }
  if (tone === "warning") {
    return <AlertTriangle size={14.5} strokeWidth={2} className="toast-icon is-warning" />;
  }
  return <Info size={14.5} strokeWidth={2} className="toast-icon is-info" />;
}

export function ToastStack({ toasts, onDismiss, t }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="toast-stack"
      role="region"
      aria-label={t("通知")}
      aria-live="polite"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`toast-card is-${toast.tone}`}
          role="status"
        >
          <ToastIcon tone={toast.tone} />
          <span className="toast-message">{toast.message}</span>
          <button
            type="button"
            className="toast-close"
            title={t("关闭")}
            aria-label={t("关闭")}
            onClick={() => onDismiss(toast.id)}
          >
            <X size={12.5} strokeWidth={2} />
          </button>
        </div>
      ))}
    </div>
  );
}
