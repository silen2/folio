import type { ComparePair, OpenTab, XlsxWorkbookSheet } from "../types/workspace";

declare module "../types/workspace" {
  interface OpenTab {
    /** True when a previously clean, missing-on-disk tab reappeared on disk with divergent content. */
    diskDivergedFromClean?: boolean;
  }
}

export function mergeActiveXlsxSheets(tab: OpenTab): XlsxWorkbookSheet[] {
  if (!tab.xlsxWorkbook) return [];
  const activeName = tab.xlsxWorkbook.activeSheet;
  return tab.xlsxWorkbook.sheets.map((s) =>
    s.name === activeName ? { ...s, csv: tab.content } : s,
  );
}

function areFormulaMapsEqual(
  a?: Record<string, string>,
  b?: Record<string, string>,
): boolean {
  const keysA = a ? Object.keys(a) : [];
  const keysB = b ? Object.keys(b) : [];
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (a![k] !== b?.[k]) return false;
  }
  return true;
}

export function areXlsxSheetsEqual(
  a: readonly XlsxWorkbookSheet[],
  b: readonly XlsxWorkbookSheet[],
  options?: { includeFormulas?: boolean },
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const csvA = (a[i]?.csv ?? "").replace(/\r\n/g, "\n");
    const csvB = (b[i]?.csv ?? "").replace(/\r\n/g, "\n");
    if (a[i]?.name !== b[i]?.name || csvA !== csvB) {
      return false;
    }
    if (options?.includeFormulas && !areFormulaMapsEqual(a[i]?.formulas, b[i]?.formulas)) {
      return false;
    }
  }
  return true;
}

/**
 * Checks whether in-memory document content/encoding (or any `.xlsx` worksheet)
 * differs from the last saved disk baseline, independent of `missingOnDisk`.
 */
export function isTabContentDirty(tab: OpenTab): boolean {
  if (tab.xlsxWorkbook && tab.savedXlsxWorkbook) {
    const currentSheets = mergeActiveXlsxSheets(tab);
    return !areXlsxSheetsEqual(currentSheets, tab.savedXlsxWorkbook.sheets);
  }
  return (
    tab.content !== tab.savedContent ||
    (tab.encoding ?? "utf-8") !== (tab.savedEncoding ?? "utf-8")
  );
}

/**
 * Single authoritative dirty-state check across all document formats:
 * - Missing-on-disk tabs whose content the user chose to keep remain dirty
 * - Previously clean tabs whose disk file reappeared with divergent content remain dirty
 *   until saved, reloaded, or restored back to the original baseline
 * - Multi-sheet `.xlsx` compares EVERY sheet against `savedXlsxWorkbook`
 * - Text formats compare `content` AND `encoding`
 */
export function isTabDirty(tab: OpenTab): boolean {
  return Boolean(tab.missingOnDisk || tab.diskDivergedFromClean) || isTabContentDirty(tab);
}

export function isPathInComparePair(
  pair: ComparePair | null,
  path: string | undefined,
): boolean {
  return Boolean(pair && path && (pair[0] === path || pair[1] === path));
}

export function canStartCompare(tabs: OpenTab[], targetPath: string): boolean {
  if (tabs.length < 2) return false;
  const target = tabs.find((tab) => tab.node.path === targetPath);
  if (!target) return false;
  if (target.node.extension === "md") {
    return target.viewMode === "preview";
  }
  return Boolean(target.node.extension);
}

export function resolveComparePair(
  tabs: OpenTab[],
  targetPath: string,
): ComparePair | null {
  if (tabs.length < 2) return null;
  const index = tabs.findIndex((tab) => tab.node.path === targetPath);
  if (index < 0) return null;
  if (index < tabs.length - 1) {
    return [tabs[index].node.path, tabs[index + 1].node.path];
  }
  return [tabs[index - 1].node.path, tabs[index].node.path];
}

export function getValidCompareTabs(
  tabs: OpenTab[],
  pair: ComparePair | null,
): [OpenTab, OpenTab] | null {
  if (!pair || pair[0] === pair[1]) return null;
  const left = tabs.find((tab) => tab.node.path === pair[0]);
  const right = tabs.find((tab) => tab.node.path === pair[1]);
  if (!left || !right) return null;
  return [left, right];
}

/**
 * Reorders tabs via drag-and-drop while keeping pinned tabs grouped on the left
 * and unpinned tabs on the right.
 */
export function reorderTabs(
  tabs: OpenTab[],
  fromPath: string,
  toPath: string,
  placement?: "before" | "after",
): OpenTab[] {
  if (fromPath === toPath) return tabs;
  const fromIdx = tabs.findIndex((tab) => tab.node.path === fromPath);
  const toIdx = tabs.findIndex((tab) => tab.node.path === toPath);
  if (fromIdx < 0 || toIdx < 0) return tabs;

  const moving = tabs[fromIdx];
  const isPinned = Boolean(moving.pinned);
  const next = tabs.slice();
  next.splice(fromIdx, 1);

  const pinnedCount = next.filter((tab) => tab.pinned).length;
  let insertAt = next.findIndex((tab) => tab.node.path === toPath);
  if (insertAt < 0) return tabs;
  if (placement === "after" || (placement === undefined && fromIdx < toIdx)) {
    insertAt += 1;
  }

  // Clamp within pinned or unpinned section
  if (isPinned) {
    insertAt = Math.max(0, Math.min(insertAt, pinnedCount));
  } else {
    insertAt = Math.max(pinnedCount, Math.min(insertAt, next.length));
  }

  next.splice(insertAt, 0, moving);
  return next;
}

/**
 * Arranges two tabs so they sit strictly adjacent in the tab strip (respecting pinned-left grouping)
 * and returns the ordered ComparePair matching their visual left-to-right positions.
 */
export function arrangeTabsForCompare(
  tabs: OpenTab[],
  targetPath: string,
  draggedPath: string,
): { tabs: OpenTab[]; pair: ComparePair } | null {
  if (!targetPath || !draggedPath || targetPath === draggedPath) return null;
  const targetTab = tabs.find((tab) => tab.node.path === targetPath);
  const draggedTab = tabs.find((tab) => tab.node.path === draggedPath);
  if (!targetTab || !draggedTab) return null;

  const targetPinned = Boolean(targetTab.pinned);
  const draggedPinned = Boolean(draggedTab.pinned);

  if (targetPinned === draggedPinned) {
    const rest = tabs.filter(
      (tab) => tab.node.path !== targetPath && tab.node.path !== draggedPath,
    );
    const targetIdxInOrig = tabs.findIndex((tab) => tab.node.path === targetPath);
    const pinnedRestCount = rest.filter((tab) => tab.pinned).length;
    // Count how many remaining tabs appeared before targetTab
    let insertAt = 0;
    for (let i = 0; i < targetIdxInOrig; i += 1) {
      const p = tabs[i].node.path;
      if (p !== targetPath && p !== draggedPath) insertAt += 1;
    }
    if (targetPinned) {
      insertAt = Math.max(0, Math.min(insertAt, pinnedRestCount));
    } else {
      insertAt = Math.max(pinnedRestCount, Math.min(insertAt, rest.length));
    }
    const next = rest.slice();
    next.splice(insertAt, 0, targetTab, draggedTab);
    return { tabs: next, pair: [targetPath, draggedPath] };
  }

  // One pinned, one unpinned: place them back-to-back across the pinned/unpinned boundary
  const pinnedTab = targetPinned ? targetTab : draggedTab;
  const unpinnedTab = targetPinned ? draggedTab : targetTab;
  const otherPinned = tabs.filter(
    (tab) => Boolean(tab.pinned) && tab.node.path !== pinnedTab.node.path,
  );
  const otherUnpinned = tabs.filter(
    (tab) => !tab.pinned && tab.node.path !== unpinnedTab.node.path,
  );
  return {
    tabs: [...otherPinned, pinnedTab, unpinnedTab, ...otherUnpinned],
    pair: [pinnedTab.node.path, unpinnedTab.node.path],
  };
}

/**
 * Toggles a tab's pinned state and moves it cleanly to the boundary of the pinned group.
 */
export function toggleTabPinned(tabs: OpenTab[], targetPath: string): OpenTab[] {
  const idx = tabs.findIndex((tab) => tab.node.path === targetPath);
  if (idx < 0) return tabs;
  const target = tabs[idx];
  const nextPinned = !target.pinned;
  const updated: OpenTab = { ...target, pinned: nextPinned };

  const rest = tabs.filter((tab) => tab.node.path !== targetPath);
  const pinnedTabs = rest.filter((tab) => tab.pinned);
  const unpinnedTabs = rest.filter((tab) => !tab.pinned);

  return nextPinned
    ? [...pinnedTabs, updated, ...unpinnedTabs]
    : [...pinnedTabs, updated, ...unpinnedTabs];
}

export function getClosableOtherTabPaths(tabs: OpenTab[], keepPath: string): string[] {
  return tabs
    .filter((tab) => tab.node.path !== keepPath && !tab.pinned)
    .map((tab) => tab.node.path);
}

export function getClosableAllTabPaths(tabs: OpenTab[]): string[] {
  const unpinned = tabs.filter((tab) => !tab.pinned).map((tab) => tab.node.path);
  return unpinned.length > 0 ? unpinned : tabs.map((tab) => tab.node.path);
}
