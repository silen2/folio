import { useCallback, useEffect, useRef, type MutableRefObject } from "react";
import type {
  ComparePair,
  FileEncoding,
  OpenTab,
  WorkspaceChangeEvent,
} from "../types/workspace";
import type { Translator } from "../lib/i18n";
import type { ToastTone } from "../components/chrome/ToastStack";
import {
  clearWorkspaceImageCache,
  hasNativeTauriInvoke,
  isDesktopRuntime,
  onWorkspaceChanged,
  readBinaryFileBase64,
  readTextFile,
  readTextFileWithEncoding,
  unwatchWorkspace,
  watchWorkspace,
} from "../lib/desktop";
import { isVirtualSandboxPath } from "../lib/sampleSandbox";
import { LARGE_FILE_WARN_BYTES, estimateUtf8Bytes } from "../lib/largeFile";
import {
  isJsoncPath,
  isJsonlPath,
  isPathAffectedByChanges,
  isXlsxPath,
  normalizePathKey,
  samePath,
} from "../lib/paths";
import { areXlsxSheetsEqual, isPathInComparePair, isTabDirty } from "../lib/tabs";

function prettyJsonOrRaw(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

export interface UseWorkspaceWatcherOptions {
  root?: string;
  rootRef: MutableRefObject<string | undefined>;
  tabsRef: MutableRefObject<OpenTab[]>;
  savingPathsRef: MutableRefObject<Set<string>>;
  recentSelfSavesRef: MutableRefObject<Map<string, number>>;
  activeTabPath?: string;
  comparePair: ComparePair | null;
  rescan: (folder?: string) => Promise<void>;
  updateTabByPath: (path: string, updater: (tab: OpenTab) => OpenTab) => void;
  onWorkspaceTick: () => void;
  showToolFeedback: (message: string, tone?: ToastTone, groupKey?: string) => void;
  t: Translator;
}

/**
 * Watches the active workspace via Tauri OS filesystem events and window focus,
 * safely hot-reloading clean tabs (including binary `.xlsx` workbooks) while
 * flagging dirty tabs with an external-change conflict banner.
 */
export function useWorkspaceWatcher({
  root,
  rootRef,
  tabsRef,
  savingPathsRef,
  recentSelfSavesRef,
  activeTabPath,
  comparePair,
  rescan,
  updateTabByPath,
  onWorkspaceTick,
  showToolFeedback,
  t,
}: UseWorkspaceWatcherOptions): void {
  const handleWorkspaceChanged = useCallback(
    async (event: WorkspaceChangeEvent) => {
      const currentRoot = rootRef.current;
      if (!currentRoot || !samePath(currentRoot, event.root)) return;

      onWorkspaceTick();
      void rescan(currentRoot);
      clearWorkspaceImageCache();

      const now = Date.now();
      for (const [key, ts] of recentSelfSavesRef.current.entries()) {
        if (now - ts > 1500) recentSelfSavesRef.current.delete(key);
      }

      const candidateTabs = tabsRef.current.filter((tab) => {
        if (!isPathAffectedByChanges(tab.node.path, event.paths)) return false;
        if (savingPathsRef.current.has(tab.node.path)) return false;
        const lastSelfSave = recentSelfSavesRef.current.get(normalizePathKey(tab.node.path));
        if (lastSelfSave && now - lastSelfSave < 1200) return false;
        return true;
      });

      let reloadedVisible = false;

      for (const tab of candidateTabs) {
        try {
          // Binary .xlsx workbooks MUST reload via base64 + OOXML parser (never readTextFile!)
          if (isXlsxPath(tab.node.path)) {
            const base64 = await readBinaryFileBase64(tab.node.path);
            const { parseXlsxBase64 } = await import("../lib/excelWorkbook");
            const parsedWb = parseXlsxBase64(base64);
            const latest = tabsRef.current.find((item) => item.node.path === tab.node.path);
            if (!latest) continue;

            const savedSheets = latest.savedXlsxWorkbook?.sheets ?? [];
            if (areXlsxSheetsEqual(parsedWb.sheets, savedSheets)) {
              if (latest.externalChange) {
                updateTabByPath(latest.node.path, (item) => ({
                  ...item,
                  externalChange: undefined,
                }));
              }
              continue;
            }

            const prevActive = latest.xlsxWorkbook?.activeSheet;
            const targetSheet =
              parsedWb.sheets.find((s) => s.name === prevActive) ??
              parsedWb.sheets[0] ?? { name: "Sheet1", csv: "" };

            if (!isTabDirty(latest)) {
              updateTabByPath(latest.node.path, (item) => ({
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
                externalChange: undefined,
              }));
              if (
                latest.node.path === activeTabPath ||
                isPathInComparePair(comparePair, latest.node.path)
              ) {
                reloadedVisible = true;
              }
            } else {
              updateTabByPath(latest.node.path, (item) => ({
                ...item,
                externalChange: { kind: "modified", diskContent: targetSheet.csv },
              }));
            }
            continue;
          }

          const decoded = hasNativeTauriInvoke()
            ? await readTextFileWithEncoding(tab.node.path)
            : await readTextFile(tab.node.path).then((text) => ({
                content: text,
                encoding: "utf-8" as FileEncoding,
                byteSize: estimateUtf8Bytes(text),
              }));
          const raw = decoded.content;
          const byteSize = decoded.byteSize ?? estimateUtf8Bytes(raw);
          const shouldAutoPretty =
            tab.node.extension === "json" &&
            !isJsonlPath(tab.node.path) &&
            !isJsoncPath(tab.node.path) &&
            byteSize < LARGE_FILE_WARN_BYTES;
          const nextNormalized = shouldAutoPretty ? prettyJsonOrRaw(raw) : raw;
          const latest = tabsRef.current.find((item) => item.node.path === tab.node.path);
          if (!latest) continue;

          if (
            nextNormalized === latest.savedContent &&
            decoded.encoding === (latest.savedEncoding ?? "utf-8")
          ) {
            if (latest.externalChange) {
              updateTabByPath(latest.node.path, (item) => ({
                ...item,
                externalChange: undefined,
              }));
            }
            continue;
          }

          if (!isTabDirty(latest)) {
            updateTabByPath(latest.node.path, (item) => ({
              ...item,
              content: nextNormalized,
              savedContent: nextNormalized,
              encoding: decoded.encoding,
              savedEncoding: decoded.encoding,
              byteSize,
              externalChange: undefined,
            }));
            if (
              latest.node.path === activeTabPath ||
              isPathInComparePair(comparePair, latest.node.path)
            ) {
              reloadedVisible = true;
            }
          } else {
            updateTabByPath(latest.node.path, (item) => ({
              ...item,
              externalChange: { kind: "modified", diskContent: nextNormalized },
            }));
          }
        } catch {
          const latest = tabsRef.current.find((item) => item.node.path === tab.node.path);
          if (!latest) continue;
          updateTabByPath(latest.node.path, (item) => ({
            ...item,
            externalChange: { kind: "deleted" },
          }));
        }
      }

      if (reloadedVisible) {
        showToolFeedback(t("文件已在外部更新，已自动刷新"), "success", "hot-reload");
      }
    },
    [
      activeTabPath,
      comparePair,
      onWorkspaceTick,
      recentSelfSavesRef,
      rescan,
      rootRef,
      savingPathsRef,
      showToolFeedback,
      t,
      tabsRef,
      updateTabByPath,
    ],
  );

  const handleWorkspaceChangedRef = useRef(handleWorkspaceChanged);
  handleWorkspaceChangedRef.current = handleWorkspaceChanged;

  useEffect(() => {
    if (!root || !isDesktopRuntime() || isVirtualSandboxPath(root)) return;
    let active = true;
    let unlisten: (() => void) | undefined;

    void watchWorkspace(root).catch(() => {
      // Fallback gracefully if OS watcher cannot be started (e.g. restricted path).
    });
    void onWorkspaceChanged((event) => {
      if (active) void handleWorkspaceChangedRef.current(event);
    }).then((stop) => {
      if (!active) stop();
      else unlisten = stop;
    });

    const onWindowFocus = () => {
      if (active && rootRef.current) {
        void handleWorkspaceChangedRef.current({ root: rootRef.current, paths: [] });
      }
    };
    window.addEventListener("focus", onWindowFocus);

    return () => {
      active = false;
      window.removeEventListener("focus", onWindowFocus);
      unlisten?.();
      void unwatchWorkspace().catch(() => {});
    };
  }, [root, rootRef]);
}
