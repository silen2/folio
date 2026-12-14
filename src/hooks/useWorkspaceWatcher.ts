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
import { estimateUtf8Bytes } from "../lib/largeFile";
import {
  isPathAffectedByChanges,
  isXlsxPath,
  normalizePathKey,
  samePath,
} from "../lib/paths";
import {
  areXlsxSheetsEqual,
  isPathInComparePair,
  isTabContentDirty,
  isTabDirty,
  mergeActiveXlsxSheets,
} from "../lib/tabs";

function isLikelyMissingFileError(reason: unknown): boolean {
  const msg = (reason instanceof Error ? reason.message : String(reason)).toLowerCase();
  return (
    msg.includes("not found") ||
    msg.includes("enoent") ||
    msg.includes("cannot find the file") ||
    msg.includes("cannot find the path") ||
    msg.includes("no such file") ||
    msg.includes("does not exist") ||
    msg.includes("os error 2") ||
    msg.includes("os error 3")
  );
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
const ASCII_COMPATIBLE_ENCODINGS: ReadonlySet<FileEncoding> = new Set([
  "utf-8",
  "gb18030",
  "shift-jis",
  "euc-kr",
]);

function isEncodingEquivalentForContent(
  diskContent: string,
  diskEncoding: FileEncoding,
  savedEncoding: FileEncoding,
): boolean {
  if (diskEncoding === savedEncoding) return true;
  // Pure ASCII without BOM produces identical bytes across UTF-8, GB18030, Shift-JIS, and EUC-KR
  if (
    diskEncoding === "utf-8" &&
    ASCII_COMPATIBLE_ENCODINGS.has(savedEncoding) &&
    !/[^\x00-\x7F]/.test(diskContent)
  ) {
    return true;
  }
  return false;
}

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
  const readSeqByPathRef = useRef<Map<string, number>>(new Map());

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
        const pathKey = normalizePathKey(tab.node.path);
        const readSeq = (readSeqByPathRef.current.get(pathKey) ?? 0) + 1;
        readSeqByPathRef.current.set(pathKey, readSeq);
        const isStaleRead = () =>
          rootRef.current !== currentRoot || readSeqByPathRef.current.get(pathKey) !== readSeq;
        const isSelfSavingNow = (path: string): boolean => {
          if (savingPathsRef.current.has(path)) return true;
          const ts = recentSelfSavesRef.current.get(normalizePathKey(path));
          return Boolean(ts && Date.now() - ts < 1200);
        };
        try {
          // Binary .xlsx workbooks MUST reload via base64 + OOXML parser (never readTextFile!)
          if (isXlsxPath(tab.node.path)) {
            const base64 = await readBinaryFileBase64(tab.node.path);
            const { parseXlsxBase64 } = await import("../lib/excelWorkbook");
            const parsedWb = parseXlsxBase64(base64);
            if (isStaleRead()) continue;
            const latest = tabsRef.current.find((item) => samePath(item.node.path, tab.node.path));
            if (!latest || isSelfSavingNow(latest.node.path)) continue;

            const xlsxSignature = JSON.stringify(parsedWb.sheets);
            const savedSheets = latest.savedXlsxWorkbook?.sheets ?? [];
            if (areXlsxSheetsEqual(parsedWb.sheets, savedSheets)) {
              const matchesActiveModifiedBanner =
                latest.externalChange?.kind === "modified" &&
                latest.externalChange.xlsxSignature === xlsxSignature;
              if (matchesActiveModifiedBanner) {
                if (latest.missingOnDisk) {
                  updateTabByPath(latest.node.path, (item) => ({
                    ...item,
                    missingOnDisk: undefined,
                  }));
                }
                continue;
              }
              if (latest.externalChange || latest.missingOnDisk || latest.dismissedExternalChange) {
                updateTabByPath(latest.node.path, (item) => ({
                  ...item,
                  externalChange: undefined,
                  dismissedExternalChange: undefined,
                  missingOnDisk: undefined,
                }));
              }
              continue;
            }

            const prevActive = latest.xlsxWorkbook?.activeSheet;
            const targetSheet =
              parsedWb.sheets.find((s) => s.name === prevActive) ??
              parsedWb.sheets[0] ?? { name: "Sheet1", csv: "" };

            const shouldRebaseXlsxFromMissing = (item: OpenTab): boolean => {
              if (!item.missingOnDisk || isTabContentDirty(item)) return false;
              if (item.xlsxWorkbook) {
                return !areXlsxSheetsEqual(mergeActiveXlsxSheets(item), parsedWb.sheets);
              }
              return targetSheet.csv !== item.content;
            };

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
                dismissedExternalChange: undefined,
                missingOnDisk: undefined,
              }));
              if (
                samePath(latest.node.path, activeTabPath) ||
                isPathInComparePair(comparePair, latest.node.path)
              ) {
                reloadedVisible = true;
              }
            } else {
              if (
                latest.dismissedExternalChange?.kind === "modified" &&
                latest.dismissedExternalChange.xlsxSignature === xlsxSignature
              ) {
                if (latest.externalChange !== undefined || latest.missingOnDisk) {
                  updateTabByPath(latest.node.path, (item) => {
                    const rebase = shouldRebaseXlsxFromMissing(item);
                    return {
                      ...item,
                      ...(rebase
                        ? {
                            savedContent: targetSheet.csv,
                            savedXlsxWorkbook: {
                              sheets: parsedWb.sheets.map((s) => ({ ...s })),
                              activeSheet: targetSheet.name,
                            },
                          }
                        : {}),
                      externalChange: undefined,
                      missingOnDisk: undefined,
                    };
                  });
                }
                continue;
              }
              updateTabByPath(latest.node.path, (item) => {
                const rebase = shouldRebaseXlsxFromMissing(item);
                return {
                  ...item,
                  ...(rebase
                    ? {
                        savedContent: targetSheet.csv,
                        savedXlsxWorkbook: {
                          sheets: parsedWb.sheets.map((s) => ({ ...s })),
                          activeSheet: targetSheet.name,
                        },
                      }
                    : {}),
                  missingOnDisk: undefined,
                  dismissedExternalChange:
                    item.dismissedExternalChange?.kind === "deleted"
                      ? undefined
                      : item.dismissedExternalChange,
                  externalChange: {
                    kind: "modified",
                    diskContent: targetSheet.csv,
                    xlsxSignature,
                  },
                };
              });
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
          if (isStaleRead()) continue;
          // Preserve raw text verbatim (never JSON.parse/stringify on reload so 64-bit Snowflake IDs & CRLF stay intact)
          const nextNormalized = decoded.content;
          const byteSize = decoded.byteSize ?? estimateUtf8Bytes(nextNormalized);
          const latest = tabsRef.current.find((item) => samePath(item.node.path, tab.node.path));
          if (!latest || isSelfSavingNow(latest.node.path)) continue;

          const latestSavedEncoding = latest.savedEncoding ?? "utf-8";
          if (
            nextNormalized === latest.savedContent &&
            isEncodingEquivalentForContent(nextNormalized, decoded.encoding, latestSavedEncoding)
          ) {
            const matchesActiveModifiedBanner =
              latest.externalChange?.kind === "modified" &&
              latest.externalChange.diskContent === nextNormalized &&
              isEncodingEquivalentForContent(
                nextNormalized,
                decoded.encoding,
                latest.externalChange.diskEncoding ?? "utf-8",
              );
            if (matchesActiveModifiedBanner) {
              if (latest.missingOnDisk) {
                updateTabByPath(latest.node.path, (item) => ({
                  ...item,
                  missingOnDisk: undefined,
                }));
              }
              continue;
            }
            if (latest.externalChange || latest.missingOnDisk || latest.dismissedExternalChange) {
              updateTabByPath(latest.node.path, (item) => ({
                ...item,
                externalChange: undefined,
                dismissedExternalChange: undefined,
                missingOnDisk: undefined,
              }));
            }
            continue;
          }

          const shouldRebaseTextFromMissing = (item: OpenTab): boolean => {
            if (!item.missingOnDisk || isTabContentDirty(item)) return false;
            return !(
              nextNormalized === item.content &&
              isEncodingEquivalentForContent(
                nextNormalized,
                decoded.encoding,
                item.encoding ?? "utf-8",
              )
            );
          };

          if (!isTabDirty(latest)) {
            updateTabByPath(latest.node.path, (item) => ({
              ...item,
              content: nextNormalized,
              savedContent: nextNormalized,
              encoding: decoded.encoding,
              savedEncoding: decoded.encoding,
              byteSize,
              externalChange: undefined,
              dismissedExternalChange: undefined,
              missingOnDisk: undefined,
            }));
            if (
              samePath(latest.node.path, activeTabPath) ||
              isPathInComparePair(comparePair, latest.node.path)
            ) {
              reloadedVisible = true;
            }
          } else {
            if (
              latest.dismissedExternalChange?.kind === "modified" &&
              latest.dismissedExternalChange.diskContent === nextNormalized &&
              isEncodingEquivalentForContent(
                nextNormalized,
                decoded.encoding,
                latest.dismissedExternalChange.diskEncoding ?? "utf-8",
              )
            ) {
              if (latest.externalChange !== undefined || latest.missingOnDisk) {
                updateTabByPath(latest.node.path, (item) => {
                  const rebase = shouldRebaseTextFromMissing(item);
                  return {
                    ...item,
                    ...(rebase
                      ? {
                          savedContent: nextNormalized,
                          savedEncoding: decoded.encoding,
                        }
                      : {}),
                    externalChange: undefined,
                    missingOnDisk: undefined,
                  };
                });
              }
              continue;
            }
            updateTabByPath(latest.node.path, (item) => {
              const rebase = shouldRebaseTextFromMissing(item);
              return {
                ...item,
                ...(rebase
                  ? {
                      savedContent: nextNormalized,
                      savedEncoding: decoded.encoding,
                    }
                  : {}),
                missingOnDisk: undefined,
                dismissedExternalChange:
                  item.dismissedExternalChange?.kind === "deleted"
                    ? undefined
                    : item.dismissedExternalChange,
                externalChange: {
                  kind: "modified",
                  diskContent: nextNormalized,
                  diskEncoding: decoded.encoding,
                },
              };
            });
          }
        } catch (reason) {
          if (isStaleRead()) continue;
          if (!isLikelyMissingFileError(reason)) continue;
          const latest = tabsRef.current.find((item) => samePath(item.node.path, tab.node.path));
          if (!latest || isSelfSavingNow(latest.node.path)) continue;
          if (latest.missingOnDisk || latest.dismissedExternalChange?.kind === "deleted") {
            continue;
          }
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
    if (!isDesktopRuntime()) return;
    if (!root || isVirtualSandboxPath(root)) {
      void unwatchWorkspace().catch(() => {});
      return;
    }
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
    };
  }, [root, rootRef]);

  useEffect(() => {
    return () => {
      if (isDesktopRuntime()) {
        void unwatchWorkspace().catch(() => {});
      }
    };
  }, []);
}
