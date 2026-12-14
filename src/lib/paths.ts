import type { EntryKind, FileKind, FileNode } from "../types/workspace";

export const ALL_FILE_KINDS: FileKind[] = ["md", "json", "text", "csv"];

export const TEXT_FILE_EXTENSIONS = [
  "txt",
  "log",
  "ini",
  "cfg",
  "conf",
  "properties",
  "env",
  "sql",
] as const;

export type TextSyntaxFlavor = "auto" | "plain" | "log" | "ini" | "sql";

const SAFE_DOTENV_SEGMENTS = new Set([
  "local",
  "example",
  "sample",
  "template",
  "default",
  "defaults",
  "dist",
  "dev",
  "development",
  "prod",
  "production",
  "stage",
  "staging",
  "test",
  "testing",
  "qa",
  "uat",
  "preview",
  "ci",
  "docker",
  "override",
  "common",
  "shared",
  "base",
  "alpha",
  "beta",
  "rc",
  "sandbox",
  "debug",
  "release",
  "build",
  "serve",
  "server",
  "client",
  "web",
  "desktop",
  "mobile",
  "ios",
  "android",
  "win",
  "windows",
  "mac",
  "macos",
  "linux",
]);

export function isEnvFileName(name: string): boolean {
  const lower = name.toLowerCase();
  if (lower === ".env") return true;
  if (!lower.startsWith(".env.")) return false;
  const suffix = lower.slice(5);
  return suffix.length > 0 && suffix.split(".").every((seg) => SAFE_DOTENV_SEGMENTS.has(seg));
}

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
  if ((TEXT_FILE_EXTENSIONS as readonly string[]).includes(ext)) return "text";
  if (ext === "csv" || ext === "tsv" || ext === "xlsx") return "csv";
  const name = baseName(path);
  if (isEnvFileName(name)) return "text";
  return undefined;
}

export function detectTextSyntaxFlavor(
  filePath?: string,
  content?: string,
): Exclude<TextSyntaxFlavor, "auto"> {
  if (filePath) {
    const name = baseName(filePath);
    if (isEnvFileName(name)) return "ini";
    const ext = fileExtension(filePath);
    if (ext === "log") return "log";
    if (ext === "ini" || ext === "cfg" || ext === "conf" || ext === "properties" || ext === "env") {
      return "ini";
    }
    if (ext === "sql") return "sql";
  }
  if (content) {
    const sample = content.slice(0, 4000);
    const lines = sample.split(/\r?\n/).slice(0, 40);
    let logHits = 0;
    let iniHits = 0;
    let sqlHits = 0;
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      if (
        /\b(ERROR|FATAL|SEVERE|WARN|WARNING|INFO|DEBUG|TRACE)\b/.test(line) &&
        (/\d{4}[-/]\d{2}[-/]\d{2}|\d{2}:\d{2}:\d{2}/.test(line) || /^\[/.test(line))
      ) {
        logHits += 1;
      }
      if (/^\[[^\]\r\n]+\]$/.test(line) || /^[A-Za-z0-9_.-]+\s*=\s*/.test(line)) {
        iniHits += 1;
      }
      if (
        /^(SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|CREATE\s+(TABLE|INDEX|VIEW)|ALTER\s+TABLE|DROP\s+TABLE|WITH\s+)/i.test(
          line,
        )
      ) {
        sqlHits += 1;
      }
    }
    if (logHits >= 2) return "log";
    if (sqlHits >= 2) return "sql";
    if (iniHits >= 3) return "ini";
  }
  return "plain";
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
  const isUnc = path.startsWith("\\\\") || path.startsWith("//");
  const separator = isUnc
    ? path.startsWith("\\\\")
      ? "\\"
      : "/"
    : path.includes("\\") || /^[A-Za-z]:/.test(path)
      ? "\\"
      : "/";
  const isPosixRooted = !isUnc && path.startsWith("/");
  const trimmed = path.replace(/[\\/]+$/, "");
  if (!trimmed) return isPosixRooted ? "/" : "";
  if (/^[A-Za-z]:$/.test(trimmed)) return `${trimmed}${separator}`;
  if (isUnc) {
    const uncParts = trimmed.slice(2).split(/[\\/]+/).filter(Boolean);
    if (uncParts.length <= 2) {
      return `${separator}${separator}${uncParts.join(separator)}`;
    }
    return `${separator}${separator}${uncParts.slice(0, -1).join(separator)}`;
  }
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
  text: [".txt", ".log", ".ini", ".cfg", ".conf", ".properties", ".env", ".sql"],
};

export function joinEntryPath(parentPath: string, name: string, kind: EntryKind): string {
  const ext = kind === "text" ? "txt" : kind;
  const lowerName = name.toLowerCase();
  const hasValidExt =
    kind === "folder" ||
    (kind === "text" && isEnvFileName(lowerName)) ||
    VALID_ENTRY_EXTENSIONS[kind].some(
      (suffix) => lowerName.length > suffix.length && lowerName.endsWith(suffix),
    );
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
    .replace(/^\\\\\?\\UNC\\/i, "//")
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
  const normRoot = normalizePathKey(root);
  const normTarget = normalizePathKey(target);
  if (!normRoot) {
    // POSIX root "/"
    return root.startsWith("/") && normTarget.startsWith("/") && normTarget.length > 1;
  }
  return normTarget.startsWith(`${normRoot}/`);
}

export function isSameOrDescendantPath(
  entryPath: string,
  candidatePath: string,
  isDir: boolean,
): boolean {
  if (samePath(entryPath, candidatePath)) return true;
  return isDir && isPathInsideWorkspace(entryPath, candidatePath);
}

export function rewriteMovedPath(
  candidatePath: string,
  oldPath: string,
  newPath: string,
  isDir: boolean,
): string {
  if (samePath(candidatePath, oldPath)) return newPath;
  if (!isDir || !isPathInsideWorkspace(oldPath, candidatePath)) return candidatePath;
  const stripVerbatim = (p: string) =>
    p.replace(/^\\\\\?\\UNC\\/i, "\\\\").replace(/^\\\\\?\\/, "");
  const oldTrimmed = stripVerbatim(oldPath).replace(/[\\/]+$/, "");
  const cleanCandidate = stripVerbatim(candidatePath);
  const newTrimmed = newPath.replace(/[\\/]+$/, "");
  const suffix = cleanCandidate.slice(oldTrimmed.length);
  return `${newTrimmed}${suffix}`;
}

export function breadcrumbSegments(root: string | undefined, target: string): string[] {
  return relativePath(root, target).split(/[\\/]+/).filter(Boolean);
}

export function resolveWorkspaceLink(
  currentPath: string,
  href: string,
  workspaceRoot?: string,
): string {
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
  const useWorkspaceBase =
    Boolean(workspaceRoot) &&
    rawPath.startsWith("/") &&
    !rawPath.startsWith("//") &&
    isPathInsideWorkspace(workspaceRoot!, currentPath);
  const baseDir = (useWorkspaceBase ? workspaceRoot! : parentDir(currentPath)).replace(
    /[\\/]+$/,
    "",
  );
  const isUnc = baseDir.startsWith("\\\\") || baseDir.startsWith("//");
  const isPosixAbs = !isUnc && (useWorkspaceBase ? workspaceRoot!.startsWith("/") : currentPath.startsWith("/"));
  const strippedBase = isUnc ? baseDir.slice(2) : baseDir;
  const parts = strippedBase
    .split(/[\\/]+/)
    .filter((part) => part.length > 0);
  const minDepth = isUnc
    ? Math.min(2, parts.length)
    : !isPosixAbs && parts.length > 0 && /^[A-Za-z]:$/.test(parts[0])
      ? 1
      : 0;
  for (const part of rawPath.split(/[\\/]+/)) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (parts.length > minDepth) parts.pop();
    } else {
      parts.push(part);
    }
  }
  if (isUnc) {
    return `${separator}${separator}${parts.join(separator)}`;
  }
  if (isPosixAbs) {
    return `/${parts.join("/")}`;
  }
  const joined = parts.join(separator);
  if (/^[A-Za-z]:$/.test(joined)) return `${joined}${separator}`;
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
  const resolveFromBase = (base: string, rel: string): string => {
    const cleanBase = base.replace(/[\\/]+$/, "");
    const isUnc = cleanBase.startsWith("\\\\") || cleanBase.startsWith("//");
    const isPosixAbs = !isUnc && cleanBase.startsWith("/");
    const parts = (isUnc ? cleanBase.slice(2) : cleanBase)
      .split(/[\\/]+/)
      .filter(Boolean);
    const minDepth = isUnc
      ? Math.min(2, parts.length)
      : !isPosixAbs && parts.length > 0 && /^[A-Za-z]:$/.test(parts[0])
        ? 1
        : 0;
    for (const part of rel.split(/[\\/]+/)) {
      if (!part || part === ".") continue;
      if (part === "..") {
        if (parts.length > minDepth) parts.pop();
      } else {
        parts.push(part);
      }
    }
    if (isUnc) return `${separator}${separator}${parts.join(separator)}`;
    if (isPosixAbs) return `/${parts.join("/")}`;
    return parts.join(separator);
  };

  let resolved: string;
  if (/^file:\/\//i.test(decoded)) {
    resolved = decoded
      .replace(/^file:\/\//i, "")
      .replace(/^\/([A-Za-z]:)/, "$1")
      .replaceAll("/", separator);
  } else if (/^[A-Za-z]:[\\/]/.test(decoded)) {
    resolved = decoded.replaceAll("/", separator);
  } else if (decoded.startsWith("/")) {
    resolved = resolveFromBase(workspaceRoot, decoded);
  } else {
    resolved = resolveFromBase(parentDir(currentFilePath), decoded);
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

export function filterFileTreeByKinds(
  nodes: FileNode[],
  kinds: ReadonlySet<FileKind>,
): FileNode[] {
  if (kinds.size >= ALL_FILE_KINDS.length && ALL_FILE_KINDS.every((kind) => kinds.has(kind))) {
    return nodes;
  }
  const filtered: FileNode[] = [];
  for (const node of nodes) {
    if (node.is_dir) {
      filtered.push({
        ...node,
        children: node.children ? filterFileTreeByKinds(node.children, kinds) : [],
      });
    } else if (node.extension && kinds.has(node.extension)) {
      filtered.push(node);
    }
  }
  return filtered;
}

export function expandedPathsForFile(path: string): Set<string> {
  const isUnc = path.startsWith("\\\\") || path.startsWith("//");
  const separator = isUnc
    ? path.startsWith("\\\\")
      ? "\\"
      : "/"
    : path.includes("\\")
      ? "\\"
      : "/";
  const isPosixAbs = !isUnc && path.startsWith("/");
  const stripped = isUnc ? path.slice(2) : path;
  const parts = stripped.split(/[\\/]+/).filter(Boolean);
  const result = new Set<string>();
  let current = "";
  for (const part of parts.slice(0, -1)) {
    if (!current) {
      current = isUnc
        ? `${separator}${separator}${part}`
        : isPosixAbs
          ? `/${part}`
          : part;
    } else {
      current = `${current}${separator}${part}`;
    }
    result.add(current);
  }
  return result;
}
