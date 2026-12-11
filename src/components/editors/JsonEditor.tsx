import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  AlertTriangle,
  ArrowDownAZ,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Code2,
  Copy,
  Download,
  FileCheck2,
  FolderOpen,
  Search,
  Sparkles,
  Unlink2,
  Wand2,
  X,
} from "lucide-react";
import CodeMirror, {
  oneDarkHighlightStyle,
  type ReactCodeMirrorRef,
} from "@uiw/react-codemirror";
import {
  autocompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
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
  hoverTooltip,
  type DecorationSet,
  type Tooltip,
  type ViewUpdate,
} from "@codemirror/view";
import type { FileNode, JsonTransform, ResolvedTheme } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { chooseDocumentFile, isDesktopRuntime, readTextFile, saveExportedTextFile } from "../../lib/desktop";
import { evaluateJsonPath, isMultiMatchJsonPath, jsonToCsv } from "../../lib/json";
import { parseJsonFlexible } from "../../lib/jsonFormats";
import { baseName, relativePath } from "../../lib/paths";
import {
  diagnoseJsonSyntax,
  isEscapedJsonStringPayload,
  jsonPathAtOffset,
  type JsonDiagnostic,
} from "../../lib/jsonTools";
import {
  extractDeclaredSchemaRef,
  fetchRemoteSchemaWithCache,
  getJsonSchemaCompletions,
  getJsonSchemaHover,
  isRemoteSchemaRef,
  listWorkspaceSchemaFiles,
  loadStoredSchemaBinding,
  resolveLocalSchemaPath,
  saveStoredSchemaBinding,
  validateJsonAgainstSchema,
  type JsonSchemaIssue,
  type JsonSchemaObject,
} from "../../lib/jsonSchema";
import { JavaCodegenModal } from "./JavaCodegenModal";

export interface JsonEditorProps {
  value: string;
  fileName?: string;
  filePath?: string;
  workspaceRoot?: string;
  workspaceTree?: FileNode[];
  workspaceChangeTick?: number;
  fastMode?: boolean;
  allowRemoteSchema?: boolean;
  resolvedTheme: ResolvedTheme;
  onChange: (value: string) => void;
  onAction: (action: JsonTransform) => void;
  onExportCsv?: () => void;
  onNotify?: (message: string) => void;
  editorRef: RefObject<ReactCodeMirrorRef>;
  t: Translator;
}

const BRACKET_PALETTE_COUNT = 6;
const MAX_RAINBOW_DOC_LEN = 300_000;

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
      // Skip expensive full-doc bracket scan on large JSON (> 300 KB) to guarantee 60fps typing
      if (view.state.doc.length > MAX_RAINBOW_DOC_LEN) {
        return Decoration.none;
      }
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
const setSchemaIssuesEffect = StateEffect.define<JsonSchemaIssue[]>();

const jsonSchemaDiagnosticField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(decorations, tr) {
    let next = decorations.map(tr.changes);
    for (const effect of tr.effects) {
      if (effect.is(setSchemaIssuesEffect)) {
        const list = effect.value;
        if (!list.length || tr.state.doc.length === 0) {
          next = Decoration.none;
        } else {
          const docLen = tr.state.doc.length;
          const ranges = list
            .map((issue) => ({
              from: Math.max(0, Math.min(issue.from, docLen - 1)),
              to: Math.max(1, Math.min(issue.to, docLen)),
              cls:
                issue.severity === "warning"
                  ? "cm-json-schema-warning"
                  : "cm-json-schema-error",
            }))
            .filter((r) => r.to > r.from)
            .sort((a, b) => a.from - b.from || a.to - b.to);

          const builder = new RangeSetBuilder<Decoration>();
          let lastFrom = -1;
          for (const r of ranges) {
            if (r.from < lastFrom) continue;
            lastFrom = r.from;
            builder.add(r.from, r.to, Decoration.mark({ class: r.cls }));
          }
          next = builder.finish();
        }
      }
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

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
  filePath,
  workspaceRoot,
  workspaceTree,
  workspaceChangeTick = 0,
  fastMode = false,
  allowRemoteSchema = false,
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
  const [schemaMenuOpen, setSchemaMenuOpen] = useState(false);
  const [javaModalOpen, setJavaModalOpen] = useState(false);
  const [queryBarOpen, setQueryBarOpen] = useState(false);
  const [jsonPathQuery, setJsonPathQuery] = useState("");
  const [copiedPath, setCopiedPath] = useState(false);
  const flexibleParsed = useMemo(() => parseJsonFlexible(value, filePath), [filePath, value]);
  const [diagnostic, setDiagnostic] = useState<JsonDiagnostic | null>(() =>
    flexibleParsed.dialect !== "jsonl" ? diagnoseJsonSyntax(value, filePath) : null,
  );
  const [manualSchemaPath, setManualSchemaPath] = useState<string | null>(() =>
    loadStoredSchemaBinding(filePath),
  );
  const [loadedSchema, setLoadedSchema] = useState<{
    schema: JsonSchemaObject;
    label: string;
    source: "declared" | "bound";
  } | null>(null);
  const [schemaLoadError, setSchemaLoadError] = useState<string | null>(null);
  const [schemaIssues, setSchemaIssues] = useState<JsonSchemaIssue[]>([]);
  const [activeIssueIdx, setActiveIssueIdx] = useState(0);
  const toolsMenuRef = useRef<HTMLDivElement>(null);
  const schemaMenuRef = useRef<HTMLDivElement>(null);
  const loadedSchemaRef = useRef<JsonSchemaObject | null>(null);
  loadedSchemaRef.current = loadedSchema?.schema ?? null;
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    setManualSchemaPath(loadStoredSchemaBinding(filePath));
    setLoadedSchema(null);
    setSchemaLoadError(null);
    setSchemaIssues([]);
    setActiveIssueIdx(0);
  }, [filePath]);

  const declaredSchemaRef = useMemo(() => extractDeclaredSchemaRef(value), [value]);
  const declaredIsRemote = Boolean(declaredSchemaRef && isRemoteSchemaRef(declaredSchemaRef));
  const workspaceSchemaFiles = useMemo(
    () => (workspaceTree ? listWorkspaceSchemaFiles(workspaceTree) : []),
    [workspaceTree],
  );

  // Resolve & load external JSON Schema (manual binding overrides $schema declaration)
  useEffect(() => {
    let cancelled = false;
    const declaredPath = declaredSchemaRef
      ? resolveLocalSchemaPath(declaredSchemaRef, workspaceRoot, filePath)
      : null;
    const targetPath = manualSchemaPath || declaredPath;
    const source: "declared" | "bound" = manualSchemaPath ? "bound" : "declared";

    if (!targetPath) {
      if (declaredIsRemote && declaredSchemaRef && allowRemoteSchema) {
        setLoadedSchema(null);
        setSchemaLoadError(null);
        void fetchRemoteSchemaWithCache(declaredSchemaRef)
          .then((remoteSchema) => {
            if (cancelled) return;
            const label = declaredSchemaRef.split("/").pop() || declaredSchemaRef;
            setLoadedSchema({
              schema: remoteSchema,
              label,
              source: "declared",
            });
            setSchemaLoadError(null);
          })
          .catch((reason) => {
            if (cancelled) return;
            setLoadedSchema(null);
            setSchemaLoadError(String(reason));
          });
        return () => {
          cancelled = true;
        };
      }
      setLoadedSchema(null);
      setSchemaLoadError(null);
      return;
    }

    setLoadedSchema(null);
    setSchemaLoadError(null);
    void readTextFile(targetPath)
      .then((rawSchema) => {
        if (cancelled) return;
        const parsed: unknown = JSON.parse(rawSchema);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new Error("Root schema must be a JSON object");
        }
        setLoadedSchema({
          schema: parsed as JsonSchemaObject,
          label: baseName(targetPath),
          source,
        });
        setSchemaLoadError(null);
      })
      .catch((reason) => {
        if (cancelled) return;
        setLoadedSchema(null);
        setSchemaLoadError(String(reason));
      });

    return () => {
      cancelled = true;
    };
  }, [
    allowRemoteSchema,
    declaredIsRemote,
    declaredSchemaRef,
    filePath,
    manualSchemaPath,
    workspaceChangeTick,
    workspaceRoot,
  ]);

  // Debounced live syntax & JSON Schema diagnostic
  useEffect(() => {
    const delayMs = fastMode ? 500 : 140;
    const timer = window.setTimeout(() => {
      const syntaxDiag =
        flexibleParsed.dialect !== "jsonl" ? diagnoseJsonSyntax(value, filePath) : null;
      setDiagnostic(syntaxDiag);
      if (!fastMode && !syntaxDiag && loadedSchema?.schema && flexibleParsed.ok) {
        try {
          const issues = validateJsonAgainstSchema(value, flexibleParsed.data, loadedSchema.schema);
          setSchemaIssues(issues);
          setActiveIssueIdx((prev) => (issues.length === 0 ? 0 : Math.min(prev, issues.length - 1)));
        } catch {
          setSchemaIssues([]);
        }
      } else {
        setSchemaIssues([]);
      }
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [fastMode, filePath, flexibleParsed, loadedSchema, value]);

  const jsonPathEval = useMemo(() => {
    if (!queryBarOpen || !flexibleParsed.ok || !jsonPathQuery.trim()) {
      return { active: false, found: false };
    }
    return evaluateJsonPath(flexibleParsed.data, jsonPathQuery);
  }, [flexibleParsed, jsonPathQuery, queryBarOpen]);

  // Push diagnostic decorations into CodeMirror state whenever diagnostics change
  useEffect(() => {
    const view = editorRef.current?.view;
    if (!view) return;
    view.dispatch({
      effects: [
        setJsonDiagnosticEffect.of(diagnostic),
        setSchemaIssuesEffect.of(diagnostic ? [] : schemaIssues),
      ],
    });
  }, [diagnostic, editorRef, schemaIssues, value]);

  // Close Smart Tools / Schema dropdowns on outside click or Escape
  useEffect(() => {
    if (!toolsMenuOpen && !schemaMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(event.target as Node)) {
        setToolsMenuOpen(false);
      }
      if (schemaMenuRef.current && !schemaMenuRef.current.contains(event.target as Node)) {
        setSchemaMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setToolsMenuOpen(false);
        setSchemaMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [schemaMenuOpen, toolsMenuOpen]);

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

  const schemaCompletionExtension = useMemo(
    () =>
      autocompletion({
        activateOnTyping: true,
        override: [
          (context: CompletionContext): CompletionResult | null => {
            const schema = loadedSchemaRef.current;
            if (!schema) return null;
            const doc = context.state.doc.toString();
            const res = getJsonSchemaCompletions(doc, context.pos, schema);
            if (!res) return null;
            const translateFn = tRef.current;
            const options: Completion[] = res.items.map((item) => ({
              label: item.label,
              apply: item.insertText,
              type: item.kind === "property" ? "property" : "enum",
              detail: [item.required ? translateFn("必填") : undefined, item.detail]
                .filter(Boolean)
                .join(" · "),
              info: item.info,
              boost: item.boost,
            }));
            return {
              from: res.from,
              to: res.to,
              options,
              validFor: /^[A-Za-z0-9_$-]*$/,
            };
          },
        ],
      }),
    [],
  );

  const schemaHoverExtension = useMemo(
    () =>
      hoverTooltip((view, pos): Tooltip | null => {
        const schema = loadedSchemaRef.current;
        if (!schema) return null;
        const info = getJsonSchemaHover(view.state.doc.toString(), pos, schema);
        if (!info) return null;
        const translateFn = tRef.current;
        return {
          pos: info.from,
          end: info.to,
          above: true,
          create() {
            const dom = document.createElement("div");
            dom.className = "cm-json-schema-tooltip";

            const header = document.createElement("div");
            header.className = "cm-schema-tip-header";
            const pathEl = document.createElement("span");
            pathEl.className = "cm-schema-tip-path";
            pathEl.textContent = info.title ? `${info.title} (${info.path})` : info.path;
            header.appendChild(pathEl);

            if (info.typeLabel) {
              const typeEl = document.createElement("span");
              typeEl.className = "cm-schema-tip-type";
              typeEl.textContent = info.typeLabel;
              header.appendChild(typeEl);
            }
            if (info.required) {
              const reqEl = document.createElement("span");
              reqEl.className = "cm-schema-tip-req";
              reqEl.textContent = translateFn("必填");
              header.appendChild(reqEl);
            }
            dom.appendChild(header);

            if (info.description) {
              const desc = document.createElement("div");
              desc.className = "cm-schema-tip-desc";
              desc.textContent = info.description;
              dom.appendChild(desc);
            }
            if (info.enumValues && info.enumValues.length > 0) {
              const enumEl = document.createElement("div");
              enumEl.className = "cm-schema-tip-meta";
              enumEl.textContent = `enum: ${info.enumValues.join(" | ")}`;
              dom.appendChild(enumEl);
            }
            if (info.defaultValue !== undefined) {
              const defEl = document.createElement("div");
              defEl.className = "cm-schema-tip-meta";
              defEl.textContent = `default: ${info.defaultValue}`;
              dom.appendChild(defEl);
            }

            return { dom };
          },
        };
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
      jsonSchemaDiagnosticField,
      schemaCompletionExtension,
      schemaHoverExtension,
      selectionListener,
      isDark ? darkChromeTheme : lightChromeTheme,
      syntaxHighlighting(isDark ? oneDarkHighlightStyle : defaultHighlightStyle),
    ];
  }, [resolvedTheme, schemaCompletionExtension, schemaHoverExtension, selectionListener]);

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

  const handleBindSchemaPath = (path: string | null) => {
    setManualSchemaPath(path);
    if (filePath) {
      saveStoredSchemaBinding(filePath, path);
    }
    setSchemaMenuOpen(false);
  };

  const handleChooseLocalSchemaFile = async () => {
    setSchemaMenuOpen(false);
    if (!isDesktopRuntime()) return;
    try {
      const picked = await chooseDocumentFile(t("绑定 JSON Schema"), "JSON Schema");
      if (typeof picked === "string") {
        handleBindSchemaPath(picked);
      }
    } catch (reason) {
      setSchemaLoadError(String(reason));
    }
  };

  const jumpToSchemaIssue = (index: number) => {
    if (schemaIssues.length === 0) return;
    const normalized = (index + schemaIssues.length) % schemaIssues.length;
    setActiveIssueIdx(normalized);
    const issue = schemaIssues[normalized];
    if (issue) {
      jumpToOffset(issue.from, issue.to);
    }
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

          <div className="json-tools-dropdown-wrap" ref={schemaMenuRef}>
            <button
              type="button"
              className={`tool-btn json-schema-btn ${
                loadedSchema
                  ? schemaIssues.length > 0
                    ? "is-error"
                    : "is-valid"
                  : schemaLoadError || (declaredIsRemote && !allowRemoteSchema)
                    ? "is-warn"
                    : ""
              } ${schemaMenuOpen ? "is-active" : ""}`}
              aria-expanded={schemaMenuOpen}
              aria-haspopup="menu"
              title={
                loadedSchema
                  ? `${loadedSchema.label} · ${
                      schemaIssues.length === 0
                        ? t("Schema 校验通过")
                        : t("Schema：{count} 项问题", { count: schemaIssues.length })
                    }`
                  : t("绑定 JSON Schema")
              }
              onClick={() => setSchemaMenuOpen((open) => !open)}
            >
              {loadedSchema && schemaIssues.length === 0 ? (
                <CheckCircle2 size={12.5} strokeWidth={2} />
              ) : (
                <FileCheck2 size={12.5} strokeWidth={1.9} />
              )}
              <span>
                {loadedSchema
                  ? schemaIssues.length > 0
                    ? t("Schema：{count} 项问题", { count: schemaIssues.length })
                    : `Schema ✓`
                  : "Schema"}
              </span>
              <ChevronDown size={11.5} strokeWidth={2} />
            </button>

            {schemaMenuOpen && (
              <div className="json-tools-popover json-schema-popover" role="menu">
                {loadedSchema && (
                  <div className="json-schema-active-banner">
                    <div className="json-schema-active-name">{loadedSchema.label}</div>
                    <div className="json-schema-active-meta">
                      {loadedSchema.source === "declared"
                        ? t("自动检测（$schema）")
                        : t("绑定 JSON Schema")}
                      {" · "}
                      {schemaIssues.length === 0
                        ? t("Schema 校验通过")
                        : t("Schema：{count} 项问题", { count: schemaIssues.length })}
                    </div>
                  </div>
                )}

                {declaredIsRemote && !manualSchemaPath && !allowRemoteSchema && (
                  <div className="json-schema-hint-box">
                    {t("远程 $schema 地址不支持离线拉取，请在下方绑定本地 Schema 文件")}
                  </div>
                )}

                {schemaLoadError && (
                  <div className="json-schema-error-box">
                    {t("加载 Schema 失败：{reason}", { reason: schemaLoadError })}
                  </div>
                )}

                <div className="json-schema-section-label">{t("工作区内的 Schema 文件")}</div>
                {workspaceSchemaFiles.length > 0 ? (
                  workspaceSchemaFiles.slice(0, 12).map((node) => {
                    const rel = workspaceRoot ? relativePath(workspaceRoot, node.path) : node.name;
                    const isBound = manualSchemaPath === node.path;
                    return (
                      <button
                        key={node.path}
                        type="button"
                        className={`menu-item ${isBound ? "is-selected" : ""}`}
                        role="menuitem"
                        onClick={() => handleBindSchemaPath(node.path)}
                      >
                        <span className="menu-item-icon">
                          {isBound ? <Check size={13} strokeWidth={2.2} /> : <FileCheck2 size={13} strokeWidth={1.85} />}
                        </span>
                        <span className="menu-item-label" title={rel}>
                          {rel}
                        </span>
                      </button>
                    );
                  })
                ) : (
                  <div className="json-schema-empty">{t("未发现工作区 Schema 文件")}</div>
                )}

                {isDesktopRuntime() && (
                  <>
                    <div className="menu-separator" role="separator" />
                    <button
                      type="button"
                      className="menu-item"
                      role="menuitem"
                      onClick={() => void handleChooseLocalSchemaFile()}
                    >
                      <span className="menu-item-icon">
                        <FolderOpen size={13.5} strokeWidth={1.85} />
                      </span>
                      <span className="menu-item-label">{t("选择本地 Schema 文件…")}</span>
                    </button>
                  </>
                )}

                {manualSchemaPath && (
                  <>
                    <div className="menu-separator" role="separator" />
                    <button
                      type="button"
                      className="menu-item is-danger"
                      role="menuitem"
                      onClick={() => handleBindSchemaPath(null)}
                    >
                      <span className="menu-item-icon">
                        <Unlink2 size={13.5} strokeWidth={1.85} />
                      </span>
                      <span className="menu-item-label">{t("解除 Schema 绑定")}</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            className={`tool-btn ${queryBarOpen ? "is-active" : ""}`}
            title={t("JSONPath 查询与提取（支持 $.. 与 [?(...)] 过滤）")}
            onClick={() => setQueryBarOpen((v) => !v)}
          >
            <Search size={12.5} strokeWidth={1.9} />
            <span>JSONPath</span>
          </button>

          {flexibleParsed.dialect !== "json" && (
            <span className="csv-stat-chip" title={t("已自动识别当前 JSON 扩展方言")}>
              {flexibleParsed.dialect === "jsonl"
                ? `JSONL · ${flexibleParsed.ok ? (flexibleParsed.lineCount ?? 0) : 0} ${t("行")}`
                : "JSONC"}
            </span>
          )}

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

      {/* Interactive JSONPath Query Bar in Source View */}
      {queryBarOpen && (
        <div className="json-path-result-bar" role="region" aria-label="JSONPath">
          <span className="json-path-tag">JSONPath</span>
          <input
            type="text"
            className="csv-filter-input"
            value={jsonPathQuery}
            onChange={(e) => setJsonPathQuery(e.target.value)}
            placeholder={t("输入 JSONPath，如 $..id 或 $.items[?(@.price > 100)]")}
            aria-label="JSONPath"
          />
          {jsonPathQuery && (
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              aria-label={t("清空筛选")}
              onClick={() => setJsonPathQuery("")}
            >
              <X size={12.5} strokeWidth={2} />
            </button>
          )}
          {jsonPathEval.active &&
            (jsonPathEval.error ? (
              <span className="json-path-error">{t(jsonPathEval.error)}</span>
            ) : jsonPathEval.found ? (
              <>
                <span className="json-schema-counter">
                  {t("{count} 项命中", {
                    count:
                      isMultiMatchJsonPath(jsonPathQuery) && Array.isArray(jsonPathEval.value)
                        ? jsonPathEval.value.length
                        : 1,
                  })}
                </span>
                <code className="json-path-preview">
                  {JSON.stringify(jsonPathEval.value)?.slice(0, 160)}
                </code>
                <button
                  type="button"
                  className="json-action-pill"
                  onClick={() => {
                    const out = JSON.stringify(jsonPathEval.value, null, 2);
                    void navigator.clipboard?.writeText(out);
                    onNotify?.(t("已复制 JSONPath 查询结果"));
                  }}
                >
                  <Copy size={11} strokeWidth={2} />
                  <span>{t("复制结果")}</span>
                </button>
                <button
                  type="button"
                  className="json-action-pill"
                  onClick={() => {
                    try {
                      const { csv, rowCount } = jsonToCsv(JSON.stringify(jsonPathEval.value));
                      void saveExportedTextFile({
                        title: t("导出查询结果为 CSV"),
                        defaultPath: "jsonpath-result.csv",
                        filterName: "CSV",
                        extensions: ["csv"],
                        content: csv,
                        encoding: "utf-8-bom",
                      }).then((saved) => {
                        if (saved) onNotify?.(t("已导出 {rows} 行查询结果", { rows: rowCount }));
                      });
                    } catch {
                      onNotify?.(t("当前查询结果无法直接转为表格"));
                    }
                  }}
                >
                  <Download size={11} strokeWidth={2} />
                  <span>{t("导出结果 CSV")}</span>
                </button>
              </>
            ) : (
              <span className="json-path-miss">{t("未命中节点")}</span>
            ))}
        </div>
      )}

      {/* JSONL Per-Line Diagnostic Warning */}
      {flexibleParsed.dialect === "jsonl" &&
        flexibleParsed.invalidLines &&
        flexibleParsed.invalidLines.length > 0 && (
          <div className="json-diagnostic-bar is-error" role="alert">
            <AlertTriangle size={13.5} strokeWidth={2} />
            <span className="json-diagnostic-msg">
              {t("JSONL 检测到 {count} 行格式错误（首处第 {line} 行：{msg}）", {
                count: flexibleParsed.invalidLines.length,
                line: flexibleParsed.invalidLines[0].line,
                msg: flexibleParsed.invalidLines[0].message,
              })}
            </span>
          </div>
        )}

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

      {/* Live JSON Schema Diagnostics Banner */}
      {!diagnostic && schemaIssues.length > 0 && (() => {
        const currentIssue = schemaIssues[Math.min(activeIssueIdx, schemaIssues.length - 1)];
        return (
          <div className="json-diagnostic-bar is-schema" role="status" data-testid="json-schema-banner">
            <button
              type="button"
              className="json-diagnostic-jump"
              onClick={() => jumpToOffset(currentIssue.from, currentIssue.to)}
            >
              <AlertTriangle size={13.5} strokeWidth={2} />
              <span className="json-diagnostic-loc">
                {t("第 {line} 行，第 {col} 列", {
                  line: currentIssue.line,
                  col: currentIssue.column,
                })}
              </span>
              <span className="json-schema-issue-path">{currentIssue.jsonPath}</span>
              <span className="json-diagnostic-msg">
                {t(currentIssue.messageKey, currentIssue.messageParams)}
              </span>
            </button>
            <div className="json-schema-nav">
              <span className="json-schema-counter">
                {Math.min(activeIssueIdx + 1, schemaIssues.length)} / {schemaIssues.length}
              </span>
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                title={t("上一个问题")}
                aria-label={t("上一个问题")}
                onClick={() => jumpToSchemaIssue(activeIssueIdx - 1)}
              >
                <ChevronLeft size={13} strokeWidth={2} />
              </button>
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                title={t("下一个问题")}
                aria-label={t("下一个问题")}
                onClick={() => jumpToSchemaIssue(activeIssueIdx + 1)}
              >
                <ChevronRight size={13} strokeWidth={2} />
              </button>
            </div>
          </div>
        );
      })()}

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
          filePath={filePath}
          onBindSchemaPath={handleBindSchemaPath}
          onNotify={onNotify}
          onClose={() => setJavaModalOpen(false)}
          t={t}
        />
      )}
    </div>
  );
}
