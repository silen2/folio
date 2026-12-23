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
  keymap,
  type DecorationSet,
  type Tooltip,
  type ViewUpdate,
} from "@codemirror/view";
import type { FileNode, JsonTransform, ResolvedTheme } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { chooseDocumentFile, isDesktopRuntime, readTextFile, saveExportedTextFile } from "../../lib/desktop";
import { evaluateJsonPath, isMultiMatchJsonPath, jsonToCsv } from "../../lib/json";
import { parseJsonFlexible } from "../../lib/jsonFormats";
import {
  hasJsoncCommentOutsideString,
  isKnownJsoncFilePath,
  parseJsonLossless,
  stringifyJsonLossless,
  stripJsoncCommentsAndTrailingCommas,
} from "../../lib/jsonShared";
import { baseName, relativePath } from "../../lib/paths";
import {
  buildJsonlLineRecordIndex,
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
import { Modal } from "../overlays/Modal";
import {
  jsonToQueryString,
  jsonToYaml,
  queryStringToJson,
  yamlToJson,
} from "../../lib/jsonConversions";
import {
  createCursorPositionExtension,
  createSharedEditorExtensions,
  type CursorPosition,
} from "../../lib/cmShared";
import { computeMinimalTextDiff } from "../../lib/markdownHelpers";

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
  wordWrap?: boolean;
  showWhitespace?: boolean;
  tabSize?: 2 | 4;
  onCursorChange?: (pos: CursorPosition) => void;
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
        if (ch === "/" && text[i + 1] === "/") {
          i += 2;
          while (i < text.length && text[i] !== "\n") i += 1;
          continue;
        }
        if (ch === "/" && text[i + 1] === "*") {
          i += 2;
          while (i + 1 < text.length && !(text[i] === "*" && text[i + 1] === "/")) i += 1;
          i = Math.min(text.length, i + 1);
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
    if (ch === "/" && text[i + 1] === "/") {
      i += 2;
      while (i < text.length && text[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      i += 2;
      while (i + 1 < text.length && !(text[i] === "*" && text[i + 1] === "/")) i += 1;
      i = Math.min(text.length, i + 1);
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
  wordWrap = false,
  showWhitespace = false,
  tabSize = 2,
  onCursorChange,
  editorRef,
  t,
}: JsonEditorProps) {
  const onCursorChangeRef = useRef(onCursorChange);
  onCursorChangeRef.current = onCursorChange;
  const [cursorOffset, setCursorOffset] = useState(0);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [toolsMenuAlignRight, setToolsMenuAlignRight] = useState(false);
  const [schemaMenuOpen, setSchemaMenuOpen] = useState(false);
  const [schemaMenuAlignRight, setSchemaMenuAlignRight] = useState(false);
  const [javaModalOpen, setJavaModalOpen] = useState(false);
  const [convertModalOpen, setConvertModalOpen] = useState(false);
  const [convertTab, setConvertTab] = useState<"to-yaml" | "from-yaml" | "query">("to-yaml");
  const [yamlInput, setYamlInput] = useState("");
  const [queryInput, setQueryInput] = useState("");
  const [localWordWrap, setLocalWordWrap] = useState(wordWrap);
  useEffect(() => {
    setLocalWordWrap(wordWrap);
  }, [wordWrap]);
  const toggleWordWrap = useCallback(() => {
    setLocalWordWrap((prev) => !prev);
    return true;
  }, []);

  const lfValue = useMemo(() => (value.includes("\r\n") ? value.replace(/\r\n/g, "\n") : value), [value]);
  const lineEndingRef = useRef<"\r\n" | "\n">(value.includes("\r\n") ? "\r\n" : "\n");
  if (value.includes("\r\n")) {
    lineEndingRef.current = "\r\n";
  } else if (value.includes("\n") && !value.includes("\r\n")) {
    lineEndingRef.current = "\n";
  }
  const lfValueRef = useRef(lfValue);
  lfValueRef.current = lfValue;
  const lastLocalDocRef = useRef(lfValue);
  const suppressExternalEmitRef = useRef(false);
  const [cmReadyTick, setCmReadyTick] = useState(0);
  // Pass only an initial doc snapshot per file so @uiw/react-codemirror's internal
  // 200ms typingLatch never collides with our minimal-diff external sync dispatcher.
  const initialCmDoc = useMemo(
    () => lfValueRef.current,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filePath],
  );
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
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

  // Sole external-change dispatcher (minimal diff preserves cursor, scroll, and code folds)
  useEffect(() => {
    const view = editorRef.current?.view;
    if (!view) {
      lastLocalDocRef.current = lfValue;
      return;
    }
    const currentDoc = view.state.doc.toString();
    if (lfValue !== currentDoc && lfValue !== lastLocalDocRef.current) {
      lastLocalDocRef.current = lfValue;
      const diff = computeMinimalTextDiff(currentDoc, lfValue);
      suppressExternalEmitRef.current = true;
      try {
        view.dispatch({
          changes: { from: diff.start, to: diff.end, insert: diff.inserted },
        });
      } finally {
        suppressExternalEmitRef.current = false;
      }
    }
  }, [cmReadyTick, editorRef, lfValue]);
  const [queryBarOpen, setQueryBarOpen] = useState(false);
  const [jsonPathQuery, setJsonPathQuery] = useState("");
  const [copiedPath, setCopiedPath] = useState(false);
  const flexibleParsed = useMemo(() => parseJsonFlexible(lfValue, filePath), [filePath, lfValue]);
  const [diagnostic, setDiagnostic] = useState<JsonDiagnostic | null>(() =>
    flexibleParsed.dialect !== "jsonl" ? diagnoseJsonSyntax(lfValue, filePath) : null,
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

  const prevFilePathRef = useRef(filePath);
  useEffect(() => {
    lineEndingRef.current = value.includes("\r\n") ? "\r\n" : "\n";
    const fileChanged = prevFilePathRef.current !== filePath;
    prevFilePathRef.current = filePath;
    if (!fileChanged) return;
    setManualSchemaPath(loadStoredSchemaBinding(filePath));
    setLoadedSchema(null);
    setSchemaLoadError(null);
    setSchemaIssues([]);
    setActiveIssueIdx(0);
    setConvertModalOpen(false);
    setYamlInput("");
    setQueryInput("");
    setJavaModalOpen(false);
    setQueryBarOpen(false);
    setJsonPathQuery("");
    setToolsMenuOpen(false);
    setSchemaMenuOpen(false);
    setDiagnostic(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
        const cleanedSchema =
          isKnownJsoncFilePath(targetPath) || hasJsoncCommentOutsideString(rawSchema)
            ? stripJsoncCommentsAndTrailingCommas(rawSchema)
            : rawSchema;
        const parsed: unknown = parseJsonLossless(cleanedSchema);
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

  // Debounced live syntax & JSON Schema diagnostic (always run on LF-normalized text so offsets match CM6 doc)
  useEffect(() => {
    const delayMs = fastMode ? 500 : 140;
    const timer = window.setTimeout(() => {
      const syntaxDiag = diagnoseJsonSyntax(lfValue, filePath);
      setDiagnostic(syntaxDiag);
      if (
        !fastMode &&
        !syntaxDiag &&
        loadedSchema?.schema &&
        flexibleParsed.ok &&
        !(flexibleParsed.invalidLines && flexibleParsed.invalidLines.length > 0)
      ) {
        try {
          const issues = validateJsonAgainstSchema(lfValue, flexibleParsed.data, loadedSchema.schema, {
            isJsonl: flexibleParsed.dialect === "jsonl",
          });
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
  }, [fastMode, filePath, flexibleParsed, lfValue, loadedSchema]);

  const jsonPathEval = useMemo(() => {
    if (!queryBarOpen || !flexibleParsed.ok || !jsonPathQuery.trim()) {
      return { active: false, found: false };
    }
    try {
      return evaluateJsonPath(flexibleParsed.data, jsonPathQuery);
    } catch (err) {
      return {
        active: true,
        found: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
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
  }, [diagnostic, editorRef, schemaIssues]);

  useEffect(() => {
    const onDismiss = () => {
      setToolsMenuOpen(false);
      setSchemaMenuOpen(false);
    };
    window.addEventListener("folio:dismiss-popovers", onDismiss);
    return () => window.removeEventListener("folio:dismiss-popovers", onDismiss);
  }, []);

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
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape") {
        if (document.querySelector(".modal-backdrop")) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        setToolsMenuOpen(false);
        setSchemaMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [schemaMenuOpen, toolsMenuOpen]);

  const escapedPayloadDetected = useMemo(
    () => !diagnostic && isEscapedJsonStringPayload(lfValue),
    [diagnostic, lfValue],
  );

  const jsonlLineIndex = useMemo(
    () => (flexibleParsed.dialect === "jsonl" ? buildJsonlLineRecordIndex(lfValue) : undefined),
    [flexibleParsed.dialect, lfValue],
  );

  const breadcrumbs = useMemo(
    () =>
      jsonPathAtOffset(
        lfValue,
        cursorOffset,
        flexibleParsed.dialect === "jsonl",
        jsonlLineIndex,
      ),
    [cursorOffset, flexibleParsed.dialect, jsonlLineIndex, lfValue],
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

  const isJsonlRef = useRef(false);
  isJsonlRef.current = flexibleParsed.dialect === "jsonl";

  const schemaCompletionExtension = useMemo(
    () =>
      autocompletion({
        activateOnTyping: true,
        override: [
          (context: CompletionContext): CompletionResult | null => {
            const schema = loadedSchemaRef.current;
            if (!schema) return null;
            const doc = context.state.doc.toString();
            const res = getJsonSchemaCompletions(doc, context.pos, schema, {
              isJsonl: isJsonlRef.current,
            });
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
        const info = getJsonSchemaHover(view.state.doc.toString(), pos, schema, {
          isJsonl: isJsonlRef.current,
        });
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
      ...createSharedEditorExtensions({
        wordWrap: localWordWrap,
        showWhitespace,
        tabSize,
        enableMultiCursor: true,
      }),
      keymap.of([{ key: "Alt-z", run: toggleWordWrap }]),
      createCursorPositionExtension(onCursorChangeRef),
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
  }, [
    localWordWrap,
    resolvedTheme,
    schemaCompletionExtension,
    schemaHoverExtension,
    selectionListener,
    showWhitespace,
    tabSize,
    toggleWordWrap,
  ]);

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

  const yamlOut = useMemo(() => {
    if (!convertModalOpen || !flexibleParsed.ok) return "";
    try {
      return jsonToYaml(flexibleParsed.data);
    } catch (err) {
      return `# ${err instanceof Error ? err.message : String(err)}`;
    }
  }, [convertModalOpen, flexibleParsed]);
  const queryOut = useMemo(() => {
    if (!convertModalOpen || !flexibleParsed.ok) return "";
    try {
      return jsonToQueryString(flexibleParsed.data);
    } catch {
      return "";
    }
  }, [convertModalOpen, flexibleParsed]);
  const fromYamlResult = useMemo(() => {
    if (!convertModalOpen || convertTab !== "from-yaml" || !yamlInput.trim()) {
      return { preview: "", error: "" };
    }
    try {
      return { preview: stringifyJsonLossless(yamlToJson(yamlInput), tabSize), error: "" };
    } catch (err) {
      return { preview: "", error: err instanceof Error ? err.message : String(err) };
    }
  }, [convertModalOpen, convertTab, tabSize, yamlInput]);
  const fromQueryPreview = useMemo(() => {
    if (!convertModalOpen || convertTab !== "query" || !queryInput.trim()) return "";
    return JSON.stringify(queryStringToJson(queryInput), null, tabSize);
  }, [convertModalOpen, convertTab, queryInput, tabSize]);

  const cmBasicSetup = useMemo(
    () => ({
      lineNumbers: true,
      foldGutter: true,
      highlightActiveLine: true,
      highlightActiveLineGutter: true,
      autocompletion: false,
      tabSize,
    }),
    [tabSize],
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
              onClick={(event) => {
                const next = !toolsMenuOpen;
                setSchemaMenuOpen(false);
                if (next) {
                  const btn = event.currentTarget;
                  const rect = btn.getBoundingClientRect();
                  const bounds =
                    btn.closest(".editor-content-viewport")?.getBoundingClientRect() ??
                    btn.closest(".canvas-sheet")?.getBoundingClientRect() ?? {
                      left: 0,
                      right: window.innerWidth,
                    };
                  const spaceRight = bounds.right - rect.left;
                  const spaceLeft = rect.right - bounds.left;
                  setToolsMenuAlignRight(spaceRight < 264 && spaceLeft > spaceRight);
                  window.dispatchEvent(new Event("folio:dismiss-popovers"));
                }
                setToolsMenuOpen(next);
              }}
            >
              <Wand2 size={12.5} strokeWidth={1.9} />
              <span>{t("智能处理")}</span>
              <ChevronDown size={12} strokeWidth={2} />
            </button>

            {toolsMenuOpen && (
              <div
                className={`json-tools-popover ${toolsMenuAlignRight ? "is-align-right" : ""}`}
                role="menu"
              >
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
                <button
                  type="button"
                  className="menu-item"
                  role="menuitem"
                  onClick={() => {
                    setToolsMenuOpen(false);
                    const view = editorRef.current?.view;
                    if (!view) return;
                    const main = view.state.selection.main;
                    if (main.empty) {
                      onNotify?.(t("请先在编辑器中选中一段 JSON 文本"));
                      return;
                    }
                    const fragment = view.state.doc.sliceString(main.from, main.to);
                    try {
                      const parsedFrag = parseJsonLossless(fragment);
                      const formatted = stringifyJsonLossless(parsedFrag, tabSize);
                      view.dispatch({
                        changes: { from: main.from, to: main.to, insert: formatted },
                        selection: { anchor: main.from, head: main.from + formatted.length },
                      });
                      view.focus();
                      onNotify?.(t("已格式化选中的 JSON 片段"));
                    } catch {
                      onNotify?.(t("选中片段不是有效的 JSON"));
                    }
                  }}
                >
                  <span className="menu-item-icon">
                    <Sparkles size={14} strokeWidth={1.85} />
                  </span>
                  <span className="menu-item-label">{t("格式化选中片段")}</span>
                </button>
                <div className="menu-separator" role="separator" />
                <button
                  type="button"
                  className="menu-item"
                  role="menuitem"
                  onClick={() => {
                    setToolsMenuOpen(false);
                    setConvertTab("to-yaml");
                    setYamlInput("");
                    setQueryInput("");
                    setConvertModalOpen(true);
                  }}
                >
                  <span className="menu-item-icon">
                    <Code2 size={14} strokeWidth={1.85} />
                  </span>
                  <span className="menu-item-label">{t("JSON ⇄ YAML / Query 互转…")}</span>
                </button>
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
              onClick={(event) => {
                const next = !schemaMenuOpen;
                setToolsMenuOpen(false);
                if (next) {
                  const btn = event.currentTarget;
                  const rect = btn.getBoundingClientRect();
                  const bounds =
                    btn.closest(".editor-content-viewport")?.getBoundingClientRect() ??
                    btn.closest(".canvas-sheet")?.getBoundingClientRect() ?? {
                      left: 0,
                      right: window.innerWidth,
                    };
                  const spaceRight = bounds.right - rect.left;
                  const spaceLeft = rect.right - bounds.left;
                  setSchemaMenuAlignRight(spaceRight < 320 && spaceLeft > spaceRight);
                  window.dispatchEvent(new Event("folio:dismiss-popovers"));
                }
                setSchemaMenuOpen(next);
              }}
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
              <div
                className={`json-tools-popover json-schema-popover ${schemaMenuAlignRight ? "is-align-right" : ""}`}
                role="menu"
              >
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
                  {stringifyJsonLossless(jsonPathEval.value).slice(0, 160)}
                </code>
                <button
                  type="button"
                  className="json-action-pill"
                  onClick={() => {
                    const out = stringifyJsonLossless(jsonPathEval.value, 2);
                    if (!navigator.clipboard?.writeText) {
                      onNotify?.(t("剪贴板写入失败"));
                      return;
                    }
                    void navigator.clipboard
                      .writeText(out)
                      .then(() => onNotify?.(t("已复制 JSONPath 查询结果")))
                      .catch(() => onNotify?.(t("剪贴板写入失败")));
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
                      const { csv, rowCount } = jsonToCsv(stringifyJsonLossless(jsonPathEval.value));
                      void saveExportedTextFile({
                        title: t("导出查询结果为 CSV"),
                        defaultPath: "jsonpath-result.csv",
                        filterName: "CSV",
                        extensions: ["csv"],
                        content: csv,
                        encoding: "utf-8-bom",
                      })
                        .then((saved) => {
                          if (saved) onNotify?.(t("已导出 {rows} 行查询结果", { rows: rowCount }));
                        })
                        .catch((reason) => {
                          onNotify?.(t("导出失败：{reason}", { reason: String(reason) }));
                        });
                    } catch {
                      onNotify?.(t("当前查询结果无法直接转为表格"));
                    }
                  }}
                >
                  <Download size={11} strokeWidth={2} />
                  <span>{t("导出结果 CSV")}</span>
                </button>
                <button
                  type="button"
                  className="json-action-pill"
                  onClick={() => {
                    const out = stringifyJsonLossless(jsonPathEval.value, 2);
                    void saveExportedTextFile({
                      title: t("导出结果 JSON"),
                      defaultPath: "jsonpath-result.json",
                      filterName: "JSON",
                      extensions: ["json"],
                      content: out,
                    })
                      .then((saved) => {
                        if (saved) onNotify?.(t("已导出 JSONPath 查询结果"));
                      })
                      .catch((reason) => {
                        onNotify?.(t("导出失败：{reason}", { reason: String(reason) }));
                      });
                  }}
                >
                  <Download size={11} strokeWidth={2} />
                  <span>{t("导出结果 JSON")}</span>
                </button>
              </>
            ) : (
              <span className="json-path-miss">{t("未命中节点")}</span>
            ))}
        </div>
      )}

      {/* JSONL Per-Line Diagnostic Warning (clickable jump to first invalid line) */}
      {flexibleParsed.dialect === "jsonl" &&
        flexibleParsed.invalidLines &&
        flexibleParsed.invalidLines.length > 0 && (
          <div className="json-diagnostic-bar is-error" role="alert">
            <button
              type="button"
              className="json-diagnostic-jump"
              title={t("点击定位到语法错误处")}
              onClick={() => {
                if (diagnostic) {
                  jumpToOffset(diagnostic.offset, diagnostic.endOffset);
                }
              }}
            >
              <AlertTriangle size={13.5} strokeWidth={2} />
              <span className="json-diagnostic-msg">
                {t("JSONL 检测到 {count} 行格式错误（首处第 {line} 行：{msg}）", {
                  count: flexibleParsed.invalidLines.length,
                  line: flexibleParsed.invalidLines[0].line,
                  msg: flexibleParsed.invalidLines[0].message,
                })}
              </span>
            </button>
          </div>
        )}

      {/* Live Syntax Error Diagnostic Banner */}
      {diagnostic && flexibleParsed.dialect !== "jsonl" && (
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
          key={filePath ?? "json-doc"}
          ref={editorRef}
          className="json-cm-editor"
          value={initialCmDoc}
          height="100%"
          theme="none"
          extensions={extensions}
          onCreateEditor={handleCmCreateEditor}
          onChange={handleCmChange}
          basicSetup={cmBasicSetup}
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

      {convertModalOpen && (
        <Modal onClose={() => setConvertModalOpen(false)}>
          <div
            className="text-affix-dialog"
            style={{ width: "min(640px, 94vw)" }}
            role="dialog"
            aria-modal="true"
            aria-label={t("JSON ⇄ YAML / Query 互转")}
          >
            <div className="text-affix-header">
              <div className="text-affix-title">
                <Code2 size={15} strokeWidth={2} />
                <h3>{t("JSON ⇄ YAML / Query 互转")}</h3>
              </div>
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                aria-label={t("关闭")}
                onClick={() => setConvertModalOpen(false)}
              >
                <X size={14} strokeWidth={2} />
              </button>
            </div>
            <div className="text-affix-tabs">
              <button
                type="button"
                className={`text-affix-tab ${convertTab === "to-yaml" ? "is-active" : ""}`}
                onClick={() => setConvertTab("to-yaml")}
              >
                {t("JSON 转 YAML")}
              </button>
              <button
                type="button"
                className={`text-affix-tab ${convertTab === "from-yaml" ? "is-active" : ""}`}
                onClick={() => setConvertTab("from-yaml")}
              >
                {t("YAML 转 JSON")}
              </button>
              <button
                type="button"
                className={`text-affix-tab ${convertTab === "query" ? "is-active" : ""}`}
                onClick={() => setConvertTab("query")}
              >
                {t("JSON ⇄ URL Query")}
              </button>
            </div>
            <div className="text-affix-body">
              {convertTab === "to-yaml" ? (
                <>
                  {!flexibleParsed.ok && (
                    <div className="json-path-error">{flexibleParsed.error}</div>
                  )}
                  <textarea
                    readOnly
                    rows={14}
                    value={yamlOut}
                    style={{
                      width: "100%",
                      fontFamily: "var(--font-mono)",
                      fontSize: 12.5,
                      padding: 10,
                      borderRadius: 8,
                      border: "1px solid var(--border-subtle)",
                      background: "var(--bg-surface)",
                      color: "var(--text-primary)",
                      resize: "vertical",
                    }}
                  />
                  <div className="text-affix-footer">
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={!yamlOut}
                      onClick={() => {
                        void navigator.clipboard?.writeText(yamlOut);
                        onNotify?.(t("已复制"));
                      }}
                    >
                      <Copy size={12.5} strokeWidth={2} />
                      <span>{t("复制结果")}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={!yamlOut}
                      onClick={() => {
                        void saveExportedTextFile({
                          title: t("导出 YAML 文件"),
                          defaultPath: `${(fileName ?? "data").replace(/\.[^.]+$/, "")}.yaml`,
                          filterName: "YAML",
                          extensions: ["yaml", "yml"],
                          content: yamlOut,
                        })
                          .then((saved) => {
                            if (saved) onNotify?.(t("已导出 YAML 文件"));
                          })
                          .catch((reason) => {
                            onNotify?.(t("导出失败：{reason}", { reason: String(reason) }));
                          });
                      }}
                    >
                      <Download size={12.5} strokeWidth={2} />
                      <span>{t("导出 YAML 文件")}</span>
                    </button>
                  </div>
                </>
              ) : convertTab === "from-yaml" ? (
                <>
                  <textarea
                    rows={7}
                    value={yamlInput}
                    onChange={(e) => setYamlInput(e.target.value)}
                    placeholder={t("粘贴 YAML 内容（如 Spring application.yml）…")}
                    style={{
                      width: "100%",
                      fontFamily: "var(--font-mono)",
                      fontSize: 12.5,
                      padding: 10,
                      borderRadius: 8,
                      border: "1px solid var(--border-subtle)",
                      background: "var(--bg-surface)",
                      color: "var(--text-primary)",
                    }}
                  />
                  {fromYamlResult.error ? (
                    <div className="json-path-error">{fromYamlResult.error}</div>
                  ) : (
                    fromYamlResult.preview && (
                      <textarea
                        readOnly
                        rows={7}
                        value={fromYamlResult.preview}
                        style={{
                          width: "100%",
                          fontFamily: "var(--font-mono)",
                          fontSize: 12,
                          padding: 10,
                          borderRadius: 8,
                          border: "1px solid var(--border-subtle)",
                          background: "var(--bg-canvas)",
                          color: "var(--text-secondary)",
                        }}
                      />
                    )
                  )}
                  <div className="text-affix-footer">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={!fromYamlResult.preview}
                      onClick={() => {
                        onChange(fromYamlResult.preview);
                        setConvertModalOpen(false);
                        onNotify?.(t("已应用更改"));
                      }}
                    >
                      {t("写回当前 JSON")}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {!flexibleParsed.ok && (
                    <div className="json-path-error">{flexibleParsed.error}</div>
                  )}
                  <label className="text-affix-field">
                    <span>JSON → QueryString</span>
                    <input type="text" readOnly value={queryOut} />
                  </label>
                  <label className="text-affix-field">
                    <span>QueryString → JSON</span>
                    <input
                      type="text"
                      value={queryInput}
                      onChange={(e) => setQueryInput(e.target.value)}
                      placeholder={t("粘贴 URL 或 QueryString（如 ?page=1&tag=a&tag=b）…")}
                      spellCheck={false}
                    />
                  </label>
                  {fromQueryPreview && (
                    <textarea
                      readOnly
                      rows={7}
                      value={fromQueryPreview}
                      style={{
                        width: "100%",
                        fontFamily: "var(--font-mono)",
                        fontSize: 12,
                        padding: 10,
                        borderRadius: 8,
                        border: "1px solid var(--border-subtle)",
                        background: "var(--bg-canvas)",
                        color: "var(--text-secondary)",
                      }}
                    />
                  )}
                  <div className="text-affix-footer">
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={!queryOut}
                      onClick={() => {
                        void navigator.clipboard?.writeText(queryOut);
                        onNotify?.(t("已复制"));
                      }}
                    >
                      {t("复制结果")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={!fromQueryPreview}
                      onClick={() => {
                        onChange(fromQueryPreview);
                        setConvertModalOpen(false);
                        onNotify?.(t("已应用更改"));
                      }}
                    >
                      {t("写回当前 JSON")}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
