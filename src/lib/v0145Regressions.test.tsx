import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { partitionMarkdownForPreview, hasPotentialMarkdownMath } from "./markdownChunks";
import {
  collectDefinedMarkdownRefLabels,
  findFrontmatterEndLine,
  extractMarkdownHeadingsCore,
} from "./markdownCore";
import { formatAllMarkdownTables } from "./markdownTable";
import { formatPanguSpacing } from "./pangu";
import { preprocessWikiLinks, extractMarkdownLinksAndImages } from "./markdownKnowledge";
import {
  continueMarkdownListOnEnter,
  extractFrontmatter,
  toggleTaskListCheckbox,
  toggleTaskListCheckboxAtLine,
} from "./markdownHelpers";
import { buildStandaloneHtmlDocument } from "./exportDoc";
import { parseKeyValueConfig, updateKvConfigEntryValue } from "./plainTextAnalysis";
import { indexJsonSourceLocations, validateJsonAgainstSchema } from "./jsonSchema";
import { parseJsonFlexible } from "./jsonFormats";
import { extractPlaythroughStep } from "./godotLocalization";
import { minifyXmlText, validateTomlText, validateXmlText } from "./configFormats";
import { yamlToJson } from "./jsonConversions";
import {
  convertJsonValueType,
  diagnoseJsonSyntax,
  jsonPathAtOffset,
} from "./jsonTools";
import { unwrapRawBigIntSentinel } from "./jsonShared";
import { findAllMatchesInText, replaceAllInRange } from "./search";
import { parseXlsxBase64 } from "./excelWorkbook";
import { parseChangelogSections } from "./changelog";
import { renderTemplateContent } from "./templates";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "../..");

describe("v0.14.5 Full Regression Suite (56 verified audit fixes)", () => {
  it("P0-1, P1-30/32, P2-18/21: CSS contracts preserve StatusBar popovers, JSON dropdown layering, narrow topbar & toolbar wrapping", () => {
    const chromeCss = fs.readFileSync(path.join(REPO_ROOT, "src/styles/chrome.css"), "utf8");
    const jsonCss = fs.readFileSync(path.join(REPO_ROOT, "src/styles/editor-json.css"), "utf8");
    const mdCss = fs.readFileSync(path.join(REPO_ROOT, "src/styles/editor-markdown.css"), "utf8");
    const csvCss = fs.readFileSync(path.join(REPO_ROOT, "src/styles/editor-csv.css"), "utf8");
    const cmpCss = fs.readFileSync(path.join(REPO_ROOT, "src/styles/editor-compare.css"), "utf8");
    const wsCss = fs.readFileSync(path.join(REPO_ROOT, "src/styles/workspace.css"), "utf8");

    // P0-1: .canvas-footer must stay overflow: visible so .encoding-popover and .zoom-popover are never clipped
    expect(chromeCss).toMatch(/\.canvas-footer\s*\{[\s\S]*?overflow:\s*visible/);
    // P2-18: .json-code-toolbar must NOT establish z-index: 10 stacking context trapping .json-tools-popover below .find-bar
    expect(jsonCss).toMatch(/\.csv-filter-bar\.json-code-toolbar\s*\{[\s\S]*?z-index:\s*auto/);
    expect(jsonCss).toMatch(/\.json-tools-popover\.json-schema-popover\s*\{[\s\S]*?overflow-y:\s*auto/);
    expect(jsonCss).toContain(".json-tools-popover.is-align-right");
    // P1-32: Markdown & CSV toolbars wrap cleanly without clipping buttons
    expect(mdCss).toMatch(/\.md-source-toolbar\s*\{[\s\S]*?flex-wrap:\s*wrap/);
    expect(csvCss).toMatch(/\.csv-filter-bar\s*\{[\s\S]*?flex-wrap:\s*wrap/);
    // P2-21: Frontmatter tags, Mermaid copy button, and sidebar search label stay single-line
    expect(cmpCss).toMatch(/\.frontmatter-tag\s*\{[\s\S]*?white-space:\s*nowrap/);
    expect(mdCss).toMatch(/\.md-code-copy\s*\{[\s\S]*?white-space:\s*nowrap/);
    expect(wsCss).toMatch(/\.sidebar-search-label\s*\{[\s\S]*?text-overflow:\s*ellipsis/);
    // P1-30: Compact narrow-viewport topbar rule keeps window controls inside viewport
    expect(wsCss).toContain("@media (max-width: 960px)");
  });

  it("P1-1..4, P1-8..9: Markdown chunking, nested footnotes, container unclosed blocks, ref defs & transitive scans", () => {
    // P1-1: Unclosed fence/math inside blockquote/list & Type-6 HTML block must NOT emit bogus unprefixed closers or drop trailers
    const bqFence = partitionMarkdownForPreview("See [x][r].\n\n[r]: https://a.dev\n\n> ```ts\n> const a = 1;\n");
    const bqLast = bqFence.chunks[bqFence.chunks.length - 1];
    expect(bqLast.endsInOpenBlock).toBe(false);
    expect(bqLast.openBlockCloser).toBeUndefined();

    const type6Html = partitionMarkdownForPreview("See [x][r].\n\n[r]: https://a.dev\n\n<div>\nhello\n");
    expect(type6Html.chunks[type6Html.chunks.length - 1].endsInOpenBlock).toBe(false);

    // P1-2: Multi-line GFM footnote with 4-space indented $$ math / HTML / comment stays intact
    const fnMath = partitionMarkdownForPreview(
      "See [^1].\n\n[^1]: Derivation:\n\n    $$\n    E = mc^2\n    $$\n\n    End of proof.\n",
    );
    expect(fnMath.footnotes).toHaveLength(1);
    expect(fnMath.footnotes[0].definitionText).toContain("E = mc^2");
    expect(fnMath.footnotes[0].definitionText).toContain("End of proof.");

    // P1-3: Blockquote-nested footnote followed by bare `>` closes cleanly and collects `[^2]` body ref
    const bqFn = partitionMarkdownForPreview(
      "See [^1].\n\n> [^1]: Note one\n>\n> Para referencing [^2].\n\n[^2]: Note two\n",
    );
    expect(bqFn.footnotes.find((f) => f.id === "1")?.definitionText).toBe("[^1]: Note one");
    expect(bqFn.footnotes.find((f) => f.id === "2")?.bodyRefCount).toBe(1);

    // P1-4: List continuation / nested list / list-blockquote / tab-straddled footnote + reject non-interrupting `2. [^1]:`
    expect(
      partitionMarkdownForPreview("See [^1].\n\n- item\n\n  [^1]: inside list cont\n").footnotes,
    ).toHaveLength(1);
    expect(
      partitionMarkdownForPreview("See [^1].\n\n- - [^1]: nested list\n").footnotes,
    ).toHaveLength(1);
    expect(
      partitionMarkdownForPreview("See [^1].\n\n- > [^1]: list quote\n").footnotes,
    ).toHaveLength(1);
    const tabFn = partitionMarkdownForPreview("See [^1].\n\n- [^1]: first\n\n\t  second para\n");
    expect(tabFn.footnotes[0]?.definitionText).toContain("second para");
    expect(
      partitionMarkdownForPreview("See [^1].\n\nParagraph\n2. [^1]: not a footnote\n").footnotes,
    ).toHaveLength(0);

    // P1-8: Ghost footnotes rejected (URL, HTML attr, multiline comment, mismatched `$`, fenced code inside footnote) & real footnotes preserved
    const ghosts = partitionMarkdownForPreview(
      [
        'See [link](https://example.com/[^1]) and <span title="[^2]">hi</span>.',
        "Intro <!-- comment",
        "[^3]",
        "--> end.",
        "Text $a$$ [^4] $b$",
        "See [^real] and \\<!-- [^esc] --> and <!-- ` --> [^tok] `.",
        "",
        "[^1]: g1",
        "[^2]: g2",
        "[^3]: g3",
        "[^4]: g4",
        "[^real]: Ex:",
        "",
        "    ```md",
        "    [^ghost]",
        "    ```",
        "",
        "[^ghost]: hidden",
        "[^esc]: real-esc",
        "[^tok]: real-tok",
      ].join("\n"),
    );
    const fnIds = ghosts.footnotes.map((f) => f.id);
    expect(fnIds).not.toContain("1");
    expect(fnIds).not.toContain("2");
    expect(fnIds).not.toContain("3");
    expect(fnIds).not.toContain("4");
    expect(fnIds).not.toContain("ghost");
    expect(fnIds).toContain("real");
    expect(fnIds).toContain("esc");
    expect(fnIds).toContain("tok");

    // P1-9: Reject non-interrupting `2. [ref]: url`, while collecting `[r]: url` inside a footnote definition
    const badRef = collectDefinedMarkdownRefLabels(
      ["Paragraph line", "2. [ref]: https://example.com"],
      0,
    );
    expect(badRef.labels.has("ref")).toBe(false);

    const fnRef = partitionMarkdownForPreview(
      "See [link][r] and [^1].\n\n[^1]: Footnote\n\n    [r]: https://example.com\n",
    );
    expect(fnRef.refDefsBlock).toContain("[r]: https://example.com");
  });

  it("P1-5/7/10/11 & P2-3/4/5: Pangu, Table formatting, post-table blocks, listed footnote math/tasks, Enter continuation, BOM frontmatter & HTML export", () => {
    // P1-5: Pangu preserves code spans with `](`, multiline URLs with parens, nested relative links, and footnote IDs in link labels
    const codeSpanPangu = formatPanguSpacing("调用 `示例v1[0](x` 后，\n返回结果1(含中文2)结束。");
    expect(codeSpanPangu.text).toContain("`示例v1[0](x`");
    expect(codeSpanPangu.text).toContain("返回结果 1(含中文 2) 结束。");

    const multiUrl = formatPanguSpacing("[示例](\nhttps://example.com/a(1)/文档v2\n)");
    expect(multiUrl.text).toContain("https://example.com/a(1)/文档v2");

    const nestedLink = formatPanguSpacing("[外层 [内层](./指南v1.md)](./外层.md)");
    expect(nestedLink.text).toContain("(./指南v1.md)");

    const fnInLink = formatPanguSpacing("[查看说明[^注v1]](https://example.com)\n\n[^注v1]: 注释");
    expect(fnInLink.text).toContain("[^注v1]");

    // P1-7: Empty list markers (`-`, `1.`) after a GFM table are NOT absorbed into the table
    const tableAndEmptyList = "| A | B |\n| --- | --- |\n| 1 | 2 |\n-\n  next item\n";
    const formattedTbl = formatAllMarkdownTables(tableAndEmptyList).text;
    expect(formattedTbl).toContain("\n-\n  next item");
    expect(formattedTbl).not.toContain("| - ");

    // P1-10: Indented code and `2. [ ]` task immediately after GFM table
    const postTableCode = "| A | B |\n| --- | --- |\n| 1 | 2 |\n    [[NotAWiki]] 中文English ![fake](missing.png)\n";
    expect(preprocessWikiLinks(postTableCode)).toContain("    [[NotAWiki]]");
    expect(formatPanguSpacing(postTableCode).text).toContain("    [[NotAWiki]] 中文English");
    expect(extractMarkdownLinksAndImages(postTableCode)).toHaveLength(0);

    const postTableTask = "| A | B |\n| --- | --- |\n| 1 | 2 |\n2. [ ] Task after table\n- [ ] Second task\n";
    expect(toggleTaskListCheckbox(postTableTask, 0)).toContain("2. [x] Task after table");

    // P1-11: Listed footnote `- [^1]:` 6-space continuation math & task checkbox
    expect(hasPotentialMarkdownMath("- [^1]: intro\n\n      $E = mc^2$\n")).toBe(true);
    expect(toggleTaskListCheckboxAtLine("See [^1].\n\n- [^1]:\n\n      - [ ] task\n", 5)).toContain(
      "      - [x] task",
    );

    // P2-3: Nested `> > hi`, `> - hi`, and display math guard in continueMarkdownListOnEnter
    expect(continueMarkdownListOnEnter("> > hi", 6, 6)?.value).toBe("> > hi\n> > ");
    expect(continueMarkdownListOnEnter("> - hi", 6, 6)?.value).toBe("> - hi\n> - ");
    expect(continueMarkdownListOnEnter("$$\na\n- b\n$$", 8, 8)).toBeNull();

    // P2-4: UTF-8 BOM frontmatter
    const bomDoc = "\uFEFF---\ntitle: Hello\n---\n# Heading\n";
    expect(findFrontmatterEndLine(bomDoc.split("\n"))).toBe(3);
    expect(extractFrontmatter(bomDoc)?.entries[0]).toEqual({ key: "title", value: "Hello" });
    expect(extractMarkdownHeadingsCore(bomDoc).map((h) => h.text)).toEqual(["Heading"]);

    // P2-5: Standalone HTML export must not overwrite `data-id=""` and must populate boolean `<h2 id>`
    const html = buildStandaloneHtmlDocument(
      "T",
      '<h1 data-id="" id="">Hello</h1><h2 id>World</h2>',
      "light",
      "en-US",
    );
    expect(html).toContain('<h1 data-id="" id="hello">Hello</h1>');
    expect(html).toContain('<h2 id="world">World</h2>');
  });

  it("P1-13..21 & P2-6..9: KV escapes/paths, JSONL O(N) strict schema & breadcrumbs, Godot mixed-case locale, TOML, YAML, XML & BigInt", () => {
    // P1-13: KV `\u4e2d\\u0041` with encodeUnicode: true must not double backslashes
    const kvSrc = 'MSG="\\u4e2d\\\\u0041"';
    const kvEntry = parseKeyValueConfig(kvSrc)[0].entries[0];
    expect(
      updateKvConfigEntryValue(kvSrc, kvEntry, kvEntry.decodedValue, { encodeUnicode: true }),
    ).toBe(kvSrc);

    // P1-14: Windows drive root `C:\`, comment, and blank line boundaries
    const rootDrive = parseKeyValueConfig("ROOT=C:\\\nAPP=Folio")[0].entries;
    expect(rootDrive).toHaveLength(2);
    expect(rootDrive[0].rawValue).toBe("C:\\");
    expect(rootDrive[1].key).toBe("APP");

    const commentAfterPath = parseKeyValueConfig("DATA_DIR=C:\\Users\\alice\\\n# db config\nDB_HOST=localhost")[0].entries;
    expect(commentAfterPath[0].endLine).toBe(1);
    expect(commentAfterPath[0].rawValue).toBe("C:\\Users\\alice\\");

    const blankAfterPath = parseKeyValueConfig("DATA_DIR=C:\\Users\\alice\\\n\nAPP=Folio")[0].entries;
    expect(blankAfterPath[0].endLine).toBe(1);
    expect(blankAfterPath[0].rawValue).toBe("C:\\Users\\alice\\");

    // P1-15: JSONL indexJsonSourceLocations stays fast O(N) on 2,500 lines
    const bigJsonl = Array.from({ length: 2500 }, (_, i) => `{"id":${i},"name":"item_${i}","ok":true}`).join("\n");
    const t0 = performance.now();
    const bigSpans = indexJsonSourceLocations(bigJsonl, true);
    expect(performance.now() - t0).toBeLessThan(800);
    expect(bigSpans.get("/2499/id")?.line).toBe(2500);

    // P1-16: JSONL strict indexer rejects trailing comma & comments just like parseJsonlDocument
    const trickyJsonl = '{"a": 1,}\n{"a": "bad"}';
    const parsedJsonl = parseJsonFlexible(trickyJsonl, "events.jsonl");
    expect(parsedJsonl.ok).toBe(true);
    if (parsedJsonl.ok) {
      const issues = validateJsonAgainstSchema(
        trickyJsonl,
        parsedJsonl.data,
        { type: "array", items: { type: "object", properties: { a: { type: "number" } } } },
        { isJsonl: true },
      );
      expect(issues[0]?.line).toBe(2);
    }

    // P1-17: Godot extractPlaythroughStep respects mixed-case `activeLang` (`zh_CN`)
    const step = extractPlaythroughStep(
      {
        id: "n1",
        path: "$[0]",
        pathSegments: [0],
        value: {
          id: "n1",
          text: { en_US: "Hello", zh_CN: "你好" },
          choices: [{ text: { en_US: "Next", zh_CN: "继续" }, next: "n2" }],
        },
      },
      null,
      "zh_CN",
    );
    expect(step.lines[0]?.text).toBe("你好");
    expect(step.choices[0]?.labelResolved).toBe("继续");

    // P1-18: TOML cannot reopen dotted-key table that traversed an implicit-table
    expect(validateTomlText("[a.b.c]\nz = 9\n\n[a]\nb.y = 8\n\n[a.b]\nx = 7\n").ok).toBe(false);

    // P1-19 & P2-8: YAML root-level `&anchor` before block map/scalar + multiline flow quoted `#`
    expect(yamlToJson("--- &root\na: 1\nb: 2")).toEqual({ a: 1, b: 2 });
    expect(yamlToJson("&txt |\nhello\nworld")).toBe("hello\nworld\n");
    expect(yamlToJson('items: [\n  "hello\n  foo # bar"\n]')).toEqual({
      items: ["hello foo # bar"],
    });

    // P1-20: convertJsonValueType preserves `+`-prefixed unsafe big integers
    const convertedBig = convertJsonValueType("+9007199254740993", "number");
    expect(unwrapRawBigIntSentinel(convertedBig)).toBe("9007199254740993");

    // P1-21: diagnoseJsonSyntax with disallowJsonl rejects multi-line JSONL in single-JSON modals
    expect(diagnoseJsonSyntax('{"a": 1}\n{"b": 2}', undefined, { disallowJsonl: true })).not.toBeNull();

    // P2-6 & P2-7: XML minify preserves comments inside xml:space="preserve" under mixed <p>, and rejects bad DOCTYPEs
    expect(
      minifyXmlText('<root><p>Hello <span xml:space="preserve"><!-- keep me -->  world  </span></p></root>'),
    ).toBe('<root><p>Hello <span xml:space="preserve"><!-- keep me -->  world  </span></p></root>');
    expect(validateXmlText("<!DOCTYPE root [<!-- bad --->]><root/>").ok).toBe(false);
    expect(validateXmlText("<!DOCTYPE root [ ] ]><root/>").ok).toBe(false);
    expect(validateXmlText("<root><!DOCTYPE foo></root>").ok).toBe(false);
    expect(validateXmlText("<!DOCTYPE a><!DOCTYPE b><a/>").ok).toBe(false);
    expect(validateXmlText("<!DOCTYPE ><root/>").ok).toBe(false);

    // P2-9: JSONL jsonPathAtOffset includes record index `$[1].name`
    const jsonlDoc = '{"id": 1, "name": "Alice"}\n{"id": 2, "name": "Bob"}';
    const bobOffset = jsonlDoc.indexOf("Bob");
    const crumbs = jsonPathAtOffset(jsonlDoc, bobOffset, true);
    expect(crumbs.at(-1)?.path).toBe("$[1].name");
  });

  it("P1-23 & P2-11/14/15/17: Selection regex char classes & CRLF \\\\r, XML templates, Excel formula-only columns & changelog continuations", () => {
    // P1-23: Character class `$` / leading `\b` must not falsely trigger full-content right-context scan
    expect(
      findAllMatchesInText("foo$bar", "[\\w$]+", { regex: true }, 2000, { from: 0, to: 3 }).matches.map(
        (m) => m.text,
      ),
    ).toEqual(["foo"]);
    expect(replaceAllInRange("foo$bar", 0, 3, "[\\w$]+", "X", { regex: true })).toEqual({
      content: "X$bar",
      count: 1,
    });
    expect(
      findAllMatchesInText("$$$", "[$]+", { regex: true }, 2000, { from: 0, to: 2 }).matches.map(
        (m) => m.text,
      ),
    ).toEqual(["$$"]);
    expect(
      findAllMatchesInText("foobar", "\\b\\w+", { regex: true }, 2000, { from: 0, to: 3 }).matches.map(
        (m) => m.text,
      ),
    ).toEqual(["foo"]);

    // P2-14: Escaped literal `\\r\n` on CRLF text preserves CRLF normalization
    expect(findAllMatchesInText("foo\\r\r\nbar", "\\\\r\\n", { regex: true }).matches).toHaveLength(1);

    // P2-11: XML template with `.cfg` filename still escapes XML `&`
    const xmlRendered = renderTemplateContent('<?xml version="1.0"?>\n<config name="{{title}}"/>', {
      title: "R&D.cfg",
      format: "text",
    });
    expect(xmlRendered).toContain('name="R&amp;D"');

    // P2-15: Excel formula-only rightmost column without cached `<v>` is preserved in matrix
    const xlsxBytes = zipSync({
      "xl/workbook.xml": strToU8(
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="S1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
      ),
      "xl/worksheets/sheet1.xml": strToU8(
        `<worksheet><sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><v>2</v></c><c r="C1"><f>A1+B1</f></c></row></sheetData></worksheet>`,
      ),
    });
    let bin = "";
    for (let i = 0; i < xlsxBytes.length; i += 1) bin += String.fromCharCode(xlsxBytes[i]);
    const parsed = parseXlsxBase64(btoa(bin));
    expect(parsed.sheets[0].csv.split(",")).toHaveLength(3);
    expect(parsed.sheets[0].formulas?.["0:2"]).toBe("A1+B1");

    // P2-17: parseChangelogSections appends indented sub-bullet continuation to the last child
    const parsedLog = parseChangelogSections("### 新增功能\n- Parent\n  - Child line 1\n    Child line 2");
    expect(parsedLog[0].items[0]).toEqual({
      text: "Parent",
      children: ["Child line 1 Child line 2"],
    });
  });

  it("Round-2 Post-Fix Audit Regressions (27 verified findings): Markdown, Pangu, Export, JSONL, YAML, BigInt, Search & CSS", () => {
    // D1/D3/D4/B7 CSS checks
    const csvCss = fs.readFileSync(path.join(REPO_ROOT, "src/styles/editor-csv.css"), "utf8");
    const wsCss = fs.readFileSync(path.join(REPO_ROOT, "src/styles/workspace.css"), "utf8");
    const jsonCss = fs.readFileSync(path.join(REPO_ROOT, "src/styles/editor-json.css"), "utf8");
    const chromeCss = fs.readFileSync(path.join(REPO_ROOT, "src/styles/chrome.css"), "utf8");
    expect(csvCss).toMatch(/\.csv-filter-bar\s*>\s*\.tool-group\s*\{[\s\S]*?flex-wrap:\s*wrap/);
    expect(wsCss).toMatch(/\.canvas-topbar\s*\{[\s\S]*?z-index:\s*50/);
    expect(wsCss).not.toContain(".canvas-topbar .btn-sm");
    expect(wsCss).toContain(".canvas-topbar .tool-btn");
    expect(jsonCss).toMatch(/\.json-tools-popover\s*\{[\s\S]*?overflow-y:\s*auto/);
    expect(chromeCss).toContain(".encoding-popover.is-align-left");
    expect(chromeCss).toContain(".zoom-popover.is-align-left");

    // A2: Stale inGfmTable cleared on fence/math/comment/HTML, <4 indent & block-starter guards, backslash parity & triple-backtick code span
    const afterFenceTable = "| A | B |\n| --- | --- |\n| 1 | 2 |\n```js\nx\n```\nPara\n    [[RealWiki]] 中文English\n";
    expect(formatPanguSpacing(afterFenceTable).text).toContain("中文 English");
    expect(preprocessWikiLinks(afterFenceTable)).toContain("folio-wikilink://");
    const fourSpaceDelim = "| A | B |\n    | --- | --- |\n    [[RealWiki]] 中文English";
    expect(formatPanguSpacing(fourSpaceDelim).text).toContain("中文 English");
    const headingHeader = "# A | B\n| --- | --- |\nPara\n    [[RealWiki]] 中文English";
    expect(formatPanguSpacing(headingHeader).text).toContain("中文 English");
    const evenSlashTable = "| Path | C:\\\\|\n| --- | --- |\n| 1 | 2 |\n    [[NotAWiki]] 中文English";
    expect(formatPanguSpacing(evenSlashTable).text).toContain("    [[NotAWiki]] 中文English");
    const codeSpanTableRow = "| Code | Desc |\n| --- | --- |\n```foo``` | desc\n    [[NotAWiki]] 中文English";
    expect(formatPanguSpacing(codeSpanTableRow).text).toContain("    [[NotAWiki]] 中文English");

    // A3: Quote-aware HTML heading `id` replacement must never corrupt `title="the id value"`
    const htmlWithIdInTitle = buildStandaloneHtmlDocument(
      "T",
      '<h1 title="the id value" id="">Hello</h1><h2 class="section id active" id>World</h2>',
      "light",
      "en-US",
    );
    expect(htmlWithIdInTitle).toContain('<h1 title="the id value" id="hello">Hello</h1>');
    expect(htmlWithIdInTitle).toContain('<h2 class="section id active" id="world">World</h2>');

    // A4: Footnote inline scanner (apostrophe in URL, non-link `](`, URI autolink, angle-bracket title, O(N) unclosed `](`)
    expect(
      partitionMarkdownForPreview(
        "See [Newton](https://en.wikipedia.org/wiki/Newton's_law) (it's in [^1])\n\n[^1]: note",
      ).footnotes.map((f) => f.id),
    ).toEqual(["1"]);
    expect(
      partitionMarkdownForPreview("Look at arr[i](note: see [^1])\n\n[^1]: real").footnotes.map((f) => f.id),
    ).toEqual(["1"]);
    expect(
      partitionMarkdownForPreview("See <https://example.com/[^1]>\n\n[^1]: ghost").footnotes,
    ).toHaveLength(0);
    expect(
      partitionMarkdownForPreview('See [a](<https://example.com/a> "a) [^1]")\n\n[^1]: ghost').footnotes,
    ).toHaveLength(0);
    const tFn0 = performance.now();
    expect(
      partitionMarkdownForPreview("](".repeat(6000) + " [^1]\n\n[^1]: fast").footnotes.map((f) => f.id),
    ).toEqual(["1"]);
    expect(performance.now() - tFn0).toBeLessThan(300);

    // A5 & A7: Footnote lifecycle (post-blockquote, non-paragraph block end, tab-straddled indent, bq-list, refDef first-wins & transitive refDef)
    expect(
      partitionMarkdownForPreview("See [^1].\n\n> quote\n[^1]: top-level fn").footnotes.map((f) => f.id),
    ).toEqual(["1"]);
    const afterFenceFn = partitionMarkdownForPreview(
      "See [^1].\n\n[^1]:\n    ```js\n    x\n    ```\nOutside [^2].\n\n[^2]: two",
    );
    expect(afterFenceFn.footnotes.find((f) => f.id === "2")?.bodyRefCount).toBe(1);
    const emptyFn = partitionMarkdownForPreview("See [^1].\n\n[^1]:\nOutside [^2].\n\n[^2]: two");
    expect(emptyFn.footnotes.find((f) => f.id === "2")?.bodyRefCount).toBe(1);
    const tabStraddleFn = partitionMarkdownForPreview("See [^1].\n\n- [^1]: first\n\n  \tnot-in-fn [^2]\n\n[^2]: two");
    expect(tabStraddleFn.footnotes.find((f) => f.id === "2")?.bodyRefCount).toBe(1);
    expect(
      partitionMarkdownForPreview("See [^1].\n\n> Para\n> 2. [^1]: not fn").footnotes,
    ).toHaveLength(0);
    const bqListFn = partitionMarkdownForPreview(
      "See [^1].\n\n> - item\n>\n>   [^1]: note\n>\n>     sibling [^2]\n\n[^2]: two",
    );
    expect(bqListFn.footnotes.find((f) => f.id === "2")?.bodyRefCount).toBe(1);
    const firstWinsRef = partitionMarkdownForPreview(
      "[^1]: Note\n\n    [doc]: https://first.dev\n\nSee [doc] and [^1].\n\n[doc]: https://second.dev",
    );
    expect(firstWinsRef.refDefsBlock).toBe("[doc]: https://first.dev");
    const transitiveRefGhost = partitionMarkdownForPreview(
      "See [^1].\n\n[^1]: Note\n\n    [r]: https://example.com/[^2]\n\n[^2]: ghost",
    );
    expect(transitiveRefGhost.footnotes.map((f) => f.id)).toEqual(["1"]);

    // A6: Pangu multiline `<...>` URL, consecutive multiline link on closing line, math/comment `](`, O(N) balanced `)`
    expect(formatPanguSpacing("[示例](\n<https://example.com/a)b/文档v2>\n)").text).toBe(
      "[示例](\n<https://example.com/a)b/文档v2>\n)",
    );
    expect(formatPanguSpacing("[图1](\n./文档v1.md) 和 [图2](\n./文档v2.md)").text).toBe(
      "[图 1](\n./文档v1.md) 和 [图 2](\n./文档v2.md)",
    );
    expect(formatPanguSpacing("公式 $f[0](x$ 中文1，\n中文2)中文3").text).toBe(
      "公式 $f[0](x$ 中文 1，\n中文 2) 中文 3",
    );
    const tPangu0 = performance.now();
    formatPanguSpacing(Array.from({ length: 3000 }, () => "foo](bar(1)").join("\n"));
    expect(performance.now() - tPangu0).toBeLessThan(350);

    // A8: continueMarkdownListOnEnter guards line 0 indented code & post-table indented code
    expect(continueMarkdownListOnEnter("    - code", 10, 10)).toBeNull();
    expect(continueMarkdownListOnEnter("    > code", 10, 10)).toBeNull();
    expect(continueMarkdownListOnEnter("| A | B |\n| --- | --- |\n| 1 | 2 |\n    - code", 44, 44)).toBeNull();

    // B1 & B2: Strict JSONL unclosed object/invalid escape + O(N) rollback on many invalid lines
    const unclosedJsonl = '{"a": 1,\n{"a": "bad"}';
    const parsedUnclosed = parseJsonFlexible(unclosedJsonl, "events.jsonl");
    expect(parsedUnclosed.ok).toBe(true);
    if (parsedUnclosed.ok) {
      const issues = validateJsonAgainstSchema(
        unclosedJsonl,
        parsedUnclosed.data,
        { type: "array", items: { type: "object", properties: { a: { type: "number" } } } },
        { isJsonl: true },
      );
      expect(issues[0]?.line).toBe(2);
    }
    const invalidEscJsonl = '{"a": "\\x"}\n{"a": "bad"}';
    const parsedEsc = parseJsonFlexible(invalidEscJsonl, "events.jsonl");
    expect(parsedEsc.ok).toBe(true);
    if (parsedEsc.ok) {
      const issues = validateJsonAgainstSchema(
        invalidEscJsonl,
        parsedEsc.data,
        { type: "array", items: { type: "object", properties: { a: { type: "number" } } } },
        { isJsonl: true },
      );
      expect(issues[0]?.line).toBe(2);
    }
    const manyInvalidJsonl = [
      ...Array.from({ length: 1500 }, (_, i) => `{"id":${i},"a":1,"b":2,"c":3}`),
      ...Array.from({ length: 1500 }, (_, i) => `not valid json line ${i}`),
    ].join("\n");
    const tIdx0 = performance.now();
    indexJsonSourceLocations(manyInvalidJsonl, true);
    expect(performance.now() - tIdx0).toBeLessThan(500);

    // B3: `+-9007199254740993` must NOT be accepted as negative BigInt
    expect(convertJsonValueType("+-9007199254740993", "number")).toBe(0);

    // B4 & B5: YAML `- &empty\n- second` & O(L) large multiline flow array
    expect(yamlToJson("- &empty\n- second")).toEqual([null, "second"]);
    expect(yamlToJson("- &empty\n- *empty")).toEqual([null, null]);
    const bigFlowYaml = `items: [\n${Array.from({ length: 1500 }, (_, i) => `  {"id": ${i}, "v": "ok"}`).join(",\n")}\n]`;
    const tYaml0 = performance.now();
    const parsedFlow = yamlToJson(bigFlowYaml) as { items: unknown[] };
    expect(parsedFlow.items).toHaveLength(1500);
    expect(performance.now() - tYaml0).toBeLessThan(400);

    // B6: JSONL jsonPathAtOffset on blank/EOF lines returns `$`
    expect(jsonPathAtOffset("", 0, true).at(-1)?.path).toBe("$");
    expect(jsonPathAtOffset('{"a":1}\n\n{"b":2}', 8, true).at(-1)?.path).toBe("$");
    expect(jsonPathAtOffset('{"a":1}\n{"b":2}\n', 16, true).at(-1)?.path).toBe("$");

    // C3: Selection regex group-scoped alternation, standalone/nullable `\b`/`\B`, and `\cm`
    expect(
      findAllMatchesInText("foobar", "foo(x|\\b)", { regex: true }, 2000, { from: 0, to: 3 }).matches,
    ).toEqual([]);
    expect(
      findAllMatchesInText("foobar", "(?:foo|)\\b", { regex: true }, 2000, { from: 0, to: 3 }).matches.map(
        (m) => m.text,
      ),
    ).toEqual([""]);
    expect(
      replaceAllInRange("foobar", 0, 3, "\\b", "|", { regex: true }).content,
    ).toBe("|foobar");
    expect(
      findAllMatchesInText("foobar", "\\B", { regex: true }, 2000, { from: 0, to: 3 }).matches.map(
        (m) => m.start,
      ),
    ).toEqual([1, 2, 3]);
    expect(
      findAllMatchesInText("foobar", "\\b[a-z]*", { regex: true }, 2000, { from: 1, to: 3 }).matches,
    ).toEqual([]);
    expect(
      findAllMatchesInText("foobar", "(?<=foo)\\b", { regex: true }, 2000, { from: 0, to: 3 }).matches,
    ).toEqual([]);
    expect(findAllMatchesInText("a\r\nb", "\\cm", { regex: true }).matches).toHaveLength(1);
  });
});
