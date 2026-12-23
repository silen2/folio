import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { isolateHistory } from "@codemirror/commands";
import CodeMirror, { type ReactCodeMirrorRef } from "@uiw/react-codemirror";
import {
  EditorView,
  keymap,
} from "@codemirror/view";
import type { Extension } from "@codemirror/state";
import {
  ArrowDownWideNarrow,
  Bookmark,
  Braces,
  CheckCircle2,
  ChevronDown,
  Code2,
  Columns3,
  CopyPlus,
  Hash,
  ListOrdered,
  Minimize2,
  Pilcrow,
  Radio,
  Wand2,
  WrapText,
  X,
} from "lucide-react";
import type { ResolvedTheme, TextViewMode } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import {
  detectTextSyntaxFlavor,
  type TextSyntaxFlavor,
} from "../../lib/paths";
import {
  buildPlainTextHighlightExtension,
  getPlainTextLanguageExtension,
  selectNextOccurrence,
} from "../../lib/plainTextLanguages";
import {
  formatXmlText,
  minifyXmlText,
  validateTomlText,
  validateXmlText,
  validateYamlText,
} from "../../lib/configFormats";
import {
  affixLines,
  collapseBlankLines,
  deduplicateLines,
  extractBookmarkedLines,
  joinLinesWithSeparator,
  keepOnlyBookmarkedLines,
  removeBookmarkedLines,
  removeEmptyLines,
  sortLines,
  splitTextBySeparator,
  transformTextCase,
  trimLineWhitespace,
  type LineSortMode,
  type TextCaseMode,
} from "../../lib/plainTextTools";
import {
  buildBookmarkExtension,
  clearAllBookmarks,
  dispatchWholeDocWithBookmarks,
  getBookmarkedLineNumbers,
  getBookmarkedLines,
  jumpBookmark,
  toggleBookmarkAtPos,
  type WholeDocBookmarkStrategy,
} from "../../lib/plainTextBookmarks";
import { Modal } from "../overlays/Modal";
import { PlainTextAnalyzeView } from "./PlainTextAnalyzeView";
import {
  createCursorPositionExtension,
  createSharedEditorExtensions,
  type CursorPosition,
} from "../../lib/cmShared";
import {
  createRainbowCsvSupport,
  extractCsvHeaderRecordFromDoc,
  getCsvCursorColumnInfoFromLines,
} from "../../lib/rainbowCsv";
import { computeMinimalTextDiff } from "../../lib/markdownHelpers";

const LARGE_TEXT_HIGHLIGHT_THRESHOLD = 2 * 1024 * 1024;
const MAX_BOOKMARK_DIFF_CELLS = 1_500_000;
const MAX_BOOKMARK_DIFF_ANCHOR_LINES = 20_000;

type BookmarkLineDiffOp =
  | { type: "equal"; oldLine: number; newLine: number }
  | { type: "delete"; oldLine: number }
  | { type: "insert"; newLine: number };

function findUniqueBookmarkLineAnchors(
  oldLines: string[],
  o0: number,
  o1: number,
  newLines: string[],
  n0: number,
  n1: number,
): Array<[number, number]> {
  const oldPos = new Map<string, number>();
  for (let i = o0; i < o1; i += 1) {
    const line = oldLines[i];
    oldPos.set(line, oldPos.has(line) ? -1 : i);
  }
  const newPos = new Map<string, number>();
  for (let j = n0; j < n1; j += 1) {
    const line = newLines[j];
    const op = oldPos.get(line);
    if (op !== undefined && op >= 0) {
      newPos.set(line, newPos.has(line) ? -1 : j);
    }
  }
  const pairs: Array<[number, number]> = [];
  for (let i = o0; i < o1; i += 1) {
    const line = oldLines[i];
    if (oldPos.get(line) !== i) continue;
    const np = newPos.get(line);
    if (np !== undefined && np >= 0) {
      pairs.push([i, np]);
    }
  }
  if (pairs.length === 0) return [];

  // Longest Increasing Subsequence by new line index (O(K log K))
  const tails: number[] = [];
  const prev = new Int32Array(pairs.length).fill(-1);
  for (let idx = 0; idx < pairs.length; idx += 1) {
    const nVal = pairs[idx][1];
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pairs[tails[mid]][1] < nVal) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[idx] = tails[lo - 1];
    tails[lo] = idx;
  }
  const lis: Array<[number, number]> = [];
  let cur = tails[tails.length - 1];
  while (cur >= 0) {
    lis.push(pairs[cur]);
    cur = prev[cur];
  }
  lis.reverse();
  return lis;
}

function diffLinesForBookmarks(
  oldLines: string[],
  oStart: number,
  oEnd: number,
  newLines: string[],
  nStart: number,
  nEnd: number,
  ops: BookmarkLineDiffOp[],
  depth = 0,
): void {
  let o0 = oStart;
  let n0 = nStart;
  while (o0 < oEnd && n0 < nEnd && oldLines[o0] === newLines[n0]) {
    ops.push({ type: "equal", oldLine: o0 + 1, newLine: n0 + 1 });
    o0 += 1;
    n0 += 1;
  }

  let suffix = 0;
  while (
    oEnd - suffix > o0 &&
    nEnd - suffix > n0 &&
    oldLines[oEnd - 1 - suffix] === newLines[nEnd - 1 - suffix]
  ) {
    suffix += 1;
  }

  const o1 = oEnd - suffix;
  const n1 = nEnd - suffix;
  const m = o1 - o0;
  const n = n1 - n0;

  if (m === 0 && n > 0) {
    for (let j = n0; j < n1; j += 1) {
      ops.push({ type: "insert", newLine: j + 1 });
    }
  } else if (n === 0 && m > 0) {
    for (let i = o0; i < o1; i += 1) {
      ops.push({ type: "delete", oldLine: i + 1 });
    }
  } else if (m > 0 && n > 0) {
    if (m * n <= MAX_BOOKMARK_DIFF_CELLS) {
      const cols = n + 1;
      const dp = new Int32Array((m + 1) * cols);
      for (let i = m - 1; i >= 0; i -= 1) {
        const rowOff = i * cols;
        const nextRowOff = (i + 1) * cols;
        for (let j = n - 1; j >= 0; j -= 1) {
          if (oldLines[o0 + i] === newLines[n0 + j]) {
            dp[rowOff + j] = dp[nextRowOff + j + 1] + 1;
          } else {
            const down = dp[nextRowOff + j];
            const right = dp[rowOff + j + 1];
            dp[rowOff + j] = down >= right ? down : right;
          }
        }
      }
      let i = 0;
      let j = 0;
      while (i < m && j < n) {
        if (oldLines[o0 + i] === newLines[n0 + j]) {
          ops.push({ type: "equal", oldLine: o0 + i + 1, newLine: n0 + j + 1 });
          i += 1;
          j += 1;
        } else if (dp[(i + 1) * cols + j] >= dp[i * cols + j + 1]) {
          ops.push({ type: "delete", oldLine: o0 + i + 1 });
          i += 1;
        } else {
          ops.push({ type: "insert", newLine: n0 + j + 1 });
          j += 1;
        }
      }
      while (i < m) {
        ops.push({ type: "delete", oldLine: o0 + i + 1 });
        i += 1;
      }
      while (j < n) {
        ops.push({ type: "insert", newLine: n0 + j + 1 });
        j += 1;
      }
    } else if (
      depth < 8 &&
      m <= MAX_BOOKMARK_DIFF_ANCHOR_LINES &&
      n <= MAX_BOOKMARK_DIFF_ANCHOR_LINES
    ) {
      const anchors = findUniqueBookmarkLineAnchors(oldLines, o0, o1, newLines, n0, n1);
      if (anchors.length > 0) {
        let curO = o0;
        let curN = n0;
        for (const [ao, an] of anchors) {
          diffLinesForBookmarks(oldLines, curO, ao, newLines, curN, an, ops, depth + 1);
          ops.push({ type: "equal", oldLine: ao + 1, newLine: an + 1 });
          curO = ao + 1;
          curN = an + 1;
        }
        diffLinesForBookmarks(oldLines, curO, o1, newLines, curN, n1, ops, depth + 1);
      }
    }
  }

  for (let k = 0; k < suffix; k += 1) {
    ops.push({ type: "equal", oldLine: o1 + k + 1, newLine: n1 + k + 1 });
  }
}

function remapBookmarkedLines(
  oldDoc: string,
  newDoc: string,
  prevMarks: number[],
): number[] {
  if (prevMarks.length === 0) return [];
  const oldLines = oldDoc.split("\n");
  const newLines = newDoc.split("\n");
  const oldLen = oldLines.length;
  const newLen = newLines.length;

  let prefix = 0;
  while (prefix < oldLen && prefix < newLen && oldLines[prefix] === newLines[prefix]) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    oldLen - suffix > prefix &&
    newLen - suffix > prefix &&
    oldLines[oldLen - 1 - suffix] === newLines[newLen - 1 - suffix]
  ) {
    suffix += 1;
  }

  const lineDelta = newLen - oldLen;
  const oldMidEnd = oldLen - suffix;
  const newMidEnd = newLen - suffix;
  const nextSet = new Set<number>();
  const midMarks: number[] = [];

  for (const lineNum of prevMarks) {
    if (lineNum <= prefix) {
      nextSet.add(lineNum);
    } else if (lineNum > oldMidEnd) {
      const shifted = lineNum + lineDelta;
      if (shifted >= 1 && shifted <= newLen) {
        nextSet.add(shifted);
      }
    } else {
      midMarks.push(lineNum);
    }
  }

  if (midMarks.length > 0 && oldMidEnd > prefix && newMidEnd > prefix) {
    const ops: BookmarkLineDiffOp[] = [];
    diffLinesForBookmarks(oldLines, prefix, oldMidEnd, newLines, prefix, newMidEnd, ops, 0);
    const oldToNew = new Map<number, number>();
    let idx = 0;
    while (idx < ops.length) {
      const op = ops[idx];
      if (op.type === "equal") {
        oldToNew.set(op.oldLine, op.newLine);
        idx += 1;
        continue;
      }
      const dels: number[] = [];
      const ins: number[] = [];
      while (idx < ops.length && ops[idx].type !== "equal") {
        const cur = ops[idx];
        if (cur.type === "delete") dels.push(cur.oldLine);
        else if (cur.type === "insert") ins.push(cur.newLine);
        idx += 1;
      }
      if (
        dels.length > 0 &&
        (dels.length === ins.length || (dels.length === 1 && ins.length > 0))
      ) {
        for (let k = 0; k < dels.length; k += 1) {
          oldToNew.set(dels[k], ins[k]);
        }
      }
    }
    for (const lineNum of midMarks) {
      const mapped = oldToNew.get(lineNum);
      if (mapped !== undefined && mapped >= 1 && mapped <= newLen) {
        nextSet.add(mapped);
      }
    }
  }

  return Array.from(nextSet).sort((a, b) => a - b);
}

function countNewlines(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) count += 1;
  }
  return count;
}

export interface PlainTextEditorProps {
  value: string;
  onChange: (value: string) => void;
  filePath?: string;
  theme?: ResolvedTheme;
  viewMode?: TextViewMode;
  onChangeViewMode?: (mode: TextViewMode) => void;
  editorRef?: RefObject<ReactCodeMirrorRef>;
  textareaRef?: RefObject<HTMLTextAreaElement>;
  hideToolbar?: boolean;
  csvRainbowDelimiter?: string;
  csvHasHeader?: boolean;
  fastMode?: boolean;
  defaultWordWrap?: boolean;
  defaultShowWhitespace?: boolean;
  onChangeWordWrap?: (next: boolean) => void;
  onChangeShowWhitespace?: (next: boolean) => void;
  tabSize?: 2 | 4;
  onCursorChange?: (pos: CursorPosition) => void;
  onOpenGoToLine?: () => void;
  onNotify?: (message: string, tone?: "success" | "info" | "warning") => void;
  t: Translator;
}

export function PlainTextEditor({
  value,
  onChange,
  filePath,
  theme = "light",
  viewMode = "edit",
  onChangeViewMode,
  editorRef,
  hideToolbar = false,
  csvRainbowDelimiter,
  csvHasHeader = true,
  fastMode,
  defaultWordWrap = true,
  defaultShowWhitespace = false,
  onChangeWordWrap,
  onChangeShowWhitespace,
  tabSize = 4,
  onCursorChange,
  onOpenGoToLine,
  onNotify,
  t,
}: PlainTextEditorProps) {
  const internalRef = useRef<ReactCodeMirrorRef>(null);
  const resolvedRef = editorRef ?? internalRef;

  const [syntaxChoice, setSyntaxChoice] = useState<TextSyntaxFlavor>("auto");
  const [showLineNumbers, setShowLineNumbers] = useState(true);
  const [wordWrap, setWordWrap] = useState(defaultWordWrap);
  const [showWhitespace, setShowWhitespace] = useState(defaultShowWhitespace);
  const onChangeWordWrapRef = useRef(onChangeWordWrap);
  onChangeWordWrapRef.current = onChangeWordWrap;
  const onChangeShowWhitespaceRef = useRef(onChangeShowWhitespace);
  onChangeShowWhitespaceRef.current = onChangeShowWhitespace;
  const onCursorChangeRef = useRef(onCursorChange);
  onCursorChangeRef.current = onCursorChange;

  useEffect(() => {
    setWordWrap(defaultWordWrap);
  }, [defaultWordWrap]);

  useEffect(() => {
    setShowWhitespace(defaultShowWhitespace);
  }, [defaultShowWhitespace]);
  const [tailFollow, setTailFollow] = useState(false);
  const [bookmarkCount, setBookmarkCount] = useState(0);
  const [rainbowColInfo, setRainbowColInfo] = useState<{ colIndex: number; header: string } | null>(
    null,
  );
  const pendingJumpLineRef = useRef<number | null>(null);

  const [openMenu, setOpenMenu] = useState<"lines" | "bookmarks" | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchTab, setBatchTab] = useState<"affix" | "join-split">("affix");
  const [prefixDraft, setPrefixDraft] = useState("");
  const [suffixDraft, setSuffixDraft] = useState("");
  const [skipEmptyDraft, setSkipEmptyDraft] = useState(true);
  const [separatorDraft, setSeparatorDraft] = useState(", ");

  const menuContainerRef = useRef<HTMLDivElement>(null);

  const lfValue = useMemo(() => (value.includes("\r\n") ? value.replace(/\r\n/g, "\n") : value), [value]);
  const lineEndingRef = useRef<"\r\n" | "\n">(value.includes("\r\n") ? "\r\n" : "\n");
  if (value.includes("\r\n")) {
    lineEndingRef.current = "\r\n";
  } else if (value.includes("\n") && !value.includes("\r\n")) {
    lineEndingRef.current = "\n";
  }
  useEffect(() => {
    lineEndingRef.current = value.includes("\r\n") ? "\r\n" : "\n";
    setSyntaxChoice("auto");
    setOpenMenu(null);
    setMenuPos(null);
    setBatchModalOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePath]);

  const lfValueRef = useRef(lfValue);
  lfValueRef.current = lfValue;
  const lastLocalDocRef = useRef(lfValue);
  const suppressExternalEmitRef = useRef(false);
  const [cmReadyTick, setCmReadyTick] = useState(0);
  const isEditMounted = hideToolbar || viewMode === "edit";
  const initialCmDoc = useMemo(
    () => lfValueRef.current,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filePath, isEditMounted],
  );
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const toggleMenuAt = useCallback(
    (kind: "lines" | "bookmarks", triggerEl: HTMLElement) => {
      if (openMenu === kind) {
        setOpenMenu(null);
        setMenuPos(null);
        return;
      }
      window.dispatchEvent(new CustomEvent("folio:dismiss-popovers"));
      const rect = triggerEl.getBoundingClientRect();
      const menuWidth = 224;
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - menuWidth - 8));
      setMenuPos({ top: rect.bottom + 4, left });
      setOpenMenu(kind);
    },
    [openMenu],
  );

  // Reset transient overlays and bookmark badge when switching between Edit and Analyze views
  useEffect(() => {
    setOpenMenu(null);
    setMenuPos(null);
    setBatchModalOpen(false);
    if (viewMode === "analyze") {
      setBookmarkCount(0);
    }
  }, [viewMode]);

  useEffect(() => {
    if (!openMenu) return;
    const dismiss = () => {
      setOpenMenu(null);
      setMenuPos(null);
    };
    const onPointerDown = (event: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        dismiss();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape") {
        if (document.querySelector(".modal-backdrop")) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        dismiss();
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", dismiss);
    window.addEventListener("folio:dismiss-popovers", dismiss);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("folio:dismiss-popovers", dismiss);
    };
  }, [openMenu]);

  const isLargeFile =
    fastMode !== undefined ? fastMode : value.length > LARGE_TEXT_HIGHLIGHT_THRESHOLD;

  const detectedFlavor = useMemo(
    () => detectTextSyntaxFlavor(filePath, isLargeFile ? undefined : value),
    [filePath, isLargeFile, value],
  );

  const activeFlavor: Exclude<TextSyntaxFlavor, "auto"> =
    syntaxChoice === "auto" ? detectedFlavor : syntaxChoice;

  const flavorLabel = useCallback(
    (flavor: Exclude<TextSyntaxFlavor, "auto">): string => {
      if (flavor === "log") return t("日志");
      if (flavor === "ini") return t("配置 (INI/ENV)");
      if (flavor === "sql") return "SQL";
      if (flavor === "yaml") return "YAML";
      if (flavor === "toml") return "TOML";
      if (flavor === "xml") return "XML";
      return t("纯文本");
    },
    [t],
  );

  const toggleWordWrap = useCallback(() => {
    setWordWrap((prev) => {
      const next = !prev;
      onChangeWordWrapRef.current?.(next);
      return next;
    });
    return true;
  }, []);

  const toggleShowWhitespace = useCallback(() => {
    setShowWhitespace((prev) => {
      const next = !prev;
      onChangeShowWhitespaceRef.current?.(next);
      return next;
    });
  }, []);

  /**
   * Apply a full-document edit through CodeMirror's transaction pipeline so every
   * Notepad++ line operation remains 100% undoable with Ctrl+Z.
   */
  const commitWholeDocTransform = useCallback(
    (
      nextText: string,
      feedback?: string,
      bookmarkStrategy: WholeDocBookmarkStrategy = "clear",
    ) => {
      const nextLf = nextText.replace(/\r\n/g, "\n");
      const view = resolvedRef.current?.view;
      const currentLf = view ? view.state.doc.toString() : lfValue;
      if (nextText === value || nextLf === currentLf) {
        if (feedback) onNotify?.(feedback, "info");
        return;
      }
      if (view) {
        dispatchWholeDocWithBookmarks(view, nextLf, bookmarkStrategy);
        view.focus();
      } else {
        onChange(nextText);
      }
      if (feedback) onNotify?.(feedback, "success");
    },
    [lfValue, onChange, onNotify, resolvedRef, value],
  );

  const applyCaseTransform = useCallback(
    (mode: TextCaseMode) => {
      setOpenMenu(null);
      const view = resolvedRef.current?.view;
      if (view) {
        const hasNonEmptySelection = view.state.selection.ranges.some((r) => !r.empty);
        if (hasNonEmptySelection) {
          // Split multi-line selections into per-line changes so line-start '\n' boundaries
          // stay untouched and line bookmarks survive both the transform and Ctrl+Z / Ctrl+Y.
          const changes: Array<{ from: number; to: number; insert: string }> = [];
          for (const range of view.state.selection.ranges) {
            if (range.empty) continue;
            const startLine = view.state.doc.lineAt(range.from).number;
            const endLine = view.state.doc.lineAt(range.to).number;
            for (let lineNum = startLine; lineNum <= endLine; lineNum += 1) {
              const line = view.state.doc.line(lineNum);
              const segFrom = Math.max(range.from, line.from);
              const segTo = Math.min(range.to, line.to);
              if (segFrom >= segTo) continue;
              const original = view.state.doc.sliceString(segFrom, segTo);
              const converted = transformTextCase(original, mode);
              if (converted !== original) {
                changes.push({ from: segFrom, to: segTo, insert: converted });
              }
            }
          }
          if (changes.length > 0) {
            view.dispatch({
              changes,
              annotations: isolateHistory.of("full"),
            });
          }
          view.focus();
          onNotify?.(t("已转换所选文本格式"), changes.length > 0 ? "success" : "info");
          return;
        }
      }
      commitWholeDocTransform(transformTextCase(value, mode), t("已转换全文格式"), "preserve");
    },
    [commitWholeDocTransform, onNotify, resolvedRef, t, value],
  );

  const handleSort = useCallback(
    (mode: LineSortMode) => {
      setOpenMenu(null);
      const next = sortLines(value, mode);
      const nextLf = next.replace(/\r\n/g, "\n");
      const currentLf = resolvedRef.current?.view?.state.doc.toString() ?? lfValue;
      commitWholeDocTransform(
        next,
        next === value || nextLf === currentLf ? t("行顺序未发生变化") : t("已完成行排序"),
      );
    },
    [commitWholeDocTransform, lfValue, resolvedRef, t, value],
  );

  const handleMultiCursorNext = useCallback(() => {
    const view = resolvedRef.current?.view;
    if (!view) return;
    selectNextOccurrence(view);
    view.focus();
  }, [resolvedRef]);

  const handleCopyBookmarked = useCallback(async () => {
    setOpenMenu(null);
    const view = resolvedRef.current?.view;
    if (!view) return;
    const nums = getBookmarkedLineNumbers(view);
    if (nums.length === 0) {
      onNotify?.(t("当前没有已打书签的行"), "info");
      return;
    }
    const extracted = extractBookmarkedLines(value, new Set(nums));
    try {
      await navigator.clipboard.writeText(extracted);
      onNotify?.(t("已复制 {count} 行书签内容", { count: nums.length }), "success");
    } catch {
      onNotify?.(t("剪贴板写入失败"), "warning");
    }
  }, [onNotify, resolvedRef, t, value]);

  const handleDeleteBookmarked = useCallback(() => {
    setOpenMenu(null);
    const view = resolvedRef.current?.view;
    if (!view) return;
    const nums = getBookmarkedLineNumbers(view);
    if (nums.length === 0) {
      onNotify?.(t("当前没有已打书签的行"), "info");
      return;
    }
    const res = removeBookmarkedLines(value, new Set(nums));
    if (res.removed === 0) {
      onNotify?.(t("当前没有已打书签的行"), "info");
      return;
    }
    commitWholeDocTransform(
      res.text,
      t("已删除 {count} 行书签内容", { count: res.removed }),
      "clear",
    );
  }, [commitWholeDocTransform, onNotify, resolvedRef, t, value]);

  const handleKeepOnlyBookmarked = useCallback(() => {
    setOpenMenu(null);
    const view = resolvedRef.current?.view;
    if (!view) return;
    const nums = getBookmarkedLineNumbers(view);
    if (nums.length === 0) {
      onNotify?.(t("当前没有已打书签的行"), "info");
      return;
    }
    const res = keepOnlyBookmarkedLines(value, new Set(nums));
    if (res.kept === 0) {
      onNotify?.(t("当前没有已打书签的行"), "info");
      return;
    }
    commitWholeDocTransform(
      res.text,
      t("已仅保留 {count} 行书签内容", { count: res.kept }),
      "clear",
    );
  }, [commitWholeDocTransform, onNotify, resolvedRef, t, value]);

  const cmBasicSetup = useMemo(
    () => ({
      lineNumbers: showLineNumbers,
      foldGutter: false,
      highlightActiveLine: true,
      highlightActiveLineGutter: showLineNumbers,
      bracketMatching: true,
      closeBrackets: false,
      autocompletion: false,
      searchKeymap: false,
      defaultKeymap: true,
      historyKeymap: true,
      tabSize,
    }),
    [showLineNumbers, tabSize],
  );

  const ariaLabel = t("文件编辑器");

  const bookmarkExtensions = useMemo(
    () => (hideToolbar || viewMode !== "edit" ? [] : buildBookmarkExtension(setBookmarkCount)),
    [hideToolbar, viewMode],
  );

  const cursorExtension = useMemo(
    () => createCursorPositionExtension(onCursorChangeRef),
    [],
  );

  const extensions = useMemo<Extension[]>(() => {
    const list: Extension[] = [
      EditorView.contentAttributes.of({ "aria-label": ariaLabel }),
      ...createSharedEditorExtensions({
        wordWrap,
        showWhitespace,
        tabSize,
        enableMultiCursor: true,
      }),
      cursorExtension,
      ...bookmarkExtensions,
      keymap.of([
        { key: "Mod-d", run: selectNextOccurrence },
        { key: "Alt-z", run: toggleWordWrap },
        { key: "Mod-F2", run: (view) => toggleBookmarkAtPos(view) },
        { key: "F2", run: (view) => jumpBookmark(view, "next") },
        { key: "Shift-F2", run: (view) => jumpBookmark(view, "prev") },
      ]),
    ];
    if (csvRainbowDelimiter) {
      const rainbowSupport = createRainbowCsvSupport(csvRainbowDelimiter, csvHasHeader);
      list.push(
        rainbowSupport.extension,
        EditorView.updateListener.of((update) => {
          if (update.selectionSet || update.docChanged) {
            const doc = update.state.doc;
            const head = update.state.selection.main.head;
            const headerLine = csvHasHeader
              ? extractCsvHeaderRecordFromDoc(doc, csvRainbowDelimiter)
              : "";
            const curLine = doc.lineAt(head);
            const startState = rainbowSupport.getLineStartState(update.state, curLine.number);
            const next = getCsvCursorColumnInfoFromLines(
              headerLine,
              curLine.text,
              head - curLine.from,
              csvRainbowDelimiter,
              startState,
            );
            setRainbowColInfo((prev) =>
              prev && prev.colIndex === next.colIndex && prev.header === next.header ? prev : next,
            );
          }
        }),
      );
    } else if (!isLargeFile && activeFlavor !== "plain") {
      list.push(
        ...getPlainTextLanguageExtension(activeFlavor),
        buildPlainTextHighlightExtension(theme),
      );
    }
    return list;
  }, [
    activeFlavor,
    ariaLabel,
    bookmarkExtensions,
    csvHasHeader,
    csvRainbowDelimiter,
    cursorExtension,
    isLargeFile,
    showWhitespace,
    tabSize,
    theme,
    toggleWordWrap,
    wordWrap,
  ]);

  const handleCmCreateEditor = useCallback((view: EditorView) => {
    lastLocalDocRef.current = view.state.doc.toString();
    setCmReadyTick((n) => n + 1);
  }, []);

  const handleCmChange = useCallback((nextLf: string) => {
    if (suppressExternalEmitRef.current) return;
    if (nextLf === lastLocalDocRef.current && nextLf === lfValueRef.current) return;
    lastLocalDocRef.current = nextLf;
    lfValueRef.current = nextLf;
    const restored =
      lineEndingRef.current === "\r\n" ? nextLf.replace(/\n/g, "\r\n") : nextLf;
    onChangeRef.current(restored);
  }, []);

  // Sole external-change dispatcher (minimal diff preserves cursor & line bookmarks)
  // plus Tail -f auto-scroll strictly on EXTERNAL updates (never yanking scroll while user types).
  useEffect(() => {
    const view = resolvedRef.current?.view;
    if (!view) {
      lastLocalDocRef.current = lfValue;
      return;
    }
    const currentDoc = view.state.doc.toString();
    if (lfValue !== currentDoc && lfValue !== lastLocalDocRef.current) {
      lastLocalDocRef.current = lfValue;
      const prevMarks = getBookmarkedLines(view.state);
      const diff = computeMinimalTextDiff(currentDoc, lfValue);
      suppressExternalEmitRef.current = true;
      try {
        if (prevMarks.length === 0) {
          view.dispatch({
            changes: { from: diff.start, to: diff.end, insert: diff.inserted },
          });
        } else {
          const removedNewlines = countNewlines(currentDoc.slice(diff.start, diff.end));
          const insertedNewlines = countNewlines(diff.inserted);
          if (removedNewlines === 0 && insertedNewlines === 0) {
            view.dispatch({
              changes: { from: diff.start, to: diff.end, insert: diff.inserted },
              annotations: isolateHistory.of("full"),
            });
          } else if (removedNewlines > 0 && removedNewlines === insertedNewlines) {
            // Same-line-count multi-line edit (e.g. Find & Replace "Replace All"):
            // dispatch per-line minimal changes so '\n' boundaries stay untouched and
            // bookmarks on lines 1..N survive both the edit and Ctrl+Z / Ctrl+Y.
            const startLineObj = view.state.doc.lineAt(diff.start);
            const endLineObj = view.state.doc.lineAt(diff.end);
            const lenDelta = lfValue.length - currentDoc.length;
            const nextSpan = lfValue.slice(startLineObj.from, endLineObj.to + lenDelta);
            const nextSpanLines = nextSpan.split("\n");
            const expectedLineCount = endLineObj.number - startLineObj.number + 1;
            if (nextSpanLines.length === expectedLineCount) {
              const changes: Array<{ from: number; to: number; insert: string }> = [];
              for (let i = 0; i < expectedLineCount; i += 1) {
                const line = view.state.doc.line(startLineObj.number + i);
                const nextLineText = nextSpanLines[i];
                if (line.text !== nextLineText) {
                  const lineDiff = computeMinimalTextDiff(line.text, nextLineText);
                  changes.push({
                    from: line.from + lineDiff.start,
                    to: line.from + lineDiff.end,
                    insert: lineDiff.inserted,
                  });
                }
              }
              if (changes.length > 0) {
                view.dispatch({
                  changes,
                  annotations: isolateHistory.of("full"),
                });
              }
            } else {
              dispatchWholeDocWithBookmarks(view, lfValue, prevMarks);
            }
          } else if (
            diff.start === diff.end &&
            diff.start === currentDoc.length &&
            removedNewlines === 0 &&
            (diff.inserted.startsWith("\n") || !prevMarks.includes(view.state.doc.lines))
          ) {
            // Pure EOF append (e.g. Tail -f appending lines): never shifts or drops existing bookmarks.
            view.dispatch({
              changes: { from: diff.start, to: diff.end, insert: diff.inserted },
              annotations: isolateHistory.of("full"),
            });
          } else {
            // Line-count-changing edit (insertions, deletions, multi-match Replace All):
            // align lines via prefix/suffix + LCS diff so untouched lines map accurately,
            // deleted lines drop cleanly without ghosting, and Ctrl+Z restores prevMarks.
            const nextMarks = remapBookmarkedLines(currentDoc, lfValue, prevMarks);
            dispatchWholeDocWithBookmarks(view, lfValue, nextMarks);
          }
        }
      } finally {
        suppressExternalEmitRef.current = false;
      }
      if (tailFollow && isEditMounted) {
        const rafId = requestAnimationFrame(() => {
          const liveView = resolvedRef.current?.view;
          if (!liveView) return;
          liveView.dispatch({
            effects: EditorView.scrollIntoView(liveView.state.doc.length, { y: "end" }),
          });
        });
        return () => cancelAnimationFrame(rafId);
      }
    }
    return undefined;
  }, [cmReadyTick, isEditMounted, lfValue, resolvedRef, tailFollow]);

  // Execute pending jump after switching from Analyze back to Edit view
  useEffect(() => {
    if (viewMode !== "edit" || pendingJumpLineRef.current === null) return;
    const targetLine = pendingJumpLineRef.current;
    let cancelled = false;
    const rafId = requestAnimationFrame(() => {
      if (cancelled) return;
      const view = resolvedRef.current?.view;
      if (!view) return;
      pendingJumpLineRef.current = null;
      const clamped = Math.min(Math.max(1, targetLine), view.state.doc.lines);
      const lineObj = view.state.doc.line(clamped);
      view.dispatch({
        selection: { anchor: lineObj.from },
        scrollIntoView: true,
      });
      view.focus();
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [cmReadyTick, resolvedRef, viewMode]);

  if (!hideToolbar && viewMode === "analyze") {
    return (
      <div className="document-stage plain-text-stage">
        <PlainTextAnalyzeView
          value={value}
          onChange={onChange}
          detectedFlavor={activeFlavor}
          tailFollow={tailFollow}
          onToggleTailFollow={() => setTailFollow((v) => !v)}
          onJumpToEditLine={(line) => {
            pendingJumpLineRef.current = line;
            onChangeViewMode?.("edit");
          }}
          onNotify={onNotify}
          t={t}
        />
      </div>
    );
  }

  return (
    <div className="document-stage plain-text-stage">
      {hideToolbar && csvRainbowDelimiter && (
        <div className="text-toolbar csv-rainbow-bar" role="status">
          <div className="text-toolbar-group">
            <span className="csv-rainbow-badge">{t("彩虹分列")}</span>
            <span className="text-toolbar-hint">
              {rainbowColInfo
                ? t("当前列：第 {index} 列 · {header}", {
                    index: rainbowColInfo.colIndex + 1,
                    header: rainbowColInfo.header,
                  })
                : t("移动光标查看当前所在列头")}
            </span>
          </div>
          <div className="text-toolbar-group is-right">
            <button
              type="button"
              className={`md-fmt-btn ${wordWrap ? "is-active" : ""}`}
              title={`${t("自动换行")} (Alt+Z)`}
              aria-label={t("自动换行")}
              onClick={toggleWordWrap}
            >
              <WrapText size={13.5} strokeWidth={1.9} />
            </button>
          </div>
        </div>
      )}
      {!hideToolbar && (
        <div
          className="text-toolbar"
          role="toolbar"
          aria-label={t("文本语法模式")}
          ref={menuContainerRef}
        >
          <div className="text-toolbar-group">
            <select
              className="text-syntax-select"
              aria-label={t("文本语法模式")}
              value={syntaxChoice}
              onChange={(event) =>
                setSyntaxChoice(event.target.value as TextSyntaxFlavor)
              }
            >
              <option value="auto">
                {t("自动 ({mode})", { mode: flavorLabel(detectedFlavor) })}
              </option>
              <option value="plain">{t("纯文本")}</option>
              <option value="log">{t("日志")}</option>
              <option value="ini">{t("配置 (INI/ENV)")}</option>
              <option value="yaml">YAML</option>
              <option value="toml">TOML</option>
              <option value="xml">XML</option>
              <option value="sql">SQL</option>
            </select>

            <span className="text-toolbar-sep" aria-hidden="true" />

            <button
              type="button"
              className={`md-fmt-btn ${showLineNumbers ? "is-active" : ""}`}
              title={t("显示或隐藏行号")}
              aria-label={t("显示或隐藏行号")}
              aria-pressed={showLineNumbers}
              onClick={() => setShowLineNumbers((v) => !v)}
            >
              <Hash size={13.5} strokeWidth={1.9} />
            </button>

            <button
              type="button"
              className={`md-fmt-btn ${wordWrap ? "is-active" : ""}`}
              title={`${t("自动换行")} (Alt+Z)`}
              aria-label={t("自动换行")}
              aria-pressed={wordWrap}
              onClick={toggleWordWrap}
            >
              <WrapText size={13.5} strokeWidth={1.9} />
            </button>

            <button
              type="button"
              className={`md-fmt-btn ${showWhitespace ? "is-active" : ""}`}
              title={t("显示空白字符 (空格/Tab)")}
              aria-label={t("显示空白字符 (空格/Tab)")}
              aria-pressed={showWhitespace}
              onClick={toggleShowWhitespace}
            >
              <Pilcrow size={13.5} strokeWidth={1.9} />
            </button>

            <button
              type="button"
              className="md-fmt-btn"
              title={t("选中下一处相同词 (Ctrl+D)")}
              aria-label={t("选中下一处相同词 (Ctrl+D)")}
              onClick={handleMultiCursorNext}
            >
              <CopyPlus size={13.5} strokeWidth={1.9} />
            </button>

            <span className="text-toolbar-sep" aria-hidden="true" />

            <div className="text-menu-wrap">
              <button
                type="button"
                className={`text-menu-trigger ${openMenu === "lines" ? "is-active" : ""}`}
                aria-haspopup="menu"
                aria-expanded={openMenu === "lines"}
                onClick={(e) => toggleMenuAt("lines", e.currentTarget)}
              >
                <Wand2 size={13} strokeWidth={1.9} />
                <span>{t("行操作")}</span>
                <ChevronDown size={11.5} strokeWidth={2} />
              </button>

              {openMenu === "lines" && (
                <div
                  className="text-dropdown"
                  role="menu"
                  style={menuPos ? { top: menuPos.top, left: menuPos.left } : undefined}
                >
                  <div className="text-dropdown-section">{t("行清洗")}</div>
                  <button
                    type="button"
                    role="menuitem"
                    className="text-dropdown-item"
                    onClick={() => {
                      setOpenMenu(null);
                      const res = removeEmptyLines(value, true);
                      commitWholeDocTransform(
                        res.text,
                        res.removed > 0
                          ? t("已移除 {count} 个空行", { count: res.removed })
                          : t("没有可移除的空行"),
                      );
                    }}
                  >
                    {t("移除全部空行")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="text-dropdown-item"
                    onClick={() => {
                      setOpenMenu(null);
                      const res = collapseBlankLines(value);
                      commitWholeDocTransform(
                        res.text,
                        res.removed > 0
                          ? t("已合并 {count} 个连续空行", { count: res.removed })
                          : t("没有连续空行"),
                      );
                    }}
                  >
                    {t("合并连续空行")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="text-dropdown-item"
                    onClick={() => {
                      setOpenMenu(null);
                      const res = trimLineWhitespace(value, "both");
                      commitWholeDocTransform(
                        res.text,
                        res.changed > 0
                          ? t("已清理 {count} 行的首尾空白", { count: res.changed })
                          : t("没有需要清理的空白"),
                        "preserve",
                      );
                    }}
                  >
                    {t("去除每行首尾空白")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="text-dropdown-item"
                    onClick={() => {
                      setOpenMenu(null);
                      const res = deduplicateLines(value, "keep-first");
                      commitWholeDocTransform(
                        res.text,
                        res.removed > 0
                          ? t("已去除 {count} 条重复行", { count: res.removed })
                          : t("没有重复行"),
                      );
                    }}
                  >
                    {t("行去重（保留首次）")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="text-dropdown-item"
                    onClick={() => {
                      setOpenMenu(null);
                      const res = deduplicateLines(value, "only-duplicates");
                      if (res.uniqueCount === 0) {
                        onNotify?.(t("没有重复行"), "info");
                        return;
                      }
                      commitWholeDocTransform(
                        res.text,
                        t("已提取 {count} 条重复出现的行", { count: res.uniqueCount }),
                      );
                    }}
                  >
                    {t("仅保留重复行")}
                  </button>

                  <div className="text-dropdown-divider" />
                  <div className="text-dropdown-section">{t("行排序")}</div>
                  <button
                    type="button"
                    role="menuitem"
                    className="text-dropdown-item"
                    onClick={() => handleSort("asc")}
                  >
                    {t("字典升序 (A → Z)")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="text-dropdown-item"
                    onClick={() => handleSort("desc")}
                  >
                    {t("字典降序 (Z → A)")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="text-dropdown-item"
                    onClick={() => handleSort("natural-asc")}
                  >
                    {t("自然数字升序 (1 → 10)")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="text-dropdown-item"
                    onClick={() => handleSort("length-asc")}
                  >
                    {t("按行长升序")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="text-dropdown-item"
                    onClick={() => handleSort("reverse")}
                  >
                    {t("整篇行倒序")}
                  </button>

                  <div className="text-dropdown-divider" />
                  <div className="text-dropdown-section">{t("批处理与大小写")}</div>
                  <button
                    type="button"
                    role="menuitem"
                    className="text-dropdown-item"
                    onClick={() => {
                      setOpenMenu(null);
                      setBatchTab("affix");
                      setBatchModalOpen(true);
                    }}
                  >
                    {t("批量前后缀 / 合并拆分行…")}
                  </button>
                  <div className="text-dropdown-inline-row">
                    <button
                      type="button"
                      className="text-mini-chip"
                      onClick={() => applyCaseTransform("upper")}
                    >
                      UPPER
                    </button>
                    <button
                      type="button"
                      className="text-mini-chip"
                      onClick={() => applyCaseTransform("lower")}
                    >
                      lower
                    </button>
                    <button
                      type="button"
                      className="text-mini-chip"
                      onClick={() => applyCaseTransform("camel")}
                    >
                      camelCase
                    </button>
                    <button
                      type="button"
                      className="text-mini-chip"
                      onClick={() => applyCaseTransform("snake")}
                    >
                      snake_case
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="text-menu-wrap">
              <button
                type="button"
                className={`text-menu-trigger ${openMenu === "bookmarks" || bookmarkCount > 0 ? "is-active" : ""}`}
                aria-haspopup="menu"
                aria-expanded={openMenu === "bookmarks"}
                onClick={(e) => toggleMenuAt("bookmarks", e.currentTarget)}
              >
                <Bookmark size={13} strokeWidth={1.9} />
                <span>{t("行书签")}</span>
                {bookmarkCount > 0 && (
                  <span className="text-menu-count">{bookmarkCount}</span>
                )}
                <ChevronDown size={11.5} strokeWidth={2} />
              </button>

              {openMenu === "bookmarks" && (
                <div
                  className="text-dropdown"
                  role="menu"
                  style={menuPos ? { top: menuPos.top, left: menuPos.left } : undefined}
                >
                  <button
                    type="button"
                    role="menuitem"
                    className="text-dropdown-item"
                    onClick={() => {
                      setOpenMenu(null);
                      const view = resolvedRef.current?.view;
                      if (view) {
                        toggleBookmarkAtPos(view);
                        view.focus();
                      }
                    }}
                  >
                    <span>{t("切换当前行书签")}</span>
                    <kbd>Ctrl+F2</kbd>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="text-dropdown-item"
                    disabled={bookmarkCount === 0}
                    onClick={() => {
                      setOpenMenu(null);
                      const view = resolvedRef.current?.view;
                      if (view) jumpBookmark(view, "next");
                    }}
                  >
                    <span>{t("下一个书签")}</span>
                    <kbd>F2</kbd>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="text-dropdown-item"
                    disabled={bookmarkCount === 0}
                    onClick={() => {
                      setOpenMenu(null);
                      const view = resolvedRef.current?.view;
                      if (view) jumpBookmark(view, "prev");
                    }}
                  >
                    <span>{t("上一个书签")}</span>
                    <kbd>Shift+F2</kbd>
                  </button>
                  <div className="text-dropdown-divider" />
                  <button
                    type="button"
                    role="menuitem"
                    className="text-dropdown-item"
                    disabled={bookmarkCount === 0}
                    onClick={() => void handleCopyBookmarked()}
                  >
                    {t("复制全部书签行")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="text-dropdown-item"
                    disabled={bookmarkCount === 0}
                    onClick={handleKeepOnlyBookmarked}
                  >
                    {t("仅保留书签行")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="text-dropdown-item is-danger"
                    disabled={bookmarkCount === 0}
                    onClick={handleDeleteBookmarked}
                  >
                    {t("删除全部书签行")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="text-dropdown-item"
                    disabled={bookmarkCount === 0}
                    onClick={() => {
                      setOpenMenu(null);
                      const view = resolvedRef.current?.view;
                      if (view) clearAllBookmarks(view);
                    }}
                  >
                    {t("清除全部书签标记")}
                  </button>
                </div>
              )}
            </div>

            {onOpenGoToLine && (
              <button
                type="button"
                className="text-menu-trigger"
                title={`${t("跳转到行")} (Ctrl+G)`}
                onClick={onOpenGoToLine}
              >
                <ListOrdered size={13} strokeWidth={1.9} />
                <span>{t("跳行")}</span>
              </button>
            )}

            {activeFlavor === "yaml" && (
              <>
                <span className="text-toolbar-sep" aria-hidden="true" />
                <button
                  type="button"
                  className="text-menu-trigger"
                  title={t("校验当前 YAML 语法")}
                  onClick={() => {
                    const res = validateYamlText(value);
                    if (res.ok) {
                      onNotify?.(t("YAML 语法校验通过"), "success");
                    } else {
                      onNotify?.(t("YAML 语法错误：{reason}", { reason: res.error }), "warning");
                    }
                  }}
                >
                  <CheckCircle2 size={13} strokeWidth={1.9} />
                  <span>{t("校验 YAML")}</span>
                </button>
                <button
                  type="button"
                  className="text-menu-trigger"
                  title={t("将当前 YAML 转为格式化 JSON 并复制到剪贴板")}
                  onClick={() => {
                    const res = validateYamlText(value);
                    if (!res.ok) {
                      onNotify?.(t("YAML 语法错误：{reason}", { reason: res.error }), "warning");
                      return;
                    }
                    void navigator.clipboard
                      ?.writeText(res.json)
                      .then(() => onNotify?.(t("已转为 JSON 并复制到剪贴板"), "success"))
                      .catch(() => onNotify?.(t("复制 JSON 失败"), "warning"));
                  }}
                >
                  <Braces size={13} strokeWidth={1.9} />
                  <span>{t("转 JSON 复制")}</span>
                </button>
              </>
            )}

            {activeFlavor === "toml" && (
              <>
                <span className="text-toolbar-sep" aria-hidden="true" />
                <button
                  type="button"
                  className="text-menu-trigger"
                  title={t("校验当前 TOML 语法")}
                  onClick={() => {
                    const res = validateTomlText(value);
                    if (res.ok) {
                      onNotify?.(
                        t("TOML 校验通过（{sections} 个分段，{keys} 个键）", {
                          sections: res.sectionCount,
                          keys: res.keyCount,
                        }),
                        "success",
                      );
                    } else {
                      const loc = res.line ? `L${res.line}: ` : "";
                      onNotify?.(
                        t("TOML 语法错误：{reason}", { reason: `${loc}${res.error}` }),
                        "warning",
                      );
                    }
                  }}
                >
                  <CheckCircle2 size={13} strokeWidth={1.9} />
                  <span>{t("校验 TOML")}</span>
                </button>
              </>
            )}

            {activeFlavor === "xml" && (
              <>
                <span className="text-toolbar-sep" aria-hidden="true" />
                <button
                  type="button"
                  className="text-menu-trigger"
                  title={t("校验 XML 标签闭合与结构")}
                  onClick={() => {
                    const res = validateXmlText(value);
                    if (res.ok) {
                      onNotify?.(
                        t("XML 校验通过（根节点 <{root}>，共 {count} 个元素）", {
                          root: res.rootTag,
                          count: res.elementCount,
                        }),
                        "success",
                      );
                    } else {
                      const loc = res.line ? `L${res.line}: ` : "";
                      onNotify?.(
                        t("XML 语法错误：{reason}", { reason: `${loc}${res.error}` }),
                        "warning",
                      );
                    }
                  }}
                >
                  <CheckCircle2 size={13} strokeWidth={1.9} />
                  <span>{t("校验 XML")}</span>
                </button>
                <button
                  type="button"
                  className="text-menu-trigger"
                  title={t("美化缩进当前 XML")}
                  onClick={() => {
                    try {
                      const formatted = formatXmlText(value, tabSize);
                      commitWholeDocTransform(formatted, t("已格式化 XML"));
                    } catch (err) {
                      onNotify?.(
                        t("XML 语法错误：{reason}", {
                          reason: err instanceof Error ? err.message : String(err),
                        }),
                        "warning",
                      );
                    }
                  }}
                >
                  <Code2 size={13} strokeWidth={1.9} />
                  <span>{t("格式化")}</span>
                </button>
                <button
                  type="button"
                  className="text-menu-trigger"
                  title={t("压缩 XML 空白与注释")}
                  onClick={() => {
                    try {
                      const minified = minifyXmlText(value);
                      commitWholeDocTransform(minified, t("已压缩 XML"));
                    } catch (err) {
                      onNotify?.(
                        t("XML 语法错误：{reason}", {
                          reason: err instanceof Error ? err.message : String(err),
                        }),
                        "warning",
                      );
                    }
                  }}
                >
                  <Minimize2 size={13} strokeWidth={1.9} />
                  <span>{t("压缩")}</span>
                </button>
              </>
            )}
          </div>

          <div className="text-toolbar-group is-right">
            {(activeFlavor === "log" || tailFollow) && (
              <button
                type="button"
                className={`text-tail-btn ${tailFollow ? "is-active" : ""}`}
                title={t("开启后外部日志写入时自动滚动到底部")}
                aria-pressed={tailFollow}
                onClick={() => setTailFollow((v) => !v)}
              >
                <Radio size={12.5} strokeWidth={2} />
                <span>Tail -f</span>
              </button>
            )}
            {isLargeFile ? (
              <span className="text-toolbar-badge is-warn">
                {t("大文件保护模式：已关闭语法着色以保持流畅")}
              </span>
            ) : (
              <span className="text-toolbar-hint">
                <Columns3 size={12} strokeWidth={1.9} />
                <span>{t("支持 Alt + 拖拽列块编辑")}</span>
              </span>
            )}
          </div>
        </div>
      )}

      <div className="source-pane plain-text-pane">
        <CodeMirror
          key={filePath ?? "plain-text-doc"}
          ref={resolvedRef}
          className={`text-cm-editor ${wordWrap ? "is-wrap" : "is-nowrap"}`}
          value={initialCmDoc}
          height="100%"
          theme={theme === "dark" ? "dark" : "light"}
          placeholder={t("开始输入内容…")}
          basicSetup={cmBasicSetup}
          extensions={extensions}
          onCreateEditor={handleCmCreateEditor}
          onChange={handleCmChange}
        />
      </div>

      {batchModalOpen && (
        <Modal onClose={() => setBatchModalOpen(false)}>
          <div
            className="text-affix-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={t("批量前后缀 / 合并拆分行")}
          >
            <div className="text-affix-header">
              <div className="text-affix-title">
                <ArrowDownWideNarrow size={15} strokeWidth={2} />
                <h3>{t("批量前后缀 / 合并拆分行")}</h3>
              </div>
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                aria-label={t("关闭")}
                onClick={() => setBatchModalOpen(false)}
              >
                <X size={14} strokeWidth={2} />
              </button>
            </div>

            <div className="text-affix-tabs">
              <button
                type="button"
                className={`text-affix-tab ${batchTab === "affix" ? "is-active" : ""}`}
                onClick={() => setBatchTab("affix")}
              >
                {t("批量添加前缀 / 后缀")}
              </button>
              <button
                type="button"
                className={`text-affix-tab ${batchTab === "join-split" ? "is-active" : ""}`}
                onClick={() => setBatchTab("join-split")}
              >
                {t("合并行 / 按分隔符拆行")}
              </button>
            </div>

            {batchTab === "affix" ? (
              <div className="text-affix-body">
                <div className="text-affix-presets">
                  <button
                    type="button"
                    className="text-mini-chip"
                    onClick={() => {
                      setPrefixDraft("'");
                      setSuffixDraft("',");
                    }}
                  >
                    SQL: &apos;val&apos;,
                  </button>
                  <button
                    type="button"
                    className="text-mini-chip"
                    onClick={() => {
                      setPrefixDraft('"');
                      setSuffixDraft('",');
                    }}
                  >
                    JSON: &quot;val&quot;,
                  </button>
                  <button
                    type="button"
                    className="text-mini-chip"
                    onClick={() => {
                      setPrefixDraft("- ");
                      setSuffixDraft("");
                    }}
                  >
                    List: - val
                  </button>
                </div>

                <label className="text-affix-field">
                  <span>{t("行首前缀")}</span>
                  <input
                    type="text"
                    value={prefixDraft}
                    onChange={(e) => setPrefixDraft(e.target.value)}
                    placeholder={t("例如 ' 或 - ")}
                    spellCheck={false}
                  />
                </label>

                <label className="text-affix-field">
                  <span>{t("行尾后缀")}</span>
                  <input
                    type="text"
                    value={suffixDraft}
                    onChange={(e) => setSuffixDraft(e.target.value)}
                    placeholder={t("例如 ',")}
                    spellCheck={false}
                  />
                </label>

                <label className="text-affix-check">
                  <input
                    type="checkbox"
                    checked={skipEmptyDraft}
                    onChange={(e) => setSkipEmptyDraft(e.target.checked)}
                  />
                  <span>{t("跳过空行")}</span>
                </label>

                <div className="text-affix-footer">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setBatchModalOpen(false)}
                  >
                    {t("取消")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={!prefixDraft && !suffixDraft}
                    onClick={() => {
                      const res = affixLines(value, prefixDraft, suffixDraft, skipEmptyDraft);
                      commitWholeDocTransform(
                        res.text,
                        t("已为 {count} 行添加前后缀", { count: res.affected }),
                        "preserve",
                      );
                      setBatchModalOpen(false);
                    }}
                  >
                    {t("应用更改")}
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-affix-body">
                <label className="text-affix-field">
                  <span>{t("分隔符（支持 \\t 制表符）")}</span>
                  <input
                    type="text"
                    value={separatorDraft}
                    onChange={(e) => setSeparatorDraft(e.target.value)}
                    placeholder=", "
                    spellCheck={false}
                  />
                </label>

                <label className="text-affix-check">
                  <input
                    type="checkbox"
                    checked={skipEmptyDraft}
                    onChange={(e) => setSkipEmptyDraft(e.target.checked)}
                  />
                  <span>{t("合并时跳过空行")}</span>
                </label>

                <div className="text-affix-footer">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setBatchModalOpen(false)}
                  >
                    {t("取消")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      const next = splitTextBySeparator(value, separatorDraft);
                      commitWholeDocTransform(next, t("已按分隔符拆分为多行"));
                      setBatchModalOpen(false);
                    }}
                  >
                    {t("按分隔符拆行")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      const next = joinLinesWithSeparator(value, separatorDraft, skipEmptyDraft);
                      commitWholeDocTransform(next, t("已合并全部行"));
                      setBatchModalOpen(false);
                    }}
                  >
                    {t("合并为一行")}
                  </button>
                </div>
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
