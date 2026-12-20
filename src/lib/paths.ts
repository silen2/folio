import type { EntryKind, FileKind, FileNode } from "../types/workspace";

export const ALL_FILE_KINDS: FileKind[] = ["md", "json", "text", "csv"];

export const FILE_KIND_EXTENSIONS = {
  md: ["md", "markdown"],
  json: ["json", "jsonc", "jsonl", "ndjson"],
  text: [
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
  csv: ["csv", "tsv", "xlsx"],
} as const;

export type FileSubExtension = (typeof FILE_KIND_EXTENSIONS)[FileKind][number];

export const ALL_FILE_SUB_EXTENSIONS: readonly FileSubExtension[] = [
  ...FILE_KIND_EXTENSIONS.md,
  ...FILE_KIND_EXTENSIONS.json,
  ...FILE_KIND_EXTENSIONS.text,
  ...FILE_KIND_EXTENSIONS.csv,
];

const ALL_SUB_EXTENSION_SET = new Set<string>(ALL_FILE_SUB_EXTENSIONS);

export const TEXT_FILE_EXTENSIONS = FILE_KIND_EXTENSIONS.text;

export type TextSyntaxFlavor =
  | "auto"
  | "plain"
  | "log"
  | "ini"
  | "sql"
  | "yaml"
  | "toml"
  | "xml";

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

export function supportedFileSubExtension(path: string): FileSubExtension | undefined {
  const name = baseName(path);
  if (isEnvFileName(name)) return "env";
  const ext = fileExtension(path);
  return ALL_SUB_EXTENSION_SET.has(ext) ? (ext as FileSubExtension) : undefined;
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
    if (ext === "yaml" || ext === "yml") return "yaml";
    if (ext === "toml") return "toml";
    if (ext === "xml") return "xml";
  }
  if (content) {
    const sample = content.slice(0, 4000);
    const trimmedSample = sample.trimStart();
    if (trimmedSample.startsWith("<?xml") || /^<[A-Za-z_][\w:.-]*[\s>]/.test(trimmedSample)) {
      if (/<\/[A-Za-z_][\w:.-]*>|\/>/.test(trimmedSample)) {
        return "xml";
      }
    }
    const lines = sample.split(/\r?\n/).slice(0, 40);
    let logHits = 0;
    let iniHits = 0;
    let sqlHits = 0;
    let yamlHits = 0;
    let tomlHits = 0;
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      if (
        /\b(ERROR|FATAL|SEVERE|WARN|WARNING|INFO|DEBUG|TRACE)\b/.test(line) &&
        (/\d{4}[-/]\d{2}[-/]\d{2}|\d{2}:\d{2}:\d{2}/.test(line) || /^\[/.test(line))
      ) {
        logHits += 1;
      }
      if (/^\[\[[^\]\r\n]+\]\]$/.test(line)) {
        tomlHits += 2;
      } else if (/^\[[^\]\r\n]+\]$/.test(line) || /^[A-Za-z0-9_.-]+\s*=\s*/.test(line)) {
        iniHits += 1;
      }
      if (/^[A-Za-z0-9_.-]+\s*:\s+\S/.test(line) || line === "---") {
        yamlHits += 1;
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
    if (tomlHits >= 2) return "toml";
    if (iniHits >= 3) return "ini";
    if (yamlHits >= 3) return "yaml";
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

function isUncPosixPrefix(path: string): boolean {
  return path.startsWith("//") && !path.startsWith("///");
}

function stripVerbatimPrefixStr(path: string): string {
  return path.replace(/^\\\\\?\\UNC[\\/]+/i, "\\\\").replace(/^\\\\\?\\/, "");
}

export function parentDir(path: string): string {
  const verbatimUncMatch = /^(\\\\\?\\UNC\\)/i.exec(path);
  const verbatimPrefix = verbatimUncMatch
    ? verbatimUncMatch[1]
    : path.startsWith("\\\\?\\")
      ? "\\\\?\\"
      : "";
  const inner = verbatimPrefix ? path.slice(verbatimPrefix.length) : path;
  const isUnc =
    Boolean(verbatimUncMatch) ||
    (!verbatimPrefix && (inner.startsWith("\\\\") || isUncPosixPrefix(inner)));
  const separator = isUnc
    ? verbatimUncMatch || inner.startsWith("\\\\")
      ? "\\"
      : "/"
    : path.includes("\\") || /^[A-Za-z]:/.test(inner)
      ? "\\"
      : "/";
  const isPosixRooted = !verbatimPrefix && !isUnc && inner.startsWith("/");
  const trimmed = inner.replace(/[\\/]+$/, "");
  if (!trimmed) return isPosixRooted ? "/" : verbatimPrefix;
  if (/^[A-Za-z]:$/.test(trimmed)) return `${verbatimPrefix}${trimmed}${separator}`;
  if (isUnc) {
    const rawUncBody = verbatimUncMatch ? trimmed : trimmed.slice(2);
    const uncParts = rawUncBody.split(/[\\/]+/).filter(Boolean);
    const prefix = verbatimUncMatch ? verbatimUncMatch[1] : `${separator}${separator}`;
    if (uncParts.length <= 2) {
      return `${prefix}${uncParts.join(separator)}`;
    }
    return `${prefix}${uncParts.slice(0, -1).join(separator)}`;
  }
  const parts = trimmed.split(/[\\/]+/);
  if (parts.length <= 1) return `${verbatimPrefix}${trimmed}`;
  const parent = parts.slice(0, -1).join(separator);
  if (!parent && isPosixRooted) return "/";
  if (/^[A-Za-z]:$/.test(parent)) return `${verbatimPrefix}${parent}${separator}`;
  return `${verbatimPrefix}${parent}`;
}

const VALID_ENTRY_EXTENSIONS: Record<Exclude<EntryKind, "folder">, readonly string[]> = {
  md: [".md", ".markdown"],
  json: [".json", ".jsonl", ".ndjson", ".jsonc"],
  csv: [".csv", ".tsv"],
  text: [
    ".txt",
    ".log",
    ".ini",
    ".cfg",
    ".conf",
    ".properties",
    ".env",
    ".sql",
    ".yaml",
    ".yml",
    ".toml",
    ".xml",
  ],
};

export function hasValidEntryExtension(
  name: string,
  kind: Exclude<EntryKind, "folder">,
): boolean {
  const lowerName = name.trim().toLowerCase();
  if (kind === "text" && isEnvFileName(lowerName)) return true;
  return VALID_ENTRY_EXTENSIONS[kind].some(
    (suffix) => lowerName.length > suffix.length && lowerName.endsWith(suffix),
  );
}

export function extractSuggestedTemplateExt(
  fileName: string,
  kind: Exclude<EntryKind, "folder">,
): string | undefined {
  const trimmed = fileName.trim();
  const lower = trimmed.toLowerCase();
  if (kind === "text" && isEnvFileName(lower)) {
    return ".env";
  }
  const defaultExt = kind === "text" ? ".txt" : `.${kind}`;
  const matched = VALID_ENTRY_EXTENSIONS[kind].find(
    (suffix) => lower.length > suffix.length && lower.endsWith(suffix),
  );
  if (!matched || matched === defaultExt) return undefined;
  return matched;
}

export function joinEntryPath(parentPath: string, name: string, kind: EntryKind): string {
  const ext = kind === "text" ? "txt" : kind;
  const hasValidExt = kind === "folder" || hasValidEntryExtension(name, kind);
  const fileName = hasValidExt ? name : `${name}.${ext}`;
  const separator = parentPath.includes("\\") || /^[A-Za-z]:/.test(parentPath) ? "\\" : "/";
  return `${parentPath.replace(/[\\/]+$/, "")}${separator}${fileName}`;
}

export function relativePath(root: string | undefined, target: string): string {
  if (!root) return baseName(target);
  if (!isPathInsideWorkspace(root, target)) return target;
  const normRoot = stripVerbatimPrefixStr(root).replace(/[\\/]+$/, "").replaceAll("\\", "/");
  const normTarget = stripVerbatimPrefixStr(target).replaceAll("\\", "/");
  const rootSegCount = normRoot.split("/").filter(Boolean).length;
  const targetSegs = normTarget.split("/").filter(Boolean);
  return targetSegs.slice(rootSegCount).join("/");
}

export function normalizePathKey(path: string): string {
  const isVerbatimUnc = /^\\\\\?\\UNC[\\/]+/i.test(path);
  const unified = (
    isVerbatimUnc
      ? path.replace(/^\\\\\?\\UNC[\\/]+/i, "//")
      : path.replace(/^\\\\\?\\/, "")
  ).replace(/\\/g, "/");
  const hasUncPrefix = isVerbatimUnc || isUncPosixPrefix(unified);
  const collapsed = hasUncPrefix
    ? `//${unified.replace(/^\/+/, "").replace(/\/+/g, "/")}`
    : unified.replace(/\/+/g, "/");
  return collapsed.replace(/\/+$/, "").toLowerCase();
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
    // Only genuine single-slash POSIX root "/" qualifies; reject degenerate "//" and UNC targets
    return root === "/" && normTarget.startsWith("/") && !normTarget.startsWith("//") && normTarget.length > 1;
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
  const oldTrimmed = stripVerbatimPrefixStr(oldPath).replace(/[\\/]+$/, "");
  const cleanCandidate = stripVerbatimPrefixStr(candidatePath);
  const newTrimmed = newPath.replace(/[\\/]+$/, "");
  const oldSegCount = oldTrimmed.split(/[\\/]+/).filter(Boolean).length;
  // Walk segment-by-segment so Unicode case-length changes (e.g. İ -> i\u0307) never slice mid-segment
  const candLead =
    cleanCandidate.startsWith("\\\\") || isUncPosixPrefix(cleanCandidate)
      ? 2
      : cleanCandidate.startsWith("/")
        ? 1
        : 0;
  let pos = candLead;
  let seenSegs = 0;
  while (pos < cleanCandidate.length && seenSegs < oldSegCount) {
    while (pos < cleanCandidate.length && (cleanCandidate[pos] === "/" || cleanCandidate[pos] === "\\")) {
      pos += 1;
    }
    const segStart = pos;
    while (pos < cleanCandidate.length && cleanCandidate[pos] !== "/" && cleanCandidate[pos] !== "\\") {
      pos += 1;
    }
    if (pos > segStart) seenSegs += 1;
  }
  const suffix = cleanCandidate.slice(pos);
  return `${newTrimmed}${suffix}`;
}

export function breadcrumbSegments(root: string | undefined, target: string): string[] {
  return relativePath(root, target).split(/[\\/]+/).filter(Boolean);
}

function resolvePathFromBase(base: string, rel: string, separator: string): string {
  const isVerbatim = base.startsWith("\\\\?\\");
  const effectiveSep = isVerbatim ? "\\" : separator;
  const isUnc = base.startsWith("\\\\") || isUncPosixPrefix(base);
  const isPosixAbs = !isUnc && base.startsWith("/");
  const cleanBase = base.replace(/[\\/]+$/, "");
  const parts = (isUnc ? cleanBase.slice(2) : cleanBase)
    .split(/[\\/]+/)
    .filter(Boolean);
  const isExtendedUnc =
    isUnc && parts.length >= 2 && parts[0] === "?" && parts[1].toUpperCase() === "UNC";
  const minDepth = isExtendedUnc
    ? Math.min(4, parts.length)
    : isUnc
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
  if (isUnc) {
    const joined = `${effectiveSep}${effectiveSep}${parts.join(effectiveSep)}`;
    if (isVerbatim && parts.length === 2 && parts[0] === "?" && /^[A-Za-z]:$/.test(parts[1])) {
      return `${joined}\\`;
    }
    return joined;
  }
  if (isPosixAbs) return `/${parts.join("/")}`;
  const joined = parts.join(effectiveSep);
  if (/^[A-Za-z]:$/.test(joined)) return `${joined}${effectiveSep}`;
  return joined;
}

function normalizeAbsoluteRawPath(absRaw: string, separator: string): string {
  const driveMatch = /^([A-Za-z]:)(?:[\\/](.*))?$/.exec(absRaw);
  if (driveMatch) {
    return resolvePathFromBase(driveMatch[1], driveMatch[2] ?? "", separator);
  }
  if (absRaw.startsWith("\\\\") || isUncPosixPrefix(absRaw)) {
    const isVerbatim = absRaw.startsWith("\\\\?\\");
    const effectiveSep = isVerbatim ? "\\" : separator;
    const rest = absRaw.slice(2);
    const segs = rest.split(/[\\/]+/).filter(Boolean);
    if (segs.length >= 4 && segs[0] === "?" && segs[1].toUpperCase() === "UNC") {
      return resolvePathFromBase(
        `${effectiveSep}${effectiveSep}${segs.slice(0, 4).join(effectiveSep)}`,
        segs.slice(4).join("/"),
        effectiveSep,
      );
    }
    if (segs.length >= 2) {
      return resolvePathFromBase(
        `${effectiveSep}${effectiveSep}${segs[0]}${effectiveSep}${segs[1]}`,
        segs.slice(2).join("/"),
        effectiveSep,
      );
    }
    return `${effectiveSep}${effectiveSep}${segs.join(effectiveSep)}`;
  }
  if (absRaw.startsWith("/")) {
    return resolvePathFromBase("/", absRaw, "/");
  }
  return resolvePathFromBase("", absRaw, separator);
}

function decodeFileUriToAbsPath(uri: string, separator: string): string {
  const afterScheme = uri.replace(/^file:\/\//i, "");
  // RFC 8089: file:///D:/..., file:///Users/..., file://localhost/D:/..., file://server/share/...
  if (afterScheme.startsWith("/")) {
    const winDrive = /^\/([A-Za-z]:(?:[\\/].*)?)$/.exec(afterScheme);
    if (winDrive) return normalizeAbsoluteRawPath(winDrive[1], separator);
    return normalizeAbsoluteRawPath(afterScheme, "/");
  }
  const localhostMatch = /^localhost(\/.*)$/i.exec(afterScheme);
  if (localhostMatch) {
    const inner = localhostMatch[1];
    const winDrive = /^\/([A-Za-z]:(?:[\\/].*)?)$/.exec(inner);
    if (winDrive) return normalizeAbsoluteRawPath(winDrive[1], separator);
    return normalizeAbsoluteRawPath(inner, "/");
  }
  // Bare Windows drive `file://D:/...` (non-standard legacy form)
  if (/^[A-Za-z]:[\\/]/.test(afterScheme)) {
    return normalizeAbsoluteRawPath(afterScheme, separator);
  }
  // Network host `file://server/share/...` -> UNC path
  return normalizeAbsoluteRawPath(`//${afterScheme}`, separator);
}

export function resolveWorkspaceLink(
  currentPath: string,
  href: string,
  workspaceRoot?: string,
): string {
  const beforeFragment = href.startsWith("\\\\?\\")
    ? `\\\\?\\${href.slice(4).split(/[?#]/)[0]}`
    : href.split(/[?#]/)[0];
  let rawPath = beforeFragment;
  try {
    rawPath = decodeURIComponent(beforeFragment);
  } catch {
    // Keep raw path when percent-encoding is malformed (e.g., literal '%' in filename)
  }
  const separator = currentPath.includes("\\") || /^[A-Za-z]:/.test(currentPath) ? "\\" : "/";
  if (/^file:\/\//i.test(rawPath)) {
    return decodeFileUriToAbsPath(rawPath, separator);
  }
  if (/^[A-Za-z]:[\\/]/.test(rawPath)) {
    return normalizeAbsoluteRawPath(rawPath, "\\");
  }
  if (rawPath.startsWith("\\\\") || isUncPosixPrefix(rawPath)) {
    return normalizeAbsoluteRawPath(rawPath, separator);
  }
  const useWorkspaceBase =
    Boolean(workspaceRoot) &&
    rawPath.startsWith("/") &&
    isPathInsideWorkspace(workspaceRoot!, currentPath);
  if (rawPath.startsWith("/") && !useWorkspaceBase && currentPath.startsWith("/")) {
    return normalizeAbsoluteRawPath(rawPath, "/");
  }
  const baseDir = useWorkspaceBase ? workspaceRoot! : parentDir(currentPath);
  return resolvePathFromBase(baseDir, rawPath, separator);
}

export function relativePosixPath(fromFilePath: string, toFilePath: string): string {
  const fromDir = stripVerbatimPrefixStr(parentDir(fromFilePath))
    .replaceAll("\\", "/")
    .replace(/\/+$/, "");
  const toNorm = stripVerbatimPrefixStr(toFilePath).replaceAll("\\", "/");
  const fromParts = fromDir.split("/").filter(Boolean);
  const toParts = toNorm.split("/").filter(Boolean);

  const fromIsUnc = isUncPosixPrefix(fromDir);
  const toIsUnc = isUncPosixPrefix(toNorm);
  // Distinct UNC servers/shares or UNC vs non-UNC: cannot form relative path
  if (fromIsUnc || toIsUnc) {
    if (
      !fromIsUnc ||
      !toIsUnc ||
      fromParts.length < 2 ||
      toParts.length < 2 ||
      fromParts[0].toLowerCase() !== toParts[0].toLowerCase() ||
      fromParts[1].toLowerCase() !== toParts[1].toLowerCase()
    ) {
      return toNorm;
    }
  }

  const fromIsDrive = Boolean(
    fromParts[0] && !fromDir.startsWith("/") && /^[A-Za-z]:$/.test(fromParts[0]),
  );
  const toIsDrive = Boolean(
    toParts[0] && !toNorm.startsWith("/") && /^[A-Za-z]:$/.test(toParts[0]),
  );
  // Different Windows drives or drive vs non-drive: cannot form relative path
  if (
    (fromIsDrive || toIsDrive) &&
    (!fromIsDrive || !toIsDrive || fromParts[0].toLowerCase() !== toParts[0].toLowerCase())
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

  const withoutQuery = trimmed.startsWith("\\\\?\\")
    ? `\\\\?\\${trimmed.slice(4).split(/[?#]/)[0]}`
    : trimmed.split(/[?#]/)[0];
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
    resolved = decodeFileUriToAbsPath(decoded, separator);
  } else if (/^[A-Za-z]:[\\/]/.test(decoded)) {
    resolved = normalizeAbsoluteRawPath(decoded, separator);
  } else if (decoded.startsWith("\\\\") || isUncPosixPrefix(decoded)) {
    resolved = normalizeAbsoluteRawPath(decoded, separator);
  } else if (decoded.startsWith("/")) {
    resolved = resolvePathFromBase(workspaceRoot, decoded, separator);
  } else {
    resolved = resolvePathFromBase(parentDir(currentFilePath), decoded, separator);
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

export function filterFileTreeByExtensions(
  nodes: FileNode[],
  selectedExts: ReadonlySet<string>,
): FileNode[] {
  if (
    selectedExts.size >= ALL_FILE_SUB_EXTENSIONS.length &&
    ALL_FILE_SUB_EXTENSIONS.every((ext) => selectedExts.has(ext))
  ) {
    return nodes;
  }
  const filtered: FileNode[] = [];
  for (const node of nodes) {
    if (node.is_dir) {
      filtered.push({
        ...node,
        children: node.children ? filterFileTreeByExtensions(node.children, selectedExts) : [],
      });
    } else {
      const subExt = supportedFileSubExtension(node.path);
      if (subExt) {
        if (selectedExts.has(subExt)) filtered.push(node);
      } else if (
        node.extension &&
        FILE_KIND_EXTENSIONS[node.extension].some((ext) => selectedExts.has(ext))
      ) {
        filtered.push(node);
      }
    }
  }
  return filtered;
}

export function expandedPathsForFile(path: string): Set<string> {
  const isUnc = path.startsWith("\\\\") || isUncPosixPrefix(path);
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
