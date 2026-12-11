import type { EntryKind, FileKind, FileNode } from "../types/workspace";

export const ALL_FILE_KINDS: FileKind[] = ["md", "json", "text", "csv"];

export function fileExtension(path: string): string {
  const name = baseName(path);
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return "";
  return name.slice(dot + 1).toLowerCase();
}

export function supportedFileKind(path: string): FileKind | undefined {
  const ext = fileExtension(path);
  if (ext === "md" || ext === "markdown") return "md";
  if (ext === "json" || ext === "jsonl" || ext === "ndjson" || ext === "jsonc") return "json";
  if (ext === "txt") return "text";
  if (ext === "csv" || ext === "tsv" || ext === "xlsx") return "csv";
  return undefined;
}

export function isXlsxPath(path: string): boolean {
  return fileExtension(path) === "xlsx";
}

export function isTsvPath(path: string): boolean {
  return fileExtension(path) === "tsv";
}

export function isJsonlPath(path: string): boolean {
  const ext = fileExtension(path);
  return ext === "jsonl" || ext === "ndjson";
}

export function isJsoncPath(path: string): boolean {
  return fileExtension(path) === "jsonc";
}

export function isImageFilePath(path: string): boolean {
  return ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "ico", "avif"].includes(
    fileExtension(path),
  );
}

export function baseName(path: string): string {
  return path.split(/[\\/]+/).filter(Boolean).at(-1) ?? path;
}

export function parentDir(path: string): string {
  const separator = path.includes("\\") || /^[A-Za-z]:/.test(path) ? "\\" : "/";
  const isPosixRooted = path.startsWith("/") && !path.startsWith("//");
  const trimmed = path.replace(/[\\/]+$/, "");
  if (!trimmed) return isPosixRooted ? "/" : "";
  if (/^[A-Za-z]:$/.test(trimmed)) return `${trimmed}${separator}`;
  const parts = trimmed.split(/[\\/]+/);
  if (parts.length <= 1) return trimmed;
  const parent = parts.slice(0, -1).join(separator);
  if (!parent && isPosixRooted) return "/";
  if (/^[A-Za-z]:$/.test(parent)) return `${parent}${separator}`;
  return parent;
}

const VALID_ENTRY_EXTENSIONS: Record<Exclude<EntryKind, "folder">, readonly string[]> = {
  md: [".md", ".markdown"],
  json: [".json", ".jsonl", ".ndjson", ".jsonc"],
  csv: [".csv", ".tsv"],
  text: [".txt"],
};

export function joinEntryPath(parentPath: string, name: string, kind: EntryKind): string {
  const ext = kind === "text" ? "txt" : kind;
  const lowerName = name.toLowerCase();
  const hasValidExt =
    kind === "folder" ||
    VALID_ENTRY_EXTENSIONS[kind].some((suffix) => lowerName.endsWith(suffix));
  const fileName = hasValidExt ? name : `${name}.${ext}`;
  const separator = parentPath.includes("\\") || /^[A-Za-z]:/.test(parentPath) ? "\\" : "/";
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
  const beforeFragment = href.split(/[?#]/)[0];
  let rawPath = beforeFragment;
  try {
    rawPath = decodeURIComponent(beforeFragment);
  } catch {
    // Keep raw path when percent-encoding is malformed (e.g., literal '%' in filename)
  }
  const separator = currentPath.includes("\\") || /^[A-Za-z]:/.test(currentPath) ? "\\" : "/";
  if (/^file:\/\//i.test(rawPath)) {
    return rawPath
      .replace(/^file:\/\//i, "")
      .replace(/^\/([A-Za-z]:)/, "$1")
      .replaceAll("/", separator);
  }
  if (/^[A-Za-z]:[\\/]/.test(rawPath)) {
    return rawPath.replaceAll("/", "\\");
  }
  const isPosixAbs = currentPath.startsWith("/") && !currentPath.startsWith("//");
  const baseDir = parentDir(currentPath).replace(/[\\/]+$/, "");
  const parts = baseDir.split(/[\\/]+/).filter((part, idx) => part.length > 0 || (isPosixAbs && idx === 0));
  const minDepth = isPosixAbs || (parts.length > 0 && /^[A-Za-z]:$/.test(parts[0])) ? 1 : 0;
  for (const part of rawPath.split(/[\\/]+/)) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (parts.length > minDepth) parts.pop();
    } else {
      parts.push(part);
    }
  }
  const joined = parts.join(separator);
  if (/^[A-Za-z]:$/.test(joined)) return `${joined}${separator}`;
  if (!joined && isPosixAbs) return "/";
  return joined;
}

export function relativePosixPath(fromFilePath: string, toFilePath: string): string {
  const fromDir = parentDir(fromFilePath)
    .replace(/^\\\\\?\\/, "")
    .replaceAll("\\", "/")
    .replace(/\/+$/, "");
  const toNorm = toFilePath
    .replace(/^\\\\\?\\/, "")
    .replaceAll("\\", "/");
  const fromParts = fromDir.split("/").filter(Boolean);
  const toParts = toNorm.split("/").filter(Boolean);

  // Different Windows drives: cannot form relative path
  if (
    fromParts[0] &&
    toParts[0] &&
    /^[A-Za-z]:$/.test(fromParts[0]) &&
    /^[A-Za-z]:$/.test(toParts[0]) &&
    fromParts[0].toLowerCase() !== toParts[0].toLowerCase()
  ) {
    return toNorm;
  }

  let common = 0;
  const maxCommon = Math.min(fromParts.length, toParts.length);
  while (common < maxCommon && fromParts[common].toLowerCase() === toParts[common].toLowerCase()) {
    common += 1;
  }
  const up = fromParts.length - common;
  const down = toParts.slice(common);
  if (up === 0) {
    return down.length > 0 ? `./${down.join("/")}` : "./";
  }
  return `${"../".repeat(up)}${down.join("/")}`;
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
