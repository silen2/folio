import type {
  AppearanceSettings,
  GeneralSettings,
  Locale,
  PageWidth,
  ResolvedTheme,
  ShortcutSettings,
  TextTypeSettings,
  ThemePreference,
  WorkspaceSessionSnapshot,
} from "../types/workspace";

// Preserve the legacy "better-md.*" prefix so existing users keep their settings after the Folio rebrand.
export const preferenceKeys = {
  shortcuts: "better-md.shortcuts",
  recentFolders: "better-md.recent-folders",
  recentFiles: "better-md.recent-files",
  appearance: "better-md.appearance",
  textTypes: "better-md.text-type-settings",
  locale: "better-md.locale",
  sidebarWidth: "better-md.sidebar-width",
  contentZoom: "better-md.content-zoom",
  updateProxy: "better-md.update-proxy",
  lastSeenVersion: "better-md.last-seen-version",
  pendingUpdate: "better-md.pending-update",
  general: "better-md.general-settings",
  lastSession: "better-md.last-session",
  favoriteFiles: "better-md.favorite-files",
} as const;

export const defaultShortcuts: ShortcutSettings = {
  find: "Ctrl+F",
  projectFind: "Ctrl+Shift+F",
};

export const defaultAppearance: AppearanceSettings = {
  fontFamily: "JetBrains Mono",
  fontSize: 14,
  lineHeight: 1.7,
  theme: "system",
  pageWidth: "default",
};

export const defaultTextTypeSettings: TextTypeSettings = {
  markdownView: "split",
  markdownSyncScroll: true,
  autoSave: false,
  autoSaveDelayMs: 1200,
  allowRemoteSchema: false,
  editorWordWrap: true,
  editorShowWhitespace: false,
  editorTabSize: 2,
  markdownImageDir: "assets",
  markdownCompressImages: false,
};

export const defaultGeneralSettings: GeneralSettings = {
  autoCheckUpdates: true,
  restoreSession: true,
};

export const DEFAULT_SIDEBAR_WIDTH = 264;
export const MIN_SIDEBAR_WIDTH = 200;
export const MAX_SIDEBAR_WIDTH = 440;

export const DEFAULT_CONTENT_ZOOM = 100;
export const MIN_CONTENT_ZOOM = 60;
export const MAX_CONTENT_ZOOM = 200;
export const CONTENT_ZOOM_STEP = 10;
export const CONTENT_ZOOM_SLIDER_STEP = 5;
export const CONTENT_ZOOM_PRESETS = [80, 100, 125, 150] as const;
export const CONTENT_ZOOM_SNAP_THRESHOLD = 4;

export function normalizeTheme(value: unknown): ThemePreference {
  if (value === "light" || value === "paper" || value === "dark" || value === "system") {
    return value;
  }
  if (value === "ide-dark" || value === "dim-dark") {
    return "dark";
  }
  return "system";
}

export function normalizePageWidth(value: unknown): PageWidth {
  if (value === "default" || value === "wide" || value === "full") {
    return value;
  }
  return "default";
}

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean,
): ResolvedTheme {
  if (preference === "system") {
    return systemPrefersDark ? "dark" : "light";
  }
  return preference;
}

export function clampAppearance(
  appearance: AppearanceSettings,
  field: "fontSize" | "lineHeight",
  value: number,
): AppearanceSettings {
  const fallback =
    field === "fontSize" ? defaultAppearance.fontSize : defaultAppearance.lineHeight;
  const safe = Number.isFinite(value) ? value : fallback;
  return {
    ...appearance,
    [field]:
      field === "fontSize"
        ? Math.max(11, Math.min(24, Math.round(safe)))
        : Math.max(1.2, Math.min(2.4, Number(safe.toFixed(2)))),
  };
}

export function clampSidebarWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_SIDEBAR_WIDTH;
  return Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, Math.round(width)));
}

export function clampContentZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return DEFAULT_CONTENT_ZOOM;
  return Math.max(MIN_CONTENT_ZOOM, Math.min(MAX_CONTENT_ZOOM, Math.round(zoom)));
}

export function snapContentZoom(zoom: number): number {
  const clamped = clampContentZoom(zoom);
  if (Math.abs(clamped - DEFAULT_CONTENT_ZOOM) <= CONTENT_ZOOM_SNAP_THRESHOLD) {
    return DEFAULT_CONTENT_ZOOM;
  }
  return clamped;
}

function safeGetStorageItem(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function parseFiniteNumeric(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function readStoredRecord<T extends object>(serialized: string | null, defaults: T): T {
  if (!serialized) return { ...defaults };
  try {
    const parsed: unknown = JSON.parse(serialized);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ...defaults };
    }
    const merged: Record<string, unknown> = { ...(defaults as Record<string, unknown>) };
    const defaultsRec = defaults as Record<string, unknown>;
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
      if (v === null || v === undefined) continue;
      if (!Object.prototype.hasOwnProperty.call(defaultsRec, k)) continue;
      const defVal = defaultsRec[k];
      if (defVal !== undefined && typeof defVal !== typeof v) continue;
      if (typeof v === "number" && !Number.isFinite(v)) continue;
      Object.defineProperty(merged, k, {
        value: v,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    }
    return merged as T;
  } catch {
    return { ...defaults };
  }
}

export function readStoredList(serialized: string | null): string[] {
  try {
    const parsed: unknown = JSON.parse(serialized ?? "[]");
    return Array.isArray(parsed) && parsed.every((item) => typeof item === "string")
      ? parsed
      : [];
  } catch {
    return [];
  }
}

export function normalizeLocale(value: string | null): Locale {
  if (value === "en-US" || value === "ja-JP" || value === "ko-KR" || value === "zh-CN") {
    return value;
  }
  return "zh-CN";
}

export function detectSystemLocale(languages?: readonly string[]): Locale {
  const candidates =
    languages ??
    (typeof navigator !== "undefined"
      ? [...(navigator.languages ?? []), navigator.language].filter(Boolean)
      : []);
  if (candidates.length === 0) return "zh-CN";
  for (const entry of candidates) {
    const tag = entry.trim().toLowerCase().replace(/_/g, "-");
    if (!tag) continue;
    if (tag === "zh" || tag.startsWith("zh-")) return "zh-CN";
    if (tag === "ja" || tag.startsWith("ja-")) return "ja-JP";
    if (tag === "ko" || tag.startsWith("ko-")) return "ko-KR";
    if (tag === "en" || tag.startsWith("en-")) return "en-US";
  }
  return "en-US";
}

export function loadStoredAppearance(): AppearanceSettings {
  const raw = readStoredRecord(
    safeGetStorageItem(window.localStorage, preferenceKeys.appearance),
    defaultAppearance,
  );
  const parsedFontSize = parseFiniteNumeric(raw.fontSize);
  const parsedLineHeight = parseFiniteNumeric(raw.lineHeight);
  return {
    fontFamily: typeof raw.fontFamily === "string" && raw.fontFamily ? raw.fontFamily : defaultAppearance.fontFamily,
    fontSize:
      parsedFontSize !== null
        ? clampAppearance(defaultAppearance, "fontSize", parsedFontSize).fontSize
        : defaultAppearance.fontSize,
    lineHeight:
      parsedLineHeight !== null
        ? clampAppearance(defaultAppearance, "lineHeight", parsedLineHeight).lineHeight
        : defaultAppearance.lineHeight,
    theme: normalizeTheme(raw.theme),
    pageWidth: normalizePageWidth(raw.pageWidth),
  };
}

export function loadStoredRecord<T extends object>(key: string, defaults: T): T {
  const rec = readStoredRecord(safeGetStorageItem(window.localStorage, key), defaults);
  if (key === preferenceKeys.textTypes) {
    const t = rec as unknown as TextTypeSettings;
    if (t.markdownView !== "text" && t.markdownView !== "split" && t.markdownView !== "preview") {
      t.markdownView = defaultTextTypeSettings.markdownView;
    }
    const delay = parseFiniteNumeric(t.autoSaveDelayMs);
    t.autoSaveDelayMs =
      delay !== null
        ? Math.max(300, Math.min(30_000, Math.round(delay)))
        : defaultTextTypeSettings.autoSaveDelayMs;
    if (t.editorTabSize !== undefined && t.editorTabSize !== 2 && t.editorTabSize !== 4) {
      t.editorTabSize = defaultTextTypeSettings.editorTabSize;
    }
    if (typeof t.markdownImageDir !== "string" || !t.markdownImageDir.trim()) {
      t.markdownImageDir = defaultTextTypeSettings.markdownImageDir;
    }
  }
  return rec;
}

export function loadStoredList(key: string): string[] {
  return readStoredList(safeGetStorageItem(window.localStorage, key));
}

export function loadStoredLocale(
  storage: Storage = window.localStorage,
  languages?: readonly string[],
): Locale {
  const stored = safeGetStorageItem(storage, preferenceKeys.locale);
  if (stored) {
    return normalizeLocale(stored);
  }
  return detectSystemLocale(languages);
}

export function loadStoredSidebarWidth(): number {
  const parsed = parseFiniteNumeric(safeGetStorageItem(window.localStorage, preferenceKeys.sidebarWidth));
  return parsed !== null ? clampSidebarWidth(parsed) : DEFAULT_SIDEBAR_WIDTH;
}

export function loadStoredContentZoom(): number {
  const parsed = parseFiniteNumeric(safeGetStorageItem(window.localStorage, preferenceKeys.contentZoom));
  return parsed !== null ? clampContentZoom(parsed) : DEFAULT_CONTENT_ZOOM;
}

export function loadStoredSession(
  storage: Storage = window.localStorage,
): WorkspaceSessionSnapshot | null {
  try {
    const raw = storage.getItem(preferenceKeys.lastSession);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const candidate = parsed as Partial<WorkspaceSessionSnapshot>;
    if (typeof candidate.root !== "string" || !candidate.root.trim()) return null;
    const tabPaths = Array.isArray(candidate.tabPaths)
      ? candidate.tabPaths.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      : [];
    const pinnedPaths = Array.isArray(candidate.pinnedPaths)
      ? candidate.pinnedPaths.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      : undefined;
    return {
      root: candidate.root,
      tabPaths: tabPaths.slice(0, 24),
      ...(pinnedPaths && pinnedPaths.length > 0 ? { pinnedPaths: pinnedPaths.slice(0, 24) } : {}),
      activeTabPath:
        typeof candidate.activeTabPath === "string" && candidate.activeTabPath.trim()
          ? candidate.activeTabPath
          : undefined,
    };
  } catch {
    return null;
  }
}

export function saveStoredSession(
  session: WorkspaceSessionSnapshot | null,
  storage: Storage = window.localStorage,
): void {
  try {
    if (!session) {
      storage.removeItem(preferenceKeys.lastSession);
      return;
    }
    storage.setItem(preferenceKeys.lastSession, JSON.stringify(session));
  } catch {
    // Ignore storage errors.
  }
}

export function savePreference(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(
      key,
      typeof value === "string" ? value : JSON.stringify(value),
    );
  } catch {
    // Ignore quota or storage restriction errors.
  }
}
