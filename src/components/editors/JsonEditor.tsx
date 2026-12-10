import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  AlertTriangle,
  ArrowDownAZ,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Code2,
  Copy,
  Download,
  Sparkles,
  Wand2,
} from "lucide-react";
import CodeMirror, {
  oneDarkHighlightStyle,
  type ReactCodeMirrorRef,
} from "@uiw/react-codemirror";
import { json } from "@codemirror/lang-json";
import {
  bracketMatching,
  defaultHighlightStyle,
  foldEffect,
  foldable,
  syntaxHighlighting,
  unfoldAll,
} from "@codemirror/language";
import { RangeSetBuilder, StateEffect, StateField } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import type { JsonTransform, ResolvedTheme } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import {
  diagnoseJsonSyntax,
  isEscapedJsonStringPayload,
  jsonPathAtOffset,
  type JsonDiagnostic,
} from "../../lib/jsonTools";
import { JavaCodegenModal } from "./JavaCodegenModal";

export interface JsonEditorProps {
  value: string;
  fileName?: string;
  resolvedTheme: ResolvedTheme;
  onChange: (value: string) => void;
  onAction: (action: JsonTransform) => void;
  onExportCsv?: () => void;
  onNotify?: (message: string) => void;
  editorRef: RefObject<ReactCodeMirrorRef>;
  t: Translator;
}

const BRACKET_PALETTE_COUNT = 6;

const rainbowBracketsPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = this.buildDecorations(view);
    }

    update(update: { docChanged: boolean; view: EditorView }) {
      if (update.docChanged) {
        this.decorations = this.buildDecorations(update.view);
      }
    }

    private buildDecorations(view: EditorView): DecorationSet {
      const stack: { bracket: string; pos: number }[] = [];
      const ranges: { from: number; to: number; depth: number }[] = [];
      const text = view.state.doc.toString();
      let inString = false;
      let escaped = false;

      for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        if (inString) {
          if (escaped) escaped = false;
          else if (ch === "\\") escaped = true;
          else if (ch === '"') inString = false;
          continue;
        }
        if (ch === '"') {
          inString = true;
          continue;
        }
        if (ch === "{" || ch === "[") {
          stack.push({ bracket: ch, pos: i });
          continue;
        }
        const expected = ch === "}" ? "{" : ch === "]" ? "[" : undefined;
        if (!expected) continue;
        const opening = stack.at(-1);
        if (!opening || opening.bracket !== expected) continue;
        stack.pop();
        const depth = stack.length % BRACKET_PALETTE_COUNT;
        ranges.push({ from: opening.pos, to: opening.pos + 1, depth });
        ranges.push({ from: i, to: i + 1, depth });
      }

      const builder = new RangeSetBuilder<Decoration>();
      ranges
        .sort((a, b) => a.from - b.from)
        .forEach((r) => {
          builder.add(
            r.from,
            r.to,
            Decoration.mark({ class: `cm-rainbow-bracket-${r.depth}` }),
          );
        });
      return builder.finish();
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

/**
 * Lightweight visible-range indent guide plugin for CodeMirror 6.
 * Only inspects lines inside `view.visibleRanges`, keeping O(viewport) performance.
 */
const indentGuidesPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = this.buildGuides(view);
    }

    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = this.buildGuides(update.view);
      }
    }

    private buildGuides(view: EditorView): DecorationSet {
      const builder = new RangeSetBuilder<Decoration>();
      const seenLines = new Set<number>();

      for (const { from, to } of view.visibleRanges) {
        let pos = from;
        while (pos <= to) {
          const line = view.state.doc.lineAt(pos);
          if (!seenLines.has(line.number)) {
            seenLines.add(line.number);
            const text = line.text;
            let spaces = 0;
            while (spaces < text.length && (text[spaces] === " " || text[spaces] === "\t")) {
              spaces += 1;
            }
            if (spaces >= 2 && spaces < text.length) {
              for (let col = 0; col < spaces; col += 2) {
                if (text[col] === " " && col + 1 <= spaces) {
                  builder.add(
                    line.from + col,
                    line.from + col + 1,
                    Decoration.mark({ class: "cm-indent-guide-char" }),
                  );
                }
              }
            }
          }
          if (line.to >= to) break;
          pos = line.to + 1;
        }
      }

      return builder.finish();
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

const setJsonDiagnosticEffect = StateEffect.define<JsonDiagnostic | null>();

const jsonDiagnosticField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(decorations, tr) {
    let next = decorations.map(tr.changes);
    for (const effect of tr.effects) {
      if (effect.is(setJsonDiagnosticEffect)) {
        const diag = effect.value;
        if (!diag || tr.state.doc.length === 0) {
          next = Decoration.none;
        } else {
          const from = Math.max(0, Math.min(diag.offset, tr.state.doc.length - 1));
          const to = Math.max(from + 1, Math.min(diag.endOffset, tr.state.doc.length));
          const line = tr.state.doc.lineAt(from);
          const builder = new RangeSetBuilder<Decoration>();
          builder.add(line.from, line.from, Decoration.line({ class: "cm-json-error-line" }));
          if (from < to) {
            builder.add(from, to, Decoration.mark({ class: "cm-json-error-mark" }));
          }
          next = builder.finish();
        }
      }
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export function foldJsonToDepth(view: EditorView, targetDepth: number): void {
  unfoldAll(view);
  const text = view.state.doc.toString();
  const effects: StateEffect<{ from: number; to: number }>[] = [];
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{" || ch === "[") {
      if (depth === targetDepth) {
        const line = view.state.doc.lineAt(i);
        const range = foldable(view.state, line.from, line.to);
        if (range) {
          effects.push(foldEffect.of(range));
        }
      }
      depth += 1;
      continue;
    }
    if (ch === "}" || ch === "]") {
      depth = Math.max(0, depth - 1);
    }
  }

  if (effects.length > 0) {
    view.dispatch({ effects });
  }
}

const darkChromeTheme = EditorView.theme({}, { dark: true });
const lightChromeTheme = EditorView.theme({}, { dark: false });

export function JsonEditor({
  value,
  fileName,
  resolvedTheme,
  onChange,
  onAction,
  onExportCsv,
  onNotify,
  editorRef,
  t,
}: JsonEditorProps) {
  const [cursorOffset, setCursorOffset] = useState(0);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [javaModalOpen, setJavaModalOpen] = useState(false);
  const [copiedPath, setCopiedPath] = useState(false);
  const [diagnostic, setDiagnostic] = useState<JsonDiagnostic | null>(() =>
    diagnoseJsonSyntax(value),
  );
  const toolsMenuRef = useRef<HTMLDivElement>(null);

  // Debounced live syntax diagnostic
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDiagnostic(diagnoseJsonSyntax(value));
    }, 140);
    return () => window.clearTimeout(timer);
  }, [value]);

  // Push diagnostic decoration into CodeMirror state whenever diagnostic changes
  useEffect(() => {
    const view = editorRef.current?.view;
    if (!view) return;
    view.dispatch({ effects: setJsonDiagnosticEffect.of(diagnostic) });
  }, [diagnostic, editorRef, value]);

  // Close Smart Tools dropdown on outside click or Escape
  useEffect(() => {
    if (!toolsMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(event.target as Node)) {
        setToolsMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setToolsMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [toolsMenuOpen]);

  const escapedPayloadDetected = useMemo(
    () => !diagnostic && isEscapedJsonStringPayload(value),
    [diagnostic, value],
  );

  const breadcrumbs = useMemo(
    () => jsonPathAtOffset(value, cursorOffset),
    [cursorOffset, value],
  );
  const fullPath = breadcrumbs.at(-1)?.path ?? "$";

  const selectionListener = useMemo(
    () =>
      EditorView.updateListener.of((update) => {
        if (update.selectionSet || update.docChanged) {
          setCursorOffset(update.state.selection.main.head);
        }
      }),
    [],
  );

  const extensions = useMemo(() => {
    const isDark = resolvedTheme === "dark";
    return [
      json(),
      bracketMatching(),
      rainbowBracketsPlugin,
      indentGuidesPlugin,
      jsonDiagnosticField,
      selectionListener,
      isDark ? darkChromeTheme : lightChromeTheme,
      syntaxHighlighting(isDark ? oneDarkHighlightStyle : defaultHighlightStyle),
    ];
  }, [resolvedTheme, selectionListener]);

  const jumpToOffset = useCallback(
    (offset: number, selectEnd?: number) => {
      const view = editorRef.current?.view;
      if (!view) return;
      const clampedFrom = Math.max(0, Math.min(offset, view.state.doc.length));
      const clampedTo =
        selectEnd !== undefined
          ? Math.max(clampedFrom, Math.min(selectEnd, view.state.doc.length))
          : clampedFrom;
      view.dispatch({
        selection: { anchor: clampedFrom, head: clampedTo },
        effects: EditorView.scrollIntoView(clampedFrom, { y: "center" }),
      });
      view.focus();
    },
    [editorRef],
  );

  const handleCopyPath = async () => {
    try {
      await navigator.clipboard?.writeText(fullPath);
      setCopiedPath(true);
      onNotify?.(t("已复制路径"));
      window.setTimeout(() => setCopiedPath(false), 1400);
    } catch {
      // Ignore clipboard restrictions
    }
  };

  const runSmartAction = (action: JsonTransform) => {
    setToolsMenuOpen(false);
    onAction(action);
  };

  const handleFoldDepth = (depth: number) => {
    const view = editorRef.current?.view;
    if (!view) return;
    foldJsonToDepth(view, depth);
  };

  const handleUnfoldAll = () => {
    const view = editorRef.current?.view;
    if (!view) return;
    unfoldAll(view);
  };

  return (
    <div className="json-tree-wrapper">
      <div className="csv-filter-bar json-code-toolbar" role="toolbar" aria-label={t("JSON 工具")}>
        <div className="tool-group">
          <button
            type="button"
            className="tool-btn"
            title={t("格式化 JSON")}
            onClick={() => onAction("format")}
          >
            {t("格式化")}
          </button>
          <button
            type="button"
            className="tool-btn"
            title={t("压缩 JSON")}
            onClick={() => onAction("minify")}
          >
            {t("压缩")}
          </button>
          <button
            type="button"
            className="tool-btn"
            title={t("校验 JSON 格式")}
            onClick={() => onAction("validate")}
          >
            {t("校验")}
          </button>

          <span className="topbar-divider" aria-hidden="true" />

          <div className="json-tools-dropdown-wrap" ref={toolsMenuRef}>
            <button
              type="button"
              className={`tool-btn ${toolsMenuOpen ? "is-active" : ""}`}
              aria-expanded={toolsMenuOpen}
              aria-haspopup="menu"
              onClick={() => setToolsMenuOpen((open) => !open)}
            >
              <Wand2 size={12.5} strokeWidth={1.9} />
              <span>{t("智能处理")}</span>
              <ChevronDown size={12} strokeWidth={2} />
            </button>

            {toolsMenuOpen && (
              <div className="json-tools-popover" role="menu">
                <button
                  type="button"
                  className="menu-item"
                  role="menuitem"
                  onClick={() => runSmartAction("sortKeys")}
                >
                  <span className="menu-item-icon">
                    <ArrowDownAZ size={14} strokeWidth={1.85} />
                  </span>
                  <span className="menu-item-label">{t("按 Key 递归排序")}</span>
                </button>
                <button
                  type="button"
                  className="menu-item"
                  role="menuitem"
                  onClick={() => runSmartAction("smartUnescape")}
                >
                  <span className="menu-item-icon">
                    <Sparkles size={14} strokeWidth={1.85} />
                  </span>
                  <span className="menu-item-label">{t("Redis 智能去转义并格式化")}</span>
                </button>
                <button
                  type="button"
                  className="menu-item"
                  role="menuitem"
                  onClick={() => runSmartAction("minifyEscape")}
                >
                  <span className="menu-item-icon">
                    <Sparkles size={14} strokeWidth={1.85} />
                  </span>
                  <span className="menu-item-label">{t("压缩并转义（粘回 Redis）")}</span>
                </button>
                <button
                  type="button"
                  className="menu-item"
                  role="menuitem"
                  onClick={() => runSmartAction("repair")}
                >
                  <span className="menu-item-icon">
                    <Wand2 size={14} strokeWidth={1.85} />
                  </span>
                  <span className="menu-item-label">{t("修复脏 JSON（注释/单引号/尾逗号）")}</span>
                </button>
                <div className="menu-separator" role="separator" />
                <button
                  type="button"
                  className="menu-item"
                  role="menuitem"
                  onClick={() => runSmartAction("escape")}
                >
                  <span className="menu-item-label">{t("转义")}</span>
                </button>
                <button
                  type="button"
                  className="menu-item"
                  role="menuitem"
                  onClick={() => runSmartAction("unescape")}
                >
                  <span className="menu-item-label">{t("去转义")}</span>
                </button>
                <div className="menu-separator" role="separator" />
                <button
                  type="button"
                  className="menu-item"
                  role="menuitem"
                  onClick={() => {
                    setToolsMenuOpen(false);
                    setJavaModalOpen(true);
                  }}
                >
                  <span className="menu-item-icon">
                    <Code2 size={14} strokeWidth={1.85} />
                  </span>
                  <span className="menu-item-label">{t("生成 Java 实体类")}</span>
                </button>
              </div>
            )}
          </div>

          <span className="topbar-divider" aria-hidden="true" />

          <div className="json-fold-group" role="group" aria-label={t("按层级折叠")}>
            <span className="json-fold-label">{t("折叠")}</span>
            {[1, 2, 3].map((depth) => (
              <button
                key={depth}
                type="button"
                className="json-fold-btn"
                title={t("折叠到第 {depth} 层", { depth })}
                onClick={() => handleFoldDepth(depth)}
              >
                {depth}
              </button>
            ))}
            <button
              type="button"
              className="json-fold-btn is-expand"
              title={t("全部展开")}
              onClick={handleUnfoldAll}
            >
              <ChevronsUpDown size={11.5} strokeWidth={2} />
            </button>
          </div>

          {onExportCsv && (
            <>
              <span className="topbar-divider" aria-hidden="true" />
              <button
                type="button"
                className="tool-btn"
                title={t("将当前 JSON 转换为 CSV 表格导出")}
                onClick={onExportCsv}
              >
                <Download size={13} strokeWidth={1.9} />
                <span>{t("导出 CSV")}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Sticky JSONPath Breadcrumb Bar */}
      <div className="json-breadcrumb-bar" aria-label={t("当前 JSONPath")}>
        <div className="json-breadcrumb-trail">
          {breadcrumbs.map((seg, idx) => (
            <span key={`${seg.path}-${idx}`} className="json-crumb-item">
              {idx > 0 && <ChevronRight size={11.5} className="json-crumb-sep" />}
              <button
                type="button"
                className={`json-crumb-btn ${idx === breadcrumbs.length - 1 ? "is-current" : ""} ${seg.isArrayItem ? "is-index" : ""}`}
                title={`${seg.path}`}
                onClick={() => jumpToOffset(seg.offset)}
              >
                {seg.label}
              </button>
            </span>
          ))}
        </div>
        <button
          type="button"
          className={`json-crumb-copy ${copiedPath ? "is-copied" : ""}`}
          title={`${t("复制路径")}: ${fullPath}`}
          onClick={() => void handleCopyPath()}
        >
          {copiedPath ? <Check size={12} strokeWidth={2.2} /> : <Copy size={12} strokeWidth={1.9} />}
          <span>{copiedPath ? t("已复制") : t("复制路径")}</span>
        </button>
      </div>

      {/* Live Syntax Error Diagnostic Banner */}
      {diagnostic && (
        <div className="json-diagnostic-bar is-error" role="alert">
          <button
            type="button"
            className="json-diagnostic-jump"
            title={t("点击定位到语法错误处")}
            onClick={() => jumpToOffset(diagnostic.offset, diagnostic.endOffset)}
          >
            <AlertTriangle size={13.5} strokeWidth={2} />
            <span className="json-diagnostic-loc">
              {t("第 {line} 行，第 {col} 列", { line: diagnostic.line, col: diagnostic.column })}
            </span>
            <span className="json-diagnostic-msg">{diagnostic.message}</span>
          </button>

          {diagnostic.repairHint === "unescape" && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => onAction("smartUnescape")}
            >
              {t("智能去转义并格式化")}
            </button>
          )}
          {diagnostic.repairHint === "repair" && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => onAction("repair")}
            >
              {t("尝试自动修复")}
            </button>
          )}
        </div>
      )}

      {/* Escaped JSON String Hint Banner (Common for Redis / Java Log Payloads) */}
      {escapedPayloadDetected && (
        <div className="json-diagnostic-bar is-info" role="status">
          <div className="json-diagnostic-info">
            <Sparkles size={13.5} strokeWidth={2} />
            <span>{t("检测到转义 JSON 字符串（常见于 Redis / Java 交互数据），可一键剥壳展开。")}</span>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => onAction("smartUnescape")}
          >
            {t("智能去转义并格式化")}
          </button>
        </div>
      )}

      <div className="json-stage">
        <CodeMirror
          ref={editorRef}
          value={value}
          height="100%"
          theme="none"
          extensions={extensions}
          onChange={onChange}
          basicSetup={{
            lineNumbers: true,
            foldGutter: true,
            highlightActiveLine: true,
            highlightActiveLineGutter: true,
            autocompletion: false,
          }}
        />
      </div>

      {javaModalOpen && (
        <JavaCodegenModal
          jsonText={value}
          fileName={fileName}
          onNotify={onNotify}
          onClose={() => setJavaModalOpen(false)}
          t={t}
        />
      )}
    </div>
  );
}
