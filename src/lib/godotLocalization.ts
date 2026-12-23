import Papa from "papaparse";
import type { FileNode } from "../types/workspace";
import { isXlsxPath, normalizePathKey } from "./paths";
import {
  formatJsonPathSegment as formatSegmentPath,
  isPlainObject,
  isRawBigIntSentinel,
  unwrapRawBigIntSentinel,
} from "./jsonShared";
import { parseJsonFlexible } from "./jsonFormats";
import {
  BBCODE_EFFECT_TAGS,
  parseGodotBbcode,
  sanitizeBbcodeColor,
  type BbcodeNode,
  type BbcodeParseResult,
} from "./bbcode";

export {
  BBCODE_EFFECT_TAGS,
  parseGodotBbcode,
  sanitizeBbcodeColor,
  type BbcodeNode,
  type BbcodeParseResult,
};

/* ============================================================================
   1. Workspace CSV Discovery & Binding Persistence
   ============================================================================ */

export interface CsvBindingConfig {
  files: string[];
  folders: string[];
  keyColumn?: string;
  activeLang?: string;
  bbcodeMode: "rendered" | "raw";
}

export const DEFAULT_CSV_BINDING: CsvBindingConfig = {
  files: [],
  folders: [],
  bbcodeMode: "rendered",
};

const CSV_BINDINGS_STORAGE_KEY = "folio.jsonCsvBindings.v1";

export function loadWorkspaceCsvBinding(workspaceRoot?: string): CsvBindingConfig {
  if (!workspaceRoot || typeof window === "undefined") {
    return { ...DEFAULT_CSV_BINDING };
  }
  try {
    const raw = window.localStorage.getItem(CSV_BINDINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CSV_BINDING };
    const map = JSON.parse(raw) as Record<string, Partial<CsvBindingConfig>>;
    const entry = map[normalizePathKey(workspaceRoot)];
    if (!entry) return { ...DEFAULT_CSV_BINDING };
    return {
      files: Array.isArray(entry.files) ? entry.files.filter((x) => typeof x === "string") : [],
      folders: Array.isArray(entry.folders) ? entry.folders.filter((x) => typeof x === "string") : [],
      keyColumn: typeof entry.keyColumn === "string" ? entry.keyColumn : undefined,
      activeLang: typeof entry.activeLang === "string" ? entry.activeLang : undefined,
      bbcodeMode: entry.bbcodeMode === "raw" ? "raw" : "rendered",
    };
  } catch {
    return { ...DEFAULT_CSV_BINDING };
  }
}

export function saveWorkspaceCsvBinding(
  workspaceRoot: string | undefined,
  config: CsvBindingConfig,
): void {
  if (!workspaceRoot || typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(CSV_BINDINGS_STORAGE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, CsvBindingConfig>) : {};
    map[normalizePathKey(workspaceRoot)] = config;
    window.localStorage.setItem(CSV_BINDINGS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota / privacy restrictions
  }
}

export interface CsvFolderTarget {
  path: string;
  name: string;
  csvCount: number;
}

export function listWorkspaceCsvTargets(tree: FileNode[]): {
  csvFiles: FileNode[];
  csvFolders: CsvFolderTarget[];
} {
  const csvFiles: FileNode[] = [];
  const csvFolders: CsvFolderTarget[] = [];

  const walk = (nodes: FileNode[]): number => {
    let total = 0;
    for (const node of nodes) {
      if (node.is_dir) {
        const subCount = walk(node.children ?? []);
        if (subCount > 0) {
          csvFolders.push({
            path: node.path,
            name: node.name,
            csvCount: subCount,
          });
        }
        total += subCount;
      } else if (
        !isXlsxPath(node.path) &&
        (node.extension === "csv" || /\.(?:csv|tsv)$/i.test(node.name))
      ) {
        csvFiles.push(node);
        total += 1;
      }
    }
    return total;
  };

  walk(tree);
  csvFiles.sort((a, b) => a.path.localeCompare(b.path));
  csvFolders.sort((a, b) => a.path.localeCompare(b.path));
  return { csvFiles, csvFolders };
}

export function resolveBoundCsvPaths(
  config: CsvBindingConfig,
  allCsvFiles: FileNode[],
): FileNode[] {
  const selectedKeys = new Set(config.files.map(normalizePathKey));
  const folderPrefixes = config.folders.map((folder) => `${normalizePathKey(folder)}/`);

  const matched: FileNode[] = [];
  const seen = new Set<string>();

  for (const file of allCsvFiles) {
    const key = normalizePathKey(file.path);
    const inFile = selectedKeys.has(key);
    const inFolder = folderPrefixes.some((prefix) => key.startsWith(prefix));
    if ((inFile || inFolder) && !seen.has(key)) {
      seen.add(key);
      matched.push(file);
    }
  }
  return matched;
}

/* ============================================================================
   2. Multi-CSV Aggregated Localization Index & Lossless Cell Write-Back
   ============================================================================ */

export interface LocalizationEntry {
  code: string;
  filePath: string;
  fileName: string;
  rowIndex: number; // 0-based data row (CSV line = rowIndex + 2 when header present)
  translations: Record<string, string>;
}

export interface DuplicateCodeConflict {
  code: string;
  sources: { filePath: string; fileName: string; rowIndex: number }[];
}

export interface LocalizationIndex {
  entries: Map<string, LocalizationEntry>;
  conflicts: DuplicateCodeConflict[];
  availableColumns: string[];
  keyColumn: string;
  langColumns: string[];
  fileCount: number;
  rowCount: number;
}

const KEY_COLUMN_PRIORITY = [
  "keys",
  "key",
  "code",
  "id",
  "text_key",
  "text_code",
  "string_id",
  "loc_key",
  "msg_id",
];

function pickKeyColumn(headers: string[], preferred?: string): string {
  if (preferred && headers.includes(preferred)) return preferred;
  const lowerMap = new Map<string, string>();
  for (const h of headers) {
    const lower = h.trim().toLowerCase();
    if (!lowerMap.has(lower)) lowerMap.set(lower, h);
  }
  for (const candidate of KEY_COLUMN_PRIORITY) {
    const hit = lowerMap.get(candidate);
    if (hit) return hit;
  }
  return headers[0] ?? "keys";
}

export function buildLocalizationIndex(
  files: { path: string; name: string; content: string }[],
  preferredKeyColumn?: string,
): LocalizationIndex {
  const entries = new Map<string, LocalizationEntry>();
  const conflictSources = new Map<string, { filePath: string; fileName: string; rowIndex: number }[]>();
  const columnOrder: string[] = [];
  const columnSet = new Set<string>();
  let totalRows = 0;

  const parsedFiles = files.map((file) => {
    const parsed = Papa.parse<string[]>(file.content, { skipEmptyLines: false });
    const rows = parsed.data.map((row) => row.map((cell) => cell ?? ""));
    while (rows.length > 0 && rows.at(-1)?.every((c) => !c.trim())) {
      rows.pop();
    }
    const headers = (rows[0] ?? []).map((h, i) => h.trim() || `col_${i}`);
    for (const h of headers) {
      if (!columnSet.has(h)) {
        columnSet.add(h);
        columnOrder.push(h);
      }
    }
    return { file, headers, dataRows: rows.slice(1) };
  });

  const keyColumn = pickKeyColumn(columnOrder, preferredKeyColumn);
  const langColumnOrder: string[] = [];
  const langColumnSet = new Set<string>();

  for (const { file, headers, dataRows } of parsedFiles) {
    let keyIdx = headers.indexOf(keyColumn);
    if (keyIdx < 0) {
      // Fallback: match case-insensitively or default to column 0
      keyIdx = headers.findIndex((h) => h.toLowerCase() === keyColumn.toLowerCase());
      if (keyIdx < 0) keyIdx = 0;
    }

    headers.forEach((header, colIdx) => {
      if (colIdx !== keyIdx && !langColumnSet.has(header)) {
        langColumnSet.add(header);
        langColumnOrder.push(header);
      }
    });

    dataRows.forEach((row, rowIndex) => {
      const code = (row[keyIdx] ?? "").trim();
      if (!code) return;
      totalRows += 1;

      const translations: Record<string, string> = Object.create(null) as Record<string, string>;
      headers.forEach((header, colIdx) => {
        if (colIdx === keyIdx) return;
        translations[header] = row[colIdx] ?? "";
      });

      const existing = entries.get(code);
      if (existing) {
        const list = conflictSources.get(code) ?? [
          {
            filePath: existing.filePath,
            fileName: existing.fileName,
            rowIndex: existing.rowIndex,
          },
        ];
        list.push({ filePath: file.path, fileName: file.name, rowIndex });
        conflictSources.set(code, list);
      } else {
        entries.set(code, {
          code,
          filePath: file.path,
          fileName: file.name,
          rowIndex,
          translations,
        });
      }
    });
  }

  const conflicts: DuplicateCodeConflict[] = [...conflictSources.entries()].map(
    ([code, sources]) => ({ code, sources }),
  );

  return {
    entries,
    conflicts,
    availableColumns: columnOrder,
    keyColumn,
    langColumns: langColumnOrder,
    fileCount: files.length,
    rowCount: totalRows,
  };
}

export function updateCsvLocalizationCell(
  csvContent: string,
  options: {
    keyColumn: string;
    code: string;
    updates: Record<string, string>;
    createIfMissing?: boolean;
  },
): { content: string; created: boolean; rowIndex: number } {
  const hadBom = csvContent.startsWith("\uFEFF");
  const parsed = Papa.parse<string[]>(csvContent, { skipEmptyLines: false });
  const delimiter = parsed.meta.delimiter || ",";
  const rows = parsed.data.map((row) => row.map((cell) => cell ?? ""));
  while (rows.length > 0 && rows.at(-1)?.every((c) => !c.trim())) {
    rows.pop();
  }

  if (rows.length === 0) {
    if (!options.createIfMissing) {
      throw new Error(`Code "${options.code}" not found in CSV.`);
    }
    const extraLangs = Object.keys(options.updates).filter(
      (col) => col.toLowerCase() !== options.keyColumn.toLowerCase(),
    );
    const headers = [options.keyColumn, ...extraLangs];
    const newRow = headers.map((h) =>
      h === options.keyColumn ? options.code : options.updates[h] ?? "",
    );
    const unparsedEmpty = Papa.unparse([headers, newRow], { delimiter });
    return {
      content: hadBom ? `\uFEFF${unparsedEmpty}` : unparsedEmpty,
      created: true,
      rowIndex: 0,
    };
  }

  const headers = rows[0].map((h, i) => h.trim() || `col_${i}`);
  let keyIdx = headers.indexOf(options.keyColumn);
  if (keyIdx < 0) {
    keyIdx = headers.findIndex((h) => h.toLowerCase() === options.keyColumn.toLowerCase());
  }
  if (keyIdx < 0) keyIdx = 0;
  const resolvedKeyHeaderLower = (headers[keyIdx] ?? "").toLowerCase();

  // Only append missing language columns when the user actually entered a non-empty value,
  // preventing multi-CSV bindings with different schemas from polluting sibling CSV files.
  for (const [lang, val] of Object.entries(options.updates)) {
    if (
      lang.toLowerCase() !== resolvedKeyHeaderLower &&
      !headers.includes(lang) &&
      val.length > 0
    ) {
      headers.push(lang);
      rows[0].push(lang);
    }
  }

  // Locate target row
  let targetRowIdx = -1;
  for (let i = 1; i < rows.length; i += 1) {
    if ((rows[i][keyIdx] ?? "").trim() === options.code) {
      targetRowIdx = i;
      break;
    }
  }

  let created = false;
  if (targetRowIdx < 0) {
    if (!options.createIfMissing) {
      throw new Error(`Code "${options.code}" not found in CSV.`);
    }
    const newRow = headers.map(() => "");
    newRow[keyIdx] = options.code;
    rows.push(newRow);
    targetRowIdx = rows.length - 1;
    created = true;
  }

  const row = rows[targetRowIdx];
  while (row.length < headers.length) {
    row.push("");
  }

  for (const [lang, value] of Object.entries(options.updates)) {
    const colIdx = headers.indexOf(lang);
    if (colIdx >= 0 && colIdx !== keyIdx) {
      row[colIdx] = value;
    }
  }

  // Keep consistent width for output rows
  const normalizedRows = rows.map((r) => {
    const copy = r.slice();
    while (copy.length < headers.length) copy.push("");
    return copy;
  });

  // Preserve original CSV line endings and trailing newline so editing one translation cell
  // does not rewrite every line in a Unix LF Godot CSV to CRLF.
  const newline = csvContent.includes("\r\n") ? "\r\n" : "\n";
  const hadTrailingNewline = csvContent.endsWith("\n");
  const unparsed = Papa.unparse(normalizedRows, { delimiter, newline });
  const body =
    hadTrailingNewline && !unparsed.endsWith("\n") ? `${unparsed}${newline}` : unparsed;
  return {
    content: hadBom && !body.startsWith("\uFEFF") ? `\uFEFF${body}` : body,
    created,
    rowIndex: targetRowIdx - 1,
  };
}

/* ============================================================================
   3. Godot RichTextLabel BBCode Parser & Tag Validator (re-exported from ./bbcode)
   ============================================================================ */

/* ============================================================================
   4. Dead-Code Heuristic Detection
   ============================================================================ */

const LOCALIZATION_FIELD_KEY_RE =
  /(text_code|text_key|loc_key|i18n|tr_key|dialogue_key|line_code|msg_code|msg_key|label_key|label_code|title_key|title_code|desc_key|desc_code|prompt_key|caption_key|speaker_key|speaker_code|^code$|^text$|^caption$|^prompt$|^line$)/i;

const CODE_VALUE_PATTERN =
  /^(?:[A-Z][A-Z0-9]{1,}(?:[_.-][A-Z0-9]+)+|[a-z]{2,}(?:_[a-z0-9]+){2,})$/;

export function looksLikeLocalizationCode(val: string, keyName?: string | number): boolean {
  const trimmed = val.trim();
  if (!trimmed || trimmed.length < 4 || trimmed.length > 96 || /\s/.test(trimmed)) {
    return false;
  }
  if (!CODE_VALUE_PATTERN.test(trimmed)) return false;
  if (typeof keyName === "string" && LOCALIZATION_FIELD_KEY_RE.test(keyName)) {
    return true;
  }
  // Strong prefix convention like DLG_001, UI_BTN_OK, NPC_NAME_01, TXT_INTRO
  return /^(DLG|TXT|STR|LOC|MSG|UI|NPC|QUEST|ITEM|SKILL|OPT|CHOICE|LINE|CH\d+)[_.-]/i.test(
    trimmed,
  );
}

/* ============================================================================
   5. Dialogue Node ID Graph (Jump References, Dead Links, Orphans & Playthrough)
   ============================================================================ */

export interface DialogueNodeTarget {
  id: string;
  path: string;
  pathSegments: (string | number)[];
  value: Record<string, unknown>;
}

export interface DialogueRefInfo {
  fromPath: string;
  fromPathSegments: (string | number)[];
  targetId: string;
  valid: boolean;
}

export interface DialogueGraphAnalysis {
  nodesById: Map<string, DialogueNodeTarget>;
  pathToNodeId: Map<string, string>;
  refsByFieldPath: Map<string, DialogueRefInfo>;
  deadLinks: DialogueRefInfo[];
  orphanNodeIds: Set<string>;
  startNodeId?: string;
}

const NODE_ID_FIELDS = new Set(["id", "node_id", "nodeid"]);

const EXPLICIT_REF_KEY_RE =
  /^(next|next_id|nextid|next_ids|nextids|next_node|nextnode|target|target_id|targetid|target_ids|targetids|target_node|goto|goto_ids|jump|jump_to|jumpto|branch|branch_id|branchid|branch_ids|branchids|to_node|to_id|toid|to_ids|toids|start_node|startnode|entry_node|entrynode|fallback|fallback_id|on_true|on_false|true_id|false_id|true_next|false_next|success_id|fail_id|link|link_id|link_ids|linkids)$/i;

const END_SENTINELS = new Set(["end", "exit", "none", "null", "finish", "stop", "close", "-1"]);

const ROOT_ENTRY_NAMES = new Set(["start", "root", "entry", "init", "begin", "intro", "0", "main"]);

// isPlainObject & formatSegmentPath imported from ./jsonShared

function toDialogueIdString(value: unknown): string {
  const rawBig = unwrapRawBigIntSentinel(value);
  if (rawBig !== null) return rawBig;
  if (typeof value === "string" || typeof value === "number") {
    return String(value).trim();
  }
  return "";
}

const CHOICE_OPTION_KEYS = new Set([
  "choices",
  "options",
  "answers",
  "responses",
  "replies",
]);

const AMBIGUOUS_OPTION_KEYS = new Set(["branches", "branch"]);

// Only unmistakable dialogue collection keys can turn an object that already carries
// its own prose/jump fields (e.g. a chapter wrapper with `id`, `text`, `next`, `dialogue: [...]`)
// into a structural container; attachment/side-effect keys (`commands`, `conditions`, `stages`,
// `parts`, `segments`, `events`, etc.) never demote a leaf dialogue node into a container.
const UNMISTAKABLE_CONTAINER_KEYS = new Set([
  "dialogue",
  "dialogues",
  "dialog",
  "dialogs",
  "nodes",
  "scenes",
  "chapters",
  "acts",
  "conversations",
]);

const STRONG_LEAF_PROSE_SCALAR_KEYS = new Set([
  "speaker",
  "character",
  "actor",
  "npc",
  "text",
  "text_code",
  "text_key",
  "content",
  "message",
  "line",
]);

const STRONG_JUMP_KEYS = new Set([
  "next",
  "next_id",
  "nextid",
  "next_node",
  "nextnode",
  "goto",
  "jump",
  "jump_to",
  "jumpto",
  "target_id",
  "targetid",
  "target_node",
  "next_ids",
  "nextids",
  "target_ids",
  "targetids",
  "goto_ids",
  "to_node",
  "to_id",
  "toid",
  "on_true",
  "on_false",
  "true_id",
  "false_id",
  "true_next",
  "false_next",
  "success_id",
  "fail_id",
  "fallback_id",
]);

const START_REF_KEYS = new Set(["start_node", "startnode", "entry_node", "entrynode"]);

function isScalarOrLocalizedText(v: unknown): boolean {
  if (typeof v === "string" || typeof v === "number") return true;
  if (isPlainObject(v)) {
    const vals = Object.values(v);
    return vals.length > 0 && vals.every((x) => typeof x === "string");
  }
  return false;
}

function isStringArray(v: unknown): boolean {
  return Array.isArray(v) && v.length > 0 && v.every((el) => typeof el === "string");
}

function hasOwnLeafProseFields(obj: Record<string, unknown>): boolean {
  return Object.entries(obj).some(([k, v]) => {
    const lower = k.toLowerCase();
    if (STRONG_LEAF_PROSE_SCALAR_KEYS.has(lower)) {
      return isScalarOrLocalizedText(v);
    }
    if (lower === "dialog" || lower === "dialogue" || lower === "lines") {
      return typeof v === "string" || isStringArray(v);
    }
    if (CHOICE_OPTION_KEYS.has(lower)) {
      return Array.isArray(v) || isPlainObject(v);
    }
    return false;
  });
}

function isJumpIdArray(v: unknown): boolean {
  return Array.isArray(v) && v.length > 0 && v.every((el) => toDialogueIdString(el).length > 0);
}

function hasStrongJumpFields(obj: Record<string, unknown>): boolean {
  return Object.entries(obj).some(([k, v]) => {
    const lower = k.toLowerCase();
    if (STRONG_JUMP_KEYS.has(lower)) {
      return typeof v === "string" || typeof v === "number" || isJumpIdArray(v);
    }
    return false;
  });
}

function hasStrongDialogueLeafFields(obj: Record<string, unknown>): boolean {
  return hasOwnLeafProseFields(obj) || hasStrongJumpFields(obj);
}

function hasOwnCodeField(obj: Record<string, unknown>): boolean {
  return Object.entries(obj).some(([k, v]) => {
    const lower = k.toLowerCase();
    return (lower === "code" || lower === "key") && isScalarOrLocalizedText(v);
  });
}

function hasOwnBranchOptions(obj: Record<string, unknown>): boolean {
  return Object.entries(obj).some(([k, v]) => {
    const lower = k.toLowerCase();
    if (!AMBIGUOUS_OPTION_KEYS.has(lower)) return false;
    if (Array.isArray(v)) {
      return v.some((el) => isPlainObject(el) && hasStrongDialogueLeafFields(el));
    }
    return (
      isPlainObject(v) &&
      Object.values(v).some((el) => isPlainObject(el) && hasStrongDialogueLeafFields(el))
    );
  });
}

function hasOwnNodeId(obj: Record<string, unknown>): boolean {
  for (const [k, v] of Object.entries(obj)) {
    if (NODE_ID_FIELDS.has(k.toLowerCase())) {
      if (toDialogueIdString(v)) return true;
    }
  }
  return false;
}

function looksLikeDialogueNode(obj: Record<string, unknown>): boolean {
  return hasStrongDialogueLeafFields(obj) || hasOwnBranchOptions(obj);
}

export function buildDialogueNodeGraph(root: unknown): DialogueGraphAnalysis {
  const nodesById = new Map<string, DialogueNodeTarget>();
  const pathToNodeId = new Map<string, string>();
  const refsByFieldPath = new Map<string, DialogueRefInfo>();
  const deadLinks: DialogueRefInfo[] = [];
  const referencedIds = new Set<string>();
  const explicitStartCandidates: Array<{ id: string; depth: number; priority: number }> = [];

  // Pass 1: Collect candidate node IDs (both explicit id fields in objects & dictionary-keyed nodes)
  const registerNode = (
    id: string,
    path: string,
    segments: (string | number)[],
    value: Record<string, unknown>,
  ) => {
    if (!id || nodesById.has(id)) return;
    nodesById.set(id, { id, path, pathSegments: segments, value });
    pathToNodeId.set(path, id);
  };

  const containerCache = new WeakMap<object, boolean>();
  const valueCache = new WeakMap<object, boolean>();
  const containerVisiting = new Set<object>();
  const valueVisiting = new Set<object>();

  const MAX_DIALOGUE_WALK_DEPTH = 128;

  const valueContainsDialogueNodes = (val: unknown, depth = 0): boolean => {
    if (depth >= MAX_DIALOGUE_WALK_DEPTH) return false;
    if (!val || typeof val !== "object") return false;
    const cached = valueCache.get(val);
    if (cached !== undefined) return cached;
    if (valueVisiting.has(val)) return false;
    valueVisiting.add(val);
    let result = false;
    try {
      if (Array.isArray(val)) {
        result = val.some((el) => {
          if (Array.isArray(el)) return valueContainsDialogueNodes(el, depth + 1);
          if (!isPlainObject(el)) return false;
          return (
            (hasOwnNodeId(el) && looksLikeDialogueNode(el)) ||
            containsNestedDialogueNodes(el, depth + 1)
          );
        });
      } else if (isPlainObject(val)) {
        const childObjs = Object.values(val).filter(isPlainObject);
        if (childObjs.length > 0) {
          const nonContainers = childObjs.filter((c) => !containsNestedDialogueNodes(c, depth + 1));
          const dialogueLike = nonContainers.filter((c) => looksLikeDialogueNode(c));
          if (
            dialogueLike.length >= 2 &&
            dialogueLike.length >= Math.ceil(nonContainers.length * 0.5)
          ) {
            result = true;
          }
        }
        if (!result) {
          result = containsNestedDialogueNodes(val, depth + 1);
        }
      }
    } finally {
      valueVisiting.delete(val);
    }
    valueCache.set(val, result);
    return result;
  };

  const containsNestedDialogueNodes = (obj: Record<string, unknown>, depth = 0): boolean => {
    if (depth >= MAX_DIALOGUE_WALK_DEPTH) return false;
    const cached = containerCache.get(obj);
    if (cached !== undefined) return cached;
    if (containerVisiting.has(obj)) return false;
    containerVisiting.add(obj);
    let result = false;
    try {
      const hasLeafStrong = hasStrongDialogueLeafFields(obj);
      for (const [k, child] of Object.entries(obj)) {
        if (!child || typeof child !== "object") continue;
        const lower = k.toLowerCase();
        // Unambiguous choice/option arrays on a dialogue node are never structural containers
        if (CHOICE_OPTION_KEYS.has(lower)) continue;
        // `branches`/`branch` are option arrays when the owner itself has own leaf dialogue fields,
        // and structural containers when the owner is a bare wrapper ({ ch1: { branches: [...] } }).
        if (AMBIGUOUS_OPTION_KEYS.has(lower) && hasLeafStrong) continue;
        // When an object already carries own prose or jump fields (e.g. speech or jump/logic node),
        // only unmistakable dialogue-collection keys (`dialogue`, `nodes`, `scenes`, `chapters`, ...)
        // turn it into a structural wrapper; attachment arrays/dicts (`commands`, `conditions`,
        // `stages`, `events`, `fx.cues`, etc.) do not.
        if (hasLeafStrong && !UNMISTAKABLE_CONTAINER_KEYS.has(lower)) continue;
        if (valueContainsDialogueNodes(child, depth + 1)) {
          result = true;
          break;
        }
      }
    } finally {
      containerVisiting.delete(obj);
    }
    containerCache.set(obj, result);
    return result;
  };

  const isStructuralContainer = (obj: Record<string, unknown>): boolean =>
    containsNestedDialogueNodes(obj, 0);

  const collectNodes = (
    val: unknown,
    path: string,
    segments: (string | number)[],
    insideDialogueNode = false,
    depth = 0,
  ) => {
    if (depth >= MAX_DIALOGUE_WALK_DEPTH) return;
    // Once inside a leaf dialogue node, nested arrays/objects (choices, branches, events,
    // commands, codex metadata, etc.) never declare standalone dialogue nodes or the graph's
    // root start node; Pass 2 (collectRefs) still walks them to validate outgoing jump refs.
    if (insideDialogueNode) return;

    if (Array.isArray(val)) {
      // Register all sibling node objects first (breadth-first) so nested sub-objects
      // inside an earlier item (e.g. choices[].id) can never hijack a later sibling's node ID.
      const registeredIndices = new Set<number>();
      const containerIndices = new Set<number>();
      let arrayHasDialogueNodes = false;

      val.forEach((item, idx) => {
        if (!isPlainObject(item)) return;
        // Structural wrappers (chapters/scenes/quests/conversations at any depth, even with
        // metadata like `id`, `title`, `next`, or `text`) are containers, not leaf dialogue nodes.
        if (isStructuralContainer(item)) {
          containerIndices.add(idx);
          return;
        }
        if (looksLikeDialogueNode(item)) {
          arrayHasDialogueNodes = true;
        }
      });

      val.forEach((item, idx) => {
        if (!isPlainObject(item) || containerIndices.has(idx)) return;
        // Only register array items that look like dialogue nodes (or code-bearing siblings
        // inside a dialogue array), never unrelated character/item catalogs that merely have `id`.
        if (!looksLikeDialogueNode(item) && !(arrayHasDialogueNodes && hasOwnCodeField(item))) {
          return;
        }
        const childPath = formatSegmentPath(path, idx, true);
        const childSegs = [...segments, idx];
        for (const [k, v] of Object.entries(item)) {
          if (NODE_ID_FIELDS.has(k.toLowerCase())) {
            const idStr = toDialogueIdString(v);
            if (idStr) {
              registerNode(idStr, childPath, childSegs, item);
              registeredIndices.add(idx);
            }
            if (idStr || typeof v === "string" || typeof v === "number") break;
          }
        }
      });

      val.forEach((item, idx) => {
        const childPath = formatSegmentPath(path, idx, true);
        const childSegs = [...segments, idx];
        const isDialogueItem =
          !containerIndices.has(idx) &&
          (registeredIndices.has(idx) || (isPlainObject(item) && looksLikeDialogueNode(item)));
        collectNodes(item, childPath, childSegs, isDialogueItem, depth + 1);
      });
      return;
    }

    if (isPlainObject(val)) {
      const entries = Object.entries(val);
      // Detect dictionary map of dialogue nodes: { "start": { speaker: ..., next: ... }, ... }
      const childObjects = entries.filter(([, child]) => isPlainObject(child));
      const nonContainerChildren = childObjects.filter(
        ([, child]) => !isStructuralContainer(child as Record<string, unknown>),
      );
      const dialogueLikeChildren = nonContainerChildren.filter(([, child]) =>
        looksLikeDialogueNode(child as Record<string, unknown>),
      );
      const isNodeDict =
        dialogueLikeChildren.length >= 2 &&
        dialogueLikeChildren.length >= Math.ceil(nonContainerChildren.length * 0.5);
      const registeredDictKeys = new Set<string>();
      if (isNodeDict) {
        for (const [k, child] of dialogueLikeChildren) {
          const childPath = formatSegmentPath(path, k, false);
          registerNode(k, childPath, [...segments, k], child as Record<string, unknown>);
          registeredDictKeys.add(k);
        }
      }

      for (const [k, child] of entries) {
        const lower = k.toLowerCase();
        if (
          lower === "start_node" ||
          lower === "startnode" ||
          lower === "entry_node" ||
          lower === "entrynode" ||
          lower === "entry"
        ) {
          const idStr = toDialogueIdString(child);
          if (idStr) {
            explicitStartCandidates.push({
              id: idStr,
              depth: segments.length,
              priority: lower === "entry" ? 1 : 0,
            });
          }
        }
        const childPath = formatSegmentPath(path, k, false);
        const childIsDialogue = registeredDictKeys.has(k);
        collectNodes(child, childPath, [...segments, k], childIsDialogue, depth + 1);
      }
    }
  };

  collectNodes(root, "$", []);

  // Pass 2: Collect cross-references & dead links (only meaningful when >= 2 nodes exist)
  if (nodesById.size >= 2) {
    const collectRefs = (
      val: unknown,
      path: string,
      segments: (string | number)[],
      parentNodeId?: string,
      depth = 0,
    ) => {
      if (depth >= MAX_DIALOGUE_WALK_DEPTH) return;
      const currentNodeId = pathToNodeId.get(path) ?? parentNodeId;

      if (Array.isArray(val)) {
        val.forEach((item, idx) => {
          const childPath = formatSegmentPath(path, idx, true);
          collectRefs(item, childPath, [...segments, idx], currentNodeId, depth + 1);
        });
        return;
      }

      if (isPlainObject(val)) {
        for (const [k, child] of Object.entries(val)) {
          const childPath = formatSegmentPath(path, k, false);
          const childSegments = [...segments, k];
          const lowerKey = k.toLowerCase();

          // Never treat any object's own id declaration field (node or choice) as an outgoing jump reference
          if (NODE_ID_FIELDS.has(lowerKey)) {
            continue;
          }

          if (typeof child === "string" || typeof child === "number") {
            const targetId = toDialogueIdString(child);
            if (!targetId) continue;

            const isExplicitRefKey = EXPLICIT_REF_KEY_RE.test(lowerKey);
            if (nodesById.has(targetId) && (isExplicitRefKey || targetId !== currentNodeId)) {
              // Avoid false positives for short generic numbers (e.g. level: 1 matching node "1") unless key is explicit
              if (
                isExplicitRefKey ||
                (typeof child === "string" && !isRawBigIntSentinel(child) && targetId.length >= 2)
              ) {
                const info: DialogueRefInfo = {
                  fromPath: childPath,
                  fromPathSegments: childSegments,
                  targetId,
                  valid: true,
                };
                refsByFieldPath.set(childPath, info);
                referencedIds.add(targetId);
              }
            } else if (
              isExplicitRefKey &&
              (currentNodeId !== undefined || START_REF_KEYS.has(lowerKey)) &&
              !END_SENTINELS.has(targetId.toLowerCase())
            ) {
              const info: DialogueRefInfo = {
                fromPath: childPath,
                fromPathSegments: childSegments,
                targetId,
                valid: false,
              };
              refsByFieldPath.set(childPath, info);
              deadLinks.push(info);
            }
          } else if (Array.isArray(child) && EXPLICIT_REF_KEY_RE.test(lowerKey)) {
            // Array of target IDs (e.g. next_ids: ["node_a", "node_b"]) or nested branch objects
            child.forEach((item, idx) => {
              const itemPath = formatSegmentPath(childPath, idx, true);
              const itemSegments = [...childSegments, idx];
              const targetId = toDialogueIdString(item);
              if (targetId) {
                if (nodesById.has(targetId)) {
                  const info: DialogueRefInfo = {
                    fromPath: itemPath,
                    fromPathSegments: itemSegments,
                    targetId,
                    valid: true,
                  };
                  refsByFieldPath.set(itemPath, info);
                  referencedIds.add(targetId);
                } else if (
                  (currentNodeId !== undefined || START_REF_KEYS.has(lowerKey)) &&
                  !END_SENTINELS.has(targetId.toLowerCase())
                ) {
                  const info: DialogueRefInfo = {
                    fromPath: itemPath,
                    fromPathSegments: itemSegments,
                    targetId,
                    valid: false,
                  };
                  refsByFieldPath.set(itemPath, info);
                  deadLinks.push(info);
                }
              } else if (item && typeof item === "object") {
                collectRefs(item, itemPath, itemSegments, currentNodeId, depth + 1);
              }
            });
          } else {
            collectRefs(child, childPath, childSegments, currentNodeId, depth + 1);
          }
        }
      }
    };

    collectRefs(root, "$", [], undefined);
  }

  // Identify start node and orphan nodes
  const allNodeIds = [...nodesById.keys()];
  const bestExplicitStart = explicitStartCandidates
    .filter((c) => nodesById.has(c.id))
    .sort((a, b) => a.depth - b.depth || a.priority - b.priority)[0];
  let startNodeId = bestExplicitStart?.id;
  if (!startNodeId) {
    startNodeId = allNodeIds.find((id) => ROOT_ENTRY_NAMES.has(id.toLowerCase())) ?? allNodeIds[0];
  }

  const orphanNodeIds = new Set<string>();
  if (nodesById.size >= 2 && referencedIds.size > 0) {
    for (const id of allNodeIds) {
      if (id === startNodeId) continue;
      if (ROOT_ENTRY_NAMES.has(id.toLowerCase())) continue;
      if (!referencedIds.has(id)) {
        orphanNodeIds.add(id);
      }
    }
  }

  return {
    nodesById,
    pathToNodeId,
    refsByFieldPath,
    deadLinks,
    orphanNodeIds,
    startNodeId,
  };
}

/* ============================================================================
   6. Dialogue Playthrough Extractor
   ============================================================================ */

export interface PlaythroughChoice {
  labelRaw: string;
  labelResolved: string;
  nextId?: string;
  endsDialogue?: boolean;
}

export interface PlaythroughStep {
  nodeId: string;
  path: string;
  speaker?: string;
  lines: { codeOrRaw: string; text: string; missing: boolean }[];
  choices: PlaythroughChoice[];
  nextId?: string;
}

function resolveLocalizedText(
  raw: string,
  locIndex: LocalizationIndex | null,
  activeLang: string,
): { text: string; missing: boolean } {
  if (!locIndex) return { text: raw, missing: false };
  const entry = locIndex.entries.get(raw);
  if (!entry) return { text: raw, missing: false };
  const rawTrans = Object.prototype.hasOwnProperty.call(entry.translations, activeLang)
    ? entry.translations[activeLang]
    : "";
  const translated = typeof rawTrans === "string" ? rawTrans : "";
  if (!translated.trim()) {
    return { text: raw, missing: true };
  }
  return { text: translated, missing: false };
}

function getOwnPropCaseInsensitive(
  obj: Record<string, unknown>,
  lowerCandidates: readonly string[],
): unknown {
  const lowerMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(obj)) {
    const lk = k.toLowerCase();
    if (!lowerMap.has(lk)) lowerMap.set(lk, v);
  }
  for (const cand of lowerCandidates) {
    const lk = cand.toLowerCase();
    if (lowerMap.has(lk)) return lowerMap.get(lk);
  }
  return undefined;
}

const PLAYTHROUGH_REF_KEYS = [
  "next",
  "next_id",
  "nextid",
  "next_node",
  "nextnode",
  "target",
  "target_id",
  "targetid",
  "target_node",
  "goto",
  "jump",
  "jump_to",
  "jumpto",
  "branch_id",
  "branchid",
  "to_node",
  "to_id",
  "toid",
  "link",
  "link_id",
];

export function extractPlaythroughStep(
  target: DialogueNodeTarget,
  locIndex: LocalizationIndex | null,
  activeLang: string,
): PlaythroughStep {
  const obj = target.value;

  // Speaker (case-insensitive)
  let speaker: string | undefined;
  for (const key of ["speaker", "character", "actor", "npc", "name"]) {
    const val = getOwnPropCaseInsensitive(obj, [key]);
    if (typeof val === "string" && !isRawBigIntSentinel(val) && val.trim()) {
      speaker = resolveLocalizedText(val.trim(), locIndex, activeLang).text;
      break;
    }
  }

  // Dialogue text lines (case-insensitive)
  const lines: { codeOrRaw: string; text: string; missing: boolean }[] = [];
  const lowerEntries = new Map<string, unknown>();
  for (const [k, v] of Object.entries(obj)) {
    const lk = k.toLowerCase();
    if (!lowerEntries.has(lk)) lowerEntries.set(lk, v);
  }
  const extractInlineLocalizedString = (val: unknown): string | null => {
    if (typeof val === "string" && !isRawBigIntSentinel(val) && val.trim()) {
      return val.trim();
    }
    if (isPlainObject(val)) {
      const langVal = activeLang ? getOwnPropCaseInsensitive(val, [activeLang]) : undefined;
      if (typeof langVal === "string" && !isRawBigIntSentinel(langVal) && langVal.trim()) {
        return langVal.trim();
      }
      for (const candidate of Object.values(val)) {
        if (typeof candidate === "string" && !isRawBigIntSentinel(candidate) && candidate.trim()) {
          return candidate.trim();
        }
      }
    }
    return null;
  };

  for (const key of ["text_code", "text_key", "code", "text", "line", "lines", "message", "content", "dialogue"]) {
    const val = lowerEntries.get(key);
    const singleStr = extractInlineLocalizedString(val);
    if (singleStr) {
      const resolved = resolveLocalizedText(singleStr, locIndex, activeLang);
      lines.push({ codeOrRaw: singleStr, text: resolved.text, missing: resolved.missing });
    } else if (Array.isArray(val)) {
      for (const item of val) {
        const itemStr = extractInlineLocalizedString(item);
        if (itemStr) {
          const resolved = resolveLocalizedText(itemStr, locIndex, activeLang);
          lines.push({ codeOrRaw: itemStr, text: resolved.text, missing: resolved.missing });
        }
      }
    }
  }

  // Choices / Options (case-insensitive, matching buildDialogueNodeGraph CHOICE_OPTION_KEYS)
  const choices: PlaythroughChoice[] = [];
  for (const key of ["choices", "options", "branches", "branch", "answers", "responses", "replies"]) {
    const rawOptions = lowerEntries.get(key);
    const items = Array.isArray(rawOptions)
      ? rawOptions
      : isPlainObject(rawOptions)
        ? Object.values(rawOptions)
        : null;
    if (!items) continue;
    for (const item of items) {
      if (!isPlainObject(item)) continue;
      let rawLabel = "";
      for (const lk of ["text_code", "text_key", "code", "text", "label", "title"]) {
        const lv = getOwnPropCaseInsensitive(item, [lk]);
        const extracted = extractInlineLocalizedString(lv);
        if (extracted) {
          rawLabel = extracted;
          break;
        }
      }
      let nextId: string | undefined;
      let endsDialogue = false;
      for (const nk of PLAYTHROUGH_REF_KEYS) {
        const str = toDialogueIdString(getOwnPropCaseInsensitive(item, [nk]));
        if (str) {
          if (END_SENTINELS.has(str.toLowerCase())) {
            endsDialogue = true;
          } else {
            nextId = str;
          }
          break;
        }
      }
      if (rawLabel || nextId || endsDialogue) {
        const resolved = rawLabel
          ? resolveLocalizedText(rawLabel, locIndex, activeLang).text
          : nextId ?? (endsDialogue ? "END" : "");
        choices.push({
          labelRaw: rawLabel,
          labelResolved: resolved,
          nextId,
          ...(endsDialogue ? { endsDialogue: true } : {}),
        });
      }
    }
  }

  // Linear next node (case-insensitive, aligned with buildDialogueNodeGraph)
  let nextId: string | undefined;
  for (const nk of PLAYTHROUGH_REF_KEYS) {
    const str = toDialogueIdString(lowerEntries.get(nk));
    if (str) {
      if (!END_SENTINELS.has(str.toLowerCase())) {
        nextId = str;
      }
      break;
    }
  }

  return {
    nodeId: target.id,
    path: target.path,
    speaker,
    lines,
    choices,
    nextId,
  };
}

/* ============================================================================
   6. Reverse Reference Scanner (CSV Localization Keys <- Dialogue JSON Files)
   ============================================================================ */

export interface DialogueReverseRef {
  filePath: string;
  fileName: string;
  nodeId?: string;
  field: string;
}

const DIALOGUE_TEXT_KEY_FIELDS = new Set([
  "text_code",
  "text_key",
  "text_id",
  "line_code",
  "line_key",
  "dialogue_code",
  "dialogue_key",
  "dialog_code",
  "code",
  "key",
  "label_key",
  "title_key",
  "prompt_key",
  "speaker_key",
  "text",
  "label",
  "title",
]);

export function listWorkspaceJsonFiles(tree: FileNode[]): FileNode[] {
  const out: FileNode[] = [];
  const walk = (nodes: FileNode[]) => {
    for (const node of nodes) {
      if (node.is_dir) {
        if (node.children) walk(node.children);
      } else {
        const lower = node.name.toLowerCase();
        if (
          node.extension === "json" ||
          lower.endsWith(".json") ||
          lower.endsWith(".jsonc") ||
          lower.endsWith(".jsonl") ||
          lower.endsWith(".ndjson")
        ) {
          out.push(node);
        }
      }
    }
  };
  walk(tree);
  return out;
}

export function scanDialogueReverseReferences(
  csvKeys: Iterable<string>,
  jsonDocs: { path: string; name: string; content: string }[],
): Map<string, DialogueReverseRef[]> {
  const keySet = new Set<string>();
  for (const k of csvKeys) {
    const trimmed = k.trim();
    if (trimmed) keySet.add(trimmed);
  }
  const refs = new Map<string, DialogueReverseRef[]>();
  if (keySet.size === 0) return refs;

  const pushRef = (code: string, item: DialogueReverseRef) => {
    const list = refs.get(code);
    if (list) {
      if (
        !list.some(
          (existing) =>
            existing.filePath === item.filePath &&
            existing.nodeId === item.nodeId &&
            existing.field === item.field,
        )
      ) {
        list.push(item);
      }
    } else {
      refs.set(code, [item]);
    }
  };

  for (const doc of jsonDocs) {
    const res = parseJsonFlexible(doc.content, doc.path);
    if (!res.ok) continue;
    const parsed = res.data;

    const MAX_SCAN_DEPTH = 128;

    const walk = (node: unknown, nearestNodeId?: string, parentField = "", depth = 0) => {
      if (depth >= MAX_SCAN_DEPTH) return;
      if (typeof node === "string") {
        const trimmed = node.trim();
        if (trimmed && keySet.has(trimmed)) {
          pushRef(trimmed, {
            filePath: doc.path,
            fileName: doc.name,
            nodeId: nearestNodeId,
            field: parentField || "value",
          });
        }
        return;
      }
      if (Array.isArray(node)) {
        for (const item of node) {
          walk(item, nearestNodeId, parentField, depth + 1);
        }
        return;
      }
      if (node && typeof node === "object") {
        const record = node as Record<string, unknown>;
        let currentNodeId = nearestNodeId;
        for (const idField of ["id", "node_id", "nodeId", "name"]) {
          const candidateId = toDialogueIdString(record[idField]);
          if (candidateId) {
            currentNodeId = candidateId;
            break;
          }
        }
        for (const [k, val] of Object.entries(record)) {
          if (typeof val === "string") {
            const trimmed = val.trim();
            if (trimmed && keySet.has(trimmed)) {
              const lowerK = k.toLowerCase();
              if (DIALOGUE_TEXT_KEY_FIELDS.has(lowerK) || lowerK.endsWith("_key") || lowerK.endsWith("_code") || lowerK.endsWith("_id") || /^[A-Z][A-Z0-9_.-]{2,}$/.test(trimmed)) {
                pushRef(trimmed, {
                  filePath: doc.path,
                  fileName: doc.name,
                  nodeId: currentNodeId,
                  field: k,
                });
              }
            }
          } else if (val && typeof val === "object") {
            walk(val, currentNodeId, k, depth + 1);
          }
        }
      }
    };

    walk(parsed);
  }

  return refs;
}
