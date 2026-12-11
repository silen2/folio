import { describe, expect, it } from "vitest";
import { computeCsvColumnStats, formatStatNumber } from "./csv";
import { buildStandaloneHtmlDocument, cleanArticleForExport } from "./exportDoc";
import { evaluateJsonPath, jsonToCsv } from "./json";
import {
  computeMinimalTextDiff,
  continueMarkdownListOnEnter,
  extractFrontmatter,
  indentMarkdownLines,
  insertMarkdownCodeBlock,
  insertMarkdownLink,
  insertMarkdownTable,
  toggleMarkdownLinePrefix,
  toggleTaskListCheckbox,
  wrapMarkdownSelection,
} from "./markdownHelpers";
import { resolveWorkspaceAssetPath } from "./paths";
import { loadStoredSession, saveStoredSession } from "./preferences";
import { computeSelectionStats } from "../components/chrome/StatusBar";

describe("new Folio productivity enhancements", () => {
  it("persists and safely restores workspace session snapshots", () => {
    window.localStorage.clear();
    saveStoredSession({
      root: "D:\\Docs",
      tabPaths: ["D:\\Docs\\a.md", "D:\\Docs\\b.json"],
      pinnedPaths: ["D:\\Docs\\a.md"],
      activeTabPath: "D:\\Docs\\b.json",
    });
    expect(loadStoredSession()).toEqual({
      root: "D:\\Docs",
      tabPaths: ["D:\\Docs\\a.md", "D:\\Docs\\b.json"],
      pinnedPaths: ["D:\\Docs\\a.md"],
      activeTabPath: "D:\\Docs\\b.json",
    });
    saveStoredSession(null);
    expect(loadStoredSession()).toBeNull();
  });

  it("resolves workspace-relative Markdown image paths and blocks traversal escapes", () => {
    expect(
      resolveWorkspaceAssetPath("D:\\Notes", "D:\\Notes\\docs\\guide.md", "./assets/pic%201.png"),
    ).toBe("D:\\Notes\\docs\\assets\\pic 1.png");
    expect(
      resolveWorkspaceAssetPath("D:\\Notes", "D:\\Notes\\docs\\guide.md", "../shared/logo.svg"),
    ).toBe("D:\\Notes\\shared\\logo.svg");
    expect(
      resolveWorkspaceAssetPath("D:\\Notes", "D:\\Notes\\docs\\guide.md", "../../Windows/secret.png"),
    ).toBeNull();
    expect(
      resolveWorkspaceAssetPath("D:\\Notes", "D:\\Notes\\docs\\guide.md", "https://example.com/a.png"),
    ).toBeNull();
  });

  it("cleans article DOM chrome and builds standalone HTML with theme styles", () => {
    const article = document.createElement("article");
    article.innerHTML = `
      <h1>Title</h1>
      <p>Hello <mark class="md-search-mark is-active">Folio</mark></p>
      <div class="code-block-card">
        <button class="code-block-copy">Copy</button>
        <pre><code>const x = 1;</code></pre>
      </div>
    `;
    const { html, text } = cleanArticleForExport(article);
    expect(html).not.toContain("code-block-copy");
    expect(html).not.toContain("md-search-mark");
    expect(text).toContain("Hello Folio");

    const doc = buildStandaloneHtmlDocument("My <Doc>", html, "paper");
    expect(doc).toContain("<title>My &lt;Doc&gt;</title>");
    expect(doc).toContain("#faf7f1");
  });

  it("extracts YAML Frontmatter fields/tags and toggles GFM task checkboxes accurately", () => {
    const md = [
      "---",
      'title: "架构笔记"',
      "tags: [rust, tauri]",
      "authors:",
      "  - Alice",
      "  - Bob",
      "---",
      "",
      "# 正文标题",
      "",
      "```md",
      "- [ ] 代码块里的假任务不应被改",
      "```",
      "",
      "- [ ] 第一项任务",
      "- [x] 第二项已完成",
    ].join("\n");

    const parsed = extractFrontmatter(md);
    expect(parsed).not.toBeNull();
    expect(parsed?.entries).toEqual([
      { key: "title", value: "架构笔记" },
      { key: "tags", value: ["rust", "tauri"] },
      { key: "authors", value: ["Alice", "Bob"] },
    ]);
    expect(parsed?.body).toContain("# 正文标题");

    const toggledFirst = toggleTaskListCheckbox(md, 0);
    expect(toggledFirst).toContain("- [ ] 代码块里的假任务不应被改");
    expect(toggledFirst).toContain("- [x] 第一项任务");

    const toggledSecond = toggleTaskListCheckbox(toggledFirst, 1);
    expect(toggledSecond).toContain("- [ ] 第二项已完成");
  });

  it("supports Markdown editing shortcuts: bold toggle, link wrap, indent, and list continuation", () => {
    const bolded = wrapMarkdownSelection("hello world", 6, 11, "**");
    expect(bolded.value).toBe("hello **world**");
    const unbolded = wrapMarkdownSelection(bolded.value, bolded.selectionStart, bolded.selectionEnd, "**");
    expect(unbolded.value).toBe("hello world");

    const linkedUrl = insertMarkdownLink("see https://folio.app now", 4, 21);
    expect(linkedUrl.value).toBe("see [链接文本](https://folio.app) now");

    const indented = indentMarkdownLines("a\nb", 0, 3, false);
    expect(indented.value).toBe("  a\n  b");
    const outdented = indentMarkdownLines(indented.value, 0, indented.value.length, true);
    expect(outdented.value).toBe("a\nb");

    const nextUl = continueMarkdownListOnEnter("- item 1", 8, 8);
    expect(nextUl?.value).toBe("- item 1\n- ");

    const nextOl = continueMarkdownListOnEnter("2. second", 9, 9);
    expect(nextOl?.value).toBe("2. second\n3. ");

    const nextTask = continueMarkdownListOnEnter("- [x] done", 10, 10);
    expect(nextTask?.value).toBe("- [x] done\n- [ ] ");

    const exitEmpty = continueMarkdownListOnEnter("- ", 2, 2);
    expect(exitEmpty?.value).toBe("");
  });

  it("computes CSV numeric column statistics, converts JSON to CSV, and evaluates JSONPath", () => {
    const stats = computeCsvColumnStats(
      [
        { __rowId: "r1", col_0: "1,200" },
        { __rowId: "r2", col_0: "800.5" },
        { __rowId: "r3", col_0: "" },
        { __rowId: "r4", col_0: "1,200" },
      ],
      "col_0",
      "Amount",
    );
    expect(stats.totalRows).toBe(4);
    expect(stats.nonEmpty).toBe(3);
    expect(stats.uniqueCount).toBe(2);
    expect(stats.sum).toBeCloseTo(3200.5);
    expect(stats.min).toBe(800.5);
    expect(stats.max).toBe(1200);
    expect(formatStatNumber(stats.sum!)).toBe("3,200.5");

    const csvOut = jsonToCsv(
      JSON.stringify({
        items: [
          { id: 1, name: "Folio", tags: ["md", "json"] },
          { id: 2, name: "Reader", active: true },
        ],
      }),
    );
    expect(csvOut.rowCount).toBe(2);
    expect(csvOut.colCount).toBe(4);
    expect(csvOut.csv).toContain("id,name,tags,active");
    expect(csvOut.csv).toContain("Folio");

    const sampleData = { items: [{ id: 10, name: "Alpha" }, { id: 20, name: "Beta" }] };
    expect(evaluateJsonPath(sampleData, "$.items[1].name")).toMatchObject({
      active: true,
      found: true,
      value: "Beta",
      matchCount: 1,
      isMulti: false,
    });
    expect(evaluateJsonPath(sampleData, "$.items[*].id")).toMatchObject({
      active: true,
      found: true,
      value: [10, 20],
      matchCount: 2,
      isMulti: true,
    });
    expect(evaluateJsonPath(sampleData, "$.bad...syntax").error).toBe("JSONPath 语法无效");
    expect(evaluateJsonPath(sampleData, "plain keyword").active).toBe(false);
  });

  it("computes minimal undo-safe text diffs and supports Markdown toolbar prefix/block helpers", () => {
    const diff = computeMinimalTextDiff("hello world", "hello **world**");
    expect(diff).toEqual({ start: 6, end: 11, inserted: "**world**" });

    const prefixed = toggleMarkdownLinePrefix("first\nsecond", 0, 12, "- ");
    expect(prefixed.value).toBe("- first\n- second");
    const unprefixed = toggleMarkdownLinePrefix(prefixed.value, 0, prefixed.value.length, "- ");
    expect(unprefixed.value).toBe("first\nsecond");

    const codeBlock = insertMarkdownCodeBlock("intro", 5, 5);
    expect(codeBlock.value).toBe("intro\n```\ncode\n```\n");

    const table = insertMarkdownTable("", 0, 0);
    expect(table.value).toContain("| Col 1 | Col 2 | Col 3 |");
  });

  it("computes selected text word, character, and line statistics across CJK and English", () => {
    expect(computeSelectionStats("")).toBeNull();
    expect(computeSelectionStats("Hello Folio 世界")).toEqual({
      chars: 14,
      words: 4,
      lines: 1,
    });
    expect(computeSelectionStats("Line one\n第二行 text")).toEqual({
      chars: 17,
      words: 6,
      lines: 2,
    });
  });
});
