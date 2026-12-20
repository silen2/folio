import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Terminal, X } from "lucide-react";
import type { Translator } from "../../lib/i18n";
import { sliceHighlightedRanges } from "../../lib/quickOpen";
import { rankPaletteCommands, type PaletteCommand } from "../../lib/commandPalette";
import { Modal } from "./Modal";

export interface CommandPaletteModalProps {
  commands: PaletteCommand[];
  recentIds: string[];
  onExecute: (command: PaletteCommand) => void;
  onClose: () => void;
  t: Translator;
}

export function CommandPaletteModal({
  commands,
  recentIds,
  onExecute,
  onClose,
  t,
}: CommandPaletteModalProps) {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  const enabledCount = useMemo(
    () => commands.filter((cmd) => !cmd.disabled).length,
    [commands],
  );

  const rankedItems = useMemo(
    () => rankPaletteCommands(commands, query, recentIds),
    [commands, query, recentIds],
  );

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, rankedItems.length]);

  useEffect(() => {
    const row = rowRefs.current.get(selectedIndex);
    if (row && typeof row.scrollIntoView === "function") {
      row.scrollIntoView({ block: "nearest" });
    }
  }, [selectedIndex]);

  const runItem = (command: PaletteCommand) => {
    onClose();
    onExecute(command);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelectedIndex((idx) =>
        rankedItems.length ? (idx + 1) % rankedItems.length : 0,
      );
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelectedIndex((idx) =>
        rankedItems.length ? (idx - 1 + rankedItems.length) % rankedItems.length : 0,
      );
      return;
    }
    if (event.key === "Enter") {
      if (event.target instanceof HTMLButtonElement) return;
      event.preventDefault();
      const target = rankedItems[selectedIndex];
      if (target) {
        runItem(target.command);
      }
    }
  };

  return (
    <Modal onClose={onClose} alignTop>
      <div
        className="quick-open-dialog command-palette-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t("命令面板")}
        onKeyDown={handleKeyDown}
      >
        <div className="search-input-bar">
          <Terminal size={16} strokeWidth={2} className="search-input-icon" />
          <input
            ref={inputRef}
            autoFocus
            className="search-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("输入命令名称、英文关键词或拼音首字母…")}
            spellCheck={false}
          />
          <button
            type="button"
            className="icon-btn"
            title={t("关闭")}
            aria-label={t("关闭")}
            onClick={onClose}
          >
            <X size={15} strokeWidth={2} />
          </button>
        </div>

        <div className="quick-open-list" role="listbox" aria-label={t("命令面板")}>
          {rankedItems.length === 0 ? (
            <div className="search-empty">{t("未找到匹配的命令")}</div>
          ) : (
            rankedItems.map((item, idx) => {
              const isSelected = idx === selectedIndex;
              const titleChunks = sliceHighlightedRanges(item.command.title, item.titleMatches);
              const catChunks = sliceHighlightedRanges(item.command.category, item.categoryMatches);
              return (
                <button
                  key={item.command.id}
                  ref={(node) => {
                    if (node) rowRefs.current.set(idx, node);
                    else rowRefs.current.delete(idx);
                  }}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`quick-open-item command-palette-item ${isSelected ? "is-selected" : ""}`}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => runItem(item.command)}
                >
                  <span className="command-palette-cat">
                    {catChunks.map((chunk, cIdx) =>
                      chunk.match ? (
                        <mark key={cIdx}>{chunk.text}</mark>
                      ) : (
                        <span key={cIdx}>{chunk.text}</span>
                      ),
                    )}
                  </span>
                  <span className="command-palette-title">
                    {titleChunks.map((chunk, cIdx) =>
                      chunk.match ? (
                        <mark key={cIdx}>{chunk.text}</mark>
                      ) : (
                        <span key={cIdx}>{chunk.text}</span>
                      ),
                    )}
                  </span>
                  <span className="command-palette-right">
                    {item.command.badge && (
                      <span className="quick-open-badge is-active">{item.command.badge}</span>
                    )}
                    {item.isRecent && !query.trim() && !item.command.badge && (
                      <span className="quick-open-badge">{t("最近")}</span>
                    )}
                    {item.command.shortcut && (
                      <kbd className="keycap">{item.command.shortcut}</kbd>
                    )}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="search-footer">
          <span>
            {query.trim()
              ? t("匹配 {matched} / {total} 条命令", {
                  matched: rankedItems.length,
                  total: enabledCount,
                })
              : t("共 {total} 条可用命令 · 最近使用优先", { total: enabledCount })}
          </span>
          <div className="search-footer-hints">
            <span>
              <kbd className="keycap">↑↓</kbd> {t("选择")}
            </span>
            <span>
              <kbd className="keycap">Enter</kbd> {t("执行")}
            </span>
            <span>
              <kbd className="keycap">Esc</kbd> {t("关闭")}
            </span>
          </div>
        </div>
      </div>
    </Modal>
  );
}
