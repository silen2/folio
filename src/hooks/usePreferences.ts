import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  AppearanceSettings,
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

function readSystemDark(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

const THEME_CYCLE: ThemePreference[] = ["light", "paper", "dark", "system"];

export function usePreferences() {
  const [locale, setLocale] = useState<Locale>(loadStoredLocale);
  const [appearance, setAppearance] = useState<AppearanceSettings>(loadStoredAppearance);
  const [shortcuts, setShortcuts] = useState<ShortcutSettings>(() =>
    loadStoredRecord(preferenceKeys.shortcuts, defaultShortcuts),
  );
  const [textTypes, setTextTypes] = useState<TextTypeSettings>(() =>
    loadStoredRecord(preferenceKeys.textTypes, defaultTextTypeSettings),
  );
  const [recentFolders, setRecentFolders] = useState<string[]>(() =>
    loadStoredList(preferenceKeys.recentFolders),
  );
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

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", resolvedTheme);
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
    savePreference(preferenceKeys.recentFolders, recentFolders);
  }, [recentFolders]);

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
    recentFolders,
    recordRecentFolder,
    removeRecentFolder,
    keepExistingRecentFolders,
    clearRecentFolders,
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
