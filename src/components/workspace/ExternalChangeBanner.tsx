import { AlertTriangle, RefreshCw, X } from "lucide-react";
import type { ExternalChangeState } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";

export interface ExternalChangeBannerProps {
  change: ExternalChangeState;
  onReload: () => void;
  onDismiss: () => void;
  onCloseTab: () => void;
  t: Translator;
}

export function ExternalChangeBanner({
  change,
  onReload,
  onDismiss,
  onCloseTab,
  t,
}: ExternalChangeBannerProps) {
  const isDeleted = change.kind === "deleted";

  return (
    <div
      className={`external-change-banner ${isDeleted ? "is-danger" : "is-warning"}`}
      role="status"
      aria-live="polite"
    >
      <div className="external-change-copy">
        <span className="external-change-icon" aria-hidden="true">
          {isDeleted ? (
            <AlertTriangle size={14} strokeWidth={2} />
          ) : (
            <RefreshCw size={14} strokeWidth={2} />
          )}
        </span>
        <span>
          {t(
            isDeleted
              ? "此文件已在磁盘上被删除或移动。"
              : "此文件已在外部被修改，当前标签页存在未保存更改。",
          )}
        </span>
      </div>

      <div className="external-change-actions">
        {isDeleted ? (
          <>
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={onCloseTab}
            >
              {t("关闭标签页")}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={onDismiss}
            >
              {t("保留内容")}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={onReload}
            >
              {t("重新加载")}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={onDismiss}
            >
              {t("保留当前")}
            </button>
          </>
        )}
        <button
          type="button"
          className="icon-btn icon-btn-sm"
          title={t("关闭")}
          aria-label={t("关闭")}
          onClick={onDismiss}
        >
          <X size={13} strokeWidth={2} />
        </button>
      </div>
    </div>
  );
}
