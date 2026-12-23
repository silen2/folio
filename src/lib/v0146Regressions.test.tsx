import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook } from "@testing-library/react";
import { partitionMarkdownForPreview } from "./markdownChunks";
import {
  collectDefinedMarkdownRefLabels,
  extractMarkdownHeadingsCore,
  isGfmTableStart,
  isLineIndexInsideFence,
} from "./markdownCore";
import {
  findMarkdownTableAtOffset,
  formatAllMarkdownTables,
  parseMarkdownTableLines,
} from "./markdownTable";
import { formatPanguSpacing } from "./pangu";
import { insertOrUpdateMarkdownToc } from "./markdownKnowledge";
import { toggleTaskListCheckbox } from "./markdownHelpers";
import {
  getJsonSchemaCompletions,
  getJsonSchemaHover,
  indexJsonSourceLocations,
  validateJsonAgainstSchema,
  type JsonSchemaObject,
} from "./jsonSchema";
import { parseJsonFlexible } from "./jsonFormats";
import { yamlToJson } from "./jsonConversions";
import {
  computeKvConfigDiff,
  parseKeyValueConfig,
  updateKvConfigEntryValue,
} from "./plainTextAnalysis";
import { validateTomlText } from "./configFormats";
import { updateCsvLocalizationCell } from "./godotLocalization";
import { findAllMatchesInText, replaceAllInRange } from "./search";
import { registerOptimisticCsvTable, useCsvTableAsync } from "../hooks/useCsvTableAsync";
import { MarkdownPreviewArticle } from "../components/editors/MarkdownEditor";
import { Sidebar } from "../components/workspace/Sidebar";
import { TabBar } from "../components/workspace/TabBar";
import type { Translator } from "./i18n";
import type { OpenTab } from "../types/workspace";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "../..");
const t: Translator = (key) => key;

describe("v0.14.6 Full Regression Suite (34 verified audit fixes)", () => {
  it("M1 [P0]: parseReferenceLinkDefAt never consumes block interrupters as multiline URLs or inverts fence parity", () => {
    const fencedDoc = [
      "[label]:",
      "```js",
      "const x = 1;",
      "```",
      "# Real Heading",
      "中文English",
    ].join("\n");
    const lines = fencedDoc.split("\n");
    expect(collectDefinedMarkdownRefLabels(lines, 0).labels.has("label")).toBe(false);
    expect(isLineIndexInsideFence(lines, 2)).toBe(true);
    expect(isLineIndexInsideFence(lines, 4)).toBe(false);
    expect(extractMarkdownHeadingsCore(fencedDoc).map((h) => h.text)).toEqual(["Real Heading"]);
    const pangu = formatPanguSpacing(fencedDoc).text;
    expect(pangu).toContain("const x = 1;");
    expect(pangu).toContain("中文 English");

    for (const interrupter of ["~~~", "---", "===", "$$", "<div>", "<!--"]) {
      const sample = `[k]:\n${interrupter}\nbody`;
      expect(collectDefinedMarkdownRefLabels(sample.split("\n"), 0).labels.has("k")).toBe(false);
    }

    // Valid multiline destination (including angle-bracket & 4-space indented URL) still parses
    const validMultiline = "[ok]:\n    https://example.com\n[ang]:\n<https://example.org>";
    const validLabels = collectDefinedMarkdownRefLabels(validMultiline.split("\n"), 0).labels;
    expect(validLabels.has("ok")).toBe(true);
    expect(validLabels.has("ang")).toBe(true);
  });

  it("M2 & M7 [P1]: GFM table indentState resets across all 5 scanners and 1-column header-without-pipe tables", () => {
    // M2: Indented code immediately after GFM table body row (no blank line) must be recognized as indented code
    const postTable = [
      "| A | B |",
      "| --- | --- |",
      "| 1 | 2 |",
      "    [fakeRef]: https://example.com",
      "    ```js",
      "    # Fake Heading",
      "    <!-- FOLIO-TOC-START -->",
      "",
      "## Real Heading",
    ].join("\n");
    const lines = postTable.split("\n");
    expect(collectDefinedMarkdownRefLabels(lines, 0).labels.has("fakeref")).toBe(false);
    expect(isLineIndexInsideFence(lines, 5)).toBe(false);
    expect(extractMarkdownHeadingsCore(postTable).map((h) => h.text)).toEqual(["Real Heading"]);
    expect(insertOrUpdateMarkdownToc(postTable).text).toContain("    <!-- FOLIO-TOC-START -->");
    const part = partitionMarkdownForPreview(postTable);
    expect(part.refDefsBlock).not.toContain("fakeRef");

    // M7: Valid 1-column GFM table without pipe in header (`Header\n| --- |\n| val |`)
    const oneCol = "Header\n| --- |\n| val |\n";
    expect(isGfmTableStart("Header", "| --- |")).toBe(true);
    expect(isGfmTableStart("Header", "---")).toBe(false); // Setext H2, NOT a table
    const parsed = parseMarkdownTableLines(oneCol.trim().split("\n"));
    expect(parsed?.headers).toEqual(["Header"]);
    expect(parsed?.rows).toEqual([["val"]]);
    expect(findMarkdownTableAtOffset(oneCol, 2)?.table.headers).toEqual(["Header"]);
    expect(formatAllMarkdownTables(oneCol).text).toContain("| Header |");
    expect(extractMarkdownHeadingsCore(oneCol)).toHaveLength(0);
  });

  it("M3 [P1]: Pangu multiline link scanner preserves quoted parens, < continuations, block-interrupted ](, and closing-line comments/math", () => {
    const quotedParens = '[a](https://example.com/文档v1\n  "标题(1)继续\n  结束)完成") 中文1';
    const out1 = formatPanguSpacing(quotedParens).text;
    expect(out1).toContain("https://example.com/文档v1");
    expect(out1).toContain('"标题(1)继续\n  结束)完成") 中文 1');

    const angleCont = '[a](https://example.com/文档v1\n"标题\n<bar)") 中文2';
    const out2 = formatPanguSpacing(angleCont).text;
    expect(out2).toContain("https://example.com/文档v1");
    expect(out2).toContain('<bar)") 中文 2');

    const blockInterrupted = "[a](https://example.com\n# 标题1\n)";
    expect(formatPanguSpacing(blockInterrupted).text).toContain("# 标题 1");

    const closingComment = '[a](https://example.com/v1\n"t") <!-- 中文1\n继续2 -->\n正文3';
    const out4 = formatPanguSpacing(closingComment).text;
    expect(out4).toContain("<!-- 中文1\n继续2 -->");
    expect(out4).toContain("正文 3");
  });

  it("M4, M5 & M8 [P1/P2]: Footnote extraction, footnote boundaries (Setext/GFM/quote lazy), and task continuation lines", () => {
    // M4: inner link after unbalanced outer `(`, unmatched `](`, bare GFM autolink, `[` in footnote ID
    const m4Doc = [
      "[a](foo(bar[b](https://example.com/[^1])",
      "foo](bar[^2])",
      "Visit https://example.com/[^3] now",
      "Invalid [^a[b] ref",
      "",
      "[^1]: ghost-inner",
      "[^2]: live-unmatched",
      "[^3]: ghost-autolink",
      "[^a[b]: invalid-id",
    ].join("\n");
    const m4Ids = partitionMarkdownForPreview(m4Doc).footnotes.map((f) => f.id);
    expect(m4Ids).not.toContain("1");
    expect(m4Ids).toContain("2");
    expect(m4Ids).not.toContain("3");
    expect(m4Ids).not.toContain("a[b");

    // M5: Setext heading & GFM table inside footnote close lazy continuation; blockquote footnote allows lazy continuation
    const m5Setext = [
      "See [^1].",
      "",
      "[^1]: Intro",
      "",
      "    Title",
      "    ===",
      "Col0 [^2]",
      "",
      "[^2]: body-after-setext",
    ].join("\n");
    const p5a = partitionMarkdownForPreview(m5Setext);
    expect(p5a.footnotes.find((f) => f.id === "2")?.bodyRefCount).toBe(1);

    const m5Table = [
      "See [^1].",
      "",
      "[^1]: Intro",
      "",
      "    | A |",
      "    | --- |",
      "    | 1 |",
      "Col0 [^3]",
      "",
      "[^3]: body-after-table",
    ].join("\n");
    const p5b = partitionMarkdownForPreview(m5Table);
    expect(p5b.footnotes.find((f) => f.id === "3")?.bodyRefCount).toBe(1);

    const m5QuoteLazy = [
      "See [^1].",
      "",
      "> [^1]: Note",
      "Lazy col0 [^4]",
      "",
      "[^4]: nested-in-fn1",
    ].join("\n");
    const p5c = partitionMarkdownForPreview(m5QuoteLazy);
    expect(p5c.footnotes.find((f) => f.id === "1")?.definitionText).toContain("Lazy col0 [^4]");

    // M8: `- [ ]\n  ===` is a Setext heading (not a task); `- [ ]\n  2. cont` is a valid task continuation
    const setextTask = "- [ ]\n  ===\n- [ ] Real task\n";
    expect(toggleTaskListCheckbox(setextTask, 0)).toBe("- [ ]\n  ===\n- [x] Real task\n");
    const orderedContTask = "- [ ]\n  2. cont\n";
    expect(toggleTaskListCheckbox(orderedContTask, 0)).toBe("- [x]\n  2. cont\n");
  });

  it("J1, J2, J8 [P1/P2]: JSONL BOM indexing, unclosed string autocomplete safety, and JSONL prefixItems malformed-line skipping", () => {
    // J1: UTF-8 BOM in JSONL must not drop record 0 or shift line-2 errors to line 1
    const bomJsonl = '\uFEFF{"a": 1}\n{"a": "bad"}';
    const parsed = parseJsonFlexible(bomJsonl, "events.jsonl");
    expect(parsed.ok).toBe(true);
    const spans = indexJsonSourceLocations(bomJsonl, true);
    expect(spans.get("/0/a")?.line).toBe(1);
    expect(spans.get("/1/a")?.line).toBe(2);
    const schema = {
      type: "array",
      items: {
        type: "object",
        properties: { a: { type: "number", description: "Numeric ID" } },
      },
    };
    if (parsed.ok) {
      const issues = validateJsonAgainstSchema(bomJsonl, parsed.data, schema, { isJsonl: true });
      expect(issues[0]?.line).toBe(2);
    }
    const hover = getJsonSchemaHover('\uFEFF{"a": 1}\n{"a": 2}', 3, schema, { isJsonl: true });
    expect(hover?.description).toBe("Numeric ID");

    // J2: Unclosed string autocomplete must never swallow `,`, `}`, `]`
    const propSchema = {
      type: "object",
      properties: {
        name: { type: "string" },
        a: { type: "number" },
        env: { type: "string", enum: ["prod", "dev"] },
      },
    };
    const comp1 = getJsonSchemaCompletions('{"a": 1, "na}', 12, propSchema);
    expect(comp1?.from).toBe(10);
    expect(comp1?.to).toBe(12);

    const comp2 = getJsonSchemaCompletions('{"na, "existing": 1}', 4, propSchema);
    expect(comp2?.from).toBe(2);
    expect(comp2?.to).toBe(4);

    const comp3 = getJsonSchemaCompletions('{"env": "pr}', 11, propSchema);
    expect(comp3?.from).toBe(9);
    expect(comp3?.to).toBe(11);

    // J8: Malformed JSONL lines before cursor must not increment prefixItems recordIdx
    const tupleSchema: JsonSchemaObject = {
      type: "array",
      prefixItems: [
        { type: "object", properties: { firstOnly: { type: "string" } } },
        { type: "object", properties: { secondOnly: { type: "string" } } },
      ],
    };
    const compTuple = getJsonSchemaCompletions('{"bad\n{"', 8, tupleSchema, { isJsonl: true });
    expect(compTuple?.items.map((item) => item.label)).toContain("firstOnly");
    expect(compTuple?.items.map((item) => item.label)).not.toContain("secondOnly");
  });

  it("J3, J4, J5, J6, J7, J9, J10, J11, J12 [P1/P2]: YAML flow/quoted, TOML inline/triple/array, KV separator/diff, and Godot BOM", () => {
    // J3: YAML multiline flow cross-line atTokenStart & afterFlowOrQuoted
    expect(yamlToJson("items: [\n  hello\n  's # comment with ]\n]")).toEqual({
      items: ["hello 's"],
    });
    expect(yamlToJson('items: [\n  hello\n  "world # real comment\n]')).toEqual({
      items: ['hello "world'],
    });
    expect(yamlToJson('obj: {\n  "a"\n  :"val # not comment"\n}')).toEqual({
      obj: { a: "val # not comment" },
    });

    // J4: YAML double-quoted escaped line break inside multiline flow collections
    expect(yamlToJson('items: [\n  "hello \\\n  world"\n]')).toEqual({
      items: ["hello world"],
    });
    expect(yamlToJson('items: [\n  "hello\\\n  \\"world"\n]')).toEqual({
      items: ['hello"world'],
    });

    // J12: YAML block-context multiline double- and single-quoted scalars
    expect(yamlToJson('msg: "hello\n  world"')).toEqual({ msg: "hello world" });
    expect(yamlToJson("msg: 'hello\n  world'")).toEqual({ msg: "hello world" });

    // J5: Multiline TOML triple-quoted string preserves delimiters and inline comment on update
    const mlBasic = 'desc = """\nhello\nworld\n""" # note\n';
    const mlBasicEntry = parseKeyValueConfig(mlBasic)[0].entries[0];
    expect(updateKvConfigEntryValue(mlBasic, mlBasicEntry, "updated")).toBe(
      'desc = """updated""" # note\n',
    );
    const mlLit = "desc = '''\nhello\nworld\n'''\n";
    const mlLitEntry = parseKeyValueConfig(mlLit)[0].entries[0];
    expect(updateKvConfigEntryValue(mlLit, mlLitEntry, "updated")).toBe("desc = '''updated'''\n");

    // J6: KV `key : value` with space before `:` and URL containing `=`
    const kvColon = parseKeyValueConfig("my.key : value\nurl : https://example.com?a=1\n")[0].entries;
    expect(kvColon).toHaveLength(2);
    expect(kvColon[0]).toMatchObject({ key: "my.key", rawValue: "value" });
    expect(kvColon[1]).toMatchObject({ key: "url", rawValue: "https://example.com?a=1" });

    // J7: KV `decodedValue` consistent backslash semantics across `\uXXXX` coexistence
    expect(
      computeKvConfigDiff('MSG="\\u4e2d\\\\u0041"', 'MSG="中\\\\u0041"', { decodeUnicode: true })
        .identical,
    ).toBe(true);
    expect(
      computeKvConfigDiff('A="\\u4e2d\\\\n"', 'A="中\\\\n"', { decodeUnicode: true }).identical,
    ).toBe(true);

    // J9: Multiline TOML inline tables with `#` comments after commas pass validation
    expect(validateTomlText("a = {\n  x = 1, # comment\n  y = 2\n}\n").ok).toBe(true);
    expect(validateTomlText("a = [\n  {\n    x = 1, # note: a, b\n    y = 2\n  }\n]\n").ok).toBe(
      true,
    );

    // J10: Multiline TOML array with `#` comments stays a valid unquoted array on save
    const tomlArr = 'tags = [\n  "a", # first tag\n  "b"\n]\n';
    const arrEntry = parseKeyValueConfig(tomlArr)[0].entries[0];
    expect(arrEntry.rawValue).toBe('[ "a", "b" ]');
    expect(updateKvConfigEntryValue(tomlArr, arrEntry, arrEntry.rawValue)).toBe(
      'tags = [ "a", "b" ]\n',
    );

    // J11: Godot localization CSV preserves UTF-8 BOM
    const bomRes = updateCsvLocalizationCell("\uFEFFkeys,en,zh\nDLG_001,Hello,你好\n", {
      keyColumn: "keys",
      code: "DLG_001",
      updates: { zh: "您好" },
    });
    expect(bomRes.content.startsWith("\uFEFF")).toBe(true);
    expect(bomRes.content).toContain("您好");
  });

  it("C1, C2, C3, C4 [P1/P2]: Selection-scoped regex lookbehind, wholeWord backtracking, range-crossing rewind & nullable escapes", () => {
    // C1: Lookbehind containing `$`, `\b`, or `(?=...)` inspects real right context
    expect(
      findAllMatchesInText("foo bar", "(?<=foo$)", { regex: true }, 100, { from: 0, to: 3 }).matches,
    ).toHaveLength(0);
    expect(
      findAllMatchesInText("foobar", "(?<=foo(?=bar))", { regex: true }, 100, { from: 0, to: 3 })
        .matches,
    ).toHaveLength(1);
    expect(
      findAllMatchesInText("foobar", "(?<=foo\\b)", { regex: true }, 100, { from: 0, to: 3 }).matches,
    ).toHaveLength(0);

    // C2: Selection-scoped `regex: true` + `wholeWord: true` backtracks `foo!?` to `"foo"` on `"foo!bar"` `[0, 4)`
    const c2 = findAllMatchesInText(
      "foo!bar",
      "foo!?",
      { regex: true, wholeWord: true },
      100,
      { from: 0, to: 4 },
    );
    expect(c2.matches.map((m) => [m.text, m.start, m.end])).toEqual([["foo", 0, 3]]);

    // C3: Range-crossing match rewinds `lastIndex` so subsequent in-range matches (`"bar"`) are found and replaced
    const c3 = findAllMatchesInText(
      "foo bar baz",
      "foo.*baz|bar\\b",
      { regex: true },
      100,
      { from: 0, to: 7 },
    );
    expect(c3.matches.map((m) => [m.text, m.start, m.end])).toEqual([["bar", 4, 7]]);
    const c3Rep = replaceAllInRange(
      "foo bar baz",
      0,
      7,
      "foo.*baz|bar\\b",
      "QUX",
      { regex: true },
    );
    expect(c3Rep.count).toBe(1);
    expect(c3Rep.content).toBe("foo QUX baz");

    // C4: Leading-zero quantifier, backreferences, octal escape, non-hex `\x` after `\b` respect right context
    expect(
      findAllMatchesInText("foobar", "\\ba{00,3}", { regex: true }, 100, { from: 0, to: 3 }).matches
        .map((m) => m.start),
    ).toEqual([0]);
    expect(
      findAllMatchesInText("foobar", "()\\b\\1", { regex: true }, 100, { from: 0, to: 3 }).matches
        .map((m) => m.start),
    ).toEqual([0]);
    expect(
      findAllMatchesInText("foobar", "(?<g>)\\b\\k<g>", { regex: true }, 100, { from: 0, to: 3 })
        .matches.map((m) => m.start),
    ).toEqual([0]);
    expect(
      findAllMatchesInText("foobar", "\\b\\x?()", { regex: true }, 100, { from: 0, to: 3 }).matches
        .map((m) => m.start),
    ).toEqual([0]);
  });

  it("M6, M9, C5, C8, R4, R5: Chunked preview search & offscreen jump, large xlsx rename, popover dispatch, and CSS contracts", () => {
    // M6: Chunked preview search count aligns with DOM `<mark>` on footnotes w/ fences, angle links, raw HTML, unclosed comment, and ref defs
    const filler = Array.from({ length: 1300 }, (_, i) => `Filler line ${i}`).join("\n");
    const md = [
      "Visible target here.",
      "Angle [visible](<https://example.com/target>) link.",
      '<span data-secret="target">plain</span>',
      "Para line",
      "[target]: https://example.com/ref",
      "",
      "Unclosed <!-- target",
      "",
      "After blank target.",
      "",
      "See [^1].",
      "",
      "[^1]: Footnote body",
      "",
      "    ```js",
      "    // fence inside fn",
      "    ```",
      "",
      "    [fnlink](https://example.com/target) and fn target",
      "",
      filler,
    ].join("\n");
    const counts: number[] = [];
    render(
      <MarkdownPreviewArticle
        value={md}
        onOpenLink={vi.fn()}
        searchHighlight={{ query: "target", activeIndex: 0, caseSensitive: false, regex: false }}
        onPreviewMatchCount={(n) => counts.push(n)}
        t={t}
      />,
    );
    // Expected visible matches:
    // 1. "Visible target here." (1)
    // 2. "[target]: https://example.com/ref" -> paragraph continuation, NOT ref def -> visible text "[target]: ..." (1)
    // 3. "Unclosed <!-- target" -> unclosed inline comment renders literal text (1)
    // 4. "After blank target." (1)
    // 5. Footnote body "and fn target" (1) — link URL `https://example.com/target` stripped!
    // Angle link URL & raw HTML attr `data-secret="target"` stripped!
    expect(counts.at(-1)).toBe(5);

    // M9: Offscreen chunk heading jump matches inline-code HTML entities (`## \`a &amp; b\``)
    const entityDoc = `# Start\n\n${filler}\n\n## \`a &amp; b\`\n\nTail\n`;
    render(
      <div className="markdown-preview-scroll">
        <MarkdownPreviewArticle value={entityDoc} onOpenLink={vi.fn()} t={t} />
      </div>,
    );
    act(() => {
      window.dispatchEvent(
        new CustomEvent("folio:scroll-md-heading", { detail: { heading: "a &amp; b" } }),
      );
    });
    expect(document.getElementById("a-amp-b")).not.toBeNull();

    // C5: Large (>= 200 KB) `.xlsx` active-sheet rename keeps `useCsvTableAsync` returning the parsed table synchronously
    const bigCsv = "id,val\n" + Array.from({ length: 15_000 }, (_, i) => `${i},row_${i}`).join("\n");
    expect(bigCsv.length).toBeGreaterThan(200_000);
    const fakeTable = {
      keys: ["col_0", "col_1"],
      headers: ["id", "val"],
      rows: [{ __rowId: "r0", col_0: "0", col_1: "row_0" }],
      delimiter: ",",
    };
    registerOptimisticCsvTable(bigCsv, fakeTable, { csvHasHeader: true, locale: "zh-CN" });
    const { result, rerender } = renderHook(
      ({ sheet }: { sheet: string }) =>
        useCsvTableAsync({
          isCsv: true,
          csvViewMode: "table",
          docIdentity: `D:\\ws\\book.xlsx::${sheet}`,
          content: bigCsv,
          csvHasHeader: true,
          locale: "zh-CN",
        }),
      { initialProps: { sheet: "Sheet1" } },
    );
    expect(result.current).toBe(fakeTable);
    // Simulate clearing global optimistic cache (as if another edit happened) and renaming active sheet
    registerOptimisticCsvTable("other", { keys: [], headers: [], rows: [], delimiter: "," });
    rerender({ sheet: "RenamedSheet" });
    expect(result.current).toBe(fakeTable);

    // C6: CsvEditor guards hidden columns in focusedCellRecord/handleOpenCellEditor and filtered-out rows in getTargetRowIndex
    const csvEditorTsx = fs.readFileSync(
      path.join(REPO_ROOT, "src/components/editors/CsvEditor.tsx"),
      "utf8",
    );
    expect(csvEditorTsx).toContain("if (effectiveHiddenColKeys.has(focusedCell.colKey))");
    expect(csvEditorTsx).toContain(
      "if (focusedCell && (!isFiltered || displayedRows.some((r) => r.__rowId === focusedCell.rowId)))",
    );

    // C7: TabBar cross-pin drag (`P2` onto `U2`) never displays a phantom reorder indicator
    const mkTab = (name: string, pinned: boolean): OpenTab => ({
      node: {
        name,
        path: `D:\\ws\\${name}`,
        is_dir: false,
        extension: "md",
      },
      content: "",
      savedContent: "",
      encoding: "utf-8",
      savedEncoding: "utf-8",
      pinned,
      viewMode: "preview",
      jsonViewMode: "code",
      csvViewMode: "table",
      csvHasHeader: true,
    });
    const tabs: OpenTab[] = [
      mkTab("p1.md", true),
      mkTab("p2.md", true),
      mkTab("u1.md", false),
      mkTab("u2.md", false),
    ];
    const onReorder = vi.fn();
    const { container: tabContainer } = render(
      <TabBar
        tabs={tabs}
        activePath={tabs[0].node.path}
        comparePair={null}
        onSelectTab={vi.fn()}
        onCloseTab={vi.fn()}
        onReorderTabs={onReorder}
        t={t}
      />,
    );
    const barEl = tabContainer.querySelector(".tab-bar") as HTMLElement;
    const scrollEl = tabContainer.querySelector(".tab-bar-scroll") as HTMLElement;
    const itemEls = Array.from(tabContainer.querySelectorAll<HTMLElement>(".tab-item"));
    const makeRect = (left: number, width: number): DOMRect =>
      ({
        left,
        right: left + width,
        top: 0,
        bottom: 35,
        width,
        height: 35,
        x: left,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    vi.spyOn(barEl, "getBoundingClientRect").mockReturnValue(makeRect(0, 500));
    vi.spyOn(scrollEl, "getBoundingClientRect").mockReturnValue(makeRect(0, 500));
    itemEls.forEach((el, idx) => {
      vi.spyOn(el, "getBoundingClientRect").mockReturnValue(makeRect(idx * 100, 100));
    });
    // Drag P2 (index 1, pinned) onto right edge of U2 (index 3, unpinned, x=390)
    fireEvent.pointerDown(itemEls[1], { button: 0, pointerId: 1, clientX: 150, clientY: 16 });
    fireEvent.pointerMove(window, { pointerId: 1, pointerType: "mouse", buttons: 1, clientX: 390, clientY: 16 });
    expect(itemEls[3].classList.contains("is-drop-after")).toBe(false);
    expect(itemEls[3].classList.contains("is-drop-before")).toBe(false);
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 390, clientY: 16 });
    expect(onReorder).not.toHaveBeenCalled();

    // C8: Opening Sidebar filter popover dispatches `folio:dismiss-popovers`
    const dismissSpy = vi.fn();
    window.addEventListener("folio:dismiss-popovers", dismissSpy);
    const { getByLabelText } = render(
      <Sidebar
        workspaceName="ws"
        width={240}
        nodes={[]}
        expanded={new Set()}
        kinds={new Set(["md", "json", "csv", "text"])}
        canGoBack={false}
        canGoForward={false}
        menuOpen={false}
        findShortcut="Ctrl+Shift+F"
        themePreference="light"
        locale="zh-CN"
        onToggleMenu={vi.fn()}
        onCollapseSidebar={vi.fn()}
        onOpenSearch={vi.fn()}
        onHistory={vi.fn()}
        onToggleKind={vi.fn()}
        onLocateActive={vi.fn()}
        onNewEntry={vi.fn()}
        onToggleDir={vi.fn()}
        onOpenFile={vi.fn()}
        onOpenContextMenu={vi.fn()}
        onRenameNode={vi.fn()}
        onDeleteNode={vi.fn()}
        onSelectTheme={vi.fn()}
        onToggleLocale={vi.fn()}
        onOpenSettings={vi.fn()}
        t={t}
      />,
    );
    fireEvent.click(getByLabelText("筛选文件类型"));
    expect(dismissSpy).toHaveBeenCalledTimes(1);
    window.removeEventListener("folio:dismiss-popovers", dismissSpy);

    // R4 & R5: CSS & App.tsx narrow-topbar protection and dark-theme `var(--text-inverse)` contrast
    const wsCss = fs.readFileSync(path.join(REPO_ROOT, "src/styles/workspace.css"), "utf8");
    const baseCss = fs.readFileSync(path.join(REPO_ROOT, "src/styles/base.css"), "utf8");
    const textCss = fs.readFileSync(path.join(REPO_ROOT, "src/styles/editor-text.css"), "utf8");
    const jsonCss = fs.readFileSync(path.join(REPO_ROOT, "src/styles/editor-json.css"), "utf8");
    const appTsx = fs.readFileSync(path.join(REPO_ROOT, "src/App.tsx"), "utf8");

    expect(appTsx).toContain("Math.max(200, viewportWidth - 520)");
    expect(wsCss).toMatch(/\.tab-drag-ghost-badge\.is-detach\s*\{[\s\S]*?color:\s*var\(--text-inverse\)/);
    expect(baseCss).toMatch(/\.btn-danger\s*\{[\s\S]*?color:\s*var\(--text-inverse\)/);
    expect(textCss).toMatch(/\.text-menu-count\s*\{[\s\S]*?color:\s*var\(--text-inverse\)/);
    expect(jsonCss).toMatch(/\.json-inline-btn\.is-confirm\s*\{[\s\S]*?color:\s*var\(--text-inverse\)/);
    expect(wsCss).toContain("@media (max-width: 860px)");
  });
});
