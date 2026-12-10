export type FileKind = "md" | "json" | "text" | "csv";
export type EntryKind = FileKind | "folder";
export type ViewMode = "text" | "split" | "preview";
export type ComparePair = [string, string];
export type JsonViewMode = "code" | "tree" | "table";
export type CsvViewMode = "table" | "text";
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
  | { kind: "modified"; diskContent: string }
  | { kind: "deleted" };

export interface OpenTab {
  node: FileNode;
  content: string;
  savedContent: string;
  viewMode: ViewMode;
  jsonViewMode: JsonViewMode;
  csvViewMode: CsvViewMode;
  csvHasHeader: boolean;
  pinned?: boolean;
  externalChange?: ExternalChangeState;
}

export interface SearchOptions {
  caseSensitive: boolean;
  regex: boolean;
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
