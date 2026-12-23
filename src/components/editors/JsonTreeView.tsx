import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  Braces,
  Check,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Clock,
  Copy,
  CopyPlus,
  Download,
  Hash,
  Languages,
  Pencil,
  Play,
  Plus,
  Redo2,
  Search,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import type { FileNode, OpenTab } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { readTextFile } from "../../lib/desktop";
import { evaluateJsonPath, isMultiMatchJsonPath, jsonToCsv } from "../../lib/json";
import { parseJsonFlexible, serializeJsonFlexible } from "../../lib/jsonFormats";
import { parseJsonFlexibleAsync } from "../../lib/jsonAsync";
import {
  hasJsoncCommentOutsideString,
  isUnsafeJsonIntToken,
  parseJsonLossless,
  stringifyJsonLossless,
  stripJsoncCommentsAndTrailingCommas,
  unwrapRawBigIntSentinel,
  wrapRawBigIntSentinel,
} from "../../lib/jsonShared";
import { saveExportedTextFile } from "../../lib/desktop";
import { normalizePathKey } from "../../lib/paths";
import {
  addJsonObjectField,
  appendJsonArrayItem,
  applyHexColorPick,
  convertJsonValueType,
  deleteJsonNodeAtPath,
  detectEmbeddedJsonString,
  detectHexColor,
  detectJsonStructuralAnomalies,
  detectUnixTimestamp,
  diagnoseJsonSyntax,
  duplicateJsonNodeAtPath,
  formatJsonWithDetectedIndent,
  getJsonValueKind,
  moveArrayItemInJson,
  reEscapeEmbeddedJson,
  renameJsonKeyAtPath,
  setJsonValueAtPath,
  summarizeJsonContainer,
  type EmbeddedJsonMeta,
  type HexColorMeta,
  type JsonStructuralAnomaly,
  type JsonValueKind,
} from "../../lib/jsonTools";
import {
  buildDialogueNodeGraph,
  buildLocalizationIndex,
  listWorkspaceCsvTargets,
  loadWorkspaceCsvBinding,
  looksLikeLocalizationCode,
  resolveBoundCsvPaths,
  saveWorkspaceCsvBinding,
  updateCsvLocalizationCell,
  type CsvBindingConfig,
  type DialogueGraphAnalysis,
  type LocalizationEntry,
  type LocalizationIndex,
} from "../../lib/godotLocalization";
import { Modal } from "../overlays/Modal";
import {
  CsvBindingModal,
  CsvTranslationEditModal,
  DialoguePlaythroughModal,
  GodotBbcodeView,
} from "./GodotDialogueOverlays";

export interface JsonTreeViewProps {
  value: string;
  filePath?: string;
  onChange?: (nextValue: string) => void;
  onSwitchToCode: () => void;
  onExportCsv?: () => void;
  onNotify: (message: string) => void;
  workspaceRoot?: string;
  workspaceTree?: FileNode[];
  openTabs?: OpenTab[];
  workspaceChangeTick?: number;
  onSyncExternalFile?: (path: string, nextContent: string) => Promise<void>;
  onOpenFileAtLine?: (path: string, line: number, query?: string) => void;
  externalSearchQuery?: string;
  t: Translator;
}

export function formatJsonPath(
  parentPath: string,
  key: string | number,
  isArrayItem: boolean,
): string {
  if (isArrayItem) return `${parentPath}[${key}]`;
  const strKey = String(key);
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(strKey)) {
    return `${parentPath}.${strKey}`;
  }
  return `${parentPath}[${JSON.stringify(strKey)}]`;
}

function isContainer(val: unknown): val is Record<string, unknown> | unknown[] {
  return val !== null && typeof val === "object";
}

function countNodes(root: unknown): number {
  let count = 0;
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const val = stack.pop();
    count += 1;
    if (!isContainer(val)) continue;
    if (Array.isArray(val)) {
      for (let i = 0; i < val.length; i += 1) stack.push(val[i]);
    } else {
      for (const item of Object.values(val)) stack.push(item);
    }
  }
  return count;
}

function collectContainerPaths(
  val: unknown,
  path: string,
  maxDepth: number,
  depth = 0,
  out = new Set<string>(),
): Set<string> {
  if (!isContainer(val) || depth > maxDepth) return out;
  out.add(path);
  if (Array.isArray(val)) {
    val.forEach((item, idx) => {
      collectContainerPaths(item, formatJsonPath(path, idx, true), maxDepth, depth + 1, out);
    });
  } else {
    Object.entries(val).forEach(([k, item]) => {
      collectContainerPaths(item, formatJsonPath(path, k, false), maxDepth, depth + 1, out);
    });
  }
  return out;
}

function ancestorPathsForSegments(segments: readonly (string | number)[]): string[] {
  const paths: string[] = ["$"];
  let curr = "$";
  for (const seg of segments) {
    curr = formatJsonPath(curr, seg, typeof seg === "number");
    paths.push(curr);
  }
  return paths;
}

function subtreeMatchesQuery(key: string | number | undefined, val: unknown, needle: string): boolean {
  if (!needle) return true;
  if (key !== undefined && String(key).toLocaleLowerCase().includes(needle)) {
    return true;
  }
  if (!isContainer(val)) {
    return (unwrapRawBigIntSentinel(val) ?? String(val)).toLocaleLowerCase().includes(needle);
  }
  if (Array.isArray(val)) {
    return val.some((item, idx) => subtreeMatchesQuery(idx, item, needle));
  }
  return Object.entries(val).some(([k, item]) => subtreeMatchesQuery(k, item, needle));
}

function copyText(text: string): void {
  try {
    void navigator.clipboard?.writeText(text);
  } catch {
    // Ignore clipboard restrictions
  }
}

interface EmbeddedInspectionTarget {
  path: string;
  pathSegments: (string | number)[];
  meta: EmbeddedJsonMeta;
}

interface EmbeddedJsonModalProps {
  target: EmbeddedInspectionTarget;
  canEdit: boolean;
  onClose: () => void;
  onSaveReEscaped: (editedText: string) => void;
  onUnwrapNative: (editedText: string) => void;
  onNotify: (message: string) => void;
  t: Translator;
}

function EmbeddedJsonInspectorModal({
  target,
  canEdit,
  onClose,
  onSaveReEscaped,
  onUnwrapNative,
  onNotify,
  t,
}: EmbeddedJsonModalProps) {
  const [draft, setDraft] = useState(target.meta.formatted);
  const diag = useMemo(
    () => diagnoseJsonSyntax(draft, undefined, { disallowJsonl: true }),
    [draft],
  );
  const isValid = diag === null && draft.trim().length > 0;
  const parseDraftSafe = (raw: string): unknown => {
    const cleaned = hasJsoncCommentOutsideString(raw)
      ? stripJsoncCommentsAndTrailingCommas(raw)
      : raw;
    return parseJsonLossless(cleaned);
  };

  const handleFormat = () => {
    try {
      setDraft(stringifyJsonLossless(parseDraftSafe(draft), 2));
    } catch {
      // Diagnostic banner already shows syntax error
    }
  };

  const handleMinify = () => {
    try {
      setDraft(stringifyJsonLossless(parseDraftSafe(draft)));
    } catch {
      // Diagnostic banner already shows syntax error
    }
  };

  const handleCopyPlain = () => {
    copyText(draft);
    onNotify(t("已复制"));
  };

  return (
    <Modal onClose={onClose}>
      <div
        className="dialog-card json-embedded-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t("内嵌转义 JSON 检查器")}
      >
        <div className="dialog-header">
          <div className="json-embedded-title">
            <Braces size={16} strokeWidth={2} />
            <h2>{t("内嵌转义 JSON 检查器")}</h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label={t("关闭")}
            onClick={onClose}
          >
            <X size={16} strokeWidth={1.9} />
          </button>
        </div>

        <div className="json-embedded-meta">
          <code className="json-embedded-path" title={target.path}>
            {target.path}
          </code>
          <span className="json-embedded-layers">
            {t("{layers} 层转义", { layers: target.meta.layers })}
          </span>
          <div className="json-embedded-tools">
            <button
              type="button"
              className="tool-btn"
              disabled={!isValid}
              onClick={handleFormat}
            >
              {t("格式化")}
            </button>
            <button
              type="button"
              className="tool-btn"
              disabled={!isValid}
              onClick={handleMinify}
            >
              {t("压缩")}
            </button>
            <button
              type="button"
              className="tool-btn"
              onClick={handleCopyPlain}
            >
              <Copy size={12} strokeWidth={1.9} />
              <span>{t("复制明文 JSON")}</span>
            </button>
          </div>
        </div>

        <textarea
          className="json-embedded-textarea"
          value={draft}
          readOnly={!canEdit}
          spellCheck={false}
          aria-label={t("内嵌转义 JSON 检查器")}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && canEdit && isValid) {
              event.preventDefault();
              onSaveReEscaped(draft);
            }
          }}
        />

        {diag && (
          <div className="json-embedded-error" role="alert">
            <AlertCircle size={13.5} strokeWidth={2} />
            <span>
              {t("第 {line} 行，第 {col} 列", { line: diag.line, col: diag.column })} — {diag.message}
            </span>
          </div>
        )}

        <div className="json-embedded-footer">
          {!canEdit ? (
            <>
              <span className="json-embedded-readonly-note">
                {t("只读预览模式：无法直接回写修改")}
              </span>
              <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
                {t("关闭")}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={!isValid}
                onClick={() => onUnwrapNative(draft)}
              >
                {t("展开为原生对象")}
              </button>
              <div className="json-embedded-footer-right">
                <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
                  {t("取消")}
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!isValid}
                  onClick={() => onSaveReEscaped(draft)}
                >
                  {t("保存并转义回写")}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

/* ============================================================================
   Inline Value & Key Editors (Module 4)
   ============================================================================ */

function InlineValueEditor({
  initialValue,
  onSave,
  onCancel,
  onNotify,
  t,
}: {
  initialValue: unknown;
  onSave: (nextValue: unknown) => void;
  onCancel: () => void;
  onNotify: (message: string) => void;
  t: Translator;
}) {
  const [kind, setKind] = useState<JsonValueKind>(() => getJsonValueKind(initialValue));
  const [draft, setDraft] = useState<string>(() => {
    if (initialValue === null || initialValue === undefined) return "";
    const rawBig = unwrapRawBigIntSentinel(initialValue);
    if (rawBig !== null) return rawBig;
    if (typeof initialValue === "string") return initialValue;
    if (typeof initialValue === "number" || typeof initialValue === "boolean") {
      return String(initialValue);
    }
    return stringifyJsonLossless(initialValue);
  });
  const [boolVal, setBoolVal] = useState<boolean>(() => Boolean(initialValue));

  const commit = () => {
    if (kind === "null") {
      onSave(null);
      return;
    }
    if (kind === "object") {
      onSave(convertJsonValueType(initialValue, "object"));
      return;
    }
    if (kind === "array") {
      onSave(convertJsonValueType(initialValue, "array"));
      return;
    }
    if (kind === "boolean") {
      onSave(boolVal);
      return;
    }
    if (kind === "number") {
      const trimmed = draft.trim();
      const normalizedInt = /^\+\d/.test(trimmed) ? trimmed.slice(1) : trimmed;
      if (isUnsafeJsonIntToken(normalizedInt)) {
        onSave(wrapRawBigIntSentinel(normalizedInt));
        return;
      }
      const num = Number(trimmed);
      if (
        !trimmed ||
        !Number.isFinite(num) ||
        (/^[+-]?\d{16,}$/.test(trimmed) && !Number.isSafeInteger(num))
      ) {
        onNotify(
          /^[+-]?\d{16,}$/.test(trimmed) && !Number.isSafeInteger(num)
            ? t("超出 JavaScript 安全整数范围（>15 位），请改为字符串类型以防精度丢失")
            : t("请输入有效数字"),
        );
        return;
      }
      onSave(num);
      return;
    }
    onSave(draft);
  };

  return (
    <span
      className="json-inline-editor"
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <select
        className="json-inline-type-select"
        aria-label={t("值类型")}
        value={kind}
        onChange={(e) => {
          const nextKind = e.target.value as JsonValueKind;
          setKind(nextKind);
          if (nextKind === "boolean") {
            setBoolVal(draft.trim().toLowerCase() === "true");
          }
        }}
      >
        <option value="string">str</option>
        <option value="number">num</option>
        <option value="boolean">bool</option>
        <option value="null">null</option>
        <option value="object">{"{ }"}</option>
        <option value="array">{"[ ]"}</option>
      </select>

      {(kind === "string" || kind === "number") && (
        <input
          autoFocus
          type={kind === "number" ? "text" : "text"}
          inputMode={kind === "number" ? "decimal" : "text"}
          className="json-inline-input"
          aria-label={t("编辑值")}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            } else if (e.key === "Escape") {
              e.preventDefault();
              onCancel();
            }
          }}
        />
      )}

      {kind === "boolean" && (
        <button
          type="button"
          className={`json-bool-toggle ${boolVal ? "is-true" : "is-false"}`}
          onClick={() => setBoolVal((v) => !v)}
        >
          {String(boolVal)}
        </button>
      )}

      {(kind === "null" || kind === "object" || kind === "array") && (
        <span className="json-inline-const-preview">
          {kind === "null" ? "null" : kind === "object" ? "{}" : "[]"}
        </span>
      )}

      <button
        type="button"
        className="json-inline-btn is-confirm"
        aria-label={t("保存编辑")}
        title={t("保存编辑")}
        onClick={commit}
      >
        <Check size={12} strokeWidth={2.4} />
      </button>
      <button
        type="button"
        className="json-inline-btn"
        aria-label={t("取消")}
        title={t("取消")}
        onClick={onCancel}
      >
        <X size={12} strokeWidth={2.2} />
      </button>
    </span>
  );
}

function InlineAddFieldRow({
  depth,
  onAdd,
  onCancel,
  t,
}: {
  depth: number;
  onAdd: (key: string, value: unknown) => void;
  onCancel: () => void;
  t: Translator;
}) {
  const [keyName, setKeyName] = useState("");
  const [kind, setKind] = useState<JsonValueKind>("string");

  const defaultForKind = (k: JsonValueKind): unknown => {
    if (k === "number") return 0;
    if (k === "boolean") return false;
    if (k === "null") return null;
    if (k === "object") return {};
    if (k === "array") return [];
    return "";
  };

  const submit = () => {
    onAdd(keyName, defaultForKind(kind));
  };

  return (
    <div className="json-tree-row is-adding-row" style={{ paddingLeft: 12 + depth * 18 }}>
      <span className="json-tree-spacer" aria-hidden="true" />
      <span className="json-inline-editor">
        <input
          autoFocus
          type="text"
          className="json-inline-input"
          placeholder={t("输入新键名…")}
          aria-label={t("输入新键名…")}
          value={keyName}
          onChange={(e) => setKeyName(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === "Enter") {
              e.preventDefault();
              submit();
            } else if (e.key === "Escape") {
              e.preventDefault();
              onCancel();
            }
          }}
        />
        <select
          className="json-inline-type-select"
          aria-label={t("值类型")}
          value={kind}
          onChange={(e) => setKind(e.target.value as JsonValueKind)}
        >
          <option value="string">str</option>
          <option value="number">num</option>
          <option value="boolean">bool</option>
          <option value="null">null</option>
          <option value="object">{"{ }"}</option>
          <option value="array">{"[ ]"}</option>
        </select>
        <button
          type="button"
          className="json-inline-btn is-confirm"
          aria-label={t("添加字段")}
          title={t("添加字段")}
          onClick={submit}
        >
          <Check size={12} strokeWidth={2.4} />
        </button>
        <button
          type="button"
          className="json-inline-btn"
          aria-label={t("取消")}
          title={t("取消")}
          onClick={onCancel}
        >
          <X size={12} strokeWidth={2.2} />
        </button>
      </span>
    </div>
  );
}

interface TreeNodeProps {
  label?: string | number;
  isArrayItem?: boolean;
  siblingCount?: number;
  val: unknown;
  path: string;
  pathSegments: (string | number)[];
  depth: number;
  renderChildren?: boolean;
  expanded: Set<string>;
  needle: string;
  showSemantics: boolean;
  canEdit: boolean;
  highlightedPath?: string;
  editingValuePath: string | null;
  editingKeyPath: string | null;
  addingFieldPath: string | null;
  locIndex: LocalizationIndex | null;
  activeLang: string;
  bbcodeMode: "rendered" | "raw";
  dialogueGraph: DialogueGraphAnalysis;
  anomaliesByPath: Map<string, JsonStructuralAnomaly>;
  onToggle: (path: string) => void;
  onCopyPath: (path: string) => void;
  onCopyValue: (val: unknown) => void;
  onPickColor: (segments: (string | number)[], meta: HexColorMeta, pickedHex6: string) => void;
  onInspectEmbedded: (target: EmbeddedInspectionTarget) => void;
  onEditTranslation: (code: string, entry?: LocalizationEntry) => void;
  onJumpToNode: (targetId: string, fromPath?: string, fromSegments?: (string | number)[]) => void;
  onStartEditValue: (path: string) => void;
  onCancelEditValue: () => void;
  onCommitEditValue: (segments: (string | number)[], nextVal: unknown) => void;
  onStartEditKey: (path: string) => void;
  onCancelEditKey: () => void;
  onCommitRenameKey: (
    parentSegments: (string | number)[],
    oldKey: string,
    newKey: string,
  ) => void;
  onStartAddField: (path: string) => void;
  onCancelAddField: () => void;
  onCommitAddField: (
    parentSegments: (string | number)[],
    parentPath: string,
    key: string,
    value: unknown,
  ) => void;
  onAppendArrayItem: (arraySegments: (string | number)[], arrayPath: string) => void;
  onDuplicateNode: (parentSegments: (string | number)[], keyOrIndex: string | number, parentPath: string) => void;
  onMoveArrayItem?: (parentSegments: (string | number)[], fromIndex: number, toIndex: number, parentPath: string) => void;
  onDeleteNode: (segments: (string | number)[]) => void;
  onNotify: (message: string) => void;
  t: Translator;
}

function JsonTreeNode({
  label,
  isArrayItem = false,
  siblingCount,
  val,
  path,
  pathSegments,
  depth,
  renderChildren = true,
  expanded,
  needle,
  showSemantics,
  canEdit,
  highlightedPath,
  editingValuePath,
  editingKeyPath,
  addingFieldPath,
  locIndex,
  activeLang,
  bbcodeMode,
  dialogueGraph,
  anomaliesByPath,
  onToggle,
  onCopyPath,
  onCopyValue,
  onPickColor,
  onInspectEmbedded,
  onEditTranslation,
  onJumpToNode,
  onStartEditValue,
  onCancelEditValue,
  onCommitEditValue,
  onStartEditKey,
  onCancelEditKey,
  onCommitRenameKey,
  onStartAddField,
  onCancelAddField,
  onCommitAddField,
  onAppendArrayItem,
  onDuplicateNode,
  onMoveArrayItem,
  onDeleteNode,
  onNotify,
  t,
}: TreeNodeProps) {
  const container = isContainer(val);
  const isArr = Array.isArray(val);
  const entries = container
    ? isArr
      ? val.map((item, index) => [index, item] as const)
      : Object.entries(val)
    : [];

  const isExpanded = Boolean(needle) || expanded.has(path) || addingFieldPath === path;
  const isHighlighted = highlightedPath === path;
  const isEditingValue = canEdit && editingValuePath === path;
  const isEditingKey = canEdit && editingKeyPath === path && !isArrayItem && typeof label === "string";
  const [keyDraft, setKeyDraft] = useState(typeof label === "string" ? label : "");

  useEffect(() => {
    if (isEditingKey && typeof label === "string") {
      setKeyDraft(label);
    }
  }, [isEditingKey, label]);

  const labelMatches =
    Boolean(needle) &&
    label !== undefined &&
    String(label).toLocaleLowerCase().includes(needle);
  const primitiveMatches =
    Boolean(needle) &&
    !container &&
    (unwrapRawBigIntSentinel(val) ?? String(val)).toLocaleLowerCase().includes(needle);

  const summaryChips =
    container && !isExpanded && showSemantics ? summarizeJsonContainer(val) : [];
  const colorMeta = !container && showSemantics ? detectHexColor(val) : null;
  const timestampMeta =
    !container && showSemantics && !colorMeta ? detectUnixTimestamp(val, label) : null;
  const embeddedMeta =
    !container && showSemantics && !colorMeta && !timestampMeta
      ? detectEmbeddedJsonString(val)
      : null;

  // Godot dialogue node metadata & cross-reference
  const registeredNodeId = container ? dialogueGraph.pathToNodeId.get(path) : undefined;
  const isOrphanNode = Boolean(
    registeredNodeId && showSemantics && dialogueGraph.orphanNodeIds.has(registeredNodeId),
  );
  const refInfo = !container && showSemantics ? dialogueGraph.refsByFieldPath.get(path) : undefined;
  const anomaly = showSemantics ? anomaliesByPath.get(path) : undefined;

  // Godot CSV localization lookup for string values
  const locEntry =
    !container && typeof val === "string" && locIndex && showSemantics
      ? locIndex.entries.get(val.trim())
      : undefined;
  const rawActiveTranslation =
    locEntry && Object.prototype.hasOwnProperty.call(locEntry.translations, activeLang)
      ? locEntry.translations[activeLang]
      : "";
  const activeTranslation = typeof rawActiveTranslation === "string" ? rawActiveTranslation : "";
  const isDeadCode = Boolean(
    !container &&
      typeof val === "string" &&
      locIndex &&
      locIndex.fileCount > 0 &&
      showSemantics &&
      !locEntry &&
      !refInfo &&
      !colorMeta &&
      !embeddedMeta &&
      looksLikeLocalizationCode(val, label),
  );

  const parentSegments = pathSegments.slice(0, -1);
  const parentPath =
    pathSegments.length > 0
      ? ancestorPathsForSegments(parentSegments).at(-1) ?? "$"
      : "$";

  const renderRefChip = () => {
    if (!refInfo) return null;
    if (refInfo.valid) {
      return (
        <button
          type="button"
          className="json-semantic-chip is-node-jump"
          title={t("跳转到节点 {id}", { id: refInfo.targetId })}
          onClick={(event) => {
            event.stopPropagation();
            onJumpToNode(refInfo.targetId, path, pathSegments);
          }}
        >
          <ArrowUpRight size={11.5} strokeWidth={2.2} />
          <span>{refInfo.targetId}</span>
        </button>
      );
    }
    return (
      <span
        className="json-semantic-chip is-dead-link"
        title={t("无效引用：未找到节点「{id}」", { id: refInfo.targetId })}
      >
        <AlertTriangle size={11} strokeWidth={2.1} />
        <span>{refInfo.targetId}</span>
      </span>
    );
  };

  const renderPrimitive = () => {
    if (isEditingValue) {
      return (
        <InlineValueEditor
          initialValue={val}
          onSave={(nextVal) => onCommitEditValue(pathSegments, nextVal)}
          onCancel={onCancelEditValue}
          onNotify={onNotify}
          t={t}
        />
      );
    }

    if (val === null) {
      return (
        <span
          className={`json-val is-null ${canEdit ? "is-editable" : ""}`}
          title={canEdit ? t("双击编辑值") : undefined}
          onDoubleClick={canEdit ? () => onStartEditValue(path) : undefined}
        >
          null
        </span>
      );
    }
    const rawBigInt = unwrapRawBigIntSentinel(val);
    if (typeof val === "string" && rawBigInt === null) {
      return (
        <>
          {colorMeta && (
            canEdit ? (
              <label
                className="json-color-swatch-wrap"
                title={t("点击取色并回写 JSON（原值：{color}）", { color: colorMeta.raw })}
                onClick={(event) => event.stopPropagation()}
              >
                <span
                  className="json-color-swatch"
                  style={{ backgroundColor: colorMeta.cssColor }}
                />
                <input
                  type="color"
                  className="json-color-input"
                  aria-label={t("点击取色并回写 JSON（原值：{color}）", { color: colorMeta.raw })}
                  value={colorMeta.hex6}
                  onChange={(event) => onPickColor(pathSegments, colorMeta, event.target.value)}
                />
              </label>
            ) : (
              <button
                type="button"
                className="json-color-swatch-wrap is-readonly"
                title={t("点击复制颜色：{color}", { color: colorMeta.raw })}
                onClick={(event) => {
                  event.stopPropagation();
                  copyText(colorMeta.raw);
                  onNotify(t("已复制值"));
                }}
              >
                <span
                  className="json-color-swatch"
                  style={{ backgroundColor: colorMeta.cssColor }}
                />
              </button>
            )
          )}
          <span
            className={`json-val is-string ${primitiveMatches ? "is-hit" : ""} ${canEdit ? "is-editable" : ""}`}
            title={canEdit ? t("双击编辑值") : undefined}
            onDoubleClick={canEdit ? () => onStartEditValue(path) : undefined}
          >
            {JSON.stringify(val)}
          </span>
          {renderRefChip()}
          {locEntry && (
            activeTranslation.trim() ? (
              <button
                type="button"
                className="godot-loc-bubble"
                title={t("点击就地编辑多语种译文（来源：{file} 第 {line} 行）", {
                  file: locEntry.fileName,
                  line: locEntry.rowIndex + 2,
                })}
                onClick={(event) => {
                  event.stopPropagation();
                  onEditTranslation(locEntry.code, locEntry);
                }}
              >
                <span className="godot-loc-lang-pill">{activeLang}</span>
                <GodotBbcodeView text={activeTranslation} mode={bbcodeMode} compact t={t} />
              </button>
            ) : (
              <button
                type="button"
                className="json-semantic-chip is-missing-tr"
                title={t("缺少「{lang}」译文 · 点击补充", { lang: activeLang })}
                onClick={(event) => {
                  event.stopPropagation();
                  onEditTranslation(locEntry.code, locEntry);
                }}
              >
                <AlertTriangle size={11} strokeWidth={2.1} />
                <span>{t("缺少「{lang}」译文 · 点击补充", { lang: activeLang })}</span>
              </button>
            )
          )}
          {isDeadCode && (
            <button
              type="button"
              className="json-semantic-chip is-dead-code"
              title={t("未在绑定 CSV 中找到 code「{code}」· 点击新增", { code: val.trim() })}
              onClick={(event) => {
                event.stopPropagation();
                onEditTranslation(val.trim(), undefined);
              }}
            >
              <AlertTriangle size={11} strokeWidth={2.1} />
              <span>{t("未在绑定 CSV 中找到 code「{code}」· 点击新增", { code: val.trim() })}</span>
            </button>
          )}
          {timestampMeta && (
            <button
              type="button"
              className="json-semantic-chip is-timestamp"
              title={t("本地时间：{local}\nUTC：{iso}\n点击复制本地时间，Shift+点击复制 ISO", {
                local: timestampMeta.localText,
                iso: timestampMeta.isoText,
              })}
              onClick={(event) => {
                event.stopPropagation();
                const text = event.shiftKey ? timestampMeta.isoText : timestampMeta.localText;
                copyText(text);
                onNotify(t("已复制时间：{value}", { value: text }));
              }}
            >
              <Clock size={11} strokeWidth={2} />
              <span>{timestampMeta.localText}</span>
            </button>
          )}
          {embeddedMeta && (
            <button
              type="button"
              className="json-semantic-chip is-embedded"
              title={t("内嵌 JSON（{count} 项）· 点击展开查看或编辑", {
                count: embeddedMeta.count,
              })}
              onClick={(event) => {
                event.stopPropagation();
                onInspectEmbedded({
                  path,
                  pathSegments,
                  meta: embeddedMeta,
                });
              }}
            >
              <Braces size={11} strokeWidth={2} />
              <span>
                {embeddedMeta.kind === "array"
                  ? `[ ${embeddedMeta.count} ]`
                  : `{ ${embeddedMeta.count} }`}
              </span>
            </button>
          )}
        </>
      );
    }
    if (typeof val === "number" || rawBigInt !== null) {
      return (
        <>
          <span
            className={`json-val is-number ${primitiveMatches ? "is-hit" : ""} ${canEdit ? "is-editable" : ""}`}
            title={canEdit ? t("双击编辑值") : undefined}
            onDoubleClick={canEdit ? () => onStartEditValue(path) : undefined}
          >
            {rawBigInt ?? String(val)}
          </span>
          {renderRefChip()}
          {timestampMeta && (
            <button
              type="button"
              className="json-semantic-chip is-timestamp"
              title={t("本地时间：{local}\nUTC：{iso}\n点击复制本地时间，Shift+点击复制 ISO", {
                local: timestampMeta.localText,
                iso: timestampMeta.isoText,
              })}
              onClick={(event) => {
                event.stopPropagation();
                const text = event.shiftKey ? timestampMeta.isoText : timestampMeta.localText;
                copyText(text);
                onNotify(t("已复制时间：{value}", { value: text }));
              }}
            >
              <Clock size={11} strokeWidth={2} />
              <span>{timestampMeta.localText}</span>
            </button>
          )}
        </>
      );
    }
    if (typeof val === "boolean") {
      if (canEdit) {
        return (
          <button
            type="button"
            className={`json-bool-toggle ${val ? "is-true" : "is-false"} ${primitiveMatches ? "is-hit" : ""}`}
            title={t("点击切换布尔值")}
            onClick={(event) => {
              event.stopPropagation();
              onCommitEditValue(pathSegments, !val);
            }}
          >
            <span className="json-bool-dot" aria-hidden="true" />
            <span>{String(val)}</span>
          </button>
        );
      }
      return (
        <span className={`json-val is-bool ${primitiveMatches ? "is-hit" : ""}`}>
          {String(val)}
        </span>
      );
    }
    return <span className="json-val">{String(val)}</span>;
  };

  return (
    <div className="json-tree-branch">
      <div
        data-json-path={path}
        className={`json-tree-row ${labelMatches || primitiveMatches ? "is-match" : ""} ${isHighlighted ? "is-jump-target" : ""}`}
        style={{ paddingLeft: 12 + depth * 18 }}
      >
        {container ? (
          <button
            type="button"
            className="json-tree-toggle"
            aria-expanded={isExpanded}
            onClick={() => onToggle(path)}
          >
            <span className={`tree-chevron ${isExpanded ? "is-open" : ""}`}>
              <ChevronRight size={13} strokeWidth={2} />
            </span>
          </button>
        ) : (
          <span className="json-tree-spacer" aria-hidden="true" />
        )}

        <div
          className="json-tree-main"
          onClick={container && !isEditingKey ? () => onToggle(path) : undefined}
        >
          {label !== undefined && (
            <>
              {isEditingKey && typeof label === "string" ? (
                <span
                  className="json-inline-editor"
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    autoFocus
                    type="text"
                    className="json-inline-input is-key-input"
                    aria-label={t("双击重命名键")}
                    value={keyDraft}
                    onChange={(e) => setKeyDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                      if (e.key === "Enter") {
                        e.preventDefault();
                        onCommitRenameKey(parentSegments, label, keyDraft);
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        onCancelEditKey();
                      }
                    }}
                    onBlur={() => onCommitRenameKey(parentSegments, label, keyDraft)}
                  />
                </span>
              ) : (
                <span
                  className={`json-key ${isArrayItem ? "is-index" : ""} ${labelMatches ? "is-hit" : ""} ${canEdit && !isArrayItem ? "is-editable" : ""}`}
                  title={canEdit && !isArrayItem ? t("双击重命名键") : undefined}
                  onDoubleClick={
                    canEdit && !isArrayItem
                      ? (e) => {
                          e.stopPropagation();
                          onStartEditKey(path);
                        }
                      : undefined
                  }
                >
                  {isArrayItem ? `[${label}]` : label}
                </span>
              )}
              <span className="json-colon">:</span>
            </>
          )}

          {container ? (
            <>
              <span className="json-summary">
                {isArr ? `[ ${entries.length} ]` : `{ ${entries.length} }`}
              </span>
              {isOrphanNode && (
                <span
                  className="json-semantic-chip is-orphan"
                  title={t("孤立节点（无其他节点引用）")}
                >
                  <AlertTriangle size={10.5} strokeWidth={2} />
                  <span>{t("孤立节点（无其他节点引用）")}</span>
                </span>
              )}
              {summaryChips.length > 0 && (
                <span className="json-summary-chips">
                  {summaryChips.map((chip, idx) => (
                    <span
                      key={`${chip.key ?? "v"}-${idx}`}
                      className={`json-summary-chip is-${chip.kind}`}
                    >
                      {chip.key && <span className="json-summary-chip-key">{chip.key}:</span>}
                      <span className="json-summary-chip-val">{chip.value}</span>
                    </span>
                  ))}
                </span>
              )}
            </>
          ) : (
            renderPrimitive()
          )}

          {anomaly && anomaly.kind === "type-drift" && (
            <span
              className="json-semantic-chip is-missing-tr"
              title={t("期望 {expected}（当前 {actual}）", {
                expected: anomaly.expectedType ?? "",
                actual: anomaly.actualType ?? "",
              })}
            >
              <AlertTriangle size={10.5} strokeWidth={2.1} />
              <span>
                {t("期望 {expected}（当前 {actual}）", {
                  expected: anomaly.expectedType ?? "",
                  actual: anomaly.actualType ?? "",
                })}
              </span>
            </span>
          )}
          {anomaly && anomaly.kind === "typo-key" && anomaly.suggestedKey && (
            canEdit ? (
              <button
                type="button"
                className="json-semantic-chip is-missing-tr"
                title={t("点击一键更正键名为「{suggested}」", { suggested: anomaly.suggestedKey })}
                onClick={(event) => {
                  event.stopPropagation();
                  onCommitRenameKey(anomaly.parentSegments, anomaly.key, anomaly.suggestedKey!);
                }}
              >
                <AlertTriangle size={10.5} strokeWidth={2.1} />
                <span>{t("疑似拼写错误 → {suggested}", { suggested: anomaly.suggestedKey })}</span>
              </button>
            ) : (
              <span className="json-semantic-chip is-missing-tr">
                <AlertTriangle size={10.5} strokeWidth={2.1} />
                <span>{t("疑似拼写错误 → {suggested}", { suggested: anomaly.suggestedKey })}</span>
              </span>
            )
          )}
        </div>

        <div className="json-tree-actions">
          {canEdit && !container && (
            <button
              type="button"
              className="json-action-pill is-icon-only"
              title={t("编辑值")}
              aria-label={`${t("编辑值")} ${path}`}
              onClick={() => onStartEditValue(path)}
            >
              <Pencil size={11} strokeWidth={2} />
            </button>
          )}
          {canEdit && container && !isArr && (
            <button
              type="button"
              className="json-action-pill is-icon-only"
              title={t("添加字段")}
              aria-label={`${t("添加字段")} ${path}`}
              onClick={() => onStartAddField(path)}
            >
              <Plus size={11.5} strokeWidth={2.2} />
            </button>
          )}
          {canEdit && container && isArr && (
            <button
              type="button"
              className="json-action-pill is-icon-only"
              title={t("按骨架追加元素")}
              aria-label={`${t("按骨架追加元素")} ${path}`}
              onClick={() => onAppendArrayItem(pathSegments, path)}
            >
              <Plus size={11.5} strokeWidth={2.2} />
            </button>
          )}
          {canEdit && pathSegments.length > 0 && label !== undefined && (
            <>
              {typeof label === "number" && onMoveArrayItem && (
                <>
                  <button
                    type="button"
                    className="json-action-pill is-icon-only"
                    title={t("上移元素")}
                    aria-label={`${t("上移元素")} ${path}`}
                    disabled={label <= 0}
                    onClick={() => onMoveArrayItem(parentSegments, label, label - 1, parentPath)}
                  >
                    <ArrowUp size={11} strokeWidth={2} />
                  </button>
                  <button
                    type="button"
                    className="json-action-pill is-icon-only"
                    title={t("下移元素")}
                    aria-label={`${t("下移元素")} ${path}`}
                    disabled={siblingCount !== undefined && label >= siblingCount - 1}
                    onClick={() => onMoveArrayItem(parentSegments, label, label + 1, parentPath)}
                  >
                    <ArrowDown size={11} strokeWidth={2} />
                  </button>
                </>
              )}
              <button
                type="button"
                className="json-action-pill is-icon-only"
                title={t("克隆节点（智能递增编号）")}
                aria-label={`${t("克隆")} ${path}`}
                onClick={() => onDuplicateNode(parentSegments, label, parentPath)}
              >
                <CopyPlus size={11.5} strokeWidth={2} />
              </button>
              <button
                type="button"
                className="json-action-pill is-icon-only is-danger"
                title={t("删除节点")}
                aria-label={`${t("删除节点")} ${path}`}
                onClick={() => onDeleteNode(pathSegments)}
              >
                <Trash2 size={11} strokeWidth={2} />
              </button>
            </>
          )}
          <button
            type="button"
            className="json-action-pill"
            title={`${t("复制路径")}: ${path}`}
            onClick={() => onCopyPath(path)}
          >
            <Hash size={11} strokeWidth={2} />
            <span>{t("复制路径")}</span>
          </button>
          <button
            type="button"
            className="json-action-pill"
            title={t("复制值")}
            onClick={() => onCopyValue(val)}
          >
            <Copy size={11} strokeWidth={2} />
            <span>{t("复制值")}</span>
          </button>
        </div>
      </div>

      {container &&
        isExpanded &&
        (renderChildren ? entries.length > 0 || addingFieldPath === path : addingFieldPath === path) && (
        <div className="json-tree-children">
          {addingFieldPath === path && !isArr && (
            <InlineAddFieldRow
              depth={depth + 1}
              onAdd={(newKey, newVal) => onCommitAddField(pathSegments, path, newKey, newVal)}
              onCancel={onCancelAddField}
              t={t}
            />
          )}
          {renderChildren && entries.map(([childKey, childVal]) => {
            const childPath = formatJsonPath(path, childKey, isArr);
            if (needle && !subtreeMatchesQuery(childKey, childVal, needle)) {
              return null;
            }
            return (
              <JsonTreeNode
                key={childPath}
                label={childKey}
                isArrayItem={isArr}
                siblingCount={isArr ? entries.length : undefined}
                val={childVal}
                path={childPath}
                pathSegments={[...pathSegments, childKey]}
                depth={depth + 1}
                expanded={expanded}
                needle={needle}
                showSemantics={showSemantics}
                canEdit={canEdit}
                highlightedPath={highlightedPath}
                editingValuePath={editingValuePath}
                editingKeyPath={editingKeyPath}
                addingFieldPath={addingFieldPath}
                locIndex={locIndex}
                activeLang={activeLang}
                bbcodeMode={bbcodeMode}
                dialogueGraph={dialogueGraph}
                anomaliesByPath={anomaliesByPath}
                onToggle={onToggle}
                onCopyPath={onCopyPath}
                onCopyValue={onCopyValue}
                onPickColor={onPickColor}
                onInspectEmbedded={onInspectEmbedded}
                onEditTranslation={onEditTranslation}
                onJumpToNode={onJumpToNode}
                onStartEditValue={onStartEditValue}
                onCancelEditValue={onCancelEditValue}
                onCommitEditValue={onCommitEditValue}
                onStartEditKey={onStartEditKey}
                onCancelEditKey={onCancelEditKey}
                onCommitRenameKey={onCommitRenameKey}
                onStartAddField={onStartAddField}
                onCancelAddField={onCancelAddField}
                onCommitAddField={onCommitAddField}
                onAppendArrayItem={onAppendArrayItem}
                onDuplicateNode={onDuplicateNode}
                onMoveArrayItem={onMoveArrayItem}
                onDeleteNode={onDeleteNode}
                onNotify={onNotify}
                t={t}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

export function JsonTreeView({
  value,
  filePath,
  onChange,
  onSwitchToCode,
  onExportCsv,
  onNotify,
  workspaceRoot,
  workspaceTree,
  openTabs,
  workspaceChangeTick = 0,
  onSyncExternalFile,
  onOpenFileAtLine,
  externalSearchQuery,
  t,
}: JsonTreeViewProps) {
  const [filter, setFilter] = useState(() => externalSearchQuery ?? "");
  const externalSearchRef = useRef(externalSearchQuery);
  externalSearchRef.current = externalSearchQuery;
  const prevExternalQueryRef = useRef<string | undefined>(externalSearchQuery);
  useEffect(() => {
    const prev = prevExternalQueryRef.current;
    prevExternalQueryRef.current = externalSearchQuery;
    if (externalSearchQuery !== undefined) {
      if (externalSearchQuery !== "" || (prev !== undefined && prev !== "")) {
        setFilter(externalSearchQuery);
      }
    } else if (prev !== undefined && prev !== "") {
      setFilter("");
    }
  }, [externalSearchQuery]);
  const [showSemantics, setShowSemantics] = useState(true);
  const [embeddedTarget, setEmbeddedTarget] = useState<EmbeddedInspectionTarget | null>(null);
  const [csvBindModalOpen, setCsvBindModalOpen] = useState(false);
  const [editingLoc, setEditingLoc] = useState<{ code: string; entry?: LocalizationEntry } | null>(
    null,
  );
  const [playtestOpen, setPlaytestOpen] = useState(false);
  const [highlightedPath, setHighlightedPath] = useState<string | undefined>(undefined);
  const [jumpHistory, setJumpHistory] = useState<
    { path: string; segments?: (string | number)[]; label: string }[]
  >([]);
  const [deadLinkCursor, setDeadLinkCursor] = useState(0);

  // Module 4 in-place editor states + undo/redo stack
  const [editingValuePath, setEditingValuePath] = useState<string | null>(null);
  const [editingKeyPath, setEditingKeyPath] = useState<string | null>(null);
  const [addingFieldPath, setAddingFieldPath] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const highlightTimerRef = useRef<number>();
  const pendingJumpPathRef = useRef<string | null>(null);
  const openTabsRef = useRef(openTabs);
  openTabsRef.current = openTabs;
  const jsoncWarnedRef = useRef(false);

  // Reset per-file ephemeral UI state & undo/redo stacks when active file changes
  useEffect(() => {
    setUndoStack([]);
    setRedoStack([]);
    setFilter(externalSearchRef.current ?? "");
    setEditingValuePath(null);
    setEditingKeyPath(null);
    setAddingFieldPath(null);
    setEmbeddedTarget(null);
    setEditingLoc(null);
    setPlaytestOpen(false);
    setCsvBindModalOpen(false);
    setAnomalyCursor(0);
    setDeadLinkCursor(0);
    setJumpHistory([]);
    setHighlightedPath(undefined);
    pendingJumpPathRef.current = null;
    setTreeScrollTop(0);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    jsoncWarnedRef.current = false;
    setAsyncParsed(null);
    expandedInitFileRef.current = null;
  }, [filePath]);

  // Per-workspace CSV localization binding config
  const [csvConfig, setCsvConfig] = useState<CsvBindingConfig>(() =>
    loadWorkspaceCsvBinding(workspaceRoot),
  );
  useEffect(() => {
    setCsvConfig(loadWorkspaceCsvBinding(workspaceRoot));
  }, [workspaceRoot]);

  const updateCsvConfig = useCallback(
    (next: CsvBindingConfig) => {
      setCsvConfig(next);
      saveWorkspaceCsvBinding(workspaceRoot, next);
    },
    [workspaceRoot],
  );

  // Discover all CSV files & folders in workspace
  const { csvFiles, csvFolders } = useMemo(
    () => listWorkspaceCsvTargets(workspaceTree ?? []),
    [workspaceTree],
  );

  const boundCsvFiles = useMemo(
    () => resolveBoundCsvPaths(csvConfig, csvFiles),
    [csvConfig, csvFiles],
  );

  // Live CSV contents loaded from open tabs (if open) or disk via readTextFile
  const [loadedCsvData, setLoadedCsvData] = useState<
    { path: string; name: string; content: string }[]
  >([]);
  const [localReloadTick, setLocalReloadTick] = useState(0);
  const csvWriteQueueRef = useRef<Map<string, Promise<unknown>>>(new Map());

  const openCsvContents = useMemo(() => {
    if (!openTabs || boundCsvFiles.length === 0) return [] as Array<{ path: string; content: string }>;
    const boundKeys = new Set(boundCsvFiles.map((f) => normalizePathKey(f.path)));
    return openTabs
      .filter((tab) => boundKeys.has(normalizePathKey(tab.node.path)))
      .map((tab) => ({ path: tab.node.path, content: tab.content }));
  }, [boundCsvFiles, openTabs]);

  const openCsvFingerprint = useMemo(() => {
    return openCsvContents
      .map((entry) => {
        let hash = 0x811c9dc5;
        const s = entry.content;
        for (let i = 0; i < s.length; i += 1) {
          hash ^= s.charCodeAt(i);
          hash = Math.imul(hash, 0x01000193);
        }
        return `${entry.path}:${s.length}:${hash >>> 0}`;
      })
      .join("|");
  }, [openCsvContents]);

  useEffect(() => {
    let cancelled = false;
    if (boundCsvFiles.length === 0) {
      setLoadedCsvData([]);
      return;
    }

    const openMap = new Map<string, string>();
    for (const tab of openTabsRef.current ?? []) {
      openMap.set(normalizePathKey(tab.node.path), tab.content);
    }

    const loadAll = async () => {
      const results = await Promise.all(
        boundCsvFiles.map(async (file) => {
          const openContent = openMap.get(normalizePathKey(file.path));
          if (openContent !== undefined) {
            return { path: file.path, name: file.name, content: openContent };
          }
          try {
            const disk = await readTextFile(file.path);
            return { path: file.path, name: file.name, content: disk };
          } catch {
            return null;
          }
        }),
      );
      if (!cancelled) {
        setLoadedCsvData(
          results.filter((r): r is { path: string; name: string; content: string } => r !== null),
        );
      }
    };

    void loadAll();
    return () => {
      cancelled = true;
    };
  }, [boundCsvFiles, localReloadTick, openCsvFingerprint, workspaceChangeTick]);

  const locIndex = useMemo(() => {
    if (loadedCsvData.length === 0) return null;
    return buildLocalizationIndex(loadedCsvData, csvConfig.keyColumn);
  }, [csvConfig.keyColumn, loadedCsvData]);

  const activeLang = useMemo(() => {
    if (!locIndex || locIndex.langColumns.length === 0) return "";
    if (csvConfig.activeLang && locIndex.langColumns.includes(csvConfig.activeLang)) {
      return csvConfig.activeLang;
    }
    return locIndex.langColumns[0];
  }, [csvConfig.activeLang, locIndex]);

  const isLargeJson = value.length >= 400 * 1024;
  const syncParsed = useMemo(() => {
    if (isLargeJson) return null;
    const res = parseJsonFlexible(value, filePath);
    if (!res.ok) return { ok: false as const, dialect: res.dialect, error: res.error };
    return {
      ok: true as const,
      dialect: res.dialect,
      data: res.data,
      count: countNodes(res.data),
      invalidLines: res.invalidLines,
    };
  }, [filePath, isLargeJson, value]);

  const [asyncParsed, setAsyncParsed] = useState<{
    filePath?: string;
    sourceValue: string;
    result: NonNullable<typeof syncParsed>;
  } | null>(null);
  const expandedInitFileRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isLargeJson && syncParsed?.ok && expandedInitFileRef.current !== (filePath ?? "__json__")) {
      expandedInitFileRef.current = filePath ?? "__json__";
      setExpanded(collectContainerPaths(syncParsed.data, "$", 2));
    }
  }, [filePath, isLargeJson, syncParsed]);

  useEffect(() => {
    if (!isLargeJson) {
      setAsyncParsed(null);
      return;
    }
    if (asyncParsed && asyncParsed.filePath === filePath && asyncParsed.sourceValue === value) {
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    const reqValue = value;
    const reqPath = filePath;
    void parseJsonFlexibleAsync(reqValue, reqPath, controller.signal)
      .then((res) => {
        if (cancelled) return;
        const result: NonNullable<typeof syncParsed> = !res.ok
          ? { ok: false as const, dialect: res.dialect, error: res.error }
          : {
              ok: true as const,
              dialect: res.dialect,
              data: res.data,
              count: countNodes(res.data),
              invalidLines: res.invalidLines,
            };
        setAsyncParsed({ filePath: reqPath, sourceValue: reqValue, result });
        if (result.ok && expandedInitFileRef.current !== (reqPath ?? "__json__")) {
          expandedInitFileRef.current = reqPath ?? "__json__";
          setExpanded(collectContainerPaths(result.data, "$", 2));
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setAsyncParsed({
          filePath: reqPath,
          sourceValue: reqValue,
          result: {
            ok: false as const,
            dialect: "json",
            error: err instanceof Error ? err.message : String(err),
          },
        });
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
    // Intentionally exclude asyncParsed from deps; we only want to skip redundant worker parses
    // when an optimistic in-place edit already synchronized asyncParsed to the incoming value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePath, isLargeJson, value]);

  // Keep previous parsed result mounted while re-parsing in-place edits of the SAME large JSON file
  // so <div ref={scrollRef}> never unmounts & resets scrollTop to 0 during virtualized scrolling.
  const hasSameFileAsyncResult = Boolean(asyncParsed && asyncParsed.filePath === filePath);
  const isAsyncParsing = isLargeJson && !hasSameFileAsyncResult;

  const parsed = useMemo(() => {
    if (!isLargeJson && syncParsed) return syncParsed;
    if (asyncParsed && asyncParsed.filePath === filePath) {
      return asyncParsed.result;
    }
    return { ok: true as const, dialect: "json" as const, data: {}, count: 0, invalidLines: undefined };
  }, [asyncParsed, filePath, isLargeJson, syncParsed]);

  const dialogueGraph = useMemo(
    () => (parsed.ok && !isLargeJson ? buildDialogueNodeGraph(parsed.data) : buildDialogueNodeGraph(null)),
    [isLargeJson, parsed],
  );

  const anomalies = useMemo(
    () => (parsed.ok && !isLargeJson ? detectJsonStructuralAnomalies(parsed.data) : []),
    [isLargeJson, parsed],
  );
  const anomaliesByPath = useMemo(() => {
    const map = new Map<string, JsonStructuralAnomaly>();
    for (const item of anomalies) {
      if (!map.has(item.path)) map.set(item.path, item);
    }
    return map;
  }, [anomalies]);
  const [anomalyCursor, setAnomalyCursor] = useState(0);

  const [expanded, setExpanded] = useState<Set<string>>(() =>
    parsed.ok ? collectContainerPaths(parsed.data, "$", 2) : new Set(["$"]),
  );

  const jsonPathEval = useMemo(
    () => (parsed.ok ? evaluateJsonPath(parsed.data, filter) : { active: false, found: false }),
    [filter, parsed],
  );

  const jsonPathPreviewText = useMemo(() => {
    if (!jsonPathEval.active || !jsonPathEval.found) return "";
    const MAX_PREVIEW = 160;
    const chunks: string[] = [];
    let len = 0;
    let truncated = false;
    const push = (text: string) => {
      if (truncated) return;
      if (len + text.length > MAX_PREVIEW) {
        chunks.push(text.slice(0, Math.max(0, MAX_PREVIEW - len)));
        len = MAX_PREVIEW;
        truncated = true;
      } else {
        chunks.push(text);
        len += text.length;
      }
    };
    const visit = (val: unknown) => {
      if (truncated) return;
      const big = unwrapRawBigIntSentinel(val);
      if (big !== null) {
        push(big);
        return;
      }
      if (val === null || val === undefined) {
        push("null");
        return;
      }
      if (typeof val === "boolean" || typeof val === "number") {
        push(String(val));
        return;
      }
      if (typeof val === "string") {
        const sliced = val.length > MAX_PREVIEW ? `${val.slice(0, MAX_PREVIEW)}…` : val;
        push(JSON.stringify(sliced));
        return;
      }
      if (Array.isArray(val)) {
        push("[");
        for (let i = 0; i < val.length && !truncated; i += 1) {
          if (i > 0) push(",");
          visit(val[i]);
        }
        push("]");
        return;
      }
      if (typeof val === "object") {
        push("{");
        const keys = Object.keys(val as Record<string, unknown>);
        for (let i = 0; i < keys.length && !truncated; i += 1) {
          if (i > 0) push(",");
          push(`${JSON.stringify(keys[i])}:`);
          visit((val as Record<string, unknown>)[keys[i]]);
        }
        push("}");
        return;
      }
      push(String(val));
    };
    visit(jsonPathEval.value);
    return truncated ? `${chunks.join("")}…` : chunks.join("");
  }, [jsonPathEval]);

  // Virtualized flat-row list for huge JSON trees (> 260 visible expanded rows)
  const VIRTUALIZE_THRESHOLD = 260;
  const MAX_TREE_RENDER_DEPTH = 256;
  const VIRTUAL_OVERSCAN = 32;
  const [treeScrollTop, setTreeScrollTop] = useState(0);
  const [treeViewportHeight, setTreeViewportHeight] = useState(640);
  const [contentZoomScale, setContentZoomScale] = useState(1);
  const needlePre = jsonPathEval.active ? "" : filter.trim().toLocaleLowerCase();

  type FlatTreeRow = {
    label?: string | number;
    isArrayItem: boolean;
    siblingCount?: number;
    val: unknown;
    path: string;
    pathSegments: (string | number)[];
    depth: number;
  };

  const flatVisibleRows = useMemo<FlatTreeRow[]>(() => {
    if (!parsed.ok || isAsyncParsing) return [];
    const rows: FlatTreeRow[] = [];
    const walk = (
      val: unknown,
      label: string | number | undefined,
      isArrayItem: boolean,
      siblingCount: number | undefined,
      path: string,
      segments: (string | number)[],
      depth: number,
    ) => {
      rows.push({ label, isArrayItem, siblingCount, val, path, pathSegments: segments, depth });
      if (!isContainer(val) || depth >= MAX_TREE_RENDER_DEPTH) return;
      const isExp = Boolean(needlePre) || expanded.has(path) || addingFieldPath === path;
      if (!isExp) return;
      if (Array.isArray(val)) {
        for (let i = 0; i < val.length; i += 1) {
          const item = val[i];
          if (needlePre && !subtreeMatchesQuery(i, item, needlePre)) continue;
          walk(item, i, true, val.length, formatJsonPath(path, i, true), [...segments, i], depth + 1);
        }
      } else {
        for (const [k, childVal] of Object.entries(val)) {
          if (needlePre && !subtreeMatchesQuery(k, childVal, needlePre)) continue;
          walk(childVal, k, false, undefined, formatJsonPath(path, k, false), [...segments, k], depth + 1);
        }
      }
    };
    walk(parsed.data, undefined, false, undefined, "$", [], 0);
    return rows;
  }, [addingFieldPath, expanded, isAsyncParsing, needlePre, parsed]);

  const useVirtualTree = flatVisibleRows.length > VIRTUALIZE_THRESHOLD;

  // Per-row prefix-sum height table accounting for both --content-zoom and actual Godot localization rows
  const virtualRowOffsets = useMemo(() => {
    if (!useVirtualTree) return null;
    const n = flatVisibleRows.length;
    const offsets = new Float64Array(n + 1);
    const zoom = Number.isFinite(contentZoomScale) && contentZoomScale > 0 ? contentZoomScale : 1;
    const baseRowH = 28 * zoom;
    const locRowH = 46 * zoom;
    let acc = 0;
    for (let i = 0; i < n; i += 1) {
      offsets[i] = acc;
      const row = flatVisibleRows[i];
      const hasLocBubble =
        Boolean(locIndex && showSemantics && typeof row.val === "string" && !isContainer(row.val)) &&
        Boolean(locIndex?.entries.has((row.val as string).trim()));
      acc += hasLocBubble ? locRowH : baseRowH;
    }
    offsets[n] = acc;
    return offsets;
  }, [contentZoomScale, flatVisibleRows, locIndex, showSemantics, useVirtualTree]);

  // Reset scrollTop whenever search filter changes so the virtualized viewport never lands past the bottom
  useEffect(() => {
    setTreeScrollTop(0);
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [needlePre]);

  // Execute pending scroll-to-node jump AFTER flatVisibleRows reflects newly expanded ancestors
  useEffect(() => {
    const targetPath = pendingJumpPathRef.current;
    if (!targetPath) return;
    const container = scrollRef.current;
    if (!container) return;

    if (useVirtualTree && virtualRowOffsets) {
      const idx = flatVisibleRows.findIndex((r) => r.path === targetPath);
      if (idx >= 0) {
        pendingJumpPathRef.current = null;
        const targetTop = Math.max(0, virtualRowOffsets[idx] - container.clientHeight / 2);
        container.scrollTop = targetTop;
        setTreeScrollTop(targetTop);
        window.requestAnimationFrame(() => {
          const rows = container.querySelectorAll<HTMLElement>("[data-json-path]");
          for (const row of rows) {
            if (row.dataset.jsonPath === targetPath) {
              row.scrollIntoView?.({ block: "center" });
              break;
            }
          }
        });
      }
      return;
    }

    pendingJumpPathRef.current = null;
    window.requestAnimationFrame(() => {
      const rows = container.querySelectorAll<HTMLElement>("[data-json-path]");
      for (const row of rows) {
        if (row.dataset.jsonPath === targetPath) {
          row.scrollIntoView?.({ block: "center", behavior: "smooth" });
          break;
        }
      }
    });
  }, [flatVisibleRows, useVirtualTree, virtualRowOffsets]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !useVirtualTree) return;
    const readZoom = () => {
      try {
        const raw = getComputedStyle(el).getPropertyValue("--content-zoom").trim();
        const parsedZoom = Number.parseFloat(raw);
        if (Number.isFinite(parsedZoom) && parsedZoom > 0) {
          setContentZoomScale((prev) => (Math.abs(prev - parsedZoom) > 0.005 ? parsedZoom : prev));
        }
      } catch {
        // ignore in test environments
      }
    };
    const syncViewport = () => {
      if (el.clientHeight > 0) setTreeViewportHeight(el.clientHeight);
      setTreeScrollTop(el.scrollTop);
      readZoom();
    };
    syncViewport();
    window.addEventListener("resize", syncViewport);
    const mo =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(() => readZoom())
        : null;
    const zoomHost = el.closest(".app-shell") ?? document.documentElement;
    mo?.observe(zoomHost, { attributes: true, attributeFilter: ["style"] });
    return () => {
      window.removeEventListener("resize", syncViewport);
      mo?.disconnect();
    };
  }, [useVirtualTree]);

  useEffect(() => {
    return () => window.clearTimeout(highlightTimerRef.current);
  }, []);

  if (isAsyncParsing) {
    return (
      <div className="editor-empty" role="status">
        <h2>{t("正在后台解析大型 JSON…")}</h2>
        <div className="editor-empty-actions">
          <button type="button" className="btn btn-sm" onClick={onSwitchToCode}>
            {t("返回源码修复")}
          </button>
        </div>
      </div>
    );
  }

  if (!parsed.ok) {
    return (
      <div className="editor-empty">
        <div className="editor-empty-icon">
          <AlertCircle size={24} strokeWidth={1.7} />
        </div>
        <h2>{t("JSON 无法解析为树形结构")}</h2>
        <p>{parsed.error}</p>
        <div className="editor-empty-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={onSwitchToCode}>
            {t("返回源码修复")}
          </button>
        </div>
      </div>
    );
  }

  const needle = jsonPathEval.active ? "" : filter.trim().toLocaleLowerCase();
  const canEdit = Boolean(onChange);

  const toggleNode = (path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const expandAll = () => {
    setExpanded(collectContainerPaths(parsed.data, "$", 64));
  };

  const collapseAll = () => {
    setExpanded(new Set(["$"]));
    setTreeScrollTop(0);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };

  const handleCopyPath = (path: string) => {
    copyText(path);
    onNotify(t("已复制路径"));
  };

  const handleCopyValue = (val: unknown) => {
    const rawBig = unwrapRawBigIntSentinel(val);
    copyText(
      rawBig !== null ? rawBig : typeof val === "string" ? val : stringifyJsonLossless(val, 2),
    );
    onNotify(t("已复制值"));
  };

  const commitNextRoot = (nextRoot: unknown): "changed" | "unchanged" | "blocked" => {
    if (!onChange) return "blocked";
    if (isLargeJson && asyncParsed?.sourceValue !== value) return "blocked";
    if (parsed.dialect === "jsonl" && parsed.invalidLines && parsed.invalidLines.length > 0) {
      onNotify(
        t("JSONL 检测到 {count} 行格式错误（首处第 {line} 行：{msg}）", {
          count: parsed.invalidLines.length,
          line: parsed.invalidLines[0].line,
          msg: parsed.invalidLines[0].message,
        }),
      );
      return "blocked";
    }
    if (parsed.dialect === "jsonc" && !jsoncWarnedRef.current) {
      jsoncWarnedRef.current = true;
      onNotify(t("提示：在表格/树形视图保存 JSONC 改动会转为标准 JSON（不含注释）"));
    }
    const nextText = serializeJsonFlexible(value, nextRoot, parsed.dialect);
    if (nextText === value) return "unchanged";
    if (isLargeJson) {
      setAsyncParsed({
        filePath,
        sourceValue: nextText,
        result: {
          ok: true,
          dialect: parsed.dialect,
          data: nextRoot,
          count: countNodes(nextRoot),
          invalidLines: parsed.invalidLines,
        },
      });
    }
    setUndoStack((prev) => [...prev.slice(-49), value]);
    setRedoStack([]);
    onChange(nextText);
    return "changed";
  };

  const handleUndo = () => {
    if (!onChange || undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev.slice(-49), value]);
    setEditingValuePath(null);
    setEditingKeyPath(null);
    setAddingFieldPath(null);
    onChange(previous);
    onNotify(t("已撤销"));
  };

  const handleRedo = () => {
    if (!onChange || redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev.slice(-49), value]);
    setEditingValuePath(null);
    setEditingKeyPath(null);
    setAddingFieldPath(null);
    onChange(next);
    onNotify(t("已重做"));
  };

  const commitPathUpdate = (
    segments: readonly (string | number)[],
    nextVal: unknown,
  ): "changed" | "unchanged" | "blocked" => {
    return commitNextRoot(setJsonValueAtPath(parsed.data, segments, nextVal));
  };

  const handlePickColor = (
    segments: (string | number)[],
    meta: HexColorMeta,
    pickedHex6: string,
  ) => {
    const nextColor = applyHexColorPick(meta, pickedHex6);
    if (commitPathUpdate(segments, nextColor) === "changed") {
      onNotify(t("已更新颜色：{color}", { color: nextColor }));
    }
  };

  const handleSaveEmbeddedReEscaped = (editedText: string) => {
    if (!embeddedTarget) return;
    try {
      const reEscaped = reEscapeEmbeddedJson(editedText, embeddedTarget.meta.layers);
      const status = commitPathUpdate(embeddedTarget.pathSegments, reEscaped);
      if (status !== "blocked") {
        setEmbeddedTarget(null);
        if (status === "changed") {
          onNotify(t("已将内嵌 JSON 重新转义并写回"));
        }
      }
    } catch {
      // Syntax error already surfaced inside modal
    }
  };

  const handleUnwrapEmbeddedNative = (editedText: string) => {
    if (!embeddedTarget) return;
    try {
      const cleaned = hasJsoncCommentOutsideString(editedText)
        ? stripJsoncCommentsAndTrailingCommas(editedText)
        : editedText;
      const nextParsed: unknown = parseJsonLossless(cleaned);
      const status = commitPathUpdate(embeddedTarget.pathSegments, nextParsed);
      if (status !== "blocked") {
        setEmbeddedTarget(null);
        if (status === "changed") {
          onNotify(t("已将内嵌字符串展开为原生 JSON 节点"));
        }
      }
    } catch {
      // Syntax error already surfaced inside modal
    }
  };

  const scrollAndHighlightPath = (
    targetPath: string,
    segmentsToExpand?: readonly (string | number)[],
  ) => {
    pendingJumpPathRef.current = targetPath;
    if (segmentsToExpand) {
      const ancestors = ancestorPathsForSegments(segmentsToExpand);
      setExpanded((prev) => {
        const next = new Set(prev);
        for (const anc of ancestors) next.add(anc);
        return next;
      });
    }
    setHighlightedPath(targetPath);
    window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedPath(undefined);
    }, 2200);

    // If ancestors were already expanded (so flatVisibleRows won't change), scroll on next frame directly
    window.requestAnimationFrame(() => {
      if (pendingJumpPathRef.current !== targetPath) return;
      const container = scrollRef.current;
      if (!container) return;
      if (useVirtualTree && virtualRowOffsets) {
        const idx = flatVisibleRows.findIndex((r) => r.path === targetPath);
        if (idx >= 0) {
          pendingJumpPathRef.current = null;
          const targetTop = Math.max(0, virtualRowOffsets[idx] - container.clientHeight / 2);
          container.scrollTop = targetTop;
          setTreeScrollTop(targetTop);
          return;
        }
      }
      const rows = container.querySelectorAll<HTMLElement>("[data-json-path]");
      for (const row of rows) {
        if (row.dataset.jsonPath === targetPath) {
          pendingJumpPathRef.current = null;
          row.scrollIntoView?.({ block: "center", behavior: "smooth" });
          break;
        }
      }
    });
  };

  const handleCommitEditValue = (segments: (string | number)[], nextVal: unknown) => {
    commitPathUpdate(segments, nextVal);
    setEditingValuePath(null);
  };

  const handleCommitRenameKey = (
    parentSegments: (string | number)[],
    oldKey: string,
    newKey: string,
  ) => {
    setEditingKeyPath(null);
    if (newKey === oldKey || newKey.trim() === oldKey) return;
    const res = renameJsonKeyAtPath(parsed.data, parentSegments, oldKey, newKey);
    if (res.error) {
      onNotify(t("键名已存在或不能为空"));
      return;
    }
    commitNextRoot(res.nextRoot);
  };

  const handleCommitAddField = (
    parentSegments: (string | number)[],
    parentPath: string,
    newKey: string,
    newVal: unknown,
  ) => {
    const res = addJsonObjectField(parsed.data, parentSegments, newKey, newVal);
    if (res.error) {
      onNotify(t("键名已存在或不能为空"));
      return;
    }
    if (commitNextRoot(res.nextRoot) !== "changed") return;
    setAddingFieldPath(null);
    setExpanded((prev) => new Set(prev).add(parentPath));
    const createdPath = formatJsonPath(parentPath, newKey.trim(), false);
    scrollAndHighlightPath(createdPath);
    onNotify(t("已添加字段：{key}", { key: newKey.trim() }));
  };

  const handleAppendArrayItem = (arraySegments: (string | number)[], arrayPath: string) => {
    const { nextRoot, newIndex } = appendJsonArrayItem(parsed.data, arraySegments);
    if (newIndex < 0) return;
    if (commitNextRoot(nextRoot) !== "changed") return;
    const newPath = formatJsonPath(arrayPath, newIndex, true);
    setExpanded((prev) => {
      const next = new Set(prev);
      next.add(arrayPath);
      next.add(newPath);
      return next;
    });
    scrollAndHighlightPath(newPath);
    onNotify(t("已追加数组元素 [{index}]", { index: newIndex }));
  };

  const handleDuplicateNode = (
    parentSegments: (string | number)[],
    keyOrIndex: string | number,
    parentPath: string,
  ) => {
    setEditingValuePath(null);
    setEditingKeyPath(null);
    setAddingFieldPath(null);
    const { nextRoot, newKeyOrIndex } = duplicateJsonNodeAtPath(
      parsed.data,
      parentSegments,
      keyOrIndex,
    );
    if (commitNextRoot(nextRoot) !== "changed") return;
    const isArrItem = typeof newKeyOrIndex === "number";
    const newPath = formatJsonPath(parentPath, newKeyOrIndex, isArrItem);
    setExpanded((prev) => {
      const next = new Set(prev);
      next.add(parentPath);
      next.add(newPath);
      return next;
    });
    scrollAndHighlightPath(newPath);
    onNotify(
      t("已克隆节点：{target}", {
        target: isArrItem ? `[${newKeyOrIndex}]` : String(newKeyOrIndex),
      }),
    );
  };

  const handleDeleteNode = (segments: (string | number)[]) => {
    setEditingValuePath(null);
    setEditingKeyPath(null);
    setAddingFieldPath(null);
    if (commitNextRoot(deleteJsonNodeAtPath(parsed.data, segments)) === "changed") {
      onNotify(t("已删除节点"));
    }
  };

  const handleMoveArrayItem = (
    parentSegments: (string | number)[],
    fromIndex: number,
    toIndex: number,
    parentPath: string,
  ) => {
    if (!parsed.ok) return;
    setEditingValuePath(null);
    setEditingKeyPath(null);
    setAddingFieldPath(null);
    const nextRoot = moveArrayItemInJson(parsed.data, parentSegments, fromIndex, toIndex);
    if (nextRoot === parsed.data) return;
    if (commitNextRoot(nextRoot) === "changed") {
      scrollAndHighlightPath(formatJsonPath(parentPath, toIndex, true));
      onNotify(t("已调整数组元素顺序"));
    }
  };

  const handleJumpToNode = (
    targetId: string,
    fromPath?: string,
    fromSegments?: (string | number)[],
  ) => {
    const target = dialogueGraph.nodesById.get(targetId);
    if (!target) return;
    if (fromPath) {
      setJumpHistory((prev) => [
        ...prev.slice(-14),
        { path: fromPath, segments: fromSegments, label: fromPath },
      ]);
    }
    scrollAndHighlightPath(target.path, target.pathSegments);
    onNotify(t("已跳转到节点：{id}", { id: targetId }));
  };

  const handleJumpBack = () => {
    const last = jumpHistory.at(-1);
    if (!last) return;
    setJumpHistory((prev) => prev.slice(0, -1));
    scrollAndHighlightPath(last.path, last.segments);
  };

  const handleSaveCsvTranslation = async (
    targetFilePath: string,
    updates: Record<string, string>,
    createIfMissing: boolean,
  ): Promise<boolean> => {
    if (!editingLoc || !locIndex) return false;
    const targetKey = normalizePathKey(targetFilePath);
    const codeToWrite = editingLoc.code;
    const keyColumn = locIndex.keyColumn;

    const prevTask = csvWriteQueueRef.current.get(targetKey) ?? Promise.resolve();
    const runWrite = async (): Promise<boolean> => {
      try {
        const openTab = (openTabsRef.current ?? []).find(
          (tab) => normalizePathKey(tab.node.path) === targetKey,
        );
        let existingContent: string;
        if (openTab !== undefined) {
          existingContent = openTab.content;
        } else {
          try {
            existingContent = await readTextFile(targetFilePath);
          } catch (readErr) {
            const cached = loadedCsvData.find((f) => normalizePathKey(f.path) === targetKey)?.content;
            if (cached !== undefined) {
              existingContent = cached;
            } else {
              throw readErr;
            }
          }
        }

        const res = updateCsvLocalizationCell(existingContent, {
          keyColumn,
          code: codeToWrite,
          updates,
          createIfMissing,
        });

        if (onSyncExternalFile) {
          await onSyncExternalFile(targetFilePath, res.content);
        }
        setLoadedCsvData((prev) =>
          prev.map((item) =>
            normalizePathKey(item.path) === targetKey ? { ...item, content: res.content } : item,
          ),
        );
        setLocalReloadTick((v) => v + 1);
        onNotify(
          res.created
            ? t("已向 CSV 新增译文：{code}", { code: codeToWrite })
            : t("已更新 CSV 译文：{code}", { code: codeToWrite }),
        );
        return true;
      } catch (reason) {
        onNotify(t("写回 CSV 失败：{reason}", { reason: String(reason) }));
        return false;
      }
    };

    const nextTask = prevTask.then(runWrite, runWrite);
    csvWriteQueueRef.current.set(targetKey, nextTask);
    try {
      return await nextTask;
    } finally {
      if (csvWriteQueueRef.current.get(targetKey) === nextTask) {
        csvWriteQueueRef.current.delete(targetKey);
      }
    }
  };

  const hasDialogueGraph =
    dialogueGraph.nodesById.size >= 2 &&
    (dialogueGraph.refsByFieldPath.size > 0 || dialogueGraph.deadLinks.length > 0);
  const showGodotBar =
    Boolean(locIndex && locIndex.fileCount > 0) ||
    hasDialogueGraph ||
    jumpHistory.length > 0 ||
    (showSemantics && anomalies.length > 0);
  const canBindCsv = csvFiles.length > 0 || Boolean(workspaceRoot);

  return (
    <div
      className="json-tree-wrapper"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (!canEdit) return;
        const targetEl = event.target as HTMLElement | null;
        if (
          targetEl &&
          (targetEl.tagName === "INPUT" ||
            targetEl.tagName === "TEXTAREA" ||
            targetEl.tagName === "SELECT")
        ) {
          return;
        }
        const mod = event.ctrlKey || event.metaKey;
        if (!mod) return;
        const keyLower = event.key.toLowerCase();
        if (keyLower === "z" && !event.shiftKey) {
          if (undoStack.length > 0) {
            event.preventDefault();
            handleUndo();
          }
        } else if (keyLower === "y" || (keyLower === "z" && event.shiftKey)) {
          if (redoStack.length > 0) {
            event.preventDefault();
            handleRedo();
          }
        }
      }}
    >
      <div className="csv-filter-bar">
        <Search size={13.5} strokeWidth={2} className="csv-filter-icon" />
        <input
          type="text"
          className="csv-filter-input"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder={t("筛选键或值，或输入 JSONPath（如 $.items[0]）…")}
          aria-label={t("筛选键或值…")}
        />
        {filter && (
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            title={t("清空筛选")}
            aria-label={t("清空筛选")}
            onClick={() => setFilter("")}
          >
            <X size={13} strokeWidth={2} />
          </button>
        )}
        <span className="json-node-count">
          {parsed.dialect !== "json" ? `${parsed.dialect.toUpperCase()} · ` : ""}
          {t("共 {count} 个节点", { count: parsed.count })}
        </span>
        <span className="topbar-divider" aria-hidden="true" />
        <div className="tool-group">
          {canEdit && (
            <>
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                title={`${t("撤销")} (Ctrl+Z)`}
                aria-label={t("撤销")}
                disabled={undoStack.length === 0}
                onClick={handleUndo}
              >
                <Undo2 size={13} strokeWidth={2} />
              </button>
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                title={`${t("重做")} (Ctrl+Y)`}
                aria-label={t("重做")}
                disabled={redoStack.length === 0}
                onClick={handleRedo}
              >
                <Redo2 size={13} strokeWidth={2} />
              </button>
              <span className="topbar-divider" aria-hidden="true" />
            </>
          )}
          {canBindCsv && (
            <button
              type="button"
              className={`tool-btn ${boundCsvFiles.length > 0 ? "is-active" : ""}`}
              title={t("管理或绑定 Godot 翻译 CSV 文件/目录")}
              onClick={() => setCsvBindModalOpen(true)}
            >
              <Languages size={12.5} strokeWidth={1.9} />
              <span>
                {boundCsvFiles.length > 0
                  ? `${t("绑定翻译 CSV")} (${boundCsvFiles.length})`
                  : t("绑定翻译 CSV")}
              </span>
            </button>
          )}
          <button
            type="button"
            className={`tool-btn ${showSemantics ? "is-active" : ""}`}
            aria-pressed={showSemantics}
            title={t("显示折叠摘要、时间戳、颜色块与内嵌 JSON 提示")}
            onClick={() => setShowSemantics((prev) => !prev)}
          >
            <Sparkles size={12.5} strokeWidth={1.9} />
            <span>{t("语义芯片")}</span>
          </button>
          <button type="button" className="tool-btn" onClick={expandAll}>
            <ChevronsUpDown size={13} strokeWidth={1.9} />
            <span>{t("全部展开")}</span>
          </button>
          <button type="button" className="tool-btn" onClick={collapseAll}>
            <ChevronsDownUp size={13} strokeWidth={1.9} />
            <span>{t("全部折叠")}</span>
          </button>
          {onExportCsv && (
            <button
              type="button"
              className="tool-btn"
              title={t("将当前 JSON 转换为 CSV 表格导出")}
              onClick={onExportCsv}
            >
              <Download size={13} strokeWidth={1.9} />
              <span>{t("导出 CSV")}</span>
            </button>
          )}
        </div>
      </div>

      {/* Godot Dialogue & Localization Context Bar */}
      {showGodotBar && (
        <div className="godot-context-bar" role="region" aria-label={t("绑定 Godot 翻译 CSV")}>
          {locIndex && locIndex.fileCount > 0 && (
            <>
              <button
                type="button"
                className="godot-ctx-pill is-bound"
                onClick={() => setCsvBindModalOpen(true)}
              >
                <Languages size={12} strokeWidth={2} />
                <span>
                  {t("已绑定 {files} 个 CSV（{rows} 条译文）", {
                    files: locIndex.fileCount,
                    rows: locIndex.rowCount,
                  })}
                </span>
              </button>

              {locIndex.langColumns.length > 0 && (
                <select
                  className="godot-select is-compact"
                  aria-label={t("语言列")}
                  value={activeLang}
                  onChange={(e) => updateCsvConfig({ ...csvConfig, activeLang: e.target.value })}
                >
                  {locIndex.langColumns.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                className={`godot-ctx-pill ${csvConfig.bbcodeMode === "rendered" ? "is-active" : ""}`}
                title={t("切换 Godot BBCode 渲染预览与源码查看")}
                onClick={() =>
                  updateCsvConfig({
                    ...csvConfig,
                    bbcodeMode: csvConfig.bbcodeMode === "rendered" ? "raw" : "rendered",
                  })
                }
              >
                <Sparkles size={11.5} strokeWidth={2} />
                <span>
                  {csvConfig.bbcodeMode === "rendered" ? t("BBCode 渲染") : t("BBCode 源码")}
                </span>
              </button>

              {locIndex.conflicts.length > 0 && (
                <button
                  type="button"
                  className="godot-ctx-pill is-warn"
                  onClick={() => setCsvBindModalOpen(true)}
                >
                  <AlertTriangle size={11.5} strokeWidth={2} />
                  <span>{t("跨表重复 code：{count} 处", { count: locIndex.conflicts.length })}</span>
                </button>
              )}
            </>
          )}

          {hasDialogueGraph && (
            <>
              {dialogueGraph.startNodeId && (
                <button
                  type="button"
                  className="godot-ctx-pill is-play"
                  title={t("在对话框中试读并走查当前 Godot 对话树")}
                  onClick={() => setPlaytestOpen(true)}
                >
                  <Play size={11.5} strokeWidth={2.2} />
                  <span>{t("试读对话")}</span>
                </button>
              )}
              {dialogueGraph.deadLinks.length > 0 && (
                <button
                  type="button"
                  className="godot-ctx-pill is-danger"
                  onClick={() => {
                    const idx = deadLinkCursor % dialogueGraph.deadLinks.length;
                    const dead = dialogueGraph.deadLinks[idx];
                    setDeadLinkCursor((idx + 1) % dialogueGraph.deadLinks.length);
                    scrollAndHighlightPath(dead.fromPath, dead.fromPathSegments);
                  }}
                >
                  <AlertTriangle size={11.5} strokeWidth={2} />
                  <span>{t("死链引用：{count} 处", { count: dialogueGraph.deadLinks.length })}</span>
                </button>
              )}
              {dialogueGraph.orphanNodeIds.size > 0 && (
                <button
                  type="button"
                  className="godot-ctx-pill is-warn"
                  onClick={() => {
                    const firstOrphan = [...dialogueGraph.orphanNodeIds][0];
                    if (firstOrphan) handleJumpToNode(firstOrphan);
                  }}
                >
                  <AlertTriangle size={11.5} strokeWidth={2} />
                  <span>{t("孤立节点：{count} 个", { count: dialogueGraph.orphanNodeIds.size })}</span>
                </button>
              )}
            </>
          )}

          {showSemantics && anomalies.length > 0 && (
            <button
              type="button"
              className="godot-ctx-pill is-warn"
              title={t("点击依次定位零配置检测到的类型偏离或疑似拼写错误字段")}
              onClick={() => {
                const idx = anomalyCursor % anomalies.length;
                const target = anomalies[idx];
                setAnomalyCursor((idx + 1) % anomalies.length);
                scrollAndHighlightPath(target.path, [...target.parentSegments, target.key]);
              }}
            >
              <AlertTriangle size={11.5} strokeWidth={2} />
              <span>{t("结构异常：{count} 处", { count: anomalies.length })}</span>
            </button>
          )}

          {jumpHistory.length > 0 && (
            <button type="button" className="godot-ctx-pill is-back" onClick={handleJumpBack}>
              <ArrowLeft size={11.5} strokeWidth={2} />
              <span>{t("返回上级跳转：{id}", { id: jumpHistory.at(-1)?.label ?? "" })}</span>
            </button>
          )}
        </div>
      )}

      {jsonPathEval.active && (
        <div className="json-path-result-bar" role="status">
          <span className="json-path-tag">JSONPath</span>
          {jsonPathEval.found && (
            <span className="json-schema-counter">
              {t("{count} 项命中", {
                count:
                  isMultiMatchJsonPath(filter) && Array.isArray(jsonPathEval.value)
                    ? jsonPathEval.value.length
                    : 1,
              })}
            </span>
          )}
          {jsonPathEval.error ? (
            <span className="json-path-error">{t(jsonPathEval.error)}</span>
          ) : jsonPathEval.found ? (
            <>
              <code className="json-path-preview">
                {jsonPathPreviewText}
              </code>
              <button
                type="button"
                className="json-action-pill"
                onClick={() => handleCopyValue(jsonPathEval.value)}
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
                        if (saved) onNotify(t("已导出 {rows} 行查询结果", { rows: rowCount }));
                      })
                      .catch((reason) => {
                        onNotify(t("导出失败：{reason}", { reason: String(reason) }));
                      });
                  } catch {
                    onNotify(t("当前查询结果无法直接转为表格"));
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
                      if (saved) onNotify(t("已导出 JSONPath 查询结果"));
                    })
                    .catch((reason) => {
                      onNotify(t("导出失败：{reason}", { reason: String(reason) }));
                    });
                }}
              >
                <Download size={11} strokeWidth={2} />
                <span>{t("导出结果 JSON")}</span>
              </button>
            </>
          ) : (
            <span className="json-path-miss">{t("未命中节点")}</span>
          )}
        </div>
      )}

      <div
        ref={scrollRef}
        className="json-tree-scroll"
        role="tree"
        aria-label={t("树形")}
        onScroll={
          useVirtualTree
            ? (e) => setTreeScrollTop(e.currentTarget.scrollTop)
            : undefined
        }
      >
        {useVirtualTree && virtualRowOffsets ? (() => {
          const totalRows = flatVisibleRows.length;
          const totalHeight = virtualRowOffsets[totalRows] ?? 0;
          const clampedScrollTop = Math.min(
            treeScrollTop,
            Math.max(0, totalHeight - treeViewportHeight),
          );
          const lowerBound = (targetY: number): number => {
            let lo = 0;
            let hi = totalRows;
            while (lo < hi) {
              const mid = (lo + hi) >>> 1;
              if (virtualRowOffsets[mid + 1] <= targetY) lo = mid + 1;
              else hi = mid;
            }
            return lo;
          };
          const firstVisible = lowerBound(clampedScrollTop);
          const lastVisible = lowerBound(clampedScrollTop + treeViewportHeight);
          const startIdx = Math.max(0, firstVisible - VIRTUAL_OVERSCAN);
          const endIdx = Math.min(totalRows, lastVisible + 1 + VIRTUAL_OVERSCAN);
          const topPad = virtualRowOffsets[startIdx] ?? 0;
          const bottomPad = Math.max(0, totalHeight - (virtualRowOffsets[endIdx] ?? totalHeight));

          return (
            <div style={{ paddingTop: topPad, paddingBottom: bottomPad }}>
              {flatVisibleRows.slice(startIdx, endIdx).map((row) => (
                <JsonTreeNode
                  key={row.path}
                  label={row.label}
                  isArrayItem={row.isArrayItem}
                  siblingCount={row.siblingCount}
                  val={row.val}
                  path={row.path}
                  pathSegments={row.pathSegments}
                  depth={row.depth}
                  renderChildren={false}
                  expanded={expanded}
                  needle={needle}
                  showSemantics={showSemantics}
                  canEdit={canEdit}
                  highlightedPath={highlightedPath}
                  editingValuePath={editingValuePath}
                  editingKeyPath={editingKeyPath}
                  addingFieldPath={addingFieldPath}
                  locIndex={locIndex}
                  activeLang={activeLang}
                  bbcodeMode={csvConfig.bbcodeMode}
                  dialogueGraph={dialogueGraph}
                  anomaliesByPath={anomaliesByPath}
                  onToggle={toggleNode}
                  onCopyPath={handleCopyPath}
                  onCopyValue={handleCopyValue}
                  onPickColor={handlePickColor}
                  onInspectEmbedded={setEmbeddedTarget}
                  onEditTranslation={(code, entry) => setEditingLoc({ code, entry })}
                  onJumpToNode={handleJumpToNode}
                  onStartEditValue={(p) => {
                    setEditingKeyPath(null);
                    setAddingFieldPath(null);
                    setEditingValuePath(p);
                  }}
                  onCancelEditValue={() => setEditingValuePath(null)}
                  onCommitEditValue={handleCommitEditValue}
                  onStartEditKey={(p) => {
                    setEditingValuePath(null);
                    setAddingFieldPath(null);
                    setEditingKeyPath(p);
                  }}
                  onCancelEditKey={() => setEditingKeyPath(null)}
                  onCommitRenameKey={handleCommitRenameKey}
                  onStartAddField={(p) => {
                    setEditingValuePath(null);
                    setEditingKeyPath(null);
                    setExpanded((prev) => new Set(prev).add(p));
                    setAddingFieldPath(p);
                  }}
                  onCancelAddField={() => setAddingFieldPath(null)}
                  onCommitAddField={handleCommitAddField}
                  onAppendArrayItem={handleAppendArrayItem}
                  onDuplicateNode={handleDuplicateNode}
                  onMoveArrayItem={handleMoveArrayItem}
                  onDeleteNode={handleDeleteNode}
                  onNotify={onNotify}
                  t={t}
                />
              ))}
            </div>
          );
        })() : (
          <JsonTreeNode
            val={parsed.data}
            path="$"
            pathSegments={[]}
            depth={0}
            expanded={expanded}
            needle={needle}
            showSemantics={showSemantics}
            canEdit={canEdit}
            highlightedPath={highlightedPath}
            editingValuePath={editingValuePath}
            editingKeyPath={editingKeyPath}
            addingFieldPath={addingFieldPath}
            locIndex={locIndex}
            activeLang={activeLang}
            bbcodeMode={csvConfig.bbcodeMode}
            dialogueGraph={dialogueGraph}
            anomaliesByPath={anomaliesByPath}
            onToggle={toggleNode}
            onCopyPath={handleCopyPath}
            onCopyValue={handleCopyValue}
            onPickColor={handlePickColor}
            onInspectEmbedded={setEmbeddedTarget}
            onEditTranslation={(code, entry) => setEditingLoc({ code, entry })}
            onJumpToNode={handleJumpToNode}
            onStartEditValue={(p) => {
              setEditingKeyPath(null);
              setAddingFieldPath(null);
              setEditingValuePath(p);
            }}
            onCancelEditValue={() => setEditingValuePath(null)}
            onCommitEditValue={handleCommitEditValue}
            onStartEditKey={(p) => {
              setEditingValuePath(null);
              setAddingFieldPath(null);
              setEditingKeyPath(p);
            }}
            onCancelEditKey={() => setEditingKeyPath(null)}
            onCommitRenameKey={handleCommitRenameKey}
            onStartAddField={(p) => {
              setEditingValuePath(null);
              setEditingKeyPath(null);
              setExpanded((prev) => new Set(prev).add(p));
              setAddingFieldPath(p);
            }}
            onCancelAddField={() => setAddingFieldPath(null)}
            onCommitAddField={handleCommitAddField}
            onAppendArrayItem={handleAppendArrayItem}
            onDuplicateNode={handleDuplicateNode}
            onMoveArrayItem={handleMoveArrayItem}
            onDeleteNode={handleDeleteNode}
            onNotify={onNotify}
            t={t}
          />
        )}
      </div>

      {embeddedTarget && (
        <EmbeddedJsonInspectorModal
          target={embeddedTarget}
          canEdit={canEdit}
          onClose={() => setEmbeddedTarget(null)}
          onSaveReEscaped={handleSaveEmbeddedReEscaped}
          onUnwrapNative={handleUnwrapEmbeddedNative}
          onNotify={onNotify}
          t={t}
        />
      )}

      {csvBindModalOpen && (
        <CsvBindingModal
          workspaceRoot={workspaceRoot}
          csvFiles={csvFiles}
          csvFolders={csvFolders}
          config={csvConfig}
          locIndex={locIndex}
          onChangeConfig={updateCsvConfig}
          onClose={() => setCsvBindModalOpen(false)}
          t={t}
        />
      )}

      {editingLoc && locIndex && (
        <CsvTranslationEditModal
          code={editingLoc.code}
          entry={editingLoc.entry}
          langColumns={locIndex.langColumns}
          boundFiles={boundCsvFiles}
          onSave={handleSaveCsvTranslation}
          onOpenInCsv={
            onOpenFileAtLine
              ? (filePath, line) => onOpenFileAtLine(filePath, line, editingLoc.code)
              : undefined
          }
          onClose={() => setEditingLoc(null)}
          t={t}
        />
      )}

      {playtestOpen && dialogueGraph.startNodeId && (
        <DialoguePlaythroughModal
          graph={dialogueGraph}
          initialNodeId={dialogueGraph.startNodeId}
          locIndex={locIndex}
          activeLang={activeLang}
          onChangeLang={(lang) => updateCsvConfig({ ...csvConfig, activeLang: lang })}
          onLocateNode={(nodeId) => handleJumpToNode(nodeId)}
          onClose={() => setPlaytestOpen(false)}
          t={t}
        />
      )}
    </div>
  );
}
