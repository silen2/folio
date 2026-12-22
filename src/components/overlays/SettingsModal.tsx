import { useEffect, useState } from "react";
import {
  BookOpen,
  Check,
  Keyboard,
  Monitor,
  Palette,
  SlidersHorizontal,
  X,
} from "lucide-react";
import appIcon from "../../assets/folio-icon.png";
import type {
  AppearanceSettings,
  GeneralSettings,
  Locale,
  PageWidth,
  ShortcutSettings,
  TextTypeSettings,
  ThemePreference,
  UpdateStatus,
  ViewMode,
} from "../../types/workspace";
import { LOCALE_OPTIONS, type Translator } from "../../lib/i18n";
import { APP_VERSION, parseChangelogSections } from "../../lib/changelog";
import { canRecordShortcut, normaliseShortcut } from "../../lib/shortcuts";
import { PageWidthPicker } from "../workspace/PageWidthPicker";
import { SegmentedTrack } from "../chrome/SegmentedTrack";
import { Modal } from "./Modal";

export type SettingsTab = "appearance" | "general" | "reading" | "shortcuts";

export interface SettingsModalProps {
  initialTab?: SettingsTab;
  locale: Locale;
  appearance: AppearanceSettings;
  textTypes: TextTypeSettings;
  general?: GeneralSettings;
  shortcuts: ShortcutSettings;
  recentCount: number;
  appVersion?: string;
  updateStatus: UpdateStatus;
  updateVersion?: string;
  updateNotes?: string;
  updateProgress?: number;
  updateError?: string;
  updateProxy?: string;
  onChangeLocale: (locale: Locale) => void;
  onChangeTheme: (theme: ThemePreference) => void;
  onChangePageWidth?: (width: PageWidth) => void;
  onChangeFontFamily: (font: string) => void;
  onChangeFontSize: (size: number) => void;
  onChangeLineHeight: (lineHeight: number) => void;
  onChangeMarkdownView: (mode: ViewMode) => void;
  onToggleMarkdownSyncScroll: (enabled: boolean) => void;
  onToggleAutoSave: (enabled: boolean) => void;
  onChangeAutoSaveDelay: (delayMs: number) => void;
  onToggleAllowRemoteSchema?: (enabled: boolean) => void;
  onToggleEditorWordWrap?: (enabled: boolean) => void;
  onToggleEditorShowWhitespace?: (enabled: boolean) => void;
  onChangeEditorTabSize?: (tabSize: 2 | 4) => void;
  onChangeMarkdownImageDir?: (dir: string) => void;
  onToggleMarkdownCompressImages?: (enabled: boolean) => void;
  onToggleAutoCheckUpdates?: (enabled: boolean) => void;
  onToggleRestoreSession?: (enabled: boolean) => void;
  onChangeShortcut: (key: keyof ShortcutSettings, value: string) => void;
  onClearRecent: () => void;
  onChangeUpdateProxy?: (proxy: string) => void;
  onCheckUpdates: () => void;
  onCancelUpdateCheck?: () => void;
  onInstallUpdate: () => void;
  onOpenWhatsNew?: () => void;
  disableEscape?: boolean;
  onClose: () => void;
  t: Translator;
}

const FONT_OPTIONS = [
  "JetBrains Mono",
  "Cascadia Code",
  "Consolas",
  "Microsoft YaHei Mono",
];

const THEME_CARDS: { id: ThemePreference; label: string }[] = [
  { id: "light", label: "纯净白" },
  { id: "paper", label: "暖纸白" },
  { id: "dark", label: "深邃暗" },
  { id: "system", label: "跟随系统" },
];

export function SettingsModal({
  initialTab = "appearance",
  locale,
  appearance,
  textTypes,
  general = { autoCheckUpdates: true, restoreSession: true },
  shortcuts,
  recentCount,
  appVersion = APP_VERSION,
  updateStatus,
  updateVersion,
  updateNotes,
  updateProgress,
  updateError,
  updateProxy = "",
  onChangeLocale,
  onChangeTheme,
  onChangePageWidth,
  onChangeFontFamily,
  onChangeFontSize,
  onChangeLineHeight,
  onChangeMarkdownView,
  onToggleMarkdownSyncScroll,
  onToggleAutoSave,
  onChangeAutoSaveDelay,
  onToggleAllowRemoteSchema,
  onToggleEditorWordWrap,
  onToggleEditorShowWhitespace,
  onChangeEditorTabSize,
  onChangeMarkdownImageDir,
  onToggleMarkdownCompressImages,
  onToggleAutoCheckUpdates,
  onToggleRestoreSession,
  onChangeShortcut,
  onClearRecent,
  onChangeUpdateProxy,
  onCheckUpdates,
  onCancelUpdateCheck,
  onInstallUpdate,
  onOpenWhatsNew,
  disableEscape = false,
  onClose,
  t,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [recording, setRecording] = useState<keyof ShortcutSettings>();
  const [shortcutConflict, setShortcutConflict] = useState("");
  const [fontSizeDraft, setFontSizeDraft] = useState(String(appearance.fontSize));
  const [lineHeightDraft, setLineHeightDraft] = useState(String(appearance.lineHeight));

  useEffect(() => {
    setFontSizeDraft(String(appearance.fontSize));
  }, [appearance.fontSize]);

  useEffect(() => {
    setLineHeightDraft(String(appearance.lineHeight));
  }, [appearance.lineHeight]);

  const commitFontSizeDraft = () => {
    const parsed = Number(fontSizeDraft);
    if (!fontSizeDraft.trim() || !Number.isFinite(parsed)) {
      setFontSizeDraft(String(appearance.fontSize));
      return;
    }
    const clamped = Math.min(24, Math.max(11, Math.round(parsed)));
    onChangeFontSize(clamped);
    setFontSizeDraft(String(clamped));
  };

  const commitLineHeightDraft = () => {
    const parsed = Number(lineHeightDraft);
    if (!lineHeightDraft.trim() || !Number.isFinite(parsed)) {
      setLineHeightDraft(String(appearance.lineHeight));
      return;
    }
    const clamped = Math.round(Math.min(2.4, Math.max(1.2, parsed)) * 100) / 100;
    onChangeLineHeight(clamped);
    setLineHeightDraft(String(clamped));
  };

  useEffect(() => {
    if (!recording) return;
    const reservedGlobal = new Set([
      "Ctrl+S",
      "Ctrl+P",
      "Ctrl+Shift+P",
      "Ctrl+W",
      "Ctrl+B",
      "Ctrl+,",
      "Ctrl+Alt+S",
      "Ctrl+/",
      "Ctrl+\\",
      "Ctrl+=",
      "Ctrl++",
      "Ctrl+Shift++",
      "Ctrl+-",
      "Ctrl+_",
      "Ctrl+Shift+_",
      "Ctrl+0",
      "Ctrl+G",
      "Ctrl+H",
      "Ctrl+N",
      "Ctrl+Shift+T",
      "Ctrl+Tab",
      "Ctrl+Shift+Tab",
      "Ctrl+C",
      "Ctrl+V",
      "Ctrl+X",
      "Ctrl+A",
      "Ctrl+Z",
      "Ctrl+Y",
      "Ctrl+Shift+Z",
      "Ctrl+D",
      "Alt+Z",
      "F2",
      "F11",
      "Ctrl+1",
      "Ctrl+2",
      "Ctrl+3",
      "Ctrl+4",
      "Ctrl+5",
      "Ctrl+6",
      "Ctrl+7",
      "Ctrl+8",
      "Ctrl+9",
    ]);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") {
        setShortcutConflict("");
        setRecording(undefined);
        return;
      }
      if (
        (event.key === "Backspace" || event.key === "Delete") &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey
      ) {
        onChangeShortcut(recording, "");
        setShortcutConflict("");
        setRecording(undefined);
        return;
      }
      if (["Control", "Shift", "Alt", "Meta"].includes(event.key)) return;
      if (!canRecordShortcut(event)) return;
      const recorded = normaliseShortcut(event);
      const sibling = recording === "find" ? shortcuts.projectFind : shortcuts.find;
      if (reservedGlobal.has(recorded)) {
        setShortcutConflict(
          t("快捷键 {key} 已被系统或核心编辑功能占用，请换用其他组合键。", { key: recorded }),
        );
        return;
      }
      if (sibling && recorded === sibling) {
        setShortcutConflict(
          t("快捷键 {key} 已被另一项搜索快捷键占用，请换用其他组合键。", { key: recorded }),
        );
        return;
      }
      setShortcutConflict("");
      onChangeShortcut(recording, recorded);
      setRecording(undefined);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onChangeShortcut, recording, shortcuts.find, shortcuts.projectFind, t]);

  const navItems: { id: SettingsTab; label: string; icon: typeof Palette }[] = [
    { id: "appearance", label: "外观", icon: Palette },
    { id: "general", label: "通用", icon: SlidersHorizontal },
    { id: "reading", label: "阅读与编辑", icon: BookOpen },
    { id: "shortcuts", label: "快捷键", icon: Keyboard },
  ];

  const activeTitle = navItems.find((item) => item.id === tab)?.label ?? "外观";

  return (
    <Modal
      onClose={onClose}
      disableEscape={Boolean(recording || disableEscape)}
      disableFocusTrap={Boolean(recording)}
    >
      <div className="settings-dialog" role="dialog" aria-modal="true" aria-label={t("偏好设置")}>
        <nav className="settings-nav">
          <div className="settings-nav-brand">
            <img src={appIcon} alt="" />
            <span>Folio</span>
          </div>
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={`settings-nav-item ${tab === item.id ? "is-active" : ""}`}
                onClick={() => {
                  setRecording(undefined);
                  setShortcutConflict("");
                  setTab(item.id);
                }}
              >
                <Icon size={15} strokeWidth={1.85} />
                <span>{t(item.label)}</span>
              </button>
            );
          })}
        </nav>

        <div className="settings-main">
          <div className="settings-main-header">
            <h2>{t(activeTitle)}</h2>
            <button
              type="button"
              className="icon-btn"
              title={t("关闭设置")}
              aria-label={t("关闭设置")}
              onClick={onClose}
            >
              <X size={16} strokeWidth={1.9} />
            </button>
          </div>

          <div className="settings-body">
            {tab === "appearance" && (
              <>
                <section className="settings-section">
                  <h3 className="settings-section-title">{t("主题风格")}</h3>
                  <p className="settings-section-desc">
                    {t("支持纯净白、暖纸白、深邃暗以及自动跟随系统外观，全量同步文档与编辑器色彩。")}
                  </p>
                  <div className="theme-cards" role="radiogroup" aria-label={t("主题风格")}>
                    {THEME_CARDS.map((card) => {
                      const selected = appearance.theme === card.id;
                      return (
                        <button
                          key={card.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          className={`theme-card ${selected ? "is-selected" : ""}`}
                          onClick={() => onChangeTheme(card.id)}
                        >
                          <div className={`theme-swatch is-${card.id}`}>
                            {card.id === "system" ? (
                              <Monitor size={18} strokeWidth={1.8} style={{ color: "#2563eb" }} />
                            ) : (
                              <>
                                <div className="theme-swatch-rail" />
                                <div className="theme-swatch-page">
                                  <div className="theme-swatch-line" />
                                  <div className="theme-swatch-line short" />
                                  <div className="theme-swatch-line short" />
                                </div>
                              </>
                            )}
                          </div>
                          <span className="theme-card-label">
                            <span>{t(card.label)}</span>
                            {selected && <Check size={13} strokeWidth={2.5} />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section className="settings-section">
                  <h3 className="settings-section-title">{t("页宽设置")}</h3>
                  <p className="settings-section-desc">
                    {t("控制 Markdown 与纯文本阅读时的正文最大宽度，与顶栏菜单实时同步。")}
                  </p>
                  <div className="settings-page-width-wrap">
                    <PageWidthPicker
                      value={appearance.pageWidth}
                      onChange={(width) => onChangePageWidth?.(width)}
                      t={t}
                    />
                  </div>
                </section>

                <section className="settings-section">
                  <h3 className="settings-section-title">{t("编辑器字体")}</h3>
                  <p className="settings-section-desc">
                    {t("控制源码编辑区、JSON 代码编辑器与 CSV 表格的等宽排版。")}
                  </p>
                  <div className="settings-grid-3">
                    <label className="field-group">
                      <span className="field-label">{t("字体")}</span>
                      <select
                        className="field-select"
                        value={appearance.fontFamily}
                        onChange={(event) => onChangeFontFamily(event.target.value)}
                      >
                        {FONT_OPTIONS.map((font) => (
                          <option key={font} value={font}>
                            {font}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field-group">
                      <span className="field-label">{t("字号")}</span>
                      <input
                        type="number"
                        className="field-input"
                        min={11}
                        max={24}
                        value={fontSizeDraft}
                        onChange={(event) => {
                          const raw = event.target.value;
                          setFontSizeDraft(raw);
                          const parsed = Number(raw);
                          if (raw.trim() && Number.isFinite(parsed) && parsed >= 11 && parsed <= 24) {
                            onChangeFontSize(parsed);
                          }
                        }}
                        onBlur={commitFontSizeDraft}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            commitFontSizeDraft();
                          }
                        }}
                      />
                    </label>
                    <label className="field-group">
                      <span className="field-label">{t("行高")}</span>
                      <input
                        type="number"
                        className="field-input"
                        min={1.2}
                        max={2.4}
                        step={0.05}
                        value={lineHeightDraft}
                        onChange={(event) => {
                          const raw = event.target.value;
                          setLineHeightDraft(raw);
                          const parsed = Number(raw);
                          if (raw.trim() && Number.isFinite(parsed) && parsed >= 1.2 && parsed <= 2.4) {
                            onChangeLineHeight(parsed);
                          }
                        }}
                        onBlur={commitLineHeightDraft}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            commitLineHeightDraft();
                          }
                        }}
                      />
                    </label>
                  </div>

                  <div
                    className="typography-preview"
                    style={{
                      fontFamily: `${appearance.fontFamily}, var(--font-mono)`,
                      fontSize: `${appearance.fontSize}px`,
                      lineHeight: appearance.lineHeight,
                    }}
                  >
                    {`# Folio\n{ "theme": "${appearance.theme}", "readable": true }`}
                  </div>
                </section>
              </>
            )}

            {tab === "general" && (
              <>
                <section className="settings-section">
                  <div className="settings-inline-row">
                    <div>
                      <h3 className="settings-section-title">{t("界面语言")}</h3>
                      <p className="settings-section-desc">{t("修改后立即生效。")}</p>
                    </div>
                    <SegmentedTrack activeKey={locale} className="segmented">
                      {LOCALE_OPTIONS.map((option) => (
                        <button
                          key={option.id}
                          type="button"
                          className={`segmented-item ${locale === option.id ? "is-selected" : ""}`}
                          onClick={() => onChangeLocale(option.id)}
                        >
                          {option.label}
                        </button>
                      ))}
                    </SegmentedTrack>
                  </div>
                </section>

                <section className="settings-section">
                  <div className="settings-inline-row">
                    <div>
                      <div className="settings-title-with-badge">
                        <h3 className="settings-section-title">{t("应用更新")}</h3>
                        <span className="update-version-pill">v{appVersion}</span>
                      </div>
                      <p className="settings-section-desc">
                        {updateStatus === "available"
                          ? t("发现 Folio {version}，可下载并静默更新。", {
                              version: updateVersion ?? "",
                            })
                          : updateStatus === "current"
                            ? t("当前已是最新版本。")
                            : updateStatus === "checking"
                              ? t("正在检查更新…")
                              : updateStatus === "installing"
                                ? updateProgress !== undefined
                                  ? t("正在下载更新… {progress}%（完成后自动静默更新并重启）", {
                                      progress: updateProgress,
                                    })
                                  : t("正在下载并静默安装更新…")
                                : updateStatus === "error" && updateError
                                  ? updateError
                                  : t("从 Folio 的正式发布版本检查更新，支持下载后自动静默重启升级。")}
                      </p>
                    </div>
                    <div className="settings-action-group">
                      {onOpenWhatsNew && (
                        <button
                          type="button"
                          className="btn"
                          onClick={() => {
                            onClose();
                            onOpenWhatsNew();
                          }}
                        >
                          {t("查看更新日志")}
                        </button>
                      )}
                      {updateStatus === "available" ? (
                        <button type="button" className="btn btn-primary" onClick={onInstallUpdate}>
                          {t("下载并安装 {version}", { version: updateVersion ?? "" })}
                        </button>
                      ) : updateStatus === "checking" && onCancelUpdateCheck ? (
                        <button type="button" className="btn" onClick={onCancelUpdateCheck}>
                          {t("取消")}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn"
                          disabled={updateStatus === "checking" || updateStatus === "installing"}
                          onClick={onCheckUpdates}
                        >
                          {t("检查更新")}
                        </button>
                      )}
                    </div>
                  </div>
                  {updateStatus === "installing" && (
                    <div
                      className="update-progress-track"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={updateProgress ?? 0}
                    >
                      <div
                        className="update-progress-fill"
                        style={{ width: `${Math.max(4, updateProgress ?? 0)}%` }}
                      />
                    </div>
                  )}
                  {updateStatus === "available" && updateNotes?.trim() && (
                    <div className="update-notes-preview">
                      <div className="update-notes-preview-title">
                        {t("v{version} 更新内容", { version: updateVersion ?? "" })}
                      </div>
                      <ul className="update-notes-preview-list">
                        {parseChangelogSections(updateNotes)
                          .flatMap((section) => section.items)
                          .slice(0, 6)
                          .map((item, idx) => (
                            <li key={idx}>{item.text.replace(/\*\*/g, "")}</li>
                          ))}
                      </ul>
                    </div>
                  )}
                  {onChangeUpdateProxy && (
                    <label className="field-group" style={{ marginTop: 4 }}>
                      <span className="field-label">{t("更新代理（可选）")}</span>
                      <input
                        type="text"
                        className="field-input"
                        value={updateProxy}
                        onChange={(event) => onChangeUpdateProxy(event.target.value)}
                        placeholder={t("例如 http://127.0.0.1:7890（留空则使用系统默认网络）")}
                      />
                    </label>
                  )}
                  {onToggleAutoCheckUpdates && (
                    <div className="settings-inline-row" style={{ marginTop: 8 }}>
                      <div>
                        <span className="field-label">{t("启动时自动检查更新")}</span>
                        <p className="settings-section-desc" style={{ marginTop: 2 }}>
                          {t("打开应用后后台静默检查新版本，有更新时在顶栏轻提示。")}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={general.autoCheckUpdates}
                        aria-label={t("启动时自动检查更新")}
                        className={`toggle-switch ${general.autoCheckUpdates ? "is-on" : ""}`}
                        onClick={() => onToggleAutoCheckUpdates(!general.autoCheckUpdates)}
                      >
                        <span className="toggle-thumb" />
                      </button>
                    </div>
                  )}
                </section>

                {onToggleRestoreSession && (
                  <section className="settings-section">
                    <div className="settings-inline-row">
                      <div>
                        <h3 className="settings-section-title">{t("启动时恢复上次会话")}</h3>
                        <p className="settings-section-desc">
                          {t("重新打开或更新重启后自动恢复上次的工作区、已打开标签页与当前阅读文档。")}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={general.restoreSession}
                        aria-label={t("启动时恢复上次会话")}
                        className={`toggle-switch ${general.restoreSession ? "is-on" : ""}`}
                        onClick={() => onToggleRestoreSession(!general.restoreSession)}
                      >
                        <span className="toggle-thumb" />
                      </button>
                    </div>
                  </section>
                )}

                <section className="settings-section">
                  <div className="settings-inline-row">
                    <div>
                      <h3 className="settings-section-title">{t("最近打开")}</h3>
                      <p className="settings-section-desc">
                        {t("最近文件夹仅保存在当前设备，可从欢迎页快速重新打开。")}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn"
                      disabled={recentCount === 0}
                      onClick={onClearRecent}
                    >
                      {t("清除最近记录")}
                    </button>
                  </div>
                </section>
              </>
            )}

            {tab === "reading" && (
              <>
                <section className="settings-section">
                  <h3 className="settings-section-title">{t("Markdown 默认视图")}</h3>
                  <p className="settings-section-desc">
                    {t("每次打开 Markdown 文件时自动使用的默认视图模式。")}
                  </p>
                  <div>
                    <SegmentedTrack activeKey={textTypes.markdownView} className="segmented">
                      {(
                        [
                          ["text", "源码模式"],
                          ["split", "分栏"],
                          ["preview", "阅读"],
                        ] as const
                      ).map(([mode, label]) => (
                        <button
                          key={mode}
                          type="button"
                          className={`segmented-item ${textTypes.markdownView === mode ? "is-selected" : ""}`}
                          onClick={() => onChangeMarkdownView(mode)}
                        >
                          {t(label)}
                        </button>
                      ))}
                    </SegmentedTrack>
                  </div>
                </section>

                <section className="settings-section">
                  <div className="settings-inline-row">
                    <div>
                      <h3 className="settings-section-title">{t("Markdown 分栏同步滚动")}</h3>
                      <p className="settings-section-desc">
                        {t("分栏模式下源码区与预览区双向联动滚动。")}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={textTypes.markdownSyncScroll}
                      aria-label={t("Markdown 分栏同步滚动")}
                      className={`toggle-switch ${textTypes.markdownSyncScroll ? "is-on" : ""}`}
                      onClick={() => onToggleMarkdownSyncScroll(!textTypes.markdownSyncScroll)}
                    >
                      <span className="toggle-thumb" />
                    </button>
                  </div>
                </section>

                <section className="settings-section">
                  <div className="settings-inline-row">
                    <div>
                      <h3 className="settings-section-title">{t("自动保存")}</h3>
                      <p className="settings-section-desc">
                        {t("编辑后自动延迟保存当前文档，减少手动按 Ctrl+S 的负担。")}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={textTypes.autoSave}
                      aria-label={t("自动保存")}
                      className={`toggle-switch ${textTypes.autoSave ? "is-on" : ""}`}
                      onClick={() => onToggleAutoSave(!textTypes.autoSave)}
                    >
                      <span className="toggle-thumb" />
                    </button>
                  </div>

                  {textTypes.autoSave && (
                    <div className="settings-inline-row" style={{ marginTop: 6 }}>
                      <span className="field-label">{t("保存延迟")}</span>
                      <SegmentedTrack activeKey={textTypes.autoSaveDelayMs} className="segmented">
                        {[800, 1200, 2500].map((delay) => (
                          <button
                            key={delay}
                            type="button"
                            className={`segmented-item ${textTypes.autoSaveDelayMs === delay ? "is-selected" : ""}`}
                            onClick={() => onChangeAutoSaveDelay(delay)}
                          >
                            {t("{ms} 毫秒", { ms: delay })}
                          </button>
                        ))}
                      </SegmentedTrack>
                    </div>
                  )}
                </section>

                {onToggleAllowRemoteSchema && (
                  <section className="settings-section">
                    <div className="settings-inline-row">
                      <div>
                        <h3 className="settings-section-title">
                          {t("允许拉取远程 JSON $schema（本地缓存）")}
                        </h3>
                        <p className="settings-section-desc">
                          {t("默认完全离线；开启后可自动拉取 https:// 远程 $schema 并本地缓存 7 天用于校验与补全。")}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={Boolean(textTypes.allowRemoteSchema)}
                        aria-label={t("允许拉取远程 JSON $schema（本地缓存）")}
                        className={`toggle-switch ${textTypes.allowRemoteSchema ? "is-on" : ""}`}
                        onClick={() => onToggleAllowRemoteSchema(!textTypes.allowRemoteSchema)}
                      >
                        <span className="toggle-thumb" />
                      </button>
                    </div>
                  </section>
                )}

                {onToggleEditorWordWrap && onToggleEditorShowWhitespace && onChangeEditorTabSize && (
                  <section className="settings-section">
                    <h3 className="settings-section-title">{t("源码编辑器通用偏好")}</h3>
                    <div className="settings-inline-row">
                      <div>
                        <div className="field-label">{t("默认自动换行 (Alt+Z)")}</div>
                        <p className="settings-section-desc">
                          {t("在 Markdown、JSON 与纯文本源码视图中默认开启软换行")}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={textTypes.editorWordWrap !== false}
                        aria-label={t("默认自动换行 (Alt+Z)")}
                        className={`toggle-switch ${textTypes.editorWordWrap !== false ? "is-on" : ""}`}
                        onClick={() => onToggleEditorWordWrap(textTypes.editorWordWrap === false)}
                      >
                        <span className="toggle-thumb" />
                      </button>
                    </div>

                    <div className="settings-inline-row" style={{ marginTop: 10 }}>
                      <div>
                        <div className="field-label">{t("显示不可见空白字符")}</div>
                        <p className="settings-section-desc">
                          {t("在源码编辑区柔和标示空格与制表符，便于对齐缩进")}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={Boolean(textTypes.editorShowWhitespace)}
                        aria-label={t("显示不可见空白字符")}
                        className={`toggle-switch ${textTypes.editorShowWhitespace ? "is-on" : ""}`}
                        onClick={() => onToggleEditorShowWhitespace(!textTypes.editorShowWhitespace)}
                      >
                        <span className="toggle-thumb" />
                      </button>
                    </div>

                    <div className="settings-inline-row" style={{ marginTop: 10 }}>
                      <div>
                        <div className="field-label">{t("制表符缩进宽度")}</div>
                      </div>
                      <div className="segmented" role="group" aria-label={t("制表符缩进宽度")}>
                        {([2, 4] as const).map((size) => (
                          <button
                            key={size}
                            type="button"
                            className={`segmented-item ${(textTypes.editorTabSize ?? 2) === size ? "is-selected" : ""}`}
                            onClick={() => onChangeEditorTabSize(size)}
                          >
                            {t("{count} 空格", { count: size })}
                          </button>
                        ))}
                      </div>
                    </div>

                    {onChangeMarkdownImageDir && (
                      <div className="settings-inline-row" style={{ marginTop: 12 }}>
                        <div>
                          <div className="field-label">{t("Markdown 图片保存子目录")}</div>
                          <p className="settings-section-desc">
                            {t("粘贴截图或拖入本地图片时保存至当前文档同级子目录（默认 assets）")}
                          </p>
                        </div>
                        <input
                          type="text"
                          className="field-input"
                          style={{ width: 150 }}
                          value={textTypes.markdownImageDir ?? "assets"}
                          onChange={(e) => onChangeMarkdownImageDir(e.target.value)}
                          placeholder="assets"
                          aria-label={t("Markdown 图片保存子目录")}
                          spellCheck={false}
                        />
                      </div>
                    )}

                    {onToggleMarkdownCompressImages && (
                      <div className="settings-inline-row" style={{ marginTop: 12 }}>
                        <div>
                          <div className="field-label">{t("粘贴图片自动压缩为 WebP")}</div>
                          <p className="settings-section-desc">
                            {t("粘贴截图时自动缩放超宽图片并转为轻量化 WebP，减小仓库体积（保留 GIF/SVG 原图）")}
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={Boolean(textTypes.markdownCompressImages)}
                          aria-label={t("粘贴图片自动压缩为 WebP")}
                          className={`toggle-switch ${textTypes.markdownCompressImages ? "is-on" : ""}`}
                          onClick={() =>
                            onToggleMarkdownCompressImages(!textTypes.markdownCompressImages)
                          }
                        >
                          <span className="toggle-thumb" />
                        </button>
                      </div>
                    )}
                  </section>
                )}
              </>
            )}

            {tab === "shortcuts" && (
              <section className="settings-section">
                <div className="shortcut-row">
                  <div className="shortcut-row-info">
                    <strong>{t("搜索当前文件")}</strong>
                    <span>{t("在当前打开的文档中搜索内容，点击右侧按钮后按下组合键即可录制。")}</span>
                  </div>
                  <button
                    type="button"
                    className={`shortcut-recorder ${recording === "find" ? "is-recording" : ""}`}
                    aria-pressed={recording === "find"}
                    onClick={() => {
                      setShortcutConflict("");
                      setRecording("find");
                    }}
                  >
                    {recording === "find" ? t("请按下快捷键…") : shortcuts.find || t("未设置")}
                  </button>
                </div>

                <div className="shortcut-row">
                  <div className="shortcut-row-info">
                    <strong>{t("搜索当前项目")}</strong>
                    <span>{t("搜索当前工作区中所有已勾选文件类型的内容。")}</span>
                  </div>
                  <button
                    type="button"
                    className={`shortcut-recorder ${recording === "projectFind" ? "is-recording" : ""}`}
                    aria-pressed={recording === "projectFind"}
                    onClick={() => {
                      setShortcutConflict("");
                      setRecording("projectFind");
                    }}
                  >
                    {recording === "projectFind"
                      ? t("请按下快捷键…")
                      : shortcuts.projectFind || t("未设置")}
                  </button>
                </div>

                {shortcutConflict && (
                  <p className="settings-hint" role="alert" style={{ color: "var(--danger)" }}>
                    {shortcutConflict}
                  </p>
                )}

                <p className="settings-hint">
                  {t("支持 Ctrl / Shift / Alt 组合与功能键。按 Esc 取消，按 Backspace 或 Delete 清空。")}
                </p>
              </section>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
