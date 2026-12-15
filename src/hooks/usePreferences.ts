import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AppearanceSettings,
  GeneralSettings,
  Locale,
  PageWidth,
  ResolvedTheme,
  ShortcutSettings,
  TextTypeSettings,
  ThemePreference,
} from "../types/workspace";
import {
  CONTENT_ZOOM_STEP,
  DEFAULT_CONTENT_ZOOM,
  clampAppearance,
  clampContentZoom,
  clampSidebarWidth,
  defaultGeneralSettings,
  defaultShortcuts,
  defaultTextTypeSettings,
  loadStoredAppearance,
  loadStoredContentZoom,
  loadStoredList,
  loadStoredLocale,
  loadStoredRecord,
  loadStoredSidebarWidth,
  preferenceKeys,
  resolveTheme,
  savePreference,
} from "../lib/preferences";
import { translate } from "../lib/i18n";
import { samePath } from "../lib/paths";

function readSystemDark(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

const THEME_CYCLE: ThemePreference[] = ["light", "paper", "dark", "system"];

function usePersistOnChange<T>(key: string, value: T): void {
  const prevRef = useRef<T>(value);
  useEffect(() => {
    if (!Object.is(prevRef.current, value)) {
      prevRef.current = value;
      savePreference(key, value);
    }
  }, [key, value]);
}

export function filterRecentFoldersKeepingUnchecked(
  prev: string[],
  existing: string[],
  checked?: string[],
): string[] {
  const next = prev.filter((item) => {
    if (checked && !checked.some((c) => samePath(c, item))) {
      return true;
    }
    return existing.some((entry) => samePath(entry, item));
  });
  return next.length === prev.length ? prev : next;
}

export function usePreferences() {
  const [locale, setLocale] = useState<Locale>(() => loadStoredLocale());
  const [appearance, setAppearance] = useState<AppearanceSettings>(loadStoredAppearance);
  const [shortcuts, setShortcuts] = useState<ShortcutSettings>(() =>
    loadStoredRecord(preferenceKeys.shortcuts, defaultShortcuts),
  );
  const [textTypes, setTextTypes] = useState<TextTypeSettings>(() =>
    loadStoredRecord(preferenceKeys.textTypes, defaultTextTypeSettings),
  );
  const [general, setGeneral] = useState<GeneralSettings>(() =>
    loadStoredRecord(preferenceKeys.general, defaultGeneralSettings),
  );
  const [recentFolders, setRecentFolders] = useState<string[]>(() =>
    loadStoredList(preferenceKeys.recentFolders),
  );
  const [recentFiles, setRecentFiles] = useState<string[]>(() =>
    loadStoredList(preferenceKeys.recentFiles),
  );
  const [favoriteFiles, setFavoriteFiles] = useState<string[]>(() =>
    loadStoredList(preferenceKeys.favoriteFiles),
  );
  const favoriteFilesRef = useRef<string[]>(favoriteFiles);
  favoriteFilesRef.current = favoriteFiles;
  const [sidebarWidth, setSidebarWidthState] = useState<number>(loadStoredSidebarWidth);
  const [contentZoom, setContentZoomState] = useState<number>(loadStoredContentZoom);
  const contentZoomRef = useRef<number>(contentZoom);
  contentZoomRef.current = contentZoom;
  const [systemDark, setSystemDark] = useState<boolean>(readSystemDark);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  const resolvedTheme: ResolvedTheme = useMemo(
    () => resolveTheme(appearance.theme, systemDark),
    [appearance.theme, systemDark],
  );

  const prevResolvedThemeRef = useRef<ResolvedTheme | undefined>(undefined);

  useEffect(() => {
    const rootEl = document.documentElement;
    const isSwitch =
      prevResolvedThemeRef.current !== undefined &&
      prevResolvedThemeRef.current !== resolvedTheme;
    prevResolvedThemeRef.current = resolvedTheme;

    if (!isSwitch) {
      rootEl.setAttribute("data-theme", resolvedTheme);
      return;
    }

    rootEl.classList.add("theme-transitioning");
    rootEl.setAttribute("data-theme", resolvedTheme);
    const timer = window.setTimeout(() => {
      rootEl.classList.remove("theme-transitioning");
    }, 240);
    return () => {
      window.clearTimeout(timer);
      rootEl.classList.remove("theme-transitioning");
    };
  }, [resolvedTheme]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  usePersistOnChange(preferenceKeys.locale, locale);
  usePersistOnChange(preferenceKeys.appearance, appearance);
  usePersistOnChange(preferenceKeys.shortcuts, shortcuts);
  usePersistOnChange(preferenceKeys.textTypes, textTypes);
  usePersistOnChange(preferenceKeys.general, general);
  usePersistOnChange(preferenceKeys.recentFolders, recentFolders);
  usePersistOnChange(preferenceKeys.recentFiles, recentFiles);
  usePersistOnChange(preferenceKeys.favoriteFiles, favoriteFiles);
  usePersistOnChange(preferenceKeys.sidebarWidth, sidebarWidth);
  usePersistOnChange(preferenceKeys.contentZoom, contentZoom);

  const t = useCallback(
    (key: string, values?: Record<string, string | number>) =>
      translate(locale, key, values),
    [locale],
  );

  const setTheme = useCallback((theme: ThemePreference) => {
    setAppearance((prev) => ({ ...prev, theme }));
  }, []);

  const cycleTheme = useCallback(() => {
    setAppearance((prev) => {
      const idx = THEME_CYCLE.indexOf(prev.theme);
      const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
      return { ...prev, theme: next };
    });
  }, []);

  const setFontFamily = useCallback((fontFamily: string) => {
    setAppearance((prev) => ({ ...prev, fontFamily }));
  }, []);

  const setFontSize = useCallback((value: number) => {
    setAppearance((prev) => clampAppearance(prev, "fontSize", value));
  }, []);

  const setLineHeight = useCallback((value: number) => {
    setAppearance((prev) => clampAppearance(prev, "lineHeight", value));
  }, []);

  const setPageWidth = useCallback((pageWidth: PageWidth) => {
    setAppearance((prev) => ({ ...prev, pageWidth }));
  }, []);

  const setSidebarWidth = useCallback((width: number) => {
    setSidebarWidthState(clampSidebarWidth(width));
  }, []);

  const setContentZoom = useCallback((zoom: number) => {
    const clamped = clampContentZoom(zoom);
    contentZoomRef.current = clamped;
    setContentZoomState(clamped);
  }, []);

  const zoomInContent = useCallback(() => {
    const nextZoom = clampContentZoom(contentZoomRef.current + CONTENT_ZOOM_STEP);
    contentZoomRef.current = nextZoom;
    setContentZoomState(nextZoom);
    return nextZoom;
  }, []);

  const zoomOutContent = useCallback(() => {
    const nextZoom = clampContentZoom(contentZoomRef.current - CONTENT_ZOOM_STEP);
    contentZoomRef.current = nextZoom;
    setContentZoomState(nextZoom);
    return nextZoom;
  }, []);

  const resetContentZoom = useCallback(() => {
    contentZoomRef.current = DEFAULT_CONTENT_ZOOM;
    setContentZoomState(DEFAULT_CONTENT_ZOOM);
    return DEFAULT_CONTENT_ZOOM;
  }, []);

  const recordRecentFolder = useCallback((folder: string) => {
    setRecentFolders((prev) =>
      [folder, ...prev.filter((item) => !samePath(item, folder))].slice(0, 8),
    );
  }, []);

  const removeRecentFolder = useCallback((folder: string) => {
    setRecentFolders((prev) => prev.filter((item) => !samePath(item, folder)));
  }, []);

  const keepExistingRecentFolders = useCallback((existing: string[], checked?: string[]) => {
    setRecentFolders((prev) => filterRecentFoldersKeepingUnchecked(prev, existing, checked));
  }, []);

  const clearRecentFolders = useCallback(() => {
    setRecentFolders([]);
  }, []);

  const recordRecentFile = useCallback((filePath: string) => {
    setRecentFiles((prev) =>
      [filePath, ...prev.filter((item) => !samePath(item, filePath))].slice(0, 12),
    );
  }, []);

  const removeRecentFile = useCallback((filePath: string) => {
    setRecentFiles((prev) => prev.filter((item) => !samePath(item, filePath)));
  }, []);

  const clearRecentFiles = useCallback(() => {
    setRecentFiles([]);
  }, []);

  const updateRecentFilePaths = useCallback((mapper: (paths: string[]) => string[]) => {
    setRecentFiles((prev) => {
      const mapped = mapper(prev);
      const deduped: string[] = [];
      for (const item of mapped) {
        if (!item) continue;
        if (!deduped.some((existing) => samePath(existing, item))) {
          deduped.push(item);
        }
      }
      return deduped.slice(0, 12);
    });
  }, []);

  const toggleFavoriteFile = useCallback((path: string): boolean => {
    const exists = favoriteFilesRef.current.some((item) => samePath(item, path));
    const next = exists
      ? favoriteFilesRef.current.filter((item) => !samePath(item, path))
      : [path, ...favoriteFilesRef.current].slice(0, 60);
    favoriteFilesRef.current = next;
    setFavoriteFiles(next);
    return !exists;
  }, []);

  const updateFavoritePaths = useCallback((mapper: (paths: string[]) => string[]) => {
    setFavoriteFiles((prev) => mapper(prev));
  }, []);

  return {
    locale,
    setLocale,
    appearance,
    resolvedTheme,
    setTheme,
    cycleTheme,
    setFontFamily,
    setFontSize,
    setLineHeight,
    setPageWidth,
    shortcuts,
    setShortcuts,
    textTypes,
    setTextTypes,
    general,
    setGeneral,
    recentFolders,
    recordRecentFolder,
    removeRecentFolder,
    keepExistingRecentFolders,
    clearRecentFolders,
    recentFiles,
    recordRecentFile,
    removeRecentFile,
    clearRecentFiles,
    updateRecentFilePaths,
    favoriteFiles,
    toggleFavoriteFile,
    updateFavoritePaths,
    sidebarWidth,
    setSidebarWidth,
    contentZoom,
    setContentZoom,
    zoomInContent,
    zoomOutContent,
    resetContentZoom,
    t,
  };
}
