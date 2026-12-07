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
  Locale,
  PageWidth,
  ShortcutSettings,
  TextTypeSettings,
  ThemePreference,
  UpdateStatus,
  ViewMode,
} from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { canRecordShortcut, normaliseShortcut } from "../../lib/shortcuts";
import { PageWidthPicker } from "../workspace/PageWidthPicker";
import { Modal } from "./Modal";

export type SettingsTab = "appearance" | "general" | "reading" | "shortcuts";

export interface SettingsModalProps {
  initialTab?: SettingsTab;
  locale: Locale;
  appearance: AppearanceSettings;
  textTypes: TextTypeSettings;
  shortcuts: ShortcutSettings;
  recentCount: number;
  updateStatus: UpdateStatus;
  updateVersion?: string;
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
  onChangeShortcut: (key: keyof ShortcutSettings, value: string) => void;
  onClearRecent: () => void;
  onChangeUpdateProxy?: (proxy: string) => void;
  onCheckUpdates: () => void;
  onCancelUpdateCheck?: () => void;
  onInstallUpdate: () => void;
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
  shortcuts,
  recentCount,
  updateStatus,
  updateVersion,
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
  onChangeShortcut,
  onClearRecent,
  onChangeUpdateProxy,
  onCheckUpdates,
  onCancelUpdateCheck,
  onInstallUpdate,
  onClose,
  t,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [recording, setRecording] = useState<keyof ShortcutSettings>();

  useEffect(() => {
    if (!recording) return;
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") {
        setRecording(undefined);
        return;
      }
      if (event.key === "Backspace" || event.key === "Delete") {
        onChangeShortcut(recording, "");
        setRecording(undefined);
        return;
      }
      if (["Control", "Shift", "Alt", "Meta"].includes(event.key)) return;
      if (!canRecordShortcut(event)) return;
      onChangeShortcut(recording, normaliseShortcut(event));
      setRecording(undefined);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onChangeShortcut, recording]);

  const navItems: { id: SettingsTab; label: string; icon: typeof Palette }[] = [
    { id: "appearance", label: "外观", icon: Palette },
    { id: "general", label: "通用", icon: SlidersHorizontal },
    { id: "reading", label: "阅读与编辑", icon: BookOpen },
    { id: "shortcuts", label: "快捷键", icon: Keyboard },
  ];

  const activeTitle = navItems.find((item) => item.id === tab)?.label ?? "外观";

  return (
    <Modal onClose={onClose} disableEscape={Boolean(recording)}>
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
                        value={appearance.fontSize}
                        onChange={(event) => onChangeFontSize(Number(event.target.value))}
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
                        value={appearance.lineHeight}
                        onChange={(event) => onChangeLineHeight(Number(event.target.value))}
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
                    <div className="segmented">
                      <button
                        type="button"
                        className={`segmented-item ${locale === "zh-CN" ? "is-selected" : ""}`}
                        onClick={() => onChangeLocale("zh-CN")}
                      >
                        {t("简体中文")}
                      </button>
                      <button
                        type="button"
                        className={`segmented-item ${locale === "en-US" ? "is-selected" : ""}`}
                        onClick={() => onChangeLocale("en-US")}
                      >
                        {t("English")}
                      </button>
                    </div>
                  </div>
                </section>

                <section className="settings-section">
                  <div className="settings-inline-row">
                    <div>
                      <h3 className="settings-section-title">{t("应用更新")}</h3>
                      <p className="settings-section-desc">
                        {updateStatus === "available"
                          ? t("发现 Folio {version}，可下载并安装。", { version: updateVersion ?? "" })
                          : updateStatus === "current"
                            ? t("当前已是最新版本。")
                            : updateStatus === "checking"
                              ? t("正在检查更新…")
                              : updateStatus === "installing"
                                ? updateProgress !== undefined
                                  ? t("正在下载更新… {progress}%", { progress: updateProgress })
                                  : t("正在下载并安装更新…")
                                : updateStatus === "error" && updateError
                                  ? updateError
                                  : t("从 Folio 的正式发布版本检查更新。")}
                      </p>
                    </div>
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
                </section>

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
                    <div className="segmented">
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
                    </div>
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
                      <div className="segmented">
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
                      </div>
                    </div>
                  )}
                </section>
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
                    onClick={() => setRecording("find")}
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
                    onClick={() => setRecording("projectFind")}
                  >
                    {recording === "projectFind"
                      ? t("请按下快捷键…")
                      : shortcuts.projectFind || t("未设置")}
                  </button>
                </div>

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
