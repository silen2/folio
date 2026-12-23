import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  AlignLeft,
  ArrowLeftRight,
  Braces,
  Columns2,
  FileText,
  Pin,
  Table,
  Unlink2,
  X,
} from "lucide-react";
import type { ComparePair, FileKind, OpenTab } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { isTabDirty } from "../../lib/tabs";

export type TabDropPlacement = "before" | "after";

export interface TabBarProps {
  tabs: OpenTab[];
  activePath?: string;
  comparePair?: ComparePair | null;
  onSelectTab: (path: string) => void;
  onCloseTab: (path: string) => void;
  onReorderTabs?: (fromPath: string, toPath: string, placement?: TabDropPlacement) => void;
  onMergeCompareTabs?: (targetPath: string, draggedPath: string) => void;
  onSwapComparePanes?: () => void;
  onDetachCompareTab?: (path: string, side?: "left" | "right") => void;
  onExitCompare?: () => void;
  onTogglePinTab?: (path: string) => void;
  onOpenTabMenu?: (path: string, x: number, y: number) => void;
  t: Translator;
}

type TabDropMode = "before" | "after" | "merge" | "swap" | "detach";

interface TabDropTarget {
  targetPath: string;
  mode: TabDropMode;
  detachSide?: "left" | "right";
}

interface ActiveTabDrag {
  sourcePath: string;
  x: number;
  y: number;
  dropTarget: TabDropTarget | null;
}

interface PendingDragSession {
  sourcePath: string;
  pointerId: number;
  captureEl: HTMLElement | null;
  startX: number;
  startY: number;
  active: boolean;
  dropTarget: TabDropTarget | null;
}

const DRAG_THRESHOLD_PX = 5;

function TabKindIcon({ kind }: { kind?: FileKind }) {
  if (kind === "md") return <FileText size={13} strokeWidth={1.9} />;
  if (kind === "json") return <Braces size={13} strokeWidth={1.9} />;
  if (kind === "csv") return <Table size={13} strokeWidth={1.9} />;
  return <AlignLeft size={13} strokeWidth={1.9} />;
}

function isSameComparePair(
  pair: ComparePair | null,
  a: string,
  b: string,
): boolean {
  if (!pair) return false;
  return (pair[0] === a && pair[1] === b) || (pair[0] === b && pair[1] === a);
}

function isPathInPair(pair: ComparePair | null, path: string): boolean {
  return Boolean(pair && (pair[0] === path || pair[1] === path));
}

export function TabBar({
  tabs,
  activePath,
  comparePair = null,
  onSelectTab,
  onCloseTab,
  onReorderTabs,
  onMergeCompareTabs,
  onSwapComparePanes,
  onDetachCompareTab,
  onExitCompare,
  onTogglePinTab,
  onOpenTabMenu,
  t,
}: TabBarProps) {
  const [dragState, setDragState] = useState<ActiveTabDrag | null>(null);
  const tabBarRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const splitGroupRef = useRef<HTMLDivElement | null>(null);
  const tabElMapRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const sessionRef = useRef<PendingDragSession | null>(null);
  const suppressClickRef = useRef<{ path: string; until: number } | null>(null);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  // Keep latest props accessible to window pointer listeners without stale closures
  const latestRef = useRef({
    tabs,
    activePath,
    comparePair,
    onReorderTabs,
    onMergeCompareTabs,
    onSwapComparePanes,
    onDetachCompareTab,
  });
  latestRef.current = {
    tabs,
    activePath,
    comparePair,
    onReorderTabs,
    onMergeCompareTabs,
    onSwapComparePanes,
    onDetachCompareTab,
  };

  const endDragSession = useCallback(() => {
    const prev = sessionRef.current;
    if (prev?.captureEl) {
      try {
        prev.captureEl.releasePointerCapture?.(prev.pointerId);
      } catch {
        // Ignore if pointer capture was already released
      }
    }
    cleanupListenersRef.current?.();
    cleanupListenersRef.current = null;
    sessionRef.current = null;
    document.body.style.userSelect = "";
    document.body.style.cursor = "";
    setDragState(null);
  }, []);

  useEffect(() => {
    return () => {
      endDragSession();
    };
  }, [endDragSession]);

  const computeDropTarget = useCallback(
    (clientX: number, clientY: number, sourcePath: string): TabDropTarget | null => {
      const {
        tabs: currentTabs,
        activePath: currActivePath,
        comparePair: currComparePair,
        onMergeCompareTabs: mergeCb,
        onSwapComparePanes: swapCb,
        onDetachCompareTab: detachCb,
      } = latestRef.current;

      const sourceIdx = currentTabs.findIndex((item) => item.node.path === sourcePath);
      if (sourceIdx < 0) return null;

      const sourceInCompare = isPathInPair(currComparePair, sourcePath);
      const groupRect = sourceInCompare ? splitGroupRef.current?.getBoundingClientRect() : null;

      const isNoOpReorder = (targetPath: string, mode: "before" | "after"): boolean => {
        const targetIdx = currentTabs.findIndex((item) => item.node.path === targetPath);
        if (targetIdx < 0 || targetIdx === sourceIdx) return true;
        if (mode === "before" && targetIdx === sourceIdx + 1) return true;
        if (mode === "after" && targetIdx === sourceIdx - 1) return true;
        return false;
      };

      const makeDetachTarget = (): TabDropTarget | null => {
        if (!sourceInCompare || !detachCb || !groupRect) return null;
        const outsideX = clientX < groupRect.left - 8 || clientX > groupRect.right + 8;
        const outsideY = clientY < groupRect.top - 14 || clientY > groupRect.bottom + 14;
        if (!outsideX && !outsideY) return null;
        const midX = (groupRect.left + groupRect.right) / 2;
        return {
          targetPath: sourcePath,
          mode: "detach",
          detachSide: clientX < midX ? "left" : "right",
        };
      };

      const barRect = tabBarRef.current?.getBoundingClientRect();
      const scrollRect = scrollRef.current?.getBoundingClientRect() ?? barRect;
      const hasHorizontalBounds = Boolean(scrollRect && scrollRect.width > 0);
      const inTabBand =
        barRect &&
        clientY >= barRect.top - 48 &&
        clientY <= barRect.bottom + 84 &&
        (!hasHorizontalBounds ||
          (scrollRect &&
            clientX >= scrollRect.left - 16 &&
            clientX <= scrollRect.right + 16));

      if (inTabBand) {
        const entries: Array<{ path: string; rect: DOMRect }> = [];
        for (const tab of currentTabs) {
          const el = tabElMapRef.current.get(tab.node.path);
          if (el) {
            const rect = el.getBoundingClientRect();
            // Skip tabs scrolled completely outside the visible tab strip
            if (
              hasHorizontalBounds &&
              scrollRect &&
              (rect.right <= scrollRect.left + 4 || rect.left >= scrollRect.right - 4)
            ) {
              continue;
            }
            entries.push({ path: tab.node.path, rect });
          }
        }
        entries.sort((a, b) => a.rect.left - b.rect.left);

        // If dragged tab belongs to a split group and cursor moved vertically clear of the tab strip,
        // prefer detaching cleanly instead of accidentally snapping back onto a tab horizontally.
        if (
          sourceInCompare &&
          detachCb &&
          groupRect &&
          (clientY > groupRect.bottom + 18 || clientY < groupRect.top - 18)
        ) {
          return makeDetachTarget();
        }

        const pairIndices = currComparePair
          ? [
              currentTabs.findIndex((t) => t.node.path === currComparePair[0]),
              currentTabs.findIndex((t) => t.node.path === currComparePair[1]),
            ]
          : [-1, -1];
        const hasAdjacentComparePair =
          pairIndices[0] >= 0 &&
          pairIndices[1] >= 0 &&
          Math.abs(pairIndices[0] - pairIndices[1]) === 1;
        // Match visual left/right inside `.tab-split-group` (`comparePair[0]` is always rendered on the left),
        // while keeping underlying array bounds (`minPairIdx`/`maxPairIdx`) for no-op adjacency checks.
        const minPairIdx = hasAdjacentComparePair ? Math.min(pairIndices[0], pairIndices[1]) : -1;
        const maxPairIdx = hasAdjacentComparePair ? Math.max(pairIndices[0], pairIndices[1]) : -1;
        const pairFirstPath =
          hasAdjacentComparePair && currComparePair ? currComparePair[0] : null;
        const pairLastPath =
          hasAdjacentComparePair && currComparePair ? currComparePair[1] : null;
        const pairFirstTab = hasAdjacentComparePair ? currentTabs[minPairIdx] : null;
        const pairSecondTab = hasAdjacentComparePair ? currentTabs[maxPairIdx] : null;
        const pairStraddlesPinBoundary = Boolean(
          pairFirstTab &&
            pairSecondTab &&
            Boolean(pairFirstTab.pinned) !== Boolean(pairSecondTab.pinned),
        );
        const sourceTabObj = currentTabs.find((t) => t.node.path === sourcePath);

        const resolveBoundaryReorder = (
          targetPath: string,
          mode: "before" | "after",
          cursorX: number,
        ): TabDropTarget | null => {
          if (
            !sourceInCompare &&
            hasAdjacentComparePair &&
            pairFirstPath &&
            pairLastPath &&
            isPathInPair(currComparePair, targetPath)
          ) {
            const capsuleRect = splitGroupRef.current?.getBoundingClientRect();
            const placeBeforeCapsule = capsuleRect
              ? cursorX < (capsuleRect.left + capsuleRect.right) / 2
              : mode === "before";
            // Suppress drops that would clamp an unrelated tab across a [pinned, unpinned] split capsule
            if (pairStraddlesPinBoundary) {
              const sourceIsPinned = Boolean(sourceTabObj?.pinned);
              if (placeBeforeCapsule && !sourceIsPinned) return null;
              if (!placeBeforeCapsule && sourceIsPinned) return null;
            }
            const boundaryPath = placeBeforeCapsule ? pairFirstPath : pairLastPath;
            const boundaryMode: "before" | "after" = placeBeforeCapsule ? "before" : "after";
            const boundaryTab = currentTabs.find((t) => t.node.path === boundaryPath);
            if (boundaryTab && Boolean(sourceTabObj?.pinned) !== Boolean(boundaryTab.pinned)) {
              return null;
            }
            // Check adjacency against the capsule's array start/end so swapped capsules never show phantom indicators
            if (placeBeforeCapsule && sourceIdx === minPairIdx - 1) return null;
            if (!placeBeforeCapsule && sourceIdx === maxPairIdx + 1) return null;
            return { targetPath: boundaryPath, mode: boundaryMode };
          }
          // `reorderTabs` strictly keeps pinned tabs on the left and unpinned tabs on the right;
          // suppress cross-pin reorder indicators everywhere (non-compare strips & split capsules).
          const targetTabObj = currentTabs.find((t) => t.node.path === targetPath);
          if (targetTabObj && Boolean(sourceTabObj?.pinned) !== Boolean(targetTabObj.pinned)) {
            return null;
          }
          return isNoOpReorder(targetPath, mode) ? null : { targetPath, mode };
        };

        for (const entry of entries) {
          if (clientX >= entry.rect.left && clientX <= entry.rect.right) {
            if (entry.path === sourcePath) return null;
            const width = Math.max(1, entry.rect.width);
            const ratio = (clientX - entry.rect.left) / width;
            const inCenterZone = ratio >= 0.26 && ratio <= 0.74;
            if (inCenterZone) {
              if (isSameComparePair(currComparePair, sourcePath, entry.path)) {
                if (swapCb) return { targetPath: entry.path, mode: "swap" };
              } else if (mergeCb) {
                return { targetPath: entry.path, mode: "merge" };
              }
            }
            const mode: "before" | "after" = ratio < 0.5 ? "before" : "after";
            return resolveBoundaryReorder(entry.path, mode, clientX) ?? makeDetachTarget();
          }
        }

        // Pointer is in a gap or beyond the first/last tab inside the tab bar band
        const firstRight = entries.find((e) => e.rect.left > clientX);
        if (firstRight) {
          if (
            firstRight.path !== sourcePath &&
            !isSameComparePair(currComparePair, sourcePath, firstRight.path)
          ) {
            const resolved = resolveBoundaryReorder(firstRight.path, "before", clientX);
            if (resolved) return resolved;
          }
          return makeDetachTarget();
        }
        const lastEntry = entries[entries.length - 1];
        if (lastEntry && clientX > lastEntry.rect.right) {
          if (
            lastEntry.path !== sourcePath &&
            !isSameComparePair(currComparePair, sourcePath, lastEntry.path)
          ) {
            const resolved = resolveBoundaryReorder(lastEntry.path, "after", clientX);
            if (resolved) return resolved;
          }
          return makeDetachTarget();
        }
        return makeDetachTarget();
      }

      // Dragging a tab out of a split group downward into the canvas detaches it cleanly
      if (sourceInCompare && detachCb) {
        return makeDetachTarget();
      }

      // Dragging an inactive tab directly down onto the active editor viewport merges it into Split Compare
      if (mergeCb && currActivePath && currActivePath !== sourcePath) {
        const viewportEl = document.querySelector<HTMLElement>(".editor-content-viewport");
        const vpRect = viewportEl?.getBoundingClientRect();
        if (
          vpRect &&
          clientX >= vpRect.left &&
          clientX <= vpRect.right &&
          clientY >= vpRect.top &&
          clientY <= vpRect.bottom
        ) {
          if (isSameComparePair(currComparePair, sourcePath, currActivePath)) {
            return swapCb ? { targetPath: currActivePath, mode: "swap" } : null;
          }
          return { targetPath: currActivePath, mode: "merge" };
        }
      }

      return null;
    },
    [],
  );

  const canDragTabs = Boolean(onReorderTabs || onMergeCompareTabs || onDetachCompareTab);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>, path: string) => {
    if (!canDragTabs) return;
    if (event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest(".tab-close, .tab-pin-btn, .tab-split-badge")) return;

    endDragSession();

    const captureEl = event.currentTarget;

    const session: PendingDragSession = {
      sourcePath: path,
      pointerId: event.pointerId,
      captureEl,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      dropTarget: null,
    };
    sessionRef.current = session;

    const finishDrag = (commitDrop: boolean) => {
      const curr = sessionRef.current;
      if (!curr) {
        endDragSession();
        return;
      }
      const wasActive = curr.active;
      const sourcePath = curr.sourcePath;
      const dropTarget = curr.dropTarget;
      endDragSession();

      if (!wasActive) return;
      suppressClickRef.current = { path: sourcePath, until: Date.now() + 120 };

      if (!commitDrop || !dropTarget) return;
      const {
        onReorderTabs: reorderCb,
        onMergeCompareTabs: mergeCb,
        onSwapComparePanes: swapCb,
        onDetachCompareTab: detachCb,
      } = latestRef.current;

      if (dropTarget.mode === "merge") {
        mergeCb?.(dropTarget.targetPath, sourcePath);
      } else if (dropTarget.mode === "swap") {
        swapCb?.();
      } else if (dropTarget.mode === "detach") {
        detachCb?.(sourcePath, dropTarget.detachSide);
      } else {
        reorderCb?.(sourcePath, dropTarget.targetPath, dropTarget.mode);
      }
    };

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const curr = sessionRef.current;
      if (!curr || moveEvent.pointerId !== curr.pointerId) return;
      // If left mouse button was released outside the frameless window without pointerup,
      // abort cleanly as soon as the pointer re-enters instead of sticking in drag mode.
      if (moveEvent.pointerType === "mouse" && (moveEvent.buttons & 1) === 0) {
        finishDrag(false);
        return;
      }
      const dx = moveEvent.clientX - curr.startX;
      const dy = moveEvent.clientY - curr.startY;
      if (!curr.active) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
        curr.active = true;
        try {
          curr.captureEl?.setPointerCapture?.(curr.pointerId);
        } catch {
          // Ignore synthetic/JSDOM pointer events without active pointerId
        }
        document.body.style.userSelect = "none";
        document.body.style.cursor = "grabbing";
      }

      // Auto-scroll overflowed tab bar near horizontal edges
      const scroller = scrollRef.current;
      if (scroller) {
        const sRect = scroller.getBoundingClientRect();
        if (moveEvent.clientX < sRect.left + 28) {
          scroller.scrollLeft -= 12;
        } else if (moveEvent.clientX > sRect.right - 28) {
          scroller.scrollLeft += 12;
        }
      }

      const dropTarget = computeDropTarget(
        moveEvent.clientX,
        moveEvent.clientY,
        curr.sourcePath,
      );
      curr.dropTarget = dropTarget;
      setDragState({
        sourcePath: curr.sourcePath,
        x: moveEvent.clientX,
        y: moveEvent.clientY,
        dropTarget,
      });
    };

    const handlePointerUp = (upEvent: PointerEvent) => {
      const curr = sessionRef.current;
      if (!curr || upEvent.pointerId !== curr.pointerId) return;
      // Ignore secondary-button releases while primary drag is active
      if (upEvent.button !== 0 && upEvent.button !== -1) return;
      finishDrag(true);
    };

    const handleKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === "Escape" && sessionRef.current?.active) {
        keyEvent.preventDefault();
        keyEvent.stopPropagation();
        finishDrag(false);
      }
    };

    const handleCancel = () => {
      finishDrag(false);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handleCancel);
    window.addEventListener("blur", handleCancel);
    window.addEventListener("keydown", handleKeyDown, true);

    cleanupListenersRef.current = () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handleCancel);
      window.removeEventListener("blur", handleCancel);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  };

  if (tabs.length === 0) return null;

  const handleMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    if (event.button === 1) {
      // Prevent Windows/Chromium middle-click auto-scroll circle
      event.preventDefault();
    }
  };

  const handleAuxClick = (event: MouseEvent<HTMLDivElement>, tab: OpenTab) => {
    if (event.button === 1) {
      event.preventDefault();
      event.stopPropagation();
      if (!tab.pinned) {
        onCloseTab(tab.node.path);
      }
    }
  };

  const handleContextMenu = (event: MouseEvent<HTMLDivElement>, path: string) => {
    if (sessionRef.current?.active) {
      event.preventDefault();
      event.stopPropagation();
      endDragSession();
      return;
    }
    if (!onOpenTabMenu) return;
    event.preventDefault();
    event.stopPropagation();
    onOpenTabMenu(path, event.clientX, event.clientY);
  };

  const draggingPath = dragState?.sourcePath ?? null;
  const activeDrop = dragState?.dropTarget ?? null;
  const isDetachingSplit = activeDrop?.mode === "detach";
  const draggingTab = draggingPath
    ? tabs.find((tab) => tab.node.path === draggingPath) ?? null
    : null;

  const renderTabInner = (tab: OpenTab, isActive: boolean, inSplitGroup = false) => {
    const isDirty = isTabDirty(tab);
    const isPinned = Boolean(tab.pinned);
    const isDragging = draggingPath === tab.node.path;
    const isDropBefore =
      activeDrop?.targetPath === tab.node.path && activeDrop.mode === "before";
    const isDropAfter =
      activeDrop?.targetPath === tab.node.path && activeDrop.mode === "after";
    const isMergeTarget =
      activeDrop?.targetPath === tab.node.path &&
      (activeDrop.mode === "merge" || activeDrop.mode === "swap");

    return (
      <div
        key={tab.node.path}
        ref={(el) => {
          if (el) {
            tabElMapRef.current.set(tab.node.path, el);
          } else {
            tabElMapRef.current.delete(tab.node.path);
          }
        }}
        data-tab-path={tab.node.path}
        className={`${inSplitGroup ? "tab-split-half" : "tab-item"} ${isActive ? "is-active" : ""} ${isDirty ? "is-dirty" : ""} ${isPinned ? "is-pinned" : ""} ${isDragging ? "is-dragging" : ""} ${isDropBefore ? "is-drop-before" : ""} ${isDropAfter ? "is-drop-after" : ""} ${isMergeTarget ? "is-merge-target" : ""}`}
        onPointerDown={(event) => handlePointerDown(event, tab.node.path)}
        onMouseDown={handleMouseDown}
        onAuxClick={(event) => handleAuxClick(event, tab)}
        onContextMenu={(event) => handleContextMenu(event, tab.node.path)}
      >
        <button
          type="button"
          role="tab"
          aria-selected={isActive}
          className="tab-trigger"
          title={tab.node.path}
          onClick={(event) => {
            const suppressed = suppressClickRef.current;
            if (suppressed && suppressed.path === tab.node.path && Date.now() < suppressed.until) {
              event.preventDefault();
              event.stopPropagation();
              suppressClickRef.current = null;
              return;
            }
            suppressClickRef.current = null;
            onSelectTab(tab.node.path);
          }}
        >
          <span className={`tree-icon kind-${tab.node.extension ?? "text"}`}>
            <TabKindIcon kind={tab.node.extension} />
          </span>
          <span className="tab-label">{tab.node.name}</span>
        </button>

        {isPinned ? (
          <button
            type="button"
            className="tab-pin-btn"
            title={t("取消固定标签页")}
            aria-label={`${t("取消固定标签页")} ${tab.node.name}`}
            onClick={(event) => {
              event.stopPropagation();
              onTogglePinTab?.(tab.node.path);
            }}
          >
            {isDirty ? <span className="tab-dirty-dot" aria-hidden="true" /> : null}
            <Pin size={11.5} strokeWidth={2.1} />
          </button>
        ) : (
          <button
            type="button"
            className="tab-close"
            title={t("关闭标签页")}
            aria-label={`${t("关闭标签页")} ${tab.node.name}`}
            onClick={(event) => {
              event.stopPropagation();
              onCloseTab(tab.node.path);
            }}
          >
            {isDirty ? (
              <>
                <span className="tab-dirty-dot" aria-hidden="true" />
                <X size={12} strokeWidth={2.1} className="tab-close-icon" />
              </>
            ) : (
              <X size={12} strokeWidth={2.1} />
            )}
          </button>
        )}
      </div>
    );
  };

  const items: ReactNode[] = [];
  for (let i = 0; i < tabs.length; i += 1) {
    const tab = tabs[i];
    const next = tabs[i + 1];
    const isMergedPairStart = Boolean(
      comparePair &&
        next &&
        ((tab.node.path === comparePair[0] && next.node.path === comparePair[1]) ||
          (tab.node.path === comparePair[1] && next.node.path === comparePair[0])),
    );

    if (isMergedPairStart && next && comparePair) {
      // Keep visual left/right inside the split capsule strictly synced with comparePair [left, right]
      const leftItem = tab.node.path === comparePair[0] ? tab : next;
      const rightItem = tab.node.path === comparePair[0] ? next : tab;
      const leftActive = leftItem.node.path === activePath;
      const rightActive = rightItem.node.path === activePath;
      const groupActive = leftActive || rightActive;
      items.push(
        <div
          key={`split:${leftItem.node.path}|${rightItem.node.path}`}
          ref={splitGroupRef}
          className={`tab-split-group ${groupActive ? "is-active" : ""} ${isDetachingSplit ? "is-detaching" : ""}`}
          data-testid="tab-split-group"
        >
          <button
            type="button"
            className="tab-split-badge"
            title={`${t("取消分页对比")} (Ctrl+\\)`}
            aria-label={t("取消分页对比")}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              onExitCompare?.();
            }}
          >
            <Columns2 size={11.5} strokeWidth={2} className="tab-split-badge-default" />
            <Unlink2 size={11.5} strokeWidth={2.1} className="tab-split-badge-unlink" />
          </button>
          {renderTabInner(leftItem, leftActive, true)}
          <span className="tab-split-divider" aria-hidden="true" />
          {renderTabInner(rightItem, rightActive, true)}
        </div>,
      );
      i += 1;
      continue;
    }

    const isActive = tab.node.path === activePath;
    items.push(renderTabInner(tab, isActive, false));
  }

  return (
    <div
      ref={tabBarRef}
      className={`tab-bar ${dragState ? "is-dragging-tabs" : ""}`}
      role="tablist"
      aria-label={t("文件")}
    >
      <div ref={scrollRef} className="tab-bar-scroll">
        {items}
      </div>

      {dragState && draggingTab && (
        <div
          className={`tab-drag-ghost ${activeDrop?.mode === "merge" || activeDrop?.mode === "swap" ? "is-merge-hint" : ""} ${activeDrop?.mode === "detach" ? "is-detach-hint" : ""}`}
          style={{ left: dragState.x, top: dragState.y }}
          aria-hidden="true"
          data-testid="tab-drag-ghost"
        >
          <span className={`tree-icon kind-${draggingTab.node.extension ?? "text"}`}>
            <TabKindIcon kind={draggingTab.node.extension} />
          </span>
          <span className="tab-drag-ghost-label">{draggingTab.node.name}</span>
          {activeDrop?.mode === "merge" && (
            <span className="tab-drag-ghost-badge">
              <Columns2 size={11} strokeWidth={2.1} />
              <span>{t("合并对比")}</span>
            </span>
          )}
          {activeDrop?.mode === "swap" && (
            <span className="tab-drag-ghost-badge">
              <ArrowLeftRight size={11} strokeWidth={2.1} />
              <span>{t("交换左右栏")}</span>
            </span>
          )}
          {activeDrop?.mode === "detach" && (
            <span className="tab-drag-ghost-badge is-detach">
              <Unlink2 size={11} strokeWidth={2.1} />
              <span>{t("拆分标签")}</span>
            </span>
          )}
        </div>
      )}
    </div>
  );
}
