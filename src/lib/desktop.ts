import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { check } from "@tauri-apps/plugin-updater";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type {
  DropTarget,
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

export function isDesktopRuntime(): boolean {
  return Boolean(
    (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__,
  );
}

export function currentDesktopWindow() {
  return getCurrentWindow();
}

export async function scanWorkspace(root: string, extensions: FileKind[]): Promise<FileNode[]> {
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
  if (!isDesktopRuntime()) {
    if (isDemoMode()) {
      return paths.filter((path) => path === DEMO_WORKSPACE_ROOT);
    }
    return paths;
  }
  return invoke<string[]>("filter_existing_directories", { paths });
}

export async function directoryExists(path: string): Promise<boolean> {
  if (!isDesktopRuntime()) {
    if (isDemoMode()) {
      return path === DEMO_WORKSPACE_ROOT;
    }
    return true;
  }
  const existing = await filterExistingDirectories([path]);
  return existing.includes(path);
}

export async function readTextFile(path: string): Promise<string> {
  if (!isDesktopRuntime() && isDemoMode()) {
    return demoReadFile(path);
  }
  return invoke<string>("read_text_file", { path });
}

export async function writeWorkspaceTextFile(
  root: string,
  path: string,
  content: string,
): Promise<void> {
  if (!isDesktopRuntime() && isDemoMode()) {
    demoWriteFile(path, content);
    return;
  }
  return invoke<void>("write_text_file", { root, path, content });
}

export async function createWorkspaceEntry(
  root: string,
  path: string,
  isDir: boolean,
): Promise<void> {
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
  if (!isDesktopRuntime() && isDemoMode()) {
    return demoRenameEntry(path, newName);
  }
  return invoke<string>("rename_workspace_entry", { root, path, newName });
}

export async function deleteWorkspaceEntry(root: string, path: string): Promise<void> {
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

export async function resolveDropTarget(path: string): Promise<DropTarget> {
  return invoke<DropTarget>("resolve_drop_target", { path });
}

export async function watchWorkspace(root: string): Promise<void> {
  if (!isDesktopRuntime()) return;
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
  return listen<WorkspaceChangeEvent>("workspace-changed", (event) => {
    handler(event.payload);
  });
}

export function chooseWorkspaceDirectory(title: string) {
  return open({ directory: true, multiple: false, title });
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
