import type { ReactNode } from "react";
import { ArrowRight, FileText, Palette, Sparkles, Wrench, X } from "lucide-react";
import appIcon from "../../assets/folio-icon.png";
import type { ChangelogSectionKind, PostUpdateNotice } from "../../lib/changelog";
import type { Translator } from "../../lib/i18n";
import { Modal } from "./Modal";

export interface WhatsNewModalProps {
  notice: PostUpdateNotice;
  onClose: () => void;
  t: Translator;
}

const SECTION_ICON: Record<ChangelogSectionKind, typeof Sparkles> = {
  features: Sparkles,
  improvements: Palette,
  fixes: Wrench,
  other: FileText,
};

function renderInlineCodeOnly(text: string, keyPrefix: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const codePattern = /`([^`]+)`/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = codePattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    parts.push(
      <code key={`${keyPrefix}-c-${key++}`} className="whats-new-code">
        {match[1]}
      </code>,
    );
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const tokens: ReactNode[] = [];
  const pattern = /(\*\*(?:(?!\*\*).)+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      const idx = key++;
      tokens.push(
        <strong key={`b-${idx}`}>
          {renderInlineCodeOnly(token.slice(2, -2), `b-${idx}`)}
        </strong>,
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      tokens.push(
        <code key={`c-${key++}`} className="whats-new-code">
          {token.slice(1, -1)}
        </code>,
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }
  return tokens;
}

export function WhatsNewModal({ notice, onClose, t }: WhatsNewModalProps) {
  const title = notice.isPostUpdate
    ? t("Folio 已更新至 v{version}", { version: notice.version })
    : t("Folio v{version} 更新日志", { version: notice.version });

  const subtitle = notice.isPostUpdate
    ? t("本次更新已就绪，以下是新版本的主要变化。")
    : t("当前安装版本的完整功能更新与修复记录。");

  return (
    <Modal onClose={onClose}>
      <div
        className="whats-new-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="whats-new-header">
          <div className="whats-new-hero">
            <div className="whats-new-brand-icon">
              <img src={appIcon} alt="" />
              <span className="whats-new-sparkle" aria-hidden="true">
                <Sparkles size={11} strokeWidth={2.2} />
              </span>
            </div>
            <div className="whats-new-heading">
              <div className="whats-new-title-row">
                <h2>{title}</h2>
              </div>
              <p className="whats-new-subtitle">{subtitle}</p>
              <div className="whats-new-meta">
                {notice.fromVersion ? (
                  <span className="whats-new-version-pill">
                    <span>v{notice.fromVersion}</span>
                    <ArrowRight size={11} strokeWidth={2.2} />
                    <strong>v{notice.version}</strong>
                  </span>
                ) : (
                  <span className="whats-new-version-pill">
                    <strong>v{notice.version}</strong>
                  </span>
                )}
                {notice.date && <span className="whats-new-date">{notice.date}</span>}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="icon-btn"
            title={t("关闭")}
            aria-label={t("关闭")}
            onClick={onClose}
          >
            <X size={16} strokeWidth={1.9} />
          </button>
        </div>

        <div className="whats-new-body">
          {notice.sections.length > 0 ? (
            notice.sections.map((section, idx) => {
              const Icon = SECTION_ICON[section.kind];
              return (
                <section
                  key={`${section.kind}-${section.title}-${idx}`}
                  className="whats-new-section"
                >
                  <h3 className={`whats-new-section-title is-${section.kind}`}>
                    <span className="whats-new-section-icon">
                      <Icon size={13} strokeWidth={2} />
                    </span>
                    <span>{t(section.title)}</span>
                  </h3>
                  <ul className="whats-new-list">
                    {section.items.map((item, itemIdx) => (
                      <li key={itemIdx} className="whats-new-item">
                        <span>{renderInlineMarkdown(item.text)}</span>
                        {item.children && item.children.length > 0 && (
                          <ul className="whats-new-sublist">
                            {item.children.map((child, childIdx) => (
                              <li key={childIdx}>{renderInlineMarkdown(child)}</li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })
          ) : (
            <p className="whats-new-empty">
              {t("本次版本包含底层稳定性与体验优化，现可继续使用。")}
            </p>
          )}
        </div>

        <div className="whats-new-footer">
          <span className="whats-new-footer-hint">
            <kbd className="keycap">Esc</kbd> {t("关闭")}
          </span>
          <button type="button" className="btn btn-primary" autoFocus onClick={onClose}>
            {notice.isPostUpdate ? t("开始使用") : t("知道了")}
          </button>
        </div>
      </div>
    </Modal>
  );
}
