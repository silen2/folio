import type { EntryKind, FileKind, FileNode } from "../types/workspace";

export const ALL_FILE_KINDS: FileKind[] = ["md", "json", "text", "csv"];

export function supportedFileKind(path: string): FileKind | undefined {
  const ext = path.split(".").pop()?.toLowerCase();
  if (ext === "md") return "md";
  if (ext === "json") return "json";
  if (ext === "txt") return "text";
  if (ext === "csv") return "csv";
  return undefined;
}

export function baseName(path: string): string {
  return path.split(/[\\/]+/).filter(Boolean).at(-1) ?? path;
}

export function parentDir(path: string): string {
  const separator = path.includes("\\") ? "\\" : "/";
  const trimmed = path.replace(/[\\/]+$/, "");
  const parts = trimmed.split(/[\\/]+/);
  if (parts.length <= 1) return trimmed;
  return parts.slice(0, -1).join(separator);
}

export function joinEntryPath(parentPath: string, name: string, kind: EntryKind): string {
  const ext = kind === "text" ? "txt" : kind;
  const fileName =
    kind === "folder" || name.toLowerCase().endsWith(`.${ext}`) ? name : `${name}.${ext}`;
  const separator = parentPath.includes("\\") ? "\\" : "/";
  return `${parentPath.replace(/[\\/]+$/, "")}${separator}${fileName}`;
}

export function relativePath(root: string | undefined, target: string): string {
  if (!root) return baseName(target);
  const normRoot = root.replace(/[\\/]+$/, "").replaceAll("\\", "/");
  const normTarget = target.replaceAll("\\", "/");
  if (normTarget.toLowerCase().startsWith(`${normRoot.toLowerCase()}/`)) {
    return normTarget.slice(normRoot.length + 1);
  }
  return target;
}

export function normalizePathKey(path: string): string {
  return path
    .replace(/^\\\\\?\\/, "")
    .replace(/\\/g, "/")
    .replace(/\/+$/, "")
    .toLowerCase();
}

export function samePath(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  return normalizePathKey(a) === normalizePathKey(b);
}

export function isPathAffectedByChanges(tabPath: string, changedPaths: string[]): boolean {
  if (changedPaths.length === 0) return true;
  const target = normalizePathKey(tabPath);
  return changedPaths.some((item) => {
    const norm = normalizePathKey(item);
    return norm === target || target.startsWith(`${norm}/`);
  });
}

export function isPathInsideWorkspace(root: string | undefined, target: string): boolean {
  if (!root) return false;
  const normRoot = root.replace(/[\\/]+$/, "").replaceAll("\\", "/").toLowerCase();
  const normTarget = target.replaceAll("\\", "/").toLowerCase();
  return normTarget.startsWith(`${normRoot}/`);
}

export function breadcrumbSegments(root: string | undefined, target: string): string[] {
  return relativePath(root, target).split(/[\\/]+/).filter(Boolean);
}

export function resolveWorkspaceLink(currentPath: string, href: string): string {
  const rawPath = decodeURIComponent(href.split("#")[0]);
  const separator = currentPath.includes("\\") ? "\\" : "/";
  if (/^file:\/\//i.test(rawPath)) {
    return rawPath
      .replace(/^file:\/\//i, "")
      .replace(/^\/([A-Za-z]:)/, "$1")
      .replaceAll("/", separator);
  }
  if (/^[A-Za-z]:[\\/]/.test(rawPath)) {
    return rawPath.replaceAll("/", "\\");
  }
  const parts = currentPath.split(/[\\/]+/).slice(0, -1);
  for (const part of rawPath.split(/[\\/]+/)) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join(separator);
}

export function resolveWorkspaceAssetPath(
  workspaceRoot: string | undefined,
  currentFilePath: string | undefined,
  src: string | undefined,
): string | null {
  if (!workspaceRoot || !currentFilePath || !src) return null;
  const trimmed = src.trim();
  if (
    !trimmed ||
    /^(https?:|data:|blob:|asset:|mailto:|#)/i.test(trimmed)
  ) {
    return null;
  }

  const withoutQuery = trimmed.split(/[?#]/)[0];
  if (!withoutQuery) return null;

  let decoded = withoutQuery;
  try {
    decoded = decodeURIComponent(withoutQuery);
  } catch {
    // Keep raw path when percent-encoding is malformed.
  }

  const separator = workspaceRoot.includes("\\") ? "\\" : "/";
  let resolved: string;
  if (/^file:\/\//i.test(decoded)) {
    resolved = decoded
      .replace(/^file:\/\//i, "")
      .replace(/^\/([A-Za-z]:)/, "$1")
      .replaceAll("/", separator);
  } else if (/^[A-Za-z]:[\\/]/.test(decoded)) {
    resolved = decoded.replaceAll("/", separator);
  } else if (decoded.startsWith("/")) {
    const baseParts = workspaceRoot.replace(/[\\/]+$/, "").split(/[\\/]+/);
    for (const part of decoded.split(/[\\/]+/)) {
      if (!part || part === ".") continue;
      if (part === "..") baseParts.pop();
      else baseParts.push(part);
    }
    resolved = baseParts.join(separator);
  } else {
    const baseParts = currentFilePath.split(/[\\/]+/).slice(0, -1);
    for (const part of decoded.split(/[\\/]+/)) {
      if (!part || part === ".") continue;
      if (part === "..") baseParts.pop();
      else baseParts.push(part);
    }
    resolved = baseParts.join(separator);
  }

  return isPathInsideWorkspace(workspaceRoot, resolved) ? resolved : null;
}

export function findNodeByPath(nodes: FileNode[], path: string): FileNode | undefined {
  for (const node of nodes) {
    if (samePath(node.path, path)) return node;
    if (node.children) {
      const found = findNodeByPath(node.children, path);
      if (found) return found;
    }
  }
  return undefined;
}

export function expandedPathsForFile(path: string): Set<string> {
  const separator = path.includes("\\") ? "\\" : "/";
  const parts = path.split(/[\\/]+/);
  const result = new Set<string>();
  let current = "";
  for (const part of parts.slice(0, -1)) {
    current = current ? `${current}${separator}${part}` : part;
    result.add(current);
  }
  return result;
}
