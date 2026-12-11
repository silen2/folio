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
  sandboxReadFile,
  sandboxScanWorkspace,
  sandboxWriteFile,
} from "./sampleSandbox";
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
});
