export type FileKind = "md" | "json" | "text" | "csv";
export type FileEncoding =
  | "utf-8"
  | "utf-8-bom"
  | "gb18030"
  | "utf-16le"
  | "utf-16be"
  | "shift-jis"
  | "euc-kr";
export type EntryKind = FileKind | "folder";
export type ViewMode = "text" | "split" | "preview";
export type ComparePair = [string, string];
export type JsonViewMode = "code" | "tree" | "table";
export type CsvViewMode = "table" | "text";
export type TextViewMode = "edit" | "analyze";
export type Locale = "zh-CN" | "en-US" | "ja-JP" | "ko-KR";
export type ThemePreference = "light" | "paper" | "dark" | "system";
export type ResolvedTheme = "light" | "paper" | "dark";
export type PageWidth = "default" | "wide" | "full";
export type JsonTransform =
  | "format"
  | "minify"
  | "escape"
  | "unescape"
  | "validate"
  | "sortKeys"
  | "smartUnescape"
  | "minifyEscape"
  | "repair";
export type SaveState = "idle" | "saving" | "saved";
export type UpdateStatus =
  | "idle"
  | "checking"
  | "available"
  | "current"
  | "installing"
  | "error";

export interface FileNode {
  name: string;
  path: string;
  is_dir: boolean;
  extension?: FileKind;
  children?: FileNode[];
}

export interface StartupFile {
  path: string;
  workspace: string;
}

export interface DropTarget {
  workspace: string;
  file?: string | null;
}

export interface WorkspaceChangeEvent {
  root: string;
  paths: string[];
}

export type ExternalChangeState =
  | { kind: "modified"; diskContent: string; diskEncoding?: FileEncoding; xlsxSignature?: string }
  | { kind: "deleted" };

export interface XlsxWorkbookSheet {
  name: string;
  csv: string;
  /** Optional 0-based matrix `"row:col"` -> raw Excel formula string (without leading `=`) */
  formulas?: Record<string, string>;
}

export interface XlsxWorkbookState {
  sheets: XlsxWorkbookSheet[];
  activeSheet: string;
}

export interface OpenTab {
  node: FileNode;
  content: string;
  savedContent: string;
  encoding?: FileEncoding;
  savedEncoding?: FileEncoding;
  byteSize?: number;
  fastModeOverride?: boolean;
  xlsxWorkbook?: XlsxWorkbookState;
  savedXlsxWorkbook?: XlsxWorkbookState;
  xlsxLossyWarning?: boolean;
  xlsxLossyConfirmed?: boolean;
  viewMode: ViewMode;
  jsonViewMode: JsonViewMode;
  csvViewMode: CsvViewMode;
  textViewMode?: TextViewMode;
  csvHasHeader: boolean;
  csvDelimiterOverride?: string;
  pinned?: boolean;
  externalChange?: ExternalChangeState;
  dismissedExternalChange?: ExternalChangeState;
  missingOnDisk?: boolean;
}

export interface SearchOptions {
  caseSensitive: boolean;
  regex: boolean;
  wholeWord?: boolean;
}

export interface SearchMatch {
  path: string;
  line: number;
  text: string;
}

export interface SearchFocus {
  path: string;
  line: number;
  query: string;
  caseSensitive?: boolean;
  regex?: boolean;
}

export type CsvGridRow = Record<string, string> & { __rowId: string };

export interface CsvTable {
  keys: string[];
  headers: string[];
  rawHeaders?: string[];
  rows: CsvGridRow[];
  delimiter: string;
}

export interface ShortcutSettings {
  find: string;
  projectFind: string;
}

export interface AppearanceSettings {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  theme: ThemePreference;
  pageWidth: PageWidth;
}

export interface TextTypeSettings {
  markdownView: ViewMode;
  markdownSyncScroll: boolean;
  autoSave: boolean;
  autoSaveDelayMs: number;
  allowRemoteSchema?: boolean;
  editorWordWrap?: boolean;
  editorShowWhitespace?: boolean;
  editorTabSize?: 2 | 4;
  markdownImageDir?: string;
  markdownCompressImages?: boolean;
}

export interface GeneralSettings {
  autoCheckUpdates: boolean;
  restoreSession: boolean;
}

export interface WorkspaceSessionSnapshot {
  root: string;
  tabPaths: string[];
  activeTabPath?: string;
  pinnedPaths?: string[];
}
