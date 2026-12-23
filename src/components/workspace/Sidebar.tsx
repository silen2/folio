import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LocateFixed,
  Monitor,
  Moon,
  PanelLeftClose,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Star,
  Sun,
  X,
} from "lucide-react";
import appIcon from "../../assets/folio-icon.png";
import type {
  FileKind,
  FileNode,
  Locale,
  ThemePreference,
} from "../../types/workspace";
import { localeShortLabel, type Translator } from "../../lib/i18n";
import {
  ALL_FILE_KINDS,
  ALL_FILE_SUB_EXTENSIONS,
  FILE_KIND_EXTENSIONS,
  samePath,
} from "../../lib/paths";
import { SegmentedTrack } from "../chrome/SegmentedTrack";
import { FileTree } from "./FileTree";

export interface SidebarProps {
  workspaceName: string;
  width: number;
  visible?: boolean;
  nodes: FileNode[];
  favoriteNodes?: FileNode[];
  expanded: Set<string>;
  activePath?: string;
  contextNodePath?: string;
  kinds: Set<FileKind>;
  selectedExtensions?: ReadonlySet<string>;
  canGoBack: boolean;
  canGoForward: boolean;
  menuOpen: boolean;
  findShortcut: string;
  themePreference: ThemePreference;
  locale: Locale;
  onToggleMenu: () => void;
  onCollapseSidebar: () => void;
  onOpenSearch: () => void;
  onHistory: (direction: -1 | 1) => void;
  onToggleKind: (kind: FileKind) => void;
  onToggleExtension?: (ext: string) => void;
  onResetFilters?: () => void;
  onLocateActive: () => void;
  onNewEntry: () => void;
  onToggleDir: (path: string) => void;
  onOpenFile: (node: FileNode) => void;
  onToggleFavorite?: (node: FileNode) => void;
  onOpenContextMenu: (node: FileNode, x: number, y: number) => void;
  onRenameNode?: (node: FileNode) => void;
  onDeleteNode?: (node: FileNode) => void;
  onSelectTheme: (theme: ThemePreference) => void;
  onToggleLocale: () => void;
  onOpenSettings: () => void;
  t: Translator;
}

const KIND_META: Record<FileKind, { label: string; fullExts: string }> = {
  md: {
    label: "Markdown",
    fullExts: ".md, .markdown",
  },
  json: {
    label: "JSON",
    fullExts: ".json, .jsonc, .jsonl, .ndjson",
  },
  text: {
    label: "文本与日志",
    fullExts: ".txt, .log, .ini, .cfg, .conf, .properties, .env, .sql, .yaml, .yml, .toml, .xml",
  },
  csv: {
    label: "表格与 Excel",
    fullExts: ".csv, .tsv, .xlsx",
  },
};

const THEME_BUTTONS: { id: ThemePreference; label: string; icon: typeof Sun }[] = [
  { id: "light", label: "纯净白", icon: Sun },
  { id: "paper", label: "暖纸白", icon: BookOpen },
  { id: "dark", label: "深邃暗", icon: Moon },
  { id: "system", label: "跟随系统", icon: Monitor },
];

export function Sidebar({
  workspaceName,
  width,
  visible = true,
  nodes,
  favoriteNodes = [],
  expanded,
  activePath,
  contextNodePath,
  kinds,
  selectedExtensions,
  canGoBack,
  canGoForward,
  menuOpen,
  findShortcut,
  themePreference,
  locale,
  onToggleMenu,
  onCollapseSidebar,
  onOpenSearch,
  onHistory,
  onToggleKind,
  onToggleExtension,
  onResetFilters,
  onLocateActive,
  onNewEntry,
  onToggleDir,
  onOpenFile,
  onToggleFavorite,
  onOpenContextMenu,
  onRenameNode,
  onDeleteNode,
  onSelectTheme,
  onToggleLocale,
  onOpenSettings,
  t,
}: SidebarProps) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filterMaxHeight, setFilterMaxHeight] = useState<number | undefined>(undefined);
  const [expandedFilterKinds, setExpandedFilterKinds] = useState<Set<FileKind>>(() => new Set());
  const [favoritesExpanded, setFavoritesExpanded] = useState(true);
  const filterRef = useRef<HTMLDivElement>(null);
  const filterBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!filtersOpen) {
      setFilterMaxHeight(undefined);
      return;
    }
    const updateMaxHeight = () => {
      const sectionBar = filterBtnRef.current?.closest(".sidebar-section-bar");
      const rect = sectionBar?.getBoundingClientRect();
      if (rect && window.innerHeight > 0 && rect.bottom > 0) {
        const available = Math.floor(window.innerHeight - rect.bottom - 14);
        setFilterMaxHeight(Math.max(140, Math.min(420, available)));
      }
    };
    updateMaxHeight();
    window.addEventListener("resize", updateMaxHeight);
    return () => window.removeEventListener("resize", updateMaxHeight);
  }, [filtersOpen, favoriteNodes.length, favoritesExpanded]);

  useEffect(() => {
    if (!visible) {
      setFiltersOpen(false);
    }
  }, [visible]);

  useEffect(() => {
    const onDismiss = () => setFiltersOpen(false);
    window.addEventListener("folio:dismiss-popovers", onDismiss);
    return () => window.removeEventListener("folio:dismiss-popovers", onDismiss);
  }, []);

  useEffect(() => {
    if (!filtersOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        filterRef.current &&
        !filterRef.current.contains(target) &&
        filterBtnRef.current &&
        !filterBtnRef.current.contains(target)
      ) {
        setFiltersOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape") {
        if (document.querySelector(".modal-backdrop")) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        setFiltersOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [filtersOpen]);

  const effectiveExts = useMemo(() => {
    if (selectedExtensions) return selectedExtensions;
    const derived = new Set<string>();
    for (const kind of ALL_FILE_KINDS) {
      if (kinds.has(kind)) {
        for (const ext of FILE_KIND_EXTENSIONS[kind]) derived.add(ext);
      }
    }
    return derived;
  }, [kinds, selectedExtensions]);

  const isFiltered = effectiveExts.size < ALL_FILE_SUB_EXTENSIONS.length;

  const toggleExpandFilterKind = (kind: FileKind) => {
    setExpandedFilterKinds((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  };

  return (
    <aside className="sidebar" style={{ width }}>
      <div className="sidebar-top" data-tauri-drag-region>
        <button
          type="button"
          className={`sidebar-workspace-btn ${menuOpen ? "is-active" : ""}`}
          title={`${workspaceName} · ${t("主菜单")}`}
          aria-label={t("主菜单")}
          aria-expanded={menuOpen}
          onClick={onToggleMenu}
        >
          <img src={appIcon} alt="Folio" />
          <span className="sidebar-workspace-name">{workspaceName}</span>
          <ChevronDown size={13} strokeWidth={2} className="sidebar-workspace-chevron" />
        </button>

        <button
          type="button"
          className="icon-btn"
          title={t("收起侧边栏")}
          aria-label={t("收起侧边栏")}
          onClick={onCollapseSidebar}
        >
          <PanelLeftClose size={15} strokeWidth={1.85} />
        </button>
      </div>

      <div className="sidebar-search-wrap">
        <button
          type="button"
          className="sidebar-search-btn"
          aria-label={t("搜索")}
          onClick={onOpenSearch}
        >
          <Search size={14} strokeWidth={1.9} />
          <span className="sidebar-search-label">{t("搜索文档…")}</span>
          {findShortcut && <kbd className="keycap">{findShortcut}</kbd>}
        </button>
      </div>

      {favoriteNodes.length > 0 && (
        <div className="sidebar-favorites" aria-label={t("收藏文档")}>
          <button
            type="button"
            className="sidebar-favorites-header"
            aria-expanded={favoritesExpanded}
            onClick={() => setFavoritesExpanded((v) => !v)}
          >
            <span className="sidebar-favorites-title">
              {favoritesExpanded ? (
                <ChevronDown size={12} strokeWidth={2} />
              ) : (
                <ChevronRight size={12} strokeWidth={2} />
              )}
              <Star size={12} strokeWidth={2} className="sidebar-favorites-star" />
              <span>{t("收藏文档")}</span>
            </span>
            <span className="sidebar-favorites-count">{favoriteNodes.length}</span>
          </button>
          {favoritesExpanded && (
            <div className="sidebar-favorites-list">
              {favoriteNodes.map((fav) => {
                const isActive = samePath(activePath, fav.path);
                return (
                  <div
                    key={fav.path}
                    className={`sidebar-favorite-row ${isActive ? "is-active" : ""}`}
                  >
                    <button
                      type="button"
                      className="sidebar-favorite-btn"
                      title={fav.path}
                      onClick={() => onOpenFile(fav)}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        onOpenContextMenu(fav, event.clientX, event.clientY);
                      }}
                    >
                      <span className={`format-dot kind-${fav.extension ?? "text"}`} />
                      <span className="sidebar-favorite-name">{fav.name}</span>
                    </button>
                    {onToggleFavorite && (
                      <button
                        type="button"
                        className="sidebar-favorite-remove"
                        title={t("取消收藏")}
                        aria-label={t("取消收藏")}
                        onClick={() => onToggleFavorite(fav)}
                      >
                        <X size={12} strokeWidth={2} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="sidebar-section-bar">
        <span className="sidebar-section-label">{t("文件")}</span>
        <div className="sidebar-tools">
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            title={t("新建")}
            aria-label={t("新建")}
            onClick={onNewEntry}
          >
            <Plus size={14} strokeWidth={2} />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            title={t("后退到上一个打开的文件")}
            aria-label={t("后退到上一个打开的文件")}
            disabled={!canGoBack}
            onClick={() => onHistory(-1)}
          >
            <ChevronLeft size={14} strokeWidth={2} />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            title={t("前进到下一个打开的文件")}
            aria-label={t("前进到下一个打开的文件")}
            disabled={!canGoForward}
            onClick={() => onHistory(1)}
          >
            <ChevronRight size={14} strokeWidth={2} />
          </button>
          <button
            ref={filterBtnRef}
            type="button"
            className={`icon-btn icon-btn-sm ${filtersOpen || isFiltered ? "is-active" : ""}`}
            title={t("筛选文件类型")}
            aria-label={t("筛选文件类型")}
            aria-expanded={filtersOpen}
            onClick={() => {
              const next = !filtersOpen;
              if (next) {
                window.dispatchEvent(new CustomEvent("folio:dismiss-popovers"));
              }
              setFiltersOpen(next);
            }}
          >
            <SlidersHorizontal size={13} strokeWidth={2} />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            title={t("定位当前文件")}
            aria-label={t("定位当前文件")}
            disabled={!activePath}
            onClick={onLocateActive}
          >
            <LocateFixed size={13} strokeWidth={2} />
          </button>
        </div>

        {filtersOpen && (
          <div
            ref={filterRef}
            className="filter-popover"
            role="region"
            aria-label={t("显示文件类型")}
            style={filterMaxHeight ? { maxHeight: `${filterMaxHeight}px` } : undefined}
          >
            <div className="filter-popover-title">{t("显示文件类型")}</div>
            <div className="filter-groups">
              {ALL_FILE_KINDS.map((kind) => {
                const meta = KIND_META[kind];
                const subExts = FILE_KIND_EXTENSIONS[kind];
                const selectedCount = subExts.filter((ext) => effectiveExts.has(ext)).length;
                const allSelected = selectedCount === subExts.length;
                const isPartial = selectedCount > 0 && !allSelected;
                const isExpanded = expandedFilterKinds.has(kind);

                return (
                  <div key={kind} className="filter-group">
                    <div className="filter-group-row">
                      <input
                        type="checkbox"
                        className="filter-group-checkbox"
                        aria-label={t(meta.label)}
                        checked={allSelected}
                        ref={(el) => {
                          if (el) el.indeterminate = isPartial;
                        }}
                        onChange={() => onToggleKind(kind)}
                      />
                      <button
                        type="button"
                        className="filter-group-toggle"
                        aria-expanded={isExpanded}
                        title={`${t(meta.label)} (${meta.fullExts})`}
                        onClick={() => toggleExpandFilterKind(kind)}
                      >
                        <span className={`format-dot kind-${kind}`} />
                        <span className="filter-group-name">{t(meta.label)}</span>
                        <span
                          className={`filter-group-count ${isPartial ? "is-partial" : selectedCount === 0 ? "is-empty" : ""}`}
                        >
                          {selectedCount}/{subExts.length}
                        </span>
                        <ChevronRight
                          size={12}
                          strokeWidth={2}
                          className={`filter-group-chevron ${isExpanded ? "is-open" : ""}`}
                        />
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="filter-sublist" role="group" aria-label={t(meta.label)}>
                        {subExts.map((ext) => (
                          <label
                            key={ext}
                            className="filter-sub-option"
                            title={
                              ext === "env" ? ".env, .env.local, .env.production…" : `.${ext}`
                            }
                          >
                            <input
                              type="checkbox"
                              checked={effectiveExts.has(ext)}
                              onChange={() =>
                                onToggleExtension ? onToggleExtension(ext) : onToggleKind(kind)
                              }
                            />
                            <span className="filter-sub-ext">.{ext}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="filter-summary">
              <span>
                {t("已选 {count}/{total}", {
                  count: effectiveExts.size,
                  total: ALL_FILE_SUB_EXTENSIONS.length,
                })}
              </span>
              {isFiltered && onResetFilters && (
                <button type="button" className="filter-reset-btn" onClick={onResetFilters}>
                  {t("全选")}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="sidebar-tree-scroll">
        {nodes.length > 0 ? (
          <FileTree
            nodes={nodes}
            expanded={expanded}
            activePath={activePath}
            contextNodePath={contextNodePath}
            onToggleDir={onToggleDir}
            onOpenFile={onOpenFile}
            onOpenContextMenu={onOpenContextMenu}
            onRenameNode={onRenameNode}
            onDeleteNode={onDeleteNode}
            t={t}
          />
        ) : (
          <div className="sidebar-empty">
            <span>{t("此工作区中暂无符合筛选条件的文档。")}</span>
            {isFiltered && onResetFilters && (
              <button
                type="button"
                className="sidebar-empty-reset-btn"
                onClick={onResetFilters}
              >
                {t("显示全部类型")}
              </button>
            )}
          </div>
        )}
      </div>

      <div className="sidebar-footer">
        <SegmentedTrack
          activeKey={themePreference}
          className="sidebar-theme-group"
          role="radiogroup"
          aria-label={t("主题风格")}
        >
          {THEME_BUTTONS.map((btn) => {
            const Icon = btn.icon;
            const selected = themePreference === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                role="radio"
                aria-checked={selected}
                className={`sidebar-theme-btn ${selected ? "is-selected" : ""}`}
                title={t(btn.label)}
                aria-label={t(btn.label)}
                onClick={() => onSelectTheme(btn.id)}
              >
                <Icon size={13.5} strokeWidth={1.9} />
              </button>
            );
          })}
        </SegmentedTrack>

        <div className="sidebar-footer-actions">
          <button
            type="button"
            className="sidebar-locale-btn"
            title={t("界面语言")}
            onClick={onToggleLocale}
          >
            {localeShortLabel(locale)}
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            title={t("设置")}
            aria-label={t("设置")}
            onClick={onOpenSettings}
          >
            <Settings size={14} strokeWidth={1.85} />
          </button>
        </div>
      </div>
    </aside>
  );
}
