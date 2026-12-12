import type { FileKind, FileNode, SearchMatch, SearchOptions } from "../types/workspace";
import { isSameOrDescendantPath, rewriteMovedPath, samePath } from "./paths";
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

function inferKind(path: string): FileKind | undefined {
  const ext = path.split(".").pop()?.toLowerCase();
  if (ext === "md") return "md";
  if (ext === "json") return "json";
  if (ext === "txt") return "text";
  if (ext === "csv") return "csv";
  return undefined;
}

export function isDemoMode(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("demo") === "1";
}

export function demoScanWorkspace(extensions: FileKind[]): FileNode[] {
  const allowed = new Set(extensions);
  const buildDir = (dirPath: string): FileNode[] => {
    const prefix = `${dirPath}\\`;
    const childDirs = new Set<string>();
    const files: FileNode[] = [];

    for (const d of demoDirs) {
      if (d.startsWith(prefix)) {
        const rest = d.slice(prefix.length);
        if (!rest.includes("\\")) childDirs.add(d);
      }
    }

    for (const filePath of demoFiles.keys()) {
      if (!filePath.startsWith(prefix)) continue;
      const rest = filePath.slice(prefix.length);
      if (rest.includes("\\")) {
        const sub = rest.split("\\")[0];
        childDirs.add(`${dirPath}\\${sub}`);
        continue;
      }
      const kind = inferKind(filePath);
      if (kind && allowed.has(kind)) {
        files.push({
          name: rest,
          path: filePath,
          is_dir: false,
          extension: kind,
        });
      }
    }

    const dirNodes: FileNode[] = [...childDirs]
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
  const content = demoFiles.get(path);
  if (content === undefined) {
    throw new Error(`Demo file not found: ${path}`);
  }
  return content;
}

export function demoWriteFile(path: string, content: string): void {
  demoFiles.set(path, content);
}

export function demoCreateEntry(path: string, isDir: boolean): void {
  if (isDir) demoDirs.add(path);
  else demoFiles.set(path, "");
}

export function demoRenameEntry(path: string, newName: string): string {
  const sep = path.includes("/") && !path.includes("\\") ? "/" : "\\";
  const parent = path.split(/[\\/]/).slice(0, -1).join(sep);
  const nextPath = parent ? `${parent}${sep}${newName}` : newName;
  const matchedFileKey = demoFiles.has(path)
    ? path
    : [...demoFiles.keys()].find((key) => samePath(key, path));
  if (matchedFileKey !== undefined) {
    const val = demoFiles.get(matchedFileKey) ?? "";
    demoFiles.delete(matchedFileKey);
    demoFiles.set(nextPath, val);
    return nextPath;
  }

  const movedFiles: Array<[string, string]> = [];
  for (const [filePath, content] of [...demoFiles.entries()]) {
    if (isSameOrDescendantPath(path, filePath, true)) {
      demoFiles.delete(filePath);
      movedFiles.push([rewriteMovedPath(filePath, path, nextPath, true), content]);
    }
  }
  for (const [movedPath, content] of movedFiles) {
    demoFiles.set(movedPath, content);
  }

  const movedDirs: string[] = [];
  for (const dir of [...demoDirs]) {
    if (isSameOrDescendantPath(path, dir, true)) {
      demoDirs.delete(dir);
      movedDirs.push(rewriteMovedPath(dir, path, nextPath, true));
    }
  }
  if (movedDirs.length === 0 && movedFiles.length > 0) {
    movedDirs.push(nextPath);
  }
  for (const dir of movedDirs) demoDirs.add(dir);

  return nextPath;
}

export function demoDeleteEntry(path: string): void {
  const matchedFileKey = demoFiles.has(path)
    ? path
    : [...demoFiles.keys()].find((key) => samePath(key, path));
  if (matchedFileKey !== undefined) {
    demoFiles.delete(matchedFileKey);
    return;
  }
  for (const dir of [...demoDirs]) {
    if (isSameOrDescendantPath(path, dir, true)) {
      demoDirs.delete(dir);
    }
  }
  for (const filePath of [...demoFiles.keys()]) {
    if (isSameOrDescendantPath(path, filePath, true)) {
      demoFiles.delete(filePath);
    }
  }
}

export function demoSearchWorkspace(
  extensions: FileKind[],
  query: string,
  options?: Partial<SearchOptions>,
): SearchMatch[] {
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
    const kind = inferKind(path);
    if (!kind || !allowed.has(kind)) continue;
    content.split(/\r?\n/).forEach((line, index) => {
      regex.lastIndex = 0;
      if (regex.test(line)) {
        matches.push({ path, line: index + 1, text: line });
      }
    });
  }
  return matches;
}
