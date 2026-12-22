import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import { check } from "@tauri-apps/plugin-updater";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type {
  DropTarget,
  FileEncoding,
  FileKind,
  FileNode,
  SearchMatch,
  SearchOptions,
  StartupFile,
  WorkspaceChangeEvent,
} from "../types/workspace";
import {
  DEMO_WORKSPACE_ROOT,
  demoCreateEntry,
  demoDeleteEntry,
  demoReadFile,
  demoRenameEntry,
  demoScanWorkspace,
  demoSearchWorkspace,
  demoWriteFile,
  isDemoMode,
} from "./demoWorkspace";
import {
  isVirtualSandboxPath,
  sandboxCreateEntry,
  sandboxDeleteEntry,
  sandboxReadFile,
  sandboxRenameEntry,
  sandboxScanWorkspace,
  sandboxSearchWorkspace,
  sandboxWriteFile,
} from "./sampleSandbox";

export function isDesktopRuntime(): boolean {
  return Boolean(
    (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__,
  );
}

export function currentDesktopWindow() {
  return getCurrentWindow();
}

export async function scanWorkspace(root: string, extensions: FileKind[]): Promise<FileNode[]> {
  if (isVirtualSandboxPath(root)) {
    return sandboxScanWorkspace(extensions);
  }
  if (!isDesktopRuntime() && isDemoMode()) {
    if (root !== DEMO_WORKSPACE_ROOT) {
      throw new Error("Workspace folder does not exist or has been deleted.");
    }
    return demoScanWorkspace(extensions);
  }
  return invoke<FileNode[]>("scan_workspace", { root, extensions });
}

export async function filterExistingDirectories(paths: string[]): Promise<string[]> {
  if (paths.length === 0) return [];
  const virtualPaths = paths.filter((path) => isVirtualSandboxPath(path));
  const realPaths = paths.filter((path) => !isVirtualSandboxPath(path));
  if (!isDesktopRuntime()) {
    if (isDemoMode()) {
      return paths.filter((path) => path === DEMO_WORKSPACE_ROOT || isVirtualSandboxPath(path));
    }
    return paths;
  }
  const existingReal =
    realPaths.length > 0
      ? await invoke<string[]>("filter_existing_directories", { paths: realPaths })
      : [];
  return paths.filter((path) => virtualPaths.includes(path) || existingReal.includes(path));
}

export async function directoryExists(path: string): Promise<boolean> {
  if (isVirtualSandboxPath(path)) return true;
  if (!isDesktopRuntime()) {
    if (isDemoMode()) {
      return path === DEMO_WORKSPACE_ROOT;
    }
    return true;
  }
  const existing = await filterExistingDirectories([path]);
  return existing.includes(path);
}

export function hasNativeTauriInvoke(): boolean {
  const internals = (window as Window & { __TAURI_INTERNALS__?: { invoke?: unknown } })
    .__TAURI_INTERNALS__;
  return typeof internals?.invoke === "function";
}

export function normalizeFileEncoding(raw?: string | null): FileEncoding {
  const val = (raw ?? "utf-8").trim().toLowerCase();
  if (
    val === "utf-8" ||
    val === "utf-8-bom" ||
    val === "gb18030" ||
    val === "utf-16le" ||
    val === "utf-16be" ||
    val === "shift-jis" ||
    val === "euc-kr"
  ) {
    return val;
  }
  return "utf-8";
}

export async function readTextFile(path: string): Promise<string> {
  if (isVirtualSandboxPath(path)) {
    return sandboxReadFile(path);
  }
  if (!isDesktopRuntime() && isDemoMode()) {
    return demoReadFile(path);
  }
  return invoke<string>("read_text_file", { path });
}

export async function readTextFileWithEncoding(
  path: string,
): Promise<{ content: string; encoding: FileEncoding; byteSize: number }> {
  if (isVirtualSandboxPath(path)) {
    const content = sandboxReadFile(path);
    return { content, encoding: "utf-8", byteSize: new TextEncoder().encode(content).byteLength };
  }
  if (!isDesktopRuntime() && isDemoMode()) {
    const content = demoReadFile(path);
    return { content, encoding: "utf-8", byteSize: new TextEncoder().encode(content).byteLength };
  }
  const decoded = await invoke<{ content: string; encoding: string; byte_len?: number }>(
    "read_text_file_with_encoding",
    { path },
  );
  return {
    content: decoded.content,
    encoding: normalizeFileEncoding(decoded.encoding),
    byteSize:
      typeof decoded.byte_len === "number"
        ? decoded.byte_len
        : new TextEncoder().encode(decoded.content).byteLength,
  };
}

export async function readBinaryFileBase64(path: string): Promise<string> {
  if (!isDesktopRuntime() || isVirtualSandboxPath(path)) {
    throw new Error("Reading binary workbooks requires the installed desktop app.");
  }
  return invoke<string>("read_binary_file_base64", { path });
}

export async function writeWorkspaceBinaryFileBase64(
  root: string,
  path: string,
  base64Data: string,
): Promise<void> {
  if (!isDesktopRuntime() || isVirtualSandboxPath(root) || isVirtualSandboxPath(path)) {
    throw new Error("Saving binary workbooks requires the installed desktop app.");
  }
  return invoke<void>("write_binary_file_base64", { root, path, base64Data });
}

export async function copyImageToWorkspaceAssets(
  root: string,
  sourcePath: string,
  targetDir: string,
): Promise<string> {
  if (
    !isDesktopRuntime() ||
    isVirtualSandboxPath(root) ||
    isVirtualSandboxPath(sourcePath) ||
    isVirtualSandboxPath(targetDir)
  ) {
    throw new Error("Copying dropped images requires the installed desktop app.");
  }
  return invoke<string>("copy_image_to_workspace_assets", { root, sourcePath, targetDir });
}

export async function listWorkspaceAssets(root: string, dir: string): Promise<string[]> {
  if (!isDesktopRuntime() || isVirtualSandboxPath(root)) return [];
  return invoke<string[]>("list_workspace_assets", { root, dir });
}

const IMAGE_DATA_CACHE = new Map<string, string>();
const MAX_IMAGE_CACHE_ENTRIES = 64;

export function clearWorkspaceImageCache(): void {
  IMAGE_DATA_CACHE.clear();
}

export async function readWorkspaceImage(root: string, path: string): Promise<string> {
  const cacheKey = `${root}::${path}`.toLowerCase();
  const cached = IMAGE_DATA_CACHE.get(cacheKey);
  if (cached) return cached;

  if (!isDesktopRuntime() || isVirtualSandboxPath(root) || isVirtualSandboxPath(path)) {
    throw new Error("Local workspace images require the desktop runtime.");
  }

  const dataUrl = await invoke<string>("read_workspace_image", { root, path });
  if (IMAGE_DATA_CACHE.size >= MAX_IMAGE_CACHE_ENTRIES) {
    const oldestKey = IMAGE_DATA_CACHE.keys().next().value;
    if (oldestKey) IMAGE_DATA_CACHE.delete(oldestKey);
  }
  IMAGE_DATA_CACHE.set(cacheKey, dataUrl);
  return dataUrl;
}

export async function saveWorkspaceImage(
  root: string,
  dir: string,
  fileName: string,
  base64Data: string,
): Promise<string> {
  if (!isDesktopRuntime() || isVirtualSandboxPath(root) || isVirtualSandboxPath(dir)) {
    throw new Error("Saving pasted images requires the installed desktop app.");
  }
  return invoke<string>("save_workspace_image", {
    root,
    dir,
    fileName,
    base64Data,
  });
}

export async function writeWorkspaceTextFile(
  root: string,
  path: string,
  content: string,
  encoding?: FileEncoding,
): Promise<void> {
  if (isVirtualSandboxPath(root) || isVirtualSandboxPath(path)) {
    sandboxWriteFile(path, content);
    return;
  }
  if (!isDesktopRuntime() && isDemoMode()) {
    demoWriteFile(path, content);
    return;
  }
  if (encoding && encoding !== "utf-8") {
    return invoke<void>("write_text_file", { root, path, content, encoding });
  }
  return invoke<void>("write_text_file", { root, path, content });
}

export async function createWorkspaceEntry(
  root: string,
  path: string,
  isDir: boolean,
): Promise<void> {
  if (isVirtualSandboxPath(root) || isVirtualSandboxPath(path)) {
    sandboxCreateEntry(path, isDir);
    return;
  }
  if (!isDesktopRuntime() && isDemoMode()) {
    demoCreateEntry(path, isDir);
    return;
  }
  return invoke<void>("create_workspace_entry", { root, path, isDir });
}

export async function renameWorkspaceEntry(
  root: string,
  path: string,
  newName: string,
): Promise<string> {
  if (isVirtualSandboxPath(root) || isVirtualSandboxPath(path)) {
    return sandboxRenameEntry(path, newName);
  }
  if (!isDesktopRuntime() && isDemoMode()) {
    return demoRenameEntry(path, newName);
  }
  return invoke<string>("rename_workspace_entry", { root, path, newName });
}

export async function deleteWorkspaceEntry(root: string, path: string): Promise<void> {
  if (isVirtualSandboxPath(root) || isVirtualSandboxPath(path)) {
    sandboxDeleteEntry(path);
    return;
  }
  if (!isDesktopRuntime() && isDemoMode()) {
    demoDeleteEntry(path);
    return;
  }
  return invoke<void>("delete_workspace_entry", { root, path });
}

export async function searchWorkspace(
  root: string,
  extensions: FileKind[],
  query: string,
  options?: Partial<SearchOptions>,
): Promise<SearchMatch[]> {
  if (isVirtualSandboxPath(root)) {
    return sandboxSearchWorkspace(extensions, query, options);
  }
  if (!isDesktopRuntime() && isDemoMode()) {
    return demoSearchWorkspace(extensions, query, options);
  }
  return invoke<SearchMatch[]>("search_workspace", {
    root,
    extensions,
    query,
    caseSensitive: Boolean(options?.caseSensitive),
    isRegex: Boolean(options?.regex),
  });
}

export async function getStartupFile(): Promise<StartupFile | null> {
  if (!isDesktopRuntime()) return null;
  return invoke<StartupFile | null>("startup_file");
}

export async function getStartupTargets(): Promise<DropTarget[]> {
  if (!isDesktopRuntime()) return [];
  try {
    const targets = await invoke<DropTarget[]>("startup_targets");
    return Array.isArray(targets) ? targets : [];
  } catch {
    return [];
  }
}

export async function resolveDropTarget(
  path: string,
  activeRoot?: string,
): Promise<DropTarget> {
  if (activeRoot) {
    return invoke<DropTarget>("resolve_drop_target", { path, activeRoot });
  }
  return invoke<DropTarget>("resolve_drop_target", { path });
}

export async function revealInExplorer(path: string): Promise<void> {
  if (!isDesktopRuntime()) {
    throw new Error("Revealing files in Explorer requires the installed desktop app.");
  }
  await invoke<void>("reveal_in_explorer", { path });
}

export async function openExternalUrl(url: string): Promise<void> {
  if (!isDesktopRuntime()) {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  await invoke<void>("open_external_url", { url });
}

export async function watchWorkspace(root: string): Promise<void> {
  if (!isDesktopRuntime() || isVirtualSandboxPath(root)) return;
  await invoke<void>("watch_workspace", { root });
}

export async function unwatchWorkspace(): Promise<void> {
  if (!isDesktopRuntime()) return;
  await invoke<void>("unwatch_workspace");
}

export async function onWorkspaceChanged(
  handler: (event: WorkspaceChangeEvent) => void,
): Promise<() => void> {
  if (!isDesktopRuntime()) return () => {};
  try {
    const win = currentDesktopWindow();
    if (typeof win.listen === "function") {
      return await win.listen<WorkspaceChangeEvent>("workspace-changed", (event) => {
        handler(event.payload);
      });
    }
    return await listen<WorkspaceChangeEvent>("workspace-changed", (event) => {
      handler(event.payload);
    });
  } catch {
    return () => {};
  }
}

export async function drainPendingOpenTargets(): Promise<DropTarget[]> {
  if (!isDesktopRuntime()) return [];
  try {
    const targets = await invoke<DropTarget[]>("drain_pending_open_targets");
    return Array.isArray(targets) ? targets : [];
  } catch {
    return [];
  }
}

export async function onSingleInstanceOpen(
  handler: (targets: DropTarget[]) => void,
): Promise<() => void> {
  if (!isDesktopRuntime()) return () => {};
  try {
    const win = currentDesktopWindow();
    if (typeof win.listen === "function") {
      return await win.listen<DropTarget[]>("single-instance-open", (event) => {
        if (Array.isArray(event.payload)) {
          handler(event.payload);
        }
      });
    }
    return await listen<DropTarget[]>("single-instance-open", (event) => {
      if (Array.isArray(event.payload)) {
        handler(event.payload);
      }
    });
  } catch {
    return () => {};
  }
}

export function chooseWorkspaceDirectory(title: string) {
  return open({ directory: true, multiple: false, title });
}

export function chooseDocumentFile(title: string, filterName: string) {
  return open({
    directory: false,
    multiple: false,
    title,
    filters: [
      {
        name: filterName,
        extensions: [
          "md",
          "markdown",
          "json",
          "jsonl",
          "ndjson",
          "jsonc",
          "csv",
          "tsv",
          "xlsx",
          "txt",
          "log",
          "ini",
          "cfg",
          "conf",
          "properties",
          "env",
          "sql",
          "yaml",
          "yml",
          "toml",
          "xml",
        ],
      },
    ],
  });
}

export async function saveExportedTextFile(options: {
  title: string;
  defaultPath: string;
  filterName: string;
  extensions: string[];
  content: string;
  encoding?: FileEncoding;
}): Promise<string | null> {
  if (!isDesktopRuntime()) {
    const payload =
      options.encoding === "utf-8-bom" ? `\uFEFF${options.content}` : options.content;
    const blob = new Blob([payload], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = options.defaultPath;
    link.click();
    URL.revokeObjectURL(url);
    return options.defaultPath;
  }

  const target = await save({
    title: options.title,
    defaultPath: options.defaultPath,
    filters: [{ name: options.filterName, extensions: options.extensions }],
  });
  if (!target) return null;
  if (options.encoding && options.encoding !== "utf-8") {
    await invoke<void>("export_text_file", {
      path: target,
      content: options.content,
      encoding: options.encoding,
    });
  } else {
    await invoke<void>("export_text_file", { path: target, content: options.content });
  }
  return target;
}

export async function saveExportedBinaryFile(options: {
  title: string;
  defaultPath: string;
  filterName: string;
  extensions: string[];
  base64Data: string;
  mimeType?: string;
}): Promise<string | null> {
  if (!isDesktopRuntime()) {
    const binary = atob(options.base64Data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const blob = new Blob([bytes], { type: options.mimeType ?? "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = options.defaultPath;
    link.click();
    URL.revokeObjectURL(url);
    return options.defaultPath;
  }

  const target = await save({
    title: options.title,
    defaultPath: options.defaultPath,
    filters: [{ name: options.filterName, extensions: options.extensions }],
  });
  if (!target) return null;
  await invoke<void>("export_binary_file_base64", {
    path: target,
    base64Data: options.base64Data,
  });
  return target;
}

export const UPDATE_CHECK_TIMEOUT_MS = 15_000;
export const UPDATE_DOWNLOAD_TIMEOUT_MS = 120_000;

export function checkForDesktopUpdate(proxy?: string) {
  const trimmedProxy = proxy?.trim();
  return check({
    timeout: UPDATE_CHECK_TIMEOUT_MS,
    ...(trimmedProxy ? { proxy: trimmedProxy } : {}),
  });
}

export async function setDesktopWindowTitle(title: string): Promise<void> {
  document.title = title;
  if (!isDesktopRuntime()) return;
  try {
    await currentDesktopWindow().setTitle(title);
  } catch {
    // Fallback gracefully if capability is unavailable.
  }
}

export async function setDesktopAlwaysOnTop(enabled: boolean): Promise<boolean> {
  if (!isDesktopRuntime()) return enabled;
  await currentDesktopWindow().setAlwaysOnTop(enabled);
  return enabled;
}

export async function setDesktopFullscreen(enabled: boolean): Promise<boolean> {
  if (!isDesktopRuntime()) return enabled;
  try {
    await currentDesktopWindow().setFullscreen(enabled);
  } catch {
    // Fallback gracefully if fullscreen capability is unavailable.
  }
  return enabled;
}

export function createWorkspaceWindow(label: string, url: string, title: string) {
  return new WebviewWindow(label, {
    url,
    title,
    width: 1180,
    height: 780,
    minWidth: 720,
    minHeight: 540,
    center: true,
    decorations: false,
    shadow: true,
    transparent: false,
  });
}
