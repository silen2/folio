import Papa from "papaparse";
import type { FileNode } from "../types/workspace";
import { normalizePathKey } from "./paths";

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
      } else if (node.extension === "csv" || node.name.toLowerCase().endsWith(".csv")) {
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
  const langColumns = columnOrder.filter((col) => col !== keyColumn);

  for (const { file, headers, dataRows } of parsedFiles) {
    let keyIdx = headers.indexOf(keyColumn);
    if (keyIdx < 0) {
      // Fallback: match case-insensitively or default to column 0
      keyIdx = headers.findIndex((h) => h.toLowerCase() === keyColumn.toLowerCase());
      if (keyIdx < 0) keyIdx = 0;
    }

    dataRows.forEach((row, rowIndex) => {
      const code = (row[keyIdx] ?? "").trim();
      if (!code) return;
      totalRows += 1;

      const translations: Record<string, string> = {};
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
    langColumns,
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
  const parsed = Papa.parse<string[]>(csvContent, { skipEmptyLines: false });
  const delimiter = parsed.meta.delimiter || ",";
  const rows = parsed.data.map((row) => row.map((cell) => cell ?? ""));
  while (rows.length > 0 && rows.at(-1)?.every((c) => !c.trim())) {
    rows.pop();
  }

  if (rows.length === 0) {
    const headers = [options.keyColumn, ...Object.keys(options.updates)];
    const newRow = headers.map((h) =>
      h === options.keyColumn ? options.code : options.updates[h] ?? "",
    );
    return {
      content: Papa.unparse([headers, newRow], { delimiter }),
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

  // Ensure any updated language columns exist in header row
  for (const lang of Object.keys(options.updates)) {
    if (!headers.includes(lang)) {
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
    if (colIdx >= 0) {
      row[colIdx] = value;
    }
  }

  // Keep consistent width for output rows
  const normalizedRows = rows.map((r) => {
    const copy = r.slice();
    while (copy.length < headers.length) copy.push("");
    return copy;
  });

  return {
    content: Papa.unparse(normalizedRows, { delimiter }),
    created,
    rowIndex: targetRowIdx - 1,
  };
}

/* ============================================================================
   3. Godot RichTextLabel BBCode Parser & Tag Validator
   ============================================================================ */

export type BbcodeNode =
  | { type: "text"; text: string }
  | { type: "var"; raw: string }
  | { type: "linebreak" }
  | { type: "tag"; tag: string; arg?: string; attrs?: string; children: BbcodeNode[] };

const SUPPORTED_BBCODE_TAGS = new Set([
  "b",
  "i",
  "u",
  "s",
  "code",
  "color",
  "bgcolor",
  "fgcolor",
  "font_size",
  "center",
  "right",
  "left",
  "fill",
  "shake",
  "wave",
  "tornado",
  "pulse",
  "fade",
  "rainbow",
  "url",
  "hint",
]);

export const BBCODE_EFFECT_TAGS = new Set([
  "shake",
  "wave",
  "tornado",
  "pulse",
  "fade",
  "rainbow",
]);

const SAFE_CSS_COLOR_RE = /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,24})$/;

export function sanitizeBbcodeColor(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().replace(/^["']|["']$/g, "");
  return SAFE_CSS_COLOR_RE.test(cleaned) ? cleaned : undefined;
}

function tokenizeInlineText(text: string): BbcodeNode[] {
  const out: BbcodeNode[] = [];
  // Matches literal \n, actual newline, {var_name}, or %s / %d / %.2f
  const tokenRe = /(\\n|\r?\n|\{[A-Za-z0-9_.-]+\}|%(?:\.\d+)?[sdfx])/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIdx) {
      out.push({ type: "text", text: text.slice(lastIdx, match.index) });
    }
    const raw = match[0];
    if (raw === "\\n" || raw === "\n" || raw === "\r\n") {
      out.push({ type: "linebreak" });
    } else {
      out.push({ type: "var", raw });
    }
    lastIdx = match.index + raw.length;
  }

  if (lastIdx < text.length) {
    out.push({ type: "text", text: text.slice(lastIdx) });
  }
  return out;
}

export interface BbcodeParseResult {
  nodes: BbcodeNode[];
  errors: string[];
  hasBbcode: boolean;
}

export function parseGodotBbcode(input: string): BbcodeParseResult {
  const root: BbcodeNode[] = [];
  const stack: { tag: string; node: Extract<BbcodeNode, { type: "tag" }> }[] = [];
  const errors: string[] = [];
  let hasBbcode = false;

  const pushText = (chunk: string) => {
    if (!chunk) return;
    const target = stack.length > 0 ? stack[stack.length - 1].node.children : root;
    target.push(...tokenizeInlineText(chunk));
  };

  const tagRe = /\[(\/?)([a-zA-Z_][a-zA-Z0-9_]*)(?:=([^\]]+)|(\s+[^\]]+))?\]/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tagRe.exec(input)) !== null) {
    const [full, slash, rawName, eqArg, spaceAttrs] = match;
    const tag = rawName.toLowerCase();

    if (tag === "lb" && !slash) {
      pushText(input.slice(lastIdx, match.index));
      pushText("[");
      lastIdx = match.index + full.length;
      hasBbcode = true;
      continue;
    }
    if (tag === "rb" && !slash) {
      pushText(input.slice(lastIdx, match.index));
      pushText("]");
      lastIdx = match.index + full.length;
      hasBbcode = true;
      continue;
    }

    if (!SUPPORTED_BBCODE_TAGS.has(tag)) {
      continue;
    }

    hasBbcode = true;
    pushText(input.slice(lastIdx, match.index));
    lastIdx = match.index + full.length;

    if (!slash) {
      const tagNode: Extract<BbcodeNode, { type: "tag" }> = {
        type: "tag",
        tag,
        arg: eqArg?.trim(),
        attrs: spaceAttrs?.trim(),
        children: [],
      };
      const target = stack.length > 0 ? stack[stack.length - 1].node.children : root;
      target.push(tagNode);
      stack.push({ tag, node: tagNode });
    } else {
      // Find matching open tag in stack
      let foundIdx = -1;
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        if (stack[i].tag === tag) {
          foundIdx = i;
          break;
        }
      }
      if (foundIdx < 0) {
        errors.push(`Unmatched closing tag [/${tag}]`);
      } else {
        // Any tags opened inside and never closed before this closing tag
        for (let i = stack.length - 1; i > foundIdx; i -= 1) {
          errors.push(`Unclosed tag [${stack[i].tag}] before [/${tag}]`);
        }
        stack.length = foundIdx;
      }
    }
  }

  if (lastIdx < input.length) {
    pushText(input.slice(lastIdx));
  }

  for (let i = stack.length - 1; i >= 0; i -= 1) {
    errors.push(`Unclosed tag [${stack[i].tag}]`);
  }

  return { nodes: root, errors, hasBbcode };
}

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
  /^(next|next_id|nextid|next_node|nextnode|target|target_id|targetid|target_node|goto|jump|jump_to|jumpto|branch|branch_id|branchid|to_node|to_id|toid|start_node|startnode|entry_node|entrynode|fallback|fallback_id|on_true|on_false|true_id|false_id|true_next|false_next|success_id|fail_id|link|link_id)$/i;

const END_SENTINELS = new Set(["end", "exit", "none", "null", "finish", "stop", "close", "-1"]);

const ROOT_ENTRY_NAMES = new Set(["start", "root", "entry", "init", "begin", "intro", "0", "main"]);

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return val !== null && typeof val === "object" && !Array.isArray(val);
}

function formatSegmentPath(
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

function looksLikeDialogueNode(obj: Record<string, unknown>): boolean {
  const keys = Object.keys(obj).map((k) => k.toLowerCase());
  return keys.some(
    (k) =>
      k === "next" ||
      k === "next_id" ||
      k === "nextid" ||
      k === "speaker" ||
      k === "text" ||
      k === "text_code" ||
      k === "code" ||
      k === "choices" ||
      k === "options" ||
      k === "branches" ||
      k === "lines" ||
      k === "dialogue" ||
      k === "goto" ||
      k === "target_id" ||
      k === "target",
  );
}

export function buildDialogueNodeGraph(root: unknown): DialogueGraphAnalysis {
  const nodesById = new Map<string, DialogueNodeTarget>();
  const pathToNodeId = new Map<string, string>();
  const refsByFieldPath = new Map<string, DialogueRefInfo>();
  const deadLinks: DialogueRefInfo[] = [];
  const referencedIds = new Set<string>();
  let explicitStartId: string | undefined;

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

  const collectNodes = (
    val: unknown,
    path: string,
    segments: (string | number)[],
  ) => {
    if (Array.isArray(val)) {
      val.forEach((item, idx) => {
        const childPath = formatSegmentPath(path, idx, true);
        const childSegs = [...segments, idx];
        if (isPlainObject(item)) {
          for (const [k, v] of Object.entries(item)) {
            if (NODE_ID_FIELDS.has(k.toLowerCase()) && (typeof v === "string" || typeof v === "number")) {
              const idStr = String(v).trim();
              if (idStr) registerNode(idStr, childPath, childSegs, item);
              break;
            }
          }
        }
        collectNodes(item, childPath, childSegs);
      });
      return;
    }

    if (isPlainObject(val)) {
      const entries = Object.entries(val);
      // Detect dictionary map of dialogue nodes: { "start": { speaker: ..., next: ... }, ... }
      const childObjects = entries.filter(([, child]) => isPlainObject(child));
      const dialogueLikeChildren = childObjects.filter(([, child]) =>
        looksLikeDialogueNode(child as Record<string, unknown>),
      );
      if (childObjects.length >= 2 && dialogueLikeChildren.length >= Math.ceil(childObjects.length * 0.5)) {
        for (const [k, child] of childObjects) {
          const childPath = formatSegmentPath(path, k, false);
          registerNode(k, childPath, [...segments, k], child as Record<string, unknown>);
        }
      }

      for (const [k, child] of entries) {
        const lower = k.toLowerCase();
        if (
          (lower === "start_node" || lower === "startnode" || lower === "entry_node" || lower === "entry") &&
          (typeof child === "string" || typeof child === "number")
        ) {
          explicitStartId = String(child).trim();
        }
        const childPath = formatSegmentPath(path, k, false);
        collectNodes(child, childPath, [...segments, k]);
      }
    }
  };

  collectNodes(root, "$", []);

  // Pass 2: Collect cross-references & dead links (only meaningful when >= 2 nodes exist)
  if (nodesById.size >= 2) {
    const collectRefs = (
      val: unknown,
      path: string,
      parentNodeId?: string,
    ) => {
      const currentNodeId = pathToNodeId.get(path) ?? parentNodeId;

      if (Array.isArray(val)) {
        val.forEach((item, idx) => {
          const childPath = formatSegmentPath(path, idx, true);
          collectRefs(item, childPath, currentNodeId);
        });
        return;
      }

      if (isPlainObject(val)) {
        for (const [k, child] of Object.entries(val)) {
          const childPath = formatSegmentPath(path, k, false);
          const lowerKey = k.toLowerCase();

          // Never treat a node's own id declaration field as an outgoing reference
          if (NODE_ID_FIELDS.has(lowerKey) && pathToNodeId.has(path)) {
            continue;
          }

          if (typeof child === "string" || typeof child === "number") {
            const targetId = String(child).trim();
            if (!targetId) continue;

            const isExplicitRefKey = EXPLICIT_REF_KEY_RE.test(lowerKey);
            if (nodesById.has(targetId) && (isExplicitRefKey || targetId !== currentNodeId)) {
              // Avoid false positives for short generic numbers (e.g. level: 1 matching node "1") unless key is explicit
              if (isExplicitRefKey || (typeof child === "string" && targetId.length >= 2)) {
                const info: DialogueRefInfo = { fromPath: childPath, targetId, valid: true };
                refsByFieldPath.set(childPath, info);
                referencedIds.add(targetId);
              }
            } else if (isExplicitRefKey && !END_SENTINELS.has(targetId.toLowerCase())) {
              const info: DialogueRefInfo = { fromPath: childPath, targetId, valid: false };
              refsByFieldPath.set(childPath, info);
              deadLinks.push(info);
            }
          } else if (Array.isArray(child) && EXPLICIT_REF_KEY_RE.test(lowerKey)) {
            // Array of target IDs, e.g. next_ids: ["node_a", "node_b"]
            child.forEach((item, idx) => {
              if (typeof item === "string" || typeof item === "number") {
                const targetId = String(item).trim();
                if (!targetId) return;
                const itemPath = formatSegmentPath(childPath, idx, true);
                if (nodesById.has(targetId)) {
                  const info: DialogueRefInfo = { fromPath: itemPath, targetId, valid: true };
                  refsByFieldPath.set(itemPath, info);
                  referencedIds.add(targetId);
                } else if (!END_SENTINELS.has(targetId.toLowerCase())) {
                  const info: DialogueRefInfo = { fromPath: itemPath, targetId, valid: false };
                  refsByFieldPath.set(itemPath, info);
                  deadLinks.push(info);
                }
              }
            });
          } else {
            collectRefs(child, childPath, currentNodeId);
          }
        }
      }
    };

    collectRefs(root, "$", undefined);
  }

  // Identify start node and orphan nodes
  const allNodeIds = [...nodesById.keys()];
  let startNodeId = explicitStartId && nodesById.has(explicitStartId) ? explicitStartId : undefined;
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
  const translated = entry.translations[activeLang] ?? "";
  if (!translated.trim()) {
    return { text: raw, missing: true };
  }
  return { text: translated, missing: false };
}

export function extractPlaythroughStep(
  target: DialogueNodeTarget,
  locIndex: LocalizationIndex | null,
  activeLang: string,
): PlaythroughStep {
  const obj = target.value;

  // Speaker
  let speaker: string | undefined;
  for (const key of ["speaker", "character", "actor", "npc", "name"]) {
    const val = obj[key];
    if (typeof val === "string" && val.trim()) {
      speaker = resolveLocalizedText(val.trim(), locIndex, activeLang).text;
      break;
    }
  }

  // Dialogue text lines
  const lines: { codeOrRaw: string; text: string; missing: boolean }[] = [];
  for (const key of ["text_code", "text_key", "code", "text", "line", "message", "content"]) {
    const val = obj[key];
    if (typeof val === "string" && val.trim()) {
      const resolved = resolveLocalizedText(val.trim(), locIndex, activeLang);
      lines.push({ codeOrRaw: val.trim(), text: resolved.text, missing: resolved.missing });
    } else if (Array.isArray(val)) {
      for (const item of val) {
        if (typeof item === "string" && item.trim()) {
          const resolved = resolveLocalizedText(item.trim(), locIndex, activeLang);
          lines.push({ codeOrRaw: item.trim(), text: resolved.text, missing: resolved.missing });
        }
      }
    }
  }

  // Choices / Options
  const choices: PlaythroughChoice[] = [];
  for (const key of ["choices", "options", "branches", "answers", "responses"]) {
    const arr = obj[key];
    if (!Array.isArray(arr)) continue;
    for (const item of arr) {
      if (!isPlainObject(item)) continue;
      let rawLabel = "";
      for (const lk of ["text_code", "text_key", "code", "text", "label", "title"]) {
        if (typeof item[lk] === "string" && (item[lk] as string).trim()) {
          rawLabel = (item[lk] as string).trim();
          break;
        }
      }
      let nextId: string | undefined;
      for (const nk of ["next", "next_id", "nextId", "target", "target_id", "targetId", "goto", "jump_to"]) {
        const nv = item[nk];
        if ((typeof nv === "string" || typeof nv === "number") && String(nv).trim()) {
          nextId = String(nv).trim();
          break;
        }
      }
      if (rawLabel || nextId) {
        const resolved = rawLabel
          ? resolveLocalizedText(rawLabel, locIndex, activeLang).text
          : nextId ?? "";
        choices.push({ labelRaw: rawLabel, labelResolved: resolved, nextId });
      }
    }
  }

  // Linear next node
  let nextId: string | undefined;
  for (const nk of ["next", "next_id", "nextId", "target", "target_id", "targetId", "goto", "jump_to"]) {
    const nv = obj[nk];
    if ((typeof nv === "string" || typeof nv === "number") && String(nv).trim()) {
      const str = String(nv).trim();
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
