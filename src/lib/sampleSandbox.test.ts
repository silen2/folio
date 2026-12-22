import { describe, expect, it } from "vitest";
import type { Locale } from "../types/workspace";
import {
  SANDBOX_PROPERTIES_PATH,
  SANDBOX_SAMPLE_PATHS,
  SANDBOX_WORKSPACE_ROOT,
  getSandboxSamplePath,
  initSandboxWorkspace,
  isSandboxFileModified,
  isVirtualSandboxPath,
  sandboxCreateEntry,
  sandboxDeleteEntry,
  sandboxReadFile,
  sandboxRenameEntry,
  sandboxScanWorkspace,
  sandboxSearchWorkspace,
  sandboxWriteFile,
} from "./sampleSandbox";
import {
  DEMO_WORKSPACE_ROOT,
  demoCreateEntry,
  demoDeleteEntry,
  demoReadFile,
  demoRenameEntry,
  demoScanWorkspace,
  demoSearchWorkspace,
  demoWriteFile,
} from "./demoWorkspace";
import { parseCsvTable } from "./csv";
import { detectGodotLocalizationCsv } from "./csvWorkbench";
import { analyzeLogLines, parseKeyValueConfig } from "./plainTextAnalysis";
import { ALL_FILE_KINDS } from "./paths";

const LOCALES: Locale[] = ["zh-CN", "en-US", "ja-JP", "ko-KR"];

describe("Virtual Sample Sandbox (4-language showcase)", () => {
  it("isolates virtual sandbox paths from real OS paths", () => {
    expect(isVirtualSandboxPath(SANDBOX_WORKSPACE_ROOT)).toBe(true);
    expect(isVirtualSandboxPath(getSandboxSamplePath("md"))).toBe(true);
    expect(isVirtualSandboxPath(SANDBOX_PROPERTIES_PATH)).toBe(true);
    expect(isVirtualSandboxPath("D:\\real\\project")).toBe(false);
    expect(isVirtualSandboxPath("/Users/dev/notes")).toBe(false);
    expect(isVirtualSandboxPath(undefined)).toBe(false);
  });

  it("generates valid localized showcase files for all 4 locales", () => {
    for (const locale of LOCALES) {
      initSandboxWorkspace(locale, { forceReset: true });

      const tree = sandboxScanWorkspace(ALL_FILE_KINDS);
      expect(tree.map((n) => n.name)).toEqual([
        "welcome.md",
        "dialogue.json",
        "showcase.csv",
        "server.log",
        "app.properties",
      ]);

      // Markdown sample contains Frontmatter, Callout, Mermaid, and KaTeX
      const md = sandboxReadFile(SANDBOX_SAMPLE_PATHS.md);
      expect(md).toContain("---");
      expect(md).toContain("[!TIP]");
      expect(md).toContain("```mermaid");
      expect(md).toContain("$E = mc^2$");

      // JSON sample parses cleanly and contains uniform items + Godot dialogue nodes
      const jsonObj = JSON.parse(sandboxReadFile(SANDBOX_SAMPLE_PATHS.json));
      expect(Array.isArray(jsonObj.items)).toBe(true);
      expect(jsonObj.items.length).toBeGreaterThanOrEqual(3);
      expect(jsonObj.dialogue?.nodes?.[0]?.text_key).toBe("DLG_WELCOME");

      // CSV sample triggers Godot localization, preserves 19-digit Snowflake ID, and has NULL cell
      const csvTable = parseCsvTable(sandboxReadFile(SANDBOX_SAMPLE_PATHS.csv), true, locale);
      expect(detectGodotLocalizationCsv(csvTable).isLocalization).toBe(true);
      expect(csvTable.rows[0].column_1).toBe("1829304819203847169");
      expect(csvTable.rows.some((r) => r.column_2 === "NULL")).toBe(true);

      // Log sample contains severity levels and a collapsible Java stack trace
      const logAnalysis = analyzeLogLines(sandboxReadFile(SANDBOX_SAMPLE_PATHS.text), {
        query: "",
        excludeQuery: "",
        regex: false,
        caseSensitive: false,
        levels: new Set(),
        contextLines: 0,
        collapseStacks: true,
      });
      expect(logAnalysis.counts.error).toBeGreaterThanOrEqual(1);
      expect(logAnalysis.counts.warn).toBeGreaterThanOrEqual(1);
      expect(logAnalysis.items.some((item) => item.kind === "stack-group")).toBe(true);

      // Properties sample contains Java \uXXXX escapes decoded cleanly by KV inspector
      const sections = parseKeyValueConfig(sandboxReadFile(SANDBOX_PROPERTIES_PATH));
      const allEntries = sections.flatMap((s) => s.entries);
      const greeting = allEntries.find((e) => e.key === "app.greeting");
      expect(greeting).toBeDefined();
      expect(greeting!.hasUnicodeEscape).toBe(true);
      expect(greeting!.decodedValue).not.toContain("\\u");
    }
  });

  it("preserves user edits on locale switch until forceReset is invoked", () => {
    initSandboxWorkspace("zh-CN", { forceReset: true });
    const mdPath = getSandboxSamplePath("md");
    const jsonPath = getSandboxSamplePath("json");

    sandboxWriteFile(mdPath, "# My Custom Sandbox Note");
    expect(isSandboxFileModified(mdPath)).toBe(true);
    expect(isSandboxFileModified(jsonPath)).toBe(false);

    const updated = initSandboxWorkspace("en-US");
    expect(updated).not.toContain(mdPath);
    expect(updated).toContain(jsonPath);
    expect(sandboxReadFile(mdPath)).toBe("# My Custom Sandbox Note");
    expect(sandboxReadFile(jsonPath)).toContain("Switch between Code / Tree / Table");

    initSandboxWorkspace("en-US", { forceReset: true });
    expect(isSandboxFileModified(mdPath)).toBe(false);
    expect(sandboxReadFile(mdPath)).toContain("Welcome to Folio Showcase");
  });

  it("hardens sandbox root rename, file-as-parent creation, and Unicode case-expanding folder renames", () => {
    initSandboxWorkspace("en-US", { forceReset: true });

    // 1. Reject renaming the workspace root itself or paths outside the sandbox
    expect(() => sandboxRenameEntry(SANDBOX_WORKSPACE_ROOT, "Hijacked")).toThrow();
    expect(() => sandboxRenameEntry(`${SANDBOX_WORKSPACE_ROOT}/`, "Hijacked")).toThrow();
    expect(() => sandboxRenameEntry(SANDBOX_WORKSPACE_ROOT.toLowerCase(), "Hijacked")).toThrow();
    expect(() => sandboxRenameEntry("Other-Workspace/a.md", "b.md")).toThrow();
    expect(sandboxReadFile(SANDBOX_SAMPLE_PATHS.md)).toContain("Welcome to Folio Showcase");

    // 2. Reject creating a file or folder whose parent/ancestor is an existing regular file
    expect(() => sandboxCreateEntry(`${SANDBOX_SAMPLE_PATHS.md}/child.md`, false)).toThrow();
    expect(() => sandboxCreateEntry(`${SANDBOX_SAMPLE_PATHS.md}/sub`, true)).toThrow();
    expect(() => sandboxCreateEntry(`${SANDBOX_SAMPLE_PATHS.md}/sub/deep.md`, false)).toThrow();
    expect(() =>
      sandboxCreateEntry(`${SANDBOX_WORKSPACE_ROOT}/WELCOME.MD/case-child.md`, false),
    ).toThrow();

    // 3. Unicode case-expanding directory name (`İ` -> `i\u0307`) scans & renames without slicing mid-segment
    const unicodeDir = `${SANDBOX_WORKSPACE_ROOT}/İdocs`;
    const unicodeSub = `${unicodeDir}/sub`;
    const unicodeFile = `${unicodeSub}/notes.md`;
    sandboxCreateEntry(unicodeDir, true);
    sandboxCreateEntry(unicodeSub, true);
    sandboxCreateEntry(unicodeFile, false);
    sandboxWriteFile(unicodeFile, "# Turkish dotted I");

    const treeBefore = sandboxScanWorkspace(ALL_FILE_KINDS);
    const dirNode = treeBefore.find((n) => n.name === "İdocs");
    expect(dirNode?.is_dir).toBe(true);
    const subNode = dirNode?.children?.find((n) => n.name === "sub");
    expect(subNode?.is_dir).toBe(true);
    expect(subNode?.children?.map((n) => n.name)).toEqual(["notes.md"]);

    // Rename using decomposed lowercase alias (`i\u0307docs`) to verify segment-safe rewriting
    const renamedDir = sandboxRenameEntry(`${SANDBOX_WORKSPACE_ROOT}/i\u0307docs`, "renamed-docs");
    expect(renamedDir).toBe(`${SANDBOX_WORKSPACE_ROOT}/renamed-docs`);
    expect(sandboxReadFile(`${SANDBOX_WORKSPACE_ROOT}/renamed-docs/sub/notes.md`)).toBe(
      "# Turkish dotted I",
    );
    const treeAfter = sandboxScanWorkspace(ALL_FILE_KINDS);
    const movedNode = treeAfter.find((n) => n.name === "renamed-docs");
    expect(movedNode?.children?.[0]?.name).toBe("sub");
    expect(movedNode?.children?.[0]?.children?.[0]?.name).toBe("notes.md");

    // Restore clean sandbox state
    initSandboxWorkspace("en-US", { forceReset: true });
  });

  it("hardens demo workspace scan for Unicode case-expanding dirs, root rename, and file-as-parent creation", () => {
    const unicodeDir = `${DEMO_WORKSPACE_ROOT}\\İdocs`;
    const unicodeSub = `${unicodeDir}\\sub`;
    const unicodeFile = `${unicodeDir}\\note.md`;
    const unicodeNestedFile = `${unicodeSub}\\guide.md`;
    try {
      // 1. Reject renaming demo workspace root (must not wipe existing files)
      expect(() => demoRenameEntry(DEMO_WORKSPACE_ROOT, "Wiped")).toThrow();
      expect(() => demoRenameEntry(`${DEMO_WORKSPACE_ROOT}\\`, "Wiped")).toThrow();
      expect(() => demoRenameEntry(DEMO_WORKSPACE_ROOT.toLowerCase(), "Wiped")).toThrow();
      expect(demoReadFile(`${DEMO_WORKSPACE_ROOT}\\README.md`)).toContain("Folio");

      // 2. Reject creating files or folders under an existing regular file
      expect(() => demoCreateEntry(`${DEMO_WORKSPACE_ROOT}\\README.md\\child.md`, false)).toThrow();
      expect(() => demoCreateEntry(`${DEMO_WORKSPACE_ROOT}\\README.md\\sub`, true)).toThrow();
      expect(() =>
        demoCreateEntry(`${DEMO_WORKSPACE_ROOT}\\readme.md\\deep\\child.md`, false),
      ).toThrow();

      // 3. demoScanWorkspace preserves full child names under `İdocs` (`İ`.toLowerCase().length === 2)
      demoCreateEntry(unicodeDir, true);
      demoCreateEntry(unicodeSub, true);
      demoCreateEntry(unicodeFile, false);
      demoCreateEntry(unicodeNestedFile, false);
      demoWriteFile(unicodeFile, "# Hello");
      demoWriteFile(unicodeNestedFile, "# Nested");

      const tree = demoScanWorkspace(ALL_FILE_KINDS);
      const idocsNode = tree.find((n) => n.name === "İdocs");
      expect(idocsNode?.is_dir).toBe(true);
      expect(idocsNode?.children?.map((n) => n.name)).toEqual(["sub", "note.md"]);
      const subNode = idocsNode?.children?.find((n) => n.name === "sub");
      expect(subNode?.children?.map((n) => n.name)).toEqual(["guide.md"]);
    } finally {
      demoDeleteEntry(unicodeDir);
    }
  });

  it("prevents ghost nested dirs, enforces implicit-parent collisions, and guards write/delete in sandbox", () => {
    initSandboxWorkspace("en-US", { forceReset: true });

    // 1. Nested explicit directory `parent/child` stays visible after sibling file in `parent/` is deleted
    const parentDirPath = `${SANDBOX_WORKSPACE_ROOT}/parent`;
    const childDirPath = `${parentDirPath}/child`;
    const siblingFile = `${parentDirPath}/temp.md`;
    expect(() => sandboxCreateEntry(childDirPath, true)).toThrow();
    sandboxWriteFile(siblingFile, "# temp");
    sandboxCreateEntry(childDirPath, true);
    sandboxDeleteEntry(siblingFile);

    const treeAfterDelete = sandboxScanWorkspace(ALL_FILE_KINDS);
    const parentNode = treeAfterDelete.find((n) => n.name === "parent");
    expect(parentNode?.is_dir).toBe(true);
    expect(parentNode?.children?.map((n) => n.name)).toEqual(["child"]);

    // 2. Implicit parent directory `parent` blocks file/dir collisions & colliding renames
    expect(() => sandboxCreateEntry(parentDirPath, false)).toThrow();
    expect(() => sandboxCreateEntry(parentDirPath, true)).toThrow();
    expect(() => sandboxWriteFile(parentDirPath, "overwrite dir")).toThrow();
    const otherDir = `${SANDBOX_WORKSPACE_ROOT}/other`;
    sandboxCreateEntry(otherDir, true);
    expect(() => sandboxRenameEntry(otherDir, "parent")).toThrow();

    // 3. Renaming implicit parent directory `parent` moves nested explicit directory `parent/child`
    const renamedParent = sandboxRenameEntry(parentDirPath, "renamed-parent");
    expect(renamedParent).toBe(`${SANDBOX_WORKSPACE_ROOT}/renamed-parent`);
    const treeAfterRename = sandboxScanWorkspace(ALL_FILE_KINDS);
    expect(treeAfterRename.some((n) => n.name === "parent")).toBe(false);
    const renamedNode = treeAfterRename.find((n) => n.name === "renamed-parent");
    expect(renamedNode?.is_dir).toBe(true);
    expect(renamedNode?.children?.map((n) => n.name)).toEqual(["child"]);

    // 4. sandboxWriteFile rejects root, outside paths, traversal, existing dirs, and file-as-ancestor paths
    expect(() => sandboxWriteFile(SANDBOX_WORKSPACE_ROOT, "boom")).toThrow();
    expect(() => sandboxWriteFile(`${SANDBOX_WORKSPACE_ROOT}/`, "boom")).toThrow();
    expect(() => sandboxWriteFile("Other-Workspace/escape.md", "boom")).toThrow();
    expect(() => sandboxWriteFile(`${SANDBOX_WORKSPACE_ROOT}/../escape.md`, "boom")).toThrow();
    expect(() => sandboxWriteFile(`${renamedParent}/child`, "dir collision")).toThrow();
    expect(() => sandboxWriteFile(`${SANDBOX_SAMPLE_PATHS.md}/inside.md`, "file parent")).toThrow();
    expect(() =>
      sandboxWriteFile(`${SANDBOX_SAMPLE_PATHS.md}/deep/inside.md`, "file ancestor"),
    ).toThrow();

    // 5. sandboxDeleteEntry rejects deleting workspace root or paths outside workspace without wiping files
    expect(() => sandboxDeleteEntry(SANDBOX_WORKSPACE_ROOT)).toThrow();
    expect(() => sandboxDeleteEntry(`${SANDBOX_WORKSPACE_ROOT}/`)).toThrow();
    expect(() => sandboxDeleteEntry(SANDBOX_WORKSPACE_ROOT.toLowerCase())).toThrow();
    expect(() => sandboxDeleteEntry("Other-Workspace/file.md")).toThrow();
    expect(sandboxReadFile(SANDBOX_SAMPLE_PATHS.md)).toContain("Welcome to Folio Showcase");

    initSandboxWorkspace("en-US", { forceReset: true });
  });

  it("prevents ghost nested dirs, enforces implicit-parent collisions, and guards write/delete in demo workspace", () => {
    const parentDirPath = `${DEMO_WORKSPACE_ROOT}\\r15_parent`;
    const childDirPath = `${parentDirPath}\\child`;
    const siblingFile = `${parentDirPath}\\temp.md`;
    const otherDir = `${DEMO_WORKSPACE_ROOT}\\r15_other`;
    const renamedParent = `${DEMO_WORKSPACE_ROOT}\\r15_renamed`;
    try {
      // 1. Nested explicit directory `r15_parent\child` stays visible after sibling file is deleted
      expect(() => demoCreateEntry(childDirPath, true)).toThrow();
      demoWriteFile(siblingFile, "# temp");
      demoCreateEntry(childDirPath, true);
      demoDeleteEntry(siblingFile);

      const treeAfterDelete = demoScanWorkspace(ALL_FILE_KINDS);
      const parentNode = treeAfterDelete.find((n) => n.name === "r15_parent");
      expect(parentNode?.is_dir).toBe(true);
      expect(parentNode?.children?.map((n) => n.name)).toEqual(["child"]);

      // 2. Implicit parent directory blocks file/dir collisions & colliding renames
      expect(() => demoCreateEntry(parentDirPath, false)).toThrow();
      expect(() => demoCreateEntry(parentDirPath, true)).toThrow();
      expect(() => demoWriteFile(parentDirPath, "overwrite dir")).toThrow();
      demoCreateEntry(otherDir, true);
      expect(() => demoRenameEntry(otherDir, "r15_parent")).toThrow();

      // 3. Renaming implicit parent moves nested explicit directory
      expect(demoRenameEntry(parentDirPath, "r15_renamed")).toBe(renamedParent);
      const treeAfterRename = demoScanWorkspace(ALL_FILE_KINDS);
      expect(treeAfterRename.some((n) => n.name === "r15_parent")).toBe(false);
      const renamedNode = treeAfterRename.find((n) => n.name === "r15_renamed");
      expect(renamedNode?.is_dir).toBe(true);
      expect(renamedNode?.children?.map((n) => n.name)).toEqual(["child"]);

      // 4. demoWriteFile rejects root, outside paths, traversal, existing dirs, and file-as-ancestor paths
      expect(() => demoWriteFile(DEMO_WORKSPACE_ROOT, "boom")).toThrow();
      expect(() => demoWriteFile(`${DEMO_WORKSPACE_ROOT}\\`, "boom")).toThrow();
      expect(() => demoWriteFile("C:\\Outside\\escape.md", "boom")).toThrow();
      expect(() => demoWriteFile(`${DEMO_WORKSPACE_ROOT}\\..\\escape.md`, "boom")).toThrow();
      expect(() => demoWriteFile(`${renamedParent}\\child`, "dir collision")).toThrow();
      expect(() => demoWriteFile(`${DEMO_WORKSPACE_ROOT}\\README.md\\inside.md`, "boom")).toThrow();
      expect(() =>
        demoWriteFile(`${DEMO_WORKSPACE_ROOT}\\README.md\\sub\\deep.md`, "boom"),
      ).toThrow();

      // 5. demoDeleteEntry rejects deleting workspace root or paths outside workspace without wiping files
      expect(() => demoDeleteEntry(DEMO_WORKSPACE_ROOT)).toThrow();
      expect(() => demoDeleteEntry(`${DEMO_WORKSPACE_ROOT}\\`)).toThrow();
      expect(() => demoDeleteEntry(DEMO_WORKSPACE_ROOT.toLowerCase())).toThrow();
      expect(() => demoDeleteEntry("D:\\Documents")).toThrow();
      expect(() => demoDeleteEntry("C:\\Outside\\file.md")).toThrow();
      expect(demoReadFile(`${DEMO_WORKSPACE_ROOT}\\README.md`)).toContain("Folio");
    } finally {
      for (const cleanupTarget of [parentDirPath, renamedParent, otherDir]) {
        try {
          demoDeleteEntry(cleanupTarget);
        } catch {
          // ignore if already removed
        }
      }
    }
  });

  it("enforces file-format allowlists on writes and collapses repeated separators in sandbox & demo workspaces", () => {
    initSandboxWorkspace("en-US", { forceReset: true });

    // 1. P2-1: sandboxWriteFile rejects .xlsx and unsupported extensions
    for (const badPath of [
      `${SANDBOX_WORKSPACE_ROOT}/book.xlsx`,
      `${SANDBOX_WORKSPACE_ROOT}/REPORT.XLSX`,
      `${SANDBOX_WORKSPACE_ROOT}/evil.exe`,
      `${SANDBOX_WORKSPACE_ROOT}/image.png`,
      `${SANDBOX_WORKSPACE_ROOT}/.env.bat`,
      `${SANDBOX_WORKSPACE_ROOT}/Makefile`,
    ]) {
      expect(() => sandboxWriteFile(badPath, "BLOCKED_TOKEN_R16")).toThrow();
    }
    expect(sandboxSearchWorkspace(ALL_FILE_KINDS, "BLOCKED_TOKEN_R16")).toEqual([]);
    expect(
      sandboxScanWorkspace(ALL_FILE_KINDS).some((n) =>
        ["book.xlsx", "REPORT.XLSX", "evil.exe", "image.png", ".env.bat", "Makefile"].includes(
          n.name,
        ),
      ),
    ).toBe(false);

    // 2. P2-2: sandbox collapses repeated internal separators and prevents duplicate entries
    expect(() => sandboxCreateEntry(`${SANDBOX_WORKSPACE_ROOT}//welcome.md`, false)).toThrow();
    expect(() => sandboxCreateEntry(`${SANDBOX_WORKSPACE_ROOT}\\\\welcome.md`, false)).toThrow();

    sandboxWriteFile(`${SANDBOX_WORKSPACE_ROOT}//welcome.md`, "# Updated via double slash");
    expect(sandboxReadFile(`${SANDBOX_WORKSPACE_ROOT}/welcome.md`)).toBe(
      "# Updated via double slash",
    );
    expect(sandboxReadFile(`${SANDBOX_WORKSPACE_ROOT}//welcome.md`)).toBe(
      "# Updated via double slash",
    );
    const welcomeNodes = sandboxScanWorkspace(ALL_FILE_KINDS).filter(
      (n) => n.name === "welcome.md",
    );
    expect(welcomeNodes).toHaveLength(1);

    sandboxWriteFile(`${SANDBOX_WORKSPACE_ROOT}//r16_sub///draft.md`, "R16_NESTED_TOKEN");
    expect(() =>
      sandboxCreateEntry(`${SANDBOX_WORKSPACE_ROOT}/r16_sub/draft.md`, false),
    ).toThrow();
    const renamedSandbox = sandboxRenameEntry(
      `${SANDBOX_WORKSPACE_ROOT}//r16_sub///draft.md`,
      "final.md",
    );
    expect(renamedSandbox).toBe(`${SANDBOX_WORKSPACE_ROOT}/r16_sub/final.md`);
    expect(sandboxReadFile(`${SANDBOX_WORKSPACE_ROOT}//r16_sub//final.md`)).toBe(
      "R16_NESTED_TOKEN",
    );
    expect(sandboxSearchWorkspace(ALL_FILE_KINDS, "R16_NESTED_TOKEN")).toHaveLength(1);
    sandboxDeleteEntry(`${SANDBOX_WORKSPACE_ROOT}//r16_sub//final.md`);
    expect(() => sandboxReadFile(`${SANDBOX_WORKSPACE_ROOT}/r16_sub/final.md`)).toThrow();

    initSandboxWorkspace("en-US", { forceReset: true });

    // 3. P2-1 & P2-2 in demoWorkspace
    const originalReadme = demoReadFile(`${DEMO_WORKSPACE_ROOT}\\README.md`);
    const demoSubDir = `${DEMO_WORKSPACE_ROOT}\\r16_demo_sub`;
    try {
      for (const badPath of [
        `${DEMO_WORKSPACE_ROOT}\\book.xlsx`,
        `${DEMO_WORKSPACE_ROOT}\\REPORT.XLSX`,
        `${DEMO_WORKSPACE_ROOT}\\evil.exe`,
        `${DEMO_WORKSPACE_ROOT}\\shot.png`,
        `${DEMO_WORKSPACE_ROOT}\\.env.bat`,
        `${DEMO_WORKSPACE_ROOT}\\Makefile`,
      ]) {
        expect(() => demoWriteFile(badPath, "DEMO_BLOCKED_R16")).toThrow();
      }
      expect(demoSearchWorkspace(ALL_FILE_KINDS, "DEMO_BLOCKED_R16")).toEqual([]);

      // Duplicate detection & in-place update with repeated backslashes
      expect(() => demoCreateEntry(`${DEMO_WORKSPACE_ROOT}\\\\README.md`, false)).toThrow();
      expect(() => demoCreateEntry(`${DEMO_WORKSPACE_ROOT}//README.md`, false)).toThrow();
      demoWriteFile(`${DEMO_WORKSPACE_ROOT}\\\\README.md`, "X");
      expect(demoReadFile(`${DEMO_WORKSPACE_ROOT}\\README.md`)).toBe("X");
      expect(demoReadFile(`${DEMO_WORKSPACE_ROOT}\\\\README.md`)).toBe("X");
      const readmeNodes = demoScanWorkspace(ALL_FILE_KINDS).filter((n) => n.name === "README.md");
      expect(readmeNodes).toHaveLength(1);

      demoWriteFile(`${DEMO_WORKSPACE_ROOT}\\\\r16_demo_sub\\\\\\note.md`, "DEMO_R16_NESTED");
      expect(() => demoCreateEntry(`${demoSubDir}\\note.md`, false)).toThrow();
      const renamedDemo = demoRenameEntry(
        `${DEMO_WORKSPACE_ROOT}\\\\r16_demo_sub\\\\\\note.md`,
        "moved.md",
      );
      expect(renamedDemo).toBe(`${demoSubDir}\\moved.md`);
      expect(demoReadFile(`${DEMO_WORKSPACE_ROOT}\\\\r16_demo_sub\\\\moved.md`)).toBe(
        "DEMO_R16_NESTED",
      );
      expect(demoSearchWorkspace(ALL_FILE_KINDS, "DEMO_R16_NESTED")).toHaveLength(1);
    } finally {
      demoWriteFile(`${DEMO_WORKSPACE_ROOT}\\README.md`, originalReadme);
      try {
        demoDeleteEntry(demoSubDir);
      } catch {
        // ignore if already removed
      }
    }
  });

  it("rejects trailing path separators and /. segments on virtual file writes and file creation", () => {
    initSandboxWorkspace("en-US", { forceReset: true });
    const originalWelcome = sandboxReadFile(SANDBOX_SAMPLE_PATHS.md);

    // 1. Sample sandbox: trailing /, \, /., \. rejected for existing & new file writes and file creation
    for (const suffix of ["/", "\\", "//", "/.", "\\.", "/./", "/./."]) {
      expect(() => sandboxWriteFile(`${SANDBOX_SAMPLE_PATHS.md}${suffix}`, "pwned")).toThrow();
      expect(() =>
        sandboxWriteFile(`${SANDBOX_WORKSPACE_ROOT}/r17_fresh.md${suffix}`, "pwned"),
      ).toThrow();
      expect(() =>
        sandboxCreateEntry(`${SANDBOX_WORKSPACE_ROOT}/r17_new.md${suffix}`, false),
      ).toThrow();
    }
    expect(sandboxReadFile(SANDBOX_SAMPLE_PATHS.md)).toBe(originalWelcome);
    expect(() => sandboxReadFile(`${SANDBOX_WORKSPACE_ROOT}/r17_fresh.md`)).toThrow();
    expect(() => sandboxReadFile(`${SANDBOX_WORKSPACE_ROOT}/r17_new.md`)).toThrow();

    // Folder creation with trailing slash still works cleanly
    sandboxCreateEntry(`${SANDBOX_WORKSPACE_ROOT}/r17_ok_dir/`, true);
    expect(sandboxScanWorkspace(ALL_FILE_KINDS).some((n) => n.name === "r17_ok_dir" && n.is_dir)).toBe(
      true,
    );

    initSandboxWorkspace("en-US", { forceReset: true });

    // 2. Demo workspace: trailing /, \, /., \. rejected for existing & new file writes and file creation
    const readmePath = `${DEMO_WORKSPACE_ROOT}\\README.md`;
    const originalReadme = demoReadFile(readmePath);
    const okDemoDir = `${DEMO_WORKSPACE_ROOT}\\r17_ok_demo_dir`;
    try {
      for (const suffix of ["/", "\\", "\\\\", "/.", "\\.", "/./", "\\.\\."]) {
        expect(() => demoWriteFile(`${readmePath}${suffix}`, "pwned")).toThrow();
        expect(() =>
          demoWriteFile(`${DEMO_WORKSPACE_ROOT}\\r17_fresh.md${suffix}`, "pwned"),
        ).toThrow();
        expect(() =>
          demoCreateEntry(`${DEMO_WORKSPACE_ROOT}\\r17_new.md${suffix}`, false),
        ).toThrow();
      }
      expect(demoReadFile(readmePath)).toBe(originalReadme);
      expect(() => demoReadFile(`${DEMO_WORKSPACE_ROOT}\\r17_fresh.md`)).toThrow();
      expect(() => demoReadFile(`${DEMO_WORKSPACE_ROOT}\\r17_new.md`)).toThrow();

      // Folder creation with trailing separator still works cleanly
      demoCreateEntry(`${okDemoDir}\\`, true);
      expect(
        demoScanWorkspace(ALL_FILE_KINDS).some((n) => n.name === "r17_ok_demo_dir" && n.is_dir),
      ).toBe(true);
    } finally {
      try {
        demoDeleteEntry(okDemoDir);
      } catch {
        // ignore if not created
      }
    }
  });
});
