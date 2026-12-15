import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn().mockResolvedValue(() => {}) }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("@tauri-apps/plugin-updater", () => ({ check: vi.fn() }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({ WebviewWindow: vi.fn() }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: vi.fn() }));

import { invoke } from "@tauri-apps/api/core";
import {
  baseName,
  breadcrumbSegments,
  expandedPathsForFile,
  findNodeByPath,
  isPathAffectedByChanges,
  isPathInsideWorkspace,
  joinEntryPath,
  parentDir,
  relativePath,
  resolveWorkspaceLink,
  samePath,
  supportedFileKind,
} from "./paths";
import { parseCsvTable, serializeCsv } from "./csv";
import { isValidJson, prettyJsonOrRaw, transformJson } from "./json";
import {
  buildCenteredSnippet,
  extractContextLines,
  findAllMatchesInText,
  findInText,
  groupMatchesByFile,
  lineRange,
  replaceAllInText,
  replaceSingleOccurrence,
  splitHighlightSegments,
} from "./search";
import {
  canStartCompare,
  getClosableOtherTabPaths,
  getValidCompareTabs,
  reorderTabs,
  resolveComparePair,
  toggleTabPinned,
} from "./tabs";
import {
  flattenWorkspaceFiles,
  rankQuickOpenFiles,
  sliceHighlightedRanges,
} from "./quickOpen";
import { formatPanguSpacing } from "./pangu";
import { canRecordShortcut, normaliseShortcut } from "./shortcuts";
import {
  clampAppearance,
  clampContentZoom,
  clampSidebarWidth,
  defaultAppearance,
  detectSystemLocale,
  loadStoredAppearance,
  loadStoredContentZoom,
  loadStoredLocale,
  normalizeLocale,
  normalizePageWidth,
  normalizeTheme,
  preferenceKeys,
  resolveTheme,
  snapContentZoom,
} from "./preferences";
import {
  LOCALE_DICTIONARIES,
  getUserManualUrl,
  localeShortLabel,
  nextLocale,
  translate,
} from "./i18n";
import {
  createWorkspaceEntry,
  deleteWorkspaceEntry,
  isDesktopRuntime,
  renameWorkspaceEntry,
  writeWorkspaceTextFile,
} from "./desktop";

afterEach(() => {
  delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  vi.clearAllMocks();
});

describe("paths", () => {
  it("recognizes supported file extensions and resolves workspace paths", () => {
    expect(supportedFileKind("README.MD")).toBe("md");
    expect(supportedFileKind("config.json")).toBe("json");
    expect(supportedFileKind("data.csv")).toBe("csv");
    expect(supportedFileKind("notes.txt")).toBe("text");
    expect(supportedFileKind("photo.png")).toBeUndefined();

    expect(baseName("D:\\docs\\guide.md")).toBe("guide.md");
    expect(parentDir("D:\\docs\\sub\\guide.md")).toBe("D:\\docs\\sub");
    expect(joinEntryPath("D:\\docs", "notes", "md")).toBe("D:\\docs\\notes.md");
    expect(joinEntryPath("D:\\docs", "sub", "folder")).toBe("D:\\docs\\sub");
    expect(relativePath("D:\\docs", "D:\\docs\\sub\\a.md")).toBe("sub/a.md");
    expect(isPathInsideWorkspace("D:\\docs", "D:\\docs\\sub\\a.md")).toBe(true);
    expect(isPathInsideWorkspace("D:\\docs", "D:\\other\\a.md")).toBe(false);
    expect(breadcrumbSegments("D:\\docs", "D:\\docs\\sub\\a.md")).toEqual(["sub", "a.md"]);
  });

  it("resolves relative markdown links and expands ancestor directories", () => {
    expect(resolveWorkspaceLink("D:\\docs\\guide\\intro.md", "../data/config.json#top")).toBe(
      "D:\\docs\\data\\config.json",
    );
    expect([...expandedPathsForFile("D:\\docs\\sub\\note.md")]).toEqual([
      "D:",
      "D:\\docs",
      "D:\\docs\\sub",
    ]);
    const tree = [
      {
        name: "sub",
        path: "D:\\docs\\sub",
        is_dir: true,
        children: [{ name: "note.md", path: "D:\\docs\\sub\\note.md", is_dir: false, extension: "md" as const }],
      },
    ];
    expect(findNodeByPath(tree, "D:\\docs\\sub\\note.md")?.name).toBe("note.md");
  });
});

describe("csv", () => {
  it("parses and serializes delimited CSV tables with or without header", () => {
    const table = parseCsvTable("name,role\nAda,Engineer\nLin,Designer\n", true, "en-US");
    expect(table.headers).toEqual(["name", "role"]);
    expect(table.rows).toHaveLength(2);
    expect(table.rows[0].column_0).toBe("Ada");
    expect(serializeCsv(table)).toContain("Ada,Engineer");

    const noHeader = parseCsvTable("a\tb\n1\t2", false, "zh-CN");
    expect(noHeader.headers).toEqual(["列 1", "列 2"]);
    expect(noHeader.delimiter).toBe("\t");
    expect(noHeader.rows).toHaveLength(2);
  });
});

describe("json", () => {
  it("formats, minifies, escapes, unescapes, and validates JSON", () => {
    expect(transformJson('{"a":1}', "format")).toBe('{\n  "a": 1\n}');
    expect(transformJson('{\n  "a": 1\n}', "minify")).toBe('{"a":1}');
    const escaped = transformJson('{"a":"b"}', "escape");
    expect(transformJson(escaped, "unescape")).toBe('{"a":"b"}');
    expect(transformJson('{"ok":true}', "validate")).toBe('{"ok":true}');
    expect(prettyJsonOrRaw("{bad")).toBe("{bad");
    expect(isValidJson('{"ok":true}')).toBe(true);
    expect(isValidJson("{bad")).toBe(false);
  });
});

describe("search", () => {
  it("finds case-insensitive line matches, line ranges, and highlight segments", () => {
    const text = "First line\nSecond Folio line\nThird line";
    expect(findInText(text, "folio", "a.md")).toEqual([
      { path: "a.md", line: 2, text: "Second Folio line" },
    ]);
    expect(lineRange(text, 2)).toEqual({ start: 11, end: 28 });
    expect(splitHighlightSegments("Hello Folio!", "folio")).toEqual([
      { text: "Hello ", match: false },
      { text: "Folio", match: true },
      { text: "!", match: false },
    ]);
  });

  it("supports regex, case-sensitivity, single/all replace, centered snippets, grouping, and context", () => {
    const doc = "Alpha beta\nALPHA gamma\nbeta 123\nline4\nline5";
    const sensitive = findAllMatchesInText(doc, "Alpha", { caseSensitive: true, regex: false });
    expect(sensitive.matches).toHaveLength(1);
    expect(sensitive.matches[0].line).toBe(1);

    const regexHits = findAllMatchesInText(doc, "beta\\s+\\d+", { caseSensitive: false, regex: true });
    expect(regexHits.matches).toHaveLength(1);
    expect(regexHits.matches[0].text).toBe("beta 123");

    const invalid = findAllMatchesInText(doc, "[broken", { caseSensitive: false, regex: true });
    expect(invalid.error).toBeTruthy();
    expect(invalid.matches).toEqual([]);

    const singleReplaced = replaceSingleOccurrence(doc, "Alpha", sensitive.matches[0], "Omega", {
      caseSensitive: true,
      regex: false,
    });
    expect(singleReplaced.startsWith("Omega beta")).toBe(true);

    const allReplaced = replaceAllInText(doc, "alpha", "X", { caseSensitive: false, regex: false });
    expect(allReplaced.count).toBe(2);
    expect(allReplaced.content).toContain("X beta\nX gamma");

    // Multiline ^ anchor, capture backreferences ($1), and lookbehind regex replace
    const multiDoc = "foo 1\nbar foo 2\nfoo 3";
    const anchored = findAllMatchesInText(multiDoc, "^foo\\s+(\\d+)", {
      caseSensitive: false,
      regex: true,
    });
    expect(anchored.matches).toHaveLength(2);
    const expandedAll = replaceAllInText(multiDoc, "^foo\\s+(\\d+)", "item-$1", {
      caseSensitive: false,
      regex: true,
    });
    expect(expandedAll.count).toBe(2);
    expect(expandedAll.content).toBe("item-1\nbar foo 2\nitem-3");

    const lookbehindHits = findAllMatchesInText(multiDoc, "(?<=bar )foo", {
      caseSensitive: false,
      regex: true,
    });
    expect(lookbehindHits.matches).toHaveLength(1);
    expect(
      replaceSingleOccurrence(multiDoc, "(?<=bar )foo", lookbehindHits.matches[0], "baz", {
        caseSensitive: false,
        regex: true,
      }),
    ).toBe("foo 1\nbar baz 2\nfoo 3");

    // Long line snippet centers around the matched keyword instead of clipping it away
    const longLine = `${"a".repeat(120)}TARGET_TOKEN${"b".repeat(120)}`;
    const centered = buildCenteredSnippet(longLine, "TARGET_TOKEN", {}, 60);
    expect(centered.snippet).toContain("TARGET_TOKEN");
    expect(centered.truncatedStart).toBe(true);
    expect(centered.truncatedEnd).toBe(true);

    // Grouping & context lines
    const groups = groupMatchesByFile(
      [
        { path: "D:\\ws\\docs\\a.md", line: 2, text: "foo" },
        { path: "D:\\ws\\docs\\a.md", line: 9, text: "foo 2" },
        { path: "D:\\ws\\data.json", line: 1, text: "foo" },
      ],
      "D:\\ws",
    );
    expect(groups).toHaveLength(2);
    expect(groups[0].fileName).toBe("a.md");
    expect(groups[0].dirPath).toBe("docs");
    expect(groups[0].matches).toHaveLength(2);

    const ctx = extractContextLines(doc, 3, 1);
    expect(ctx.map((c) => c.lineNumber)).toEqual([2, 3, 4]);
    expect(ctx[1].isTarget).toBe(true);
  });
});

describe("shortcuts & preferences & i18n", () => {
  it("normalizes and validates shortcuts", () => {
    const input = { key: "f", ctrlKey: true, shiftKey: true, altKey: false, metaKey: false };
    expect(normaliseShortcut(input)).toBe("Ctrl+Shift+F");
    expect(canRecordShortcut(input)).toBe(true);
    expect(canRecordShortcut({ key: "a", ctrlKey: false, shiftKey: false, altKey: false, metaKey: false })).toBe(false);
  });

  it("migrates legacy dark theme names and resolves all theme preferences", () => {
    expect(normalizeTheme("ide-dark")).toBe("dark");
    expect(normalizeTheme("dim-dark")).toBe("dark");
    expect(normalizeTheme("light")).toBe("light");
    expect(normalizeTheme("paper")).toBe("paper");
    expect(normalizeTheme("unknown")).toBe("system");

    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("paper", true)).toBe("paper");
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("system", true)).toBe("dark");

    expect(clampAppearance(defaultAppearance, "fontSize", 40).fontSize).toBe(24);
    expect(clampAppearance(defaultAppearance, "lineHeight", 0.5).lineHeight).toBe(1.2);
    expect(clampSidebarWidth(900)).toBe(440);
    expect(clampContentZoom(50)).toBe(60);
    expect(clampContentZoom(240)).toBe(200);
    expect(clampContentZoom(120)).toBe(120);
    expect(snapContentZoom(97)).toBe(100);
    expect(snapContentZoom(103)).toBe(100);
    expect(snapContentZoom(110)).toBe(110);
    localStorage.setItem(preferenceKeys.contentZoom, "130");
    expect(loadStoredContentZoom()).toBe(130);
    localStorage.removeItem(preferenceKeys.contentZoom);
    expect(normalizeLocale("en-US")).toBe("en-US");
    expect(normalizeLocale("ja-JP")).toBe("ja-JP");
    expect(normalizeLocale("ko-KR")).toBe("ko-KR");
    expect(normalizeLocale("other")).toBe("zh-CN");

    expect(detectSystemLocale(["en-GB"])).toBe("en-US");
    expect(detectSystemLocale(["ja"])).toBe("ja-JP");
    expect(detectSystemLocale(["ko-KR"])).toBe("ko-KR");
    expect(detectSystemLocale(["zh-TW"])).toBe("zh-CN");
    expect(detectSystemLocale(["fr-FR"])).toBe("en-US");
    expect(detectSystemLocale([])).toBe("zh-CN");

    localStorage.removeItem(preferenceKeys.locale);
    expect(loadStoredLocale(localStorage, ["ja-JP"])).toBe("ja-JP");
    localStorage.setItem(preferenceKeys.locale, "ko-KR");
    expect(loadStoredLocale(localStorage, ["en-US"])).toBe("ko-KR");
    localStorage.removeItem(preferenceKeys.locale);

    expect(normalizePageWidth("default")).toBe("default");
    expect(normalizePageWidth("wide")).toBe("wide");
    expect(normalizePageWidth("full")).toBe("full");
    expect(normalizePageWidth("unexpected")).toBe("default");

    localStorage.setItem(
      preferenceKeys.appearance,
      JSON.stringify({ fontFamily: "Consolas", fontSize: 15, lineHeight: 1.6, theme: "paper" }),
    );
    expect(loadStoredAppearance().pageWidth).toBe("default");
    localStorage.setItem(
      preferenceKeys.appearance,
      JSON.stringify({ fontFamily: "Consolas", fontSize: 15, lineHeight: 1.6, theme: "paper", pageWidth: "wide" }),
    );
    expect(loadStoredAppearance().pageWidth).toBe("wide");
    localStorage.removeItem(preferenceKeys.appearance);
  });

  it("translates strings with interpolation across all 4 locales and preserves full key/placeholder parity", () => {
    expect(translate("zh-CN", "已选 {count}/4", { count: 3 })).toBe("已选 3/4");
    expect(translate("en-US", "已选 {count}/4", { count: 3 })).toBe("3/4 selected");
    expect(translate("ja-JP", "已选 {count}/4", { count: 3 })).toBe("3/4 件選択中");
    expect(translate("ko-KR", "已选 {count}/4", { count: 3 })).toBe("3/4개 선택됨");
    expect(translate("en-US", "纯净白")).toBe("Pure White");
    expect(translate("ja-JP", "纯净白")).toBe("ピュアホワイト");
    expect(translate("ko-KR", "纯净白")).toBe("퓨어 화이트");
    expect(translate("en-US", "页宽设置")).toBe("Page Width");
    expect(translate("ja-JP", "使用手册")).toBe("ユーザーマニュアル");
    expect(translate("ko-KR", "使用手册")).toBe("사용 설명서");

    expect(localeShortLabel("zh-CN")).toBe("中文");
    expect(localeShortLabel("en-US")).toBe("EN");
    expect(localeShortLabel("ja-JP")).toBe("日本語");
    expect(localeShortLabel("ko-KR")).toBe("한국어");

    expect(nextLocale("zh-CN")).toBe("en-US");
    expect(nextLocale("en-US")).toBe("ja-JP");
    expect(nextLocale("ja-JP")).toBe("ko-KR");
    expect(nextLocale("ko-KR")).toBe("zh-CN");

    expect(getUserManualUrl("zh-CN")).toBe("https://silen2.github.io/folio/");
    expect(getUserManualUrl("en-US")).toBe("https://silen2.github.io/folio/en/");
    expect(getUserManualUrl("ja-JP")).toBe("https://silen2.github.io/folio/ja/");
    expect(getUserManualUrl("ko-KR")).toBe("https://silen2.github.io/folio/ko/");

    expect(parseCsvTable("1,2", false, "ko-KR").headers).toEqual(["열 1", "열 2"]);

    // Verify 100% key coverage & placeholder parity across en-US, ja-JP, and ko-KR
    const baseKeys = Object.keys(LOCALE_DICTIONARIES["en-US"]).sort();
    const extractPlaceholders = (text: string) =>
      Array.from(new Set(text.match(/\{[a-zA-Z0-9_]+\}/g) ?? [])).sort();

    for (const locale of ["ja-JP", "ko-KR"] as const) {
      const dict = LOCALE_DICTIONARIES[locale];
      const missing = baseKeys.filter((key) => !(key in dict));
      const extra = Object.keys(dict).filter((key) => !(key in LOCALE_DICTIONARIES["en-US"]));
      expect(missing, `${locale} missing keys`).toEqual([]);
      expect(extra, `${locale} extra keys`).toEqual([]);
      for (const key of baseKeys) {
        expect(extractPlaceholders(dict[key]), `${locale} placeholders for "${key}"`).toEqual(
          extractPlaceholders(key),
        );
      }
    }
  });
});

describe("desktop bridge", () => {
  it("sends typed workspace commands through Tauri invoke", async () => {
    expect(isDesktopRuntime()).toBe(false);
    (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    expect(isDesktopRuntime()).toBe(true);

    await writeWorkspaceTextFile("D:/docs", "D:/docs/a.md", "# Hi");
    await createWorkspaceEntry("D:/docs", "D:/docs/b.md", false);
    await renameWorkspaceEntry("D:/docs", "D:/docs/b.md", "c.md");
    await deleteWorkspaceEntry("D:/docs", "D:/docs/c.md");

    expect(invoke).toHaveBeenNthCalledWith(1, "write_text_file", {
      root: "D:/docs",
      path: "D:/docs/a.md",
      content: "# Hi",
    });
    expect(invoke).toHaveBeenNthCalledWith(2, "create_workspace_entry", {
      root: "D:/docs",
      path: "D:/docs/b.md",
      isDir: false,
    });
    expect(invoke).toHaveBeenNthCalledWith(3, "rename_workspace_entry", {
      root: "D:/docs",
      path: "D:/docs/b.md",
      newName: "c.md",
    });
    expect(invoke).toHaveBeenNthCalledWith(4, "delete_workspace_entry", {
      root: "D:/docs",
      path: "D:/docs/c.md",
    });
  });
});

describe("tab split compare helpers", () => {
  const makeTab = (path: string, ext: "md" | "text" | "json", viewMode: "text" | "split" | "preview" = "split") => ({
    node: { name: path.split("/").pop()!, path, is_dir: false, extension: ext },
    content: "",
    savedContent: "",
    viewMode,
    jsonViewMode: "code" as const,
    csvViewMode: "table" as const,
    csvHasHeader: true,
  });

  it("enables compare for reading-mode markdown and structured non-markdown tabs when at least 2 tabs are open", () => {
    const a = makeTab("D:/ws/a.md", "md", "preview");
    const b = makeTab("D:/ws/b.md", "md", "split");
    const c = makeTab("D:/ws/c.txt", "text", "preview");
    const d = makeTab("D:/ws/d.json", "json", "split");

    expect(canStartCompare([a], a.node.path)).toBe(false);
    expect(canStartCompare([a, b], a.node.path)).toBe(true);
    expect(canStartCompare([a, b], b.node.path)).toBe(false);
    expect(canStartCompare([a, c], c.node.path)).toBe(true);
    expect(canStartCompare([a, d], d.node.path)).toBe(true);
  });

  it("supports drag-to-reorder tabs and pinning protection on Close Others", () => {
    const a = makeTab("D:/ws/a.md", "md", "preview");
    const b = makeTab("D:/ws/b.json", "json", "split");
    const c = makeTab("D:/ws/c.txt", "text", "text");

    const reordered = reorderTabs([a, b, c], c.node.path, a.node.path);
    expect(reordered.map((tab) => tab.node.name)).toEqual(["c.txt", "a.md", "b.json"]);

    const pinnedB = toggleTabPinned(reordered, b.node.path);
    expect(pinnedB.map((tab) => tab.node.name)).toEqual(["b.json", "c.txt", "a.md"]);
    expect(pinnedB[0].pinned).toBe(true);

    // Close Others from c.txt keeps pinned b.json safe!
    expect(getClosableOtherTabPaths(pinnedB, c.node.path)).toEqual([a.node.path]);
  });

  it("pairs with the right adjacent tab, or left adjacent tab when already last", () => {
    const a = makeTab("D:/ws/a.md", "md", "preview");
    const b = makeTab("D:/ws/b.md", "md", "preview");
    const c = makeTab("D:/ws/c.md", "md", "preview");
    const list = [a, b, c];

    expect(resolveComparePair(list, a.node.path)).toEqual([a.node.path, b.node.path]);
    expect(resolveComparePair(list, b.node.path)).toEqual([b.node.path, c.node.path]);
    expect(resolveComparePair(list, c.node.path)).toEqual([b.node.path, c.node.path]);
    expect(resolveComparePair([a], a.node.path)).toBeNull();
    expect(getValidCompareTabs(list, [a.node.path, b.node.path])?.map((t) => t.node.path)).toEqual([
      a.node.path,
      b.node.path,
    ]);
  });

  it("matches normalized Windows verbatim and ancestor paths for watcher events", () => {
    expect(samePath("\\\\?\\D:\\Docs\\Project\\", "d:/docs/project")).toBe(true);
    expect(isPathAffectedByChanges("D:\\Docs\\sub\\note.md", ["\\\\?\\d:\\docs\\sub\\note.md"])).toBe(true);
    expect(isPathAffectedByChanges("D:\\Docs\\sub\\note.md", ["D:\\Docs\\sub"])).toBe(true);
    expect(isPathAffectedByChanges("D:\\Docs\\sub\\note.md", ["D:\\Docs\\other.md"])).toBe(false);
    expect(isPathAffectedByChanges("D:\\Docs\\sub\\note.md", [])).toBe(true);
  });

  it("ranks Quick Open files by fuzzy subsequence, Chinese pinyin initials/full, and recency", () => {
    const tree = [
      {
        name: "docs",
        path: "D:\\ws\\docs",
        is_dir: true,
        children: [
          { name: "2026周报.md", path: "D:\\ws\\docs\\2026周报.md", is_dir: false, extension: "md" as const },
          { name: "阅读笔记.md", path: "D:\\ws\\docs\\阅读笔记.md", is_dir: false, extension: "md" as const },
        ],
      },
      { name: "README.md", path: "D:\\ws\\README.md", is_dir: false, extension: "md" as const },
      { name: "settings.json", path: "D:\\ws\\settings.json", is_dir: false, extension: "json" as const },
    ];
    const files = flattenWorkspaceFiles(tree, "D:\\ws");
    expect(files).toHaveLength(4);

    // Recency priority when query is empty
    const recentFirst = rankQuickOpenFiles(files, "", {
      activePath: "D:\\ws\\settings.json",
      openPaths: new Set(["D:\\ws\\settings.json", "D:\\ws\\docs\\阅读笔记.md"]),
      recentOrder: new Map([["D:\\ws\\docs\\阅读笔记.md", 0]]),
    });
    expect(recentFirst[0].file.name).toBe("settings.json");
    expect(recentFirst[1].file.name).toBe("阅读笔记.md");

    // Fuzzy English subsequence
    const fuzzy = rankQuickOpenFiles(files, "rdm", {
      openPaths: new Set(),
      recentOrder: new Map(),
    });
    expect(fuzzy[0].file.name).toBe("README.md");

    // Chinese Pinyin initials ("zb" -> "2026周报.md") with exact character indices
    const pyInitials = rankQuickOpenFiles(files, "zb", {
      openPaths: new Set(),
      recentOrder: new Map(),
    });
    expect(pyInitials[0].file.name).toBe("2026周报.md");
    expect(sliceHighlightedRanges(pyInitials[0].file.name, pyInitials[0].nameMatches)).toEqual([
      { text: "2026", match: false },
      { text: "周报", match: true },
      { text: ".md", match: false },
    ]);

    // Chinese full pinyin ("yuedubiji" -> "阅读笔记.md")
    const pyFull = rankQuickOpenFiles(files, "yuedubiji", {
      openPaths: new Set(),
      recentOrder: new Map(),
    });
    expect(pyFull[0].file.name).toBe("阅读笔记.md");
  });

  it("formats Chinese-English spacing cleanly while preserving frontmatter, code, math, and URLs", () => {
    const input = [
      "---",
      "title: 测试v1文档",
      "---",
      "",
      "使用React18和TypeScript开发，性能提升50%以上。",
      "查看[中文API文档](https://example.com/文档v2)与`const x = '测试123'`以及$E=mc^2$公式。",
      "",
      "```ts",
      'const msg = "保留代码块123不修改";',
      "```",
      "",
      "$$",
      "x_{测试1} = 100",
      "$$",
    ].join("\n");

    const res = formatPanguSpacing(input, true);
    expect(res.changed).toBe(true);
    expect(res.changes).toBeGreaterThanOrEqual(7);
    expect(res.text).toContain("title: 测试v1文档"); // frontmatter untouched
    expect(res.text).toContain("使用 React18 和 TypeScript 开发，性能提升 50% 以上。");
    expect(res.text).toContain(
      "查看[中文 API 文档](https://example.com/文档v2)与`const x = '测试123'`以及$E=mc^2$公式。",
    );
    expect(res.text).toContain('const msg = "保留代码块123不修改";'); // fenced code untouched
    expect(res.text).toContain("x_{测试1} = 100"); // block math untouched

    // Running a second time is idempotent
    const second = formatPanguSpacing(res.text, true);
    expect(second.changed).toBe(false);
    expect(second.changes).toBe(0);

    // Preserves CJK ideographs inside bare URLs and even-backslash inline math
    expect(formatPanguSpacing("查看https://zh.wikipedia.org/wiki/中文123，以及\\\\$中文1$与<!-->中文2<!--x-->").text).toBe(
      "查看https://zh.wikipedia.org/wiki/中文123，以及\\\\$中文1$与<!-->中文 2<!--x-->",
    );

    // P1-13 + P2-17 + P2-18: bare URL stop delimiters, escaped \$$, and escaped parens/angle-dests in links
    expect(formatPanguSpacing('"https://example.com"中文123').text).toBe('"https://example.com"中文 123');
    expect(formatPanguSpacing("看https://example.com**中文123**结束").text).toBe(
      "看https://example.com**中文 123**结束",
    );
    expect(formatPanguSpacing("见https://example.com`code`中文123").text).toBe(
      "见https://example.com`code`中文 123",
    );
    expect(formatPanguSpacing("https://zh.wikipedia.org/wiki/中文123").text).toBe(
      "https://zh.wikipedia.org/wiki/中文123",
    );
    expect(formatPanguSpacing("\\$$中文123$$").text).toBe("\\$$中文 123$$");
    expect(formatPanguSpacing("\\\\$$中文123$$").text).toBe("\\\\$$中文123$$");
    expect(formatPanguSpacing('[中文1](https://example.com/a\\)b "中文2 ) 结束")').text).toBe(
      '[中文 1](https://example.com/a\\)b "中文2 ) 结束")',
    );

    // Round-16: non-HTTP autolinks, GFM www., nested brackets/parens, \$$...$, spaced $ ... $, blockquote indented code
    expect(formatPanguSpacing("见<ftp://a.com/中文1>与<user@example.com>中文2").text).toBe(
      "见<ftp://a.com/中文1>与<user@example.com>中文 2",
    );
    expect(formatPanguSpacing("访问www.example.com/文档v2测试").text).toBe(
      "访问www.example.com/文档v2测试",
    );
    expect(formatPanguSpacing("[see [[文档v2]]](./目标v2.md)").text).toBe(
      "[see [[文档 v2]]](./目标v2.md)",
    );
    expect(formatPanguSpacing("[中文123](./文档(a(b))v2.md)").text).toBe(
      "[中文 123](./文档(a(b))v2.md)",
    );
    expect(formatPanguSpacing("Text \\$$中文123$ and $$y$$").text).toBe(
      "Text \\$$中文123$ and $$y$$",
    );
    expect(formatPanguSpacing("中文$ a + 中文b $测试").text).toBe("中文$ a + 中文b $测试");
    expect(formatPanguSpacing(">     中文123").text).toBe(">     中文123");

    // Round-17: multiline HTML tags, inline math/code precedence, multiline inline math, empty list blank line, multiline ref-def titles
    expect(formatPanguSpacing('<img\n  src="./中文v2.png"\n  alt="see [[NotWiki]]">').text).toBe(
      '<img\n  src="./中文v2.png"\n  alt="see [[NotWiki]]">',
    );
    expect(formatPanguSpacing('<a\n  href="./中文v2.md">中文123</a>').text).toBe(
      '<a\n  href="./中文v2.md">中文 123</a>',
    );
    expect(formatPanguSpacing("$a `b$ 中文123 c`").text).toBe("$a `b$ 中文 123 c`");
    expect(formatPanguSpacing("$a +\n中文1 +\nb$ 中文2").text).toBe("$a +\n中文1 +\nb$ 中文 2");
    expect(formatPanguSpacing("-\n\n    中文123").text).toBe("-\n\n    中文123");
    expect(formatPanguSpacing('[a]: ./a.md\n  "标题\n  中文123"').text).toBe(
      '[a]: ./a.md\n  "标题\n  中文123"',
    );
  });
});
