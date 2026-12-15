import { describe, expect, it } from "vitest";
import { history, redo, undo, undoDepth } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  detectTextSyntaxFlavor,
  isEnvFileName,
  joinEntryPath,
  supportedFileKind,
} from "./paths";
import {
  buildPlainTextHighlightExtension,
  getPlainTextLanguageExtension,
  selectNextOccurrence,
} from "./plainTextLanguages";
import {
  affixLines,
  collapseBlankLines,
  convertEol,
  deduplicateLines,
  detectEol,
  extractBookmarkedLines,
  joinLinesWithSeparator,
  keepOnlyBookmarkedLines,
  lfOffsetToRawOffset,
  parseLineColumnInput,
  rawOffsetToLfOffset,
  removeBookmarkedLines,
  removeEmptyLines,
  sortLines,
  splitTextBySeparator,
  transformTextCase,
  trimLineWhitespace,
} from "./plainTextTools";
import {
  buildBookmarkExtension,
  clearAllBookmarks,
  dispatchWholeDocWithBookmarks,
  getBookmarkedLineNumbers,
  jumpBookmark,
  toggleBookmarkAtPos,
} from "./plainTextBookmarks";
import {
  analyzeLogLines,
  decodeUnicodeEscapes,
  parseKeyValueConfig,
  parsePlainTextReaderDocument,
} from "./plainTextAnalysis";
import { findAllMatchesInText, replaceAllInRange } from "./search";
import { dispatchSearchHighlights, searchHighlightField } from "./cmShared";

describe("Module 1 — Extended text formats & CodeMirror 6 text foundation", () => {
  it("recognizes extended text formats including .log, .ini, .cfg, .conf, .properties, .env, .sql", () => {
    expect(supportedFileKind("D:\\logs\\server.log")).toBe("text");
    expect(supportedFileKind("D:\\godot\\project.cfg")).toBe("text");
    expect(supportedFileKind("D:\\app\\config.ini")).toBe("text");
    expect(supportedFileKind("D:\\etc\\nginx.conf")).toBe("text");
    expect(supportedFileKind("D:\\java\\application.properties")).toBe("text");
    expect(supportedFileKind("D:\\java\\.env")).toBe("text");
    expect(supportedFileKind("D:\\java\\.env.production")).toBe("text");
    expect(supportedFileKind("D:\\db\\migration.sql")).toBe("text");
    expect(isEnvFileName(".env")).toBe(true);
    expect(isEnvFileName(".env.local")).toBe(true);
    expect(joinEntryPath("D:\\proj", ".env.local", "text")).toBe("D:\\proj\\.env.local");
    expect(joinEntryPath("D:\\proj", "query.sql", "text")).toBe("D:\\proj\\query.sql");
    expect(joinEntryPath("D:\\proj", "notes", "text")).toBe("D:\\proj\\notes.txt");
  });

  it("auto-detects syntax flavor by file extension and content heuristics", () => {
    expect(detectTextSyntaxFlavor("app.log")).toBe("log");
    expect(detectTextSyntaxFlavor("application.properties")).toBe("ini");
    expect(detectTextSyntaxFlavor(".env.local")).toBe("ini");
    expect(detectTextSyntaxFlavor("export.sql")).toBe("sql");
    expect(detectTextSyntaxFlavor("notes.txt")).toBe("plain");

    // Heuristic detection inside generic .txt files
    expect(
      detectTextSyntaxFlavor(
        "dump.txt",
        "2026-12-11 20:00:01 INFO Server started\n2026-12-11 20:00:02 ERROR Connection failed\n",
      ),
    ).toBe("log");
    expect(
      detectTextSyntaxFlavor(
        "dump.txt",
        "[display]\nwidth=1920\nheight=1080\nfullscreen=true\n",
      ),
    ).toBe("ini");
    expect(
      detectTextSyntaxFlavor(
        "dump.txt",
        "SELECT id, name FROM users;\nINSERT INTO logs VALUES (1, 'ok');\n",
      ),
    ).toBe("sql");
  });

  it("builds StreamLanguage extensions and performs multi-cursor Ctrl+D selectNextOccurrence", () => {
    expect(getPlainTextLanguageExtension("log").length).toBe(1);
    expect(getPlainTextLanguageExtension("ini").length).toBe(1);
    expect(getPlainTextLanguageExtension("sql").length).toBe(1);
    expect(getPlainTextLanguageExtension("plain").length).toBe(0);
    expect(buildPlainTextHighlightExtension("dark")).toBeDefined();

    const host = document.createElement("div");
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: "alpha beta alpha gamma alpha",
        selection: { anchor: 2 }, // inside first "alpha"
        extensions: [EditorState.allowMultipleSelections.of(true)],
      }),
    });

    // First Ctrl+D selects word "alpha"
    expect(selectNextOccurrence(view)).toBe(true);
    expect(view.state.selection.ranges.map((r) => [r.from, r.to])).toEqual([[0, 5]]);

    // Second Ctrl+D adds second "alpha"
    expect(selectNextOccurrence(view)).toBe(true);
    expect(view.state.selection.ranges.map((r) => [r.from, r.to])).toEqual([
      [0, 5],
      [11, 16],
    ]);

    // Third Ctrl+D adds third "alpha"
    expect(selectNextOccurrence(view)).toBe(true);
    expect(view.state.selection.ranges.map((r) => [r.from, r.to])).toEqual([
      [0, 5],
      [11, 16],
      [23, 28],
    ]);

    // Fourth Ctrl+D finds no more unique matches
    expect(selectNextOccurrence(view)).toBe(false);
    view.destroy();
  });
});

describe("Module 2 — Notepad++ line operations, bookmarks, and Go-to-Line", () => {
  it("cleans, deduplicates, sorts, and batch-transforms lines preserving EOL", () => {
    expect(detectEol("a\r\nb\r\n")).toBe("\r\n");
    expect(convertEol("a\nb\n", "\r\n")).toBe("a\r\nb\r\n");
    expect(convertEol("a\r\nb\r\n", "\n")).toBe("a\nb\n");

    expect(removeEmptyLines("a\r\n   \r\nb\r\n\r\nc")).toEqual({
      text: "a\r\nb\r\nc",
      removed: 2,
    });
    expect(collapseBlankLines("a\n\n\n\nb\n\nc")).toEqual({
      text: "a\n\nb\n\nc",
      removed: 2,
    });
    expect(trimLineWhitespace("  a  \n\tb\t", "both")).toEqual({
      text: "a\nb",
      changed: 2,
    });

    expect(deduplicateLines("b\na\nb\nc\na", "keep-first")).toEqual({
      text: "b\na\nc",
      removed: 2,
      uniqueCount: 3,
    });
    expect(deduplicateLines("b\na\nb\nc\na", "only-duplicates")).toEqual({
      text: "b\na",
      removed: 3,
      uniqueCount: 2,
    });

    expect(sortLines("item10\nitem2\nitem1", "natural-asc")).toBe("item1\nitem2\nitem10");
    expect(sortLines("ccc\na\nbb", "length-asc")).toBe("a\nbb\nccc");
    expect(sortLines("1\n2\n3", "reverse")).toBe("3\n2\n1");

    expect(affixLines("1001\n\n1002", "'", "',", true)).toEqual({
      text: "'1001',\n\n'1002',",
      affected: 2,
    });
    expect(joinLinesWithSeparator("a\n\nb\nc", ", ", true)).toBe("a, b, c");
    expect(splitTextBySeparator("a,b,c", ",")).toBe("a\nb\nc");

    expect(transformTextCase("hello_world_id", "camel")).toBe("helloWorldId");
    expect(transformTextCase("helloWorldId", "snake")).toBe("hello_world_id");
    expect(transformTextCase("hello world", "upper")).toBe("HELLO WORLD");
    expect(transformTextCase("hello world", "title")).toBe("Hello World");
  });

  it("manages CodeMirror bookmarks, jumps across them, and extracts/removes bookmarked lines", () => {
    const host = document.createElement("div");
    let latestCount = 0;
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: "line1\nline2\nline3\nline4",
        extensions: buildBookmarkExtension((count) => {
          latestCount = count;
        }),
      }),
    });

    toggleBookmarkAtPos(view, view.state.doc.line(2).from);
    toggleBookmarkAtPos(view, view.state.doc.line(4).from);
    expect(getBookmarkedLineNumbers(view)).toEqual([2, 4]);
    expect(latestCount).toBe(2);

    // Jump next from line 1 -> line 2 -> line 4 -> wrap to line 2
    view.dispatch({ selection: { anchor: 0 } });
    expect(jumpBookmark(view, "next")).toBe(true);
    expect(view.state.doc.lineAt(view.state.selection.main.head).number).toBe(2);
    expect(jumpBookmark(view, "next")).toBe(true);
    expect(view.state.doc.lineAt(view.state.selection.main.head).number).toBe(4);
    expect(jumpBookmark(view, "next")).toBe(true);
    expect(view.state.doc.lineAt(view.state.selection.main.head).number).toBe(2);
    expect(jumpBookmark(view, "prev")).toBe(true);
    expect(view.state.doc.lineAt(view.state.selection.main.head).number).toBe(4);

    // Pure bookmark line operations
    const text = "line1\nline2\nline3\nline4";
    const marks = new Set([2, 4]);
    expect(extractBookmarkedLines(text, marks)).toBe("line2\nline4");
    expect(removeBookmarkedLines(text, marks)).toEqual({ text: "line1\nline3", removed: 2 });
    expect(keepOnlyBookmarkedLines(text, marks)).toEqual({ text: "line2\nline4", kept: 2 });

    clearAllBookmarks(view);
    expect(getBookmarkedLineNumbers(view)).toEqual([]);
    view.destroy();
  });

  it("parses Go-to-Line input with clamping and optional column", () => {
    expect(parseLineColumnInput("15", 100)).toEqual({ line: 15, col: 1 });
    expect(parseLineColumnInput("42:18", 100)).toEqual({ line: 42, col: 18 });
    expect(parseLineColumnInput("999:5", 50)).toEqual({ line: 50, col: 5 });
    expect(parseLineColumnInput("abc", 50)).toBeNull();
  });
});

describe("Module 3 — Log Filter, Stack Collapse, Reader Chapters & KV Inspector", () => {
  it("filters log lines by level, include/exclude patterns, context, and folds Java stacks", () => {
    const log = [
      "2026-12-11 20:00:01 INFO Booting server",
      "2026-12-11 20:00:02 WARN Slow query 450ms",
      "2026-12-11 20:00:03 ERROR NullPointerException at OrderService",
      "    at com.example.OrderService.create(OrderService.java:42)",
      "    at com.example.ApiController.post(ApiController.java:18)",
      "    ... 12 more",
      "2026-12-11 20:00:04 DEBUG healthcheck ok",
    ].join("\n");

    const all = analyzeLogLines(log, {
      query: "",
      levels: new Set(["error", "warn", "info", "debug", "other"]),
      collapseStacks: true,
    });
    expect(all.counts.error).toBe(1);
    expect(all.counts.warn).toBe(1);
    expect(all.counts.info).toBe(1);
    expect(all.counts.debug).toBe(1);
    const stackItem = all.items.find((item) => item.kind === "stack-group");
    expect(stackItem?.collapsedLines?.length).toBe(3);

    const onlyWarnWithCtx = analyzeLogLines(log, {
      query: "Slow",
      excludeQuery: "healthcheck",
      levels: new Set(["warn"]),
      contextLines: 1,
      collapseStacks: false,
    });
    expect(onlyWarnWithCtx.matchedCount).toBe(1);
    expect(onlyWarnWithCtx.items.map((x) => x.lineNumber)).toEqual([1, 2, 3]);
    expect(onlyWarnWithCtx.items[0].isContext).toBe(true);
    expect(onlyWarnWithCtx.items[1].isMatch).toBe(true);
  });

  it("extracts chapters and paragraphs for Reader Mode and decodes Java .properties Unicode", () => {
    const doc = parsePlainTextReaderDocument(
      "第一卷 序幕\n\n第一章 初遇\n正文第一段 https://example.com\n\nChapter 2 Arrival\nSecond paragraph",
    );
    expect(doc.chapters.map((c) => c.title)).toEqual([
      "第一卷 序幕",
      "第一章 初遇",
      "Chapter 2 Arrival",
    ]);
    expect(doc.chapters[0].level).toBe(1);
    expect(doc.chapters[1].level).toBe(2);
    expect(doc.blocks.filter((b) => b.kind === "paragraph")).toHaveLength(2);

    expect(decodeUnicodeEscapes("\\u4e2d\\u6587")).toBe("中文");
    const sections = parseKeyValueConfig(
      "# comment\napp.title=\\u4e2d\\u6587\n\n[database]\nhost = 127.0.0.1\nport = 5432\n",
    );
    expect(sections).toHaveLength(2);
    expect(sections[0].entries[0].decodedValue).toBe("中文");
    expect(sections[0].entries[0].hasUnicodeEscape).toBe(true);
    expect(sections[1].name).toBe("database");
    expect(sections[1].entries.map((e) => e.key)).toEqual(["host", "port"]);
  });
});

describe("Module 5 — Whole Word search, Replace in Selection, and CodeMirror highlight marks", () => {
  it("respects wholeWord boundaries and replaces only inside selected range", () => {
    const sample = "log logger catalog log";
    const whole = findAllMatchesInText(sample, "log", { wholeWord: true });
    expect(whole.matches.map((m) => [m.start, m.end])).toEqual([
      [0, 3],
      [19, 22],
    ]);

    const replaced = replaceAllInRange(sample, 0, 12, "log", "LOG", { wholeWord: true });
    expect(replaced.count).toBe(1);
    expect(replaced.content).toBe("LOG logger catalog log");
  });

  it("applies and clears persistent search highlight decorations in CodeMirror 6", () => {
    const host = document.createElement("div");
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: "foo bar foo baz foo",
        extensions: [searchHighlightField],
      }),
    });

    dispatchSearchHighlights(
      view,
      [
        { from: 0, to: 3 },
        { from: 8, to: 11 },
        { from: 16, to: 19 },
      ],
      1,
    );
    expect(view.state.field(searchHighlightField).size).toBe(3);

    dispatchSearchHighlights(view, [], -1);
    expect(view.state.field(searchHighlightField).size).toBe(0);
    view.destroy();
  });

  it("handles audit edge cases: CRLF offset mapping, $ wholeWord, overlapping Ctrl+D, and tailWindow logs", () => {
    // CRLF <-> LF offset conversion roundtrip
    const crlf = "alpha\r\nbeta\r\ngamma";
    const gammaRaw = crlf.indexOf("gamma");
    expect(gammaRaw).toBe(13);
    const gammaLf = rawOffsetToLfOffset(crlf, gammaRaw);
    expect(gammaLf).toBe(11);
    expect(lfOffsetToRawOffset(crlf, gammaLf)).toBe(gammaRaw);

    // Whole-word search on $foo should match standalone $foo, not a$foo
    const dollarHits = findAllMatchesInText(" $foo a$foo $foo ", "$foo", { wholeWord: true });
    expect(dollarHits.matches.map((m) => m.start)).toEqual([1, 12]);

    // Ctrl+D on repeating substrings ("aaaa") never collapses overlapping cursors
    const host = document.createElement("div");
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: "aaaa",
        selection: { anchor: 0, head: 2 },
        extensions: [EditorState.allowMultipleSelections.of(true)],
      }),
    });
    expect(selectNextOccurrence(view)).toBe(true);
    expect(view.state.selection.ranges.map((r) => [r.from, r.to])).toEqual([
      [0, 2],
      [2, 4],
    ]);
    // Next Ctrl+D must NOT select overlapping [1, 3] and merge ranges into [0, 4]
    expect(selectNextOccurrence(view)).toBe(false);
    expect(view.state.selection.ranges.map((r) => [r.from, r.to])).toEqual([
      [0, 2],
      [2, 4],
    ]);
    view.destroy();

    // Tail -f window retains the newest lines when truncated
    const manyLines = Array.from({ length: 10 }, (_, i) => `2026-12-11 INFO line-${i + 1}`).join("\n");
    const tailRes = analyzeLogLines(manyLines, {
      query: "",
      levels: new Set(),
      maxItems: 3,
      tailWindow: true,
    });
    expect(tailRes.truncated).toBe(true);
    expect(tailRes.items.map((item) => item.lineNumber)).toEqual([8, 9, 10]);
  });

  it("preserves non-whitespace-delimited suffixes after quotes in parseKeyValueConfig (P2-17)", () => {
    const cfg = [
      'PATH="C:\\Program Files\\App";C:\\Tools',
      'URL="https://example.com"#section',
      'ITEMS="a"; "b"',
      'PATH_COMMENT="C:\\App";C:\\Tools # trailing comment',
      'KEY_HASH="value" # inline comment',
      'KEY_SEMI="value" ; inline comment',
      "KEY_SINGLE='value' # single-quoted comment",
      'KEY_PLAIN="plain"',
    ].join("\n");

    const sections = parseKeyValueConfig(cfg);
    expect(sections).toHaveLength(1);
    const byKey = new Map(sections[0].entries.map((e) => [e.key, e.rawValue]));

    expect(byKey.get("PATH")).toBe('"C:\\Program Files\\App";C:\\Tools');
    expect(byKey.get("URL")).toBe('"https://example.com"#section');
    expect(byKey.get("ITEMS")).toBe('"a"; "b"');
    expect(byKey.get("PATH_COMMENT")).toBe('"C:\\App";C:\\Tools');
    expect(byKey.get("KEY_HASH")).toBe("value");
    expect(byKey.get("KEY_SEMI")).toBe("value");
    expect(byKey.get("KEY_SINGLE")).toBe("value");
    expect(byKey.get("KEY_PLAIN")).toBe("plain");
  });

  it("preserves bookmarks across 1:1 whole-doc transforms and clears them cleanly on filtering/reordering (P2-18)", () => {
    const host = document.createElement("div");
    let latestCount = -1;
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: "  alpha  \n  beta  \n  gamma  \n  delta  ",
        extensions: buildBookmarkExtension((count) => {
          latestCount = count;
        }),
      }),
    });

    toggleBookmarkAtPos(view, view.state.doc.line(1).from);
    toggleBookmarkAtPos(view, view.state.doc.line(2).from);
    toggleBookmarkAtPos(view, view.state.doc.line(4).from);
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 2, 4]);
    expect(latestCount).toBe(3);

    // 1:1 in-place transforms preserve bookmarks on lines 1..N (not destroying lines 2..N)
    const trimmed = trimLineWhitespace(view.state.doc.toString(), "both").text;
    dispatchWholeDocWithBookmarks(view, trimmed, "preserve");
    expect(view.state.doc.toString()).toBe("alpha\nbeta\ngamma\ndelta");
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 2, 4]);
    expect(latestCount).toBe(3);

    const affixed = affixLines(view.state.doc.toString(), "- ", ";").text;
    dispatchWholeDocWithBookmarks(view, affixed, "preserve");
    expect(view.state.doc.toString()).toBe("- alpha;\n- beta;\n- gamma;\n- delta;");
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 2, 4]);

    const upper = transformTextCase(view.state.doc.toString(), "upper");
    dispatchWholeDocWithBookmarks(view, upper, "preserve");
    expect(view.state.doc.toString()).toBe("- ALPHA;\n- BETA;\n- GAMMA;\n- DELTA;");
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 2, 4]);

    // Filtering / reordering transform (e.g. Remove Empty Lines when Line 1 is blank & bookmarked)
    // clears bookmarks atomically so a deleted Line 1 never leaves a ghost bookmark on new Line 1
    dispatchWholeDocWithBookmarks(view, "\nkeep1\nkeep2", [1, 3]);
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 3]);
    expect(latestCount).toBe(2);

    const removedEmpty = removeEmptyLines(view.state.doc.toString(), true).text;
    dispatchWholeDocWithBookmarks(view, removedEmpty, "clear");
    expect(view.state.doc.toString()).toBe("keep1\nkeep2");
    expect(getBookmarkedLineNumbers(view)).toEqual([]);
    expect(latestCount).toBe(0);

    // Reordering (Sort / Reverse) also clears instead of stranding Line 1 bookmark on wrong line
    toggleBookmarkAtPos(view, view.state.doc.line(1).from);
    expect(getBookmarkedLineNumbers(view)).toEqual([1]);
    dispatchWholeDocWithBookmarks(view, sortLines(view.state.doc.toString(), "reverse"), "clear");
    expect(view.state.doc.toString()).toBe("keep2\nkeep1");
    expect(getBookmarkedLineNumbers(view)).toEqual([]);
    expect(latestCount).toBe(0);

    view.destroy();
  });

  it("normalizes literal CRLF inside splitTextBySeparator separators (P2-22)", () => {
    expect(splitTextBySeparator("a;\r\nb;\r\nc", ";\r\n")).toBe("a\r\nb\r\nc");
    expect(splitTextBySeparator("a;\nb;\nc", ";\r\n")).toBe("a\nb\nc");
  });

  it("preserves document EOL when joinLinesWithSeparator separator contains \\n or \\r\\n (P2-16)", () => {
    expect(joinLinesWithSeparator("a\r\nb\r\nc", ";\\n", true)).toBe("a;\r\nb;\r\nc");
    expect(joinLinesWithSeparator("a\r\nb\r\nc", "\\n", true)).toBe("a\r\nb\r\nc");
    expect(joinLinesWithSeparator("a\nb\nc", ";\r\n", false)).toBe("a;\nb;\nc");
    expect(joinLinesWithSeparator("a\r\nb\r\nc", ";\r\n", true)).toBe("a;\r\nb;\r\nc");
    expect(joinLinesWithSeparator("a\r\n\r\nb\r\nc", "\\n\\n", true)).toBe("a\r\n\r\nb\r\n\r\nc");
  });

  it("restores and replays bookmarks accurately across Undo and Redo of whole-doc transforms (P1-10)", () => {
    const host = document.createElement("div");
    let latestCount = -1;
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: "  alpha  \n  beta  \n  gamma  ",
        extensions: [
          history(),
          ...buildBookmarkExtension((count) => {
            latestCount = count;
          }),
        ],
      }),
    });

    toggleBookmarkAtPos(view, view.state.doc.line(1).from);
    toggleBookmarkAtPos(view, view.state.doc.line(3).from);
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 3]);
    expect(latestCount).toBe(2);
    // Manual bookmark toggling does not create fake undo history entries
    expect(undoDepth(view.state)).toBe(0);

    // 1. "preserve" transform (Trim)
    dispatchWholeDocWithBookmarks(
      view,
      trimLineWhitespace(view.state.doc.toString(), "both").text,
      "preserve",
    );
    expect(view.state.doc.toString()).toBe("alpha\nbeta\ngamma");
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 3]);
    expect(latestCount).toBe(2);

    // 2. Immediately follow with "clear" transform (Reverse) — isolated as its own history entry
    dispatchWholeDocWithBookmarks(view, sortLines(view.state.doc.toString(), "reverse"), "clear");
    expect(view.state.doc.toString()).toBe("gamma\nbeta\nalpha");
    expect(getBookmarkedLineNumbers(view)).toEqual([]);
    expect(latestCount).toBe(0);

    // 3. First Undo reverts Reverse AND restores bookmarks [1, 3]
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("alpha\nbeta\ngamma");
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 3]);
    expect(latestCount).toBe(2);

    // 4. Second Undo reverts Trim AND keeps bookmarks [1, 3] (Lines 2..N are NOT wiped!)
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("  alpha  \n  beta  \n  gamma  ");
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 3]);
    expect(latestCount).toBe(2);

    // 5. First Redo reapplies Trim AND preserves bookmarks [1, 3]
    expect(redo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("alpha\nbeta\ngamma");
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 3]);
    expect(latestCount).toBe(2);

    // 6. Second Redo reapplies Reverse AND clears bookmarks cleanly
    expect(redo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("gamma\nbeta\nalpha");
    expect(getBookmarkedLineNumbers(view)).toEqual([]);
    expect(latestCount).toBe(0);

    // 7. Manual clearAllBookmarks without doc edit does not push a history entry
    const depthBeforeClear = undoDepth(view.state);
    clearAllBookmarks(view);
    expect(undoDepth(view.state)).toBe(depthBeforeClear);

    view.destroy();
  });
});
