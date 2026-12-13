import { describe, expect, it } from "vitest";
import { strToU8, unzipSync, zipSync } from "fflate";
import type { FileNode, OpenTab } from "../types/workspace";
import {
  expandedPathsForFile,
  isPathInsideWorkspace,
  joinEntryPath,
  normalizePathKey,
  parentDir,
  relativePosixPath,
  resolveWorkspaceAssetPath,
  resolveWorkspaceLink,
  rewriteMovedPath,
} from "./paths";
import { isTabDirty } from "./tabs";
import { parseGodotBbcode, validateGodotBbcodeTags } from "./bbcode";
import {
  incrementSmartTokenBigInt,
  isValidJson,
  parseJsonLossless,
  stringifyJsonLossless,
  stripJsoncCommentsAndTrailingCommas,
  unwrapRawBigIntSentinel,
} from "./jsonShared";
import { computeSideBySideDiff } from "./textDiff";
import { canRecordShortcut, normaliseShortcut } from "./shortcuts";
import { flattenWorkspaceFiles, rankQuickOpenFiles } from "./quickOpen";
import {
  appendJsonArrayItem,
  convertJsonValueType,
  detectEmbeddedJsonString,
  diagnoseJsonSyntax,
  duplicateJsonNodeAtPath,
  incrementSmartToken,
  jsonPathAtOffset,
  smartUnescapeJson,
  summarizeJsonContainer,
} from "./jsonTools";
import { evaluateJsonPath, isMultiMatchJsonPath, jsonToCsv, transformJson } from "./json";
import { jsonToYaml, yamlToJson } from "./jsonConversions";
import { coerceEditedTableValue, readJsonTableCellRawValue } from "./jsonTable";
import {
  computeStructuredJsonDiff,
  generateJavaFromJson,
} from "./javaJsonTools";
import {
  getJsonSchemaCompletions,
  indexJsonSourceLocations,
  resolveLocalSchemaPath,
  resolveSchemaAtPath,
  validateJsonAgainstSchema,
  type JsonSchemaObject,
} from "./jsonSchema";
import {
  generateGdscriptFromJson,
  generateJsonSchemaFromSample,
  generateSqlDdlFromJson,
} from "./jsonReverseGen";
import {
  buildXlsxBase64,
  buildXlsxBase64FromWorkbookSheets,
  parseXlsxBase64,
} from "./excelWorkbook";
import {
  auditMarkdownDocumentHealth,
  extractMarkdownHeadings,
  extractMarkdownLinksAndImages,
  findWorkspaceBacklinks,
  insertOrUpdateMarkdownToc,
  parseWikiLinkHref,
  preprocessWikiLinks,
} from "./markdownKnowledge";
import {
  continueMarkdownListOnEnter,
  indentMarkdownLines,
  toggleTaskListCheckbox,
} from "./markdownHelpers";
import {
  findMarkdownTableAtOffset,
  formatAllMarkdownTables,
  formatMarkdownTable,
  parseMarkdownTableLines,
} from "./markdownTable";
import { formatPanguSpacing } from "./pangu";
import {
  findAllMatchesInText,
  replaceAllInRange,
  replaceAllInText,
} from "./search";
import {
  SANDBOX_SAMPLE_PATHS,
  SANDBOX_WORKSPACE_ROOT,
  initSandboxWorkspace,
  sandboxCreateEntry,
  sandboxReadFile,
  sandboxRenameEntry,
  sandboxWriteFile,
} from "./sampleSandbox";
import {
  getCsvCursorColumnInfoFromLines,
  scanCsvLineWithState,
} from "./rainbowCsv";
import {
  keepOnlyBookmarkedLines,
  removeBookmarkedLines,
  splitTextBySeparator,
} from "./plainTextTools";
import { computeCsvColumnStats, parseCsvTable, sanitizeWorksheetTitle, serializeCsv } from "./csv";
import {
  buildDialogueNodeGraph,
  extractPlaythroughStep,
  listWorkspaceCsvTargets,
} from "./godotLocalization";
import {
  analyzeLocalizationCsv,
  batchReplaceCsvCells,
  computeCsvTableDiff,
  deleteCsvColumn,
  exportCsvToJson,
  exportCsvToSqlInsert,
  exportCsvToSqlUpdate,
  moveCsvColumn,
  normalizePositionalCsvTable,
  remapHiddenColumnKeys,
  splitCsvColumn,
} from "./csvWorkbench";
import {
  DEMO_WORKSPACE_ROOT,
  demoCreateEntry,
  demoDeleteEntry,
  demoRenameEntry,
  demoScanWorkspace,
  demoWriteFile,
} from "./demoWorkspace";
import {
  applyRichTextPresetHtml,
  buildStandaloneHtmlDocument,
  cleanArticleForExport,
} from "./exportDoc";

function bytesToB64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

describe("Codebase audit regression suite (P0/P1/P2 fixes)", () => {
  it("handles Windows drive roots, extended extensions, malformed % links, and relative POSIX paths", () => {
    expect(parentDir("D:\\book.xlsx")).toBe("D:\\");
    expect(parentDir("D:\\")).toBe("D:\\");
    expect(parentDir("/root.md")).toBe("/");
    expect(joinEntryPath("D:\\ws", "data.tsv", "csv")).toBe("D:\\ws\\data.tsv");
    expect(joinEntryPath("D:\\ws", "events.jsonl", "json")).toBe("D:\\ws\\events.jsonl");
    expect(joinEntryPath("D:\\ws", "tsconfig.jsonc", "json")).toBe("D:\\ws\\tsconfig.jsonc");
    expect(() => resolveWorkspaceLink("D:\\ws\\a.md", "100%report.md")).not.toThrow();
    expect(resolveWorkspaceLink("D:\\ws\\a.md", "100%report.md")).toBe("D:\\ws\\100%report.md");
    expect(relativePosixPath("D:\\ws\\docs\\sub\\a.md", "D:\\ws\\docs\\b.md")).toBe("../b.md");
    expect(relativePosixPath("D:\\ws\\docs\\a.md", "D:\\ws\\docs\\b.md")).toBe("./b.md");
  });

  it("detects multi-sheet .xlsx dirty state even after switching back to an untouched sheet", () => {
    const tab: OpenTab = {
      node: { name: "book.xlsx", path: "D:\\ws\\book.xlsx", is_dir: false, extension: "csv" },
      content: "id\n1",
      savedContent: "id\n1",
      encoding: "utf-8",
      savedEncoding: "utf-8",
      viewMode: "preview",
      jsonViewMode: "code",
      csvViewMode: "table",
      csvHasHeader: true,
      xlsxWorkbook: {
        activeSheet: "Sheet1",
        sheets: [
          { name: "Sheet1", csv: "id\n1" },
          { name: "Sheet2", csv: "k,v\na,MODIFIED" },
        ],
      },
      savedXlsxWorkbook: {
        activeSheet: "Sheet1",
        sheets: [
          { name: "Sheet1", csv: "id\n1" },
          { name: "Sheet2", csv: "k,v\na,orig" },
        ],
      },
    };
    expect(isTabDirty(tab)).toBe(true);
  });

  it("validates Godot BBCode without false positives on key prompts and preserves BigInt Snowflake IDs", () => {
    expect(validateGodotBbcodeTags("按 [E] 交互，按 [Shift] 冲刺，[b]加粗[/b]")).toBeNull();
    expect(validateGodotBbcodeTags("[color=red]未闭合")).toBe("[color]");
    expect(incrementSmartToken("7351982345678901234", new Set())).toBe("7351982345678901235");
  });

  it("parses tricky OOXML workbooks safely (self-closing rows, <rPh>, [Red] currency, single tabSelected)", () => {
    const files: Record<string, Uint8Array> = {
      "xl/workbook.xml": strToU8(
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="./worksheets/sheet1.xml"/></Relationships>`,
      ),
      "xl/sharedStrings.xml": strToU8(
        `<sst><si><t>漢字</t><rPh sb="0" eb="2"><t>かんじ</t></rPh></si><si><t/>&amp;lt;</si></sst>`,
      ),
      "xl/styles.xml": strToU8(
        `<styleSheet><numFmts><numFmt numFmtId="164" formatCode="#,##0.00;[Red]-#,##0.00"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>`,
      ),
      "xl/worksheets/sheet1.xml": strToU8(
        `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="n" s="1"><v>1234.5</v></c><c r="C1" t="b"/></row><row r="2"/><row r="3"><c r="A3" t="inlineStr"><is><t>ok</t></is></c></row></sheetData></worksheet>`,
      ),
    };
    const b64 = bytesToB64(zipSync(files));
    const parsed = parseXlsxBase64(b64);
    expect(parsed.sheets).toHaveLength(1);
    const lines = parsed.sheets[0].csv.split(/\r?\n/);
    expect(lines[0]).toBe("漢字,1234.5,");
    expect(lines[2]).toBe("ok,,");

    // Multi-sheet writer sets tabSelected="1" ONLY on sheet 1
    const multiB64 = buildXlsxBase64([
      { name: "One", matrix: [["a"], ["1"]] },
      { name: "Two", matrix: [["b"], ["2"]] },
    ]);
    const bin = atob(multiB64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    const zip = unzipSync(bytes);
    const s1 = new TextDecoder().decode(zip["xl/worksheets/sheet1.xml"]);
    const s2 = new TextDecoder().decode(zip["xl/worksheets/sheet2.xml"]);
    expect(s1).toContain('tabSelected="1"');
    expect(s2).not.toContain('tabSelected="1"');
  });

  it("evaluates strict JSONPath predicates, JSONC/JSONL transforms, cyclic schemas, and GDScript collisions", () => {
    const data = {
      items: [
        { "first name": "Alice", price: null, user_contains_item: "x", tag: "a|b" },
        { "first name": "Bob", price: "20", user_contains_item: "y", tag: "foo||bar" },
        { "first name": "Cara", price: 150, user_contains_item: "z", tag: "hello" },
      ],
    };

    expect(evaluateJsonPath(data, "$.items[?(@.price == 'null')]").found).toBe(false);
    expect(evaluateJsonPath(data, "$.items[?(@.price < 100)]").found).toBe(false);
    expect(evaluateJsonPath(data, "$.items[?(@.price > 100)]['first name']").value).toEqual(["Cara"]);
    expect(evaluateJsonPath(data, "$.items[?(@['first name'] == 'Alice')].tag").value).toEqual(["a|b"]);
    expect(evaluateJsonPath(data, "$.items[?(@.user_contains_item == 'y')]['first name']").value).toEqual(["Bob"]);
    expect(evaluateJsonPath(data, "$.items[?(@.tag =~ /foo\\|\\|bar/)]['first name']").value).toEqual(["Bob"]);
    expect(isMultiMatchJsonPath("$.items")).toBe(false);
    expect(isMultiMatchJsonPath("$.items[*]")).toBe(true);

    // JSONC diagnostics, source indexing, and JSONL transform
    expect(diagnoseJsonSyntax('{\n  // comment\n  "a": 1,\n}', "demo.jsonc")).toBeNull();
    expect(diagnoseJsonSyntax('{\n  // comment\n  "a": \n}', "demo.jsonc")?.line).toBe(4);
    const locs = indexJsonSourceLocations('{\n  // comment\n  "a": 1,\n}');
    expect(locs.has("/a")).toBe(true);
    expect(transformJson('{"b":1,"a":2}\n{"d":3,"c":4}', "sortKeys", "logs.jsonl")).toBe(
      '{"a":2,"b":1}\n{"c":4,"d":3}',
    );

    // Cyclic $ref does not overflow
    const cyclicSchema: JsonSchemaObject = {
      $defs: { Node: { allOf: [{ $ref: "#/$defs/Node" }], properties: { id: { type: "string" } } } },
      $ref: "#/$defs/Node",
    };
    const resolved = resolveSchemaAtPath(cyclicSchema, ["id"]);
    expect(resolved[0]?.type).toBe("string");

    // Nullable object preserves properties & GDScript deduplicates/escapes keywords
    const schemaStr = generateJsonSchemaFromSample([{ meta: { k: 1 } }, { meta: null }]);
    const parsedSchema = JSON.parse(schemaStr) as Record<string, unknown>;
    const metaSchema = (parsedSchema.items as Record<string, Record<string, Record<string, unknown>>>)
      .properties.meta;
    expect(metaSchema.type).toEqual(["object", "null"]);
    expect(metaSchema.properties).toBeTruthy();

    const gd = generateGdscriptFromJson({ class: "mage", userId: 1, user_id: 2 });
    expect(gd).toContain("var class_val: String");
    expect(gd).toContain("var user_id: int");
    expect(gd).toContain("var user_id_2: int");
  });

  it("handles Markdown C# headings, CRLF [[TOC]], Setext non-tables, health images, and clean export", () => {
    const headings = extractMarkdownHeadings("# Guide\n## C#\n## A - B\n");
    expect(headings[1].text).toBe("C#");

    const crlfDoc = "# Title\r\n\r\n[[TOC]]\r\n\r\n## Intro\r\nBody\r\n";
    const tocRes = insertOrUpdateMarkdownToc(crlfDoc);
    expect(tocRes.text).toContain("# Title\r\n\r\n<!-- FOLIO-TOC-START -->\r\n- [Intro](#intro)\r\n<!-- FOLIO-TOC-END -->\r\n\r\n## Intro");

    // Setext H2 with pipe is NOT parsed as table
    expect(parseMarkdownTableLines(["Option A | B", "---"])).toBeNull();
    // Inline code pipe does not miscount column
    const tblDoc = "| Col1 | Col2 |\n| --- | --- |\n| `a | b` | target |";
    const match = findMarkdownTableAtOffset(tblDoc, tblDoc.indexOf("target"));
    expect(match?.activeColIndex).toBe(1);
    // Unescaped pipe in table cell gets escaped on format
    const formatted = formatMarkdownTable({
      headers: ["K", "V"],
      alignments: ["none", "none"],
      rows: [["x", "a | b"]],
    });
    expect(formatted).toContain("a \\| b");

    // Health audit recognizes workspace-wide images & HTML <img> / <space path>
    const tree: FileNode[] = [
      {
        name: "docs",
        path: "D:\\ws\\docs",
        is_dir: true,
        children: [{ name: "a.md", path: "D:\\ws\\docs\\a.md", is_dir: false, extension: "md" }],
      },
    ];
    const health = auditMarkdownDocumentHealth({
      doc: '![Banner](../images/banner.png)\n![Space](<./assets/my pic.png>)\n<img src="./assets/html.png" />',
      docPath: "D:\\ws\\docs\\a.md",
      workspaceRoot: "D:\\ws",
      workspaceTree: tree,
      assetsFiles: ["D:\\ws\\docs\\assets\\my pic.png", "D:\\ws\\docs\\assets\\html.png"],
      allWorkspaceImages: ["D:\\ws\\images\\banner.png"],
    });
    expect(health.missingImages).toHaveLength(0);
    expect(health.orphanAssets).toHaveLength(0);

    // Export cleanup & alignment preservation
    const host = document.createElement("article");
    host.innerHTML =
      '<div class="md-code-card"><div class="md-code-header"><span>mermaid</span></div><pre><code>x</code></pre></div>' +
      '<a href="folio-wikilink://note">Note</a>';
    const cleaned = cleanArticleForExport(host);
    expect(cleaned.html).not.toContain("md-code-header");
    expect(cleaned.html).not.toContain("folio-wikilink://");
    expect(cleaned.html).toContain("Note");

    const alignedRich = applyRichTextPresetHtml(
      '<table><tr><th style="text-align:right">Num</th></tr></table>',
      "tech",
    );
    expect(alignedRich).toMatch(/text-align:\s*right/);

    const standalone = buildStandaloneHtmlDocument("Doc", "<h1>Title</h1><h2>C# Guide</h2>");
    expect(standalone).toContain(".md-alert {");
    expect(standalone).not.toContain(".md-github-alert");
    expect(standalone).toContain('id="c-guide"');
  });

  it("preserves Windows UNC and POSIX prefixes across path helpers", () => {
    expect(parentDir("\\\\fileserver\\share\\docs\\a.md")).toBe("\\\\fileserver\\share\\docs");
    expect(parentDir("\\\\fileserver\\share\\a.md")).toBe("\\\\fileserver\\share");
    expect(parentDir("/Users/alice/docs/a.md")).toBe("/Users/alice/docs");
    expect(
      expandedPathsForFile("\\\\fileserver\\share\\docs\\sub\\a.md").has(
        "\\\\fileserver\\share\\docs\\sub",
      ),
    ).toBe(true);
    expect(expandedPathsForFile("/Users/alice/ws/docs/sub/a.md").has("/Users/alice/ws/docs")).toBe(
      true,
    );
    expect(resolveWorkspaceLink("\\\\fileserver\\share\\docs\\a.md", "../b.md")).toBe(
      "\\\\fileserver\\share\\b.md",
    );
    expect(
      resolveWorkspaceAssetPath("/Users/alice/ws", "/Users/alice/ws/docs/a.md", "./img.png"),
    ).toBe("/Users/alice/ws/docs/img.png");
    expect(normalizePathKey("\\\\?\\UNC\\Server\\Share\\Docs\\A.md")).toBe(
      "//server/share/docs/a.md",
    );
    expect(isPathInsideWorkspace("\\\\?\\UNC\\Server\\Share", "\\\\server\\share\\a.md")).toBe(true);
  });

  it("handles zero-length regex anchors and selection-scoped boundary checks safely", () => {
    const lfHits = findAllMatchesInText("alpha\nbeta", "^", { regex: true });
    expect(lfHits.matches.map((m) => m.start)).toEqual([0, 6]);

    const crlfPrefix = replaceAllInText("a\r\nb", "^", "> ", { regex: true });
    expect(crlfPrefix.content).toBe("> a\r\n> b");

    const crlfSuffix = replaceAllInText("a\r\nb", "$", "!", { regex: true });
    expect(crlfSuffix.content).toBe("a!\r\nb!");
    expect(findAllMatchesInText("a\r\nb", "^$", { regex: true }).matches).toHaveLength(0);
    expect(findAllMatchesInText("a\r\n\r\nb", "^$", { regex: true }).matches.map((m) => m.start)).toEqual([3]);

    // Selection-scoped replace respects wholeWord against surrounding document text
    const rangeRes = replaceAllInRange("foobar foo bar", 0, 6, "foo", "X", { wholeWord: true });
    expect(rangeRes.count).toBe(0);
    expect(rangeRes.content).toBe("foobar foo bar");

    const rangeWhole = replaceAllInRange("foobar foo bar", 6, 11, "foo", "X", { wholeWord: true });
    expect(rangeWhole.count).toBe(1);
    expect(rangeWhole.content).toBe("foobar X bar");
  });

  it("validates sandbox entry names, blocks .xlsx, and preserves dirty files on locale switch", () => {
    initSandboxWorkspace("zh-CN");
    expect(() => sandboxCreateEntry(`${SANDBOX_WORKSPACE_ROOT}/bad:name.md`, false)).toThrow();
    expect(() => sandboxCreateEntry(`${SANDBOX_WORKSPACE_ROOT}/sheet.xlsx`, false)).toThrow();
    expect(() => sandboxRenameEntry(SANDBOX_SAMPLE_PATHS.csv, "evil.xlsx")).toThrow();

    const mdPath = SANDBOX_SAMPLE_PATHS.md;
    sandboxWriteFile(mdPath, "# Custom Unsaved Draft");
    initSandboxWorkspace("en-US", { skipPaths: new Set([mdPath]) });
    expect(sandboxReadFile(mdPath)).toBe("# Custom Unsaved Draft");
    initSandboxWorkspace("zh-CN");
  });

  it("hardens Markdown helpers, tables, Pangu spacing, TOC, and WikiLinks edge cases", () => {
    // selectionStart === 0 on leading newline must indent line 1, not the end of the file
    const indented = indentMarkdownLines("\nfoo", 0, 0, false);
    expect(indented.value).toBe("  \nfoo");

    // Task toggle ignores 4-backtick fences, allows leading --- HR, and handles blockquoted tasks
    const taskDoc = "---\n> - [ ] Quoted\n````md\n- [ ] Fenced\n````\n- [ ] Real\n";
    expect(toggleTaskListCheckbox(taskDoc, 0)).toContain("> - [x] Quoted");
    expect(toggleTaskListCheckbox(taskDoc, 1)).toContain("- [x] Real");
    expect(toggleTaskListCheckbox(taskDoc, 1)).toContain("````md\n- [ ] Fenced\n````");

    // Continue list does not trigger inside a fenced code block
    const fencedList = "```md\n- item";
    expect(continueMarkdownListOnEnter(fencedList, fencedList.length, fencedList.length)).toBeNull();

    // Format tables preserves YAML frontmatter, stops before headings, and preserves CRLF
    const crlfTbl = "---\r\ntitle: demo\r\n---\r\n\r\n| A | B |\r\n| - | - |\r\n| 1 | 2 |\r\n## Next | Heading\r\n";
    const fmtTbl = formatAllMarkdownTables(crlfTbl);
    expect(fmtTbl.text).toContain("\r\n");
    expect(fmtTbl.text).toContain("## Next | Heading");
    expect(fmtTbl.formattedCount).toBe(1);

    // Pangu protects WikiLinks and footnotes
    expect(formatPanguSpacing("参考[[文档2026]]和注释[^注1]与Rust语言").text).toBe(
      "参考[[文档2026]]和注释[^注1]与 Rust 语言",
    );

    // TOC ignores [[TOC]] inside code blocks and handles $& literally in heading labels
    const tocTricky = "```md\n[[TOC]]\n```\n\n[[TOC]]\n\n## Price $& Tax\n";
    const tocOut = insertOrUpdateMarkdownToc(tocTricky);
    expect(tocOut.text).toContain("```md\n[[TOC]]\n```");
    expect(tocOut.text).toContain("- [Price $& Tax](#price-tax)");

    // Malformed % in WikiLink href never throws
    expect(() => parseWikiLinkHref("folio-wikilink://100%report#sec%2")).not.toThrow();

    // HTML export decodes HTML entities before slugifying TOC
    const htmlWithEntity = buildStandaloneHtmlDocument("Doc", "<h2>Q&amp;A Guide</h2>");
    expect(htmlWithEntity).toContain('id="qa-guide"');
  });

  it("handles Rainbow CSV quotes/multiline fields and PlainText CRLF/bookmark edge cases", () => {
    // Mid-field quote does not swallow delimiter
    const midQuote = scanCsvLineWithState('12" monitor,299', ",", { inQuotes: false, colIndex: 0 });
    expect(midQuote.spans).toHaveLength(2);
    expect(midQuote.spans[1].colIndex).toBe(1);

    // Multiline quoted field carries column index to subsequent lines
    const line1State = scanCsvLineWithState('widget,"line one', ",", {
      inQuotes: false,
      colIndex: 0,
    }).endState;
    expect(line1State.inQuotes).toBe(true);
    const info = getCsvCursorColumnInfoFromLines(
      "name,desc,price",
      'line two",42',
      3,
      ",",
      line1State,
    );
    expect(info.colIndex).toBe(1);
    expect(info.header).toBe("desc");

    // splitTextBySeparator on CRLF with separator containing \n must not produce \r\r\n
    expect(splitTextBySeparator("a;\r\nb;\r\nc", ";\\n")).toBe("a\r\nb\r\nc");

    // Trailing empty line bookmark operations respect exact line index
    expect(removeBookmarkedLines("a\nb\n", new Set([3])).text).toBe("a\nb");
    expect(keepOnlyBookmarkedLines("a\nb\n", new Set([1, 3])).text).toBe("a\n");
  });

  it("hardens YAML block scalars, JSONC/Snowflake safety, Schema numeric keys, and codegen", () => {
    // YAML array item block scalar, chomping, comments inside block scalar, flow objects, negative Snowflake
    const yaml = [
      "items:",
      "  - |-",
      "    line 1 # not a comment",
      "    line 2",
      "meta: {a: 1, b: 'hello:world'}",
      "neg_id: -7351982345678901234",
    ].join("\n");
    const parsedYaml = yamlToJson(yaml) as Record<string, unknown>;
    expect(parsedYaml.items).toEqual(["line 1 # not a comment\nline 2"]);
    expect(parsedYaml.meta).toEqual({ a: 1, b: "hello:world" });
    expect(parsedYaml.neg_id).toBe("-7351982345678901234");
    expect(jsonToYaml({ note: "a\nb\n" })).toContain("note: |");

    // Snowflake 64-bit integer protection in table editing & smart increment
    expect(coerceEditedTableValue("7351982345678901234", 1, "number")).toEqual({
      ok: true,
      value: "7351982345678901234",
    });
    expect(coerceEditedTableValue("7351982345678901234", null, "mixed")).toEqual({
      ok: true,
      value: "7351982345678901234",
    });
    const dup = duplicateJsonNodeAtPath([{ id: 9007199254740991 }], [], 0)
      .nextRoot as Array<{ id: number }>;
    expect(dup[1].id).toBe(9007199254740991);

    // JSONC auto-detection for tsconfig.json & commented files vs strict .json trailing comma
    expect(diagnoseJsonSyntax('{\n  // strict\n  "a": 1,\n}', "tsconfig.json")).toBeNull();
    expect(diagnoseJsonSyntax('{\n  "a": 1,\n}', "data.json")).not.toBeNull();
    expect(jsonToCsv('{"a":1}\n{"a":2}', "events.jsonl").csv.replace(/\r\n/g, "\n")).toContain(
      "a\n1\n2",
    );

    // jsonPathAtOffset skips comments
    const jsoncText = '{\n  // "fake": 1\n  "real": 42\n}';
    const crumbs = jsonPathAtOffset(jsoncText, jsoncText.indexOf("42"));
    expect(crumbs.at(-1)?.path).toBe("$.real");

    // Schema resolves numeric-string keys on objects (e.g. OpenAPI "200")
    const apiSchema: JsonSchemaObject = {
      type: "object",
      properties: {
        responses: {
          type: "object",
          properties: { "200": { type: "object", description: "OK response" } },
        },
      },
    };
    expect(resolveSchemaAtPath(apiSchema, ["responses", "200"])[0]?.description).toBe("OK response");

    // Java non-ASCII field fallback & SQL DDL duplicate column deduplication
    const javaCode = generateJavaFromJson('{"价格": 10}', {
      rootClassName: "Item",
      style: "lombok",
      annotation: "fastjson2",
      camelCase: true,
      useBigDecimalForDecimals: false,
    });
    expect(javaCode).toContain("private Integer field_value;");
    const ddl = generateSqlDdlFromJson([{ userId: 1, user_id: 2 }], { tableName: "users" });
    expect(ddl).toContain("`user_id`");
    expect(ddl).toContain("`user_id_2`");
  });

  it("hardens Excel namespaces/Snowflake IDs, SQL escaping, non-regex $ replacement, and CSV stats", () => {
    // Namespace-prefixed OOXML (<x:worksheet>, <x:row r="3">), leading-zero/Snowflake protection, padding _s format
    const nsFiles: Record<string, Uint8Array> = {
      "xl/workbook.xml": strToU8(
        `<x:workbook xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><x:sheets><x:sheet name="NS" sheetId="1" r:id="rId1"/></x:sheets></x:workbook>`,
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
      ),
      "xl/styles.xml": strToU8(
        `<x:styleSheet><x:numFmts><x:numFmt numFmtId="165" formatCode="#,##0_s"/></x:numFmts><x:cellXfs><x:xf numFmtId="0"/><x:xf numFmtId="165"/></x:cellXfs></x:styleSheet>`,
      ),
      "xl/worksheets/sheet1.xml": strToU8(
        `<x:worksheet><x:sheetData><x:row r="1"><x:c r="A1" s="1"><x:v>45000</x:v></x:c></x:row><x:row r="3"><x:c r="A3" t="inlineStr"><x:is><x:t>row3</x:t></x:is></x:c></x:row></x:sheetData></x:worksheet>`,
      ),
    };
    const nsParsed = parseXlsxBase64(bytesToB64(zipSync(nsFiles)));
    expect(nsParsed.sheets[0].csv.split(/\r?\n/)).toEqual(["45000", "", "row3"]);

    // 1-column sheet containing semicolons round-trips intact & negative Snowflake stays string (s="2")
    const roundTripB64 = buildXlsxBase64FromWorkbookSheets([
      { name: "'Edge'", csv: 'expr\n"a;b"\n-7351982345678901234' },
    ]);
    const roundTripped = parseXlsxBase64(roundTripB64);
    expect(roundTripped.sheets[0].name).toBe("Edge");
    const parsedRoundTrip = parseCsvTable(roundTripped.sheets[0].csv, true, "zh-CN", ",");
    expect(parsedRoundTrip.headers).toEqual(["expr"]);
    expect(parsedRoundTrip.rows[0].column_0).toBe("a;b");
    expect(parsedRoundTrip.rows[1].column_0).toBe("-7351982345678901234");
    expect(sanitizeWorksheetTitle("'Sheet:1'")).toBe("Sheet_1");

    // SQL escaping (backslash, newlines, >64-bit integer, IS NULL PK) & non-regex $ replacement
    const sqlTbl = parseCsvTable("id,note,big\n,C:\\tmp\\'x'\n1,ok,99999999999999999999", true, "zh-CN");
    const ins = exportCsvToSqlInsert(sqlTbl, sqlTbl.rows, { tableName: "t", batchSize: 10 });
    expect(ins).toContain("'C:\\\\tmp\\\\''x'''");
    expect(ins).toContain("'99999999999999999999'");
    const upd = exportCsvToSqlUpdate(sqlTbl, sqlTbl.rows, {
      tableName: "t",
      primaryKeyCol: "column_0",
    });
    expect(upd).toContain("WHERE `id` IS NULL;");

    const repTbl = parseCsvTable("price\n10", true, "zh-CN");
    const repRes = batchReplaceCsvCells(repTbl, {
      find: "10",
      replace: "$100 $& $$",
      regex: false,
      caseSensitive: false,
      colKey: "__all__",
    });
    expect(repRes.table.rows[0].column_0).toBe("$100 $& $$");

    // Snowflake IDs excluded from numeric stats, duplicate headers disambiguated, L10n stray placeholder detected
    const statsTbl = parseCsvTable("id\n7351982345678901234\n7351982345678901235", true, "zh-CN");
    expect(computeCsvColumnStats(statsTbl.rows, "column_0", "id").numericCount).toBe(0);

    const dupTbl = parseCsvTable("id,val,val\n1,a,b", true, "zh-CN");
    const exportedJson = JSON.parse(
      exportCsvToJson(dupTbl, dupTbl.rows, { mode: "array" }),
    ) as Array<Record<string, string>>;
    expect(Object.keys(exportedJson[0])).toEqual(["id", "val", "val (2)"]);
    const dupTbl2 = parseCsvTable("id,val,val\n1,a,CHANGED", true, "zh-CN");
    const diff = computeCsvTableDiff(dupTbl, dupTbl2, "id");
    expect(diff.headers).toEqual(["id", "val", "val (2)"]);
    expect(diff.modifiedCells).toBe(1);

    const l10nTbl = parseCsvTable("keys,en,zh\nUI_OK,Hello,你好 {0}", true, "zh-CN");
    const qa = analyzeLocalizationCsv(l10nTbl, {
      keyColKey: "column_0",
      baseLangKey: "column_1",
      langColKeys: ["column_1", "column_2"],
    });
    expect(qa.placeholderErrorCount).toBe(1);
  });

  it("handles Round-3 fixes: 135k CSV rows, YAML clip/indent, >1000 keys, JSONC edge cases, large Diff, BBCode, shortcuts, QuickOpen", () => {
    // 1. 135,000-row CSV does not trigger RangeError stack overflow in parseCsvTable
    const hugeCsv = `a,b\n${"1,2\n".repeat(135_000)}`;
    const hugeTbl = parseCsvTable(hugeCsv, true, "zh-CN");
    expect(hugeTbl.rows.length).toBe(135_000);

    // 2. YAML block-scalar clip newline, pure newline, and leading-space first line round-trip
    expect(yamlToJson(jsonToYaml({ note: "a\nb\n" }))).toEqual({ note: "a\nb\n" });
    expect(yamlToJson(jsonToYaml({ note: "\n" }))).toEqual({ note: "\n" });
    expect(yamlToJson(jsonToYaml({ note: "  indented\nplain" }))).toEqual({
      note: "  indented\nplain",
    });

    // 3. incrementSmartTokenBigInt never collides even on >1,000 sequential keys
    const bigKeys = new Set<string>();
    for (let i = 1; i <= 1050; i += 1) {
      bigKeys.add(`item_${String(i).padStart(4, "0")}`);
    }
    const nextBigKey = incrementSmartTokenBigInt("item_0001", bigKeys);
    expect(bigKeys.has(nextBigKey)).toBe(false);
    expect(nextBigKey).toBe("item_1051");

    // 4. JSONC rejects unterminated block comments & glued tokens, and aligns tsconfig.json validity
    expect(isValidJson('{"a": 1} /* unclosed', "a.jsonc")).toBe(false);
    expect(isValidJson('{"a": 1/*comment*/2}', "a.jsonc")).toBe(false);
    expect(stripJsoncCommentsAndTrailingCommas('{"a": 1/*c*/2}')).toContain("1 2");
    expect(isValidJson('{\n  // compiler opts\n  "strict": true,\n}', "tsconfig.json")).toBe(true);

    // 5. Large file diff (>1,227 lines) uses Patience anchors and reports only the 2 edited lines
    const leftLines = Array.from({ length: 1400 }, (_, i) => `line-${i + 1}: payload`);
    const rightLines = [...leftLines];
    rightLines[1] = "line-2: UPDATED";
    rightLines[1398] = "line-1399: UPDATED";
    const largeDiff = computeSideBySideDiff(leftLines.join("\n"), rightLines.join("\n"));
    expect(largeDiff.modified).toBe(2);
    expect(largeDiff.added).toBe(0);
    expect(largeDiff.removed).toBe(0);

    // 6. Godot BBCode parser & validator agree on malformed tags, [/br], and paired [img]
    expect(validateGodotBbcodeTags("[color=]hi[/color]")).not.toBeNull();
    expect(parseGodotBbcode("[color=]hi[/color]").errors.length).toBeGreaterThan(0);
    expect(validateGodotBbcodeTags("[color=red]hi[/color=red]")).not.toBeNull();
    expect(parseGodotBbcode("[color=red]hi[/color=red]").errors.length).toBeGreaterThan(0);
    expect(validateGodotBbcodeTags("Hello[/br]World")).toBe("[/br]");
    expect(parseGodotBbcode("Hello[/br]World").errors.length).toBeGreaterThan(0);
    expect(validateGodotBbcodeTags("[img]res://icon.png")).toBe("[img]");
    expect(validateGodotBbcodeTags("[img]res://icon.png[/img]")).toBeNull();

    // 7. Shortcut recorder rejects AltGraph/Process/Dead/CapsLock and normalizes Space
    expect(canRecordShortcut({ key: "AltGraph", ctrlKey: true, metaKey: false, shiftKey: false, altKey: true })).toBe(false);
    expect(canRecordShortcut({ key: "Process", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false })).toBe(false);
    expect(canRecordShortcut({ key: "Dead", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false })).toBe(false);
    expect(normaliseShortcut({ key: " ", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false })).toBe("Ctrl+Space");

    // 8. Duplicate header disambiguation never collides with pre-existing "val (2)" header
    const collisionTbl = parseCsvTable("val,val (2),val\n1,2,3", true, "zh-CN");
    const collisionJson = JSON.parse(
      exportCsvToJson(collisionTbl, collisionTbl.rows, { mode: "array" }),
    ) as Array<Record<string, string>>;
    expect(Object.keys(collisionJson[0])).toEqual(["val", "val (2)", "val (3)"]);

    // 9. QuickOpen matches Windows paths case-insensitively
    const tree: FileNode[] = [
      { name: "Guide.md", path: "D:\\Docs\\Guide.md", is_dir: false, extension: "md" },
    ];
    const flat = flattenWorkspaceFiles(tree, "D:\\Docs");
    const ranked = rankQuickOpenFiles(flat, "", {
      activePath: "d:/docs/guide.md",
      openPaths: new Set(["d:\\docs\\guide.md"]),
      recentOrder: new Map([["d:/docs/guide.md", 0]]),
    });
    expect(ranked[0].isActive).toBe(true);
    expect(ranked[0].isOpen).toBe(true);

    // 10. JSONPath supports Unicode (Japanese/Korean) dot-keys and returns matchCount
    const jpUnicode = evaluateJsonPath({ タイトル: "Folio", 제목: "폴리오" }, "$.タイトル");
    expect(jpUnicode.found).toBe(true);
    expect(jpUnicode.value).toBe("Folio");
    expect(jpUnicode.matchCount).toBe(1);
  });

  it("verifies Round-4 fixes (Schema sandbox, YAML comments/indent, autocomplete forward scan, nullable schema merge, CSV col remap, demo folders)", () => {
    // 1. resolveLocalSchemaPath allows relative workspace paths & blocks UNC / absolute / traversal / percent-encoded escapes
    expect(
      resolveLocalSchemaPath("./item.schema.json", "D:\\ws", "D:\\ws\\data\\items.json"),
    ).toBe("D:\\ws\\data\\item.schema.json");
    expect(
      resolveLocalSchemaPath("../schemas/item.schema.json", "D:\\ws", "D:\\ws\\data\\items.json"),
    ).toBe("D:\\ws\\schemas\\item.schema.json");
    expect(resolveLocalSchemaPath("//attacker/share/x.json", "D:\\ws", "D:\\ws\\a.json")).toBeNull();
    expect(resolveLocalSchemaPath("\\\\attacker\\share\\x.json", "D:\\ws", "D:\\ws\\a.json")).toBeNull();
    expect(resolveLocalSchemaPath("%2f%2fattacker/share/x.json", "D:\\ws", "D:\\ws\\a.json")).toBeNull();
    expect(resolveLocalSchemaPath("C:\\Windows\\win.ini", "D:\\ws", "D:\\ws\\a.json")).toBeNull();
    expect(resolveLocalSchemaPath("/etc/passwd", "/ws", "/ws/a.json")).toBeNull();
    expect(resolveLocalSchemaPath("file:///etc/passwd", "/ws", "/ws/a.json")).toBeNull();
    expect(resolveLocalSchemaPath("../../outside.json", "D:\\ws", "D:\\ws\\sub\\a.json")).toBeNull();
    // Standalone file (no workspaceRoot) is bounded to its own directory
    expect(resolveLocalSchemaPath("./local.schema.json", undefined, "D:\\solo\\a.json")).toBe(
      "D:\\solo\\local.schema.json",
    );
    expect(resolveLocalSchemaPath("../secret.json", undefined, "D:\\solo\\a.json")).toBeNull();

    // 2. YAML inline comments on mapping keys & sequence items + array leading-space multiline roundtrip
    const yamlWithComments = [
      "server: # HTTP config",
      "  port: 8080 # port",
      "logging: # log config",
      "  level: INFO",
      "items:",
      "  - # first item",
      "    name: 'it''s # fine' # trailing comment",
    ].join("\n");
    expect(yamlToJson(yamlWithComments)).toEqual({
      server: { port: 8080 },
      logging: { level: "INFO" },
      items: [{ name: "it's # fine" }],
    });

    const leadingSpaceArray = ["  indented\nplain", "normal"];
    expect(yamlToJson(jsonToYaml(leadingSpaceArray))).toEqual(leadingSpaceArray);
    const nestedLeadingSpace = { notes: ["  indented\nplain"] };
    expect(yamlToJson(jsonToYaml(nestedLeadingSpace))).toEqual(nestedLeadingSpace);

    // 3. JSON Schema autocomplete forward-scan handles cursor inside key quotes without flipping parity
    const schema: JsonSchemaObject = {
      type: "object",
      properties: {
        name: { type: "string" },
        age: { type: "integer" },
        role: { type: "string" },
      },
    };
    const jsonText = '{"na": "alice", "age": 30}';
    const cursorInKey = jsonText.indexOf("na") + 2;
    const keyCompletions = getJsonSchemaCompletions(jsonText, cursorInKey, schema);
    const labels = (keyCompletions?.items ?? []).map((c) => c.label);
    expect(labels).toContain("name");
    expect(labels).not.toContain("age");

    // Unclosed key string before newline must not flip quote parity for subsequent lines
    const unclosedJson = '{\n  "n\n  "age": 30,\n  "role": "admin"\n}';
    const unclosedCursor = unclosedJson.indexOf('"n') + 2;
    const unclosedLabels = (getJsonSchemaCompletions(unclosedJson, unclosedCursor, schema)?.items ?? []).map(
      (c) => c.label,
    );
    expect(unclosedLabels).toContain("name");
    expect(unclosedLabels).not.toContain("age");
    expect(unclosedLabels).not.toContain("role");

    // 4. generateJsonSchemaFromSample preserves properties & items when merging already-nullable schemas
    //    and never promotes optional keys from 0-required inner schemas back to required
    const nestedNullableSample = [
      { meta: { id: 1, tag: "a" }, tags: [["x"], null] },
      { meta: null, tags: [null, ["y"]] },
      { meta: { id: 2 }, tags: [["z"]] },
    ];
    const generated = JSON.parse(generateJsonSchemaFromSample(nestedNullableSample)) as {
      items: {
        properties: {
          meta: { type: string[]; properties?: Record<string, unknown>; required?: string[] };
          tags: { type: string; items: { type: string[]; items?: { type: string } } };
        };
      };
    };
    expect(generated.items.properties.meta.type).toContain("object");
    expect(generated.items.properties.meta.type).toContain("null");
    expect(generated.items.properties.meta.properties).toHaveProperty("id");
    expect(generated.items.properties.meta.properties).toHaveProperty("tag");
    expect(generated.items.properties.meta.required).toEqual(["id"]);
    expect(generated.items.properties.tags.items.type).toContain("array");
    expect(generated.items.properties.tags.items.items).toEqual({ type: "string" });

    const disjointNested = JSON.parse(
      generateJsonSchemaFromSample([[{ a: 1 }, { b: 2 }], [{ a: 3 }, { b: 4 }]]),
    ) as { items: { items: { required?: string[] } } };
    expect(disjointNested.items.items.required).toBeUndefined();

    // 5. CSV hidden column key remapping stays aligned across delete / move / split
    const baseTbl = parseCsvTable("A,B,C\n1,2,3", true, "zh-CN");
    // Hide A (column_0), then delete A -> B becomes column_0 and must NOT be hidden!
    const afterDelA = normalizePositionalCsvTable(deleteCsvColumn(baseTbl, "column_0"));
    expect([...remapHiddenColumnKeys(new Set(["column_0"]), afterDelA.oldToNewKey)]).toEqual([]);
    // Hide C (column_2), delete B (column_1) -> C shifts to column_1 and stays hidden
    const afterDelB = normalizePositionalCsvTable(deleteCsvColumn(baseTbl, "column_1"));
    expect([...remapHiddenColumnKeys(new Set(["column_2"]), afterDelB.oldToNewKey)]).toEqual(["column_1"]);
    // Hide A (column_0), move A to index 1 -> A shifts to column_1 and stays hidden
    const afterMoveA = normalizePositionalCsvTable(moveCsvColumn(baseTbl, 0, 1));
    expect([...remapHiddenColumnKeys(new Set(["column_0"]), afterMoveA.oldToNewKey)]).toEqual(["column_1"]);
    // Hide B (column_1), split A (column_0) -> B shifts to column_3 and stays hidden
    const afterSplitA = normalizePositionalCsvTable(splitCsvColumn(baseTbl, "column_0", "-"));
    expect([...remapHiddenColumnKeys(new Set(["column_1"]), afterSplitA.oldToNewKey)]).toEqual(["column_3"]);

    // 6. demoWorkspace directory rename & non-empty directory delete do not resurrect children
    const testDir = `${DEMO_WORKSPACE_ROOT}\\round4_folder`;
    const testChild = `${testDir}\\child.md`;
    demoCreateEntry(testDir, true);
    demoWriteFile(testChild, "# hi");
    const renamedDir = demoRenameEntry(testDir, "round4_moved");
    expect(renamedDir).toBe(`${DEMO_WORKSPACE_ROOT}\\round4_moved`);
    const treeAfterRename = demoScanWorkspace(["md", "json", "csv", "text"]);
    expect(treeAfterRename.some((n) => n.name === "round4_folder")).toBe(false);
    const movedNode = treeAfterRename.find((n) => n.name === "round4_moved");
    expect(movedNode?.children?.some((c) => c.name === "child.md")).toBe(true);

    demoDeleteEntry(renamedDir);
    const treeAfterDelete = demoScanWorkspace(["md", "json", "csv", "text"]);
    expect(treeAfterDelete.some((n) => n.name === "round4_moved")).toBe(false);

    // Non-existent path rename must NOT create a phantom folder
    demoRenameEntry(`${DEMO_WORKSPACE_ROOT}\\ghost_missing.md`, "phantom_dir.md");
    const treeAfterGhost = demoScanWorkspace(["md", "json", "csv", "text"]);
    expect(treeAfterGhost.some((n) => n.name === "phantom_dir.md")).toBe(false);

    // rewriteMovedPath handles mixed Windows verbatim prefixes (\\?\) cleanly
    expect(
      rewriteMovedPath("D:\\ws\\dir\\a.md", "\\\\?\\D:\\ws\\dir", "\\\\?\\D:\\ws\\newdir", true),
    ).toBe("\\\\?\\D:\\ws\\newdir\\a.md");
    expect(
      rewriteMovedPath("\\\\?\\D:\\ws\\dir\\a.md", "D:\\ws\\dir", "D:\\ws\\newdir", true),
    ).toBe("D:\\ws\\newdir\\a.md");
  });

  it("hardens Round-5 fixes: Excel XML, CSV blank rows, 64-bit JSON lossless, JSONPath, Godot, Pangu, GFM tables & WikiLinks", () => {
    // 1. Excel self-closing <xf .../> styles, <si/> empty shared strings, greedy <rPh>, and blank rows
    const craftedZip = zipSync({
      "[Content_Types].xml": strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>',
      ),
      "xl/workbook.xml": strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
      ),
      "xl/styles.xml": strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cellXfs count="2"><xf numFmtId="0" fontId="0"/><xf numFmtId="14" fontId="0"/></cellXfs></styleSheet>',
      ),
      "xl/sharedStrings.xml": strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si/><si><t>東京</t><rPh sb="0" eb="1"><t>トウ</t></rPh><rPh sb="1" eb="2"><t>キョウ</t></rPh></si></sst>',
      ),
      "xl/worksheets/sheet1.xml": strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" s="1"><v>45000</v></c></row></sheetData></worksheet>',
      ),
    });
    const parsedWb = parseXlsxBase64(bytesToB64(craftedZip));
    expect(parsedWb.sheets[0].csv).toContain(",東京,2023-03-15");
    expect(parsedWb.sheets[0].csv).not.toContain("トウ");
    expect(parsedWb.sheets[0].csv).not.toContain("キョウ");

    // 2. CSV blank row preservation (single-column & multi-column) and Excel sheet round-trip
    const singleCol = parseCsvTable("Name\nAlice\n", true, "zh-CN");
    const withBlankSingle = serializeCsv(
      singleCol,
      [...singleCol.rows, { __rowId: "row-new", column_0: "" }],
      true,
      ",",
    );
    const reparsedSingle = parseCsvTable(withBlankSingle, true, "zh-CN");
    expect(reparsedSingle.rows.length).toBe(2);
    expect(reparsedSingle.rows[1].column_0).toBe("");

    const multiCol = parseCsvTable("A,B\n1,2\n,\n", true, "zh-CN");
    expect(multiCol.rows.length).toBe(2);
    const wbWithBlank = buildXlsxBase64FromWorkbookSheets([
      { name: "Sheet1", csv: "A,B\n1,2\n,\n" },
    ]);
    const wbReparsed = parseXlsxBase64(wbWithBlank);
    expect(parseCsvTable(wbReparsed.sheets[0].csv, true, "zh-CN").rows.length).toBe(2);

    // 3. 64-bit Snowflake lossless preservation across JSON format, minify, sortKeys, repair, YAML, CSV, Diff, Java
    const snowflakeDoc = '{"b":1,"id":9007199254740993123,"neg":-9007199254740993123,"a":2}';
    const formattedSnow = transformJson(snowflakeDoc, "format");
    expect(formattedSnow).toContain("9007199254740993123");
    expect(formattedSnow).toContain("-9007199254740993123");
    expect(formattedSnow).not.toContain("\uE000");

    const minifiedSnow = transformJson(formattedSnow, "minify");
    expect(minifiedSnow).toContain("9007199254740993123");
    expect(minifiedSnow).not.toContain("\uE000");

    const sortedSnow = transformJson(snowflakeDoc, "sortKeys");
    expect(sortedSnow).toContain("9007199254740993123");
    expect(sortedSnow.indexOf('"a"')).toBeLessThan(sortedSnow.indexOf('"id"'));

    const repairedSnow = transformJson("{id: 9007199254740993123,}", "repair");
    expect(repairedSnow).toContain("9007199254740993123");
    expect(repairedSnow).not.toContain("\uE000");

    const yamlSnow = jsonToYaml(snowflakeDoc);
    expect(yamlSnow).toContain("9007199254740993123");
    expect(yamlSnow).not.toContain("\uE000");

    const csvSnow = jsonToCsv(`[{"id":9007199254740993123}]`);
    expect(csvSnow.csv).toContain("9007199254740993123");
    expect(csvSnow.csv).not.toContain("\uE000");

    const diffSnow = computeStructuredJsonDiff(
      parseJsonLossless('{"id":9007199254740993123}'),
      parseJsonLossless('{"id":9007199254740993124}'),
    );
    expect(diffSnow.identical).toBe(false);
    expect(diffSnow.changed).toBe(1);

    const javaSnow = generateJavaFromJson('{"orderId":9007199254740993123}', {
      rootClassName: "Order",
      style: "record",
      annotation: "none",
      camelCase: true,
      useBigDecimalForDecimals: false,
    });
    expect(javaSnow).toContain("Long orderId");

    // 4. Strict .json rejects trailing commas on validate while .jsonc permits them
    expect(() => transformJson('{"a": 1,}', "validate", "config.json")).toThrow();
    expect(() => transformJson('{"a": 1,}', "validate", "tsconfig.jsonc")).not.toThrow();

    // 5. JSONPath escaped quotes, backslashes, brackets & quoted commas in unions
    const jpObj = {
      'say "hi"': 42,
      "C:\\path": "win",
      "a]b": { inner: 7 },
      "a,b": 1,
      c: 2,
    };
    expect(evaluateJsonPath(jpObj, '$["say \\"hi\\""]').value).toEqual(42);
    expect(evaluateJsonPath(jpObj, '$["C:\\\\path"]').value).toEqual("win");
    expect(evaluateJsonPath(jpObj, '$..["a]b"].inner').value).toEqual([7]);
    expect(evaluateJsonPath(jpObj, '$["a,b","c"]').value).toEqual([1, 2]);

    // 6. JSON Schema const completion respects ctx.inString & escapes special chars
    const constSchema: JsonSchemaObject = {
      type: "object",
      properties: {
        num: { const: 123 },
        tag: { const: 'say "hi"' },
      },
    };
    const inStrNum = getJsonSchemaCompletions('{"num": ""}', 9, constSchema);
    expect((inStrNum?.items ?? []).some((c) => c.label === "123")).toBe(false);
    const inStrTag = getJsonSchemaCompletions('{"tag": ""}', 9, constSchema);
    const tagItem = inStrTag?.items.find((c) => c.label === 'say "hi"');
    expect(tagItem?.insertText).toBe('say \\"hi\\"');

    // 7. Godot localization excludes .xlsx, tracks dead-link fromPathSegments, and marks END_SENTINELS
    const csvTargets = listWorkspaceCsvTargets([
      { name: "strings.csv", path: "D:\\ws\\strings.csv", is_dir: false, extension: "csv" },
      { name: "sheet.xlsx", path: "D:\\ws\\sheet.xlsx", is_dir: false, extension: "csv" },
    ]);
    expect(csvTargets.csvFiles.map((f) => f.name)).toEqual(["strings.csv"]);

    const dlgRoot = {
      nodes: {
        start: {
          text: "Hello",
          choices: [
            { label: "Broken", next: "missing_node" },
            { label: "Leave", next: "END" },
          ],
        },
        second: {
          text: "Next node",
        },
      },
    };
    const graph = buildDialogueNodeGraph(dlgRoot);
    expect(graph.deadLinks.length).toBe(1);
    expect(graph.deadLinks[0].fromPathSegments).toEqual(["nodes", "start", "choices", 0, "next"]);
    const step = extractPlaythroughStep(graph.nodesById.get("start")!, null, "zh");
    expect(step?.choices.find((c) => c.labelResolved === "Leave")?.endsDialogue).toBe(true);
    expect(step?.choices.find((c) => c.labelResolved === "Broken")?.endsDialogue).toBeFalsy();

    // 8. Regex replacement $10-$99 fallback matches JS String.prototype.replace
    const rep10 = replaceAllInText("foo bar", "(foo)", "$10", { regex: true });
    expect(rep10.content).toBe("foo0 bar");

    // 9. Root-relative Markdown links resolve against workspaceRoot
    expect(resolveWorkspaceLink("D:\\ws\\docs\\a.md", "/README.md", "D:\\ws")).toBe(
      "D:\\ws\\README.md",
    );
    expect(resolveWorkspaceLink("/Users/alice/ws/docs/a.md", "/sub/b.md#h", "/Users/alice/ws")).toBe(
      "/Users/alice/ws/sub/b.md",
    );

    // 10. Pangu preserves reference link defs, linked images, balanced URL parens, and inline code in link labels
    const panguInput = [
      "[ref]: /中文a/guide_(1).md",
      "[![中文badge](https://img.a/x_(1).svg)](https://example.com/中文_(2))",
      "[使用`中文a`组件](https://en.wikipedia.org/wiki/Markdown_(lang))",
    ].join("\n");
    const panguOut = formatPanguSpacing(panguInput, true).text;
    expect(panguOut).toContain("[ref]: /中文a/guide_(1).md");
    expect(panguOut).toContain("[![中文 badge](https://img.a/x_(1).svg)](https://example.com/中文_(2))");
    expect(panguOut).toContain("[使用`中文a`组件](https://en.wikipedia.org/wiki/Markdown_(lang))");

    // 11. Markdown table formatting escapes pipes inside inline code for GFM; parser handles trailing \| and double backticks
    const gfmFormatted = formatMarkdownTable({
      headers: ["Expr", "Note"],
      alignments: ["none", "none"],
      rows: [["`a | b`", "ok"]],
    });
    expect(gfmFormatted).toContain("`a \\| b`");
    const parsedTrailingEsc = parseMarkdownTableLines([
      "| A | B |",
      "| --- | --- |",
      "| x | ends with \\|",
    ]);
    expect(parsedTrailingEsc?.rows[0]).toEqual(["x", "ends with \\|"]);
    const doubleTickDoc = "| Col1 | Col2 |\n| --- | --- |\n| ``a ` | b`` | hit |";
    expect(findMarkdownTableAtOffset(doubleTickDoc, doubleTickDoc.indexOf("hit"))?.activeColIndex).toBe(1);
    const backslashCodeDoc = "| Col1 | Col2 |\n| --- | --- |\n| `C:\\` | hit |";
    expect(findMarkdownTableAtOffset(backslashCodeDoc, backslashCodeDoc.indexOf("hit"))?.activeColIndex).toBe(1);

    // 12. Markdown knowledge masks multi-backtick code spans and unescapes GFM table WikiLinks [[Doc\|Alias]]
    const refs = extractMarkdownLinksAndImages("See ``[fake](missing.md)`` and | [[Guide\\|手册]] |");
    expect(refs.some((r) => r.target === "missing.md")).toBe(false);
    expect(refs.some((r) => r.kind === "wikilink" && r.target === "Guide")).toBe(true);
    const preWiki = preprocessWikiLinks("| [[Guide\\|手册]] |");
    expect(preWiki).toContain("[手册](folio-wikilink://Guide)");

    // 13. Self-audit hardening: BigInt sentinel isolation, Pangu bare URL parens, root-relative health/backlinks
    expect(() => parseJsonLossless("{9007199254740993 : 1}")).toThrow();
    expect(stringifyJsonLossless(undefined)).toBe("");
    expect(
      stringifyJsonLossless(parseJsonLossless('{"\\uE000FOLIO_BIGINT:123\\uE001": 1}')),
    ).toBe('{"\uE000FOLIO_BIGINT:123\uE001":1}');
    const mixedSentinel = stringifyJsonLossless(
      parseJsonLossless('{"msg":"\uE000FOLIO_BIGINT:123\uE001","id":9007199254740993123}'),
    );
    expect(mixedSentinel).toContain('"msg":"\uE000FOLIO_BIGINT:123\uE001"');
    expect(mixedSentinel).toContain('"id":9007199254740993123');

    const summaryObj = summarizeJsonContainer(
      parseJsonLossless('{"id":9007199254740993123,"name":"Order"}') as Record<string, unknown>,
    );
    expect(summaryObj.some((c) => c.value === "9007199254740993123")).toBe(true);
    expect(summaryObj.some((c) => c.value.includes("\uE000"))).toBe(false);
    const summaryArr = summarizeJsonContainer(parseJsonLossless("[9007199254740993123]") as unknown[]);
    expect(summaryArr[0]?.value).toBe("9007199254740993123");

    const bigSentinelVal = parseJsonLossless("9007199254740993123");
    expect(convertJsonValueType(bigSentinelVal, "string")).toBe("9007199254740993123");
    expect(convertJsonValueType(bigSentinelVal, "boolean")).toBe(true);
    expect(unwrapRawBigIntSentinel(convertJsonValueType(bigSentinelVal, "number"))).toBe(
      "9007199254740993123",
    );
    expect(convertJsonValueType(parseJsonLossless('{"id":9007199254740993123}'), "string")).toBe(
      '{"id":9007199254740993123}',
    );
    const appendedBig = appendJsonArrayItem(
      parseJsonLossless('[{"id":9007199254740993123,"trace_id":9007199254740993123}]'),
      [],
    );
    expect(stringifyJsonLossless(appendedBig.nextRoot)).toContain(
      '{"id":9007199254740993124,"trace_id":0}',
    );
    const embeddedBig = detectEmbeddedJsonString('{"id":9007199254740993123}');
    expect(embeddedBig?.formatted).toContain("9007199254740993123");

    const filterData = parseJsonLossless(
      '{"items":[{"id":9007199254740993123},{"id":9007199254740992},{"id":-9007199254740993123}]}',
    );
    expect(evaluateJsonPath(filterData, "$.items[?(@.id > 100)]").matchCount).toBe(2);
    expect(evaluateJsonPath(filterData, "$.items[?(@.id == 9007199254740992)]").matchCount).toBe(1);
    expect(evaluateJsonPath(filterData, "$.items[?(@.id =~ /^9007/)]").matchCount).toBe(2);
    expect(evaluateJsonPath(filterData, '$.items[?(@.id contains "FOLIO")]').found).toBe(false);
    expect(evaluateJsonPath(filterData, '$.items[?(@.id > "a")]').found).toBe(false);

    const negBigJson = '{"id":-9007199254740993123}';
    const schemaIssuesNeg = validateJsonAgainstSchema(negBigJson, parseJsonLossless(negBigJson), {
      type: "object",
      properties: { id: { type: "integer", minimum: 0 } },
    });
    expect(schemaIssuesNeg.some((i) => i.keyword === "minimum")).toBe(true);
    const exactBigJson = '{"id":9007199254740992}';
    const schemaIssuesConst = validateJsonAgainstSchema(exactBigJson, parseJsonLossless(exactBigJson), {
      type: "object",
      properties: { id: { const: 9007199254740992, multipleOf: 2 } },
    });
    expect(schemaIssuesConst).toEqual([]);

    const tblRoot = parseJsonLossless('[{"id":9007199254740993123}]');
    const rawCell = readJsonTableCellRawValue(
      tblRoot,
      { id: "root", pathSegments: [], kind: "array", rowCount: 1, label: "root" },
      0,
      "id",
    );
    expect(coerceEditedTableValue("not-a-num", rawCell, "number").ok).toBe(false);
    const editedBigCell = coerceEditedTableValue("9007199254740993124", rawCell, "number");
    expect(editedBigCell.ok && unwrapRawBigIntSentinel(editedBigCell.value)).toBe("9007199254740993124");
    const editedSmallCell = coerceEditedTableValue("42", rawCell, "number");
    expect(editedSmallCell.ok && editedSmallCell.value).toBe(42);

    const gdArr = generateGdscriptFromJson(
      parseJsonLossless('{"ids":[9007199254740993123,9007199254740993124]}'),
    );
    expect(gdArr).toContain("var ids: Array[int] = []");
    const javaMixedFloat = generateJavaFromJson(
      '[{"val":9007199254740993123},{"val":1.5}]',
      {
        rootClassName: "Item",
        style: "record",
        annotation: "none",
        camelCase: true,
        useBigDecimalForDecimals: false,
      },
    );
    expect(javaMixedFloat).toContain("Double val");
    const javaMixedStr = generateJavaFromJson(
      '[{"val":9007199254740993123},{"val":"hi"}]',
      {
        rootClassName: "Item",
        style: "record",
        annotation: "none",
        camelCase: true,
        useBigDecimalForDecimals: false,
      },
    );
    expect(javaMixedStr).toContain("Object val");

    const bigDlg = buildDialogueNodeGraph(
      parseJsonLossless(
        '[{"id":9007199254740993123,"text":"Hi","next":9007199254740993124},{"id":9007199254740993124,"text":"Bye","next":9007199254740993999}]',
      ),
    );
    expect(bigDlg.nodesById.has("9007199254740993123")).toBe(true);
    expect(bigDlg.deadLinks[0]?.targetId).toBe("9007199254740993999");

    expect(formatPanguSpacing("参见 https://example.com/wiki/A_(1)_B测试", true).text).toBe(
      "参见 https://example.com/wiki/A_(1)_B测试",
    );

    const wsTree: FileNode[] = [
      { name: "README.md", path: "D:\\ws\\README.md", is_dir: false, extension: "md" },
      {
        name: "docs",
        path: "D:\\ws\\docs",
        is_dir: true,
        children: [{ name: "guide.md", path: "D:\\ws\\docs\\guide.md", is_dir: false, extension: "md" }],
      },
    ];
    const healthRootRel = auditMarkdownDocumentHealth({
      doc: "See [Home](/README.md)",
      docPath: "D:\\ws\\docs\\guide.md",
      workspaceRoot: "D:\\ws",
      workspaceTree: wsTree,
      assetsFiles: [],
    });
    expect(healthRootRel.brokenLinks).toEqual([]);
    const backlinksRootRel = findWorkspaceBacklinks("D:\\ws\\README.md", "D:\\ws", [
      { path: "D:\\ws\\docs\\guide.md", name: "guide.md", content: "See [Home](/README.md)" },
    ]);
    expect(backlinksRootRel.length).toBe(1);

    // 14. Pass-2 hardening: top-level BigInt smartUnescape, scientific multipleOf, numeric code in Godot playthrough
    expect(smartUnescapeJson("9007199254740993")).toEqual({ result: "9007199254740993", layers: 0 });
    // 9007199254740993 is divisible by 3 (digit sum 78) -> exact multiple of 3e-7; 9007199254740994 is NOT
    const sciMultipleValid = validateJsonAgainstSchema(
      '{"id":9007199254740993}',
      parseJsonLossless('{"id":9007199254740993}'),
      { type: "object", properties: { id: { multipleOf: 0.0000003 } } },
    );
    expect(sciMultipleValid).toEqual([]);
    const sciMultipleInvalid = validateJsonAgainstSchema(
      '{"id":9007199254740994}',
      parseJsonLossless('{"id":9007199254740994}'),
      { type: "object", properties: { id: { multipleOf: 0.0000003 } } },
    );
    expect(sciMultipleInvalid.some((i) => i.keyword === "multipleOf")).toBe(true);
    const numCodeDlgRoot = parseJsonLossless(
      '[{"id":9007199254740993,"code":9007199254740995,"text":"Welcome!","choices":[{"code":9007199254740996,"text":"Continue","next_id":9007199254740994}]},{"id":9007199254740994,"text":"Done"}]',
    );
    const numCodeStep = extractPlaythroughStep(
      buildDialogueNodeGraph(numCodeDlgRoot).nodesById.get("9007199254740993")!,
      null,
      "en",
    );
    expect(numCodeStep.lines[0]?.text).toBe("Welcome!");
    expect(numCodeStep.choices[0]?.labelResolved).toBe("Continue");
  });
});
