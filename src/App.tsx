import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
} from "react";
import type { ReactCodeMirrorRef } from "@uiw/react-codemirror";
import { EditorView } from "@codemirror/view";
import type { AgGridReact } from "ag-grid-react";
import { FolderInput, FolderOpen, Home, Minimize2, RotateCcw, Sparkles } from "lucide-react";
import type {
  ComparePair,
  CsvGridRow,
  CsvTable,
  CsvViewMode,
  DropTarget,
  EntryKind,
  FileEncoding,
  FileKind,
  FileNode,
  JsonTransform,
  JsonViewMode,
  OpenTab,
  SaveState,
  SearchFocus,
  SearchMatch,
  ViewMode,
} from "./types/workspace";
import {
  ALL_FILE_KINDS,
  ALL_FILE_SUB_EXTENSIONS,
  FILE_KIND_EXTENSIONS,
  baseName,
  expandedPathsForFile,
  filterFileTreeByExtensions,
  findNodeByPath,
  isImageFilePath,
  isPathInsideWorkspace,
  isSameOrDescendantPath,
  isTsvPath,
  isXlsxPath,
  joinEntryPath,
  normalizePathKey,
  parentDir,
  relativePath,
  resolveWorkspaceLink,
  rewriteMovedPath,
  samePath,
  supportedFileKind,
  supportedFileSubExtension,
} from "./lib/paths";
import {
  estimateUtf8Bytes,
  evaluateLargeFileGuard,
} from "./lib/largeFile";
import {
  convertEol,
  lfOffsetToRawOffset,
  rawOffsetToLfOffset,
  type LineEnding,
} from "./lib/plainTextTools";
import { sanitizeImageSubdir } from "./lib/markdownCore";
import type { CursorPosition } from "./lib/cmShared";
import {
  deleteLocalHistoryPaths,
  migrateLocalHistoryPaths,
  recordLocalSnapshot,
} from "./lib/localHistory";
import {
  mapCsvOffsetToCell,
  mapCsvPhysicalLineToRowIndex,
  parseCsvTable,
  reconcileXlsxSheetFormulas,
  sanitizeWorksheetTitle,
  scoreCsvDelimiterParse,
  serializeCsv,
} from "./lib/csv";
import { formatPanguSpacing } from "./lib/pangu";
import {
  compileSearchRegex,
  findAllMatchesInText,
  lineRange,
  replaceAllInRange,
  replaceAllInText,
  replaceSingleOccurrence,
  type TextMatch,
} from "./lib/search";
import {
  areXlsxSheetsEqual,
  arrangeTabsForCompare,
  canStartCompare,
  getClosableAllTabPaths,
  getClosableOtherTabPaths,
  getValidCompareTabs,
  isPathInComparePair,
  isTabDirty,
  mergeActiveXlsxSheets,
  reorderTabs,
  resolveComparePair,
  toggleTabPinned,
} from "./lib/tabs";
import { normaliseShortcut } from "./lib/shortcuts";
import { getUserManualUrl, nextLocale } from "./lib/i18n";
import {
  APP_VERSION,
  buildReleaseNotice,
  evaluateStartupUpdateNotice,
  type PostUpdateNotice,
} from "./lib/changelog";
import {
  CONTENT_ZOOM_STEP,
  DEFAULT_CONTENT_ZOOM,
  DEFAULT_SIDEBAR_WIDTH,
  clampContentZoom,
  loadStoredSession,
  saveStoredSession,
} from "./lib/preferences";
import { DEMO_WORKSPACE_ROOT, isDemoMode } from "./lib/demoWorkspace";
import {
  SANDBOX_WORKSPACE_ROOT,
  getSandboxSamplePath,
  initSandboxWorkspace,
  isVirtualSandboxPath,
  sandboxReadFile,
} from "./lib/sampleSandbox";
import {
  chooseDocumentFile,
  chooseWorkspaceDirectory,
  copyImageToWorkspaceAssets,
  createWorkspaceEntry,
  createWorkspaceWindow,
  currentDesktopWindow,
  deleteWorkspaceEntry,
  directoryExists,
  drainPendingOpenTargets,
  filterExistingDirectories,
  getStartupFile,
  getStartupTargets,
  hasNativeTauriInvoke,
  isDesktopRuntime,
  onSingleInstanceOpen,
  openExternalUrl,
  readBinaryFileBase64,
  readTextFile,
  readTextFileWithEncoding,
  renameWorkspaceEntry,
  resolveDropTarget,
  revealInExplorer,
  saveExportedTextFile,
  saveWorkspaceImage,
  scanWorkspace,
  searchWorkspace,
  setDesktopAlwaysOnTop,
  setDesktopFullscreen,
  setDesktopWindowTitle,
  writeWorkspaceBinaryFileBase64,
  writeWorkspaceTextFile,
} from "./lib/desktop";
import { usePreferences } from "./hooks/usePreferences";
import { useUpdater } from "./hooks/useUpdater";
import { useToasts } from "./hooks/useToasts";
import { registerOptimisticCsvTable, useCsvTableAsync } from "./hooks/useCsvTableAsync";
import { useWorkspaceWatcher } from "./hooks/useWorkspaceWatcher";
import type { PaletteCommand } from "./lib/commandPalette";
import { compressBase64ImageToWebp } from "./lib/imageCompress";
import { MainMenu } from "./components/chrome/MainMenu";
import { StatusBar } from "./components/chrome/StatusBar";
import { ToastStack } from "./components/chrome/ToastStack";
import { WelcomeView } from "./components/welcome/WelcomeView";
import { Sidebar } from "./components/workspace/Sidebar";
import { TabBar } from "./components/workspace/TabBar";
import {
  TabContextMenu,
  type TabContextMenuState,
} from "./components/workspace/TabContextMenu";
import { ExternalChangeBanner } from "./components/workspace/ExternalChangeBanner";
import { FindReplaceBar } from "./components/workspace/FindReplaceBar";
import { ContextMenu, type ContextMenuState } from "./components/workspace/ContextMenu";
import { EditorHeader } from "./components/workspace/EditorHeader";
import { EmptyEditorState } from "./components/editors/EmptyEditorState";
import type { SettingsTab } from "./components/overlays/SettingsModal";
import { ShortcutsModal } from "./components/overlays/ShortcutsModal";
import { GoToLineModal } from "./components/overlays/GoToLineModal";
import { EntryModal } from "./components/overlays/EntryModal";
import { ConfirmDialog } from "./components/overlays/ConfirmDialog";
import { ErrorDialog } from "./components/overlays/ErrorDialog";

const LazySearchModal = lazy(() =>
  import("./components/overlays/SearchModal").then((mod) => ({ default: mod.SearchModal })),
);

const LazySettingsModal = lazy(() =>
  import("./components/overlays/SettingsModal").then((mod) => ({ default: mod.SettingsModal })),
);
const LazyWhatsNewModal = lazy(() =>
  import("./components/overlays/WhatsNewModal").then((mod) => ({ default: mod.WhatsNewModal })),
);
const LazyImageLightbox = lazy(() =>
  import("./components/overlays/ImageLightbox").then((mod) => ({ default: mod.ImageLightbox })),
);
const LazyLocalHistoryModal = lazy(() =>
  import("./components/overlays/LocalHistoryModal").then((mod) => ({
    default: mod.LocalHistoryModal,
  })),
);
const LazyMarkdownHealthModal = lazy(() =>
  import("./components/overlays/MarkdownHealthModal").then((mod) => ({
    default: mod.MarkdownHealthModal,
  })),
);

const LazyMarkdownEditor = lazy(() =>
  import("./components/editors/MarkdownEditor").then((mod) => ({ default: mod.MarkdownEditor })),
);
const LazyPlainTextEditor = lazy(() =>
  import("./components/editors/PlainTextEditor").then((mod) => ({ default: mod.PlainTextEditor })),
);
const LazySplitCompareView = lazy(() =>
  import("./components/editors/SplitCompareView").then((mod) => ({ default: mod.SplitCompareView })),
);
const LazyQuickOpenModal = lazy(() =>
  import("./components/overlays/QuickOpenModal").then((mod) => ({ default: mod.QuickOpenModal })),
);
const LazyCommandPaletteModal = lazy(() =>
  import("./components/overlays/CommandPaletteModal").then((mod) => ({
    default: mod.CommandPaletteModal,
  })),
);
const LazyJsonTreeView = lazy(() =>
  import("./components/editors/JsonTreeView").then((mod) => ({ default: mod.JsonTreeView })),
);
const LazyJsonEditor = lazy(() =>
  import("./components/editors/JsonEditor").then((mod) => ({ default: mod.JsonEditor })),
);
const LazyJsonTableView = lazy(() =>
  import("./components/editors/JsonTableView").then((mod) => ({ default: mod.JsonTableView })),
);
const LazyCsvEditor = lazy(() =>
  import("./components/editors/CsvEditor").then((mod) => ({ default: mod.CsvEditor })),
);

type PendingAction =
  | { type: "close-tab"; path: string }
  | { type: "close-tabs"; paths: string[] }
  | { type: "switch-workspace"; folder: string; fileToOpen?: string }
  | { type: "return-welcome" }
  | { type: "close-window" }
  | { type: "install-update" };

type EntryModalState =
  | { mode: "create"; parentPath: string }
  | { mode: "rename"; node: FileNode };

function getActiveSelectionText(
  fallbackViews?: Array<ReactCodeMirrorRef["view"] | undefined>,
): string {
  const activeEl = document.activeElement;
  if (activeEl instanceof HTMLElement && activeEl.closest(".find-bar")) {
    return "";
  }
  if (
    activeEl instanceof HTMLTextAreaElement ||
    (activeEl instanceof HTMLInputElement &&
      activeEl.type !== "checkbox" &&
      activeEl.type !== "radio")
  ) {
    const start = activeEl.selectionStart ?? 0;
    const end = activeEl.selectionEnd ?? 0;
    if (end > start) {
      return activeEl.value.slice(start, end);
    }
  }
  if (fallbackViews) {
    for (const view of fallbackViews) {
      if (!view) continue;
      const { from, to } = view.state.selection.main;
      if (to > from && (view.hasFocus || (activeEl && view.dom.contains(activeEl)))) {
        return view.state.sliceDoc(from, to);
      }
    }
  }
  const domSelection = window.getSelection()?.toString() ?? "";
  if (domSelection) return domSelection;
  return "";
}

export function App() {
  const prefs = usePreferences();
  const { t } = prefs;

  const launchParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const demoEnabled = useMemo(() => !isDesktopRuntime() && isDemoMode(), []);

  const [maximized, setMaximized] = useState(false);
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const [root, setRoot] = useState<string | undefined>(() => {
    const paramRoot = launchParams.get("workspace");
    if (paramRoot) return paramRoot;
    if (demoEnabled && launchParams.get("open") === "1") return DEMO_WORKSPACE_ROOT;
    return undefined;
  });
  const [startupFilePath, setStartupFilePath] = useState<string | undefined>(() => {
    const paramFile = launchParams.get("file");
    if (paramFile) return paramFile;
    if (demoEnabled && launchParams.get("open") === "1") {
      return `${DEMO_WORKSPACE_ROOT}\\README.md`;
    }
    return undefined;
  });
  const isSandboxWorkspace = isVirtualSandboxPath(root);

  const [tree, setTree] = useState<FileNode[]>([]);
  const [selectedExtensions, setSelectedExtensions] = useState<Set<string>>(
    () => new Set(ALL_FILE_SUB_EXTENSIONS),
  );
  const kinds = useMemo(() => {
    const next = new Set<FileKind>();
    for (const kind of ALL_FILE_KINDS) {
      if (FILE_KIND_EXTENSIONS[kind].some((ext) => selectedExtensions.has(ext))) {
        next.add(kind);
      }
    }
    return next;
  }, [selectedExtensions]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [draggingSidebar, setDraggingSidebar] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth : 1280,
  );
  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const effectiveSidebarWidth = Math.min(
    prefs.sidebarWidth,
    Math.max(200, viewportWidth - 520),
  );
  const [dragHovering, setDragHovering] = useState(false);

  // Multi-Tab Document State
  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const [activeTabPath, setActiveTabPath] = useState<string>();
  const [comparePair, setComparePair] = useState<ComparePair | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [fileHistory, setFileHistory] = useState<FileNode[]>([]);
  const [fileHistoryIndex, setFileHistoryIndex] = useState(-1);

  const [outlineOpen, setOutlineOpen] = useState(false);
  const [zenMode, setZenMode] = useState(false);
  const zenModeRef = useRef(false);
  zenModeRef.current = zenMode;
  const { toasts, dismissToast, showToolFeedback } = useToasts();
  const [csvSearchCell, setCsvSearchCell] = useState<{ rowId: string; key: string }>();

  const [menuOpen, setMenuOpen] = useState(false);
  const menuOpenRef = useRef(menuOpen);
  menuOpenRef.current = menuOpen;
  const [safetyConfirm, setSafetyConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
    onCancel?: () => void;
  } | null>(null);
  const openSafetyConfirm = useCallback(
    (next: {
      title: string;
      message: string;
      confirmLabel: string;
      onConfirm: () => void;
      onCancel?: () => void;
    }) => {
      setSafetyConfirm((prev) => {
        if (prev?.onCancel) {
          queueMicrotask(prev.onCancel);
        }
        return next;
      });
    },
    [],
  );
  const dismissSafetyConfirm = useCallback(() => {
    setSafetyConfirm((prev) => {
      if (prev?.onCancel) {
        queueMicrotask(prev.onCancel);
      }
      return null;
    });
  }, []);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab>("appearance");
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [localHistoryOpen, setLocalHistoryOpen] = useState(false);
  const [mdHealthOpen, setMdHealthOpen] = useState(false);
  const [goToLineOpen, setGoToLineOpen] = useState(false);
  const [cursorPosition, setCursorPosition] = useState<CursorPosition | null>(null);
  const handleCursorChange = useCallback((pos: CursorPosition) => {
    setCursorPosition((prev) =>
      prev && prev.line === pos.line && prev.col === pos.col ? prev : pos,
    );
  }, []);
  useEffect(() => {
    setCursorPosition(null);
    setCsvSearchCell(undefined);
  }, [activeTabPath]);
  const [whatsNewNotice, setWhatsNewNotice] = useState<PostUpdateNotice | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ src: string; alt?: string } | null>(null);
  const didCheckWhatsNewRef = useRef(false);
  const didAutoCheckUpdateRef = useRef(false);
  const isPrimaryWindow = useMemo(() => !launchParams.get("workspace"), [launchParams]);
  const sessionHydratedRef = useRef(!isPrimaryWindow || Boolean(root));
  const [quickOpenVisible, setQuickOpenVisible] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [recentCommandIds, setRecentCommandIds] = useState<string[]>([]);
  const [closedTabsCount, setClosedTabsCount] = useState(0);
  const closedTabsRef = useRef<FileNode[]>([]);

  // Project-wide Search Modal (Ctrl+Shift+F)
  const [projectSearchOpen, setProjectSearchOpen] = useState(false);
  const [projectSearchQuery, setProjectSearchQuery] = useState("");
  const [projectCaseSensitive, setProjectCaseSensitive] = useState(false);
  const [projectRegex, setProjectRegex] = useState(false);
  const [projectSearchKinds, setProjectSearchKinds] = useState<FileKind[]>(() => [...ALL_FILE_KINDS]);
  const [projectSearchedSignature, setProjectSearchedSignature] = useState("");
  const [projectSearchMatches, setProjectSearchMatches] = useState<SearchMatch[]>([]);
  const [projectSearchError, setProjectSearchError] = useState<string>();

  // In-File Floating Find & Replace Bar (Ctrl+F / Ctrl+H)
  const [findBarOpen, setFindBarOpen] = useState(false);
  const [findBarReplaceOpen, setFindBarReplaceOpen] = useState(false);
  const [findBarOpenSignal, setFindBarOpenSignal] = useState(0);
  const [findQuery, setFindQuery] = useState("");
  const [replaceQuery, setReplaceQuery] = useState("");
  const [findCaseSensitive, setFindCaseSensitive] = useState(false);
  const [findRegex, setFindRegex] = useState(false);
  const [findWholeWord, setFindWholeWord] = useState(false);
  const [findInSelection, setFindInSelection] = useState(false);
  const [findSelectionRange, setFindSelectionRange] = useState<{ from: number; to: number } | null>(
    null,
  );
  const findSelectionExpectedContentRef = useRef<string | null>(null);
  const [findSelectionProbeTick, setFindSelectionProbeTick] = useState(0);
  const [findActiveIndex, setFindActiveIndex] = useState(0);
  const [findFocusNonce, setFindFocusNonce] = useState(0);
  const [previewMatchCount, setPreviewMatchCount] = useState<number | null>(null);

  const [pendingSearchFocus, setPendingSearchFocus] = useState<SearchFocus>();
  const [workspaceChangeTick, setWorkspaceChangeTick] = useState(0);

  const [contextMenu, setContextMenu] = useState<ContextMenuState>();
  const [tabMenu, setTabMenu] = useState<TabContextMenuState>();
  const [entryModal, setEntryModal] = useState<EntryModalState>();
  const [deleteTarget, setDeleteTarget] = useState<FileNode>();
  const [deleteBusy, setDeleteBusy] = useState(false);
  const deleteBusyRef = useRef(false);
  const [pendingAction, setPendingAction] = useState<PendingAction>();
  const [errorMessage, setErrorMessage] = useState<string>();

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const markdownEditorRef = useRef<ReactCodeMirrorRef>(null);
  const jsonEditorRef = useRef<ReactCodeMirrorRef>(null);
  const plainTextEditorRef = useRef<ReactCodeMirrorRef>(null);
  const csvGridRef = useRef<AgGridReact<CsvGridRow>>(null);
  const prevCsvDelimiterRef = useRef<Record<string, string | undefined>>({});
  const editorViewportRef = useRef<HTMLDivElement>(null);
  const prevAnimTabRef = useRef<string | undefined>(undefined);
  const tabsRef = useRef<OpenTab[]>(tabs);
  tabsRef.current = tabs;
  const activeTabPathRef = useRef<string | undefined>(activeTabPath);
  activeTabPathRef.current = activeTabPath;
  const comparePairRef = useRef<ComparePair | null>(comparePair);
  comparePairRef.current = comparePair;
  const fileHistoryRef = useRef<FileNode[]>(fileHistory);
  fileHistoryRef.current = fileHistory;
  const fileHistoryIndexRef = useRef<number>(fileHistoryIndex);
  fileHistoryIndexRef.current = fileHistoryIndex;
  const rootRef = useRef<string | undefined>(root);
  rootRef.current = root;
  const rescanSeqRef = useRef(0);
  const openFileSeqRef = useRef(0);
  const projectSearchSeqRef = useRef(0);
  const findActiveIndexOverrideRef = useRef<{
    query: string;
    caseSensitive: boolean;
    regex: boolean;
    wholeWord: boolean;
    inSelection: boolean;
    index: number;
  } | null>(null);

  const activeTab = useMemo(
    () => tabs.find((tab) => samePath(tab.node.path, activeTabPath)),
    [activeTabPath, tabs],
  );

  useEffect(() => {
    if (
      localHistoryOpen &&
      (!activeTab || isXlsxPath(activeTab.node.path) || isVirtualSandboxPath(activeTab.node.path))
    ) {
      setLocalHistoryOpen(false);
    }
    if (mdHealthOpen && (!activeTab || activeTab.node.extension !== "md")) {
      setMdHealthOpen(false);
    }
  }, [activeTab, localHistoryOpen, mdHealthOpen]);
  const compareTabs = useMemo(
    () => getValidCompareTabs(tabs, comparePair),
    [comparePair, tabs],
  );
  const isComparingActive = Boolean(
    compareTabs && isPathInComparePair(comparePair, activeTabPath),
  );
  const current = activeTab?.node;
  const content = activeTab?.content ?? "";
  const isDirty = Boolean(activeTab && isTabDirty(activeTab));
  const dirtyTabs = useMemo(
    () => tabs.filter((tab) => isTabDirty(tab) && !isVirtualSandboxPath(tab.node.path)),
    [tabs],
  );
  const hasAnyDirty = dirtyTabs.length > 0;
  const hasAnyDirtyRef = useRef(false);
  hasAnyDirtyRef.current = hasAnyDirty;

  const allowNativeClose = useRef(false);
  const didCheckStartup = useRef(false);
  const savingPathsRef = useRef<Set<string>>(new Set());
  const inFlightSavesRef = useRef<Map<string, Promise<boolean>>>(new Map());
  const saveStateTimerRef = useRef<number | undefined>(undefined);
  const sidebarResizeCleanupRef = useRef<(() => void) | null>(null);
  const recentSelfSavesRef = useRef<Map<string, number>>(new Map());
  const recentFoldersRef = useRef<string[]>(prefs.recentFolders);
  recentFoldersRef.current = prefs.recentFolders;

  const {
    keepExistingRecentFolders,
    recordRecentFolder,
    removeRecentFolder,
  } = prefs;

  const updater = useUpdater(t, setErrorMessage);
  const installUpdate = updater.installUpdate;
  const checkForUpdates = updater.checkForUpdates;

  useEffect(() => {
    if (didCheckWhatsNewRef.current) return;
    didCheckWhatsNewRef.current = true;
    const notice = evaluateStartupUpdateNotice({
      currentVersion: APP_VERSION,
      isDesktop: isDesktopRuntime(),
      isPrimaryWindow,
      locale: prefs.locale,
    });
    if (notice) {
      setWhatsNewNotice(notice);
    }
  }, [isPrimaryWindow]);

  useEffect(() => {
    if (
      didAutoCheckUpdateRef.current ||
      !isDesktopRuntime() ||
      !isPrimaryWindow ||
      !prefs.general.autoCheckUpdates
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      didAutoCheckUpdateRef.current = true;
      void checkForUpdates({ silent: true });
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [checkForUpdates, isPrimaryWindow, prefs.general.autoCheckUpdates]);

  const flushActiveCsvEdit = useCallback(() => {
    const api = csvGridRef.current?.api;
    if (api && !api.isDestroyed?.()) {
      api.stopEditing?.(false);
    }
    window.dispatchEvent(new CustomEvent("folio:flush-csv-edit"));
  }, []);

  const flushCsvAndCheckAnyDirty = useCallback((): boolean => {
    flushActiveCsvEdit();
    return tabsRef.current.some(
      (tab) => isTabDirty(tab) && !isVirtualSandboxPath(tab.node.path),
    );
  }, [flushActiveCsvEdit]);

  const requestInstallUpdate = useCallback(() => {
    if (flushCsvAndCheckAnyDirty()) {
      setPendingAction({ type: "install-update" });
      return;
    }
    void installUpdate();
  }, [flushCsvAndCheckAnyDirty, installUpdate]);

  const pruneMissingRecentFolders = useCallback(async () => {
    const snapshot = recentFoldersRef.current;
    if (snapshot.length === 0) return;
    try {
      const existing = await filterExistingDirectories(snapshot);
      keepExistingRecentFolders(existing, snapshot);
    } catch {
      // Ignore transient filesystem errors; opening still validates target existence.
    }
  }, [keepExistingRecentFolders]);

  const ensureFolderExists = useCallback(
    async (folder: string): Promise<boolean> => {
      try {
        const exists = await directoryExists(folder);
        if (exists) return true;
      } catch {
        // Fall through to missing folder error handling.
      }
      removeRecentFolder(folder);
      setErrorMessage(
        t("文件夹不存在或已被删除，已从历史记录中移除：{path}", { path: folder }),
      );
      return false;
    },
    [removeRecentFolder, t],
  );

  useEffect(() => {
    if (!root) {
      void pruneMissingRecentFolders();
    }
  }, [pruneMissingRecentFolders, root]);

  useEffect(() => {
    if (menuOpen) {
      void pruneMissingRecentFolders();
    }
  }, [menuOpen, pruneMissingRecentFolders]);

  useEffect(() => {
    if (root) return;
    const onFocus = () => {
      void pruneMissingRecentFolders();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [pruneMissingRecentFolders, root]);

  const updateTabByPath = useCallback(
    (path: string, updaterFn: (tab: OpenTab) => OpenTab) => {
      const next = tabsRef.current.map((tab) =>
        samePath(tab.node.path, path) ? updaterFn(tab) : tab,
      );
      tabsRef.current = next;
      setTabs(next);
    },
    [],
  );

  const updateActiveTab = useCallback(
    (updaterFn: (tab: OpenTab) => OpenTab) => {
      if (!activeTabPath) return;
      updateTabByPath(activeTabPath, updaterFn);
    },
    [activeTabPath, updateTabByPath],
  );

  const setActiveContent = useCallback(
    (nextContent: string, forceClearXlsxFormulas = false) => {
      updateActiveTab((tab) => {
        if (!tab.xlsxWorkbook) {
          return { ...tab, content: nextContent };
        }
        const activeName = tab.xlsxWorkbook.activeSheet;
        const activeSheet = tab.xlsxWorkbook.sheets.find((s) => s.name === activeName);
        if (!activeSheet?.formulas) {
          return { ...tab, content: nextContent };
        }
        const nextFormulas = reconcileXlsxSheetFormulas(
          tab.content,
          nextContent,
          activeSheet.formulas,
          forceClearXlsxFormulas,
        );
        if (nextFormulas === activeSheet.formulas) {
          return { ...tab, content: nextContent };
        }
        return {
          ...tab,
          content: nextContent,
          xlsxWorkbook: {
            ...tab.xlsxWorkbook,
            sheets: tab.xlsxWorkbook.sheets.map((s) => {
              if (s.name !== activeName) return s;
              const { formulas: _prev, ...rest } = s;
              return nextFormulas ? { ...rest, formulas: nextFormulas } : rest;
            }),
          },
        };
      });
    },
    [updateActiveTab],
  );

  useEffect(() => {
    if (demoEnabled && prefs.recentFolders.length === 0) {
      recordRecentFolder(DEMO_WORKSPACE_ROOT);
    }
  }, [demoEnabled, prefs.recentFolders.length, recordRecentFolder]);

  const rescan = useCallback(
    async (folder = root) => {
      const seq = ++rescanSeqRef.current;
      if (!folder) {
        setTree([]);
        return;
      }
      try {
        const result = await scanWorkspace(folder, ALL_FILE_KINDS);
        if (seq !== rescanSeqRef.current || rootRef.current !== folder) return;
        setTree(result);
      } catch (reason) {
        if (seq !== rescanSeqRef.current) return;
        const exists = await directoryExists(folder).catch(() => false);
        if (!exists) {
          removeRecentFolder(folder);
          if (!hasAnyDirtyRef.current && rootRef.current === folder) {
            rootRef.current = undefined;
            tabsRef.current = [];
            activeTabPathRef.current = undefined;
            fileHistoryRef.current = [];
            fileHistoryIndexRef.current = -1;
            setRoot(undefined);
            setTree([]);
            setTabs([]);
            setActiveTabPath(undefined);
            setComparePair(null);
            setTabMenu(undefined);
            setFileHistory([]);
            setFileHistoryIndex(-1);
            closedTabsRef.current = [];
            setClosedTabsCount(0);
            projectSearchSeqRef.current += 1;
            setProjectSearchMatches([]);
            setProjectSearchedSignature("");
            setProjectSearchError(undefined);
            setProjectSearchOpen(false);
            setFindBarOpen(false);
            setShortcutsOpen(false);
            setQuickOpenVisible(false);
            setCommandPaletteOpen(false);
            dismissSafetyConfirm();
            setContextMenu(undefined);
            setEntryModal(undefined);
            setDeleteTarget(undefined);
            setLocalHistoryOpen(false);
            setMdHealthOpen(false);
            setGoToLineOpen(false);
            setLightboxImage(null);
            setCsvSearchCell(undefined);
            if (zenModeRef.current) {
              zenModeRef.current = false;
              setZenMode(false);
              void setDesktopFullscreen(false);
            }
          }
          setErrorMessage(
            t("当前工作区文件夹不存在或已被删除：{path}", { path: folder }),
          );
          return;
        }
        setErrorMessage(t("无法打开文件：{reason}", { reason: String(reason) }));
      }
    },
    [removeRecentFolder, root, t],
  );

  const sidebarTree = useMemo(
    () => filterFileTreeByExtensions(tree, selectedExtensions),
    [selectedExtensions, tree],
  );

  useEffect(() => {
    void rescan();
  }, [rescan]);

  const bumpWorkspaceChangeTick = useCallback(() => {
    setWorkspaceChangeTick((v) => v + 1);
  }, []);

  useWorkspaceWatcher({
    root,
    rootRef,
    tabsRef,
    savingPathsRef,
    recentSelfSavesRef,
    activeTabPath,
    comparePair,
    rescan,
    updateTabByPath,
    onWorkspaceTick: bumpWorkspaceChangeTick,
    showToolFeedback,
    t,
  });

  useEffect(() => {
    const el = editorViewportRef.current;
    if (!el || !activeTabPath || prevAnimTabRef.current === activeTabPath) {
      prevAnimTabRef.current = activeTabPath;
      return;
    }
    const hadPrevious = prevAnimTabRef.current !== undefined;
    prevAnimTabRef.current = activeTabPath;
    if (!hadPrevious) return;

    el.classList.remove("is-doc-entering");
    void el.offsetWidth;
    el.classList.add("is-doc-entering");
    const timer = window.setTimeout(() => {
      el.classList.remove("is-doc-entering");
    }, 170);
    return () => {
      window.clearTimeout(timer);
      el.classList.remove("is-doc-entering");
    };
  }, [activeTabPath]);

  useEffect(() => {
    const parts: string[] = [];
    if (current?.name) parts.push(isDirty ? `• ${current.name}` : current.name);
    if (root) parts.push(isVirtualSandboxPath(root) ? t("示例沙盒") : baseName(root));
    parts.push("Folio");
    void setDesktopWindowTitle(parts.join(" — "));
  }, [current?.name, isDirty, root, t]);

  useEffect(() => {
    if (!isDesktopRuntime()) return;
    const win = currentDesktopWindow();
    let active = true;
    let unlisten: (() => void) | undefined;
    const sync = () =>
      void win.isMaximized().then((value) => {
        if (active) setMaximized(value);
      });
    sync();
    void win.onResized(sync).then((stop) => {
      if (!active) stop();
      else unlisten = stop;
    });
    void win
      .isAlwaysOnTop?.()
      .then((pinned) => {
        if (active) setAlwaysOnTop(Boolean(pinned));
      })
      .catch(() => {});
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (!isDesktopRuntime()) return;
    let active = true;
    let unlisten: (() => void) | undefined;
    void currentDesktopWindow()
      .onCloseRequested((event) => {
        if (allowNativeClose.current) return;
        if (!flushCsvAndCheckAnyDirty()) return;
        event.preventDefault();
        setPendingAction({ type: "close-window" });
      })
      .then((stop) => {
        if (!active) stop();
        else unlisten = stop;
      });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [flushCsvAndCheckAnyDirty]);

  useEffect(() => {
    const onDismiss = () => {
      setMenuOpen(false);
      setContextMenu(undefined);
      setTabMenu(undefined);
    };
    window.addEventListener("folio:dismiss-popovers", onDismiss);
    return () => window.removeEventListener("folio:dismiss-popovers", onDismiss);
  }, []);

  const dismissAllFloatingMenus = useCallback(() => {
    setMenuOpen(false);
    setContextMenu(undefined);
    setTabMenu(undefined);
    window.dispatchEvent(new CustomEvent("folio:dismiss-popovers"));
  }, []);

  const handleToggleMenu = useCallback(() => {
    const next = !menuOpenRef.current;
    setContextMenu(undefined);
    setTabMenu(undefined);
    if (next) {
      window.dispatchEvent(new CustomEvent("folio:dismiss-popovers"));
    }
    setMenuOpen(next);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Element;
      if (
        !target.closest(
          ".menu-popover, .welcome-brand-trigger, .sidebar-workspace-btn, .topbar-menu-btn",
        )
      ) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape") {
        if (document.querySelector(".modal-backdrop")) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [menuOpen]);

  // Refresh FindReplaceBar "In Selection" enablement when the user selects text after opening Replace
  useEffect(() => {
    if (!findBarOpen || !findBarReplaceOpen) return;
    const bump = () => setFindSelectionProbeTick((n) => n + 1);
    document.addEventListener("selectionchange", bump);
    window.addEventListener("mouseup", bump);
    return () => {
      document.removeEventListener("selectionchange", bump);
      window.removeEventListener("mouseup", bump);
    };
  }, [findBarOpen, findBarReplaceOpen]);

  // Open or activate a document tab (never discards unsaved edits in other tabs!)
  const openFileInTab = useCallback(
    async (node: FileNode, recordHistory = true, nextHistoryIndex?: number) => {
      const seq = ++openFileSeqRef.current;
      if (activeTabPathRef.current && !samePath(node.path, activeTabPathRef.current)) {
        flushActiveCsvEdit();
      }

      const pushHistory = (targetNode: FileNode) => {
        if (!recordHistory) return;
        const base = fileHistoryRef.current.slice(0, fileHistoryIndexRef.current + 1);
        if (base.at(-1)?.path === targetNode.path) return;
        const next = [...base, targetNode].slice(-100);
        fileHistoryRef.current = next;
        fileHistoryIndexRef.current = next.length - 1;
        setFileHistory(next);
        setFileHistoryIndex(next.length - 1);
      };

      if (nextHistoryIndex !== undefined) {
        fileHistoryIndexRef.current = nextHistoryIndex;
        setFileHistoryIndex(nextHistoryIndex);
      }

      const existing = tabsRef.current.find((tab) => samePath(tab.node.path, node.path));
      if (existing) {
        if (!isVirtualSandboxPath(existing.node.path)) {
          prefs.recordRecentFile(existing.node.path);
        }
        setActiveTabPath(existing.node.path);
        setCsvSearchCell(undefined);
        pushHistory(existing.node);
        return;
      }

      const targetRoot = rootRef.current;
      try {
        if (isXlsxPath(node.path)) {
          const base64 = await readBinaryFileBase64(node.path);
          if (targetRoot !== rootRef.current) return;
          const { parseXlsxBase64 } = await import("./lib/excelWorkbook");
          const parsedWb = parseXlsxBase64(base64);
          const firstSheet = parsedWb.sheets[0] ?? { name: "Sheet1", csv: "" };
          const wbState = {
            sheets: parsedWb.sheets,
            activeSheet: firstSheet.name,
          };
          if (!isVirtualSandboxPath(node.path)) {
            prefs.recordRecentFile(node.path);
          }
          const newTab: OpenTab = {
            node,
            content: firstSheet.csv,
            savedContent: firstSheet.csv,
            encoding: "utf-8",
            savedEncoding: "utf-8",
            byteSize: Math.round((base64.length * 3) / 4),
            xlsxWorkbook: wbState,
            savedXlsxWorkbook: {
              sheets: parsedWb.sheets.map((s) => ({ ...s })),
              activeSheet: firstSheet.name,
            },
            xlsxLossyWarning: Boolean(parsedWb.hasFormulas || parsedWb.hasRichFeatures),
            viewMode: prefs.textTypes.markdownView,
            jsonViewMode: "code",
            csvViewMode: "table",
            csvHasHeader: true,
            csvDelimiterOverride: ",",
          };
          const existingTab = tabsRef.current.find((tab) => samePath(tab.node.path, node.path));
          const canonicalNode = existingTab ? existingTab.node : node;
          if (!existingTab) {
            const next = [...tabsRef.current, newTab];
            tabsRef.current = next;
            setTabs(next);
          }
          if (seq === openFileSeqRef.current) {
            setActiveTabPath(canonicalNode.path);
            setSaveState("idle");
            setCsvSearchCell(undefined);
            pushHistory(canonicalNode);
          }
          return;
        }
        const decoded = hasNativeTauriInvoke()
          ? await readTextFileWithEncoding(node.path)
          : await readTextFile(node.path).then((text) => ({
              content: text,
              encoding: "utf-8" as FileEncoding,
              byteSize: estimateUtf8Bytes(text),
            }));
        // Preserve raw text verbatim (never run JSON.parse/stringify on open so 64-bit Snowflake IDs & CRLF stay intact)
        const raw = decoded.content;
        const byteSize = decoded.byteSize ?? estimateUtf8Bytes(raw);
        if (targetRoot !== rootRef.current) return;
        if (!isVirtualSandboxPath(node.path)) {
          prefs.recordRecentFile(node.path);
        }
        const newTab: OpenTab = {
          node,
          content: raw,
          savedContent: raw,
          encoding: decoded.encoding,
          savedEncoding: decoded.encoding,
          byteSize,
          viewMode: prefs.textTypes.markdownView,
          jsonViewMode: "code",
          csvViewMode: "table",
          csvHasHeader: true,
          ...(isTsvPath(node.path) ? { csvDelimiterOverride: "\t" } : {}),
        };
        const existingTab = tabsRef.current.find((tab) => samePath(tab.node.path, node.path));
        const canonicalNode = existingTab ? existingTab.node : node;
        if (!existingTab) {
          const next = [...tabsRef.current, newTab];
          tabsRef.current = next;
          setTabs(next);
        }
        if (seq === openFileSeqRef.current) {
          setActiveTabPath(canonicalNode.path);
          setSaveState("idle");
          setCsvSearchCell(undefined);
          pushHistory(canonicalNode);
        }
      } catch (reason) {
        setErrorMessage(t("无法打开文件：{reason}", { reason: String(reason) }));
      }
    },
    [flushActiveCsvEdit, prefs.textTypes.markdownView, t],
  );

  const removeTabsNow = useCallback((paths: string[], recordClosed = true) => {
    if (paths.length === 0) return;
    const removeKeySet = new Set(paths.map((item) => normalizePathKey(item)));
    const isRemoving = (candidate: string) => removeKeySet.has(normalizePathKey(candidate));
    const prevTabs = tabsRef.current;
    const firstRemovedIdx = prevTabs.findIndex((tab) => isRemoving(tab.node.path));
    if (firstRemovedIdx < 0) return;

    if (recordClosed) {
      const closingNodes = prevTabs
        .filter((tab) => isRemoving(tab.node.path))
        .map((tab) => tab.node);
      if (closingNodes.length > 0) {
        const nextClosed = [
          ...closedTabsRef.current.filter((item) => !isRemoving(item.path)),
          ...closingNodes,
        ].slice(-20);
        closedTabsRef.current = nextClosed;
        setClosedTabsCount(nextClosed.length);
      }
    }

    const nextTabs = prevTabs.filter((tab) => !isRemoving(tab.node.path));
    tabsRef.current = nextTabs;
    setTabs(nextTabs);

    const currActive = activeTabPathRef.current;
    if (!currActive || isRemoving(currActive)) {
      const fallback = nextTabs[Math.min(firstRemovedIdx, nextTabs.length - 1)];
      setActiveTabPath(fallback?.node.path);
    }

    setComparePair((prev) =>
      prev && (isRemoving(prev[0]) || isRemoving(prev[1])) ? null : prev,
    );
    setTabMenu((prev) => (prev && isRemoving(prev.path) ? undefined : prev));
    setCsvSearchCell(undefined);
  }, []);

  const removeTabNow = useCallback(
    (path: string, recordClosed = true) => {
      removeTabsNow([path], recordClosed);
    },
    [removeTabsNow],
  );

  const reopenLastClosedTab = useCallback(async () => {
    while (closedTabsRef.current.length > 0) {
      const candidate = closedTabsRef.current.pop();
      setClosedTabsCount(closedTabsRef.current.length);
      if (!candidate) break;
      if (tabsRef.current.some((tab) => tab.node.path === candidate.path)) {
        continue;
      }
      setExpanded((prev) => new Set([...prev, ...expandedPathsForFile(candidate.path)]));
      await openFileInTab(candidate);
      return;
    }
    showToolFeedback(t("没有可恢复的已关闭标签页"), "warning");
  }, [openFileInTab, showToolFeedback, t]);

  const requestCloseTabs = useCallback(
    (paths: string[]) => {
      if (paths.length === 0) return;
      const activePath = activeTabPathRef.current;
      if (activePath && paths.some((p) => samePath(p, activePath))) {
        flushActiveCsvEdit();
      }
      const targetSet = new Set(paths);
      const dirtyTargets = tabsRef.current.filter(
        (tab) => targetSet.has(tab.node.path) && isTabDirty(tab) && !isVirtualSandboxPath(tab.node.path),
      );
      if (dirtyTargets.length === 0) {
        removeTabsNow(paths);
        return;
      }
      if (paths.length === 1) {
        setPendingAction({ type: "close-tab", path: paths[0] });
        return;
      }
      setPendingAction({ type: "close-tabs", paths });
    },
    [flushActiveCsvEdit, removeTabsNow],
  );

  const requestCloseTab = useCallback(
    (path: string) => {
      requestCloseTabs([path]);
    },
    [requestCloseTabs],
  );

  const requestCloseOtherTabs = useCallback(
    (keepPath: string) => {
      const others = getClosableOtherTabPaths(tabsRef.current, keepPath);
      if (others.length > 0) {
        requestCloseTabs(others);
      }
    },
    [requestCloseTabs],
  );

  const requestCloseAllTabs = useCallback(() => {
    const closable = getClosableAllTabPaths(tabsRef.current);
    requestCloseTabs(closable);
  }, [requestCloseTabs]);

  const handleReorderTabs = useCallback(
    (fromPath: string, toPath: string, placement?: "before" | "after") => {
      const currTabs = tabsRef.current;
      const activePair = comparePairRef.current;
      let effectiveToPath = toPath;
      let effectivePlacement = placement;

      if (
        activePair &&
        !samePath(fromPath, activePair[0]) &&
        !samePath(fromPath, activePair[1]) &&
        (samePath(toPath, activePair[0]) || samePath(toPath, activePair[1]))
      ) {
        const oldIdx0 = currTabs.findIndex((tab) => samePath(tab.node.path, activePair[0]));
        const oldIdx1 = currTabs.findIndex((tab) => samePath(tab.node.path, activePair[1]));
        if (oldIdx0 >= 0 && oldIdx1 >= 0 && Math.abs(oldIdx0 - oldIdx1) === 1) {
          const firstIdx = Math.min(oldIdx0, oldIdx1);
          const secondIdx = Math.max(oldIdx0, oldIdx1);
          const targetIdx = currTabs.findIndex((tab) => samePath(tab.node.path, toPath));
          if (targetIdx === secondIdx && placement === "before") {
            effectiveToPath = currTabs[firstIdx].node.path;
            effectivePlacement = "before";
          } else if (targetIdx === firstIdx && placement === "after") {
            effectiveToPath = currTabs[secondIdx].node.path;
            effectivePlacement = "after";
          }
        }
      }

      const next = reorderTabs(currTabs, fromPath, effectiveToPath, effectivePlacement);
      if (
        activePair &&
        !samePath(fromPath, activePair[0]) &&
        !samePath(fromPath, activePair[1])
      ) {
        const oldIdx0 = currTabs.findIndex((tab) => samePath(tab.node.path, activePair[0]));
        const oldIdx1 = currTabs.findIndex((tab) => samePath(tab.node.path, activePair[1]));
        const nextIdx0 = next.findIndex((tab) => samePath(tab.node.path, activePair[0]));
        const nextIdx1 = next.findIndex((tab) => samePath(tab.node.path, activePair[1]));
        if (
          oldIdx0 >= 0 &&
          oldIdx1 >= 0 &&
          Math.abs(oldIdx0 - oldIdx1) === 1 &&
          Math.abs(nextIdx0 - nextIdx1) !== 1
        ) {
          // Never wedge an unrelated tab across a [pinned, unpinned] split capsule
          return;
        }
      }
      tabsRef.current = next;
      setTabs(next);

      if (activePair) {
        const idx0 = next.findIndex((tab) => samePath(tab.node.path, activePair[0]));
        const idx1 = next.findIndex((tab) => samePath(tab.node.path, activePair[1]));
        if (idx0 < 0 || idx1 < 0 || Math.abs(idx0 - idx1) !== 1) {
          // Detach split compare if user dragged one half away from its partner
          setComparePair(null);
        } else if (
          idx0 > idx1 &&
          Boolean(next[idx0].pinned) === Boolean(next[idx1].pinned) &&
          (samePath(fromPath, activePair[0]) || samePath(fromPath, activePair[1]))
        ) {
          // Keep SplitCompareView left/right aligned with visual tab order when dragging a compared tab
          setComparePair([activePair[1], activePair[0]]);
        }
      }
    },
    [],
  );

  const handleMergeCompareTabs = useCallback(
    (targetPath: string, draggedPath: string) => {
      if (!targetPath || !draggedPath || samePath(targetPath, draggedPath)) return;
      flushActiveCsvEdit();
      setCsvSearchCell(undefined);
      const arranged = arrangeTabsForCompare(tabsRef.current, targetPath, draggedPath);
      if (!arranged) return;
      tabsRef.current = arranged.tabs;
      setTabs(arranged.tabs);
      setComparePair(arranged.pair);
      setActiveTabPath(draggedPath);
      setOutlineOpen(false);
    },
    [flushActiveCsvEdit],
  );

  const handleDetachCompareTab = useCallback(
    (sourcePath: string, side?: "left" | "right") => {
      flushActiveCsvEdit();
      setCsvSearchCell(undefined);
      const prev = comparePairRef.current;
      if (prev && side) {
        const partnerPath = samePath(prev[0], sourcePath)
          ? prev[1]
          : samePath(prev[1], sourcePath)
            ? prev[0]
            : null;
        if (partnerPath) {
          const currTabs = tabsRef.current;
          const srcTab = currTabs.find((tab) => samePath(tab.node.path, sourcePath));
          const partnerTab = currTabs.find((tab) => samePath(tab.node.path, partnerPath));
          if (srcTab && partnerTab && Boolean(srcTab.pinned) === Boolean(partnerTab.pinned)) {
            const next = reorderTabs(
              currTabs,
              srcTab.node.path,
              partnerTab.node.path,
              side === "left" ? "before" : "after",
            );
            tabsRef.current = next;
            setTabs(next);
          }
        }
      }
      setComparePair(null);
      setActiveTabPath(sourcePath);
    },
    [flushActiveCsvEdit],
  );

  const handleTogglePinTab = useCallback((targetPath: string) => {
    let next = toggleTabPinned(tabsRef.current, targetPath);
    const activePair = comparePairRef.current;
    if (activePair) {
      const arranged = arrangeTabsForCompare(next, activePair[0], activePair[1]);
      if (arranged) {
        next = arranged.tabs;
        // Keep comparePair order synced if pinning crossed the pinned/unpinned boundary
        const leftTab = next.find((tab) => samePath(tab.node.path, activePair[0]));
        const rightTab = next.find((tab) => samePath(tab.node.path, activePair[1]));
        if (
          leftTab &&
          rightTab &&
          Boolean(leftTab.pinned) !== Boolean(rightTab.pinned) &&
          (samePath(targetPath, activePair[0]) || samePath(targetPath, activePair[1]))
        ) {
          setComparePair(arranged.pair);
        }
      }
    }
    tabsRef.current = next;
    setTabs(next);
  }, []);

  const handleToggleCompareShortcut = useCallback(() => {
    dismissAllFloatingMenus();
    flushActiveCsvEdit();
    setCsvSearchCell(undefined);
    const currentPair = comparePairRef.current;
    const activePath = activeTabPathRef.current;
    if (currentPair && activePath && isPathInComparePair(currentPair, activePath)) {
      setComparePair(null);
      return;
    }
    const list = tabsRef.current;
    if (activePath && list.length >= 2) {
      const pair = resolveComparePair(list, activePath);
      if (pair) {
        const arranged = arrangeTabsForCompare(list, pair[0], pair[1]);
        if (arranged) {
          tabsRef.current = arranged.tabs;
          setTabs(arranged.tabs);
          setComparePair(arranged.pair);
        } else {
          setComparePair(pair);
        }
        setOutlineOpen(false);
      }
    }
  }, [dismissAllFloatingMenus, flushActiveCsvEdit]);

  const handleToggleCompareTab = useCallback(
    (targetPath: string) => {
      flushActiveCsvEdit();
      setCsvSearchCell(undefined);
      if (isPathInComparePair(comparePair, targetPath)) {
        setComparePair(null);
        return;
      }
      if (!canStartCompare(tabsRef.current, targetPath)) return;
      const pair = resolveComparePair(tabsRef.current, targetPath);
      if (!pair) return;
      setComparePair(pair);
      setActiveTabPath(targetPath);
      setOutlineOpen(false);
    },
    [comparePair, flushActiveCsvEdit],
  );

  const handleSwapComparePanes = useCallback(() => {
    const prev = comparePairRef.current;
    if (!prev) return;
    const [leftPath, rightPath] = prev;
    setComparePair([rightPath, leftPath]);
    const currTabs = tabsRef.current;
    const leftIdx = currTabs.findIndex((tab) => samePath(tab.node.path, leftPath));
    const rightIdx = currTabs.findIndex((tab) => samePath(tab.node.path, rightPath));
    if (leftIdx >= 0 && rightIdx >= 0) {
      // Preserve pinned-tabs-first invariant when swapping compare panes
      if (Boolean(currTabs[leftIdx].pinned) === Boolean(currTabs[rightIdx].pinned)) {
        const copy = [...currTabs];
        [copy[leftIdx], copy[rightIdx]] = [copy[rightIdx], copy[leftIdx]];
        tabsRef.current = copy;
        setTabs(copy);
      }
    }
  }, []);

  const enterWorkspace = useCallback(
    (folder: string, fileToOpen?: string) => {
      if (!isVirtualSandboxPath(folder)) {
        recordRecentFolder(folder);
      }
      rootRef.current = folder;
      tabsRef.current = [];
      activeTabPathRef.current = undefined;
      fileHistoryRef.current = [];
      fileHistoryIndexRef.current = -1;
      setRoot(folder);
      setTree([]);
      setTabs([]);
      setSelectedExtensions(new Set(ALL_FILE_SUB_EXTENSIONS));
      setActiveTabPath(undefined);
      setComparePair(null);
      setTabMenu(undefined);
      setCsvSearchCell(undefined);
      setSaveState("idle");
      setFileHistory([]);
      setFileHistoryIndex(-1);
      setExpanded(fileToOpen ? expandedPathsForFile(fileToOpen) : new Set());
      setStartupFilePath(fileToOpen);
      closedTabsRef.current = [];
      setClosedTabsCount(0);
      projectSearchSeqRef.current += 1;
      setProjectSearchMatches([]);
      setProjectSearchedSignature("");
      setProjectSearchError(undefined);
      setProjectSearchOpen(false);
      setFindBarOpen(false);
      setShortcutsOpen(false);
      setQuickOpenVisible(false);
      setCommandPaletteOpen(false);
      dismissSafetyConfirm();
      setContextMenu(undefined);
      setEntryModal(undefined);
      setDeleteTarget(undefined);
      setLocalHistoryOpen(false);
      setMdHealthOpen(false);
      setGoToLineOpen(false);
      setLightboxImage(null);
    },
    [recordRecentFolder],
  );

  const restoreWorkspaceSession = useCallback(
    async (
      sessionRoot: string,
      tabPaths: string[],
      activePath?: string,
      pinnedPaths?: string[],
    ) => {
      const exists = await directoryExists(sessionRoot).catch(() => false);
      if (rootRef.current) return;
      if (!exists) {
        saveStoredSession(null);
        return;
      }
      enterWorkspace(sessionRoot);
      const validPaths = tabPaths.filter(
        (path) => isPathInsideWorkspace(sessionRoot, path) && Boolean(supportedFileKind(path)),
      );
      if (validPaths.length === 0) {
        saveStoredSession({ root: sessionRoot, tabPaths: [], activeTabPath: undefined });
        return;
      }

      const pinnedCandidates = pinnedPaths ?? [];
      const restoredTabs: OpenTab[] = [];
      const expandedDirs = new Set<string>();
      for (const filePath of validPaths) {
        const ext = supportedFileKind(filePath);
        if (!ext) continue;
        try {
          if (isXlsxPath(filePath)) {
            const base64 = await readBinaryFileBase64(filePath);
            if (rootRef.current !== sessionRoot) return;
            const { parseXlsxBase64 } = await import("./lib/excelWorkbook");
            const parsedWb = parseXlsxBase64(base64);
            const firstSheet = parsedWb.sheets[0] ?? { name: "Sheet1", csv: "" };
            const isPinned = pinnedCandidates.some((item) => samePath(item, filePath));
            restoredTabs.push({
              node: {
                name: baseName(filePath),
                path: filePath,
                is_dir: false,
                extension: ext,
              },
              content: firstSheet.csv,
              savedContent: firstSheet.csv,
              encoding: "utf-8",
              savedEncoding: "utf-8",
              byteSize: Math.round((base64.length * 3) / 4),
              xlsxWorkbook: {
                sheets: parsedWb.sheets,
                activeSheet: firstSheet.name,
              },
              savedXlsxWorkbook: {
                sheets: parsedWb.sheets.map((s) => ({ ...s })),
                activeSheet: firstSheet.name,
              },
              xlsxLossyWarning: Boolean(parsedWb.hasFormulas || parsedWb.hasRichFeatures),
              viewMode: prefs.textTypes.markdownView,
              jsonViewMode: "code",
              csvViewMode: "table",
              csvHasHeader: true,
              csvDelimiterOverride: ",",
              ...(isPinned ? { pinned: true } : {}),
            });
            expandedPathsForFile(filePath).forEach((dir) => expandedDirs.add(dir));
            continue;
          }
          const decoded = hasNativeTauriInvoke()
            ? await readTextFileWithEncoding(filePath)
            : await readTextFile(filePath).then((text) => ({
                content: text,
                encoding: "utf-8" as FileEncoding,
                byteSize: estimateUtf8Bytes(text),
              }));
          // Preserve raw text verbatim (never run JSON.parse/stringify on restore)
          const raw = decoded.content;
          const byteSize = decoded.byteSize ?? estimateUtf8Bytes(raw);
          if (rootRef.current !== sessionRoot) return;
          const isPinned = pinnedCandidates.some((item) => samePath(item, filePath));
          restoredTabs.push({
            node: {
              name: baseName(filePath),
              path: filePath,
              is_dir: false,
              extension: ext,
            },
            content: raw,
            savedContent: raw,
            encoding: decoded.encoding,
            savedEncoding: decoded.encoding,
            byteSize,
            viewMode: prefs.textTypes.markdownView,
            jsonViewMode: "code",
            csvViewMode: "table",
            csvHasHeader: true,
            ...(isTsvPath(filePath) ? { csvDelimiterOverride: "\t" } : {}),
            ...(isPinned ? { pinned: true } : {}),
          });
          expandedPathsForFile(filePath).forEach((dir) => expandedDirs.add(dir));
        } catch {
          // Silently skip files deleted on disk since last session.
        }
      }

      if (rootRef.current !== sessionRoot) return;
      const existingTabs = tabsRef.current;
      if (restoredTabs.length === 0) {
        if (existingTabs.length === 0) {
          saveStoredSession({ root: sessionRoot, tabPaths: [], activeTabPath: undefined });
        }
        return;
      }
      // Merge with any tabs the user already opened/edited during async session restore,
      // always preferring the live in-memory tab so unsaved edits are never overwritten.
      const mergedList = restoredTabs.map((restored) => {
        const liveMatch = existingTabs.find((tab) => samePath(tab.node.path, restored.node.path));
        return liveMatch ?? restored;
      });
      for (const existingTab of existingTabs) {
        if (!mergedList.some((tab) => samePath(tab.node.path, existingTab.node.path))) {
          mergedList.push(existingTab);
        }
      }
      const orderedTabs = [
        ...mergedList.filter((tab) => tab.pinned),
        ...mergedList.filter((tab) => !tab.pinned),
      ];
      tabsRef.current = orderedTabs;
      setTabs(orderedTabs);
      setExpanded((prev) => new Set([...prev, ...expandedDirs]));
      const resolvedActive =
        (activeTabPathRef.current &&
          orderedTabs.find((tab) => samePath(tab.node.path, activeTabPathRef.current))?.node.path) ||
        (activePath && orderedTabs.find((tab) => samePath(tab.node.path, activePath))?.node.path) ||
        orderedTabs[orderedTabs.length - 1].node.path;
      setActiveTabPath(resolvedActive);
      const activeNode = orderedTabs.find((tab) => tab.node.path === resolvedActive)?.node;
      if (activeNode) {
        fileHistoryRef.current = [activeNode];
        fileHistoryIndexRef.current = 0;
        setFileHistory([activeNode]);
        setFileHistoryIndex(0);
      }
      const restoredPinned = orderedTabs
        .filter((tab) => tab.pinned)
        .map((tab) => tab.node.path);
      saveStoredSession({
        root: sessionRoot,
        tabPaths: orderedTabs.map((tab) => tab.node.path),
        ...(restoredPinned.length > 0 ? { pinnedPaths: restoredPinned } : {}),
        activeTabPath: resolvedActive,
      });
    },
    [enterWorkspace, prefs.textTypes.markdownView],
  );

  useEffect(() => {
    if (root || didCheckStartup.current) return;
    didCheckStartup.current = true;

    const runStartup = async () => {
      if (isDesktopRuntime()) {
        const targets = await getStartupTargets().catch(() => []);
        if (targets.length > 0) {
          sessionHydratedRef.current = true;
          handleSingleInstanceRef.current(targets);
          return;
        }
        if (rootRef.current) {
          sessionHydratedRef.current = true;
          return;
        }
        const file = await getStartupFile().catch(() => null);
        if (file) {
          sessionHydratedRef.current = true;
          if (rootRef.current) {
            handleSingleInstanceRef.current([
              { workspace: file.workspace, file: file.path },
            ]);
          } else {
            enterWorkspace(file.workspace, file.path);
          }
          return;
        }
        if (rootRef.current) {
          sessionHydratedRef.current = true;
          return;
        }
      }

      if (!rootRef.current && isPrimaryWindow && prefs.general.restoreSession && !demoEnabled) {
        const saved = loadStoredSession();
        if (saved) {
          await restoreWorkspaceSession(
            saved.root,
            saved.tabPaths,
            saved.activeTabPath,
            saved.pinnedPaths,
          );
        }
      }
      sessionHydratedRef.current = true;
    };

    void runStartup();
  }, [demoEnabled, enterWorkspace, isPrimaryWindow, prefs.general.restoreSession, restoreWorkspaceSession, root]);

  useEffect(() => {
    if (!isPrimaryWindow || !sessionHydratedRef.current || demoEnabled) return;
    if (!root || isVirtualSandboxPath(root)) return;
    const pinnedPaths = tabs.filter((tab) => tab.pinned).map((tab) => tab.node.path);
    saveStoredSession({
      root,
      tabPaths: tabs.map((tab) => tab.node.path),
      ...(pinnedPaths.length > 0 ? { pinnedPaths } : {}),
      activeTabPath,
    });
  }, [activeTabPath, demoEnabled, isPrimaryWindow, root, tabs]);

  // Keep unmodified built-in sandbox sample files in sync when the user switches UI language
  useEffect(() => {
    if (!isSandboxWorkspace) return;
    const dirtySandboxPaths = tabsRef.current
      .filter((tab) => isVirtualSandboxPath(tab.node.path) && isTabDirty(tab))
      .map((tab) => tab.node.path);
    const updatedPaths = initSandboxWorkspace(prefs.locale, { skipPaths: dirtySandboxPaths });
    if (updatedPaths.length === 0) return;
    const updatedKeys = new Set(updatedPaths.map((p) => normalizePathKey(p)));
    const nextTabs = tabsRef.current.map((tab) => {
      if (!updatedKeys.has(normalizePathKey(tab.node.path)) || isTabDirty(tab)) {
        return tab;
      }
      try {
        const fresh = sandboxReadFile(tab.node.path);
        return {
          ...tab,
          content: fresh,
          savedContent: fresh,
          byteSize: estimateUtf8Bytes(fresh),
          externalChange: undefined,
        };
      } catch {
        return tab;
      }
    });
    tabsRef.current = nextTabs;
    setTabs(nextTabs);
  }, [isSandboxWorkspace, prefs.locale]);

  useEffect(() => {
    if (!root || !startupFilePath) return;
    const ext = supportedFileKind(startupFilePath);
    const targetPath = startupFilePath;
    setStartupFilePath(undefined);
    if (!ext) return;
    setExpanded((prev) => new Set([...prev, ...expandedPathsForFile(targetPath)]));
    void openFileInTab(
      {
        name: baseName(targetPath),
        path: targetPath,
        is_dir: false,
        extension: ext,
      },
      true,
    );
  }, [openFileInTab, root, startupFilePath]);

  const requestSwitchWorkspace = useCallback(
    async (folder: string, fileToOpen?: string) => {
      if (!(await ensureFolderExists(folder))) return;
      if (flushCsvAndCheckAnyDirty()) {
        setPendingAction({ type: "switch-workspace", folder, fileToOpen });
        return;
      }
      enterWorkspace(folder, fileToOpen);
    },
    [ensureFolderExists, enterWorkspace, flushCsvAndCheckAnyDirty],
  );

  const handleOpenSample = useCallback(
    (kind: FileKind) => {
      initSandboxWorkspace(prefs.locale);
      enterWorkspace(SANDBOX_WORKSPACE_ROOT, getSandboxSamplePath(kind));
    },
    [enterWorkspace, prefs.locale],
  );

  const handleResetSandbox = useCallback(() => {
    const restoredPaths = initSandboxWorkspace(prefs.locale, { forceReset: true });
    void rescan(SANDBOX_WORKSPACE_ROOT);
    const allSandboxKeys = new Set(restoredPaths.map((p) => normalizePathKey(p)));
    const nextTabs: OpenTab[] = [];
    for (const tab of tabsRef.current) {
      try {
        const fresh = sandboxReadFile(tab.node.path);
        nextTabs.push({
          ...tab,
          content: fresh,
          savedContent: fresh,
          encoding: "utf-8",
          savedEncoding: "utf-8",
          byteSize: estimateUtf8Bytes(fresh),
          csvHasHeader: true,
          csvDelimiterOverride: undefined,
          externalChange: undefined,
          dismissedExternalChange: undefined,
          missingOnDisk: undefined,
          diskDivergedFromClean: undefined,
        });
        const pk = normalizePathKey(tab.node.path);
        delete prevCsvDelimiterRef.current[pk];
        delete lastCsvDelimiterByPathRef.current[pk];
      } catch {
        // Drop custom user-created sandbox tabs removed by reset
      }
    }
    const openTabKeys = new Set(nextTabs.map((t) => normalizePathKey(t.node.path)));
    tabsRef.current = nextTabs;
    setTabs(nextTabs);
    setComparePair((prev) =>
      prev && openTabKeys.has(normalizePathKey(prev[0])) && openTabKeys.has(normalizePathKey(prev[1]))
        ? prev
        : null,
    );
    const filteredHistory = fileHistoryRef.current.filter((n) =>
      allSandboxKeys.has(normalizePathKey(n.path)),
    );
    fileHistoryRef.current = filteredHistory;
    fileHistoryIndexRef.current = filteredHistory.length - 1;
    setFileHistory(filteredHistory);
    setFileHistoryIndex(filteredHistory.length - 1);
    closedTabsRef.current = closedTabsRef.current.filter((n) =>
      allSandboxKeys.has(normalizePathKey(n.path)),
    );
    setClosedTabsCount(closedTabsRef.current.length);
    setCsvSearchCell(undefined);
    if (activeTabPath && !nextTabs.some((tab) => samePath(tab.node.path, activeTabPath))) {
      setActiveTabPath(nextTabs[0]?.node.path);
    }
    showToolFeedback(t("示例沙盒已重置"), "success", "sandbox-reset");
  }, [activeTabPath, prefs.locale, rescan, showToolFeedback, t]);

  const handleNativeDropRef = useRef<(paths: string[]) => void>(() => {});
  handleNativeDropRef.current = (paths: string[]) => {
    const firstPath = paths[0];
    if (!firstPath) return;

    // Intercept local image drops onto an open Markdown document -> auto-copy into ./assets/ & insert
    const activeDoc = tabsRef.current.find((tab) => samePath(tab.node.path, activeTabPathRef.current));
    const currentRoot = rootRef.current;
    const isComparingDoc = Boolean(
      activeDoc && isPathInComparePair(comparePairRef.current, activeDoc.node.path),
    );
    if (
      activeDoc &&
      activeDoc.node.extension === "md" &&
      !isComparingDoc &&
      currentRoot &&
      paths.some((p) => isImageFilePath(p))
    ) {
      if (isVirtualSandboxPath(currentRoot) || isVirtualSandboxPath(activeDoc.node.path)) {
        showToolFeedback(
          t("示例沙盒仅在内存中运行，本地硬盘没有对应文件"),
          "info",
          "sandbox-image",
        );
        return;
      }
      const originPath = activeDoc.node.path;
      const imagePaths = paths.filter((p) => isImageFilePath(p));
      const separator = currentRoot.includes("\\") ? "\\" : "/";
      const docDir = parentDir(originPath);
      const imgSubdir = sanitizeImageSubdir(prefs.textTypes.markdownImageDir);
      const assetsDir = `${docDir.replace(/[\\/]+$/, "")}${separator}${imgSubdir.replace(/\//g, separator)}`;
      const targetRoot = isPathInsideWorkspace(currentRoot, originPath) ? currentRoot : docDir;
      void (async () => {
        const snippets: string[] = [];
        for (const imgPath of imagePaths) {
          try {
            const copiedName = await copyImageToWorkspaceAssets(targetRoot, imgPath, assetsDir);
            const alt = copiedName.replace(/\.[^.]+$/, "").replace(/[[\]]/g, "\\$&");
            const rawRel = `./${imgSubdir}/${copiedName}`;
            const safeDest = /[\s()#<>]/.test(rawRel)
              ? `<${rawRel.replace(/[<>]/g, (ch) => encodeURIComponent(ch))}>`
              : rawRel;
            snippets.push(`![${alt}](${safeDest})`);
          } catch (reason) {
            showToolFeedback(
              t("保存粘贴图片失败：{reason}", { reason: String(reason) }),
              "warning",
            );
          }
        }
        if (snippets.length === 0) return;
        const insertText = `${snippets.join("\n")}\n`;
        // Only dispatch into CodeMirror if the user hasn't switched away from originPath
        const cmView =
          activeTabPathRef.current === originPath ? markdownEditorRef.current?.view : undefined;
        if (cmView) {
          const from = cmView.state.selection.main.from;
          const to = cmView.state.selection.main.to;
          cmView.dispatch({
            changes: { from, to, insert: insertText },
            selection: { anchor: from + insertText.length },
          });
        } else {
          updateTabByPath(originPath, (tab) => ({
            ...tab,
            content: `${tab.content}${tab.content.endsWith("\n") ? "" : "\n"}${insertText}`,
          }));
        }
        showToolFeedback(
          t("已拖入并保存 {count} 张图片至 ./{dir}/", { count: snippets.length, dir: imgSubdir }),
          "success",
          "drop-image",
        );
      })();
      return;
    }

    const dropActiveRoot =
      currentRoot && !isVirtualSandboxPath(currentRoot) ? currentRoot : undefined;
    void resolveDropTarget(firstPath, dropActiveRoot)
      .then((target) => {
        const latestRoot = rootRef.current;
        if (target.file && latestRoot && isPathInsideWorkspace(latestRoot, target.file)) {
          const ext = supportedFileKind(target.file);
          if (ext) {
            setExpanded((prev) => new Set([...prev, ...expandedPathsForFile(target.file!)]));
            void openFileInTab({
              name: baseName(target.file),
              path: target.file,
              is_dir: false,
              extension: ext,
            });
            return;
          }
        }
        void requestSwitchWorkspace(target.workspace, target.file ?? undefined);
      })
      .catch((reason) => {
        setErrorMessage(t("拖放打开失败：{reason}", { reason: String(reason) }));
      });
  };

  // Handle Windows Single-Instance second-launch file/folder arguments directly in existing window
  const handleSingleInstanceRef = useRef<(targets: DropTarget[]) => void>(() => {});
  handleSingleInstanceRef.current = (targets: DropTarget[]) => {
    if (targets.length === 0) return;
    const currentRoot = rootRef.current;

    if (!currentRoot || isVirtualSandboxPath(currentRoot)) {
      const first = targets[0];
      enterWorkspace(first.workspace, first.file ?? undefined);
      if (targets.length > 1) {
        targets.slice(1).forEach((item) => {
          if (!item.file) return;
          const ext = supportedFileKind(item.file);
          if (!ext) return;
          void openFileInTab({
            name: baseName(item.file),
            path: item.file,
            is_dir: false,
            extension: ext,
          });
        });
      }
      return;
    }

    const openResolvedTargets = async () => {
      let openedAnyFile = false;
      for (const rawTarget of targets) {
        let target = rawTarget;
        if (
          rawTarget.file &&
          isDesktopRuntime() &&
          !isPathInsideWorkspace(currentRoot, rawTarget.file)
        ) {
          try {
            target = await resolveDropTarget(rawTarget.file, currentRoot);
          } catch {
            // Keep original target if rebasing fails
          }
        }
        if (target.file) {
          const ext = supportedFileKind(target.file);
          if (!ext) continue;
          openedAnyFile = true;
          if (isPathInsideWorkspace(currentRoot, target.file)) {
            setExpanded((prev) => new Set([...prev, ...expandedPathsForFile(target.file!)]));
          }
          void openFileInTab({
            name: baseName(target.file),
            path: target.file,
            is_dir: false,
            extension: ext,
          });
        }
      }

      if (!openedAnyFile && targets[0]?.workspace) {
        void requestSwitchWorkspace(targets[0].workspace);
      }
    };
    void openResolvedTargets();
  };

  useEffect(() => {
    if (!isDesktopRuntime()) return;
    let active = true;
    let unlisten: (() => void) | undefined;

    void onSingleInstanceOpen((targets) => {
      if (active) handleSingleInstanceRef.current(targets);
    }).then((stop) => {
      if (!active) {
        stop();
        return;
      }
      unlisten = stop;
      void drainPendingOpenTargets().then((queued) => {
        if (active && queued.length > 0) {
          handleSingleInstanceRef.current(queued);
        }
      });
    });

    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  // Native OS Drag-and-Drop (folders or supported files) — registered once per window lifecycle
  useEffect(() => {
    if (!isDesktopRuntime()) return;
    let active = true;
    let unlisten: (() => void) | undefined;

    void currentDesktopWindow()
      .onDragDropEvent((event) => {
        if (!active) return;
        const payload = event.payload;
        if (payload.type === "enter" || payload.type === "over") {
          setDragHovering(true);
          return;
        }
        if (payload.type === "leave") {
          setDragHovering(false);
          return;
        }
        if (payload.type === "drop") {
          setDragHovering(false);
          handleNativeDropRef.current(payload.paths);
        }
      })
      .then((stop) => {
        if (!active) stop();
        else unlisten = stop;
      });

    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  const openWorkspaceInNewWindow = useCallback(
    async (folder: string, fileToOpen?: string) => {
      if (!(await ensureFolderExists(folder))) return;
      recordRecentFolder(folder);
      if (!isDesktopRuntime()) {
        if (demoEnabled) {
          await requestSwitchWorkspace(folder, fileToOpen);
          return;
        }
        setErrorMessage(
          t("“打开文件夹”需要在 Tauri 桌面应用中运行。请在项目目录执行 npm run tauri dev。"),
        );
        return;
      }
      try {
        const win = createWorkspaceWindow(
          `editor-${Date.now()}`,
          `/?workspace=${encodeURIComponent(folder)}${fileToOpen ? `&file=${encodeURIComponent(fileToOpen)}` : ""}`,
          `${baseName(folder)} — Folio`,
        );
        win.once("tauri://error", (event) => {
          setErrorMessage(t("无法创建新窗口：{reason}", { reason: String(event.payload) }));
        });
      } catch (reason) {
        setErrorMessage(t("无法创建新窗口：{reason}", { reason: String(reason) }));
      }
    },
    [demoEnabled, ensureFolderExists, recordRecentFolder, requestSwitchWorkspace, t],
  );

  const chooseFolder = useCallback(
    async (inNewWindow = false) => {
      if (!isDesktopRuntime()) {
        if (demoEnabled) {
          await requestSwitchWorkspace(
            DEMO_WORKSPACE_ROOT,
            `${DEMO_WORKSPACE_ROOT}\\README.md`,
          );
          return;
        }
        setErrorMessage(
          t("“打开文件夹”需要在 Tauri 桌面应用中运行。请在项目目录执行 npm run tauri dev。"),
        );
        return;
      }
      try {
        const picked = await chooseWorkspaceDirectory(t("打开文件夹"));
        if (typeof picked === "string") {
          if (inNewWindow) await openWorkspaceInNewWindow(picked);
          else await requestSwitchWorkspace(picked);
        }
      } catch (reason) {
        setErrorMessage(t("无法打开文件夹选择器：{reason}", { reason: String(reason) }));
      }
    },
    [demoEnabled, openWorkspaceInNewWindow, prefs.locale, requestSwitchWorkspace, t],
  );

  const openStandaloneFile = useCallback(
    async (filePath: string) => {
      const ext = supportedFileKind(filePath);
      if (!ext) return;
      try {
        // Verify file exists and is readable before navigating (use binary reader for .xlsx!)
        if (isXlsxPath(filePath)) {
          await readBinaryFileBase64(filePath);
        } else {
          await readTextFile(filePath);
        }
      } catch (reason) {
        const msg = String(reason);
        if (/not found|cannot find|no such file|does not exist|enoent|os error 2\b|os error 3\b/i.test(msg)) {
          prefs.removeRecentFile(filePath);
          setErrorMessage(t("文件不存在或已被删除，已从历史记录中移除：{path}", { path: filePath }));
        } else {
          setErrorMessage(t("无法打开文件：{reason}", { reason: msg }));
        }
        return;
      }
      if (!isVirtualSandboxPath(filePath)) {
        prefs.recordRecentFile(filePath);
      }
      const currentRoot = rootRef.current;
      if (!currentRoot || isVirtualSandboxPath(currentRoot)) {
        enterWorkspace(parentDir(filePath), filePath);
        return;
      }
      if (isPathInsideWorkspace(currentRoot, filePath)) {
        setExpanded((prev) => new Set([...prev, ...expandedPathsForFile(filePath)]));
      }
      void openFileInTab({
        name: baseName(filePath),
        path: filePath,
        is_dir: false,
        extension: ext,
      });
    },
    [enterWorkspace, openFileInTab, prefs, t],
  );

  const chooseSingleFile = useCallback(async () => {
    if (!isDesktopRuntime()) {
      if (demoEnabled) {
        await openStandaloneFile(`${DEMO_WORKSPACE_ROOT}\\README.md`);
        return;
      }
      setErrorMessage(
        t("“打开文件”需要在 Tauri 桌面应用中运行。请在项目目录执行 npm run tauri dev。"),
      );
      return;
    }
    try {
      const picked = await chooseDocumentFile(t("打开文件"), t("支持的文档"));
      if (typeof picked === "string") {
        await openStandaloneFile(picked);
      }
    } catch (reason) {
      setErrorMessage(t("无法打开文件：{reason}", { reason: String(reason) }));
    }
  }, [demoEnabled, openStandaloneFile, prefs.locale, t]);

  const openUserManual = useCallback(() => {
    void openExternalUrl(getUserManualUrl(prefs.locale)).catch((reason) => {
      setErrorMessage(t("无法打开操作手册：{reason}", { reason: String(reason) }));
    });
  }, [prefs.locale, t]);

  const finishCloseWindow = useCallback(() => {
    if (!isDesktopRuntime()) return;
    allowNativeClose.current = true;
    const win = currentDesktopWindow();
    void win.destroy().catch(() => win.close());
  }, []);

  const requestCloseWindow = useCallback(() => {
    if (flushCsvAndCheckAnyDirty()) {
      setPendingAction({ type: "close-window" });
      return;
    }
    finishCloseWindow();
  }, [finishCloseWindow, flushCsvAndCheckAnyDirty]);

  const requestReturnWelcome = useCallback(() => {
    const wasSandbox = isVirtualSandboxPath(rootRef.current);
    if (flushCsvAndCheckAnyDirty()) {
      setPendingAction({ type: "return-welcome" });
      return;
    }
    rootRef.current = undefined;
    tabsRef.current = [];
    activeTabPathRef.current = undefined;
    fileHistoryRef.current = [];
    fileHistoryIndexRef.current = -1;
    setRoot(undefined);
    setTree([]);
    setTabs([]);
    setSelectedExtensions(new Set(ALL_FILE_SUB_EXTENSIONS));
    setActiveTabPath(undefined);
    setComparePair(null);
    setTabMenu(undefined);
    setFileHistory([]);
    setFileHistoryIndex(-1);
    closedTabsRef.current = [];
    setClosedTabsCount(0);
    projectSearchSeqRef.current += 1;
    setProjectSearchMatches([]);
    setProjectSearchedSignature("");
    setProjectSearchError(undefined);
    setProjectSearchOpen(false);
    setFindBarOpen(false);
    setShortcutsOpen(false);
    setQuickOpenVisible(false);
    setCommandPaletteOpen(false);
    dismissSafetyConfirm();
    setEntryModal(undefined);
    setDeleteTarget(undefined);
    setLocalHistoryOpen(false);
    setMdHealthOpen(false);
    setGoToLineOpen(false);
    setLightboxImage(null);
    setCsvSearchCell(undefined);
    if (zenModeRef.current) {
      zenModeRef.current = false;
      setZenMode(false);
      void setDesktopFullscreen(false);
    }
    if (isPrimaryWindow && !wasSandbox) saveStoredSession(null);
  }, [flushCsvAndCheckAnyDirty, isPrimaryWindow]);

  useEffect(() => {
    return () => {
      window.clearTimeout(saveStateTimerRef.current);
      sidebarResizeCleanupRef.current?.();
    };
  }, []);

  const scheduleSaveStateIdle = useCallback(() => {
    window.clearTimeout(saveStateTimerRef.current);
    saveStateTimerRef.current = window.setTimeout(() => {
      saveStateTimerRef.current = undefined;
      setSaveState("idle");
    }, 1500);
  }, []);

  const saveTabByPath = useCallback(
    async (path: string, silent = false): Promise<boolean> => {
      const pathKey = normalizePathKey(path);
      // Serialize concurrent saves on the same file with a loop so 3+ callers never overlap
      while (inFlightSavesRef.current.has(pathKey)) {
        const existingInFlight = inFlightSavesRef.current.get(pathKey);
        if (!existingInFlight) break;
        const prevOk = await existingInFlight;
        if (!prevOk) {
          // If this caller is silent, propagate failure; if explicit (Ctrl+S), proceed to retry & surface the error!
          if (silent) return false;
          continue;
        }
        const afterTab = tabsRef.current.find((tab) => samePath(tab.node.path, path));
        if (!afterTab || !isTabDirty(afterTab)) return true;
      }

      const currentRoot = rootRef.current;
      const target = tabsRef.current.find((tab) => samePath(tab.node.path, path));
      if (!currentRoot || !target) return true;
      if (
        silent &&
        (target.externalChange ||
          target.missingOnDisk ||
          target.diskDivergedFromClean ||
          target.dismissedExternalChange)
      ) {
        return false;
      }
      const targetEncoding = target.encoding ?? "utf-8";
      const wasMissingOnDisk = Boolean(
        target.missingOnDisk || target.externalChange?.kind === "deleted",
      );
      if (!isTabDirty(target) && !wasMissingOnDisk) return true;

      const runSave = async (): Promise<boolean> => {
        let activeTarget = target;
        if (
          isXlsxPath(activeTarget.node.path) &&
          activeTarget.xlsxWorkbook &&
          activeTarget.xlsxLossyWarning &&
          !activeTarget.xlsxLossyConfirmed
        ) {
          if (silent) {
            return false;
          }
          const confirmed = await new Promise<boolean>((resolve) => {
            let settled = false;
            const finish = (ok: boolean) => {
              if (settled) return;
              settled = true;
              resolve(ok);
            };
            openSafetyConfirm({
              title: t("确认保存 Excel 工作簿"),
              message: t(
                "此 Excel 文件包含公式、日期格式或原有工作簿样式。Folio 仅按纯单元格值重建并保存 .xlsx，继续保存将移除原公式与样式，确定要覆盖保存吗？",
              ),
              confirmLabel: t("仍要保存"),
              onConfirm: () => {
                setSafetyConfirm(null);
                finish(true);
              },
              onCancel: () => {
                finish(false);
              },
            });
          });
          if (!confirmed) {
            return false;
          }
          updateTabByPath(activeTarget.node.path, (tab) => ({
            ...tab,
            xlsxLossyConfirmed: true,
          }));
          const refreshed = tabsRef.current.find((tab) =>
            samePath(tab.node.path, activeTarget.node.path),
          );
          if (!refreshed) return false;
          activeTarget = refreshed;
        }

        const snapshot = activeTarget.content;
        const activeEncoding = activeTarget.encoding ?? targetEncoding;
        savingPathsRef.current.add(pathKey);
        recentSelfSavesRef.current.set(pathKey, Date.now());
        window.clearTimeout(saveStateTimerRef.current);
        setSaveState("saving");
        try {
          const saveRoot = isPathInsideWorkspace(currentRoot, activeTarget.node.path)
            ? currentRoot
            : parentDir(activeTarget.node.path);
          if (isXlsxPath(activeTarget.node.path) && activeTarget.xlsxWorkbook) {
            const savedActiveSheetName = activeTarget.xlsxWorkbook.activeSheet;
            const mergedSheets = mergeActiveXlsxSheets(activeTarget);
            const savedActiveIdx = mergedSheets.findIndex((s) => s.name === savedActiveSheetName);
            const { buildXlsxBase64FromWorkbookSheets, parseXlsxBase64 } = await import(
              "./lib/excelWorkbook"
            );
            const base64 = buildXlsxBase64FromWorkbookSheets(mergedSheets);
            const approxBytes = Math.floor((base64.replace(/=+$/, "").length * 3) / 4);
            await writeWorkspaceBinaryFileBase64(saveRoot, activeTarget.node.path, base64);
            recentSelfSavesRef.current.set(pathKey, Date.now());
            // Canonicalize saved baseline identically to what the file watcher reads back from disk
            const canonicalSavedSheets = parseXlsxBase64(base64).sheets;
            const savedSheetsCopy =
              canonicalSavedSheets.length === mergedSheets.length
                ? canonicalSavedSheets
                : mergedSheets.map((s) => ({ ...s }));
            const oldToCanonicalName = new Map<string, string>();
            for (let idx = 0; idx < mergedSheets.length; idx += 1) {
              if (savedSheetsCopy[idx]) {
                oldToCanonicalName.set(mergedSheets[idx].name, savedSheetsCopy[idx].name);
              }
            }
            updateTabByPath(activeTarget.node.path, (tab) => {
              const liveSheets = tab.xlsxWorkbook ? mergeActiveXlsxSheets(tab) : [];
              const workbookUnchanged = Boolean(
                tab.xlsxWorkbook &&
                  tab.content === snapshot &&
                  tab.xlsxWorkbook.activeSheet === savedActiveSheetName &&
                  areXlsxSheetsEqual(liveSheets, mergedSheets),
              );
              const currentActiveName = tab.xlsxWorkbook?.activeSheet ?? savedActiveSheetName;
              const canonicalActiveName = workbookUnchanged
                ? (savedActiveIdx >= 0 ? savedSheetsCopy[savedActiveIdx]?.name : undefined) ??
                  oldToCanonicalName.get(currentActiveName) ??
                  savedSheetsCopy[0]?.name ??
                  currentActiveName
                : oldToCanonicalName.get(currentActiveName) ?? currentActiveName;
              const savedBaselineSheet = savedSheetsCopy.find((s) => s.name === canonicalActiveName);
              const savedActiveCsv = workbookUnchanged
                ? savedBaselineSheet?.csv ?? snapshot
                : savedBaselineSheet?.csv ?? "";
              const savedBaselineActiveName =
                savedBaselineSheet?.name ??
                (savedActiveIdx >= 0 ? savedSheetsCopy[savedActiveIdx]?.name : undefined) ??
                savedSheetsCopy[0]?.name ??
                canonicalActiveName;
              const nextWorkbookSheets = workbookUnchanged
                ? savedSheetsCopy.map((s) => ({ ...s }))
                : (tab.xlsxWorkbook?.sheets.map((s) => {
                    const { formulas: _droppedFormulas, ...rest } = s;
                    return {
                      ...rest,
                      name: oldToCanonicalName.get(s.name) ?? s.name,
                    };
                  }) ?? []);
              return {
                ...tab,
                content: workbookUnchanged ? savedActiveCsv : tab.content,
                savedContent: savedActiveCsv,
                byteSize: approxBytes,
                xlsxLossyWarning: false,
                xlsxWorkbook: tab.xlsxWorkbook
                  ? {
                      sheets: nextWorkbookSheets,
                      activeSheet: canonicalActiveName,
                    }
                  : tab.xlsxWorkbook,
                savedXlsxWorkbook: {
                  sheets: savedSheetsCopy,
                  activeSheet: savedBaselineActiveName,
                },
                externalChange: undefined,
                dismissedExternalChange: undefined,
                missingOnDisk: undefined,
                diskDivergedFromClean: undefined,
              };
            });
            if (wasMissingOnDisk) void rescan(currentRoot);
            setSaveState("saved");
            scheduleSaveStateIdle();
            return true;
          }
          await writeWorkspaceTextFile(saveRoot, activeTarget.node.path, snapshot, activeEncoding);
          recentSelfSavesRef.current.set(pathKey, Date.now());
          if (!isVirtualSandboxPath(activeTarget.node.path)) {
            void recordLocalSnapshot(activeTarget.node.path, snapshot, silent ? "autosave" : "save");
          }
          updateTabByPath(activeTarget.node.path, (tab) => ({
            ...tab,
            savedContent: snapshot,
            savedEncoding: activeEncoding,
            byteSize: estimateUtf8Bytes(snapshot),
            externalChange: undefined,
            dismissedExternalChange: undefined,
            missingOnDisk: undefined,
            diskDivergedFromClean: undefined,
          }));
          if (wasMissingOnDisk) void rescan(currentRoot);
          setSaveState("saved");
          scheduleSaveStateIdle();
          return true;
        } catch (reason) {
          setSaveState("idle");
          if (!silent) {
            setErrorMessage(t("保存失败：{reason}", { reason: String(reason) }));
          }
          return false;
        } finally {
          savingPathsRef.current.delete(pathKey);
        }
      };

      const promise = runSave();
      inFlightSavesRef.current.set(pathKey, promise);
      try {
        return await promise;
      } finally {
        if (inFlightSavesRef.current.get(pathKey) === promise) {
          inFlightSavesRef.current.delete(pathKey);
        }
      }
    },
    [openSafetyConfirm, rescan, scheduleSaveStateIdle, t, updateTabByPath],
  );

  const saveCurrent = useCallback(async (): Promise<boolean> => {
    if (!activeTabPath) return true;
    // Commit any active CSV inline cell edit or Formula Bar draft before saving
    flushActiveCsvEdit();
    await Promise.resolve();
    return saveTabByPath(activeTabPath);
  }, [activeTabPath, flushActiveCsvEdit, saveTabByPath]);

  const saveTabsByPaths = useCallback(
    async (paths: string[]): Promise<boolean> => {
      const targetSet = new Set(paths);
      const dirty = tabsRef.current.filter(
        (tab) => targetSet.has(tab.node.path) && isTabDirty(tab),
      );
      for (const tab of dirty) {
        const ok = await saveTabByPath(tab.node.path);
        if (!ok) return false;
      }
      return true;
    },
    [saveTabByPath],
  );

  const saveAllDirtyTabs = useCallback(async (): Promise<boolean> => {
    const dirty = tabsRef.current.filter((tab) => isTabDirty(tab));
    for (const tab of dirty) {
      const ok = await saveTabByPath(tab.node.path);
      if (!ok) return false;
    }
    return true;
  }, [saveTabByPath]);

  // Optional debounced Auto-Save for active dirty tab
  useEffect(() => {
    if (!prefs.textTypes.autoSave || !root || !activeTab) return;
    if (
      !isTabDirty(activeTab) ||
      activeTab.externalChange ||
      activeTab.missingOnDisk ||
      activeTab.diskDivergedFromClean ||
      activeTab.dismissedExternalChange
    ) {
      return;
    }
    const targetPath = activeTab.node.path;
    const timer = window.setTimeout(() => {
      void saveTabByPath(targetPath, true);
    }, prefs.textTypes.autoSaveDelayMs);
    return () => window.clearTimeout(timer);
  }, [
    activeTab,
    prefs.textTypes.autoSave,
    prefs.textTypes.autoSaveDelayMs,
    root,
    saveTabByPath,
  ]);

  const executePendingAction = useCallback(() => {
    const action = pendingAction;
    setPendingAction(undefined);
    if (!action) return;
    if (action.type === "close-tab") {
      removeTabNow(action.path);
    } else if (action.type === "close-tabs") {
      removeTabsNow(action.paths);
    } else if (action.type === "switch-workspace") {
      enterWorkspace(action.folder, action.fileToOpen);
    } else if (action.type === "return-welcome") {
      const wasSandbox = isVirtualSandboxPath(rootRef.current);
      rootRef.current = undefined;
      tabsRef.current = [];
      activeTabPathRef.current = undefined;
      fileHistoryRef.current = [];
      fileHistoryIndexRef.current = -1;
      setRoot(undefined);
      setTree([]);
      setTabs([]);
      setSelectedExtensions(new Set(ALL_FILE_SUB_EXTENSIONS));
      setActiveTabPath(undefined);
      setComparePair(null);
      setTabMenu(undefined);
      setCsvSearchCell(undefined);
      setFileHistory([]);
      setFileHistoryIndex(-1);
      closedTabsRef.current = [];
      setClosedTabsCount(0);
      projectSearchSeqRef.current += 1;
      setProjectSearchMatches([]);
      setProjectSearchedSignature("");
      setProjectSearchError(undefined);
      setProjectSearchOpen(false);
      setFindBarOpen(false);
      setShortcutsOpen(false);
      setQuickOpenVisible(false);
      setCommandPaletteOpen(false);
      dismissSafetyConfirm();
      setEntryModal(undefined);
      setDeleteTarget(undefined);
      setLocalHistoryOpen(false);
      setMdHealthOpen(false);
      setGoToLineOpen(false);
      setLightboxImage(null);
      if (zenModeRef.current) {
        zenModeRef.current = false;
        setZenMode(false);
        void setDesktopFullscreen(false);
      }
      if (isPrimaryWindow && !wasSandbox) saveStoredSession(null);
    } else if (action.type === "close-window") {
      finishCloseWindow();
    } else if (action.type === "install-update") {
      void installUpdate();
    }
  }, [enterWorkspace, finishCloseWindow, installUpdate, isPrimaryWindow, pendingAction, removeTabNow, removeTabsNow]);

  const pendingActionBusyRef = useRef(false);
  const [pendingActionBusy, setPendingActionBusy] = useState(false);

  const saveAndExecutePending = useCallback(async () => {
    if (!pendingAction || pendingActionBusyRef.current) return;
    pendingActionBusyRef.current = true;
    setPendingActionBusy(true);
    try {
      const ok =
        pendingAction.type === "close-tab"
          ? await saveTabByPath(pendingAction.path)
          : pendingAction.type === "close-tabs"
            ? await saveTabsByPaths(pendingAction.paths)
            : await saveAllDirtyTabs();
      if (ok) {
        executePendingAction();
      }
    } finally {
      pendingActionBusyRef.current = false;
      setPendingActionBusy(false);
    }
  }, [executePendingAction, pendingAction, saveAllDirtyTabs, saveTabByPath, saveTabsByPaths]);

  const toggleZenMode = useCallback(
    (next?: boolean) => {
      const target = typeof next === "boolean" ? next : !zenModeRef.current;
      if (target === zenModeRef.current) return;
      zenModeRef.current = target;
      setZenMode(target);
      if (target) {
        dismissAllFloatingMenus();
      }
      void setDesktopFullscreen(target);
      showToolFeedback(
        t(target ? "已进入专注模式（按 F11 或 Esc 退出）" : "已退出专注模式"),
        "info",
        "zen",
      );
    },
    [dismissAllFloatingMenus, showToolFeedback, t],
  );

  const viewMode: ViewMode = activeTab?.viewMode ?? prefs.textTypes.markdownView;

  const getCurrentEditorSelectionRange = useCallback(
    (requireFocus = false): { from: number; to: number } | null => {
      const latestTab = tabsRef.current.find((tab) =>
        samePath(tab.node.path, activeTabPathRef.current),
      );
      const latestContent = latestTab?.content ?? "";
      const ext = latestTab?.node.extension;
      const activeEl = document.activeElement;
      const view =
        ext === "md"
          ? markdownEditorRef.current?.view
          : ext === "json"
            ? jsonEditorRef.current?.view
            : plainTextEditorRef.current?.view;
      if (view) {
        const main = view.state.selection.main;
        const isFocused =
          !requireFocus ||
          view.hasFocus ||
          Boolean(activeEl && view.dom.contains(activeEl));
        if (isFocused && main.to > main.from) {
          return {
            from: lfOffsetToRawOffset(latestContent, main.from),
            to: lfOffsetToRawOffset(latestContent, main.to),
          };
        }
      }
      const ta = textareaRef.current;
      if (ta && ta.selectionEnd > ta.selectionStart && (!requireFocus || activeEl === ta)) {
        return {
          from: lfOffsetToRawOffset(latestContent, ta.selectionStart),
          to: lfOffsetToRawOffset(latestContent, ta.selectionEnd),
        };
      }
      return null;
    },
    [],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (
        settingsOpen ||
        localHistoryOpen ||
        mdHealthOpen ||
        goToLineOpen ||
        whatsNewNotice ||
        lightboxImage ||
        entryModal ||
        deleteTarget ||
        pendingAction ||
        errorMessage ||
        Boolean(document.querySelector(".mermaid-lightbox-backdrop"))
      ) {
        return;
      }

      const navModalOpen =
        quickOpenVisible || projectSearchOpen || shortcutsOpen || commandPaletteOpen;
      if (!navModalOpen && document.querySelector(".modal-backdrop")) {
        return;
      }

      if (
        root &&
        zenMode &&
        event.key === "Escape" &&
        !event.isComposing &&
        event.keyCode !== 229 &&
        !event.defaultPrevented &&
        !menuOpen &&
        !shortcutsOpen &&
        !quickOpenVisible &&
        !commandPaletteOpen &&
        !projectSearchOpen &&
        !findBarOpen &&
        !contextMenu &&
        !tabMenu
      ) {
        event.preventDefault();
        toggleZenMode(false);
        return;
      }

      const key = normaliseShortcut(event);

      if (key === "Ctrl+Shift+P") {
        event.preventDefault();
        dismissAllFloatingMenus();
        setProjectSearchOpen(false);
        setFindBarOpen(false);
        setCsvSearchCell(undefined);
        setQuickOpenVisible(false);
        setShortcutsOpen(false);
        setCommandPaletteOpen((open) => !open);
        return;
      }

      if (root && key === "Ctrl+P") {
        event.preventDefault();
        dismissAllFloatingMenus();
        setProjectSearchOpen(false);
        setFindBarOpen(false);
        setCsvSearchCell(undefined);
        setShortcutsOpen(false);
        setCommandPaletteOpen(false);
        setQuickOpenVisible((open) => !open);
        return;
      }

      const matchesCustomFind =
        Boolean(prefs.shortcuts.find && key === prefs.shortcuts.find) ||
        Boolean(prefs.shortcuts.projectFind && key === prefs.shortcuts.projectFind);

      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        (event.key === "/" || (event.code === "Slash" && !matchesCustomFind))
      ) {
        event.preventDefault();
        dismissAllFloatingMenus();
        setProjectSearchOpen(false);
        setQuickOpenVisible(false);
        setCommandPaletteOpen(false);
        setShortcutsOpen((open) => !open);
        return;
      }

      if (
        key === "Ctrl+," ||
        key === "Ctrl+Alt+S" ||
        ((event.ctrlKey || event.metaKey) &&
          !event.altKey &&
          !event.shiftKey &&
          event.code === "Comma" &&
          !matchesCustomFind)
      ) {
        event.preventDefault();
        dismissAllFloatingMenus();
        setProjectSearchOpen(false);
        setQuickOpenVisible(false);
        setCommandPaletteOpen(false);
        setShortcutsOpen(false);
        setSettingsInitialTab("appearance");
        setSettingsOpen(true);
        return;
      }

      if (root && prefs.shortcuts.projectFind && key === prefs.shortcuts.projectFind) {
        event.preventDefault();
        dismissAllFloatingMenus();
        setFindBarOpen(false);
        setCsvSearchCell(undefined);
        setQuickOpenVisible(false);
        setCommandPaletteOpen(false);
        setShortcutsOpen(false);
        setProjectSearchOpen(true);
        return;
      }

      // Block workspace shortcuts from firing behind Quick Open / Project Search / Shortcuts modals
      if (navModalOpen) {
        return;
      }

      if (
        root &&
        event.key === "F11" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey
      ) {
        event.preventDefault();
        dismissAllFloatingMenus();
        toggleZenMode();
        return;
      }

      if (activeTabPath && key === "Ctrl+S") {
        event.preventDefault();
        void saveCurrent();
        return;
      }

      if (activeTabPath && key === "Ctrl+W") {
        event.preventDefault();
        dismissAllFloatingMenus();
        requestCloseTab(activeTabPath);
        return;
      }

      if (root && key === "Ctrl+Shift+T") {
        event.preventDefault();
        dismissAllFloatingMenus();
        void reopenLastClosedTab();
        return;
      }

      if (
        root &&
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        (event.key === "\\" || (event.code === "Backslash" && !matchesCustomFind))
      ) {
        event.preventDefault();
        handleToggleCompareShortcut();
        return;
      }

      if (
        root &&
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key >= "1" &&
        event.key <= "9"
      ) {
        const list = tabsRef.current;
        if (list.length > 0) {
          event.preventDefault();
          dismissAllFloatingMenus();
          const digit = Number(event.key);
          const target = digit === 9 ? list[list.length - 1] : list[digit - 1];
          if (target) {
            if (!samePath(target.node.path, activeTabPath)) {
              flushActiveCsvEdit();
            }
            setActiveTabPath(target.node.path);
            setCsvSearchCell(undefined);
          }
        }
        return;
      }

      if (tabsRef.current.length > 1 && (key === "Ctrl+Tab" || key === "Ctrl+Shift+Tab")) {
        event.preventDefault();
        dismissAllFloatingMenus();
        const list = tabsRef.current;
        const currIdx = list.findIndex((tab) => samePath(tab.node.path, activeTabPath));
        const step = key === "Ctrl+Shift+Tab" ? -1 : 1;
        const nextTab = list[(currIdx + step + list.length) % list.length];
        if (nextTab) {
          if (!samePath(nextTab.node.path, activeTabPath)) {
            flushActiveCsvEdit();
          }
          setActiveTabPath(nextTab.node.path);
          setCsvSearchCell(undefined);
        }
        return;
      }

      if (root && key === "Ctrl+B") {
        const targetEl = event.target instanceof HTMLElement ? event.target : null;
        if (
          targetEl?.classList.contains("source-textarea") ||
          targetEl?.closest(".markdown-cm-editor")
        ) {
          return;
        }
        event.preventDefault();
        dismissAllFloatingMenus();
        setSidebarVisible((prev) => !prev);
        return;
      }

      if (root && (event.ctrlKey || event.metaKey) && !event.altKey && !matchesCustomFind) {
        if (
          event.key === "+" ||
          (!event.shiftKey && (event.key === "=" || event.code === "Equal" || event.code === "NumpadAdd"))
        ) {
          event.preventDefault();
          const next = clampContentZoom(prefs.contentZoom + CONTENT_ZOOM_STEP);
          prefs.setContentZoom(next);
          showToolFeedback(t("正文缩放 {zoom}%", { zoom: next }), "info", "zoom");
          return;
        }
        if (
          event.key === "_" ||
          (!event.shiftKey && (event.key === "-" || event.code === "Minus" || event.code === "NumpadSubtract"))
        ) {
          event.preventDefault();
          const next = clampContentZoom(prefs.contentZoom - CONTENT_ZOOM_STEP);
          prefs.setContentZoom(next);
          showToolFeedback(t("正文缩放 {zoom}%", { zoom: next }), "info", "zoom");
          return;
        }
        if (!event.shiftKey && (event.key === "0" || event.code === "Digit0" || event.code === "Numpad0")) {
          event.preventDefault();
          prefs.setContentZoom(DEFAULT_CONTENT_ZOOM);
          showToolFeedback(t("正文缩放 {zoom}%", { zoom: DEFAULT_CONTENT_ZOOM }), "info", "zoom");
          return;
        }
      }

      if (!event.defaultPrevented && root && prefs.shortcuts.find && key === prefs.shortcuts.find) {
        event.preventDefault();
        dismissAllFloatingMenus();
        setQuickOpenVisible(false);
        setShortcutsOpen(false);
        if (current) {
          const selectedText = getActiveSelectionText([
            markdownEditorRef.current?.view,
            jsonEditorRef.current?.view,
            plainTextEditorRef.current?.view,
          ]);
          if (selectedText && !selectedText.includes("\n") && selectedText.length <= 120) {
            setFindQuery(selectedText);
          }
          if (current.extension === "text" && activeTab?.textViewMode === "analyze" && !isComparingActive) {
            updateActiveTab((tab) => ({ ...tab, textViewMode: "edit" }));
          }
          setProjectSearchOpen(false);
          setFindBarReplaceOpen(false);
          setFindBarOpen(true);
          setFindBarOpenSignal((n) => n + 1);
        } else {
          setProjectSearchOpen(true);
        }
        return;
      }

      if (root && current && key === "Ctrl+H") {
        event.preventDefault();
        const selectedText = getActiveSelectionText([
          markdownEditorRef.current?.view,
          jsonEditorRef.current?.view,
          plainTextEditorRef.current?.view,
        ]);
        if (selectedText && selectedText.includes("\n")) {
          const selRange = getCurrentEditorSelectionRange(true);
          if (selRange) {
            const latestContent =
              tabsRef.current.find((tab) => samePath(tab.node.path, current.path))?.content ?? "";
            findSelectionExpectedContentRef.current = latestContent;
            setFindSelectionRange(selRange);
            setFindInSelection(true);
          } else {
            findSelectionExpectedContentRef.current = null;
            setFindInSelection(false);
            setFindSelectionRange(null);
          }
        } else {
          findSelectionExpectedContentRef.current = null;
          setFindInSelection(false);
          setFindSelectionRange(null);
          if (selectedText && selectedText.length <= 120) {
            setFindQuery(selectedText);
          }
        }
        if (current.extension === "md" && viewMode === "preview" && !isComparingActive) {
          updateActiveTab((tab) => ({ ...tab, viewMode: "split" }));
        } else if (
          current.extension === "json" &&
          (activeTab?.jsonViewMode ?? "code") !== "code" &&
          !isComparingActive
        ) {
          updateActiveTab((tab) => ({ ...tab, jsonViewMode: "code" }));
        } else if (
          current.extension === "text" &&
          activeTab?.textViewMode === "analyze" &&
          !isComparingActive
        ) {
          updateActiveTab((tab) => ({ ...tab, textViewMode: "edit" }));
        } else if (
          current.extension === "csv" &&
          (activeTab?.csvViewMode ?? "table") === "table" &&
          !isComparingActive
        ) {
          flushActiveCsvEdit();
          updateActiveTab((tab) => ({ ...tab, csvViewMode: "text" }));
        }
        dismissAllFloatingMenus();
        setQuickOpenVisible(false);
        setShortcutsOpen(false);
        setProjectSearchOpen(false);
        setFindBarOpen(true);
        setFindBarReplaceOpen(true);
        setFindBarOpenSignal((n) => n + 1);
        return;
      }

      if (root && current && key === "Ctrl+G" && !isComparingActive) {
        event.preventDefault();
        dismissAllFloatingMenus();
        setQuickOpenVisible(false);
        setShortcutsOpen(false);
        setProjectSearchOpen(false);
        setGoToLineOpen(true);
        return;
      }
    };

    // Capture-phase intercept for global app chords that CodeMirror's defaultKeymap
    // would otherwise consume/mutate first (e.g. Ctrl+/ triggering toggleComment, or Ctrl+P on macOS).
    const onCaptureAppShortcut = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (
        settingsOpen ||
        localHistoryOpen ||
        mdHealthOpen ||
        goToLineOpen ||
        whatsNewNotice ||
        lightboxImage ||
        entryModal ||
        deleteTarget ||
        pendingAction ||
        errorMessage ||
        Boolean(document.querySelector(".mermaid-lightbox-backdrop"))
      ) {
        return;
      }
      const navModalOpen =
        quickOpenVisible || projectSearchOpen || shortcutsOpen || commandPaletteOpen;
      if (!navModalOpen && document.querySelector(".modal-backdrop")) {
        return;
      }
      const key = normaliseShortcut(event);
      if (key === "Ctrl+Shift+P") {
        event.preventDefault();
        event.stopPropagation();
        dismissAllFloatingMenus();
        setProjectSearchOpen(false);
        setFindBarOpen(false);
        setCsvSearchCell(undefined);
        setQuickOpenVisible(false);
        setShortcutsOpen(false);
        setCommandPaletteOpen((open) => !open);
        return;
      }
      if (root && key === "Ctrl+P") {
        event.preventDefault();
        event.stopPropagation();
        dismissAllFloatingMenus();
        setProjectSearchOpen(false);
        setFindBarOpen(false);
        setCsvSearchCell(undefined);
        setShortcutsOpen(false);
        setCommandPaletteOpen(false);
        setQuickOpenVisible((open) => !open);
        return;
      }
      const matchesCustomFind =
        Boolean(prefs.shortcuts.find && key === prefs.shortcuts.find) ||
        Boolean(prefs.shortcuts.projectFind && key === prefs.shortcuts.projectFind);
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        (event.key === "/" || (event.code === "Slash" && !matchesCustomFind))
      ) {
        event.preventDefault();
        event.stopPropagation();
        dismissAllFloatingMenus();
        setProjectSearchOpen(false);
        setQuickOpenVisible(false);
        setCommandPaletteOpen(false);
        setShortcutsOpen((open) => !open);
      }
    };

    window.addEventListener("keydown", onCaptureAppShortcut, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onCaptureAppShortcut, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [
    activeTab?.csvViewMode,
    activeTab?.jsonViewMode,
    activeTab?.textViewMode,
    activeTabPath,
    commandPaletteOpen,
    contextMenu,
    current,
    deleteTarget,
    dismissAllFloatingMenus,
    entryModal,
    errorMessage,
    findBarOpen,
    flushActiveCsvEdit,
    getCurrentEditorSelectionRange,
    goToLineOpen,
    handleToggleCompareShortcut,
    isComparingActive,
    localHistoryOpen,
    mdHealthOpen,
    menuOpen,
    pendingAction,
    prefs.contentZoom,
    prefs.setContentZoom,
    prefs.shortcuts.find,
    prefs.shortcuts.projectFind,
    projectSearchOpen,
    quickOpenVisible,
    reopenLastClosedTab,
    requestCloseTab,
    root,
    saveCurrent,
    settingsOpen,
    shortcutsOpen,
    tabMenu,
    toggleZenMode,
    updateActiveTab,
    viewMode,
    whatsNewNotice,
    lightboxImage,
    showToolFeedback,
    t,
    zenMode,
  ]);

  const contentZoomRef = useRef(prefs.contentZoom);
  contentZoomRef.current = prefs.contentZoom;
  const wheelZoomAccRef = useRef({ acc: 0, lastAt: 0 });

  useEffect(() => {
    const onWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      if (lightboxImage) return;
      if (document.querySelector(".modal-backdrop, .mermaid-lightbox-backdrop")) return;
      if (
        !root ||
        settingsOpen ||
        shortcutsOpen ||
        localHistoryOpen ||
        mdHealthOpen ||
        goToLineOpen ||
        quickOpenVisible ||
        commandPaletteOpen ||
        projectSearchOpen ||
        Boolean(entryModal) ||
        Boolean(pendingAction) ||
        Boolean(deleteTarget) ||
        Boolean(errorMessage) ||
        Boolean(whatsNewNotice)
      ) {
        return;
      }

      event.preventDefault();
      if (event.deltaY === 0) return;

      const now = Date.now();
      const tracker = wheelZoomAccRef.current;
      if (
        now - tracker.lastAt > 350 ||
        (tracker.acc !== 0 && Math.sign(tracker.acc) !== Math.sign(event.deltaY))
      ) {
        tracker.acc = 0;
      }
      tracker.lastAt = now;
      tracker.acc += event.deltaY;

      if (Math.abs(tracker.acc) < 36) return;
      const step = tracker.acc < 0 ? CONTENT_ZOOM_STEP : -CONTENT_ZOOM_STEP;
      tracker.acc = 0;

      const next = clampContentZoom(contentZoomRef.current + step);
      if (next !== contentZoomRef.current) {
        contentZoomRef.current = next;
        prefs.setContentZoom(next);
        showToolFeedback(t("正文缩放 {zoom}%", { zoom: next }), "info", "zoom");
      }
    };

    window.addEventListener("wheel", onWheel, { passive: false });
    return () => window.removeEventListener("wheel", onWheel);
  }, [
    deleteTarget,
    entryModal,
    errorMessage,
    goToLineOpen,
    lightboxImage,
    localHistoryOpen,
    mdHealthOpen,
    pendingAction,
    prefs.setContentZoom,
    projectSearchOpen,
    quickOpenVisible,
    commandPaletteOpen,
    root,
    settingsOpen,
    shortcutsOpen,
    showToolFeedback,
    t,
    whatsNewNotice,
  ]);

  const jsonViewMode: JsonViewMode = activeTab?.jsonViewMode ?? "code";
  const csvViewMode: CsvViewMode = activeTab?.csvViewMode ?? "table";
  const csvHasHeader = activeTab?.csvHasHeader ?? true;
  const csvDelimiterOverride = activeTab?.csvDelimiterOverride;

  const isCsv = current?.extension === "csv";
  const csvTable = useCsvTableAsync({
    isCsv,
    csvViewMode,
    docIdentity: `${current?.path ?? ""}::${activeTab?.xlsxWorkbook?.activeSheet ?? ""}`,
    content,
    csvHasHeader,
    locale: prefs.locale,
    delimiterOverride: csvDelimiterOverride,
  });
  const lastCsvDelimiterByPathRef = useRef<Record<string, string>>({});
  if (isCsv && current && csvTable?.delimiter) {
    lastCsvDelimiterByPathRef.current[normalizePathKey(current.path)] = csvTable.delimiter;
  }

  const activeLargeFileGuard = useMemo(() => {
    if (!activeTab) return evaluateLargeFileGuard(0);
    return evaluateLargeFileGuard(
      activeTab.byteSize ?? estimateUtf8Bytes(activeTab.content),
      activeTab.fastModeOverride,
    );
  }, [activeTab]);

  const writeCsv = useCallback(
    (
      table: CsvTable,
      rows = table.rows,
      header = csvHasHeader,
      serializeDelimiter?: string,
      nextDelimiterOverride: string | undefined = csvDelimiterOverride,
      forceClearXlsxFormulas = false,
    ) => {
      const effectiveDelimiter = serializeDelimiter ?? csvDelimiterOverride ?? table.delimiter;
      const currentTabContent =
        tabsRef.current.find((tab) => samePath(tab.node.path, activeTabPathRef.current))?.content ??
        "";
      const preserveEol: "\r\n" | "\n" = currentTabContent.includes("\r\n")
        ? "\r\n"
        : currentTabContent.includes("\n")
          ? "\n"
          : "\r\n";
      const preserveTrailingNewline = currentTabContent.endsWith("\n");
      const serialized = serializeCsv(table, rows, header, effectiveDelimiter, {
        newline: preserveEol,
        trailingNewline: preserveTrailingNewline,
      });
      registerOptimisticCsvTable(
        serialized,
        {
          ...table,
          rows,
          delimiter: effectiveDelimiter,
        },
        {
          csvHasHeader: header,
          delimiterOverride: nextDelimiterOverride,
          locale: prefs.locale,
        },
      );
      setActiveContent(serialized, forceClearXlsxFormulas);
    },
    [csvDelimiterOverride, csvHasHeader, prefs.locale, setActiveContent],
  );

  const handleChangeActiveEncoding = useCallback(
    (nextEncoding: FileEncoding) => {
      updateActiveTab((tab) => ({ ...tab, encoding: nextEncoding }));
      showToolFeedback(
        t("已切换保存编码为 {encoding}（保存后生效）", {
          encoding: nextEncoding.toUpperCase(),
        }),
        "info",
      );
    },
    [showToolFeedback, t, updateActiveTab],
  );

  const handleAddCsvRow = () => {
    if (!csvTable) return;
    const blankRow = Object.fromEntries([
      ["__rowId", `row-${Date.now()}`],
      ...csvTable.keys.map((key) => [key, ""]),
    ]) as CsvGridRow;
    writeCsv(csvTable, [...csvTable.rows, blankRow]);
    showToolFeedback(t("已添加空白行"));
  };

  const handleDeleteCsvRows = () => {
    if (!csvTable) return;
    const api = csvGridRef.current?.api;
    const selected = api && !api.isDestroyed?.() ? (api.getSelectedRows?.() ?? []) : [];
    if (!selected.length) {
      showToolFeedback(t("请先选择要删除的行"), "warning");
      return;
    }
    const ids = new Set(selected.map((row) => row.__rowId));
    writeCsv(
      csvTable,
      csvTable.rows.filter((row) => !ids.has(row.__rowId)),
    );
    showToolFeedback(t("已删除 {count} 行", { count: selected.length }));
  };

  const handleFormatCsv = () => {
    const latestTab = tabsRef.current.find((tab) => samePath(tab.node.path, activeTabPath));
    if (!latestTab || latestTab.node.extension !== "csv") return;
    const effectiveHeader = latestTab.csvHasHeader ?? true;
    const effectiveDelimiterOverride = latestTab.csvDelimiterOverride;
    const freshTable = parseCsvTable(
      latestTab.content,
      effectiveHeader,
      prefs.locale,
      effectiveDelimiterOverride,
    );
    writeCsv(freshTable, freshTable.rows, effectiveHeader, undefined, effectiveDelimiterOverride);
    showToolFeedback(
      t("已规范化（{delimiter} 分隔）", {
        delimiter: freshTable.delimiter === "\t" ? "Tab" : freshTable.delimiter,
      }),
    );
  };

  const handleJsonAction = (action: JsonTransform) => {
    const runTransform = (fallbackSourceText: string, filePath?: string) => {
      void import("./lib/json").then(({ transformJson }) => {
        try {
          const liveSourceText = filePath
            ? (tabsRef.current.find((tab) => samePath(tab.node.path, filePath))?.content ??
                fallbackSourceText)
            : fallbackSourceText;
          const next = transformJson(liveSourceText, action, filePath);
          if (action === "validate") {
            showToolFeedback(t("JSON 格式有效"), "success");
            return;
          }
          if (filePath) {
            updateTabByPath(filePath, (tab) => ({ ...tab, content: next }));
          } else {
            setActiveContent(next);
          }
          const msgKey =
            action === "format"
              ? "已格式化"
              : action === "minify"
                ? "已压缩"
                : action === "escape"
                  ? "已转义"
                  : action === "sortKeys"
                    ? "已按 Key 递归排序"
                    : action === "smartUnescape"
                      ? "已智能去转义并格式化"
                      : action === "minifyEscape"
                        ? "已压缩并转义"
                        : action === "repair"
                          ? "已自动修复并格式化"
                          : "已去转义";
          showToolFeedback(t(msgKey), "success");
        } catch (reason) {
          setErrorMessage(t("JSON 操作失败：{reason}", { reason: String(reason) }));
        }
      });
    };

    const stripsComments =
      action === "format" ||
      action === "minify" ||
      action === "sortKeys" ||
      action === "minifyEscape";
    if (stripsComments) {
      const snapshotText = content;
      const snapshotPath = current?.path;
      void Promise.all([import("./lib/jsonFormats"), import("./lib/jsonShared")]).then(
        ([{ detectJsonDialect }, { hasJsoncCommentOutsideString }]) => {
          if (
            detectJsonDialect(snapshotPath, snapshotText) === "jsonc" &&
            hasJsoncCommentOutsideString(snapshotText)
          ) {
          openSafetyConfirm({
            title: t("移除 JSONC 注释确认"),
            message: t(
              "当前 JSONC 文档包含 // 或 /* */ 注释。执行此操作会将其转为标准 JSON 并移除全部注释，是否继续？",
            ),
            confirmLabel: t("继续执行"),
            onConfirm: () => {
              setSafetyConfirm(null);
              runTransform(snapshotText, snapshotPath);
            },
          });
          return;
        }
        runTransform(snapshotText, snapshotPath);
      });
      return;
    }

    runTransform(content, current?.path);
  };

  const handleSubmitEntry = async (name: string, kind: EntryKind, initialContent?: string) => {
    if (!root || !entryModal) return;
    try {
      if (entryModal.mode === "create") {
        const targetPath = joinEntryPath(entryModal.parentPath, name, kind);
        await createWorkspaceEntry(root, targetPath, kind === "folder");
        if (kind !== "folder" && initialContent) {
          try {
            await writeWorkspaceTextFile(root, targetPath, initialContent, "utf-8");
          } catch (writeErr) {
            setEntryModal(undefined);
            await rescan();
            throw writeErr;
          }
        }
        setEntryModal(undefined);
        await rescan();
        setExpanded(
          (prev) => new Set([...prev, ...expandedPathsForFile(targetPath), entryModal.parentPath]),
        );
        if (kind !== "folder") {
          const createdSubExt = supportedFileSubExtension(targetPath);
          if (createdSubExt) {
            setSelectedExtensions((prev) =>
              prev.has(createdSubExt) ? prev : new Set([...prev, createdSubExt]),
            );
          }
          void openFileInTab({
            name: baseName(targetPath),
            path: targetPath,
            is_dir: false,
            extension: kind,
          });
        }
      } else {
        const oldPath = entryModal.node.path;
        const isDir = entryModal.node.is_dir;
        const dirtyAffected = tabsRef.current.some(
          (tab) =>
            isSameOrDescendantPath(oldPath, tab.node.path, isDir) && isTabDirty(tab),
        );
        if (dirtyAffected) {
          setErrorMessage(t("请先保存或放弃当前文件的更改，再重命名。"));
          return;
        }
        const affectedPaths = tabsRef.current
          .filter((tab) => isSameOrDescendantPath(oldPath, tab.node.path, isDir))
          .map((tab) => tab.node.path);
        for (const p of affectedPaths) {
          const pKey = normalizePathKey(p);
          savingPathsRef.current.add(pKey);
          recentSelfSavesRef.current.set(pKey, Date.now());
        }
        let nextPath: string;
        try {
          nextPath = await renameWorkspaceEntry(root, oldPath, name);
          const nowTs = Date.now();
          for (const p of affectedPaths) {
            recentSelfSavesRef.current.set(normalizePathKey(p), nowTs);
            const moved = rewriteMovedPath(p, oldPath, nextPath, isDir);
            recentSelfSavesRef.current.set(normalizePathKey(moved), nowTs);
          }
        } finally {
          for (const p of affectedPaths) {
            savingPathsRef.current.delete(normalizePathKey(p));
          }
        }
        const rewriteNode = (node: FileNode): FileNode => {
          if (!isSameOrDescendantPath(oldPath, node.path, isDir)) return node;
          const updatedPath = rewriteMovedPath(node.path, oldPath, nextPath, isDir);
          const updatedName = baseName(updatedPath);
          const updatedExt = node.is_dir ? undefined : supportedFileKind(updatedPath);
          return { ...node, path: updatedPath, name: updatedName, extension: updatedExt };
        };

        const renamedTabs = tabsRef.current.map((tab) => {
          if (!isSameOrDescendantPath(oldPath, tab.node.path, isDir)) return tab;
          const nextNode = rewriteNode(tab.node);
          const wasXlsx = isXlsxPath(tab.node.path);
          const isNowXlsx = isXlsxPath(nextNode.path);
          const wasTsv = isTsvPath(tab.node.path);
          const isNowTsv = isTsvPath(nextNode.path);
          const xlsxTransition = !isNowXlsx
            ? {
                xlsxWorkbook: undefined,
                savedXlsxWorkbook: undefined,
                ...(wasXlsx || wasTsv !== isNowTsv
                  ? { csvDelimiterOverride: isNowTsv ? "\t" : undefined }
                  : {}),
              }
            : !wasXlsx
              ? {
                  xlsxWorkbook: {
                    sheets: [{ name: "Sheet1", csv: tab.content }],
                    activeSheet: "Sheet1",
                  },
                  savedXlsxWorkbook: {
                    sheets: [{ name: "Sheet1", csv: tab.savedContent }],
                    activeSheet: "Sheet1",
                  },
                  csvDelimiterOverride: ",",
                }
              : {};
          return {
            ...tab,
            node: nextNode,
            ...xlsxTransition,
            externalChange: undefined,
            dismissedExternalChange: undefined,
            missingOnDisk: undefined,
            diskDivergedFromClean: undefined,
          };
        });
        tabsRef.current = renamedTabs;
        setTabs(renamedTabs);
        if (isDir) {
          setExpanded((prev) => {
            const next = new Set<string>();
            for (const dir of prev) {
              next.add(
                isSameOrDescendantPath(oldPath, dir, true)
                  ? rewriteMovedPath(dir, oldPath, nextPath, true)
                  : dir,
              );
            }
            return next;
          });
        }
        if (activeTabPath && isSameOrDescendantPath(oldPath, activeTabPath, isDir)) {
          setActiveTabPath(rewriteMovedPath(activeTabPath, oldPath, nextPath, isDir));
        }
        setComparePair((prev) => {
          if (!prev) return prev;
          const nextLeft = rewriteMovedPath(prev[0], oldPath, nextPath, isDir);
          const nextRight = rewriteMovedPath(prev[1], oldPath, nextPath, isDir);
          return nextLeft === prev[0] && nextRight === prev[1]
            ? prev
            : [nextLeft, nextRight];
        });
        setFileHistory((items) => items.map(rewriteNode));
        closedTabsRef.current = closedTabsRef.current.map(rewriteNode);
        prefs.updateFavoritePaths((paths) =>
          paths.map((item) =>
            isSameOrDescendantPath(oldPath, item, isDir)
              ? rewriteMovedPath(item, oldPath, nextPath, isDir)
              : item,
          ),
        );
        prefs.updateRecentFilePaths((paths) =>
          paths.map((item) =>
            isSameOrDescendantPath(oldPath, item, isDir)
              ? rewriteMovedPath(item, oldPath, nextPath, isDir)
              : item,
          ),
        );
        void migrateLocalHistoryPaths(oldPath, nextPath, isDir);
        setEntryModal(undefined);
        if (!isDir) {
          const renamedSubExt = supportedFileSubExtension(nextPath);
          if (renamedSubExt) {
            setSelectedExtensions((prev) =>
              prev.has(renamedSubExt) ? prev : new Set([...prev, renamedSubExt]),
            );
          }
        }
        await rescan();
      }
    } catch (reason) {
      setErrorMessage(t("文件操作失败：{reason}", { reason: String(reason) }));
    }
  };

  const handleConfirmDelete = async () => {
    if (!root || !deleteTarget || deleteBusyRef.current) return;
    const targetPath = deleteTarget.path;
    const isDir = deleteTarget.is_dir;
    const affectedTabs = tabsRef.current.filter((tab) =>
      isSameOrDescendantPath(targetPath, tab.node.path, isDir),
    );
    if (affectedTabs.some((tab) => isTabDirty(tab))) {
      setErrorMessage(t("请先保存或放弃当前文件的更改，再删除。"));
      return;
    }
    deleteBusyRef.current = true;
    setDeleteBusy(true);
    try {
      await deleteWorkspaceEntry(root, targetPath);
      if (affectedTabs.length > 0) {
        removeTabsNow(
          affectedTabs.map((tab) => tab.node.path),
          false,
        );
      }
      closedTabsRef.current = closedTabsRef.current.filter(
        (item) => !isSameOrDescendantPath(targetPath, item.path, isDir),
      );
      setClosedTabsCount(closedTabsRef.current.length);
      {
        const prevHistory = fileHistoryRef.current;
        const prevIndex = fileHistoryIndexRef.current;
        let removedAtOrBefore = 0;
        const nextHistory = prevHistory.filter((item, idx) => {
          const removed = isSameOrDescendantPath(targetPath, item.path, isDir);
          if (removed && idx <= prevIndex) {
            removedAtOrBefore += 1;
          }
          return !removed;
        });
        const nextIndex =
          nextHistory.length === 0
            ? -1
            : Math.max(0, Math.min(nextHistory.length - 1, prevIndex - removedAtOrBefore));
        fileHistoryRef.current = nextHistory;
        fileHistoryIndexRef.current = nextIndex;
        setFileHistory(nextHistory);
        setFileHistoryIndex(nextIndex);
      }
      prefs.updateFavoritePaths((paths) =>
        paths.filter((item) => !isSameOrDescendantPath(targetPath, item, isDir)),
      );
      prefs.updateRecentFilePaths((paths) =>
        paths.filter((item) => !isSameOrDescendantPath(targetPath, item, isDir)),
      );
      void deleteLocalHistoryPaths(targetPath, isDir);
      setDeleteTarget(undefined);
      showToolFeedback(t("已移至回收站"), "success");
      await rescan();
    } catch (reason) {
      setErrorMessage(t("文件操作失败：{reason}", { reason: String(reason) }));
    } finally {
      deleteBusyRef.current = false;
      setDeleteBusy(false);
    }
  };

  const projectSearchSignature = `${root ?? ""}\0${projectSearchQuery}\0${projectCaseSensitive ? 1 : 0}\0${projectRegex ? 1 : 0}\0${[...projectSearchKinds].sort().join(",")}`;

  const runProjectSearch = useCallback(async () => {
    const seq = ++projectSearchSeqRef.current;
    const signature = projectSearchSignature;
    if (!projectSearchOpen || !root || !projectSearchQuery.trim()) {
      setProjectSearchMatches([]);
      setProjectSearchError(undefined);
      setProjectSearchedSignature(signature);
      return;
    }
    if (projectRegex) {
      const { error } = compileSearchRegex(projectSearchQuery, {
        caseSensitive: projectCaseSensitive,
        regex: true,
      });
      if (error) {
        setProjectSearchMatches([]);
        setProjectSearchError(error);
        setProjectSearchedSignature(signature);
        return;
      }
    }
    try {
      const matches = await searchWorkspace(root, projectSearchKinds, projectSearchQuery, {
        caseSensitive: projectCaseSensitive,
        regex: projectRegex,
      });
      if (seq !== projectSearchSeqRef.current || rootRef.current !== root) return;
      setProjectSearchError(undefined);
      setProjectSearchMatches(matches);
      setProjectSearchedSignature(signature);
    } catch (reason) {
      if (seq !== projectSearchSeqRef.current || rootRef.current !== root) return;
      setProjectSearchMatches([]);
      setProjectSearchError(String(reason));
      setProjectSearchedSignature(signature);
    }
  }, [
    projectCaseSensitive,
    projectRegex,
    projectSearchKinds,
    projectSearchOpen,
    projectSearchQuery,
    projectSearchSignature,
    root,
  ]);

  useEffect(() => {
    if (!projectSearchOpen) return;
    const timer = window.setTimeout(() => {
      void runProjectSearch();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [projectSearchOpen, runProjectSearch]);

  const toggleProjectKindFilter = useCallback((kind: FileKind | "all") => {
    setProjectSearchKinds((prev) => {
      if (kind === "all") return [...ALL_FILE_KINDS];
      if (prev.length === ALL_FILE_KINDS.length) return [kind];
      if (prev.includes(kind)) {
        const next = prev.filter((item) => item !== kind);
        return next.length > 0 ? next : [...ALL_FILE_KINDS];
      }
      return [...prev, kind];
    });
  }, []);

  const loadFilePreview = useCallback(async (path: string): Promise<string> => {
    const openTab = tabsRef.current.find((tab) => samePath(tab.node.path, path));
    if (openTab) return openTab.content;
    return readTextFile(path);
  }, []);

  const handleReplaceInFiles = useCallback(
    async (
      paths: string[],
      replacement: string,
    ): Promise<{ filesUpdated: number; totalReplacements: number }> => {
      if (!root || !projectSearchQuery.trim() || paths.length === 0) {
        return { filesUpdated: 0, totalReplacements: 0 };
      }
      const effectiveQuery = projectSearchQuery;
      let filesUpdated = 0;
      let totalReplacements = 0;
      const opts = { caseSensitive: projectCaseSensitive, regex: projectRegex };

      for (const filePath of paths) {
        if (rootRef.current !== root) break;
        if (isXlsxPath(filePath) || !isPathInsideWorkspace(root, filePath)) continue;
        const pathKey = normalizePathKey(filePath);
        try {
          const openTab = tabsRef.current.find((tab) => samePath(tab.node.path, filePath));
          const isDirtyOpen = Boolean(openTab && isTabDirty(openTab));
          let sourceText: string;
          let targetEncoding: FileEncoding = openTab?.encoding ?? "utf-8";
          if (openTab) {
            sourceText = openTab.content;
          } else if (hasNativeTauriInvoke() && !isVirtualSandboxPath(filePath)) {
            const decoded = await readTextFileWithEncoding(filePath);
            sourceText = decoded.content;
            targetEncoding = decoded.encoding;
          } else {
            sourceText = await readTextFile(filePath);
          }

          const replaced = replaceAllInText(sourceText, effectiveQuery, replacement, opts);
          if (replaced.error || replaced.count === 0) continue;

          if (openTab && isDirtyOpen) {
            // Do not silently commit unrelated unsaved edits in a dirty open tab to disk:
            // apply replacements in memory while keeping savedContent untouched so the user decides when to save.
            updateTabByPath(openTab.node.path, (tab) => ({
              ...tab,
              content: replaced.content,
              byteSize: estimateUtf8Bytes(replaced.content),
            }));
          } else {
            if (!isVirtualSandboxPath(filePath)) {
              void recordLocalSnapshot(filePath, sourceText, "save");
            }
            const saveRoot = isPathInsideWorkspace(root, filePath) ? root : parentDir(filePath);
            savingPathsRef.current.add(pathKey);
            recentSelfSavesRef.current.set(pathKey, Date.now());
            try {
              await writeWorkspaceTextFile(saveRoot, filePath, replaced.content, targetEncoding);
              recentSelfSavesRef.current.set(pathKey, Date.now());
            } finally {
              savingPathsRef.current.delete(pathKey);
            }
            if (openTab) {
              updateTabByPath(openTab.node.path, (tab) => ({
                ...tab,
                content: replaced.content,
                savedContent: replaced.content,
                savedEncoding: tab.encoding ?? targetEncoding,
                byteSize: estimateUtf8Bytes(replaced.content),
                externalChange: undefined,
                dismissedExternalChange: undefined,
                missingOnDisk: undefined,
                diskDivergedFromClean: undefined,
              }));
            }
          }
          filesUpdated += 1;
          totalReplacements += replaced.count;
        } catch {
          // Skip unreadable or read-only files cleanly
        }
      }

      if (filesUpdated > 0) {
        showToolFeedback(
          t("已在 {files} 个文件中替换 {count} 处", {
            files: filesUpdated,
            count: totalReplacements,
          }),
          "success",
        );
        void runProjectSearch();
      }
      return { filesUpdated, totalReplacements };
    },
    [
      projectCaseSensitive,
      projectRegex,
      projectSearchQuery,
      root,
      runProjectSearch,
      showToolFeedback,
      t,
      updateTabByPath,
    ],
  );

  // In-File Floating Find & Replace engine
  const isMarkdownPreviewOnly =
    current?.extension === "md" && (viewMode === "preview" || isComparingActive);
  const isNonMarkdownCompare = Boolean(isComparingActive && current?.extension !== "md");

  const fileFindResult = useMemo(() => {
    if (!findBarOpen || !current || findQuery.length === 0) {
      return { matches: [] as TextMatch[], error: undefined as string | undefined };
    }
    return findAllMatchesInText(
      content,
      findQuery,
      {
        caseSensitive: findCaseSensitive,
        regex: findRegex,
        wholeWord: findWholeWord,
      },
      2000,
      findInSelection && findSelectionRange ? findSelectionRange : undefined,
    );
  }, [
    content,
    current,
    findBarOpen,
    findCaseSensitive,
    findInSelection,
    findQuery,
    findRegex,
    findSelectionRange,
    findWholeWord,
  ]);

  const activeFileMatchCount = isNonMarkdownCompare
    ? 0
    : isMarkdownPreviewOnly
      ? (previewMatchCount ?? fileFindResult.matches.length)
      : fileFindResult.matches.length;

  const pendingFindResetIdxRef = useRef<number | null>(null);

  useEffect(() => {
    if (!current) {
      setFindBarOpen(false);
    }
    pendingFindResetIdxRef.current = 0;
    setFindActiveIndex(0);
    setFindFocusNonce((n) => n + 1);
    setPreviewMatchCount(null);
    setFindInSelection(false);
    setFindSelectionRange(null);
  }, [current?.path]);

  const isEditableSourceView = Boolean(
    current &&
      !isComparingActive &&
      ((current.extension === "md" && viewMode !== "preview") ||
        (current.extension === "json" && jsonViewMode === "code") ||
        (current.extension === "csv" && csvViewMode === "text") ||
        (current.extension === "text" && activeTab?.textViewMode !== "analyze")),
  );

  useEffect(() => {
    if (!findBarOpen) {
      findSelectionExpectedContentRef.current = null;
      setFindBarReplaceOpen(false);
      setFindInSelection(false);
      setFindSelectionRange(null);
    }
  }, [findBarOpen]);

  useEffect(() => {
    if (!findBarReplaceOpen) {
      findSelectionExpectedContentRef.current = null;
      setFindInSelection(false);
      setFindSelectionRange(null);
    }
  }, [findBarReplaceOpen]);

  useEffect(() => {
    if (!isEditableSourceView && findInSelection) {
      findSelectionExpectedContentRef.current = null;
      setFindInSelection(false);
      setFindSelectionRange(null);
    }
  }, [findInSelection, isEditableSourceView]);

  useEffect(() => {
    if (!findInSelection) {
      findSelectionExpectedContentRef.current = null;
      return;
    }
    if (
      findSelectionExpectedContentRef.current !== null &&
      content !== findSelectionExpectedContentRef.current
    ) {
      findSelectionExpectedContentRef.current = null;
      setFindInSelection(false);
      setFindSelectionRange(null);
    }
  }, [content, findInSelection]);

  useEffect(() => {
    if (!findBarOpen || !isMarkdownPreviewOnly) {
      setPreviewMatchCount(null);
    }
  }, [findBarOpen, isMarkdownPreviewOnly]);

  useEffect(() => {
    const override = findActiveIndexOverrideRef.current;
    findActiveIndexOverrideRef.current = null;
    if (
      override &&
      override.query === findQuery &&
      override.caseSensitive === findCaseSensitive &&
      override.regex === findRegex &&
      override.wholeWord === findWholeWord &&
      override.inSelection === findInSelection
    ) {
      pendingFindResetIdxRef.current = override.index;
      setFindActiveIndex(override.index);
      setFindFocusNonce((n) => n + 1);
      return;
    }
    pendingFindResetIdxRef.current = 0;
    setFindActiveIndex(0);
    setFindFocusNonce((n) => n + 1);
  }, [findQuery, findCaseSensitive, findRegex, findWholeWord, findInSelection]);

  // Convert raw CRLF match offsets to CodeMirror LF offsets in a single O(N) forward pass
  // instead of O(M * N) rescanning per match on every keystroke / Next-Prev step.
  const findMatchLfRanges = useMemo(() => {
    if (
      !findBarOpen ||
      findQuery.length === 0 ||
      Boolean(fileFindResult.error) ||
      fileFindResult.matches.length === 0
    ) {
      return [] as Array<{ from: number; to: number }>;
    }
    if (!content.includes("\r\n")) {
      return fileFindResult.matches.map((m) => ({ from: m.start, to: m.end }));
    }
    const ranges: Array<{ from: number; to: number }> = [];
    let scanPos = 0;
    let crCount = 0;
    const advanceTo = (target: number): number => {
      const clamped = Math.max(0, Math.min(target, content.length));
      while (scanPos < clamped) {
        if (content.charCodeAt(scanPos) === 13 && content.charCodeAt(scanPos + 1) === 10) {
          crCount += 1;
        }
        scanPos += 1;
      }
      return clamped - crCount;
    };
    for (const m of fileFindResult.matches) {
      const from = advanceTo(m.start);
      const to = advanceTo(m.end);
      ranges.push({ from, to });
    }
    return ranges;
  }, [content, fileFindResult.error, fileFindResult.matches, findBarOpen, findQuery]);

  // Persistent CodeMirror All-Match Highlight across Markdown, JSON, and Plain Text
  useEffect(() => {
    let cancelled = false;
    const applyHighlights = () => {
      const activeView =
        current?.extension === "md"
          ? markdownEditorRef.current?.view
          : current?.extension === "json" && jsonViewMode === "code"
            ? jsonEditorRef.current?.view
            : plainTextEditorRef.current?.view;

      const views = [
        markdownEditorRef.current?.view,
        jsonEditorRef.current?.view,
        plainTextEditorRef.current?.view,
      ].filter((v): v is NonNullable<typeof v> => Boolean(v));
      if (views.length === 0) return;

      const shouldClear = findMatchLfRanges.length === 0;
      const clampedActive = shouldClear
        ? -1
        : Math.max(0, Math.min(findActiveIndex, findMatchLfRanges.length - 1));

      void import("./lib/cmShared").then(({ dispatchSearchHighlights }) => {
        if (cancelled) return;
        for (const view of views) {
          if (!shouldClear && view === activeView) {
            dispatchSearchHighlights(view, findMatchLfRanges, clampedActive);
          } else {
            dispatchSearchHighlights(view, [], -1);
          }
        }
      });
    };

    applyHighlights();
    const rafId = requestAnimationFrame(applyHighlights);
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [
    activeTab?.textViewMode,
    csvViewMode,
    current?.extension,
    current?.path,
    findActiveIndex,
    findMatchLfRanges,
    isComparingActive,
    jsonViewMode,
    viewMode,
  ]);

  useEffect(() => {
    const effectiveIdx = pendingFindResetIdxRef.current ?? findActiveIndex;
    if (activeFileMatchCount === 0) {
      if (pendingFindResetIdxRef.current !== null) {
        pendingFindResetIdxRef.current = 0;
      }
      setFindActiveIndex(0);
    } else if (effectiveIdx >= activeFileMatchCount) {
      const clamped = activeFileMatchCount - 1;
      if (pendingFindResetIdxRef.current !== null) {
        pendingFindResetIdxRef.current = clamped;
        setFindFocusNonce((n) => n + 1);
      }
      setFindActiveIndex(clamped);
    }
  }, [activeFileMatchCount, findActiveIndex]);

  const focusMatchInEditor = useCallback(
    (
      match: TextMatch,
      moveFocusToEditor = false,
      scrollOnly = false,
      highlightCsvCell = true,
    ) => {
      if (!current) return;
      if (isComparingActive) {
        setCsvSearchCell(undefined);
        return;
      }
      if (current.extension === "csv" && csvViewMode === "table") {
        const { rowIndex, colIndex } = mapCsvOffsetToCell(
          content,
          match.start,
          csvHasHeader,
          csvTable?.delimiter,
        );
        const row = rowIndex >= 0 ? csvTable?.rows[rowIndex] : undefined;
        const directKey = colIndex >= 0 ? csvTable?.keys[colIndex] : undefined;
        let key = row && directKey ? directKey : undefined;
        if (row && !key) {
          const { regex: matcher } = compileSearchRegex(findQuery, {
            caseSensitive: findCaseSensitive,
            regex: findRegex,
            wholeWord: findWholeWord,
          });
          key = csvTable?.keys.find((col) => {
            const cell = row[col] ?? "";
            if (!matcher) return false;
            matcher.lastIndex = 0;
            return matcher.test(cell);
          });
        }
        if (row && key) {
          if (highlightCsvCell) {
            setCsvSearchCell({ rowId: row.__rowId, key });
          } else {
            setCsvSearchCell(undefined);
          }
          requestAnimationFrame(() => {
            const api = csvGridRef.current?.api;
            if (!api || api.isDestroyed?.()) return;
            const rowNode = api.getRowNode?.(row.__rowId);
            const displayedIdx =
              typeof api.getRowNode === "function"
                ? typeof rowNode?.rowIndex === "number"
                  ? rowNode.rowIndex
                  : -1
                : rowIndex;
            if (displayedIdx >= 0) {
              api.ensureIndexVisible?.(displayedIdx, "middle");
              api.ensureColumnVisible?.(key, "middle");
              if (moveFocusToEditor) api.setFocusedCell?.(displayedIdx, key);
            }
          });
        } else {
          setCsvSearchCell(undefined);
        }
        return;
      }

      const lfFrom = rawOffsetToLfOffset(content, match.start);
      const lfTo = rawOffsetToLfOffset(content, match.end);
      const selectCmView = (view: NonNullable<ReactCodeMirrorRef["view"]> | undefined) => {
        if (!view) return;
        const maxLen = view.state.doc.length;
        const safeFrom = Math.max(0, Math.min(lfFrom, maxLen));
        const safeTo = Math.max(safeFrom, Math.min(lfTo, maxLen));
        if (scrollOnly) {
          view.dispatch({
            effects: EditorView.scrollIntoView(safeFrom, { y: "center" }),
          });
          return;
        }
        view.dispatch({
          selection: { anchor: safeFrom, head: safeTo },
          scrollIntoView: true,
        });
        if (moveFocusToEditor) view.focus();
      };

      if (current.extension === "json") {
        if (jsonViewMode === "code") {
          requestAnimationFrame(() => selectCmView(jsonEditorRef.current?.view));
        }
        return;
      }

      if (current.extension === "md") {
        requestAnimationFrame(() => selectCmView(markdownEditorRef.current?.view));
        return;
      }

      const plainView = plainTextEditorRef.current?.view;
      if (plainView) {
        requestAnimationFrame(() => selectCmView(plainTextEditorRef.current?.view));
        return;
      }

      const editor = textareaRef.current;
      if (!editor) return;
      requestAnimationFrame(() => {
        if (!scrollOnly) {
          editor.setSelectionRange(lfFrom, lfTo);
        }
        const linePx = prefs.appearance.fontSize * prefs.appearance.lineHeight;
        const targetScrollTop = Math.max(
          0,
          (match.line - 1) * linePx - editor.clientHeight * 0.36,
        );
        editor.scrollTop = targetScrollTop;
        if (!scrollOnly && moveFocusToEditor) editor.focus();
      });
    },
    [
      content,
      csvHasHeader,
      csvTable,
      csvViewMode,
      current,
      findCaseSensitive,
      findQuery,
      findRegex,
      findWholeWord,
      isComparingActive,
      jsonViewMode,
      prefs.appearance.fontSize,
      prefs.appearance.lineHeight,
    ],
  );

  const latestFindFocusRef = useRef({
    matches: fileFindResult.matches,
    activeIndex: findActiveIndex,
    focusMatchInEditor,
  });
  latestFindFocusRef.current = {
    matches: fileFindResult.matches,
    activeIndex: findActiveIndex,
    focusMatchInEditor,
  };

  const hasCsvTable = Boolean(csvTable);

  // Focus/scroll editor ONLY on explicit Find bar interactions (open, query/option change,
  // Next/Prev navigation, Replace, view-mode / async table mount, tab switch) — never when typing.
  useEffect(() => {
    const { matches, activeIndex, focusMatchInEditor: focusFn } = latestFindFocusRef.current;
    if (
      pendingFindResetIdxRef.current !== null &&
      pendingFindResetIdxRef.current !== activeIndex
    ) {
      // Wait for the reset commit queued by the tab/query effect above so we never jump to a stale index.
      return;
    }
    pendingFindResetIdxRef.current = null;
    if (!findBarOpen || isMarkdownPreviewOnly || isComparingActive || matches.length === 0) {
      if (isComparingActive || (findBarOpen && matches.length === 0)) {
        setCsvSearchCell(undefined);
      }
      return;
    }
    const clampedIdx = Math.max(0, Math.min(activeIndex, matches.length - 1));
    const match = matches[clampedIdx];
    if (match) {
      focusFn(match, false, findInSelection);
    }
  }, [
    csvViewMode,
    current?.path,
    findBarOpen,
    findCaseSensitive,
    findFocusNonce,
    findInSelection,
    findQuery,
    findRegex,
    findWholeWord,
    hasCsvTable,
    isComparingActive,
    isMarkdownPreviewOnly,
    jsonViewMode,
    activeTab?.textViewMode,
    activeTab?.xlsxWorkbook?.activeSheet,
  ]);

  const navigateFileFind = useCallback(
    (delta: 1 | -1) => {
      if (activeFileMatchCount <= 0) return;
      pendingFindResetIdxRef.current = null;
      setFindActiveIndex((idx) => (idx + delta + activeFileMatchCount) % activeFileMatchCount);
      setFindFocusNonce((n) => n + 1);
    },
    [activeFileMatchCount],
  );

  const handleReplaceCurrent = useCallback(() => {
    if (isComparingActive || !current || fileFindResult.error) return;
    if (isMarkdownPreviewOnly) {
      updateActiveTab((tab) => ({ ...tab, viewMode: "split" }));
      return;
    }
    if (current.extension === "json" && jsonViewMode !== "code") {
      updateActiveTab((tab) => ({ ...tab, jsonViewMode: "code" }));
      return;
    }
    if (current.extension === "text" && activeTab?.textViewMode === "analyze") {
      updateActiveTab((tab) => ({ ...tab, textViewMode: "edit" }));
      return;
    }
    if (current.extension === "csv" && csvViewMode === "table") {
      flushActiveCsvEdit();
      updateActiveTab((tab) => ({ ...tab, csvViewMode: "text" }));
      return;
    }
    if (fileFindResult.matches.length === 0) return;
    const idx = Math.max(0, Math.min(findActiveIndex, fileFindResult.matches.length - 1));
    const target = fileFindResult.matches[idx];
    if (!target) return;
    const opts = {
      caseSensitive: findCaseSensitive,
      regex: findRegex,
      wholeWord: findWholeWord,
    };
    const nextContent = replaceSingleOccurrence(
      content,
      findQuery,
      target,
      replaceQuery,
      opts,
      findInSelection && findSelectionRange ? findSelectionRange.to : undefined,
    );
    if (nextContent !== content) {
      const delta = nextContent.length - content.length;
      const nextSelectionRange =
        findInSelection && findSelectionRange
          ? {
              from: findSelectionRange.from,
              to: Math.max(findSelectionRange.from, findSelectionRange.to + delta),
            }
          : null;
      if (nextSelectionRange) {
        findSelectionExpectedContentRef.current = nextContent;
        setFindSelectionRange(nextSelectionRange);
      }
      const searchAfterOffset = target.end + delta;
      const isZeroLength = target.start === target.end;
      const nextSearch = findAllMatchesInText(
        nextContent,
        findQuery,
        opts,
        2000,
        nextSelectionRange ?? undefined,
      );
      let nextIdx = nextSearch.matches.findIndex((m) =>
        isZeroLength ? m.start > searchAfterOffset : m.start >= searchAfterOffset,
      );
      if (nextIdx < 0) nextIdx = 0;
      pendingFindResetIdxRef.current = null;
      setFindActiveIndex(nextIdx);
      setActiveContent(nextContent);
      setFindFocusNonce((n) => n + 1);
      showToolFeedback(t("已替换 1 处"), "success");
    }
  }, [
    activeTab?.textViewMode,
    content,
    csvViewMode,
    current,
    fileFindResult.error,
    fileFindResult.matches,
    findActiveIndex,
    findCaseSensitive,
    findInSelection,
    findQuery,
    findRegex,
    findSelectionRange,
    findWholeWord,
    flushActiveCsvEdit,
    isComparingActive,
    isMarkdownPreviewOnly,
    jsonViewMode,
    replaceQuery,
    setActiveContent,
    showToolFeedback,
    t,
    updateActiveTab,
  ]);

  const handleReplaceAll = useCallback(() => {
    if (isComparingActive || !current || fileFindResult.error) return;
    if (isMarkdownPreviewOnly) {
      updateActiveTab((tab) => ({ ...tab, viewMode: "split" }));
      return;
    }
    if (current.extension === "json" && jsonViewMode !== "code") {
      updateActiveTab((tab) => ({ ...tab, jsonViewMode: "code" }));
      return;
    }
    if (current.extension === "text" && activeTab?.textViewMode === "analyze") {
      updateActiveTab((tab) => ({ ...tab, textViewMode: "edit" }));
      return;
    }
    if (current.extension === "csv" && csvViewMode === "table") {
      flushActiveCsvEdit();
      updateActiveTab((tab) => ({ ...tab, csvViewMode: "text" }));
      return;
    }
    const opts = { caseSensitive: findCaseSensitive, regex: findRegex, wholeWord: findWholeWord };
    const result =
      findInSelection && findSelectionRange
        ? replaceAllInRange(
            content,
            findSelectionRange.from,
            findSelectionRange.to,
            findQuery,
            replaceQuery,
            opts,
          )
        : replaceAllInText(content, findQuery, replaceQuery, opts);
    if (result.error || result.count === 0) return;
    findSelectionExpectedContentRef.current = null;
    setActiveContent(result.content);
    setFindActiveIndex(0);
    setFindInSelection(false);
    setFindSelectionRange(null);
    showToolFeedback(t("已替换 {count} 处", { count: result.count }), "success");
  }, [
    activeTab?.textViewMode,
    content,
    csvViewMode,
    current,
    fileFindResult.error,
    findCaseSensitive,
    findInSelection,
    findQuery,
    findRegex,
    findSelectionRange,
    findWholeWord,
    flushActiveCsvEdit,
    isComparingActive,
    isMarkdownPreviewOnly,
    jsonViewMode,
    replaceQuery,
    setActiveContent,
    showToolFeedback,
    t,
    updateActiveTab,
  ]);

  const handleSelectSearchMatch = (match: SearchMatch) => {
    let target: FileNode | undefined = match.path ? findNodeByPath(tree, match.path) : current;
    if (!target && match.path) {
      const openMatch = tabsRef.current.find((tab) => samePath(tab.node.path, match.path));
      if (openMatch) {
        target = openMatch.node;
      } else {
        const ext = supportedFileKind(match.path);
        if (ext && root && isPathInsideWorkspace(root, match.path)) {
          target = {
            name: baseName(match.path),
            path: match.path,
            is_dir: false,
            extension: ext,
          };
        }
      }
    }
    if (!target) {
      setErrorMessage(t("找不到该搜索结果对应的文件，请刷新工作区后重试。"));
      return;
    }
    setPendingSearchFocus({
      path: target.path,
      line: match.line,
      query: projectSearchQuery,
      caseSensitive: projectCaseSensitive,
      regex: projectRegex,
    });
    setProjectSearchOpen(false);
    if (!samePath(target.path, current?.path)) {
      setExpanded((prev) => new Set([...prev, ...expandedPathsForFile(target.path)]));
      void openFileInTab(target);
    }
  };

  useEffect(() => {
    if (!pendingSearchFocus || !samePath(current?.path, pendingSearchFocus.path)) return;
    const focusOpts = {
      caseSensitive: Boolean(pendingSearchFocus.caseSensitive),
      regex: Boolean(pendingSearchFocus.regex),
    };
    let effectiveLine = pendingSearchFocus.line;
    if (effectiveLine <= 0 && pendingSearchFocus.query.trim()) {
      const firstHit = findAllMatchesInText(content, pendingSearchFocus.query, focusOpts, 1).matches[0];
      effectiveLine = firstHit ? firstHit.line : 1;
    } else if (effectiveLine <= 0) {
      effectiveLine = 1;
    }
    const { start, end } = lineRange(content, effectiveLine);
    const lineText = content.slice(start, end).replace(/\r$/, "");
    const { regex: matcher } = compileSearchRegex(pendingSearchFocus.query, focusOpts);
    const hit = matcher ? matcher.exec(lineText) : null;
    const matchOffset = hit ? hit.index : 0;
    const matchLength = hit && hit[0].length > 0 ? hit[0].length : pendingSearchFocus.query.length;
    const from = start + Math.max(0, matchOffset);
    const to = Math.min(end, from + matchLength);
    const lfFrom = rawOffsetToLfOffset(content, from);
    const lfTo = rawOffsetToLfOffset(content, to);

    if (current?.extension === "csv" && csvViewMode === "table") {
      if (!csvTable) return;
      if (isComparingActive) {
        setComparePair(null);
      }
      const { rowIndex, colIndex } = mapCsvOffsetToCell(
        content,
        from,
        csvHasHeader,
        csvTable.delimiter,
      );
      const row = rowIndex >= 0 ? csvTable.rows[rowIndex] : undefined;
      const directKey = colIndex >= 0 ? csvTable.keys[colIndex] : undefined;
      let key = row && directKey ? directKey : undefined;
      if (row && !key) {
        key = csvTable.keys.find((col) => {
          const cell = row[col] ?? "";
          if (!matcher) return false;
          matcher.lastIndex = 0;
          return matcher.test(cell);
        });
      }
      if (row && key) {
        setCsvSearchCell({ rowId: row.__rowId, key });
        const targetRowId = row.__rowId;
        const targetKey = key;
        const attemptCsvFocus = (remainingFrames: number) => {
          requestAnimationFrame(() => {
            const api = csvGridRef.current?.api;
            if (!api || api.isDestroyed?.()) {
              if (remainingFrames > 0) {
                attemptCsvFocus(remainingFrames - 1);
              }
              return;
            }
            const hasGetRowNode = typeof api.getRowNode === "function";
            const rowNode = hasGetRowNode ? api.getRowNode(targetRowId) : undefined;
            if (hasGetRowNode && typeof rowNode?.rowIndex !== "number" && remainingFrames > 0) {
              attemptCsvFocus(remainingFrames - 1);
              return;
            }
            const displayedIdx = hasGetRowNode
              ? typeof rowNode?.rowIndex === "number"
                ? rowNode.rowIndex
                : -1
              : rowIndex;
            if (displayedIdx >= 0) {
              api.ensureIndexVisible?.(displayedIdx, "middle");
              api.ensureColumnVisible?.(targetKey, "middle");
              api.setFocusedCell?.(displayedIdx, targetKey);
            }
          });
        };
        attemptCsvFocus(12);
      } else {
        setCsvSearchCell(undefined);
        showToolFeedback(
          t(rowIndex < 0 ? "命中表头，已保留搜索结果" : "未能定位到对应单元格"),
        );
      }
    } else if (current?.extension === "md" && viewMode === "preview" && pendingSearchFocus.query.trim()) {
      // Keep the user in reading mode and highlight + scroll straight to the matching occurrence!
      setCsvSearchCell(undefined);
      if (isComparingActive) {
        setComparePair(null);
      }
      const { matches: allHits } = findAllMatchesInText(
        content,
        pendingSearchFocus.query,
        focusOpts,
      );
      const targetIdx = allHits.findIndex((item) => item.line >= effectiveLine);
      const nextIdx = targetIdx >= 0 ? targetIdx : 0;
      findActiveIndexOverrideRef.current = {
        query: pendingSearchFocus.query,
        caseSensitive: focusOpts.caseSensitive,
        regex: focusOpts.regex,
        wholeWord: false,
        inSelection: false,
        index: nextIdx,
      };
      pendingFindResetIdxRef.current = nextIdx;
      setFindQuery(pendingSearchFocus.query);
      setFindCaseSensitive(focusOpts.caseSensitive);
      setFindRegex(focusOpts.regex);
      setFindWholeWord(false);
      setFindInSelection(false);
      setFindSelectionRange(null);
      setFindBarReplaceOpen(false);
      setFindBarOpen(true);
      setFindActiveIndex(nextIdx);
      setFindFocusNonce((n) => n + 1);
    } else {
      setCsvSearchCell(undefined);
      if (isComparingActive) {
        setComparePair(null);
      }
      if (current?.extension === "md" && viewMode === "preview") {
        updateActiveTab((tab) => ({ ...tab, viewMode: "split" }));
      } else if (current?.extension === "json" && jsonViewMode !== "code") {
        updateActiveTab((tab) => ({ ...tab, jsonViewMode: "code" }));
      } else if (current?.extension === "text" && activeTab?.textViewMode === "analyze") {
        updateActiveTab((tab) => ({ ...tab, textViewMode: "edit" }));
      }
      const targetExt = current?.extension;
      const targetLine = effectiveLine;
      const attemptFocus = (remainingFrames: number) => {
        requestAnimationFrame(() => {
          const cmView =
            targetExt === "json"
              ? jsonEditorRef.current?.view
              : targetExt === "md"
                ? markdownEditorRef.current?.view
                : plainTextEditorRef.current?.view;
          if (cmView) {
            const maxLen = cmView.state.doc.length;
            const safeFrom = Math.max(0, Math.min(lfFrom, maxLen));
            const safeTo = Math.max(safeFrom, Math.min(lfTo, maxLen));
            cmView.dispatch({
              selection: { anchor: safeFrom, head: safeTo },
              scrollIntoView: true,
            });
            cmView.focus();
            return;
          }
          if (remainingFrames > 0) {
            attemptFocus(remainingFrames - 1);
            return;
          }
          const editor = textareaRef.current;
          editor?.focus();
          editor?.setSelectionRange(lfFrom, lfTo);
          if (editor) {
            const linePx = prefs.appearance.fontSize * prefs.appearance.lineHeight;
            editor.scrollTop = Math.max(
              0,
              (targetLine - 1) * linePx - editor.clientHeight * 0.36,
            );
          }
        });
      };
      attemptFocus(12);
    }
    setPendingSearchFocus(undefined);
  }, [
    content,
    csvHasHeader,
    csvTable,
    csvViewMode,
    current?.extension,
    current?.path,
    isComparingActive,
    jsonViewMode,
    pendingSearchFocus,
    prefs.appearance.fontSize,
    prefs.appearance.lineHeight,
    showToolFeedback,
    t,
    updateActiveTab,
    viewMode,
  ]);

  const handleStartSidebarResize = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    sidebarResizeCleanupRef.current?.();
    setDraggingSidebar(true);
    const startX = event.clientX;
    const startWidth = effectiveSidebarWidth;

    const onMove = (moveEvent: MouseEvent) => {
      const maxWidth = Math.max(200, window.innerWidth - 460);
      prefs.setSidebarWidth(Math.min(maxWidth, startWidth + (moveEvent.clientX - startX)));
    };
    const cleanup = () => {
      setDraggingSidebar(false);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", cleanup);
      window.removeEventListener("blur", cleanup);
      sidebarResizeCleanupRef.current = null;
    };
    sidebarResizeCleanupRef.current = cleanup;
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", cleanup);
    window.addEventListener("blur", cleanup);
  };

  const handleOpenMarkdownLinkFrom = (sourcePath: string, href: string) => {
    if (href.startsWith("folio-wikilink://")) {
      const scrollToHeadingInArticle = (headingQuery: string, targetPath?: string) => {
        // Dispatch to matching MarkdownPreviewArticle so chunked docs mount & jump without scrolling sibling compare panes
        window.dispatchEvent(
          new CustomEvent("folio:scroll-md-heading", {
            detail: { heading: headingQuery, filePath: targetPath },
          }),
        );
      };
      void import("./lib/markdownKnowledge").then(({ parseWikiLinkHref, resolveWikiLinkTarget }) => {
        const wiki = parseWikiLinkHref(href);
        if (!wiki) return;
        if (!wiki.target && wiki.heading) {
          scrollToHeadingInArticle(wiki.heading, sourcePath);
          return;
        }
        const matched = resolveWikiLinkTarget(wiki.target, tree, sourcePath);
        if (!matched) {
          showToolFeedback(t("未找到文档：[[{name}]]", { name: wiki.target }), "warning");
          return;
        }
        setExpanded((prev) => new Set([...prev, ...expandedPathsForFile(matched.path)]));
        void openFileInTab(matched).then(() => {
          if (wiki.heading) {
            window.setTimeout(() => scrollToHeadingInArticle(wiki.heading!, matched.path), 140);
          }
        });
      });
      return;
    }

    const targetPath = resolveWorkspaceLink(sourcePath, href, root);
    const existingNode = findNodeByPath(tree, targetPath);
    if (existingNode && !existingNode.is_dir) {
      setExpanded((prev) => new Set([...prev, ...expandedPathsForFile(existingNode.path)]));
      void openFileInTab(existingNode);
      return;
    }
    const ext = supportedFileKind(targetPath);
    if (!ext) return;
    setExpanded((prev) => new Set([...prev, ...expandedPathsForFile(targetPath)]));
    void openFileInTab({
      name: baseName(targetPath),
      path: targetPath,
      is_dir: false,
      extension: ext,
    });
  };

  const handleOpenMarkdownLink = (href: string) => {
    if (!current) return;
    handleOpenMarkdownLinkFrom(current.path, href);
  };

  const openProjectSearchModal = () => {
    dismissAllFloatingMenus();
    setFindBarOpen(false);
    setCsvSearchCell(undefined);
    setProjectSearchOpen(true);
  };

  const toggleLocale = () => {
    prefs.setLocale(nextLocale(prefs.locale));
  };

  const workspaceFavoriteNodes = useMemo(() => {
    if (!root || prefs.favoriteFiles.length === 0) return [];
    const result: FileNode[] = [];
    for (const favPath of prefs.favoriteFiles) {
      if (!isPathInsideWorkspace(root, favPath)) continue;
      const node = findNodeByPath(tree, favPath);
      if (node && !node.is_dir) {
        result.push(node);
      }
    }
    return result;
  }, [prefs.favoriteFiles, root, tree]);

  const isFavoritePath = useCallback(
    (path: string) => prefs.favoriteFiles.some((item) => samePath(item, path)),
    [prefs.favoriteFiles],
  );

  const handleToggleFavoritePath = useCallback(
    (path: string) => {
      const added = prefs.toggleFavoriteFile(path);
      showToolFeedback(t(added ? "已收藏文档" : "已取消收藏"), "info", "favorite");
    },
    [prefs, showToolFeedback, t],
  );

  const handleRevealPath = useCallback(
    async (path: string) => {
      if (isVirtualSandboxPath(path)) {
        showToolFeedback(
          t("示例沙盒仅在内存中运行，本地硬盘没有对应文件"),
          "info",
          "sandbox-reveal",
        );
        return;
      }
      try {
        await revealInExplorer(path);
      } catch (reason) {
        showToolFeedback(
          t("无法在资源管理器中打开：{reason}", { reason: String(reason) }),
          "warning",
        );
      }
    },
    [showToolFeedback, t],
  );

  const handleCopyFullPath = useCallback(
    async (path: string) => {
      try {
        await navigator.clipboard.writeText(path);
        showToolFeedback(t("已复制绝对路径"), "success", "copy-path");
      } catch {
        // Ignore clipboard errors.
      }
    },
    [showToolFeedback, t],
  );

  const handleCopyRelPath = useCallback(
    async (path: string) => {
      try {
        await navigator.clipboard.writeText(relativePath(root, path));
        showToolFeedback(t("已复制相对路径"), "success", "copy-path");
      } catch {
        // Ignore clipboard errors.
      }
    },
    [root, showToolFeedback, t],
  );

  const handleToggleAlwaysOnTop = useCallback(async () => {
    const next = !alwaysOnTop;
    try {
      await setDesktopAlwaysOnTop(next);
      setAlwaysOnTop(next);
      showToolFeedback(t(next ? "已开启窗口置顶" : "已取消窗口置顶"), "info", "pin");
    } catch (reason) {
      setErrorMessage(t("无法执行此操作") + `: ${String(reason)}`);
    }
  }, [alwaysOnTop, showToolFeedback, t]);

  const handleFormatPangu = useCallback(() => {
    if (!current || (current.extension !== "md" && current.extension !== "text")) return;
    if (isComparingActive) return;
    const result = formatPanguSpacing(content, current.extension === "md");
    if (!result.changed) {
      showToolFeedback(t("排版已很规整，无需调整"), "info", "pangu");
      return;
    }
    setActiveContent(result.text);
    showToolFeedback(t("已优化 {count} 处中英文间距", { count: result.changes }), "success", "pangu");
  }, [content, current, isComparingActive, setActiveContent, showToolFeedback, t]);

  const prepareFullMarkdownArticleForExport = useCallback(async (): Promise<{
    article: HTMLElement | null;
    restore: () => void;
  }> => {
    const liveArticle = document.querySelector<HTMLElement>(
      ".markdown-preview-scroll .markdown-article",
    );
    if (!liveArticle) return { article: null, restore: () => {} };
    const waitForMediaReady = async (articleEl: HTMLElement) => {
      const waitStart = Date.now();
      while (
        articleEl.querySelector(".md-image-loading, .md-mermaid-loading") &&
        Date.now() - waitStart < 4000
      ) {
        await new Promise((r) => window.setTimeout(r, 40));
      }
    };
    if (!liveArticle.classList.contains("is-chunked")) {
      await waitForMediaReady(liveArticle);
      return { article: liveArticle, restore: () => {} };
    }
    let registeredRestore: (() => void) | null = null;
    const prepared = await new Promise<{ article: HTMLElement; restore: () => void } | null>(
      (resolve) => {
        let settled = false;
        const finish = (val: { article: HTMLElement; restore: () => void } | null) => {
          if (settled) return;
          settled = true;
          resolve(val);
        };
        const ev = new CustomEvent("folio:prepare-md-export", {
          cancelable: true,
          detail: {
            resolve: finish,
            registerRestore: (fn: () => void) => {
              registeredRestore = fn;
            },
          },
        });
        window.dispatchEvent(ev);
        if (!ev.defaultPrevented) {
          finish({ article: liveArticle, restore: () => {} });
        } else {
          window.setTimeout(
            () =>
              finish({
                article: liveArticle,
                restore: () => {
                  registeredRestore?.();
                },
              }),
            2500,
          );
        }
      },
    );
    if (!prepared) return { article: liveArticle, restore: () => registeredRestore?.() };
    // Allow newly mounted local workspace images & lazy offscreen Mermaid SVGs to finish rendering before serializing
    await waitForMediaReady(prepared.article);
    return prepared;
  }, []);

  const handleExportPdf = useCallback(() => {
    if (!current || current.extension !== "md" || isComparingActive) return;
    const runPrint = async (waitForMount: boolean) => {
      if (waitForMount) {
        const mountStart = Date.now();
        while (
          !document.querySelector(".markdown-preview-scroll .markdown-article") &&
          Date.now() - mountStart < 1000
        ) {
          await new Promise((r) => window.setTimeout(r, 40));
        }
      }
      const { restore } = await prepareFullMarkdownArticleForExport();
      try {
        window.print();
      } finally {
        window.setTimeout(restore, 80);
      }
    };
    if (viewMode === "text") {
      updateActiveTab((tab) => ({ ...tab, viewMode: "preview" }));
      window.setTimeout(() => void runPrint(true), 60);
      return;
    }
    void runPrint(false);
  }, [current, isComparingActive, prepareFullMarkdownArticleForExport, updateActiveTab, viewMode]);

  const handleExportHtml = useCallback(async () => {
    if (!current || current.extension !== "md" || isComparingActive) return;
    const { article, restore } = await prepareFullMarkdownArticleForExport();
    if (!article) {
      showToolFeedback(t("请先切换到阅读或分栏模式再导出"), "warning");
      return;
    }
    try {
      const { cleanArticleForExport, buildStandaloneHtmlDocument } = await import("./lib/exportDoc");
      const { html } = cleanArticleForExport(article);
      restore();
      const baseTitle = current.name.replace(/\.md$/i, "");
      const doc = buildStandaloneHtmlDocument(baseTitle, html, prefs.resolvedTheme, prefs.locale);
      const savedPath = await saveExportedTextFile({
        title: t("导出独立 HTML…"),
        defaultPath: `${baseTitle}.html`,
        filterName: "HTML",
        extensions: ["html"],
        content: doc,
      });
      if (savedPath) {
        showToolFeedback(t("已导出 HTML：{name}", { name: baseName(savedPath) }), "success", "export");
      }
    } catch (reason) {
      restore();
      showToolFeedback(t("导出失败：{reason}", { reason: String(reason) }), "warning");
    }
  }, [
    current,
    isComparingActive,
    prefs.locale,
    prefs.resolvedTheme,
    prepareFullMarkdownArticleForExport,
    showToolFeedback,
    t,
  ]);

  const handlePasteMarkdownImage = useCallback(
    async ({ base64Data, ext }: { base64Data: string; ext: string }): Promise<string | null> => {
      if (!current || current.extension !== "md") return null;
      if (isVirtualSandboxPath(root) || isVirtualSandboxPath(current.path)) {
        showToolFeedback(
          t("示例沙盒仅在内存中运行，本地硬盘没有对应文件"),
          "info",
          "sandbox-image",
        );
        return null;
      }
      const originPath = current.path;
      const originRoot = root;
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, "0");
      const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      const suffix = Math.random().toString(16).slice(2, 6);
      let finalBase64 = base64Data;
      let finalExt = ext;
      let savedBytes = 0;
      if (prefs.textTypes.markdownCompressImages) {
        const result = await compressBase64ImageToWebp(base64Data, ext);
        finalBase64 = result.base64Data;
        finalExt = result.ext;
        savedBytes = result.savedBytes;
      }
      // Abort before writing an orphan image file if the user switched workspace or closed/switched away from the source tab
      if (
        rootRef.current !== originRoot ||
        !activeTabPathRef.current ||
        !samePath(activeTabPathRef.current, originPath)
      ) {
        return null;
      }
      const fileName = `image-${stamp}-${suffix}.${finalExt}`;
      const docDir = parentDir(originPath);
      const targetRoot = originRoot && isPathInsideWorkspace(originRoot, originPath) ? originRoot : docDir;
      if (!targetRoot) return null;
      const separator = targetRoot.includes("\\") ? "\\" : "/";
      const imgSubdir = sanitizeImageSubdir(prefs.textTypes.markdownImageDir);
      const assetsDir = `${docDir.replace(/[\\/]+$/, "")}${separator}${imgSubdir.replace(/\//g, separator)}`;
      try {
        await saveWorkspaceImage(targetRoot, assetsDir, fileName, finalBase64);
        const relSrc = `./${imgSubdir}/${fileName}`;
        if (savedBytes > 0) {
          showToolFeedback(
            t("已压缩并保存图片至 {path}（节省 {kb} KB）", {
              path: relSrc,
              kb: Math.max(1, Math.round(savedBytes / 1024)),
            }),
            "success",
            "paste-image",
          );
        } else {
          showToolFeedback(t("已保存图片至 {path}", { path: relSrc }), "success", "paste-image");
        }
        return relSrc;
      } catch (reason) {
        showToolFeedback(
          t("保存粘贴图片失败：{reason}", { reason: String(reason) }),
          "warning",
        );
        return null;
      }
    },
    [
      current,
      prefs.textTypes.markdownCompressImages,
      prefs.textTypes.markdownImageDir,
      root,
      showToolFeedback,
      t,
    ],
  );

  const handleCopyRichText = useCallback(
    async (preset: "tech" | "wechat" | "feishu" = "tech") => {
      if (!current || current.extension !== "md" || isComparingActive) return;
      const { article, restore } = await prepareFullMarkdownArticleForExport();
      if (!article) {
        showToolFeedback(t("请先切换到阅读或分栏模式再导出"), "warning");
        return;
      }
      try {
        const { copyArticleAsRichText } = await import("./lib/exportDoc");
        await copyArticleAsRichText(article, preset);
        showToolFeedback(
          t("已复制为富文本，可直接粘贴到飞书/微信/文档"),
          "success",
          "export-copy",
        );
      } catch (reason) {
        showToolFeedback(t("复制富文本失败：{reason}", { reason: String(reason) }), "warning");
      } finally {
        restore();
      }
    },
    [current, isComparingActive, prepareFullMarkdownArticleForExport, showToolFeedback, t],
  );

  const handleInsertOrUpdateMdToc = useCallback(() => {
    if (!current || current.extension !== "md" || isComparingActive) return;
    void import("./lib/markdownKnowledge").then(({ insertOrUpdateMarkdownToc }) => {
      const res = insertOrUpdateMarkdownToc(content);
      if (res.headingCount === 0) {
        showToolFeedback(t("当前文档暂无可用标题"), "warning");
        return;
      }
      setActiveContent(res.text);
      showToolFeedback(t("已插入/更新目录（{count} 项标题）", { count: res.headingCount }), "success");
    });
  }, [content, current, isComparingActive, setActiveContent, showToolFeedback, t]);

  const handleSyncExternalFile = useCallback(
    async (path: string, nextContent: string) => {
      const currentRoot = rootRef.current;
      if (!currentRoot) return;
      const openTab = tabsRef.current.find((tab) => samePath(tab.node.path, path));
      let targetEncoding: FileEncoding = openTab?.encoding ?? "utf-8";
      let previousContent: string | undefined = openTab?.content;
      if (!openTab && !isVirtualSandboxPath(path)) {
        try {
          if (hasNativeTauriInvoke()) {
            const decoded = await readTextFileWithEncoding(path);
            targetEncoding = decoded.encoding;
            previousContent = decoded.content;
          } else {
            previousContent = await readTextFile(path);
          }
        } catch {
          // fallback to utf-8 without pre-edit snapshot
        }
      }
      const saveRoot = isPathInsideWorkspace(currentRoot, path) ? currentRoot : parentDir(path);
      const key = normalizePathKey(path);
      if (!isVirtualSandboxPath(path) && !isXlsxPath(path)) {
        const snapshotContent = previousContent ?? nextContent;
        void recordLocalSnapshot(path, snapshotContent, "save");
      }
      savingPathsRef.current.add(key);
      recentSelfSavesRef.current.set(key, Date.now());
      try {
        await writeWorkspaceTextFile(saveRoot, path, nextContent, targetEncoding);
        recentSelfSavesRef.current.set(key, Date.now());
      } finally {
        savingPathsRef.current.delete(key);
      }
      updateTabByPath(path, (tab) => ({
        ...tab,
        content: nextContent,
        savedContent: nextContent,
        savedEncoding: tab.encoding ?? targetEncoding,
        byteSize: estimateUtf8Bytes(nextContent),
        externalChange: undefined,
        dismissedExternalChange: undefined,
        missingOnDisk: undefined,
        diskDivergedFromClean: undefined,
      }));
      setWorkspaceChangeTick((v) => v + 1);
    },
    [updateTabByPath],
  );

  const handleOpenFileAtLine = useCallback(
    (path: string, line: number, query = "") => {
      let targetNode =
        findNodeByPath(tree, path) ??
        tabsRef.current.find((tab) => samePath(tab.node.path, path))?.node;
      if (!targetNode) {
        const ext = supportedFileKind(path);
        if (ext && rootRef.current && isPathInsideWorkspace(rootRef.current, path)) {
          targetNode = {
            name: baseName(path),
            path,
            is_dir: false,
            extension: ext,
          };
        }
      }
      if (!targetNode || targetNode.is_dir) return;
      setPendingSearchFocus({ path: targetNode.path, line, query });
      void openFileInTab(targetNode);
    },
    [openFileInTab, tree],
  );

  const handleExportJsonToCsv = useCallback(async () => {
    if (!current || current.extension !== "json") return;
    try {
      const { jsonToCsv } = await import("./lib/json");
      const { csv, rowCount } = jsonToCsv(content, current.path);
      const baseTitle = current.name.replace(/\.(?:json|jsonc|jsonl|ndjson)$/i, "");
      const savedPath = await saveExportedTextFile({
        title: t("导出 CSV"),
        defaultPath: `${baseTitle}.csv`,
        filterName: "CSV",
        extensions: ["csv"],
        content: csv,
      });
      if (savedPath) {
        showToolFeedback(
          t("已导出 CSV：{name}（{rows} 行）", {
            name: baseName(savedPath),
            rows: rowCount,
          }),
          "success",
          "export-csv",
        );
      }
    } catch (reason) {
      showToolFeedback(t("导出失败：{reason}", { reason: String(reason) }), "warning");
    }
  }, [content, current, showToolFeedback, t]);

  const handleExportFilteredCsv = useCallback(
    async (visibleRows: CsvGridRow[], encoding?: FileEncoding) => {
      if (!current || current.extension !== "csv" || !csvTable) return;
      try {
        const serialized = serializeCsv(csvTable, visibleRows, csvHasHeader);
        const baseTitle = current.name.replace(/\.csv$/i, "");
        const savedPath = await saveExportedTextFile({
          title: t("导出 CSV"),
          defaultPath: `${baseTitle}-export.csv`,
          filterName: "CSV",
          extensions: ["csv"],
          content: serialized,
          encoding,
        });
        if (savedPath) {
          showToolFeedback(
            t("已导出 CSV：{name}（{rows} 行）", {
              name: baseName(savedPath),
              rows: visibleRows.length,
            }),
            "success",
            "export-csv",
          );
        }
      } catch (reason) {
        showToolFeedback(t("导出失败：{reason}", { reason: String(reason) }), "warning");
      }
    },
    [csvHasHeader, csvTable, current, showToolFeedback, t],
  );

  const executePaletteCommand = useCallback(
    (command: PaletteCommand) => {
      dismissAllFloatingMenus();
      setRecentCommandIds((prev) =>
        [command.id, ...prev.filter((id) => id !== command.id)].slice(0, 20),
      );
      command.run();
    },
    [dismissAllFloatingMenus],
  );

  const paletteCommands = useMemo<PaletteCommand[]>(() => {
    const catFile = t("文件与标签页");
    const catSearch = t("搜索与替换");
    const catView = t("阅读与视图");
    const catMd = t("Markdown");
    const catJson = t("JSON");
    const catCsv = t("表格");
    const catText = t("纯文本");
    const catAppearance = t("外观");
    const catApp = t("应用");
    const cmds: PaletteCommand[] = [];

    if (root) {
      cmds.push(
        {
          id: "file.quickOpen",
          title: t("快速切换文件"),
          category: catSearch,
          shortcut: "Ctrl+P",
          keywords: ["quick open", "file", "switch", "open"],
          run: () => {
            dismissAllFloatingMenus();
            setQuickOpenVisible(true);
          },
        },
        {
          id: "file.newEntry",
          title: t("新建文件或文件夹"),
          category: catFile,
          keywords: ["new", "create", "file", "folder"],
          run: () => setEntryModal({ mode: "create", parentPath: root }),
        },
        {
          id: "search.project",
          title: t("搜索当前项目"),
          category: catSearch,
          shortcut: prefs.shortcuts.projectFind || undefined,
          keywords: ["project search", "grep", "find in files"],
          run: () => openProjectSearchModal(),
        },
      );
    }

    cmds.push(
      {
        id: "workspace.openFolder",
        title: t("打开文件夹…"),
        category: catFile,
        keywords: ["open folder", "workspace", "directory"],
        run: () => void chooseFolder(false),
      },
      {
        id: "workspace.openFile",
        title: t("打开文件…"),
        category: catFile,
        keywords: ["open file"],
        run: () => void chooseSingleFile(),
      },
      {
        id: "workspace.openFolderNewWindow",
        title: t("在新窗口中打开文件夹…"),
        category: catFile,
        keywords: ["new window", "folder"],
        run: () => void chooseFolder(true),
      },
    );

    if (root && current) {
      cmds.push(
        {
          id: "file.save",
          title: t("保存当前文档"),
          category: catFile,
          shortcut: "Ctrl+S",
          keywords: ["save"],
          run: () => void saveCurrent(),
        },
        {
          id: "file.closeTab",
          title: t("关闭当前标签页"),
          category: catFile,
          shortcut: "Ctrl+W",
          keywords: ["close tab"],
          run: () => requestCloseTab(current.path),
        },
        {
          id: "search.inFile",
          title: t("搜索当前文件"),
          category: catSearch,
          shortcut: prefs.shortcuts.find || undefined,
          keywords: ["find", "search"],
          run: () => {
            if (current.extension === "text" && activeTab?.textViewMode === "analyze" && !isComparingActive) {
              updateActiveTab((tab) => ({ ...tab, textViewMode: "edit" }));
            }
            setFindBarReplaceOpen(false);
            setFindBarOpen(true);
            setFindBarOpenSignal((n) => n + 1);
          },
        },
        {
          id: "search.replace",
          title: t("查找与替换"),
          category: catSearch,
          shortcut: "Ctrl+H",
          keywords: ["replace", "find and replace"],
          run: () => {
            if (current.extension === "md" && viewMode === "preview" && !isComparingActive) {
              updateActiveTab((tab) => ({ ...tab, viewMode: "split" }));
            } else if (current.extension === "json" && jsonViewMode !== "code" && !isComparingActive) {
              updateActiveTab((tab) => ({ ...tab, jsonViewMode: "code" }));
            } else if (current.extension === "text" && activeTab?.textViewMode === "analyze" && !isComparingActive) {
              updateActiveTab((tab) => ({ ...tab, textViewMode: "edit" }));
            } else if (current.extension === "csv" && csvViewMode === "table" && !isComparingActive) {
              flushActiveCsvEdit();
              updateActiveTab((tab) => ({ ...tab, csvViewMode: "text" }));
            }
            setFindBarOpen(true);
            setFindBarReplaceOpen(true);
            setFindBarOpenSignal((n) => n + 1);
          },
        },
        {
          id: "nav.goToLine",
          title: t("跳转到指定行"),
          category: catSearch,
          shortcut: "Ctrl+G",
          keywords: ["goto", "line", "jump"],
          disabled: isComparingActive,
          run: () => setGoToLineOpen(true),
        },
        {
          id: "file.toggleCompare",
          title: isComparingActive ? t("退出分页对比") : t("开启分页对比"),
          category: catFile,
          shortcut: "Ctrl+\\",
          keywords: ["compare", "diff", "split"],
          disabled: !isComparingActive && tabs.length < 2,
          run: () => handleToggleCompareShortcut(),
        },
      );

      if (isComparingActive) {
        cmds.push({
          id: "file.swapCompare",
          title: t("交换对比左右窗格"),
          category: catFile,
          keywords: ["swap", "compare", "diff"],
          run: handleSwapComparePanes,
        });
      }

      if (!isXlsxPath(current.path) && !isVirtualSandboxPath(current.path)) {
        cmds.push({
          id: "file.localHistory",
          title: t("本地历史快照"),
          category: catFile,
          keywords: ["history", "snapshot", "restore", "backup"],
          run: () => setLocalHistoryOpen(true),
        });
      }

      cmds.push(
        {
          id: "file.toggleFavorite",
          title: isFavoritePath(current.path) ? t("取消收藏当前文件") : t("收藏当前文件"),
          category: catFile,
          keywords: ["favorite", "star", "pin"],
          run: () => handleToggleFavoritePath(current.path),
        },
        {
          id: "file.revealInExplorer",
          title: t("在文件管理器中显示"),
          category: catFile,
          keywords: ["reveal", "explorer", "finder", "show in folder"],
          run: () => void handleRevealPath(current.path),
        },
        {
          id: "file.copyFullPath",
          title: t("复制完整路径"),
          category: catFile,
          keywords: ["copy path", "full path"],
          run: () => void handleCopyFullPath(current.path),
        },
        {
          id: "file.copyRelPath",
          title: t("复制相对路径"),
          category: catFile,
          keywords: ["copy relative path"],
          run: () => void handleCopyRelPath(current.path),
        },
      );
    }

    if (root && closedTabsCount > 0) {
      cmds.push({
        id: "file.reopenClosed",
        title: t("恢复已关闭标签页"),
        category: catFile,
        shortcut: "Ctrl+Shift+T",
        keywords: ["reopen", "undo close tab"],
        run: () => void reopenLastClosedTab(),
      });
    }

    if (root) {
      cmds.push(
        {
          id: "view.toggleSidebar",
          title: sidebarVisible ? t("收起侧边栏") : t("展开侧边栏"),
          category: catView,
          shortcut: "Ctrl+B",
          keywords: ["sidebar", "explorer", "tree"],
          run: () => setSidebarVisible((prev) => !prev),
        },
        {
          id: "view.toggleZen",
          title: zenMode ? t("退出专注模式") : t("进入专注模式"),
          category: catView,
          shortcut: "F11",
          keywords: ["zen", "focus", "fullscreen"],
          badge: zenMode ? t("已开启") : undefined,
          run: () => toggleZenMode(),
        },
        {
          id: "view.toggleWordWrap",
          title: t("切换自动换行"),
          category: catView,
          shortcut: "Alt+Z",
          keywords: ["word wrap", "wrap"],
          badge: prefs.textTypes.editorWordWrap !== false ? t("已开启") : undefined,
          run: () =>
            prefs.setTextTypes((prev) => ({
              ...prev,
              editorWordWrap: prev.editorWordWrap === false,
            })),
        },
        {
          id: "view.toggleWhitespace",
          title: t("显示不可见空白字符"),
          category: catView,
          keywords: ["whitespace", "invisible", "tabs", "spaces"],
          badge: prefs.textTypes.editorShowWhitespace ? t("已开启") : undefined,
          run: () =>
            prefs.setTextTypes((prev) => ({
              ...prev,
              editorShowWhitespace: !prev.editorShowWhitespace,
            })),
        },
        {
          id: "view.zoomIn",
          title: t("放大正文"),
          category: catView,
          shortcut: "Ctrl+=",
          keywords: ["zoom in", "larger"],
          run: () => {
            const next = clampContentZoom(prefs.contentZoom + CONTENT_ZOOM_STEP);
            prefs.setContentZoom(next);
            showToolFeedback(t("正文缩放 {zoom}%", { zoom: next }), "info", "zoom");
          },
        },
        {
          id: "view.zoomOut",
          title: t("缩小正文"),
          category: catView,
          shortcut: "Ctrl+-",
          keywords: ["zoom out", "smaller"],
          run: () => {
            const next = clampContentZoom(prefs.contentZoom - CONTENT_ZOOM_STEP);
            prefs.setContentZoom(next);
            showToolFeedback(t("正文缩放 {zoom}%", { zoom: next }), "info", "zoom");
          },
        },
        {
          id: "view.zoomReset",
          title: t("恢复默认缩放"),
          category: catView,
          shortcut: "Ctrl+0",
          keywords: ["reset zoom", "100%"],
          run: () => {
            prefs.setContentZoom(DEFAULT_CONTENT_ZOOM);
            showToolFeedback(t("正文缩放 {zoom}%", { zoom: DEFAULT_CONTENT_ZOOM }), "info", "zoom");
          },
        },
        {
          id: "view.alwaysOnTop",
          title: alwaysOnTop ? t("取消窗口置顶") : t("窗口置顶"),
          category: catView,
          keywords: ["always on top", "pin window"],
          badge: alwaysOnTop ? t("已开启") : undefined,
          run: () => void handleToggleAlwaysOnTop(),
        },
        {
          id: "workspace.returnWelcome",
          title: t("返回欢迎页"),
          category: catFile,
          keywords: ["welcome", "home"],
          run: () => requestReturnWelcome(),
        },
      );
    }

    if (root && current && !isComparingActive) {
      if (current.extension === "md") {
        cmds.push(
          {
            id: "md.modePreview",
            title: t("Markdown：仅阅读预览"),
            category: catMd,
            keywords: ["markdown", "preview", "read"],
            badge: viewMode === "preview" ? t("当前") : undefined,
            run: () => updateActiveTab((tab) => ({ ...tab, viewMode: "preview" })),
          },
          {
            id: "md.modeSplit",
            title: t("Markdown：双栏对照"),
            category: catMd,
            keywords: ["markdown", "split", "dual"],
            badge: viewMode === "split" ? t("当前") : undefined,
            run: () => updateActiveTab((tab) => ({ ...tab, viewMode: "split" })),
          },
          {
            id: "md.modeSource",
            title: t("Markdown：纯源码编辑"),
            category: catMd,
            keywords: ["markdown", "source", "raw"],
            badge: viewMode === "text" ? t("当前") : undefined,
            run: () => updateActiveTab((tab) => ({ ...tab, viewMode: "text" })),
          },
          {
            id: "md.toggleOutline",
            title: outlineOpen ? t("隐藏文档大纲") : t("显示文档大纲"),
            category: catMd,
            keywords: ["outline", "toc", "headings"],
            disabled: viewMode === "text",
            run: () => setOutlineOpen((open) => !open),
          },
          {
            id: "md.pangu",
            title: t("中英文排版空格优化"),
            category: catMd,
            keywords: ["pangu", "spacing", "cjk", "format"],
            run: handleFormatPangu,
          },
          {
            id: "md.toc",
            title: t("插入或更新文档目录 (TOC)"),
            category: catMd,
            keywords: ["toc", "table of contents", "insert"],
            run: handleInsertOrUpdateMdToc,
          },
          {
            id: "md.health",
            title: t("文档健康与断链检查"),
            category: catMd,
            keywords: ["health", "lint", "broken links", "orphan images"],
            run: () => setMdHealthOpen(true),
          },
          {
            id: "md.exportHtml",
            title: t("导出为 HTML 文件"),
            category: catMd,
            keywords: ["export html"],
            run: () => void handleExportHtml(),
          },
          {
            id: "md.exportPdf",
            title: t("打印 / 导出 PDF"),
            category: catMd,
            keywords: ["export pdf", "print"],
            run: handleExportPdf,
          },
          {
            id: "md.copyWechat",
            title: t("复制富文本（微信公众号）"),
            category: catMd,
            keywords: ["wechat", "rich text", "copy"],
            run: () => void handleCopyRichText("wechat"),
          },
          {
            id: "md.copyFeishu",
            title: t("复制富文本（飞书文档）"),
            category: catMd,
            keywords: ["feishu", "lark", "rich text", "copy"],
            run: () => void handleCopyRichText("feishu"),
          },
        );
      } else if (current.extension === "json") {
        cmds.push(
          {
            id: "json.modeTree",
            title: t("JSON：树形浏览"),
            category: catJson,
            keywords: ["json", "tree"],
            badge: jsonViewMode === "tree" ? t("当前") : undefined,
            run: () => updateActiveTab((tab) => ({ ...tab, jsonViewMode: "tree" })),
          },
          {
            id: "json.modeTable",
            title: t("JSON：表格视图"),
            category: catJson,
            keywords: ["json", "table"],
            badge: jsonViewMode === "table" ? t("当前") : undefined,
            run: () => updateActiveTab((tab) => ({ ...tab, jsonViewMode: "table" })),
          },
          {
            id: "json.modeCode",
            title: t("JSON：源码编辑"),
            category: catJson,
            keywords: ["json", "code", "source"],
            badge: jsonViewMode === "code" ? t("当前") : undefined,
            run: () => updateActiveTab((tab) => ({ ...tab, jsonViewMode: "code" })),
          },
          {
            id: "json.exportCsv",
            title: t("导出 JSON 为 CSV"),
            category: catJson,
            keywords: ["export csv", "json to csv"],
            run: () => void handleExportJsonToCsv(),
          },
        );
      } else if (current.extension === "csv") {
        cmds.push(
          {
            id: "csv.modeTable",
            title: t("表格：数据网格模式"),
            category: catCsv,
            keywords: ["csv", "excel", "table", "grid"],
            badge: csvViewMode === "table" ? t("当前") : undefined,
            run: () => updateActiveTab((tab) => ({ ...tab, csvViewMode: "table" })),
          },
          {
            id: "csv.modeText",
            title: t("表格：源码模式"),
            category: catCsv,
            keywords: ["csv", "text", "raw", "source"],
            badge: csvViewMode === "text" ? t("当前") : undefined,
            run: () => {
              flushActiveCsvEdit();
              updateActiveTab((tab) => ({ ...tab, csvViewMode: "text" }));
            },
          },
        );
      } else if (current.extension === "text") {
        cmds.push(
          {
            id: "text.modeEdit",
            title: t("纯文本：源码编辑模式"),
            category: catText,
            keywords: ["text", "edit", "source"],
            badge: (activeTab?.textViewMode ?? "edit") === "edit" ? t("当前") : undefined,
            run: () => updateActiveTab((tab) => ({ ...tab, textViewMode: "edit" })),
          },
          {
            id: "text.modeAnalyze",
            title: t("纯文本：分析阅读模式"),
            category: catText,
            keywords: ["text", "analyze", "log", "kv", "config"],
            badge: activeTab?.textViewMode === "analyze" ? t("当前") : undefined,
            run: () => updateActiveTab((tab) => ({ ...tab, textViewMode: "analyze" })),
          },
        );
      }
    }

    cmds.push(
      {
        id: "theme.light",
        title: t("切换主题：纯净白"),
        category: catAppearance,
        keywords: ["theme", "light", "white"],
        badge: prefs.appearance.theme === "light" ? t("当前") : undefined,
        run: () => prefs.setTheme("light"),
      },
      {
        id: "theme.paper",
        title: t("切换主题：暖纸白"),
        category: catAppearance,
        keywords: ["theme", "paper", "warm", "sepia"],
        badge: prefs.appearance.theme === "paper" ? t("当前") : undefined,
        run: () => prefs.setTheme("paper"),
      },
      {
        id: "theme.dark",
        title: t("切换主题：深邃暗"),
        category: catAppearance,
        keywords: ["theme", "dark", "night"],
        badge: prefs.appearance.theme === "dark" ? t("当前") : undefined,
        run: () => prefs.setTheme("dark"),
      },
      {
        id: "theme.system",
        title: t("切换主题：跟随系统"),
        category: catAppearance,
        keywords: ["theme", "system", "auto"],
        badge: prefs.appearance.theme === "system" ? t("当前") : undefined,
        run: () => prefs.setTheme("system"),
      },
      {
        id: "app.locale",
        title: t("切换界面语言"),
        category: catAppearance,
        keywords: ["language", "locale", "i18n", "chinese", "english", "japanese", "korean"],
        run: () => toggleLocale(),
      },
      {
        id: "app.settings",
        title: t("打开偏好设置"),
        category: catApp,
        shortcut: "Ctrl+,",
        keywords: ["settings", "preferences", "config"],
        run: () => {
          dismissAllFloatingMenus();
          setSettingsInitialTab("appearance");
          setSettingsOpen(true);
        },
      },
      {
        id: "app.shortcuts",
        title: t("快捷键速查"),
        category: catApp,
        shortcut: "Ctrl+/",
        keywords: ["shortcuts", "keybindings", "hotkeys", "help"],
        run: () => {
          dismissAllFloatingMenus();
          setShortcutsOpen(true);
        },
      },
      {
        id: "app.manual",
        title: t("查看操作手册"),
        category: catApp,
        keywords: ["manual", "docs", "documentation", "guide"],
        run: () => openUserManual(),
      },
      {
        id: "app.whatsNew",
        title: t("查看更新日志"),
        category: catApp,
        keywords: ["changelog", "whats new", "release notes"],
        run: () =>
          setWhatsNewNotice(
            buildReleaseNotice(APP_VERSION, { isPostUpdate: false, locale: prefs.locale }),
          ),
      },
      {
        id: "app.checkUpdates",
        title: t("检查更新"),
        category: catApp,
        keywords: ["update", "upgrade"],
        run: () => {
          dismissAllFloatingMenus();
          setSettingsInitialTab("general");
          setSettingsOpen(true);
          void updater.checkForUpdates();
        },
      },
    );

    return cmds;
  }, [
    activeTab?.textViewMode,
    alwaysOnTop,
    chooseFolder,
    chooseSingleFile,
    closedTabsCount,
    csvViewMode,
    current,
    dismissAllFloatingMenus,
    flushActiveCsvEdit,
    handleCopyFullPath,
    handleCopyRelPath,
    handleCopyRichText,
    handleExportHtml,
    handleExportJsonToCsv,
    handleExportPdf,
    handleFormatPangu,
    handleInsertOrUpdateMdToc,
    handleRevealPath,
    handleSwapComparePanes,
    handleToggleAlwaysOnTop,
    handleToggleCompareShortcut,
    handleToggleFavoritePath,
    isComparingActive,
    isFavoritePath,
    jsonViewMode,
    openProjectSearchModal,
    openUserManual,
    outlineOpen,
    prefs,
    reopenLastClosedTab,
    requestCloseTab,
    requestReturnWelcome,
    root,
    saveCurrent,
    showToolFeedback,
    sidebarVisible,
    t,
    tabs.length,
    toggleLocale,
    toggleZenMode,
    updateActiveTab,
    updater,
    viewMode,
    zenMode,
  ]);

  const zoomScale = prefs.contentZoom / 100;
  const scaledEditorFontSize = Math.round(prefs.appearance.fontSize * zoomScale * 10) / 10;

  const shellStyle = {
    "--editor-font": prefs.appearance.fontFamily,
    "--editor-font-size": `${scaledEditorFontSize}px`,
    "--editor-line-height": String(prefs.appearance.lineHeight),
    "--content-zoom": String(zoomScale),
  } as CSSProperties;

  const pendingDirtyCount = useMemo(() => {
    if (!pendingAction) return 0;
    if (pendingAction.type === "close-tab") return 1;
    if (pendingAction.type === "close-tabs") {
      const targetSet = new Set(pendingAction.paths);
      return dirtyTabs.filter((tab) => targetSet.has(tab.node.path)).length;
    }
    return dirtyTabs.length;
  }, [dirtyTabs, pendingAction]);

  const pendingIsMultiDirty = pendingDirtyCount > 1;

  return (
    <div
      className={`app-shell ${zenMode && root ? "is-zen-mode" : ""}`}
      data-theme={prefs.resolvedTheme}
      data-page-width={prefs.appearance.pageWidth}
      style={shellStyle}
    >
      {!root ? (
        <WelcomeView
          recentFolders={prefs.recentFolders}
          recentFiles={prefs.recentFiles}
          themePreference={prefs.appearance.theme}
          menuOpen={menuOpen}
          maximized={maximized}
          availableUpdateVersion={
            updater.status === "available" ? updater.version : undefined
          }
          onOpenUpdateSettings={() => {
            dismissAllFloatingMenus();
            setSettingsInitialTab("general");
            setSettingsOpen(true);
          }}
          onToggleMenu={handleToggleMenu}
          onChooseFolder={() => void chooseFolder(false)}
          onChooseFile={() => void chooseSingleFile()}
          onOpenRecent={(folder) => void requestSwitchWorkspace(folder)}
          onOpenRecentNewWindow={(folder) => void openWorkspaceInNewWindow(folder)}
          onRemoveRecent={prefs.removeRecentFolder}
          onClearRecent={prefs.clearRecentFolders}
          onOpenRecentFile={(filePath) => void openStandaloneFile(filePath)}
          onRemoveRecentFile={prefs.removeRecentFile}
          onClearRecentFiles={prefs.clearRecentFiles}
          onOpenSample={handleOpenSample}
          onSelectTheme={prefs.setTheme}
          onOpenSettings={() => {
            dismissAllFloatingMenus();
            setSettingsOpen(true);
          }}
          onCloseWindow={requestCloseWindow}
          t={t}
        />
      ) : (
        <div className="workspace-shell">
          <div
            ref={(el) => {
              if (el && "inert" in el) {
                (el as HTMLDivElement & { inert: boolean }).inert = !sidebarVisible;
              }
            }}
            className={`sidebar-drawer ${sidebarVisible ? "is-open" : "is-collapsed"} ${draggingSidebar ? "is-resizing" : ""}`}
            style={{ width: sidebarVisible ? effectiveSidebarWidth : 0 }}
            aria-hidden={!sidebarVisible}
          >
            <Sidebar
              workspaceName={isSandboxWorkspace ? t("示例沙盒") : baseName(root)}
              width={effectiveSidebarWidth}
              visible={sidebarVisible && !zenMode}
              nodes={sidebarTree}
              favoriteNodes={workspaceFavoriteNodes}
              expanded={expanded}
              activePath={current?.path}
              contextNodePath={contextMenu?.node.path}
              kinds={kinds}
              selectedExtensions={selectedExtensions}
              canGoBack={fileHistoryIndex > 0}
              canGoForward={fileHistoryIndex < fileHistory.length - 1}
              menuOpen={menuOpen}
              findShortcut={prefs.shortcuts.projectFind}
              themePreference={prefs.appearance.theme}
              locale={prefs.locale}
              onToggleMenu={handleToggleMenu}
              onCollapseSidebar={() => setSidebarVisible(false)}
              onOpenSearch={openProjectSearchModal}
              onHistory={(direction) => {
                const nextIdx = fileHistoryIndex + direction;
                const target = fileHistory[nextIdx];
                if (target) void openFileInTab(target, false, nextIdx);
              }}
              onToggleKind={(kind) =>
                setSelectedExtensions((prev) => {
                  const next = new Set(prev);
                  const subExts = FILE_KIND_EXTENSIONS[kind];
                  const allChecked = subExts.every((ext) => next.has(ext));
                  for (const ext of subExts) {
                    if (allChecked) next.delete(ext);
                    else next.add(ext);
                  }
                  return next;
                })
              }
              onToggleExtension={(ext) =>
                setSelectedExtensions((prev) => {
                  const next = new Set(prev);
                  if (next.has(ext)) next.delete(ext);
                  else next.add(ext);
                  return next;
                })
              }
              onResetFilters={() => setSelectedExtensions(new Set(ALL_FILE_SUB_EXTENSIONS))}
              onLocateActive={() => {
                if (current) {
                  const subExt = supportedFileSubExtension(current.path);
                  if (subExt && !selectedExtensions.has(subExt)) {
                    setSelectedExtensions((prev) => new Set([...prev, subExt]));
                    showToolFeedback(
                      t("已自动取消过滤 .{ext} 并定位当前文件", { ext: subExt }),
                      "info",
                      "locate-filter",
                    );
                  }
                  setExpanded(
                    (prev) => new Set([...prev, ...expandedPathsForFile(current.path)]),
                  );
                  window.requestAnimationFrame(() => {
                    const activeRow = document.querySelector<HTMLElement>(
                      ".sidebar-tree-scroll .tree-item.is-active",
                    );
                    activeRow?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
                  });
                }
              }}
              onNewEntry={() => setEntryModal({ mode: "create", parentPath: root })}
              onToggleDir={(path) =>
                setExpanded((prev) => {
                  const next = new Set(prev);
                  if (next.has(path)) next.delete(path);
                  else next.add(path);
                  return next;
                })
              }
              onOpenFile={(node) => void openFileInTab(node)}
              onToggleFavorite={(node) => handleToggleFavoritePath(node.path)}
              onOpenContextMenu={(node, x, y) => {
                dismissAllFloatingMenus();
                setContextMenu({ node, x, y });
              }}
              onRenameNode={(node) => setEntryModal({ mode: "rename", node })}
              onDeleteNode={(node) => setDeleteTarget(node)}
              onSelectTheme={prefs.setTheme}
              onToggleLocale={toggleLocale}
              onOpenSettings={() => {
                dismissAllFloatingMenus();
                setSettingsOpen(true);
              }}
              t={t}
            />
          </div>
          {sidebarVisible && (
            <div
              className={`resize-handle ${draggingSidebar ? "is-dragging" : ""}`}
              role="separator"
              aria-orientation="vertical"
              onMouseDown={handleStartSidebarResize}
              onDoubleClick={() => prefs.setSidebarWidth(DEFAULT_SIDEBAR_WIDTH)}
            />
          )}

          <div className={`canvas-frame ${!sidebarVisible ? "is-full" : ""}`}>
            <main className="canvas-sheet">
              <EditorHeader
                workspaceRoot={root}
                currentPath={current?.path}
                fileKind={current?.extension}
                sidebarVisible={sidebarVisible}
                menuOpen={menuOpen}
                maximized={maximized}
                viewMode={viewMode}
                compareMode={isComparingActive}
                outlineOpen={outlineOpen}
                jsonViewMode={jsonViewMode}
                csvViewMode={csvViewMode}
                textViewMode={activeTab?.textViewMode ?? "edit"}
                isDirty={isDirty}
                saveState={saveState}
                pageWidth={prefs.appearance.pageWidth}
                contentZoom={prefs.contentZoom}
                alwaysOnTop={alwaysOnTop}
                zenMode={zenMode}
                availableUpdateVersion={
                  updater.status === "available" ? updater.version : undefined
                }
                onOpenUpdateSettings={() => {
                  dismissAllFloatingMenus();
                  setSettingsInitialTab("general");
                  setSettingsOpen(true);
                }}
                onChangePageWidth={prefs.setPageWidth}
                onChangeZoom={(next) => prefs.setContentZoom(clampContentZoom(next))}
                onZoomIn={() => {
                  const next = clampContentZoom(prefs.contentZoom + CONTENT_ZOOM_STEP);
                  prefs.setContentZoom(next);
                }}
                onZoomOut={() => {
                  const next = clampContentZoom(prefs.contentZoom - CONTENT_ZOOM_STEP);
                  prefs.setContentZoom(next);
                }}
                onResetZoom={() => prefs.setContentZoom(DEFAULT_CONTENT_ZOOM)}
                onToggleAlwaysOnTop={() => void handleToggleAlwaysOnTop()}
                onToggleZenMode={() => toggleZenMode()}
                onFormatPangu={handleFormatPangu}
                onExportPdf={handleExportPdf}
                onExportHtml={() => void handleExportHtml()}
                onCopyRichText={(preset) => void handleCopyRichText(preset)}
                onOpenShortcuts={() => setShortcutsOpen(true)}
                onOpenManual={openUserManual}
                onOpenLocalHistory={
                  current && !isXlsxPath(current.path) && !isVirtualSandboxPath(current.path)
                    ? () => setLocalHistoryOpen(true)
                    : undefined
                }
                onInsertMdToc={current?.extension === "md" ? handleInsertOrUpdateMdToc : undefined}
                onOpenMdHealth={current?.extension === "md" ? () => setMdHealthOpen(true) : undefined}
                onExpandSidebar={() => setSidebarVisible(true)}
                onToggleMenu={handleToggleMenu}
                onOpenSearch={openProjectSearchModal}
                onOpenSettings={() => {
                  dismissAllFloatingMenus();
                  setSettingsOpen(true);
                }}
                onSave={() => void saveCurrent()}
                onMarkdownMode={(mode) => {
                  if (isComparingActive && mode !== "preview") return;
                  updateActiveTab((tab) => ({ ...tab, viewMode: mode }));
                }}
                onExitCompare={() => setComparePair(null)}
                onToggleOutline={() => setOutlineOpen((open) => !open)}
                onJsonViewMode={(mode) => {
                  if (isComparingActive && mode !== "tree") return;
                  updateActiveTab((tab) => ({ ...tab, jsonViewMode: mode }));
                }}
                onCsvViewMode={(mode) => {
                  if (isComparingActive && mode !== "table") return;
                  if (mode !== csvViewMode) {
                    flushActiveCsvEdit();
                  }
                  updateActiveTab((tab) => ({ ...tab, csvViewMode: mode }));
                }}
                onTextViewMode={(mode) => {
                  if (isComparingActive && mode !== "edit") return;
                  updateActiveTab((tab) => ({ ...tab, textViewMode: mode }));
                }}
                onCloseWindow={requestCloseWindow}
                t={t}
              />

              <TabBar
                tabs={tabs}
                activePath={activeTabPath}
                comparePair={compareTabs ? comparePair : null}
                onSelectTab={(path) => {
                  if (activeTabPath && !samePath(path, activeTabPath)) {
                    flushActiveCsvEdit();
                  }
                  setActiveTabPath(path);
                  setCsvSearchCell(undefined);
                }}
                onCloseTab={requestCloseTab}
                onReorderTabs={handleReorderTabs}
                onMergeCompareTabs={handleMergeCompareTabs}
                onSwapComparePanes={handleSwapComparePanes}
                onDetachCompareTab={handleDetachCompareTab}
                onExitCompare={() => setComparePair(null)}
                onTogglePinTab={handleTogglePinTab}
                onOpenTabMenu={(path, x, y) => {
                  dismissAllFloatingMenus();
                  setTabMenu({ path, x, y });
                }}
                t={t}
              />

              {isSandboxWorkspace && !zenMode && (
                <div className="sandbox-banner" role="status">
                  <div className="sandbox-banner-copy">
                    <span className="sandbox-banner-icon" aria-hidden="true">
                      <Sparkles size={13} strokeWidth={2} />
                    </span>
                    <span>{t("示例沙盒 · 仅内存运行，可放心编辑体验")}</span>
                  </div>
                  <div className="sandbox-banner-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={handleResetSandbox}
                    >
                      <RotateCcw size={12.5} strokeWidth={2} />
                      <span>{t("重置示例")}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => void chooseFolder(false)}
                    >
                      <FolderOpen size={12.5} strokeWidth={2} />
                      <span>{t("打开本地文件夹")}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={requestReturnWelcome}
                    >
                      <Home size={12.5} strokeWidth={2} />
                      <span>{t("返回开始页")}</span>
                    </button>
                  </div>
                </div>
              )}

              {activeTab?.externalChange && (
                <ExternalChangeBanner
                  change={activeTab.externalChange}
                  onReload={() => {
                    const change = activeTab.externalChange;
                    if (!change || change.kind !== "modified") return;
                    if (isXlsxPath(activeTab.node.path)) {
                      void (async () => {
                        try {
                          const base64 = await readBinaryFileBase64(activeTab.node.path);
                          const { parseXlsxBase64 } = await import("./lib/excelWorkbook");
                          const parsedWb = parseXlsxBase64(base64);
                          const prevSheet = activeTab.xlsxWorkbook?.activeSheet;
                          const targetSheet =
                            parsedWb.sheets.find((s) => s.name === prevSheet) ??
                            parsedWb.sheets[0] ?? { name: "Sheet1", csv: "" };
                          updateTabByPath(activeTab.node.path, (item) => ({
                            ...item,
                            content: targetSheet.csv,
                            savedContent: targetSheet.csv,
                            byteSize: Math.round((base64.length * 3) / 4),
                            xlsxWorkbook: {
                              sheets: parsedWb.sheets,
                              activeSheet: targetSheet.name,
                            },
                            savedXlsxWorkbook: {
                              sheets: parsedWb.sheets.map((s) => ({ ...s })),
                              activeSheet: targetSheet.name,
                            },
                            xlsxLossyWarning: Boolean(
                              parsedWb.hasFormulas || parsedWb.hasRichFeatures,
                            ),
                            xlsxLossyConfirmed: false,
                            externalChange: undefined,
                            dismissedExternalChange: undefined,
                            missingOnDisk: undefined,
                            diskDivergedFromClean: undefined,
                          }));
                          showToolFeedback(t("文件已在外部更新，已自动刷新"), "success", "hot-reload");
                        } catch (reason) {
                          setErrorMessage(t("无法打开文件：{reason}", { reason: String(reason) }));
                        }
                      })();
                      return;
                    }
                    if (!isVirtualSandboxPath(activeTab.node.path)) {
                      void recordLocalSnapshot(activeTab.node.path, activeTab.content, "before-reload");
                    }
                    updateTabByPath(activeTab.node.path, (item) => ({
                      ...item,
                      content: change.diskContent,
                      savedContent: change.diskContent,
                      ...(change.diskEncoding
                        ? { encoding: change.diskEncoding, savedEncoding: change.diskEncoding }
                        : {}),
                      byteSize: estimateUtf8Bytes(change.diskContent),
                      externalChange: undefined,
                      dismissedExternalChange: undefined,
                      missingOnDisk: undefined,
                      diskDivergedFromClean: undefined,
                    }));
                    showToolFeedback(t("文件已在外部更新，已自动刷新"), "success", "hot-reload");
                  }}
                  onDismiss={() => {
                    updateTabByPath(activeTab.node.path, (item) => ({
                      ...item,
                      missingOnDisk:
                        item.externalChange?.kind === "deleted" ? true : item.missingOnDisk,
                      dismissedExternalChange: item.externalChange ?? item.dismissedExternalChange,
                      externalChange: undefined,
                    }));
                  }}
                  onCloseTab={() => removeTabNow(activeTab.node.path, false)}
                  t={t}
                />
              )}

              {activeTab && (() => {
                const guard = evaluateLargeFileGuard(
                  activeTab.byteSize ?? estimateUtf8Bytes(activeTab.content),
                  activeTab.fastModeOverride,
                );
                if (guard.tier === "normal") return null;
                return (
                  <div className="large-file-banner" role="status">
                    <span className="large-file-banner-text">
                      {guard.fastModeActive
                        ? t("大文件保护模式已开启（{size}）：已自动精简重计算，保障流畅阅读与编辑", {
                            size: guard.formattedSize,
                          })
                        : t("当前文件较大（{size}），如感卡顿可切换至大文件极速模式", {
                            size: guard.formattedSize,
                          })}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() =>
                        updateActiveTab((tab) => ({
                          ...tab,
                          fastModeOverride: guard.fastModeActive ? true : false,
                        }))
                      }
                    >
                      {guard.fastModeActive ? t("启用完整功能") : t("切换极速模式")}
                    </button>
                  </div>
                );
              })()}

              <div className="editor-stage-wrap">
                {findBarOpen && current && (
                  <FindReplaceBar
                    query={findQuery}
                    replaceValue={replaceQuery}
                    showReplace={findBarReplaceOpen}
                    caseSensitive={findCaseSensitive}
                    regex={findRegex}
                    wholeWord={findWholeWord}
                    inSelection={findInSelection}
                    hasSelection={
                      findSelectionProbeTick >= 0 &&
                      Boolean(findSelectionRange || getCurrentEditorSelectionRange())
                    }
                    regexError={fileFindResult.error}
                    matchCount={activeFileMatchCount}
                    activeIndex={findActiveIndex}
                    canReplace={!isComparingActive}
                    unsupportedNotice={
                      isNonMarkdownCompare
                        ? t("分页对比模式下暂不支持当前格式的文档内搜索，退出对比后可查看匹配")
                        : undefined
                    }
                    openSignal={findBarOpenSignal}
                    onQueryChange={setFindQuery}
                    onReplaceChange={setReplaceQuery}
                    onToggleReplace={() => {
                      const next = !findBarReplaceOpen;
                      setFindBarReplaceOpen(next);
                      if (next && !isComparingActive) {
                        if (isMarkdownPreviewOnly) {
                          updateActiveTab((tab) => ({ ...tab, viewMode: "split" }));
                        } else if (current.extension === "json" && jsonViewMode !== "code") {
                          updateActiveTab((tab) => ({ ...tab, jsonViewMode: "code" }));
                        } else if (
                          current.extension === "text" &&
                          activeTab?.textViewMode === "analyze"
                        ) {
                          updateActiveTab((tab) => ({ ...tab, textViewMode: "edit" }));
                        } else if (current.extension === "csv" && csvViewMode === "table") {
                          flushActiveCsvEdit();
                          updateActiveTab((tab) => ({ ...tab, csvViewMode: "text" }));
                        }
                      }
                    }}
                    onToggleCaseSensitive={() => setFindCaseSensitive((v) => !v)}
                    onToggleRegex={() => setFindRegex((v) => !v)}
                    onToggleWholeWord={() => setFindWholeWord((v) => !v)}
                    onToggleInSelection={() => {
                      if (findInSelection) {
                        findSelectionExpectedContentRef.current = null;
                        setFindInSelection(false);
                        setFindSelectionRange(null);
                      } else {
                        const range = getCurrentEditorSelectionRange();
                        if (range) {
                          findSelectionExpectedContentRef.current = content;
                          setFindSelectionRange(range);
                          setFindInSelection(true);
                        }
                      }
                    }}
                    onPrev={() => navigateFileFind(-1)}
                    onNext={() => navigateFileFind(1)}
                    onReplaceCurrent={handleReplaceCurrent}
                    onReplaceAll={handleReplaceAll}
                    onSwitchToProjectSearch={() => {
                      if (findQuery.trim()) setProjectSearchQuery(findQuery);
                      setProjectCaseSensitive(findCaseSensitive);
                      setProjectRegex(findRegex);
                      setFindBarOpen(false);
                      setFindBarReplaceOpen(false);
                      setCsvSearchCell(undefined);
                      setProjectSearchOpen(true);
                    }}
                    onClose={() => {
                      setFindBarOpen(false);
                      setFindBarReplaceOpen(false);
                      setFindInSelection(false);
                      setFindSelectionRange(null);
                      setCsvSearchCell(undefined);
                      if (
                        !isMarkdownPreviewOnly &&
                        !isComparingActive &&
                        fileFindResult.matches.length > 0
                      ) {
                        const idx = Math.max(
                          0,
                          Math.min(findActiveIndex, fileFindResult.matches.length - 1),
                        );
                        const match = fileFindResult.matches[idx];
                        if (match) focusMatchInEditor(match, true, false, false);
                      }
                    }}
                    t={t}
                  />
                )}

                <div ref={editorViewportRef} className="editor-content-viewport">
                  {!current ? (
                    <EmptyEditorState
                      onNewEntry={() => setEntryModal({ mode: "create", parentPath: root })}
                      onOpenSearch={openProjectSearchModal}
                      t={t}
                    />
                  ) : isComparingActive && compareTabs ? (
                  <Suspense fallback={<div className="editor-empty"><p>{t("加载编辑器…")}</p></div>}>
                    <LazySplitCompareView
                      leftTab={compareTabs[0]}
                      rightTab={compareTabs[1]}
                      activePath={activeTabPath}
                      workspaceRoot={root}
                      locale={prefs.locale}
                      resolvedTheme={prefs.resolvedTheme}
                      searchHighlight={
                        findBarOpen && findQuery.length > 0 && !fileFindResult.error
                          ? {
                              query: findQuery,
                              caseSensitive: findCaseSensitive,
                              regex: findRegex,
                              wholeWord: findWholeWord,
                              activeIndex: findActiveIndex,
                              focusNonce: findFocusNonce,
                            }
                          : undefined
                      }
                      onPreviewMatchCount={setPreviewMatchCount}
                      onFocusPane={(path) => {
                        if (activeTabPath !== path) {
                          setActiveTabPath(path);
                          setCsvSearchCell(undefined);
                        }
                      }}
                      onOpenLink={handleOpenMarkdownLinkFrom}
                      onOpenImage={(src, alt) => setLightboxImage({ src, alt })}
                      onUpdateTabContent={(path, nextContent) =>
                        updateTabByPath(path, (tab) => ({ ...tab, content: nextContent }))
                      }
                      onSwapPanes={handleSwapComparePanes}
                      onExitCompare={() => setComparePair(null)}
                      onNotify={showToolFeedback}
                      t={t}
                    />
                  </Suspense>
                ) : current.extension === "md" ? (
                  <Suspense fallback={<div className="editor-empty"><p>{t("加载编辑器…")}</p></div>}>
                    <LazyMarkdownEditor
                      key={current.path}
                      value={content}
                      viewMode={viewMode}
                      resolvedTheme={prefs.resolvedTheme}
                      workspaceRoot={root}
                      workspaceTree={tree}
                      openTabs={tabs}
                      filePath={current.path}
                      onNotify={showToolFeedback}
                      outlineOpen={outlineOpen}
                      syncScroll={prefs.textTypes.markdownSyncScroll}
                      searchHighlight={
                        findBarOpen && findQuery.length > 0 && !fileFindResult.error
                          ? {
                              query: findQuery,
                              caseSensitive: findCaseSensitive,
                              regex: findRegex,
                              wholeWord: findWholeWord,
                              activeIndex: findActiveIndex,
                              focusNonce: findFocusNonce,
                            }
                          : undefined
                      }
                      onPreviewMatchCount={isMarkdownPreviewOnly ? setPreviewMatchCount : undefined}
                      onCloseOutline={() => setOutlineOpen(false)}
                      onChange={setActiveContent}
                      onOpenLink={handleOpenMarkdownLink}
                      onOpenBacklink={(targetPath, line) => {
                        void handleOpenFileAtLine(targetPath, line);
                      }}
                      onRequestSplitMode={() =>
                        updateActiveTab((tab) => ({ ...tab, viewMode: "split" }))
                      }
                      onOpenImage={(src, alt) => setLightboxImage({ src, alt })}
                      onPasteImage={handlePasteMarkdownImage}
                      editorRef={markdownEditorRef}
                      defaultWordWrap={prefs.textTypes.editorWordWrap !== false}
                      onChangeWordWrap={(next) =>
                        prefs.setTextTypes((prev) => ({ ...prev, editorWordWrap: next }))
                      }
                      showWhitespace={Boolean(prefs.textTypes.editorShowWhitespace)}
                      tabSize={prefs.textTypes.editorTabSize ?? 2}
                      fastMode={activeLargeFileGuard.fastModeActive}
                      onCursorChange={handleCursorChange}
                      t={t}
                    />
                  </Suspense>
                ) : current.extension === "json" ? (
                  jsonViewMode === "table" ? (
                    <Suspense fallback={<div className="editor-empty"><p>{t("加载编辑器…")}</p></div>}>
                      <LazyJsonTableView
                        key={current.path}
                        value={content}
                        filePath={current.path}
                        resolvedTheme={prefs.resolvedTheme}
                        fontFamily={prefs.appearance.fontFamily}
                        fontSize={Math.round(scaledEditorFontSize)}
                        onChange={setActiveContent}
                        onSwitchToCode={() =>
                          updateActiveTab((tab) => ({ ...tab, jsonViewMode: "code" }))
                        }
                        onExportCsv={() => void handleExportJsonToCsv()}
                        onNotify={showToolFeedback}
                        externalSearchQuery={findBarOpen ? findQuery : undefined}
                        t={t}
                      />
                    </Suspense>
                  ) : jsonViewMode === "tree" ? (
                    <Suspense fallback={<div className="editor-empty"><p>{t("加载编辑器…")}</p></div>}>
                      <LazyJsonTreeView
                        key={current.path}
                        value={content}
                        filePath={current.path}
                        onChange={setActiveContent}
                        onSwitchToCode={() =>
                          updateActiveTab((tab) => ({ ...tab, jsonViewMode: "code" }))
                        }
                        onExportCsv={() => void handleExportJsonToCsv()}
                        onNotify={showToolFeedback}
                        workspaceRoot={root}
                        workspaceTree={tree}
                        openTabs={tabs}
                        workspaceChangeTick={workspaceChangeTick}
                        onSyncExternalFile={handleSyncExternalFile}
                        onOpenFileAtLine={handleOpenFileAtLine}
                        externalSearchQuery={findBarOpen ? findQuery : undefined}
                        t={t}
                      />
                    </Suspense>
                  ) : (
                    <Suspense fallback={<div className="editor-empty"><p>{t("加载编辑器…")}</p></div>}>
                      <LazyJsonEditor
                        key={current.path}
                        value={content}
                        fileName={current.name}
                        filePath={current.path}
                        workspaceRoot={root}
                        workspaceTree={tree}
                        workspaceChangeTick={workspaceChangeTick}
                        fastMode={activeLargeFileGuard.fastModeActive}
                        allowRemoteSchema={Boolean(prefs.textTypes.allowRemoteSchema)}
                        resolvedTheme={prefs.resolvedTheme}
                        onChange={(value) => {
                          setActiveContent(value);
                        }}
                        onAction={handleJsonAction}
                        onExportCsv={() => void handleExportJsonToCsv()}
                        onNotify={(msg) => showToolFeedback(msg, "success")}
                        wordWrap={Boolean(prefs.textTypes.editorWordWrap)}
                        showWhitespace={Boolean(prefs.textTypes.editorShowWhitespace)}
                        tabSize={prefs.textTypes.editorTabSize ?? 2}
                        onCursorChange={handleCursorChange}
                        editorRef={jsonEditorRef}
                        t={t}
                      />
                    </Suspense>
                  )
                ) : current.extension === "csv" && csvViewMode === "table" && csvTable ? (
                  <Suspense fallback={<div className="editor-empty"><p>{t("加载编辑器…")}</p></div>}>
                    <LazyCsvEditor
                      key={current.path}
                      table={csvTable}
                      fileName={current.name}
                      filePath={current.path}
                      fileEncoding={activeTab?.encoding ?? "utf-8"}
                      delimiterOverride={csvDelimiterOverride}
                      fastMode={activeLargeFileGuard.fastModeActive}
                      locale={prefs.locale}
                      xlsxSheets={activeTab?.xlsxWorkbook?.sheets.map((s) => s.name)}
                      xlsxWorkbookSheets={
                        activeTab?.xlsxWorkbook ? mergeActiveXlsxSheets(activeTab) : undefined
                      }
                      activeXlsxSheet={activeTab?.xlsxWorkbook?.activeSheet}
                      onSelectXlsxSheet={(nextSheetName) => {
                        setCsvSearchCell(undefined);
                        if (findBarOpen) {
                          pendingFindResetIdxRef.current = 0;
                          setFindActiveIndex(0);
                          setFindFocusNonce((n) => n + 1);
                        }
                        updateActiveTab((tab) => {
                          if (!tab.xlsxWorkbook || tab.xlsxWorkbook.activeSheet === nextSheetName) {
                            return tab;
                          }
                          const updatedSheets = mergeActiveXlsxSheets(tab);
                          const targetSheet = updatedSheets.find((s) => s.name === nextSheetName);
                          if (!targetSheet) return tab;
                          const savedSheetCsv =
                            tab.savedXlsxWorkbook?.sheets.find((s) => s.name === nextSheetName)
                              ?.csv ?? targetSheet.csv;
                          return {
                            ...tab,
                            content: targetSheet.csv,
                            savedContent: savedSheetCsv,
                            xlsxWorkbook: {
                              sheets: updatedSheets,
                              activeSheet: nextSheetName,
                            },
                          };
                        });
                      }}
                      onAddXlsxSheet={() => {
                        setCsvSearchCell(undefined);
                        if (findBarOpen) {
                          pendingFindResetIdxRef.current = 0;
                          setFindActiveIndex(0);
                          setFindFocusNonce((n) => n + 1);
                        }
                        const currentTab = tabsRef.current.find((tab) =>
                          samePath(tab.node.path, activeTabPathRef.current),
                        );
                        if (!currentTab?.xlsxWorkbook) return;
                        const updatedSheets = mergeActiveXlsxSheets(currentTab);
                        const used = new Set(updatedSheets.map((s) => s.name.toLowerCase()));
                        let n = updatedSheets.length + 1;
                        while (used.has(`sheet${n}`)) n += 1;
                        const createdName = `Sheet${n}`;
                        const blankCsv = "Column1,Column2\r\n,";
                        updateActiveTab((tab) => {
                          if (!tab.xlsxWorkbook) return tab;
                          const merged = mergeActiveXlsxSheets(tab);
                          return {
                            ...tab,
                            content: blankCsv,
                            xlsxWorkbook: {
                              sheets: [...merged, { name: createdName, csv: blankCsv }],
                              activeSheet: createdName,
                            },
                          };
                        });
                        showToolFeedback(t("已新建工作表：{name}", { name: createdName }), "success");
                      }}
                      onRenameXlsxSheet={(oldName, newName) => {
                        const clean = sanitizeWorksheetTitle(newName);
                        if (!clean || clean === oldName) return;
                        const currentTab = tabsRef.current.find((tab) =>
                          samePath(tab.node.path, activeTabPathRef.current),
                        );
                        if (!currentTab?.xlsxWorkbook) return;
                        const updatedSheets = mergeActiveXlsxSheets(currentTab);
                        if (
                          updatedSheets.some(
                            (s) => s.name !== oldName && s.name.toLowerCase() === clean.toLowerCase(),
                          )
                        ) {
                          showToolFeedback(
                            t("工作表名称「{name}」已存在", { name: clean }),
                            "warning",
                          );
                          return;
                        }
                        if (currentTab.xlsxWorkbook.activeSheet === oldName && csvTable) {
                          registerOptimisticCsvTable(content, csvTable, {
                            csvHasHeader,
                            delimiterOverride: csvDelimiterOverride,
                            locale: prefs.locale,
                          });
                        }
                        updateActiveTab((tab) => {
                          if (!tab.xlsxWorkbook) return tab;
                          const merged = mergeActiveXlsxSheets(tab);
                          return {
                            ...tab,
                            xlsxWorkbook: {
                              sheets: merged.map((s) =>
                                s.name === oldName ? { ...s, name: clean } : s,
                              ),
                              activeSheet:
                                tab.xlsxWorkbook.activeSheet === oldName
                                  ? clean
                                  : tab.xlsxWorkbook.activeSheet,
                            },
                          };
                        });
                        showToolFeedback(t("已重命名工作表：{name}", { name: clean }), "success");
                      }}
                      onDuplicateXlsxSheet={(sourceName) => {
                        setCsvSearchCell(undefined);
                        if (findBarOpen) {
                          pendingFindResetIdxRef.current = 0;
                          setFindActiveIndex(0);
                          setFindFocusNonce((n) => n + 1);
                        }
                        const currentTab = tabsRef.current.find((tab) =>
                          samePath(tab.node.path, activeTabPathRef.current),
                        );
                        if (!currentTab?.xlsxWorkbook) return;
                        const updatedSheets = mergeActiveXlsxSheets(currentTab);
                        const src = updatedSheets.find((s) => s.name === sourceName);
                        if (!src) return;
                        const used = new Set(updatedSheets.map((s) => s.name.toLowerCase()));
                        const srcChars = Array.from(sourceName);
                        let n = 2;
                        let dupName =
                          sanitizeWorksheetTitle(`${srcChars.slice(0, 26).join("")}_copy`) ||
                          "Sheet_copy";
                        while (used.has(dupName.toLowerCase())) {
                          dupName =
                            sanitizeWorksheetTitle(`${srcChars.slice(0, 24).join("")}_${n}`) ||
                            `Sheet_${n}`;
                          n += 1;
                        }
                        updateActiveTab((tab) => {
                          if (!tab.xlsxWorkbook) return tab;
                          const merged = mergeActiveXlsxSheets(tab);
                          const liveSrc = merged.find((s) => s.name === sourceName) ?? src;
                          return {
                            ...tab,
                            content: liveSrc.csv,
                            xlsxWorkbook: {
                              sheets: [
                                ...merged,
                                {
                                  name: dupName,
                                  csv: liveSrc.csv,
                                  ...(liveSrc.formulas
                                    ? { formulas: { ...liveSrc.formulas } }
                                    : {}),
                                },
                              ],
                              activeSheet: dupName,
                            },
                          };
                        });
                        showToolFeedback(t("已复制工作表：{name}", { name: dupName }), "success");
                      }}
                      onDeleteXlsxSheet={(targetName) => {
                        setCsvSearchCell(undefined);
                        if (findBarOpen) {
                          pendingFindResetIdxRef.current = 0;
                          setFindActiveIndex(0);
                          setFindFocusNonce((n) => n + 1);
                        }
                        const currentTab = tabsRef.current.find((tab) =>
                          samePath(tab.node.path, activeTabPathRef.current),
                        );
                        if (!currentTab?.xlsxWorkbook) return;
                        const updatedSheets = mergeActiveXlsxSheets(currentTab);
                        if (updatedSheets.length <= 1) return;
                        if (!updatedSheets.some((s) => s.name === targetName)) return;
                        updateActiveTab((tab) => {
                          if (!tab.xlsxWorkbook) return tab;
                          const merged = mergeActiveXlsxSheets(tab);
                          if (merged.length <= 1) return tab;
                          const remaining = merged.filter((s) => s.name !== targetName);
                          if (remaining.length === merged.length) return tab;
                          const nextActive = remaining[0];
                          const savedSheetCsv =
                            tab.savedXlsxWorkbook?.sheets.find((s) => s.name === nextActive.name)
                              ?.csv ?? nextActive.csv;
                          return {
                            ...tab,
                            content: nextActive.csv,
                            savedContent: savedSheetCsv,
                            xlsxWorkbook: {
                              sheets: remaining,
                              activeSheet: nextActive.name,
                            },
                          };
                        });
                        showToolFeedback(t("已删除工作表：{name}", { name: targetName }), "success");
                      }}
                      workspaceTree={tree}
                      openTabs={tabs}
                      onJumpToJsonRef={(targetPath, query) => {
                        void handleOpenFileAtLine(targetPath, 0, query);
                      }}
                      resolvedTheme={prefs.resolvedTheme}
                      fontFamily={prefs.appearance.fontFamily}
                      fontSize={Math.round(scaledEditorFontSize)}
                      hasHeader={csvHasHeader}
                      searchHighlightCell={csvSearchCell}
                      gridRef={csvGridRef}
                      onRowsChange={(rows) => {
                        writeCsv(csvTable, rows);
                      }}
                      onChangeTable={(nextTable, meta) => {
                        const structureChanged =
                          Boolean(meta?.structureChanged) ||
                          nextTable.keys.length !== csvTable.keys.length ||
                          nextTable.rows.length !== csvTable.rows.length ||
                          nextTable.keys.some((k, idx) => k !== csvTable.keys[idx]);
                        writeCsv(
                          nextTable,
                          nextTable.rows,
                          csvHasHeader,
                          nextTable.delimiter,
                          csvDelimiterOverride,
                          structureChanged,
                        );
                      }}
                      onChangeDelimiter={(nextDelimiter) => {
                        setCsvSearchCell(undefined);
                        if (activeTab) {
                          const pathKey = normalizePathKey(activeTab.node.path);
                          const score = scoreCsvDelimiterParse(content, csvTable.delimiter);
                          if (score.isClean || (prevCsvDelimiterRef.current[pathKey] === undefined && csvTable.keys.length > 1)) {
                            prevCsvDelimiterRef.current[pathKey] = csvTable.delimiter;
                          }
                        }
                        updateActiveTab((tab) => ({
                          ...tab,
                          csvDelimiterOverride: nextDelimiter,
                        }));
                      }}
                      onConvertDelimiter={(nextDelimiter) => {
                        setCsvSearchCell(undefined);
                        const pathKey = activeTab ? normalizePathKey(activeTab.node.path) : "";
                        const priorDelimiter = pathKey ? prevCsvDelimiterRef.current[pathKey] : undefined;
                        let sourceTable = csvTable;
                        const currScore = scoreCsvDelimiterParse(content, csvTable.delimiter);
                        if (!currScore.isClean && priorDelimiter !== undefined) {
                          let bestScore = currScore;
                          const isStrictlyBetter = (
                            candidate: ReturnType<typeof scoreCsvDelimiterParse>,
                            baseline: ReturnType<typeof scoreCsvDelimiterParse>,
                          ) => {
                            if (candidate.isClean !== baseline.isClean) {
                              return candidate.isClean;
                            }
                            const candMulti = candidate.modeCols >= 2;
                            const baseMulti = baseline.modeCols >= 2;
                            if (candMulti !== baseMulti) {
                              return candMulti;
                            }
                            return (
                              candidate.uniformRatio > baseline.uniformRatio + 0.05 ||
                              (Math.abs(candidate.uniformRatio - baseline.uniformRatio) <= 0.05 &&
                                candidate.modeCols > baseline.modeCols)
                            );
                          };
                          if (priorDelimiter !== nextDelimiter) {
                            const prevScore = scoreCsvDelimiterParse(content, priorDelimiter);
                            if (isStrictlyBetter(prevScore, bestScore)) {
                              sourceTable = parseCsvTable(content, csvHasHeader, prefs.locale, priorDelimiter);
                              bestScore = prevScore;
                            }
                          }
                          if (!bestScore.isClean) {
                            const autoScore = scoreCsvDelimiterParse(content);
                            if (isStrictlyBetter(autoScore, bestScore)) {
                              sourceTable = parseCsvTable(content, csvHasHeader, prefs.locale);
                            }
                          }
                        }
                        if (pathKey) delete prevCsvDelimiterRef.current[pathKey];
                        writeCsv(
                          sourceTable,
                          sourceTable.rows,
                          csvHasHeader,
                          nextDelimiter,
                          nextDelimiter,
                        );
                        updateActiveTab((tab) => ({
                          ...tab,
                          csvDelimiterOverride: nextDelimiter,
                        }));
                        showToolFeedback(
                          t("已将分隔符转换为 {delimiter}", {
                            delimiter: nextDelimiter === "\t" ? "Tab" : nextDelimiter,
                          }),
                          "success",
                        );
                      }}
                      onToggleHeader={() => {
                        setCsvSearchCell(undefined);
                        updateActiveTab((tab) => ({
                          ...tab,
                          csvHasHeader: !tab.csvHasHeader,
                        }));
                      }}
                      onFormatCsv={handleFormatCsv}
                      onAddRow={handleAddCsvRow}
                      onDeleteRows={handleDeleteCsvRows}
                      onExportCsv={(visibleRows, enc) => void handleExportFilteredCsv(visibleRows, enc)}
                      onNotify={(msg, tone) => showToolFeedback(msg, tone ?? "success")}
                      t={t}
                    />
                  </Suspense>
                ) : current.extension === "csv" && csvViewMode === "table" ? (
                  <div className="editor-empty">
                    <p>{t("加载编辑器…")}</p>
                  </div>
                ) : (
                  <Suspense
                    fallback={
                      <div className="editor-empty">
                        <p>{t("加载编辑器…")}</p>
                      </div>
                    }
                  >
                    <LazyPlainTextEditor
                      key={current.path}
                      value={content}
                      onChange={setActiveContent}
                      filePath={current.path}
                      theme={prefs.resolvedTheme}
                      viewMode={current.extension === "text" ? (activeTab?.textViewMode ?? "edit") : "edit"}
                      onChangeViewMode={(mode) =>
                        updateActiveTab((tab) => ({ ...tab, textViewMode: mode }))
                      }
                      editorRef={plainTextEditorRef}
                      textareaRef={textareaRef}
                      hideToolbar={current.extension === "csv"}
                      csvRainbowDelimiter={
                        current.extension === "csv"
                          ? (csvDelimiterOverride ??
                              csvTable?.delimiter ??
                              lastCsvDelimiterByPathRef.current[normalizePathKey(current.path)] ??
                              ",")
                          : undefined
                      }
                      csvHasHeader={current.extension === "csv" ? csvHasHeader : true}
                      fastMode={activeLargeFileGuard.fastModeActive}
                      defaultWordWrap={prefs.textTypes.editorWordWrap !== false}
                      defaultShowWhitespace={Boolean(prefs.textTypes.editorShowWhitespace)}
                      onChangeWordWrap={(next) =>
                        prefs.setTextTypes((prev) => ({ ...prev, editorWordWrap: next }))
                      }
                      onChangeShowWhitespace={(next) =>
                        prefs.setTextTypes((prev) => ({ ...prev, editorShowWhitespace: next }))
                      }
                      tabSize={prefs.textTypes.editorTabSize ?? 2}
                      onCursorChange={handleCursorChange}
                      onOpenGoToLine={() => setGoToLineOpen(true)}
                      onNotify={(msg, tone) => showToolFeedback(msg, tone ?? "success")}
                      t={t}
                    />
                  </Suspense>
                )}
                </div>
              </div>

              <StatusBar
                fileKind={current?.extension}
                filePath={current?.path}
                fileEncoding={activeTab?.encoding ?? "utf-8"}
                content={content}
                csvTable={csvTable}
                cursorPosition={
                  current &&
                  !isComparingActive &&
                  ((current.extension === "md" && viewMode !== "preview") ||
                    (current.extension === "json" && jsonViewMode === "code") ||
                    (current.extension === "text" && activeTab?.textViewMode !== "analyze") ||
                    (current.extension === "csv" && csvViewMode === "text"))
                    ? cursorPosition
                    : null
                }
                isDirty={isDirty}
                saveState={saveState}
                autoSaveEnabled={prefs.textTypes.autoSave}
                contentZoom={prefs.contentZoom}
                zenMode={zenMode}
                showQuickControls={!sidebarVisible}
                themePreference={prefs.appearance.theme}
                locale={prefs.locale}
                onOpenGoToLine={() => setGoToLineOpen(true)}
                onToggleEol={(target: LineEnding) => {
                  if (!activeTab) return;
                  if (!activeTab.content.includes("\n") && !activeTab.content.includes("\r")) {
                    showToolFeedback(t("当前文档仅有一行，无需转换换行符"), "info");
                    return;
                  }
                  const converted = convertEol(activeTab.content, target);
                  if (converted !== activeTab.content) {
                    setActiveContent(converted);
                  }
                  showToolFeedback(
                    t("已将换行符转换为 {eol}", { eol: target === "\r\n" ? "CRLF" : "LF" }),
                    "success",
                  );
                }}
                onChangeEncoding={handleChangeActiveEncoding}
                onChangeZoom={(next) => prefs.setContentZoom(clampContentZoom(next))}
                onResetZoom={() => prefs.setContentZoom(DEFAULT_CONTENT_ZOOM)}
                onCycleTheme={prefs.cycleTheme}
                onToggleLocale={toggleLocale}
                t={t}
              />
            </main>
          </div>
        </div>
      )}

      {zenMode && root && (
        <button
          type="button"
          className="zen-exit-pill"
          onClick={() => toggleZenMode(false)}
          title={t("退出专注模式")}
          aria-label={t("退出专注模式")}
        >
          <Minimize2 size={13} strokeWidth={2} />
          <span>{t("退出专注模式")}</span>
          <kbd className="zen-exit-kbd">F11</kbd>
        </button>
      )}

      {dragHovering && (
        <div className="drop-overlay" role="status" aria-live="polite">
          <div className="drop-overlay-card">
            <span className="drop-overlay-icon">
              <FolderInput size={26} strokeWidth={1.8} />
            </span>
            <h2>{t("松开即可打开文件或文件夹")}</h2>
            <p>{t("支持拖放文件夹或 .md / .json / .csv / .txt 文件")}</p>
          </div>
        </div>
      )}

      {menuOpen && (
        <MainMenu
          hasWorkspace={Boolean(root)}
          recentFolders={prefs.recentFolders}
          onNewEntry={() => {
            setMenuOpen(false);
            if (!root) {
              setErrorMessage(t("请先打开一个文件夹，再创建文件。"));
              return;
            }
            setEntryModal({ mode: "create", parentPath: root });
          }}
          onOpenFolder={() => {
            setMenuOpen(false);
            void chooseFolder(false);
          }}
          onOpenFile={() => {
            setMenuOpen(false);
            void chooseSingleFile();
          }}
          onOpenFolderNewWindow={() => {
            setMenuOpen(false);
            void chooseFolder(true);
          }}
          onOpenRecent={(folder) => {
            setMenuOpen(false);
            void requestSwitchWorkspace(folder);
          }}
          onReturnWelcome={() => {
            setMenuOpen(false);
            requestReturnWelcome();
          }}
          onOpenManual={() => {
            setMenuOpen(false);
            openUserManual();
          }}
          onOpenCommandPalette={() => {
            dismissAllFloatingMenus();
            setProjectSearchOpen(false);
            setFindBarOpen(false);
            setCsvSearchCell(undefined);
            setQuickOpenVisible(false);
            setShortcutsOpen(false);
            setCommandPaletteOpen(true);
          }}
          onOpenSettings={() => {
            dismissAllFloatingMenus();
            setSettingsOpen(true);
          }}
          t={t}
        />
      )}

      {contextMenu && (
        <ContextMenu
          menu={contextMenu}
          isFavorite={!contextMenu.node.is_dir && isFavoritePath(contextMenu.node.path)}
          onToggleFavorite={(node) => handleToggleFavoritePath(node.path)}
          onRevealInExplorer={(node) => void handleRevealPath(node.path)}
          onCopyPath={(node) => void handleCopyFullPath(node.path)}
          onCopyRelativePath={(node) => void handleCopyRelPath(node.path)}
          onCreate={(node) => {
            const targetParent = node.is_dir ? node.path : parentDir(node.path);
            setEntryModal({ mode: "create", parentPath: targetParent });
          }}
          onRename={(node) => setEntryModal({ mode: "rename", node })}
          onDelete={(node) => setDeleteTarget(node)}
          onClose={() => setContextMenu(undefined)}
          t={t}
        />
      )}

      {tabMenu && (
        <TabContextMenu
          menu={tabMenu}
          isCompared={Boolean(compareTabs && isPathInComparePair(comparePair, tabMenu.path))}
          isPinned={Boolean(tabs.find((tab) => tab.node.path === tabMenu.path)?.pinned)}
          isFavorite={isFavoritePath(tabMenu.path)}
          canCompare={canStartCompare(tabs, tabMenu.path)}
          compareDisabledReason={t(
            tabs.length < 2 ? "至少打开两个标签页才可对比" : "仅在阅读模式下可用",
          )}
          canCloseOthers={getClosableOtherTabPaths(tabs, tabMenu.path).length > 0}
          canReopenClosed={closedTabsCount > 0}
          onToggleCompare={handleToggleCompareTab}
          onTogglePin={handleTogglePinTab}
          onToggleFavorite={handleToggleFavoritePath}
          onRevealInExplorer={(path) => void handleRevealPath(path)}
          onCopyPath={(path) => void handleCopyFullPath(path)}
          onCopyRelativePath={(path) => void handleCopyRelPath(path)}
          onReopenClosedTab={() => void reopenLastClosedTab()}
          onCloseTab={requestCloseTab}
          onCloseOtherTabs={requestCloseOtherTabs}
          onCloseAllTabs={requestCloseAllTabs}
          onClose={() => setTabMenu(undefined)}
          t={t}
        />
      )}

      {settingsOpen && (
        <Suspense fallback={null}>
          <LazySettingsModal
            initialTab={settingsInitialTab}
          locale={prefs.locale}
          appearance={prefs.appearance}
          textTypes={prefs.textTypes}
          general={prefs.general}
          shortcuts={prefs.shortcuts}
          recentCount={prefs.recentFolders.length}
          appVersion={APP_VERSION}
          updateStatus={updater.status}
          updateVersion={updater.version}
          updateNotes={updater.notes}
          updateProgress={updater.downloadProgress}
          updateError={updater.errorDetail}
          updateProxy={updater.proxy}
          onChangeLocale={prefs.setLocale}
          onChangeTheme={prefs.setTheme}
          onChangePageWidth={prefs.setPageWidth}
          onChangeFontFamily={prefs.setFontFamily}
          onChangeFontSize={prefs.setFontSize}
          onChangeLineHeight={prefs.setLineHeight}
          onChangeMarkdownView={(mode) =>
            prefs.setTextTypes((prev) => ({ ...prev, markdownView: mode }))
          }
          onToggleMarkdownSyncScroll={(enabled) =>
            prefs.setTextTypes((prev) => ({ ...prev, markdownSyncScroll: enabled }))
          }
          onToggleAutoSave={(enabled) =>
            prefs.setTextTypes((prev) => ({ ...prev, autoSave: enabled }))
          }
          onChangeAutoSaveDelay={(delayMs) =>
            prefs.setTextTypes((prev) => ({ ...prev, autoSaveDelayMs: delayMs }))
          }
          onToggleAllowRemoteSchema={(enabled) =>
            prefs.setTextTypes((prev) => ({ ...prev, allowRemoteSchema: enabled }))
          }
          onToggleEditorWordWrap={(enabled) =>
            prefs.setTextTypes((prev) => ({ ...prev, editorWordWrap: enabled }))
          }
          onToggleEditorShowWhitespace={(enabled) =>
            prefs.setTextTypes((prev) => ({ ...prev, editorShowWhitespace: enabled }))
          }
          onChangeEditorTabSize={(tabSize) =>
            prefs.setTextTypes((prev) => ({ ...prev, editorTabSize: tabSize }))
          }
          onChangeMarkdownImageDir={(markdownImageDir) =>
            prefs.setTextTypes((prev) => ({ ...prev, markdownImageDir }))
          }
          onToggleMarkdownCompressImages={(markdownCompressImages) =>
            prefs.setTextTypes((prev) => ({ ...prev, markdownCompressImages }))
          }
          onToggleAutoCheckUpdates={(enabled) =>
            prefs.setGeneral((prev) => ({ ...prev, autoCheckUpdates: enabled }))
          }
          onToggleRestoreSession={(enabled) =>
            prefs.setGeneral((prev) => ({ ...prev, restoreSession: enabled }))
          }
          onChangeShortcut={(key, value) =>
            prefs.setShortcuts((prev) => ({ ...prev, [key]: value }))
          }
          onClearRecent={prefs.clearRecentFolders}
          onChangeUpdateProxy={updater.setProxy}
          onCheckUpdates={() => void updater.checkForUpdates()}
          onCancelUpdateCheck={updater.cancelCheck}
          onInstallUpdate={requestInstallUpdate}
          onOpenWhatsNew={() =>
            setWhatsNewNotice(
              buildReleaseNotice(APP_VERSION, { isPostUpdate: false, locale: prefs.locale }),
            )
          }
          disableEscape={Boolean(pendingAction || errorMessage)}
          onClose={() => {
            setSettingsOpen(false);
            setSettingsInitialTab("appearance");
          }}
            t={t}
          />
        </Suspense>
      )}

      {whatsNewNotice && (
        <Suspense fallback={null}>
          <LazyWhatsNewModal
            notice={whatsNewNotice}
            onClose={() => setWhatsNewNotice(null)}
            t={t}
          />
        </Suspense>
      )}

      {lightboxImage && (
        <Suspense fallback={null}>
          <LazyImageLightbox
            src={lightboxImage.src}
            alt={lightboxImage.alt}
            onClose={() => setLightboxImage(null)}
            t={t}
          />
        </Suspense>
      )}

      {goToLineOpen && activeTab && (
        <GoToLineModal
          totalLines={activeTab.content ? activeTab.content.split(/\r?\n/).length : 1}
          currentLine={(() => {
            const view =
              activeTab.node.extension === "md"
                ? markdownEditorRef.current?.view
                : activeTab.node.extension === "json"
                  ? jsonEditorRef.current?.view
                  : plainTextEditorRef.current?.view;
            if (!view) return 1;
            return view.state.doc.lineAt(view.state.selection.main.head).number;
          })()}
          onJump={(line, col) => {
            if (activeTab.node.extension === "md" && activeTab.viewMode === "preview") {
              updateActiveTab((tab) => ({ ...tab, viewMode: "split" }));
            } else if (
              activeTab.node.extension === "json" &&
              activeTab.jsonViewMode !== "code"
            ) {
              updateActiveTab((tab) => ({ ...tab, jsonViewMode: "code" }));
            } else if (
              activeTab.node.extension === "text" &&
              activeTab.textViewMode === "analyze"
            ) {
              updateActiveTab((tab) => ({ ...tab, textViewMode: "edit" }));
            } else if (
              activeTab.node.extension === "csv" &&
              activeTab.csvViewMode === "table"
            ) {
              const targetRowIdx = Math.max(
                0,
                mapCsvPhysicalLineToRowIndex(
                  content,
                  line,
                  activeTab.csvHasHeader,
                  csvTable?.delimiter,
                ),
              );
              const api = csvGridRef.current?.api;
              if (!api || api.isDestroyed?.()) return;
              const row = csvTable?.rows[targetRowIdx];
              const rowNode = row ? api.getRowNode?.(row.__rowId) : undefined;
              const displayedIdx =
                typeof api.getRowNode === "function"
                  ? typeof rowNode?.rowIndex === "number"
                    ? rowNode.rowIndex
                    : -1
                  : targetRowIdx;
              if (displayedIdx >= 0) {
                api.ensureIndexVisible?.(displayedIdx, "middle");
              }
              return;
            }
            const targetExt = activeTab.node.extension;
            const attemptJump = (remainingFrames: number) => {
              requestAnimationFrame(() => {
                const view =
                  targetExt === "md"
                    ? markdownEditorRef.current?.view
                    : targetExt === "json"
                      ? jsonEditorRef.current?.view
                      : plainTextEditorRef.current?.view;
                if (!view) {
                  if (remainingFrames > 0) attemptJump(remainingFrames - 1);
                  return;
                }
                const clampedLine = Math.min(Math.max(1, line), view.state.doc.lines);
                const lineObj = view.state.doc.line(clampedLine);
                const pos = Math.min(lineObj.from + Math.max(0, col - 1), lineObj.to);
                view.dispatch({
                  selection: { anchor: pos },
                  scrollIntoView: true,
                });
                view.focus();
              });
            };
            attemptJump(12);
          }}
          onClose={() => setGoToLineOpen(false)}
          t={t}
        />
      )}

      {localHistoryOpen &&
        activeTab &&
        !isXlsxPath(activeTab.node.path) &&
        !isVirtualSandboxPath(activeTab.node.path) && (
        <Suspense fallback={null}>
          <LazyLocalHistoryModal
            filePath={activeTab.node.path}
            fileName={activeTab.node.name}
            currentContent={activeTab.content}
            onRestore={(restored) => {
              if (!isVirtualSandboxPath(activeTab.node.path) && !isXlsxPath(activeTab.node.path)) {
                void recordLocalSnapshot(activeTab.node.path, activeTab.content, "restore");
              }
              updateActiveTab((tab) => ({ ...tab, content: restored }));
              showToolFeedback(t("已从本地历史快照恢复内容"), "success", "history-restore");
            }}
            onClose={() => setLocalHistoryOpen(false)}
            t={t}
          />
        </Suspense>
      )}

      {mdHealthOpen && activeTab && activeTab.node.extension === "md" && root && (
        <Suspense fallback={null}>
          <LazyMarkdownHealthModal
            docContent={activeTab.content}
            docPath={activeTab.node.path}
            docName={activeTab.node.name}
            workspaceRoot={root}
            workspaceTree={tree}
            openTabs={tabs}
            markdownImageDir={prefs.textTypes.markdownImageDir}
            onJumpToLine={(line) => {
              void handleOpenFileAtLine(activeTab.node.path, line);
            }}
            onNotify={showToolFeedback}
            onClose={() => setMdHealthOpen(false)}
            t={t}
          />
        </Suspense>
      )}

      {shortcutsOpen && (
        <ShortcutsModal
          shortcuts={prefs.shortcuts}
          onOpenShortcutSettings={() => {
            setSettingsInitialTab("shortcuts");
            setSettingsOpen(true);
          }}
          onOpenManual={openUserManual}
          onClose={() => setShortcutsOpen(false)}
          t={t}
        />
      )}

      {commandPaletteOpen && (
        <Suspense fallback={null}>
          <LazyCommandPaletteModal
            commands={paletteCommands}
            recentIds={recentCommandIds}
            onExecute={executePaletteCommand}
            onClose={() => setCommandPaletteOpen(false)}
            t={t}
          />
        </Suspense>
      )}

      {quickOpenVisible && root && (
        <Suspense fallback={null}>
          <LazyQuickOpenModal
            tree={tree}
            workspaceRoot={root}
            activePath={activeTabPath}
            openPaths={tabs.map((tab) => tab.node.path)}
            recentPaths={[...fileHistory].reverse().map((node) => node.path)}
            onSelectFile={(node) => {
              setExpanded((prev) => new Set([...prev, ...expandedPathsForFile(node.path)]));
              void openFileInTab(node);
            }}
            onClose={() => setQuickOpenVisible(false)}
            t={t}
          />
        </Suspense>
      )}

      {projectSearchOpen && (
        <Suspense fallback={null}>
          <LazySearchModal
            scope="project"
            hasActiveFile={Boolean(current)}
            workspaceRoot={root}
            query={projectSearchQuery}
            searchStale={projectSearchedSignature !== projectSearchSignature}
            matches={projectSearchMatches}
            caseSensitive={projectCaseSensitive}
            regex={projectRegex}
            searchError={projectSearchError}
            selectedKinds={projectSearchKinds}
            onToggleKindFilter={toggleProjectKindFilter}
            onToggleCaseSensitive={() => setProjectCaseSensitive((v) => !v)}
            onToggleRegex={() => setProjectRegex((v) => !v)}
            onLoadFilePreview={loadFilePreview}
            onReplaceInFiles={handleReplaceInFiles}
            onSwitchToInFileFind={() => {
              if (projectSearchQuery.trim()) setFindQuery(projectSearchQuery);
              setFindCaseSensitive(projectCaseSensitive);
              setFindRegex(projectRegex);
              setFindWholeWord(false);
              findSelectionExpectedContentRef.current = null;
              setFindInSelection(false);
              setFindSelectionRange(null);
              if (
                current?.extension === "text" &&
                activeTab?.textViewMode === "analyze" &&
                !isComparingActive
              ) {
                updateActiveTab((tab) => ({ ...tab, textViewMode: "edit" }));
              }
              setProjectSearchOpen(false);
              setFindBarReplaceOpen(false);
              setFindBarOpen(true);
              setFindBarOpenSignal((n) => n + 1);
            }}
            onQueryChange={setProjectSearchQuery}
            onSearch={() => void runProjectSearch()}
            onSelectMatch={handleSelectSearchMatch}
            onClose={() => setProjectSearchOpen(false)}
            t={t}
          />
        </Suspense>
      )}

      {entryModal && (
        <EntryModal
          mode={entryModal.mode}
          locale={prefs.locale}
          initialName={entryModal.mode === "rename" ? entryModal.node.name : ""}
          initialKind={
            entryModal.mode === "rename"
              ? entryModal.node.is_dir
                ? "folder"
                : entryModal.node.extension ?? "text"
              : "md"
          }
          currentDocSample={
            activeTab &&
            activeTab.node.extension &&
            !isXlsxPath(activeTab.node.path)
              ? {
                  kind: activeTab.node.extension,
                  name: activeTab.node.name,
                  content: activeTab.content,
                }
              : undefined
          }
          onConfirm={(name, kind, initialContent) =>
            handleSubmitEntry(name, kind, initialContent)
          }
          onCancel={() => setEntryModal(undefined)}
          t={t}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={t("删除")}
          message={t(
            deleteTarget.is_dir
              ? "确定将文件夹「{name}」移至系统回收站吗？可在回收站中恢复。"
              : "确定将文件「{name}」移至系统回收站吗？可在回收站中恢复。",
            { name: deleteTarget.name },
          )}
          confirmLabel={t("删除")}
          danger
          busy={deleteBusy}
          onConfirm={() => void handleConfirmDelete()}
          onCancel={() => {
            if (!deleteBusyRef.current) setDeleteTarget(undefined);
          }}
          t={t}
        />
      )}

      {pendingAction && (
        <ConfirmDialog
          title={t("未保存的更改")}
          message={
            pendingIsMultiDirty
              ? t("有 {count} 个标签页包含未保存的更改，是否先全部保存？", {
                  count: pendingDirtyCount,
                })
              : t("当前文档有尚未保存的更改，是否先保存？")
          }
          confirmLabel={
            saveState === "saving"
              ? t("保存中…")
              : pendingAction.type === "close-window"
                ? t(pendingIsMultiDirty ? "保存全部并关闭" : "保存并关闭")
                : pendingAction.type === "install-update"
                  ? t(pendingIsMultiDirty ? "保存全部并更新" : "保存并更新")
                  : t(pendingIsMultiDirty ? "保存全部并继续" : "保存并继续")
          }
          secondaryLabel={
            pendingAction.type === "close-window"
              ? t("不保存并关闭")
              : pendingAction.type === "install-update"
                ? t("不保存并更新")
                : t("不保存")
          }
          busy={pendingActionBusy || saveState === "saving"}
          onConfirm={() => void saveAndExecutePending()}
          onSecondary={() => {
            if (pendingActionBusyRef.current) return;
            executePendingAction();
          }}
          onCancel={() => {
            if (pendingActionBusyRef.current) return;
            setPendingAction(undefined);
          }}
          t={t}
        />
      )}

      {safetyConfirm && (
        <ConfirmDialog
          title={safetyConfirm.title}
          message={safetyConfirm.message}
          confirmLabel={safetyConfirm.confirmLabel}
          danger
          onConfirm={safetyConfirm.onConfirm}
          onCancel={dismissSafetyConfirm}
          t={t}
        />
      )}

      {errorMessage && (
        <ErrorDialog
          message={errorMessage}
          onClose={() => setErrorMessage(undefined)}
          t={t}
        />
      )}

      <ToastStack toasts={toasts} onDismiss={dismissToast} t={t} />
    </div>
  );
}
