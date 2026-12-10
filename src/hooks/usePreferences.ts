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
    savePreference(preferenceKeys.locale, locale);
  }, [locale]);

  useEffect(() => {
    savePreference(preferenceKeys.appearance, appearance);
  }, [appearance]);

  useEffect(() => {
    savePreference(preferenceKeys.shortcuts, shortcuts);
  }, [shortcuts]);

  useEffect(() => {
    savePreference(preferenceKeys.textTypes, textTypes);
  }, [textTypes]);

  useEffect(() => {
    savePreference(preferenceKeys.general, general);
  }, [general]);

  useEffect(() => {
    savePreference(preferenceKeys.recentFolders, recentFolders);
  }, [recentFolders]);

  useEffect(() => {
    savePreference(preferenceKeys.recentFiles, recentFiles);
  }, [recentFiles]);

  useEffect(() => {
    savePreference(preferenceKeys.favoriteFiles, favoriteFiles);
  }, [favoriteFiles]);

  useEffect(() => {
    savePreference(preferenceKeys.sidebarWidth, sidebarWidth);
  }, [sidebarWidth]);

  useEffect(() => {
    savePreference(preferenceKeys.contentZoom, contentZoom);
  }, [contentZoom]);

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
    setContentZoomState(clampContentZoom(zoom));
  }, []);

  const zoomInContent = useCallback(() => {
    let nextZoom = DEFAULT_CONTENT_ZOOM;
    setContentZoomState((prev) => {
      nextZoom = clampContentZoom(prev + CONTENT_ZOOM_STEP);
      return nextZoom;
    });
    return nextZoom;
  }, []);

  const zoomOutContent = useCallback(() => {
    let nextZoom = DEFAULT_CONTENT_ZOOM;
    setContentZoomState((prev) => {
      nextZoom = clampContentZoom(prev - CONTENT_ZOOM_STEP);
      return nextZoom;
    });
    return nextZoom;
  }, []);

  const resetContentZoom = useCallback(() => {
    setContentZoomState(DEFAULT_CONTENT_ZOOM);
    return DEFAULT_CONTENT_ZOOM;
  }, []);

  const recordRecentFolder = useCallback((folder: string) => {
    setRecentFolders((prev) => [folder, ...prev.filter((item) => item !== folder)].slice(0, 8));
  }, []);

  const removeRecentFolder = useCallback((folder: string) => {
    setRecentFolders((prev) => prev.filter((item) => item !== folder));
  }, []);

  const keepExistingRecentFolders = useCallback((existing: string[]) => {
    const existingSet = new Set(existing);
    setRecentFolders((prev) => {
      const next = prev.filter((item) => existingSet.has(item));
      return next.length === prev.length ? prev : next;
    });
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
