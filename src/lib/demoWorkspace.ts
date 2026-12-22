import type { FileKind, FileNode, SearchMatch, SearchOptions } from "../types/workspace";
import {
  isPathInsideWorkspace,
  isSameOrDescendantPath,
  isXlsxPath,
  normalizePathKey,
  parentDir,
  relativePath,
  rewriteMovedPath,
  samePath,
  supportedFileKind,
} from "./paths";
import { compileSearchRegex } from "./search";

export const DEMO_WORKSPACE_ROOT = "D:\\Documents\\Folio-Guide";

const demoFiles = new Map<string, string>([
  [
    `${DEMO_WORKSPACE_ROOT}\\README.md`,
    `# Folio 阅读工作台

欢迎体验焕然一新的 **Folio** —— 一款为本地文档而设计的极简桌面阅读与编辑工具。

> 好的工具应当安静退居幕后，把视觉焦点完整留给文字与数据。

## 核心能力

- **Markdown 出版级阅读**：支持纯源码、分栏对照与沉浸阅读三种模式，支持点击工作区相对链接，例如查看 [数据配置](./data/settings.json) 或 [季度报表](./data/metrics.csv)。
- **JSON 结构化编辑**：内置语法高亮、代码折叠、彩虹括号匹配，以及一键格式化、压缩、转义与校验。
- **CSV 交互表格**：支持表格视图与源码视图自由切换，支持排序、筛选、行内编辑与增删行。
- **多主题自适应**：提供 **纯净白**、**暖纸白** 与 **深邃暗** 三套完整精调主题，同步覆盖阅读区、代码高亮与数据表格。

## 排版与代码块示例

\`\`\`ts
export function greet(theme: "light" | "paper" | "dark") {
  return \`Reading comfortably in \${theme} mode.\`;
}
\`\`\`

| 格式 | 适用场景 | 特色体验 |
| --- | --- | --- |
| Markdown (\`.md\`) | 知识笔记、技术方案、说明文档 | GFM 渲染、沉浸阅读、本地链接跳转 |
| JSON (\`.json\`) | 配置文件、接口返回、结构化数据 | 折叠、彩虹括号、格式化/校验 |
| CSV (\`.csv\`) | 数据分析、清单、导出的表格 | 可编辑表格、筛选排序、规范化 |
| Text (\`.txt\`) | 日志、草稿、纯文本摘录 | 无干扰阅读排版与等宽字体控制 |
`,
  ],
  [
    `${DEMO_WORKSPACE_ROOT}\\notes\\reading-notes.txt`,
    `Folio 设计备忘录
====================

1. 留白优先：减少不必要的装饰线与霓虹渐变，用克制的对比度划分信息层级。
2. 白色与暖纸同样精致：不仅要支持深色，更要把纯净白与暖纸白做到久读不累。
3. 单窗口顺滑流转：从欢迎页进入工作区不再反复开关窗闪烁。
`,
  ],
  [
    `${DEMO_WORKSPACE_ROOT}\\data\\settings.json`,
    JSON.stringify(
      {
        app: "Folio",
        version: "0.5.0",
        appearance: {
          themes: ["light", "paper", "dark", "system"],
          defaultTheme: "system",
          typography: {
            fontFamily: "JetBrains Mono",
            fontSize: 14,
            lineHeight: 1.7,
          },
        },
        formats: ["markdown", "json", "csv", "text"],
        features: {
          singleWindowFlow: true,
          safeAtomicSave: true,
          workspaceSearch: true,
        },
      },
      null,
      2,
    ),
  ],
  [
    `${DEMO_WORKSPACE_ROOT}\\data\\metrics.csv`,
    `模块,格式,状态,评分,备注
Markdown 阅读器,.md,已完成,9.8,出版级排版与三视图切换
JSON 编辑器,.json,已完成,9.6,多主题语法高亮与彩虹括号
CSV 表格,.csv,已完成,9.5,AG Grid 同步三套主题
纯文本视图,.txt,已完成,9.4,无干扰等宽阅读体验
全局搜索,All,已完成,9.7,支持匹配高亮与单元格定位`,
  ],
]);

const demoDirs = new Set<string>([
  `${DEMO_WORKSPACE_ROOT}\\notes`,
  `${DEMO_WORKSPACE_ROOT}\\data`,
]);

function findDemoFileKey(path: string): string | undefined {
  if (demoFiles.has(path)) return path;
  for (const key of demoFiles.keys()) {
    if (samePath(key, path)) return key;
  }
  return undefined;
}

const WINDOWS_RESERVED_BASENAMES = new Set([
  "CON",
  "PRN",
  "AUX",
  "NUL",
  "COM1",
  "COM2",
  "COM3",
  "COM4",
  "COM5",
  "COM6",
  "COM7",
  "COM8",
  "COM9",
  "LPT1",
  "LPT2",
  "LPT3",
  "LPT4",
  "LPT5",
  "LPT6",
  "LPT7",
  "LPT8",
  "LPT9",
]);

function isValidDemoEntryName(name: string): boolean {
  const trimmed = name.trim();
  if (
    !trimmed ||
    trimmed !== name ||
    name === "." ||
    name === ".." ||
    name.endsWith(".") ||
    name.includes("/") ||
    name.includes("\\") ||
    name.includes(":") ||
    /[<>:"|?*\x00-\x1f\x7f-\x9f]/.test(name)
  ) {
    return false;
  }
  const stem = name.split(".")[0].trimEnd().toUpperCase();
  if (WINDOWS_RESERVED_BASENAMES.has(stem)) {
    return false;
  }
  return true;
}

export function isDemoMode(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("demo") === "1";
}

const MAX_DEMO_SEARCH_RESULTS = 500;

function hasDemoDirOrImplicit(dirPath: string): boolean {
  for (const dir of demoDirs) {
    if (isSameOrDescendantPath(dirPath, dir, true)) return true;
  }
  for (const filePath of demoFiles.keys()) {
    if (isPathInsideWorkspace(dirPath, filePath)) return true;
  }
  return false;
}

function hasTrailingDirSyntax(rawPath: string): boolean {
  return /[\\/]+$/.test(rawPath) || /(?:^|[\\/])\.$/.test(rawPath);
}

function normalizeDemoPath(path: string): string {
  const unified = path.replaceAll("/", "\\");
  if (/^\\\\\?\\UNC\\/i.test(unified)) {
    const rest = unified.slice(8).replace(/\\+/g, "\\").replace(/\\+$/, "");
    return `\\\\?\\UNC\\${rest}`;
  }
  if (unified.startsWith("\\\\?\\")) {
    const rest = unified.slice(4).replace(/\\+/g, "\\").replace(/\\+$/, "");
    return `\\\\?\\${rest}`;
  }
  const hasUncPrefix = unified.startsWith("\\\\") && !unified.startsWith("\\\\\\");
  const collapsed = hasUncPrefix
    ? `\\\\${unified.slice(2).replace(/\\+/g, "\\")}`
    : unified.replace(/\\+/g, "\\");
  return collapsed.replace(/\\+$/, "");
}

function validateDemoRelativeSegments(path: string): boolean {
  const norm = normalizeDemoPath(path);
  if (!isPathInsideWorkspace(DEMO_WORKSPACE_ROOT, norm)) return false;
  const rel = relativePath(DEMO_WORKSPACE_ROOT, norm);
  if (!rel) return false;
  return rel.split("/").every((seg) => isValidDemoEntryName(seg));
}

function hasDemoFileAncestor(normalizedPath: string): boolean {
  let cursor = parentDir(normalizedPath);
  while (
    cursor &&
    !samePath(cursor, DEMO_WORKSPACE_ROOT) &&
    isPathInsideWorkspace(DEMO_WORKSPACE_ROOT, cursor)
  ) {
    if (findDemoFileKey(cursor) !== undefined) return true;
    const next = parentDir(cursor);
    if (samePath(next, cursor)) break;
    cursor = next;
  }
  return false;
}

export function demoScanWorkspace(extensions: FileKind[]): FileNode[] {
  const allowed = new Set(extensions);
  const buildDir = (dirPath: string): FileNode[] => {
    const normDir = normalizeDemoPath(dirPath);
    const childDirsByKey = new Map<string, string>();
    const files: FileNode[] = [];

    for (const d of demoDirs) {
      const normD = normalizeDemoPath(d);
      if (!isPathInsideWorkspace(normDir, normD)) continue;
      const rest = relativePath(normDir, normD);
      if (!rest) continue;
      const firstSeg = rest.split("/")[0];
      const candidate = `${normDir}\\${firstSeg}`;
      const key = normalizePathKey(candidate);
      if (!childDirsByKey.has(key)) childDirsByKey.set(key, candidate);
    }

    for (const filePath of demoFiles.keys()) {
      const normF = normalizeDemoPath(filePath);
      if (!isPathInsideWorkspace(normDir, normF)) continue;
      const rest = relativePath(normDir, normF);
      if (!rest) continue;
      if (rest.includes("/")) {
        const sub = rest.split("/")[0];
        const candidate = `${normDir}\\${sub}`;
        const key = normalizePathKey(candidate);
        if (!childDirsByKey.has(key)) childDirsByKey.set(key, candidate);
        continue;
      }
      const kind = supportedFileKind(normF);
      if (kind && allowed.has(kind)) {
        files.push({
          name: rest,
          path: filePath,
          is_dir: false,
          extension: kind,
        });
      }
    }

    const dirNodes: FileNode[] = [...childDirsByKey.values()]
      .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))
      .map((path) => ({
        name: path.split("\\").at(-1) ?? path,
        path,
        is_dir: true,
        children: buildDir(path),
      }));

    files.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    return [...dirNodes, ...files];
  };

  return buildDir(DEMO_WORKSPACE_ROOT);
}

export function demoReadFile(path: string): string {
  const key = findDemoFileKey(path);
  if (key === undefined) {
    throw new Error(`Demo file not found: ${path}`);
  }
  return demoFiles.get(key) ?? "";
}

export function demoWriteFile(path: string, content: string): void {
  if (hasTrailingDirSyntax(path)) {
    throw new Error("Target file path must not end with a path separator or directory segment.");
  }
  const normalized = normalizeDemoPath(path);
  if (
    samePath(normalized, DEMO_WORKSPACE_ROOT) ||
    !isPathInsideWorkspace(DEMO_WORKSPACE_ROOT, normalized)
  ) {
    throw new Error("Cannot write outside the demo workspace.");
  }
  if (!validateDemoRelativeSegments(normalized)) {
    throw new Error("The path contains invalid characters or segments.");
  }
  if (hasDemoDirOrImplicit(normalized)) {
    throw new Error("Cannot write to a path that is an existing folder.");
  }
  if (hasDemoFileAncestor(normalized)) {
    throw new Error("Cannot write a file inside an existing file.");
  }
  if (isXlsxPath(normalized) || !supportedFileKind(normalized)) {
    throw new Error("Unsupported file format in demo workspace.");
  }
  const existingKey = findDemoFileKey(normalized);
  demoFiles.set(existingKey ?? normalized, content);
}

export function demoCreateEntry(path: string, isDir: boolean): void {
  if (!isDir && hasTrailingDirSyntax(path)) {
    throw new Error("Target file path must not end with a path separator or directory segment.");
  }
  const normalized = normalizeDemoPath(path);
  if (!validateDemoRelativeSegments(normalized)) {
    throw new Error("The name must not contain a path or invalid characters.");
  }
  if (hasDemoFileAncestor(normalized)) {
    throw new Error("Cannot create an entry inside an existing file.");
  }
  const parent = parentDir(normalized);
  if (!samePath(parent, DEMO_WORKSPACE_ROOT) && !hasDemoDirOrImplicit(parent)) {
    throw new Error("Parent directory does not exist.");
  }
  if (findDemoFileKey(normalized) !== undefined || hasDemoDirOrImplicit(normalized)) {
    throw new Error("A file or folder with this name already exists.");
  }
  if (isDir) {
    demoDirs.add(normalized);
  } else {
    if (isXlsxPath(normalized) || !supportedFileKind(normalized)) {
      throw new Error("Unsupported file format in demo workspace.");
    }
    demoFiles.set(normalized, "");
  }
}

export function demoRenameEntry(path: string, newName: string): string {
  if (!isValidDemoEntryName(newName)) {
    throw new Error("The new name must not contain a path or invalid characters.");
  }
  const normalized = normalizeDemoPath(path);
  const trimmedPath = normalized;
  if (
    samePath(trimmedPath, DEMO_WORKSPACE_ROOT) ||
    !isPathInsideWorkspace(DEMO_WORKSPACE_ROOT, trimmedPath) ||
    !validateDemoRelativeSegments(normalized)
  ) {
    throw new Error("Cannot rename the workspace root or paths outside the demo workspace.");
  }
  const parent = trimmedPath.split("\\").slice(0, -1).join("\\");
  const nextPath = parent ? `${parent}\\${newName}` : newName;
  const isCaseOnly = samePath(trimmedPath, nextPath);
  const matchedFileKey = findDemoFileKey(trimmedPath);
  if (matchedFileKey !== undefined) {
    if (hasTrailingDirSyntax(path)) {
      throw new Error("Target file path must not end with a path separator or directory segment.");
    }
    if (isXlsxPath(nextPath) || !supportedFileKind(nextPath)) {
      throw new Error("Unsupported file format in demo workspace.");
    }
    if (!isCaseOnly && (findDemoFileKey(nextPath) !== undefined || hasDemoDirOrImplicit(nextPath))) {
      throw new Error("A file or folder with this name already exists.");
    }
    const val = demoFiles.get(matchedFileKey) ?? "";
    demoFiles.delete(matchedFileKey);
    demoFiles.set(nextPath, val);
    return nextPath;
  }

  if (!hasDemoDirOrImplicit(trimmedPath)) {
    throw new Error("The target file or folder does not exist.");
  }
  if (!isCaseOnly && (findDemoFileKey(nextPath) !== undefined || hasDemoDirOrImplicit(nextPath))) {
    throw new Error("A file or folder with this name already exists.");
  }

  const movedFiles: Array<[string, string]> = [];
  for (const [filePath, content] of [...demoFiles.entries()]) {
    if (isSameOrDescendantPath(trimmedPath, filePath, true)) {
      demoFiles.delete(filePath);
      movedFiles.push([rewriteMovedPath(filePath, trimmedPath, nextPath, true), content]);
    }
  }
  for (const [movedPath, content] of movedFiles) {
    demoFiles.set(movedPath, content);
  }

  const movedDirs: string[] = [];
  for (const dir of [...demoDirs]) {
    if (isSameOrDescendantPath(trimmedPath, dir, true)) {
      demoDirs.delete(dir);
      movedDirs.push(rewriteMovedPath(dir, trimmedPath, nextPath, true));
    }
  }
  if ((movedDirs.length > 0 || movedFiles.length > 0) && !movedDirs.some((dir) => samePath(dir, nextPath))) {
    movedDirs.push(nextPath);
  }
  for (const dir of movedDirs) demoDirs.add(dir);

  return nextPath;
}

export function demoDeleteEntry(path: string): void {
  const normalized = normalizeDemoPath(path);
  if (
    samePath(normalized, DEMO_WORKSPACE_ROOT) ||
    !isPathInsideWorkspace(DEMO_WORKSPACE_ROOT, normalized) ||
    !validateDemoRelativeSegments(normalized)
  ) {
    throw new Error("Cannot delete the workspace root or paths outside the demo workspace.");
  }
  const matchedFileKey = findDemoFileKey(normalized);
  if (matchedFileKey !== undefined) {
    if (hasTrailingDirSyntax(path)) {
      throw new Error("Target file path must not end with a path separator or directory segment.");
    }
    demoFiles.delete(matchedFileKey);
    return;
  }
  if (!hasDemoDirOrImplicit(normalized)) {
    throw new Error("The target file or folder does not exist.");
  }
  for (const dir of [...demoDirs]) {
    if (isSameOrDescendantPath(normalized, dir, true)) {
      demoDirs.delete(dir);
    }
  }
  for (const filePath of [...demoFiles.keys()]) {
    if (isSameOrDescendantPath(normalized, filePath, true)) {
      demoFiles.delete(filePath);
    }
  }
}

export function demoSearchWorkspace(
  extensions: FileKind[],
  query: string,
  options?: Partial<SearchOptions>,
): SearchMatch[] {
  if (!query.trim()) return [];
  const { regex, error } = compileSearchRegex(query, options);
  if (error) {
    throw new Error(`Invalid regular expression: ${error}`);
  }
  if (!regex) return [];
  const allowed = new Set(extensions);
  const matches: SearchMatch[] = [];
  const sortedEntries = [...demoFiles.entries()].sort((a, b) =>
    a[0].toLowerCase().localeCompare(b[0].toLowerCase()),
  );
  for (const [path, content] of sortedEntries) {
    if (matches.length >= MAX_DEMO_SEARCH_RESULTS) break;
    if (isXlsxPath(path)) continue;
    const kind = supportedFileKind(path);
    if (!kind || !allowed.has(kind)) continue;
    const lines = content.split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      regex.lastIndex = 0;
      if (regex.test(lines[index])) {
        matches.push({ path, line: index + 1, text: lines[index] });
        if (matches.length >= MAX_DEMO_SEARCH_RESULTS) break;
      }
    }
  }
  return matches;
}
