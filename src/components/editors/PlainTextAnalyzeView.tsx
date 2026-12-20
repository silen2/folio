import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Filter,
  Layers,
  ListTree,
  Pencil,
  Radio,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type { Translator } from "../../lib/i18n";
import { openExternalUrl } from "../../lib/desktop";
import {
  analyzeLogLines,
  parseKeyValueConfig,
  parsePlainTextReaderDocument,
  updateKvConfigEntryValue,
  type KvConfigEntry,
  type LogSeverity,
} from "../../lib/plainTextAnalysis";
import type { TextSyntaxFlavor } from "../../lib/paths";

export type TextAnalyzeSubMode = "log" | "reader" | "kv";

export interface PlainTextAnalyzeViewProps {
  value: string;
  onChange?: (nextValue: string) => void;
  detectedFlavor: Exclude<TextSyntaxFlavor, "auto">;
  tailFollow: boolean;
  onToggleTailFollow: () => void;
  onJumpToEditLine: (line: number) => void;
  onNotify?: (message: string, tone?: "success" | "info" | "warning") => void;
  t: Translator;
}

const ALL_SEVERITIES: LogSeverity[] = ["error", "warn", "info", "debug", "other"];
const URL_SPLIT_RE = /(https?:\/\/[^\s"'<>)\]]+)/g;

function renderLinkifiedText(text: string): ReactNode[] {
  const parts = text.split(URL_SPLIT_RE);
  return parts.map((part, idx) => {
    if (idx % 2 === 1 && /^https?:\/\//.test(part)) {
      return (
        <a
          key={idx}
          href={part}
          className="text-reader-link"
          onClick={(e) => {
            e.preventDefault();
            void openExternalUrl(part);
          }}
        >
          {part}
        </a>
      );
    }
    return part;
  });
}

export function PlainTextAnalyzeView({
  value,
  onChange,
  detectedFlavor,
  tailFollow,
  onToggleTailFollow,
  onJumpToEditLine,
  onNotify,
  t,
}: PlainTextAnalyzeViewProps) {
  const defaultSubMode: TextAnalyzeSubMode =
    detectedFlavor === "log"
      ? "log"
      : detectedFlavor === "ini" || detectedFlavor === "toml"
        ? "kv"
        : "reader";

  const [subMode, setSubMode] = useState<TextAnalyzeSubMode>(defaultSubMode);

  // Log Filter state
  const [logQuery, setLogQuery] = useState("");
  const [logExclude, setLogExclude] = useState("");
  const [logRegex, setLogRegex] = useState(false);
  const [logCaseSensitive, setLogCaseSensitive] = useState(false);
  const [logContext, setLogContext] = useState(0);
  const [collapseStacks, setCollapseStacks] = useState(true);
  const [enabledLevels, setEnabledLevels] = useState<Set<LogSeverity>>(
    () => new Set(ALL_SEVERITIES),
  );
  const [expandedStacks, setExpandedStacks] = useState<Set<number>>(() => new Set());
  const logListRef = useRef<HTMLDivElement>(null);

  // Reader state
  const [chaptersOpen, setChaptersOpen] = useState(true);
  const [editingKvLine, setEditingKvLine] = useState<number | null>(null);
  const [editingKvDraft, setEditingKvDraft] = useState("");
  const [editingKvEncodeUnicode, setEditingKvEncodeUnicode] = useState(false);

  // KV Config state
  const [kvFilter, setKvFilter] = useState("");
  const [decodeUnicode, setDecodeUnicode] = useState(true);

  useEffect(() => {
    setSubMode(defaultSubMode);
    setEditingKvLine(null);
  }, [defaultSubMode]);

  useEffect(() => {
    setEditingKvLine(null);
  }, [value, subMode, decodeUnicode]);

  const startKvEdit = (entry: KvConfigEntry) => {
    if (!onChange || entry.multiline) return;
    setEditingKvLine(entry.line);
    setEditingKvDraft(decodeUnicode ? entry.decodedValue : entry.rawValue);
    setEditingKvEncodeUnicode(decodeUnicode && entry.hasUnicodeEscape);
  };

  const commitKvEdit = (entry: KvConfigEntry) => {
    if (!onChange) {
      setEditingKvLine(null);
      return;
    }
    const nextContent = updateKvConfigEntryValue(value, entry, editingKvDraft, {
      encodeUnicode: editingKvEncodeUnicode,
    });
    setEditingKvLine(null);
    if (nextContent !== value) {
      onChange(nextContent);
      onNotify?.(t("已更新配置项 {key}", { key: entry.key }), "success");
    }
  };
  const readerScrollRef = useRef<HTMLDivElement>(null);

  const logResult = useMemo(() => {
    if (subMode !== "log") return null;
    return analyzeLogLines(value, {
      query: logQuery,
      excludeQuery: logExclude,
      regex: logRegex,
      caseSensitive: logCaseSensitive,
      levels: enabledLevels,
      contextLines: logContext,
      collapseStacks,
      tailWindow: tailFollow,
    });
  }, [
    collapseStacks,
    enabledLevels,
    logCaseSensitive,
    logContext,
    logExclude,
    logQuery,
    logRegex,
    subMode,
    tailFollow,
    value,
  ]);

  // Tail -f auto-scroll in Log Filter view whenever content updates
  useEffect(() => {
    if (!tailFollow || subMode !== "log") return;
    const el = logListRef.current;
    if (!el) return;
    const rafId = requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
    return () => cancelAnimationFrame(rafId);
  }, [subMode, tailFollow, value]);

  const readerDoc = useMemo(() => {
    if (subMode !== "reader") return null;
    return parsePlainTextReaderDocument(value);
  }, [subMode, value]);

  const kvSections = useMemo(() => {
    if (subMode !== "kv") return [];
    const sections = parseKeyValueConfig(value);
    const q = kvFilter.trim().toLowerCase();
    if (!q) return sections;
    return sections
      .map((sec) => ({
        ...sec,
        entries: sec.entries.filter(
          (entry) =>
            entry.key.toLowerCase().includes(q) ||
            entry.rawValue.toLowerCase().includes(q) ||
            entry.decodedValue.toLowerCase().includes(q) ||
            sec.name.toLowerCase().includes(q),
        ),
      }))
      .filter((sec) => sec.entries.length > 0);
  }, [kvFilter, subMode, value]);

  const toggleSeverity = (level: LogSeverity) => {
    setEnabledLevels((prev) => {
      const next = new Set(prev);
      if (next.has(level)) {
        if (next.size > 1) next.delete(level);
      } else {
        next.add(level);
      }
      return next;
    });
  };

  const onlyErrorAndWarn = () => {
    setEnabledLevels(new Set<LogSeverity>(["error", "warn"]));
  };

  const resetLevels = () => {
    setEnabledLevels(new Set(ALL_SEVERITIES));
  };

  return (
    <div className="text-analyze-stage">
      <div className="text-analyze-bar">
        <div className="text-analyze-tabs" role="tablist" aria-label={t("文本分析视图")}>
          <button
            type="button"
            role="tab"
            aria-selected={subMode === "log"}
            className={`text-analyze-tab ${subMode === "log" ? "is-active" : ""}`}
            onClick={() => setSubMode("log")}
          >
            <Activity size={13} strokeWidth={1.9} />
            <span>{t("日志过滤")}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subMode === "reader"}
            className={`text-analyze-tab ${subMode === "reader" ? "is-active" : ""}`}
            onClick={() => setSubMode("reader")}
          >
            <BookOpen size={13} strokeWidth={1.9} />
            <span>{t("沉浸阅读")}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subMode === "kv"}
            className={`text-analyze-tab ${subMode === "kv" ? "is-active" : ""}`}
            onClick={() => setSubMode("kv")}
          >
            <SlidersHorizontal size={13} strokeWidth={1.9} />
            <span>{t("配置透视")}</span>
          </button>
        </div>

        <div className="text-analyze-right">
          {subMode === "log" && (
            <button
              type="button"
              className={`text-tail-btn ${tailFollow ? "is-active" : ""}`}
              title={t("开启后外部日志写入时自动滚动到底部")}
              aria-pressed={tailFollow}
              onClick={onToggleTailFollow}
            >
              <Radio size={12.5} strokeWidth={2} />
              <span>Tail -f</span>
            </button>
          )}
          {subMode === "reader" && readerDoc && readerDoc.chapters.length > 0 && (
            <button
              type="button"
              className={`text-menu-trigger ${chaptersOpen ? "is-active" : ""}`}
              onClick={() => setChaptersOpen((v) => !v)}
            >
              <ListTree size={13} strokeWidth={1.9} />
              <span>
                {t("章节大纲")} ({readerDoc.chapters.length})
              </span>
            </button>
          )}
        </div>
      </div>

      {subMode === "log" && logResult && (
        <div className="text-log-view">
          <div className="text-log-controls">
            <div className="text-log-input-box">
              <Filter size={13} strokeWidth={1.9} />
              <input
                type="text"
                value={logQuery}
                onChange={(e) => setLogQuery(e.target.value)}
                placeholder={t("过滤包含关键词或正则…")}
                aria-label={t("过滤包含关键词或正则…")}
                spellCheck={false}
              />
              <button
                type="button"
                className={`search-flag-btn ${logCaseSensitive ? "is-active" : ""}`}
                title={t("区分大小写")}
                onClick={() => setLogCaseSensitive((v) => !v)}
              >
                Aa
              </button>
              <button
                type="button"
                className={`search-flag-btn ${logRegex ? "is-active" : ""}`}
                title={t("正则表达式")}
                onClick={() => setLogRegex((v) => !v)}
              >
                .*
              </button>
            </div>

            <div className="text-log-input-box is-exclude">
              <input
                type="text"
                value={logExclude}
                onChange={(e) => setLogExclude(e.target.value)}
                placeholder={t("排除包含…")}
                aria-label={t("排除包含…")}
                spellCheck={false}
              />
            </div>

            <select
              className="text-syntax-select"
              aria-label={t("上下文行数")}
              value={logContext}
              onChange={(e) => setLogContext(Number(e.target.value))}
            >
              <option value={0}>{t("上下文 ±0 行")}</option>
              <option value={2}>{t("上下文 ±2 行")}</option>
              <option value={5}>{t("上下文 ±5 行")}</option>
            </select>

            <button
              type="button"
              className={`text-menu-trigger ${collapseStacks ? "is-active" : ""}`}
              onClick={() => setCollapseStacks((v) => !v)}
            >
              <Layers size={12.5} strokeWidth={1.9} />
              <span>{t("折叠堆栈")}</span>
            </button>
          </div>

          <div className="text-log-levels">
            <button
              type="button"
              className={`log-level-pill is-error ${enabledLevels.has("error") ? "is-on" : ""}`}
              onClick={() => toggleSeverity("error")}
            >
              ERROR <b>{logResult.counts.error}</b>
            </button>
            <button
              type="button"
              className={`log-level-pill is-warn ${enabledLevels.has("warn") ? "is-on" : ""}`}
              onClick={() => toggleSeverity("warn")}
            >
              WARN <b>{logResult.counts.warn}</b>
            </button>
            <button
              type="button"
              className={`log-level-pill is-info ${enabledLevels.has("info") ? "is-on" : ""}`}
              onClick={() => toggleSeverity("info")}
            >
              INFO <b>{logResult.counts.info}</b>
            </button>
            <button
              type="button"
              className={`log-level-pill is-debug ${enabledLevels.has("debug") ? "is-on" : ""}`}
              onClick={() => toggleSeverity("debug")}
            >
              DEBUG <b>{logResult.counts.debug}</b>
            </button>
            <button
              type="button"
              className={`log-level-pill is-other ${enabledLevels.has("other") ? "is-on" : ""}`}
              onClick={() => toggleSeverity("other")}
            >
              {t("其他")} <b>{logResult.counts.other}</b>
            </button>

            <span className="text-toolbar-sep" aria-hidden="true" />
            <button type="button" className="text-mini-chip" onClick={onlyErrorAndWarn}>
              {t("仅看异常/警告")}
            </button>
            <button type="button" className="text-mini-chip" onClick={resetLevels}>
              {t("全部级别")}
            </button>

            <span className="text-log-summary">
              {logResult.regexError
                ? `${t("正则表达式无效")}: ${logResult.regexError}`
                : t("命中 {matched} / {total} 行", {
                    matched: logResult.matchedCount,
                    total: logResult.totalLines,
                  })}
            </span>
          </div>

          <div className="text-log-list" ref={logListRef}>
            {logResult.items.length === 0 ? (
              <div className="text-analyze-empty">
                {t("没有符合当前过滤条件的日志行")}
              </div>
            ) : (
              logResult.items.map((item) => {
                if (item.kind === "stack-group" && item.collapsedLines) {
                  const isOpen = expandedStacks.has(item.lineNumber);
                  return (
                    <div key={`stack-${item.lineNumber}`} className="log-stack-group">
                      <button
                        type="button"
                        className="log-stack-toggle"
                        onClick={() => {
                          setExpandedStacks((prev) => {
                            const next = new Set(prev);
                            if (next.has(item.lineNumber)) next.delete(item.lineNumber);
                            else next.add(item.lineNumber);
                            return next;
                          });
                        }}
                      >
                        {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                        <span className="log-line-num">
                          L{item.lineNumber}–{item.endLineNumber}
                        </span>
                        <span className="log-stack-badge">
                          {t("折叠了 {count} 行堆栈", { count: item.collapsedLines.length })}
                        </span>
                        <span className="log-stack-preview">{item.text}</span>
                      </button>
                      {isOpen &&
                        item.collapsedLines.map((frame) => (
                          <button
                            key={frame.lineNumber}
                            type="button"
                            className="log-row is-stack"
                            onClick={() => onJumpToEditLine(frame.lineNumber)}
                          >
                            <span className="log-line-num">{frame.lineNumber}</span>
                            <span className="log-line-text">{frame.text}</span>
                          </button>
                        ))}
                    </div>
                  );
                }

                return (
                  <button
                    key={item.lineNumber}
                    type="button"
                    className={`log-row is-${item.severity} ${item.isContext ? "is-context" : ""} ${item.isStackFrame ? "is-stack" : ""}`}
                    title={t("点击跳回编辑模式第 {line} 行", { line: item.lineNumber })}
                    onClick={() => onJumpToEditLine(item.lineNumber)}
                  >
                    <span className="log-line-num">{item.lineNumber}</span>
                    <span className="log-line-text">{item.text || " "}</span>
                  </button>
                );
              })
            )}
            {logResult.truncated && (
              <div className="text-log-truncated">
                {tailFollow
                  ? t("日志较长，Tail -f 已自动聚焦展示最新 2,500 条")
                  : t("结果过多，已截断显示前 2,500 条，请缩小关键词范围")}
              </div>
            )}
          </div>
        </div>
      )}

      {subMode === "reader" && readerDoc && (
        <div className="text-reader-layout">
          <div className="text-reader-scroll" ref={readerScrollRef}>
            <article className="text-reader-article">
              {readerDoc.blocks.length === 0 ? (
                <div className="text-analyze-empty">{t("文档暂无可阅读内容")}</div>
              ) : (
                readerDoc.blocks.map((block) =>
                  block.kind === "heading" ? (
                    <h2
                      key={`${block.id}-${block.line}`}
                      id={block.id}
                      className={`text-reader-heading is-level-${block.level ?? 2}`}
                      onDoubleClick={() => onJumpToEditLine(block.line)}
                    >
                      {block.text}
                    </h2>
                  ) : (
                    <p
                      key={`p-${block.line}`}
                      className="text-reader-para"
                      onDoubleClick={() => onJumpToEditLine(block.line)}
                    >
                      {renderLinkifiedText(block.text)}
                    </p>
                  ),
                )
              )}
            </article>
          </div>

          {chaptersOpen && readerDoc.chapters.length > 0 && (
            <aside className="text-reader-outline" aria-label={t("章节大纲")}>
              <div className="text-reader-outline-title">{t("章节大纲")}</div>
              <ul className="text-reader-outline-list">
                {readerDoc.chapters.map((ch) => (
                  <li key={ch.id}>
                    <button
                      type="button"
                      className={`text-reader-chapter-btn is-level-${ch.level}`}
                      onClick={() => {
                        const target = readerScrollRef.current?.querySelector(
                          `[id="${ch.id}"]`,
                        );
                        target?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }}
                    >
                      <span>{ch.title}</span>
                      <span className="text-reader-chapter-line">L{ch.line}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </aside>
          )}
        </div>
      )}

      {subMode === "kv" && (
        <div className="text-kv-view">
          <div className="text-kv-controls">
            <div className="text-log-input-box">
              <Search size={13} strokeWidth={1.9} />
              <input
                type="text"
                value={kvFilter}
                onChange={(e) => setKvFilter(e.target.value)}
                placeholder={t("筛选键名、键值或分组…")}
                aria-label={t("筛选键名、键值或分组…")}
                spellCheck={false}
              />
            </div>

            <label className="text-affix-check">
              <input
                type="checkbox"
                checked={decodeUnicode}
                onChange={(e) => setDecodeUnicode(e.target.checked)}
              />
              <span>{t("自动解码 \\uXXXX (Java Properties)")}</span>
            </label>
          </div>

          <div className="text-kv-scroll">
            {kvSections.length === 0 ? (
              <div className="text-analyze-empty">
                {t("未检测到 key=value 或 [section] 配置项")}
              </div>
            ) : (
              kvSections.map((section, secIdx) => (
                <section
                  key={`${section.name || "root"}-${secIdx}`}
                  className="text-kv-section"
                >
                  <header className="text-kv-section-header">
                    <span>
                      {section.name
                        ? section.name.startsWith("[")
                          ? section.name
                          : `[${section.name}]`
                        : t("默认分组")}
                    </span>
                    <span className="text-kv-section-count">{section.entries.length}</span>
                  </header>
                  <table className="text-kv-table">
                    <tbody>
                      {section.entries.map((entry) => {
                        const displayVal = decodeUnicode
                          ? entry.decodedValue
                          : entry.rawValue;
                        const isEditing = editingKvLine === entry.line;
                        const jumpTitle = t("点击跳回编辑模式第 {line} 行", { line: entry.line });
                        return (
                          <tr
                            key={`${entry.line}-${entry.key}`}
                            className={isEditing ? "is-editing" : undefined}
                          >
                            <td
                              className="kv-line"
                              title={jumpTitle}
                              onClick={() => onJumpToEditLine(entry.line)}
                            >
                              L{entry.line}
                            </td>
                            <td
                              className="kv-key"
                              title={jumpTitle}
                              onClick={() => onJumpToEditLine(entry.line)}
                            >
                              {entry.key}
                            </td>
                            <td
                              className="kv-val"
                              title={
                                isEditing
                                  ? undefined
                                  : onChange && !entry.multiline
                                    ? t("双击键值可直接行内修改")
                                    : undefined
                              }
                              onDoubleClick={(e) => {
                                if (!onChange || entry.multiline) return;
                                e.stopPropagation();
                                startKvEdit(entry);
                              }}
                            >
                              {isEditing ? (
                                <div
                                  className="kv-inline-editor"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <input
                                    type="text"
                                    autoFocus
                                    className="kv-inline-input"
                                    value={editingKvDraft}
                                    aria-label={entry.key}
                                    spellCheck={false}
                                    onChange={(e) => setEditingKvDraft(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                                      if (e.key === "Enter") {
                                        e.preventDefault();
                                        commitKvEdit(entry);
                                      } else if (e.key === "Escape") {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        setEditingKvLine(null);
                                      }
                                    }}
                                  />
                                  <button
                                    type="button"
                                    className="icon-btn icon-btn-sm"
                                    title={t("保存修改")}
                                    aria-label={t("保存修改")}
                                    onClick={() => commitKvEdit(entry)}
                                  >
                                    <Check size={12} strokeWidth={2.2} />
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-btn icon-btn-sm"
                                    title={t("取消")}
                                    aria-label={t("取消")}
                                    onClick={() => setEditingKvLine(null)}
                                  >
                                    <X size={12} strokeWidth={2} />
                                  </button>
                                </div>
                              ) : (
                                <>
                                  <span>{displayVal}</span>
                                  {entry.hasUnicodeEscape && decodeUnicode && (
                                    <span className="kv-unicode-badge">Unicode</span>
                                  )}
                                </>
                              )}
                            </td>
                            <td className="kv-actions">
                              <div className="kv-action-group">
                                {onChange && !isEditing && !entry.multiline && (
                                  <button
                                    type="button"
                                    className="icon-btn icon-btn-sm"
                                    title={t("编辑键值")}
                                    aria-label={t("编辑键值")}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      startKvEdit(entry);
                                    }}
                                  >
                                    <Pencil size={12} strokeWidth={1.9} />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="icon-btn icon-btn-sm"
                                  title={t("复制键值")}
                                  aria-label={t("复制键值")}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void navigator.clipboard
                                      .writeText(displayVal)
                                      .then(() =>
                                        onNotify?.(t("已复制键值"), "success"),
                                      )
                                      .catch(() =>
                                        onNotify?.(t("剪贴板写入失败"), "warning"),
                                      );
                                  }}
                                >
                                  <Copy size={12} strokeWidth={1.9} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </section>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
