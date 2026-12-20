import { useEffect, useRef, type KeyboardEvent } from "react";
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  FolderSearch,
  Replace,
  ReplaceAll,
  X,
} from "lucide-react";
import type { Translator } from "../../lib/i18n";

export interface FindReplaceBarProps {
  query: string;
  replaceValue: string;
  showReplace: boolean;
  caseSensitive: boolean;
  regex: boolean;
  wholeWord?: boolean;
  inSelection?: boolean;
  hasSelection?: boolean;
  regexError?: string;
  matchCount: number;
  activeIndex: number;
  canReplace: boolean;
  unsupportedNotice?: string;
  openSignal: number;
  onQueryChange: (value: string) => void;
  onReplaceChange: (value: string) => void;
  onToggleReplace: () => void;
  onToggleCaseSensitive: () => void;
  onToggleRegex: () => void;
  onToggleWholeWord?: () => void;
  onToggleInSelection?: () => void;
  onPrev: () => void;
  onNext: () => void;
  onReplaceCurrent: () => void;
  onReplaceAll: () => void;
  onSwitchToProjectSearch: () => void;
  onClose: () => void;
  t: Translator;
}

const BLOCKING_OVERLAY_SELECTOR =
  ".modal-backdrop, .context-menu, .doc-menu-popover, .menu-popover, .filter-popover";

export function FindReplaceBar({
  query,
  replaceValue,
  showReplace,
  caseSensitive,
  regex,
  wholeWord = false,
  inSelection = false,
  hasSelection = false,
  regexError,
  matchCount,
  activeIndex,
  canReplace,
  unsupportedNotice,
  openSignal,
  onQueryChange,
  onReplaceChange,
  onToggleReplace,
  onToggleCaseSensitive,
  onToggleRegex,
  onToggleWholeWord,
  onToggleInSelection,
  onPrev,
  onNext,
  onReplaceCurrent,
  onReplaceAll,
  onSwitchToProjectSearch,
  onClose,
  t,
}: FindReplaceBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, [openSignal]);

  useEffect(() => {
    const onGlobalKeyDown = (event: globalThis.KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229
      ) {
        return;
      }
      // Do not intercept Escape if a modal dialog or floating menu/popover is open above the find bar
      if (document.querySelector(BLOCKING_OVERLAY_SELECTOR)) {
        return;
      }
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onGlobalKeyDown);
    return () => window.removeEventListener("keydown", onGlobalKeyDown);
  }, [onClose]);

  const hasQuery = query.length > 0;
  const hasMatches = matchCount > 0 && !regexError;
  const replaceDisabled = !canReplace || !hasQuery || !hasMatches;

  const handleFindKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      if (event.defaultPrevented || document.querySelector(BLOCKING_OVERLAY_SELECTOR)) {
        return;
      }
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (event.shiftKey) onPrev();
      else onNext();
    }
  };

  const handleReplaceKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      if (event.defaultPrevented || document.querySelector(BLOCKING_OVERLAY_SELECTOR)) {
        return;
      }
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (replaceDisabled) return;
      if (event.ctrlKey || event.metaKey) onReplaceAll();
      else onReplaceCurrent();
    }
  };

  return (
    <div
      className={`find-bar ${showReplace ? "has-replace" : ""} ${regexError ? "has-error" : ""}`}
      role="search"
      aria-label={t("文件内搜索")}
    >
      <div className="find-bar-row">
        <button
          type="button"
          className={`icon-btn icon-btn-sm find-bar-expand ${showReplace ? "is-active" : ""}`}
          title={t("切换替换")}
          aria-label={t("切换替换")}
          aria-expanded={showReplace}
          onClick={onToggleReplace}
        >
          {showReplace ? (
            <ChevronDown size={13.5} strokeWidth={2} />
          ) : (
            <ChevronRight size={13.5} strokeWidth={2} />
          )}
        </button>

        <div className={`find-input-shell ${regexError ? "is-invalid" : ""}`}>
          <input
            ref={inputRef}
            className="find-bar-input"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={handleFindKeyDown}
            placeholder={t("查找…")}
            aria-label={t("文件内搜索")}
            spellCheck={false}
          />
          <div className="find-inline-toggles">
            <button
              type="button"
              className={`search-flag-btn ${caseSensitive ? "is-active" : ""}`}
              title={t("区分大小写")}
              aria-label={t("区分大小写")}
              aria-pressed={caseSensitive}
              onClick={onToggleCaseSensitive}
            >
              Aa
            </button>
            {onToggleWholeWord && (
              <button
                type="button"
                className={`search-flag-btn ${wholeWord ? "is-active" : ""}`}
                title={t("全词匹配")}
                aria-label={t("全词匹配")}
                aria-pressed={wholeWord}
                onClick={onToggleWholeWord}
              >
                ab
              </button>
            )}
            <button
              type="button"
              className={`search-flag-btn ${regex ? "is-active" : ""}`}
              title={t("正则表达式")}
              aria-label={t("正则表达式")}
              aria-pressed={regex}
              onClick={onToggleRegex}
            >
              .*
            </button>
          </div>
        </div>

        <span
          className={`find-bar-count ${hasQuery && !hasMatches ? "is-empty" : ""}`}
          title={regexError}
        >
          {regexError
            ? t("正则表达式无效")
            : hasQuery
              ? matchCount > 0
                ? `${Math.min(activeIndex + 1, matchCount)} / ${matchCount}`
                : t("无结果")
              : ""}
        </span>

        <div className="find-bar-actions">
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            title={t("上一个匹配 (Shift+Enter)")}
            aria-label={t("上一个匹配 (Shift+Enter)")}
            disabled={!hasMatches}
            onClick={onPrev}
          >
            <ChevronUp size={14} strokeWidth={2} />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            title={t("下一个匹配 (Enter)")}
            aria-label={t("下一个匹配 (Enter)")}
            disabled={!hasMatches}
            onClick={onNext}
          >
            <ChevronDown size={14} strokeWidth={2} />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            title={t("在项目中搜索")}
            aria-label={t("在项目中搜索")}
            onClick={onSwitchToProjectSearch}
          >
            <FolderSearch size={13.5} strokeWidth={1.9} />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            title={t("关闭")}
            aria-label={t("关闭")}
            onClick={onClose}
          >
            <X size={14} strokeWidth={2} />
          </button>
        </div>
      </div>

      {showReplace && (
        <div className="find-bar-row find-bar-replace-row">
          <span className="find-bar-replace-spacer" aria-hidden="true" />
          <div className="find-input-shell">
            <input
              className="find-bar-input"
              value={replaceValue}
              onChange={(event) => onReplaceChange(event.target.value)}
              onKeyDown={handleReplaceKeyDown}
              placeholder={t("替换为…")}
              aria-label={t("替换")}
              disabled={!canReplace}
              title={!canReplace ? t("分页对比模式下暂不支持替换") : undefined}
              spellCheck={false}
            />
          </div>
          <div className="find-bar-replace-actions">
            {onToggleInSelection && (
              <button
                type="button"
                className={`find-action-btn ${inSelection ? "is-active" : ""}`}
                title={t("仅在当前选中文本内替换")}
                aria-pressed={inSelection}
                disabled={!canReplace || (!hasSelection && !inSelection)}
                onClick={onToggleInSelection}
              >
                <span>{t("仅选区")}</span>
              </button>
            )}
            <button
              type="button"
              className="find-action-btn"
              title={!canReplace ? t("分页对比模式下暂不支持替换") : t("替换")}
              disabled={replaceDisabled}
              onClick={onReplaceCurrent}
            >
              <Replace size={13} strokeWidth={1.9} />
              <span>{t("替换")}</span>
            </button>
            <button
              type="button"
              className="find-action-btn"
              title={!canReplace ? t("分页对比模式下暂不支持替换") : t("全部替换")}
              disabled={replaceDisabled}
              onClick={onReplaceAll}
            >
              <ReplaceAll size={13} strokeWidth={1.9} />
              <span>{t("全部替换")}</span>
            </button>
          </div>
        </div>
      )}

      {unsupportedNotice && (
        <div className="find-bar-notice" role="status">
          {unsupportedNotice}
        </div>
      )}
    </div>
  );
}
