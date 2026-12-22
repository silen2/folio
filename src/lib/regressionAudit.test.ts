import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { render } from "@testing-library/react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { strToU8, unzipSync, zipSync } from "fflate";
import type { FileNode, OpenTab } from "../types/workspace";
import {
  expandedPathsForFile,
  filterFileTreeByKinds,
  isEnvFileName,
  isPathInsideWorkspace,
  joinEntryPath,
  normalizePathKey,
  parentDir,
  relativePosixPath,
  resolveWorkspaceAssetPath,
  resolveWorkspaceLink,
  rewriteMovedPath,
  supportedFileKind,
} from "./paths";
import { isTabDirty } from "./tabs";
import { parseGodotBbcode, stripGodotBbcodeToPlainText, validateGodotBbcodeTags } from "./bbcode";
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
  addJsonObjectField,
  appendJsonArrayItem,
  convertJsonValueType,
  deleteJsonNodeAtPath,
  detectEmbeddedJsonString,
  diagnoseJsonSyntax,
  detectJsonIndent,
  duplicateJsonNodeAtPath,
  formatJsonWithDetectedIndent,
  getJsonValueAtPath,
  incrementSmartToken,
  jsonPathAtOffset,
  renameJsonKeyAtPath,
  repairDirtyJson,
  setJsonValueAtPath,
  smartUnescapeJson,
  summarizeJsonContainer,
} from "./jsonTools";
import { evaluateJsonPath, isMultiMatchJsonPath, jsonToCsv, transformJson } from "./json";
import { detectJsonDialect, serializeJsonFlexible } from "./jsonFormats";
import { jsonToYaml, queryStringToJson, yamlToJson } from "./jsonConversions";
import {
  addJsonTableRow,
  applyJsonTableCellEdit,
  buildJsonTableModel,
  coerceEditedTableValue,
  computeJsonColumnStats,
  discoverJsonTables,
  readJsonTableCellRawValue,
} from "./jsonTable";
import {
  computeStructuredJsonDiff,
  generateJavaFromJson,
} from "./javaJsonTools";
import {
  extractDeclaredSchemaRef,
  getJsonSchemaCompletions,
  getJsonSchemaHover,
  indexJsonSourceLocations,
  loadStoredSchemaBinding,
  resolveLocalSchemaPath,
  resolveSchemaAtPath,
  resolveSchemaRef,
  validateJsonAgainstSchema,
  type JsonSchemaObject,
} from "./jsonSchema";
import {
  generateGdscriptFromJson,
  generateJsonSchemaFromSample,
  generateSqlDdlFromJson,
  generateTypeScriptFromJson,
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
  resolveWikiLinkTarget,
} from "./markdownKnowledge";
import {
  advanceHtmlCommentBlockState,
  advanceIndentedCodeState,
  collectDefinedMarkdownRefLabels,
  createFenceState,
  createHtmlCommentBlockState,
  createIndentedCodeState,
  createSlugAllocator,
  extractMarkdownHeadingsCore,
  findFrontmatterEndLine,
  findInlineCodeSpans,
  isLineIndexInsideFence,
  parseReferenceLinkDefAt,
  slugifyHeading,
  slugifyPlainText,
  stripBlockquotePrefixes,
  stripMarkdownHeadingInline,
  updateFenceState,
} from "./markdownCore";
import {
  extractMarkdownHeadings as extractOutlineHeadings,
  rehypeGithubAlerts,
} from "../components/editors/MarkdownEditor";
import {
  continueMarkdownListOnEnter,
  extractFrontmatter,
  indentMarkdownLines,
  insertMarkdownLink,
  toggleMarkdownLinePrefix,
  toggleTaskListCheckbox,
  toggleTaskListCheckboxAtLine,
  wrapMarkdownSelection,
} from "./markdownHelpers";
import {
  findMarkdownTableAtOffset,
  formatAllMarkdownTables,
  formatMarkdownTable,
  parseMarkdownTableLines,
} from "./markdownTable";
import { formatPanguSpacing } from "./pangu";
import {
  buildCenteredSnippet,
  findAllMatchesInText,
  replaceAllInRange,
  replaceAllInText,
  replaceSingleOccurrence,
  splitHighlightSegments,
} from "./search";
import { filterRecentFoldersKeepingUnchecked } from "../hooks/usePreferences";
import {
  SANDBOX_SAMPLE_PATHS,
  SANDBOX_WORKSPACE_ROOT,
  initSandboxWorkspace,
  sandboxCreateEntry,
  sandboxDeleteEntry,
  sandboxReadFile,
  sandboxRenameEntry,
  sandboxScanWorkspace,
  sandboxSearchWorkspace,
  sandboxWriteFile,
} from "./sampleSandbox";
import {
  extractCsvHeaderRecord,
  getCsvCursorColumnInfoFromLines,
  scanCsvLineWithState,
} from "./rainbowCsv";
import {
  keepOnlyBookmarkedLines,
  removeBookmarkedLines,
  splitTextBySeparator,
  transformTextCase,
} from "./plainTextTools";
import {
  computeCsvColumnStats,
  mapCsvOffsetToCell,
  mapCsvPhysicalLineToRowIndex,
  parseCsvTable,
  sanitizeWorksheetTitle,
  scoreCsvDelimiterParse,
  serializeCsv,
} from "./csv";
import {
  buildDialogueNodeGraph,
  buildLocalizationIndex,
  extractPlaythroughStep,
  listWorkspaceCsvTargets,
  updateCsvLocalizationCell,
} from "./godotLocalization";
import {
  analyzeLocalizationCsv,
  batchReplaceCsvCells,
  cloneCsvRowAt,
  computeCsvGroupBy,
  computeCsvTableDiff,
  deleteCsvColumn,
  exportCsvToJson,
  exportCsvToMarkdownTable,
  exportCsvToSqlInsert,
  exportCsvToSqlUpdate,
  extractPlaceholders,
  isMostlyNumericColumn,
  moveCsvColumn,
  normalizePositionalCsvTable,
  remapHiddenColumnKeys,
  splitCsvColumn,
} from "./csvWorkbench";
import {
  analyzeLogLines,
  classifyLogLine,
  decodeUnicodeEscapes,
  parseKeyValueConfig,
} from "./plainTextAnalysis";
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
import {
  applyRichTextPresetHtml,
  buildStandaloneHtmlDocument,
  cleanArticleForExport,
} from "./exportDoc";
import { estimateUtf8Bytes } from "./largeFile";
import {
  defaultTextTypeSettings,
  loadStoredAppearance,
  loadStoredRecord,
  preferenceKeys,
} from "./preferences";
import { clearLocalSnapshots, listLocalSnapshots, recordLocalSnapshot } from "./localHistory";
// @ts-expect-error ESM Node script has no .d.ts file
import { extractFromChangelogText } from "../../scripts/extract-release-notes.mjs";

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
        `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="n" s="1"><v>1234.5</v></c><c r="C1" t="b"/><c r="D1" t="inlineStr"><is><t>end</t></is></c><c r="XFD1" s="1"/></row><row r="2"/><row r="3"><c r="A3" t="inlineStr"><is><t>ok</t></is></c></row></sheetData></worksheet>`,
      ),
    };
    const b64 = bytesToB64(zipSync(files));
    const parsed = parseXlsxBase64(b64);
    expect(parsed.sheets).toHaveLength(1);
    const lines = parsed.sheets[0].csv.split(/\r?\n/);
    expect(lines[0]).toBe("漢字,1234.5,,end");
    expect(lines[2]).toBe("ok,,,");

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
    // GFM §4.10 escaped pipe inside inline code does not miscount column
    const tblDoc = "| Col1 | Col2 |\n| --- | --- |\n| `a \\| b` | target |";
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
    expect(unwrapRawBigIntSentinel(parsedYaml.neg_id)).toBe("-7351982345678901234");
    expect(stringifyJsonLossless(parsedYaml)).toContain('"neg_id":-7351982345678901234');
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

    // Non-existent path rename must reject cleanly and NOT create a phantom folder
    expect(() =>
      demoRenameEntry(`${DEMO_WORKSPACE_ROOT}\\ghost_missing.md`, "phantom_dir.md"),
    ).toThrow();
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
    const doubleTickDoc = "| Col1 | Col2 |\n| --- | --- |\n| ``a ` \\| b`` | hit |";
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

  it("hardens Round-6 CSV, Excel time/duration, Search range/snippet, Text camelCase, and recent folder race", () => {
    // 1. Delimiter consistency scoring prefers the real multi-column delimiter even when cells contain another delimiter
    const commaWithSemiCell = 'id,note,val\n1,"a;b",10\n2,"c;d",20';
    expect(scoreCsvDelimiterParse(commaWithSemiCell, ",").isClean).toBe(true);
    expect(scoreCsvDelimiterParse(commaWithSemiCell, ";").isClean).toBe(false);
    const semiCsv = "id;name;val\n1;Alice;10\n2;Bob;20";
    expect(scoreCsvDelimiterParse(semiCsv, ";").isClean).toBe(true);
    expect(scoreCsvDelimiterParse(semiCsv, ",").isClean).toBe(false);

    // 2. RFC 4180 physical-line -> CSV data-row mapping across multi-line quoted cells
    const multiLineCsv = 'id,msg\n1,"lineA\nlineB\nlineC"\n2,single';
    expect(mapCsvPhysicalLineToRowIndex(multiLineCsv, 1, true)).toBe(-1);
    expect(mapCsvPhysicalLineToRowIndex(multiLineCsv, 2, true)).toBe(0);
    expect(mapCsvPhysicalLineToRowIndex(multiLineCsv, 4, true)).toBe(0);
    expect(mapCsvPhysicalLineToRowIndex(multiLineCsv, 5, true)).toBe(1);
    expect(mapCsvPhysicalLineToRowIndex(multiLineCsv, 5, false)).toBe(2);

    // 3. findAllMatchesInText respects range starting past the 2,000-match cap
    const manyFoo = "foo\n".repeat(2100) + "TARGET_foo_END";
    const rangeStart = manyFoo.indexOf("TARGET_foo_END");
    const ranged = findAllMatchesInText(manyFoo, "foo", {}, undefined, {
      from: rangeStart,
      to: manyFoo.length,
    });
    expect(ranged.matches.length).toBe(1);
    expect(ranged.matches[0].start).toBe(rangeStart + "TARGET_".length);

    // 4. buildCenteredSnippet handles matches longer than maxChars cleanly (never skips past matchStart)
    const longMatch = "A".repeat(200);
    const snippet = buildCenteredSnippet(`${"x".repeat(40)}_${longMatch}_suffix`, longMatch, {}, 60);
    expect(snippet.snippet.length).toBe(60);
    expect(snippet.snippet.startsWith("AAAA")).toBe(true);
    expect(snippet.truncatedStart).toBe(true);
    expect(snippet.truncatedEnd).toBe(true);

    // 5. Excel time-only & duration formats never turn into 1899-12-30
    const timeXlsxBytes = zipSync({
      "xl/workbook.xml": strToU8(
        '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Times" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      ),
      "xl/styles.xml": strToU8(
        '<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
          '<numFmts count="1"><numFmt numFmtId="164" formatCode="[h]:mm:ss"/></numFmts>' +
          '<cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="21"/><xf numFmtId="46"/><xf numFmtId="164"/></cellXfs>' +
          "</styleSheet>",
      ),
      "xl/worksheets/sheet1.xml": strToU8(
        '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
          '<row r="1"><c r="A1" t="inlineStr"><is><t>t</t></is></c><c r="B1" t="inlineStr"><is><t>d1</t></is></c><c r="C1" t="inlineStr"><is><t>d2</t></is></c></row>' +
          '<row r="2"><c r="A2" s="1"><v>0.5</v></c><c r="B2" s="2"><v>1.5</v></c><c r="C2" s="3"><v>1.25</v></c></row>' +
          "</sheetData></worksheet>",
      ),
    });
    const parsedTimeBook = parseXlsxBase64(bytesToB64(timeXlsxBytes));
    const timeRow = parsedTimeBook.sheets[0].csv.split("\n")[1];
    expect(timeRow).toBe("12:00:00,36:00:00,30:00:00");
    expect(timeRow).not.toContain("1899");

    // 6. transformTextCase("camel") preserves ISO dates / numeric ranges & converts PascalCase / kebab-case
    expect(transformTextCase("2026-12-13 UserProfile foo-bar 100-200", "camel")).toBe(
      "2026-12-13 userProfile fooBar 100-200",
    );

    // 7. filterRecentFoldersKeepingUnchecked preserves newly added folders not in the pruning snapshot
    expect(
      filterRecentFoldersKeepingUnchecked(
        ["D:\\new_ws", "D:\\kept", "D:\\gone"],
        ["D:\\kept"],
        ["D:\\kept", "D:\\gone"],
      ),
    ).toEqual(["D:\\new_ws", "D:\\kept"]);
  });

  it("hardens Round-6 JSON, Schema, JSONPath, Godot, and Markdown fixes", () => {
    // 1. Object.prototype keys never crash Java codegen or leak native functions in CSV/table/path
    const protoSample = '{"constructor":"init","toString":"label","user_id":1,"userId":2,"true":3}';
    const javaProto = generateJavaFromJson(protoSample, {
      rootClassName: "Sample",
      style: "pojo",
      annotation: "none",
      camelCase: true,
      useBigDecimalForDecimals: false,
    });
    expect(javaProto).toContain("private Integer trueValue");
    expect(javaProto).not.toContain("function Object");
    const getterMatches = javaProto.match(/public Integer getUserId\(/g) ?? [];
    expect(getterMatches.length).toBe(1);

    const protoRows = JSON.parse('[{"a":1,"toString":"ok"},{"a":2}]') as unknown[];
    const csvProto = jsonToCsv(JSON.stringify(protoRows));
    expect(csvProto.csv).not.toContain("[native code]");
    const protoSources = discoverJsonTables(protoRows);
    const tableModel = buildJsonTableModel(protoRows, protoSources[0]);
    const toStrCol = tableModel.columns.find((c) => c.field === "toString");
    expect(toStrCol).toBeDefined();
    expect(computeJsonColumnStats(tableModel.rows, toStrCol!).nonEmpty).toBe(1);
    expect(getJsonValueAtPath({ a: 1 }, ["toString"])).toBeUndefined();

    // 2. Structured JSON diff treats identical numeric representations as equal
    const numDiff = computeStructuredJsonDiff(
      parseJsonLossless('{"id": 9007199254740993123}'),
      parseJsonLossless('{"id": 9007199254740993123}'),
    );
    expect(numDiff.identical).toBe(true);

    // 3. YAML flow BigInt, trailing commas, compact flow objects, root block scalars, "---"/"..." quoting
    const yamlFlowBig = yamlToJson(
      'flow: [9007199254740993123, {"id": 9007199254740993124}]\ntrail: [a, b, ]\ncompact: {\'x\':1, \'y\':2}',
    ) as Record<string, unknown>;
    const yamlFlowJson = stringifyJsonLossless(yamlFlowBig);
    expect(yamlFlowJson).toContain("9007199254740993123");
    expect(yamlFlowJson).toContain("9007199254740993124");
    expect(yamlFlowBig.trail).toEqual(["a", "b"]);
    expect(yamlFlowBig.compact).toEqual({ x: 1, y: 2 });
    expect(yamlToJson("|\n  hello\n  world")).toBe("hello\nworld\n");
    const sepYaml = jsonToYaml({ sep: "---", end: "..." });
    expect(yamlToJson(sepYaml)).toEqual({ sep: "---", end: "..." });

    // 4. es-hits row lacking _source reads & edits directly on row object
    const esDoc = {
      hits: {
        hits: [
          { _id: "1", _source: { name: "A" } },
          { _id: "2", _source: { name: "B" } },
          { _id: "3", name: "C" },
        ],
      },
    };
    const esSources = discoverJsonTables(esDoc);
    const esSource = esSources.find((s) => s.kind === "es-hits")!;
    expect(readJsonTableCellRawValue(esDoc, esSource, 2, "name")).toBe("C");
    const editedEsRes = applyJsonTableCellEdit(esDoc, esSource, 2, "name", "C2");
    const editedEs = editedEsRes.nextRoot as {
      hits: { hits: Array<Record<string, unknown>> };
    };
    expect(editedEs.hits.hits[2].name).toBe("C2");

    // 5. repairDirtyJson does not fuse tokens across /* ... */ comments
    const repairedComment = transformJson('{"a":1/*c*/,"b":2}', "repair");
    expect(JSON.parse(repairedComment)).toEqual({ a: 1, b: 2 });
    expect(() => transformJson("[1/*c*/2]", "repair")).toThrow();

    // 6. JSON Schema lossless 64-bit bounds/const/completions/hover, items: false, JSONC $schema, %20 & array $ref
    const bigSchema = parseJsonLossless(
      '{"type":"object","properties":{"id":{"const":9007199254740993123,"minimum":9007199254740993120},"tuple":{"type":"array","prefixItems":[{"type":"string"}],"items":false},"item":{"$ref":"#/$defs/my%20type"},"first":{"$ref":"#/allOf/0"}},"$defs":{"my type":{"type":"integer"}},"allOf":[{"type":"object","properties":{"ok":{"type":"boolean"}}}]}',
    ) as JsonSchemaObject;
    const bigValid = validateJsonAgainstSchema(
      '{"id":9007199254740993123,"tuple":["a"],"item":5,"first":{"ok":true}}',
      parseJsonLossless('{"id":9007199254740993123,"tuple":["a"],"item":5,"first":{"ok":true}}'),
      bigSchema,
    );
    expect(bigValid).toEqual([]);
    const bigInvalid = validateJsonAgainstSchema(
      '{"id":9007199254740993119,"tuple":["a","extra"],"item":"bad"}',
      parseJsonLossless('{"id":9007199254740993119,"tuple":["a","extra"],"item":"bad"}'),
      bigSchema,
    );
    expect(bigInvalid.some((i) => i.keyword === "const")).toBe(true);
    expect(bigInvalid.some((i) => i.keyword === "minimum")).toBe(true);
    expect(bigInvalid.some((i) => i.keyword === "items")).toBe(true);
    expect(bigInvalid.some((i) => i.pointer === "/item" && i.keyword === "type")).toBe(true);

    const bigComp = getJsonSchemaCompletions('{"id": }', 7, bigSchema);
    expect(bigComp?.items.some((i) => i.insertText === "9007199254740993123")).toBe(true);
    expect(bigComp?.items.some((i) => i.insertText.includes("\uE000"))).toBe(false);
    const bigHover = getJsonSchemaHover('{"id": 9007199254740993123}', 10, bigSchema);
    expect(bigHover?.typeLabel).toBe("const 9007199254740993123");

    expect(extractDeclaredSchemaRef('// "$schema": "./fake.json"\n{"nested":{"$schema":"./inner.json"}}')).toBeNull();
    expect(extractDeclaredSchemaRef('{\n  // comment\n  "$schema": "./real.schema.json",\n  "a": 1,\n}')).toBe(
      "./real.schema.json",
    );
    expect(extractDeclaredSchemaRef('{"nested": {"$schema": "./inner.json"}, "broken": ')).toBeNull();
    expect(resolveSchemaRef({ $ref: "#/$defs/my%20type" }, bigSchema).type).toBe("integer");
    expect(resolveSchemaRef({ $ref: "#/allOf/0" }, bigSchema).type).toBe("object");

    // 7. JSONPath escaped filter quotes, regex slash in char class, invalid slice rejection
    const jpData = [
      { 'a"b': 'say "hi"', "it's": "o'k", path: "api/v1/users" },
      { 'a"b': "no", "it's": "no", path: "bad!path" },
    ];
    expect(evaluateJsonPath(jpData, '$[?(@["a\\"b"] == "say \\"hi\\"")].path').value).toEqual([
      "api/v1/users",
    ]);
    expect(evaluateJsonPath(jpData, "$[?(@['it\\'s'] == 'o\\'k')].path").value).toEqual([
      "api/v1/users",
    ]);
    expect(evaluateJsonPath(jpData, "$[?(@.path =~ /^[a-z0-9/]+$/)].path").value).toEqual([
      "api/v1/users",
    ]);
    expect(evaluateJsonPath([1, 2, 3], "$[::-]").found).toBe(false);

    // 8. Godot dialogue graph follows plural next_ids and recurses into object arrays under branch
    const godotGraph = buildDialogueNodeGraph({
      nodes: {
        start: {
          text: "Begin",
          next_ids: ["n2", "ghost"],
          branch: [{ cond: "flag", next: "n3" }],
        },
        n2: { text: "Two" },
        n3: { text: "Three" },
      },
    });
    expect(godotGraph.orphanNodeIds.has("n2")).toBe(false);
    expect(godotGraph.orphanNodeIds.has("n3")).toBe(false);
    expect(godotGraph.deadLinks.some((d) => d.targetId === "ghost")).toBe(true);

    // 9. Markdown fences (<=3 spaces), heading inline snake_case, frontmatter ... & 0-indent, indented code skipping
    const fState = createFenceState();
    expect(updateFenceState("    ```js", fState)).toBe(false);
    expect(fState.inFence).toBe(false);
    expect(updateFenceState("   ```js", fState)).toBe(true);
    expect(fState.inFence).toBe(true);

    expect(stripMarkdownHeadingInline("`get_user_info` snake_case [docs (v2)](https://a.com/x_(1)) _em_")).toBe(
      "get_user_info snake_case docs (v2) em",
    );

    const fmDots = extractFrontmatter("---\ntitle: Hello\ntags:\n- rust\n- tauri\n...\nBody");
    expect(fmDots?.entries).toEqual([
      { key: "title", value: "Hello" },
      { key: "tags", value: ["rust", "tauri"] },
    ]);

    const taskIndentedDoc = "Intro\n\n    - [ ] CodeTask\n\n- [ ] Parent\n    - [ ] Child";
    const toggled0 = toggleTaskListCheckbox(taskIndentedDoc, 0);
    expect(toggled0).toContain("    - [ ] CodeTask");
    expect(toggled0).toContain("- [x] Parent");
    const toggled1 = toggleTaskListCheckbox(taskIndentedDoc, 1);
    expect(toggled1).toContain("    - [x] Child");

    expect(insertMarkdownLink("", 0, 0, "Link text").value).toBe("[Link text](https://)");

    const indentedTblDoc = "Example:\n\n    | A | B |\n    |---|---|\n    | 1 | 2 |\n\n| X | Y |\n|---|---|\n| 3 | 4 |";
    const fmtTbl = formatAllMarkdownTables(indentedTblDoc);
    expect(fmtTbl.text).toContain("    | A | B |");
    expect(fmtTbl.formattedCount).toBe(1);

    // 10. Markdown links/images (frontmatter skip, escaped alt, badge, parens) & WikiLinks (no [[1]](url), math, .markdown)
    const mdRefsDoc = [
      "---",
      "ref: [fm](fm.md)",
      "---",
      "![alt \\[1\\]](assets/fig_(1).png)",
      "[![Build](assets/badge.svg)](./ci.md)",
      "See [[RFC 9110]](https://httpwg.org) and $[[1, 0]]$ and [[Guide]]",
      "$$",
      "[[Matrix]]",
      "$$",
      "",
      "    [[IndentedCode]]",
    ].join("\n");
    const extractedRefs = extractMarkdownLinksAndImages(mdRefsDoc);
    expect(extractedRefs.some((r) => r.target === "fm.md")).toBe(false);
    expect(extractedRefs.some((r) => r.kind === "image" && r.target === "assets/fig_(1).png")).toBe(true);
    expect(extractedRefs.some((r) => r.kind === "image" && r.target === "assets/badge.svg")).toBe(true);
    expect(extractedRefs.some((r) => r.kind === "link" && r.target === "./ci.md")).toBe(true);
    expect(extractedRefs.some((r) => r.kind === "link" && r.target === "https://httpwg.org")).toBe(true);
    expect(extractedRefs.filter((r) => r.kind === "wikilink").map((r) => r.target)).toEqual(["Guide"]);

    const preWikiDoc = preprocessWikiLinks(mdRefsDoc);
    expect(preWikiDoc).toContain("[[RFC 9110]](https://httpwg.org)");
    expect(preWikiDoc).toContain("$[[1, 0]]$");
    expect(preWikiDoc).toContain("[[Matrix]]");
    expect(preWikiDoc).toContain("    [[IndentedCode]]");
    expect(preWikiDoc).toContain("[Guide](folio-wikilink://Guide)");

    const mdTree: FileNode[] = [
      {
        name: "docs",
        path: "D:\\ws\\docs",
        is_dir: true,
        children: [{ name: "setup.markdown", path: "D:\\ws\\docs\\setup.markdown", is_dir: false, extension: "md" }],
      },
      { name: "dup.md", path: "D:\\ws\\a\\dup.md", is_dir: false, extension: "md" },
      { name: "dup.md", path: "D:\\ws\\b\\dup.md", is_dir: false, extension: "md" },
    ];
    expect(resolveWikiLinkTarget("docs/setup", mdTree)?.path).toBe("D:\\ws\\docs\\setup.markdown");
    expect(resolveWikiLinkTarget("dup", mdTree)?.path).toBe("D:\\ws\\a\\dup.md");

    // 11. Pangu preserves escaped brackets / code in alt URLs and protects defined reference-style link IDs
    const panguR6 = formatPanguSpacing(
      "![示例\\[1\\]](assets/示例1.png) 参考[中文1][文档v2]和[文档v2][]\n\n[文档v2]: https://example.com/doc",
      true,
    ).text;
    expect(panguR6).toContain("(assets/示例1.png)");
    expect(panguR6).toContain("[中文 1][文档v2]");
    expect(panguR6).toContain("[文档v2][]");
  });

  it("hardens Round-6 self-audit pass: ReDoS, CSV quotes, search parity, YAML root indent, Pangu/Markdown math & nested images", () => {
    // 1. JSONPath regex filter has linear O(n) runtime on repeated [...] without ReDoS backtracking
    const t0 = Date.now();
    const redosRes = evaluateJsonPath([{ a: "x" }], `$[?(@.a =~ /${"[a]".repeat(24)}/x)]`);
    expect(Date.now() - t0).toBeLessThan(200);
    expect(redosRes.found).toBe(false);

    // 2. Root YAML block scalar with explicit indent indicator round-trips cleanly with jsonToYaml
    expect(yamlToJson("|2\n  hello\n  world")).toBe("hello\nworld\n");
    expect(yamlToJson(jsonToYaml("  indented\nplain"))).toBe("  indented\nplain");

    // 3. Pangu does not hijack [tag][label](url) as a reference link or corrupt its URL
    expect(formatPanguSpacing("标签[重要][查看文档v2](docs/中文v2.md)", true).text).toBe(
      "标签[重要][查看文档 v2](docs/中文v2.md)",
    );

    // 4. Indented $$ inside 4-space code block never enables inBlockMath; multi-span $$a$$ ... $$b$$ works
    const indentedMathDoc = "Example:\n\n    $$\n    x = 1\n\nSee [[Doc]] and [guide](guide.md)";
    expect(preprocessWikiLinks(indentedMathDoc)).toContain("[Doc](folio-wikilink://Doc)");
    expect(extractMarkdownLinksAndImages(indentedMathDoc).map((r) => r.target)).toEqual([
      "Doc",
      "guide.md",
    ]);
    expect(preprocessWikiLinks("$$a$$ and [[Doc]] and $$b$$")).toBe(
      "$$a$$ and [Doc](folio-wikilink://Doc) and $$b$$",
    );
    expect(extractMarkdownLinksAndImages("$$a$$ [guide](guide.md) $$b$$").map((r) => r.target)).toEqual([
      "guide.md",
    ]);

    // 5. buildJsonTableModel dict branch uses own-property lookup for Object.prototype keys
    const dictProto = { row1: { constructor: 42, title: "a" }, row2: { title: "b" } };
    const [dictSrc] = discoverJsonTables(dictProto);
    const dictModel = buildJsonTableModel(dictProto, dictSrc);
    expect(dictModel.columns.find((c) => c.field === "constructor")?.inferredType).toBe("number");

    // 6. Spaced thematic breaks (- - -, * * *) do not masquerade as list items before 4-space indented code
    expect(preprocessWikiLinks("- - -\n\n    [[NotWiki]]")).toBe("- - -\n\n    [[NotWiki]]");
    expect(extractMarkdownLinksAndImages("* * *\n\n    [fake](missing.md)")).toEqual([]);
    expect(toggleTaskListCheckbox("- - -\n\n    - [ ] code", 0)).toBe("- - -\n\n    - [ ] code");

    // 7. stripMarkdownHeadingInline handles nested emphasis and _snake_case_ cleanly
    expect(stripMarkdownHeadingInline("**bold *italic***")).toBe("bold italic");
    expect(stripMarkdownHeadingInline("*italic **bold***")).toBe("italic bold");
    expect(stripMarkdownHeadingInline("__bold _italic___")).toBe("bold italic");
    expect(stripMarkdownHeadingInline("_foo_bar_")).toBe("foo_bar");

    // 8. extractMarkdownLinksAndImages extracts nested images inside link labels with text or multiple badges
    const badgeWithText = extractMarkdownLinksAndImages("[![logo](logo.png) Home](https://example.com)");
    expect(badgeWithText.map((r) => `${r.kind}:${r.target}`)).toEqual([
      "image:logo.png",
      "link:https://example.com",
    ]);
    const multiBadges = extractMarkdownLinksAndImages(
      "[![a](a.png) and ![b](b.png)](https://example.com)",
    );
    expect(multiBadges.map((r) => `${r.kind}:${r.target}`)).toEqual([
      "image:a.png",
      "image:b.png",
      "link:https://example.com",
    ]);

    // 9. mapCsvPhysicalLineToRowIndex ignores unquoted mid-field quotes (e.g. 24" monitor)
    const inchCsv = 'id,name,price\n1,24" monitor,100\n2,keyboard,50\n3,mouse,25';
    expect(mapCsvPhysicalLineToRowIndex(inchCsv, 3, true, ",")).toBe(1);
    expect(mapCsvPhysicalLineToRowIndex(inchCsv, 4, true, ",")).toBe(2);

    // 10. Find-in-Selection, replaceAllInRange, and replaceSingleOccurrence stay in strict parity
    const parityPlain = findAllMatchesInText("aaa", "aa", {}, 2000, { from: 1, to: 3 });
    const parityPlainRep = replaceAllInRange("aaa", 1, 3, "aa", "B");
    expect(parityPlain.matches.length).toBe(1);
    expect(parityPlainRep.count).toBe(1);
    expect(parityPlainRep.content).toBe("aB");

    // Regex selection starts at rangeFrom=3 so "bar" and "foo" are BOTH matched (with $1 capture parity)
    const parityRegex = findAllMatchesInText("foobar foo", "(\\w+)", { regex: true }, 2000, {
      from: 3,
      to: 10,
    });
    const parityRegexRep = replaceAllInRange("foobar foo", 3, 10, "(\\w+)", "[$1]", {
      regex: true,
    });
    expect(parityRegex.matches.length).toBe(2);
    expect(parityRegexRep.count).toBe(2);
    expect(parityRegexRep.content).toBe("foo[bar] [foo]");
    expect(
      replaceSingleOccurrence("foobar foo", "(\\w+)", parityRegex.matches[0], "[$1]", {
        regex: true,
      }),
    ).toBe("foo[bar] foo");
    // Whole-word selection search STILL respects full-document word boundaries (no partial match on "bar" in "foobar")
    expect(
      findAllMatchesInText("foobar foo", "bar", { wholeWord: true }, 2000, { from: 3, to: 10 })
        .matches,
    ).toEqual([]);

    // 11. transformTextCase("camel") preserves all-caps alphanumeric acronyms and ISO-8601 timestamps
    expect(transformTextCase("B2B P2P H2O W3C I18N K8S 2026-12-13T120000Z UserProfile", "camel")).toBe(
      "B2B P2P H2O W3C I18N K8S 2026-12-13T120000Z userProfile",
    );

    // 12. Excel duration formatting never emits "-00:00:00" for tiny negative serials
    const negZeroDurXlsx = zipSync({
      "xl/workbook.xml": strToU8(
        '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Dur" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      ),
      "xl/styles.xml": strToU8(
        '<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="46"/></cellXfs></styleSheet>',
      ),
      "xl/worksheets/sheet1.xml": strToU8(
        '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
          '<row r="1"><c r="A1" t="inlineStr"><is><t>d</t></is></c></row>' +
          '<row r="2"><c r="A2" s="1"><v>-0.000001</v></c></row>' +
          "</sheetData></worksheet>",
      ),
    });
    expect(parseXlsxBase64(bytesToB64(negZeroDurXlsx)).sheets[0].csv.split("\n")[1]).toBe("00:00:00");

    // 13. Pass-2 confirmation hardening: heading intraword __ / spaced **, root YAML ... markers, escaped \$
    expect(stripMarkdownHeadingInline("foo__bar__baz")).toBe("foo__bar__baz");
    expect(stripMarkdownHeadingInline("_foo__bar_")).toBe("foo__bar");
    expect(stripMarkdownHeadingInline("a ** b ** c")).toBe("a ** b ** c");
    expect(stripMarkdownHeadingInline("a __ b __ c")).toBe("a __ b __ c");
    expect(stripMarkdownHeadingInline("a***b")).toBe("a***b");
    expect(stripMarkdownHeadingInline("___")).toBe("___");
    expect(stripMarkdownHeadingInline("***a* b**")).toBe("a b");
    expect(stripMarkdownHeadingInline("🔥_Title_🔥")).toBe("🔥Title🔥");
    expect(stripMarkdownHeadingInline("🚀__Launch__")).toBe("🚀Launch");
    expect(stripMarkdownHeadingInline("`code`_em_")).toBe("codeem");
    expect(stripMarkdownHeadingInline("a*`code`*b")).toBe("a*code*b");

    expect(yamlToJson("---\n|\nhello\nworld\n...")).toBe("hello\nworld\n");
    expect(yamlToJson("---\n|-\nline1\nline2\n...\n# trailing comment")).toBe("line1\nline2");
    expect(yamlToJson("|\nhello\n...\t# end\nworld")).toBe("hello\n");
    expect(yamlToJson("---\n|\n...")).toBe("");
    expect(yamlToJson("note: |\n  ---\n  ...")).toEqual({ note: "---\n...\n" });

    expect(preprocessWikiLinks("Price is $5 and [[Guide]] costs \\$10")).toBe(
      "Price is $5 and [Guide](folio-wikilink://Guide) costs \\$10",
    );
    expect(
      extractMarkdownLinksAndImages("Price is $5 and [[Guide]] costs \\$10").map((r) => r.target),
    ).toEqual(["Guide"]);
    expect(preprocessWikiLinks("$a\\\\$ and [[Guide]]")).toBe(
      "$a\\\\$ and [Guide](folio-wikilink://Guide)",
    );
  });

  it("hardens Round-7 Scope A & B: missingOnDisk dirty state, __proto__ safety, JSONPath/YAML/Schema/Godot fixes", () => {
    // A: missingOnDisk marks tab dirty even when content === savedContent
    const deletedTab: OpenTab = {
      node: { name: "gone.md", path: "D:\\ws\\gone.md", is_dir: false, extension: "md" },
      content: "keep",
      savedContent: "keep",
      missingOnDisk: true,
      viewMode: "split",
      jsonViewMode: "code",
      csvViewMode: "table",
      csvHasHeader: true,
    };
    expect(isTabDirty(deletedTab)).toBe(true);

    // B1: "__proto__" own-property safety across JSON tools, YAML, query string, reverse schema & CSV->JSON
    const protoJson = '{"b":1,"__proto__":{"polluted":true},"a":2}';
    const sortedProto = transformJson(protoJson, "sortKeys");
    expect(sortedProto).toContain('"__proto__"');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    const setProto = setJsonValueAtPath(JSON.parse('{"x":1}'), ["__proto__"], { safe: 1 }) as Record<
      string,
      unknown
    >;
    expect(Object.prototype.hasOwnProperty.call(setProto, "__proto__")).toBe(true);
    expect(({} as Record<string, unknown>).safe).toBeUndefined();

    const addedProto = addJsonObjectField({}, [], "__proto__", "v").nextRoot as Record<
      string,
      unknown
    >;
    expect(Object.prototype.hasOwnProperty.call(addedProto, "__proto__")).toBe(true);

    const renamedProto = renameJsonKeyAtPath({ old: 1 }, [], "old", "__proto__").nextRoot as Record<
      string,
      unknown
    >;
    expect(Object.prototype.hasOwnProperty.call(renamedProto, "__proto__")).toBe(true);

    const delProto = deleteJsonNodeAtPath(
      Object.defineProperty({ keep: 1 }, "__proto__", {
        value: 2,
        enumerable: true,
        configurable: true,
        writable: true,
      }),
      ["__proto__"],
    ) as Record<string, unknown>;
    expect(Object.prototype.hasOwnProperty.call(delProto, "__proto__")).toBe(false);
    expect(delProto.keep).toBe(1);

    const dupProto = duplicateJsonNodeAtPath(
      Object.defineProperty({ a: 1 }, "__proto__", {
        value: 9,
        enumerable: true,
        configurable: true,
        writable: true,
      }),
      [],
      "a",
    ).nextRoot as Record<string, unknown>;
    expect(Object.prototype.hasOwnProperty.call(dupProto, "__proto__")).toBe(true);

    const yamlProto = yamlToJson("__proto__:\n  admin: true\nname: ok") as Record<string, unknown>;
    expect(Object.prototype.hasOwnProperty.call(yamlProto, "__proto__")).toBe(true);
    expect(({} as Record<string, unknown>).admin).toBeUndefined();

    const qsProto = queryStringToJson("__proto__=yes&a=1");
    expect(Object.prototype.hasOwnProperty.call(qsProto, "__proto__")).toBe(true);

    const revProto = JSON.parse(
      generateJsonSchemaFromSample([
        Object.defineProperty({ ok: 1 }, "__proto__", {
          value: "x",
          enumerable: true,
          configurable: true,
          writable: true,
        }),
      ]),
    );
    expect(revProto.items.properties).toHaveProperty("__proto__");

    // B2: detectJsonDialect does not misclassify broken multiline JSON container as JSONL
    expect(detectJsonDialect("broken.json", '[\n  {"a": 1}\n  {"b": 2}\n]')).toBe("json");
    expect(detectJsonDialect("broken.json", '{\n  "a": 1\n  "b": 2\n}')).toBe("json");
    expect(detectJsonDialect("stream.json", '{"a": 1}\n{"b": 2}')).toBe("jsonl");

    // B3: generateSqlDdlFromJson throws cleanly on 0-column objects
    expect(() => generateSqlDdlFromJson([{}], { tableName: "empty_tbl" })).toThrow();

    // B4-B6: JSONPath scientific filter, $ prefix in isMultiMatchJsonPath, and 150k array without stack overflow
    expect(evaluateJsonPath([{ v: 500 }, { v: 1500 }], "$[?(@.v > 1e3)]").value).toEqual([
      { v: 1500 },
    ]);
    expect(isMultiMatchJsonPath("items[*]")).toBe(false);
    expect(isMultiMatchJsonPath("$[*]")).toBe(true);
    const bigArr = Array.from({ length: 150_000 }, (_, i) => i);
    const bigRes = evaluateJsonPath(bigArr, "$[*]");
    expect(bigRes.found).toBe(true);
    expect(bigRes.matchCount).toBe(150_000);

    // B7-B10: YAML comment with colon, control-char multiline roundtrip, folded scalar blank lines, nested `- - a`
    expect(yamlToJson("- hello # note: keep\n- world")).toEqual(["hello", "world"]);
    expect(yamlToJson(jsonToYaml("a\x01b\nc"))).toBe("a\x01b\nc");
    expect(yamlToJson("text: >\n  para1\n\n  para2\n")).toEqual({ text: "para1\npara2\n" });
    expect(yamlToJson("text: >\n  para1\n\n\n  para2\n")).toEqual({ text: "para1\n\npara2\n" });
    expect(yamlToJson("text: |\n  a\n    \n  b\n")).toEqual({ text: "a\n  \nb\n" });
    expect(yamlToJson("- - a\n  - b\n- - c")).toEqual([["a", "b"], ["c"]]);

    // B11-B16: JSON Schema empty key pointer, cyclic $ref + siblings, oneOf->allOf, exact multipleOf, cursor context, key escaping
    const emptyKeySchema: JsonSchemaObject = {
      type: "object",
      properties: { "": { type: "number" } },
    };
    const emptyKeyDoc = '{"": "bad"}';
    const emptyKeyIssues = validateJsonAgainstSchema(
      emptyKeyDoc,
      JSON.parse(emptyKeyDoc),
      emptyKeySchema,
    );
    expect(emptyKeyIssues[0]?.jsonPath).toBe('$[""]');

    const cyclicSchema: JsonSchemaObject = {
      $defs: {
        node: {
          type: "object",
          properties: {
            name: { $ref: "#/$defs/nameStr", minLength: 5 },
            next: { $ref: "#/$defs/node" },
          },
        },
        nameStr: { type: "string" },
      },
      $ref: "#/$defs/node",
    };
    const cyclicDoc = '{"name": "hi", "next": {"name": "ok"}}';
    const cyclicIssues = validateJsonAgainstSchema(
      cyclicDoc,
      JSON.parse(cyclicDoc),
      cyclicSchema,
    );
    expect(cyclicIssues.length).toBe(2);

    const decimalSchema: JsonSchemaObject = {
      type: "object",
      properties: {
        a: { type: "number", multipleOf: 0.1 },
        b: { type: "number", multipleOf: 0.01 },
      },
    };
    const decOkDoc = '{"a": 0.3, "b": 1.15}';
    const decBadDoc = '{"a": 0.35, "b": 1.155}';
    expect(validateJsonAgainstSchema(decOkDoc, JSON.parse(decOkDoc), decimalSchema)).toEqual([]);
    expect(validateJsonAgainstSchema(decBadDoc, JSON.parse(decBadDoc), decimalSchema).length).toBe(2);

    const compSchema: JsonSchemaObject = {
      oneOf: [
        {
          allOf: [
            { properties: { 'k"quote': { type: "string" } } },
            { properties: { ok: { type: "boolean" } } },
          ],
        },
      ],
    };
    expect(getJsonSchemaCompletions('{"ok": true ', 12, compSchema)).toBeNull();
    expect(getJsonSchemaCompletions('{"ok" ', 6, compSchema)).toBeNull();
    const keyComp = getJsonSchemaCompletions('{"', 2, compSchema);
    const quoteItem = keyComp?.items.find((i) => i.label === 'k"quote');
    expect(quoteItem?.insertText).toBe('k\\"quote');
    expect(loadStoredSchemaBinding("toString")).toBeNull();
    expect(loadStoredSchemaBinding("__proto__")).toBeNull();

    // B17-B18: Godot localization prototype column names & case-insensitive playthrough step
    const protoLoc = buildLocalizationIndex([
      { path: "loc.csv", name: "loc.csv", content: "keys,toString,__proto__,en\nHELLO,ts,pr,Hi" },
    ]);
    expect(protoLoc.entries.get("HELLO")?.translations.toString).toBe("ts");
    expect(protoLoc.entries.get("HELLO")?.translations.en).toBe("Hi");
    const step = extractPlaythroughStep(
      {
        id: "node_1",
        path: "$.nodes.node_1",
        pathSegments: ["nodes", "node_1"],
        value: { Speaker: "Hero", Text: "HELLO", next_node: "node_2" },
      },
      protoLoc,
      "en",
    );
    expect(step.speaker).toBe("Hero");
    expect(step.lines[0]?.text).toBe("Hi");
    expect(step.nextId).toBe("node_2");
  });

  it("hardens Round-7 Scope C: CSV cell offset map, Excel 1904/CJK/URI, Unicode search, Log/Config & CSV Workbench", () => {
    // C2: mapCsvOffsetToCell locates exact (rowIndex, colIndex) across multiline quoted cells
    const multiCsv = 'id,note,tag\n1,"line1\nmatch_here",ok\n2,plain,second_match';
    const firstHit = multiCsv.indexOf("match_here");
    expect(mapCsvOffsetToCell(multiCsv, firstHit, true, ",")).toEqual({ rowIndex: 0, colIndex: 1 });
    const secondHit = multiCsv.indexOf("second_match");
    expect(mapCsvOffsetToCell(multiCsv, secondHit, true, ",")).toEqual({ rowIndex: 1, colIndex: 2 });
    expect(mapCsvOffsetToCell(multiCsv, 3, true, ",")).toEqual({ rowIndex: -1, colIndex: 1 });

    // C4, C5, C17: Excel date1904, 1900 pre-March-1 serials, CJK numFmtId=31, non-temporal Standard/0.0s, URI target, ns0:id, 1-col trailing blank
    const xlsx1904 = zipSync({
      "xl/workbook.xml": strToU8(
        '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:ns0="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookPr date1904="1"/><sheets><sheet name="Mac" sheetId="1" ns0:id="rId1"/></sheets></workbook>',
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet%201.xml"/></Relationships>',
      ),
      "xl/styles.xml": strToU8(
        '<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="Standard"/><numFmt numFmtId="165" formatCode="0.0s"/></numFmts><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="31"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>',
      ),
      "xl/worksheets/sheet 1.xml": strToU8(
        '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
          '<row r="1"><c r="A1" t="inlineStr"><is><t>d</t></is></c><c r="B1" t="inlineStr"><is><t>std</t></is></c><c r="C1" t="inlineStr"><is><t>sec</t></is></c></row>' +
          '<row r="2"><c r="A2" s="1"><v>1</v></c><c r="B2" s="2"><v>42</v></c><c r="C2" s="3"><v>1.5</v></c></row>' +
          "</sheetData></worksheet>",
      ),
    });
    const parsed1904 = parseXlsxBase64(bytesToB64(xlsx1904));
    expect(parsed1904.sheets[0].csv.split(/\r?\n/)[1]).toBe("1904-01-02,42,1.5");

    const xlsx1900Early = zipSync({
      "xl/workbook.xml": strToU8(
        '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Early" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      ),
      "xl/styles.xml": strToU8(
        '<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>',
      ),
      "xl/worksheets/sheet1.xml": strToU8(
        '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
          '<row r="1"><c r="A1" s="1"><v>1</v></c></row>' +
          '<row r="2"><c r="A2" s="1"><v>59</v></c></row>' +
          '<row r="3"><c r="A3" s="1"><v>61</v></c></row>' +
          '<row r="4"><c r="A4" t="inlineStr"><is><t></t></is></c></row>' +
          "</sheetData></worksheet>",
      ),
    });
    const parsedEarly = parseXlsxBase64(bytesToB64(xlsx1900Early));
    const earlyRows = parseCsvTable(parsedEarly.sheets[0].csv, false, "zh-CN").rows;
    expect(earlyRows.map((r) => r.column_0)).toEqual(["1900-01-01", "1900-02-28", "1900-03-01", ""]);

    // C6, C9, C10: Unicode whole-word, whitespace-only search, named capture $<name>, zero-length snippet
    expect(findAllMatchesInText("欢迎中文测试 中文 结束", "中文", { wholeWord: true }).matches.length).toBe(1);
    expect(findAllMatchesInText("a  b  c", "  ").matches.length).toBe(2);
    const namedRep = replaceAllInText("foo=123", "(?<k>\\w+)=(?<v>\\d+)", "$<v>:$<k>", { regex: true });
    expect(namedRep.content).toBe("123:foo");
    const longSnippet = buildCenteredSnippet(`${"x".repeat(160)} TARGET`, "^|TARGET", { regex: true }, 60);
    expect(longSnippet.snippet).toContain("TARGET");

    // C13, C14, C18: structured lowercase log levels, collapsed stack search match, even-backslash unicode, config parsing
    const logs = analyzeLogLines(
      '{"level":"error","msg":"boom"}\nerror_handler initialized ok\nlevel=warn slow',
      { levels: new Set(), query: "", excludeQuery: "", collapseStacks: false },
    );
    expect(logs.items[0].severity).toBe("error");
    expect(logs.items[1].severity).toBe("other");
    expect(logs.items[2].severity).toBe("warn");

    const stackDoc = [
      "2026-01-01 ERROR Crash",
      "    at foo.Bar.topFrame(Bar.java:10)",
      "    at foo.Bar.deepFrame(Bar.java:42)",
    ].join("\n");
    const stackRes = analyzeLogLines(stackDoc, {
      levels: new Set(),
      query: "deepFrame",
      excludeQuery: "",
      contextLines: 2,
      collapseStacks: true,
    });
    const stackGroup = stackRes.items.find((item) => item.kind === "stack-group");
    expect(stackGroup).toBeDefined();
    expect(stackGroup?.isMatch).toBe(true);
    expect(stackGroup?.isContext).toBe(false);

    expect(decodeUnicodeEscapes("\\\\u0041 and \\u0042")).toBe("\\\\u0041 and B");

    const cfg = parseKeyValueConfig(
      '[database] # prod\nurl = "jdbc:mysql://host#1/db" # inline\nplain = a:b',
    );
    expect(cfg[0].name).toBe("database");
    expect(cfg[0].entries[0].key).toBe("url");
    expect(cfg[0].entries[0].rawValue).toBe("jdbc:mysql://host#1/db");
    expect(cfg[0].entries[1].key).toBe("plain");
    expect(cfg[0].entries[1].rawValue).toBe("a:b");

    // C7, C15, C16, C19: placeholder multiset & escapes, fillEmptyOnly no-op, __proto__ JSON export, \\| MD escape, strict GroupBy numeric
    expect(extractPlaceholders("{{literal}} 100%% %s and %s")).toEqual(["%s", "%s"]);
    const locTbl = parseCsvTable("keys,en,zh\nK1,%s to %s,%s", true, "zh-CN");
    const qa = analyzeLocalizationCsv(locTbl, {
      keyColKey: "column_0",
      baseLangKey: "column_1",
      langColKeys: ["column_1", "column_2"],
    });
    expect(qa.placeholderErrorCount).toBe(1);

    const emptyFill = batchReplaceCsvCells(parseCsvTable("a\n\n", true, "zh-CN"), {
      colKey: "__ALL__",
      find: "",
      replace: "",
      fillEmptyOnly: true,
    });
    expect(emptyFill.replacedCount).toBe(0);

    const protoCsv = parseCsvTable("__proto__,val\n__proto__,1", true, "zh-CN");
    expect(exportCsvToJson(protoCsv, protoCsv.rows, { mode: "array" })).toContain('"__proto__"');
    expect(exportCsvToJson(protoCsv, protoCsv.rows, { mode: "dict" })).toContain('"__proto__"');

    const pipeCsv = parseCsvTable("expr\na\\|b", true, "zh-CN");
    expect(exportCsvToMarkdownTable(pipeCsv, pipeCsv.rows)).toContain("a\\\\\\|b");

    const grpTbl = parseCsvTable(
      "cat,val\nA,0x10\nA,-1234567890123456\nA,\"1,2\"\nA,\"1,234.50\"",
      true,
      "zh-CN",
    );
    const grp = computeCsvGroupBy(grpTbl.rows, "column_0", "column_1");
    expect(grp[0].numericCount).toBe(1);
    expect(grp[0].sum).toBe(1234.5);
  });

  it("hardens Round-7 Scope D: strict frontmatter, exact backticks, Pangu, Health Audit, Tasks, Backlinks & Math tables", () => {
    // D1: Leading horizontal rule with prose/tasks is NOT swallowed as YAML frontmatter
    const fakeFm = "---\nNote: body text\n\n- [ ] Hidden task\n---\nAfter";
    expect(extractFrontmatter(fakeFm)).toBeNull();
    expect(findFrontmatterEndLine(fakeFm.split("\n"))).toBe(0);
    expect(toggleTaskListCheckbox(fakeFm, 0)).toContain("- [x] Hidden task");

    const urlRule = "---\nhttps://example.com\n---";
    expect(extractFrontmatter(urlRule)).toBeNull();
    expect(findFrontmatterEndLine(urlRule.split("\n"))).toBe(0);

    const validFm = "---\ntitle: Guide\ntags:\n  - md\ndesc: |\n  line1\n---\n# Body";
    const parsedFm = extractFrontmatter(validFm);
    expect(parsedFm?.entries.map((e) => e.key)).toEqual(["title", "tags", "desc"]);
    expect(findFrontmatterEndLine(validFm.split("\n"))).toBe(7);

    // D2 & D3: Pangu indented code, inline $$...$$, escaped \$, balanced [...] in label, exact-N backticks, blockquote/list fences
    expect(formatPanguSpacing("Intro:\n\n    const 中文1 = 2;\n\n正文v2").text).toBe(
      "Intro:\n\n    const 中文1 = 2;\n\n正文 v2",
    );
    expect(formatPanguSpacing("$$a+b$$中文v2$$c+d$$").text).toBe("$$a+b$$中文 v2$$c+d$$");
    expect(formatPanguSpacing("价格$a\\$中文1$结束v2").text).toBe("价格$a\\$中文1$结束 v2");
    expect(formatPanguSpacing("[项目[v2]文档](./文档v2.md)").text).toBe(
      "[项目[v2]文档](./文档v2.md)",
    );
    expect(formatPanguSpacing("``中文`测试`v2``正文v3").text).toBe("``中文`测试`v2``正文 v3");
    expect(formatPanguSpacing("> ```\n> 中文v1\n> ```\n中文v2").text).toBe(
      "> ```\n> 中文v1\n> ```\n中文 v2",
    );

    // D3: CommonMark §6.1 exact-N backticks
    const spans = findInlineCodeSpans("``foo `bar` baz`` and `ok`");
    expect(spans.map((s) => s.body)).toEqual(["foo `bar` baz", "ok"]);
    expect(stripMarkdownHeadingInline("Use `` [[Target|Alias]] `x` `` now")).toBe(
      "Use [[Target|Alias]] `x` now",
    );
    expect(preprocessWikiLinks("``[[NotLink]] `x` `` and [[Real]]")).toBe(
      "``[[NotLink]] `x` `` and [Real](folio-wikilink://Real)",
    );

    // D4 & D6: Reference-style links/images, inline math masking, // and asset: external URLs, blockquote/list fences
    const healthDoc = [
      "Math $f[x](missing.md)$ should not break.",
      "![logo][brand]",
      "[Read Guide][g]",
      "![cdn](//cdn.example.com/a.png)",
      "![tauri](asset://localhost/b.png)",
      "> ```md",
      "> [fake](nope.md)",
      "> [[Ghost]]",
      "> ```",
      "- item",
      "",
      "    ```md",
      "    [fake2](nope2.md)",
      "    ```",
      "",
      "[brand]: ./assets/logo.png",
      "[g]: ./guide.md",
    ].join("\n");
    const extracted = extractMarkdownLinksAndImages(healthDoc);
    expect(extracted.map((r) => `${r.kind}:${r.target}`)).toEqual([
      "image:./assets/logo.png",
      "link:./guide.md",
      "image://cdn.example.com/a.png",
      "image:asset://localhost/b.png",
    ]);
    const tree: FileNode[] = [
      { name: "index.md", path: "D:\\ws\\index.md", is_dir: false, extension: "md" },
      { name: "guide.md", path: "D:\\ws\\guide.md", is_dir: false, extension: "md" },
    ];
    const report = auditMarkdownDocumentHealth({
      doc: healthDoc,
      docPath: "D:\\ws\\index.md",
      workspaceRoot: "D:\\ws",
      workspaceTree: tree,
      assetsFiles: ["D:\\ws\\assets\\logo.png"],
    });
    expect(report.brokenLinks).toEqual([]);
    expect(report.missingImages).toEqual([]);
    expect(report.orphanAssets).toEqual([]);

    // D5: Task checkbox toggling skips empty `- [ ]`, blockquote fences, list fences, blockquote indented code, HTML comments
    const taskDoc = [
      "- [ ]",
      "<!--",
      "- [ ] hidden in comment",
      "-->",
      "> ```",
      "> - [ ] in quote fence",
      "> ```",
      ">     - [ ] indented code in quote",
      "- [ ] Real task",
    ].join("\n");
    expect(toggleTaskListCheckbox(taskDoc, 0)).toContain("- [x] Real task");
    expect(toggleTaskListCheckbox(taskDoc, 0)).toContain("- [ ] hidden in comment");
    expect(toggleTaskListCheckboxAtLine(taskDoc, 9)).toContain("- [x] Real task");

    // D7 & D10: Plain-text slug matches Markdown heading with code span; tab-indented heading ignored
    const headingDoc = "## Link `[[Target|Alias]]` syntax\n\t# Not a heading\n## Real";
    const headings = extractMarkdownHeadingsCore(headingDoc);
    expect(headings.map((h) => h.text)).toEqual(["Link `[[Target|Alias]]` syntax", "Real"]);
    const plainAlloc = createSlugAllocator(true);
    expect(plainAlloc("Link [[Target|Alias]] syntax")).toBe(headings[0].slug);
    expect(slugifyPlainText("Link [[Target|Alias]] syntax")).toBe(headings[0].slug);

    // D9: findWorkspaceBacklinks aligns with resolveWikiLinkTarget (suffix + same-dir disambiguation)
    const backDocs = [
      { path: "D:\\ws\\a\\index.md", name: "index.md", content: "# A" },
      { path: "D:\\ws\\b\\index.md", name: "index.md", content: "# B" },
      { path: "D:\\ws\\a\\ref.md", name: "ref.md", content: "See [[index]] and [[docs/guide/setup]]" },
      { path: "D:\\ws\\docs\\guide\\setup.md", name: "setup.md", content: "# Setup" },
    ];
    expect(findWorkspaceBacklinks("D:\\ws\\a\\index.md", "D:\\ws", backDocs).map((h) => h.sourcePath)).toEqual([
      "D:\\ws\\a\\ref.md",
    ]);
    expect(findWorkspaceBacklinks("D:\\ws\\b\\index.md", "D:\\ws", backDocs)).toEqual([]);
    expect(
      findWorkspaceBacklinks("D:\\ws\\docs\\guide\\setup.md", "D:\\ws", [
        ...backDocs,
        { path: "D:\\ws\\notes.md", name: "notes.md", content: "See [[guide/setup]]" },
      ]).map((h) => h.sourcePath),
    ).toEqual(["D:\\ws\\a\\ref.md", "D:\\ws\\notes.md"]);

    // D11: indentMarkdownLines & toggleMarkdownLinePrefix never invert selection
    const outdented = indentMarkdownLines("hello\n    world", 5, 6, true, 2);
    expect(outdented.selectionStart).toBeLessThanOrEqual(outdented.selectionEnd);
    const untoggled = toggleMarkdownLinePrefix("> a\n> b", 3, 4, "> ");
    expect(untoggled.selectionStart).toBeLessThanOrEqual(untoggled.selectionEnd);

    // D12: findMarkdownTableAtOffset & formatAllMarkdownTables skip $$ display math blocks
    const mathTableDoc = "$$\n|x|\n---\n$$";
    expect(findMarkdownTableAtOffset(mathTableDoc, 4)).toBeNull();
    expect(formatAllMarkdownTables(mathTableDoc)).toEqual({ text: mathTableDoc, formattedCount: 0 });
  });

  it("hardens Round-7 self-audit pass: surrogate search loops, YAML/Schema edges, Excel/Log/Config/CSV CR, Pangu & CommonMark", () => {
    // Scope C1: Zero-length regex + wholeWord (/u) on UTF-16 surrogate pairs terminates cleanly without infinite loop
    expect(replaceAllInText("😀 hello", "^", "> ", { regex: true, wholeWord: true }).content).toBe(
      "> 😀 hello",
    );
    expect(
      findAllMatchesInText("😀 hello", "^", { regex: true, wholeWord: true }).matches.length,
    ).toBe(1);
    expect(
      findAllMatchesInText("😀 hello", "^", { regex: true, wholeWord: true }, 2000, {
        from: 3,
        to: 8,
      }).matches,
    ).toEqual([]);
    expect(
      replaceAllInRange("😀 hello", 3, 8, "^", "> ", { regex: true, wholeWord: true }).count,
    ).toBe(0);
    expect(
      replaceSingleOccurrence(
        "😀 hello",
        "^|hello",
        { index: 0, line: 1, column: 4, start: 3, end: 8, text: "hello" },
        "hi",
        { regex: true, wholeWord: true },
      ),
    ).toBe("😀 hi");
    expect(
      splitHighlightSegments("😀 hello", "^|hello", { regex: true, wholeWord: true }).some(
        (s) => s.match && s.text === "hello",
      ),
    ).toBe(true);
    expect(
      buildCenteredSnippet(`😀 ${"x".repeat(120)} TARGET`, "^|TARGET", {
        regex: true,
        wholeWord: true,
      }, 60).snippet,
    ).toContain("TARGET");

    // Scope C2 & C3: Log severity excludes lowercase *_error: keys; KV config preserves colon-separated URLs & Base64 with '='
    expect(classifyLogLine("2026-01-01 INFO healthcheck last_error: none").severity).toBe("info");
    expect(classifyLogLine("2026-01-01 DEBUG config ignore_exception: true").severity).toBe("debug");
    expect(classifyLogLine("java.lang.NullPointerException: boom").severity).toBe("error");
    const colonCfg = parseKeyValueConfig(
      "callback.url: https://example.com/auth?foo=1&bar=2\ntoken: dGVzdA==\nns:key = val",
    );
    expect(colonCfg[0].entries[0]).toMatchObject({
      key: "callback.url",
      rawValue: "https://example.com/auth?foo=1&bar=2",
    });
    expect(colonCfg[0].entries[1]).toMatchObject({ key: "token", rawValue: "dGVzdA==" });
    expect(colonCfg[0].entries[2]).toMatchObject({ key: "ns:key", rawValue: "val" });

    // Scope C4: Excel CJK time numFmtId 32/33, time 45/47, and quoted-token spacing mm"分"ss"秒" / mmss.0
    const excelEdge = zipSync({
      "xl/workbook.xml": strToU8(
        '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="T" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      ),
      "xl/styles.xml": strToU8(
        '<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
          '<numFmts count="2"><numFmt numFmtId="164" formatCode="mm&quot;分&quot;ss&quot;秒&quot;"/><numFmt numFmtId="165" formatCode="mmss.0"/></numFmts>' +
          '<cellXfs count="5"><xf numFmtId="0"/><xf numFmtId="32"/><xf numFmtId="45"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>',
      ),
      "xl/worksheets/sheet1.xml": strToU8(
        '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
          '<row r="1"><c r="A1" s="1"><v>0.5</v></c><c r="B1" s="2"><v>45658.5</v></c><c r="C1" s="3"><v>0.5</v></c><c r="D1" s="4"><v>0.25</v></c></row>' +
          "</sheetData></worksheet>",
      ),
    });
    expect(parseXlsxBase64(bytesToB64(excelEdge)).sheets[0].csv).toBe(
      "12:00:00,12:00:00,12:00:00,06:00:00",
    );

    // Scope C5: Standalone CR (\r) CSV line breaks
    const crCsv = "h1,h2\r1,2\r3,4";
    expect(mapCsvOffsetToCell(crCsv, 6, true, ",")).toEqual({ rowIndex: 0, colIndex: 0 });
    expect(mapCsvOffsetToCell(crCsv, 10, true, ",")).toEqual({ rowIndex: 1, colIndex: 0 });
    expect(mapCsvPhysicalLineToRowIndex(crCsv, 2, true, ",")).toBe(0);

    // Scope B1-B3: YAML leading blank lines in folded scalar, empty block scalar blank lines, flow colon plain keys
    expect(yamlToJson("a: >\n\n  foo")).toEqual({ a: "\nfoo\n" });
    expect(yamlToJson("a: >\n\n\n  foo")).toEqual({ a: "\n\nfoo\n" });
    expect(yamlToJson("a: |\n    \nb: 1")).toEqual({ a: "", b: 1 });
    expect(yamlToJson("{foo:bar: 1}")).toEqual({ "foo:bar": 1 });
    expect(yamlToJson("{10:30: meeting}")).toEqual({ "10:30": "meeting" });

    // Scope B4-B7: Schema hover across $ref + sibling overrides, exact BigInt multipleOf extreme shifts, non-pointer #anchor, invalid escape before $schema
    const hoverSchema: JsonSchemaObject = {
      $defs: {
        Port: { title: "TCP Port", type: "integer", enum: [80, 443, 8080], default: 8080 },
      },
      type: "object",
      properties: {
        port: { $ref: "#/$defs/Port", description: "Server port" },
        port2: { $ref: "#/$defs/Port", default: 443 },
      },
    };
    const h1 = getJsonSchemaHover('{"port": 80}', 2, hoverSchema);
    expect(h1?.title).toBe("TCP Port");
    expect(h1?.description).toBe("Server port");
    expect(h1?.typeLabel).toBe("enum (3)");
    expect(h1?.enumValues).toEqual(["80", "443", "8080"]);
    expect(h1?.defaultValue).toBe("8080");
    expect(getJsonSchemaHover('{"port2": 80}', 2, hoverSchema)?.defaultValue).toBe("443");

    expect(
      validateJsonAgainstSchema("1e-201", 1e-201, { type: "number", multipleOf: 1e200 }).length,
    ).toBe(1);
    expect(
      validateJsonAgainstSchema("1e201", 1e201, { type: "number", multipleOf: 1e-200 }),
    ).toEqual([]);
    expect(
      validateJsonAgainstSchema('"hello"', "hello", {
        y: { type: "number" },
        $ref: "#xy",
      } as unknown as JsonSchemaObject),
    ).toEqual([]);
    expect(
      extractDeclaredSchemaRef('{"path": "C:\\Users\\name", "$schema": "./config.schema.json"}'),
    ).toBe("./config.schema.json");

    // Scope D1: Linear-time GFM task regex (no ReDoS)
    const tTask0 = Date.now();
    toggleTaskListCheckboxAtLine(`${">  ".repeat(40)}x`, 1);
    expect(Date.now() - tTask0).toBeLessThan(50);

    // Scope D2: Pangu protects nested inline/ref image paths & WikiLink vs [[tag]](url)
    expect(formatPanguSpacing("[![中文v2](./图标v2.png)][ref]").text).toBe(
      "[![中文 v2](./图标v2.png)][ref]",
    );
    expect(formatPanguSpacing("[前缀 ![中文v2](./图标v2.png)](./页面v2.md)").text).toBe(
      "[前缀 ![中文 v2](./图标v2.png)](./页面v2.md)",
    );
    expect(
      formatPanguSpacing("[![中文v2][图标v2]](https://example.com)\n\n[图标v2]: ./icon.png").text,
    ).toBe("[![中文 v2][图标v2]](https://example.com)\n\n[图标v2]: ./icon.png");
    expect(
      formatPanguSpacing("[![中文v2][]](https://example.com)\n\n[中文v2]: ./icon.png").text,
    ).toBe("[![中文v2][]](https://example.com)\n\n[中文v2]: ./icon.png");
    expect(formatPanguSpacing("[[tag]](./文档v2.md)").text).toBe("[[tag]](./文档v2.md)");

    // Scope D3: CRLF frontmatter & code span inside [[...]] never leak sentinel
    expect(preprocessWikiLinks("---\r\ntitle: [[MyNote]]\r\n---\r\nSee [[Real]]\r\n")).toBe(
      "---\r\ntitle: [[MyNote]]\r\n---\r\nSee [Real](folio-wikilink://Real)\r\n",
    );
    expect(preprocessWikiLinks("See [[`API`]] and [[foo `bar`]]")).toBe(
      "See [[`API`]] and [[foo `bar`]]",
    );

    // Scope D4: Anchored ref-def doesn't swallow prose; nested images/HTML <img> in ref/unresolved links preserved
    expect(
      extractMarkdownLinksAndImages(
        "[Note]: Please read [Guide](guide.md) and ![Img](./a.png)\n\nSee [Note] above.",
      ).map((r) => `${r.kind}:${r.target}`),
    ).toEqual(["link:guide.md", "image:./a.png"]);
    expect(
      extractMarkdownLinksAndImages("[![Logo](./logo.png)][home]\n\n[home]: ./README.md").map(
        (r) => `${r.kind}:${r.target}`,
      ),
    ).toEqual(["image:./logo.png", "link:./README.md"]);
    expect(
      extractMarkdownLinksAndImages("[![Logo](./logo.png)][undef]").map(
        (r) => `${r.kind}:${r.target}`,
      ),
    ).toEqual(["image:./logo.png"]);
    expect(
      extractMarkdownLinksAndImages(
        '[<img src="./logo.png" alt="Logo">](https://example.com)\nSee [<img src="./a.png">] here',
      ).map((r) => `${r.kind}:${r.target}`),
    ).toEqual(["image:./logo.png", "link:https://example.com", "image:./a.png"]);

    // Scope D5: Deterministic canonical backlinks tie-breaking even when caller excludes targetPath
    expect(
      findWorkspaceBacklinks("D:\\ws\\a\\index.md", "D:\\ws", [
        { path: "D:\\ws\\b\\index.md", name: "index.md", content: "# B" },
        { path: "D:\\ws\\c\\note.md", name: "note.md", content: "See [[index]]" },
      ]).map((h) => h.sourcePath),
    ).toEqual(["D:\\ws\\c\\note.md"]);

    // Scope D6: List-indented fences preserve list continuation, ignore 2-space body & 8-space nested backticks
    const listFenceCont =
      "- item 1\n    ```js\n    code()\n    ```\n    [link](a.md)\n    - [ ] nested task";
    expect(extractMarkdownLinksAndImages(listFenceCont).map((r) => r.target)).toEqual(["a.md"]);
    expect(toggleTaskListCheckbox(listFenceCont, 0)).toContain("- [x] nested task");
    expect(formatPanguSpacing("- item 1\n    ```js\n    code()\n    ```\n    中文123").text).toContain(
      "    中文 123",
    );
    expect(
      extractMarkdownHeadingsCore("- item 1\n    ```js\n  # not a heading\n    ```"),
    ).toEqual([]);
    const nestedFenceInList =
      "- item 1\n    ```md\n    example:\n        ```\n  # fake heading\n  [fake](a.md)\n  ```\n# Real Heading";
    expect(extractMarkdownHeadingsCore(nestedFenceInList).map((h) => h.text)).toEqual([
      "Real Heading",
    ]);
    expect(extractMarkdownLinksAndImages(nestedFenceInList)).toEqual([]);

    // Scope D7: Block scalar indented `##`, valid `##` comment, and empty quoted `title: ""` consistency
    const blockHeadingFm = "---\ntitle: Doc\ndescription: |\n  ## Subheading\n---\n# Body";
    expect(findFrontmatterEndLine(blockHeadingFm.split("\n"))).toBe(5);
    expect(extractFrontmatter(blockHeadingFm)?.entries.length).toBe(2);
    expect(findFrontmatterEndLine(["---", "## Metadata", "title: Hello", "---"])).toBe(4);
    expect(findFrontmatterEndLine('---\ntitle: ""\n---\n# Hi'.split("\n"))).toBe(0);
    expect(extractFrontmatter('---\ntitle: ""\n---\n# Hi')).toBeNull();

    // Scope D8: Task HTML comments (inline code `<!--`, `<!-->`, mid-line comment, trailing-space `- [ ] `, multiline continuation)
    expect(toggleTaskListCheckbox("Use `<!--` syntax\n\n- [ ] Task 1", 0)).toContain("- [x] Task 1");
    expect(toggleTaskListCheckbox("- [ ] Task 1 <!-- todo:\nmore -->\n- [ ] Task 2", 0)).toContain(
      "- [x] Task 1",
    );
    expect(toggleTaskListCheckbox("<!-->\n- [ ] Task 1", 0)).toContain("- [x] Task 1");
    expect(toggleTaskListCheckbox("- [ ] \n- [ ] Real", 0)).toBe("- [ ] \n- [x] Real");
    expect(toggleTaskListCheckboxAtLine("- [ ]\n  continuation\n- [ ] second", 1)).toBe(
      "- [x]\n  continuation\n- [ ] second",
    );

    // Scope D9: Pipe-less table with inline $$...$$ & list-indented code fence containing pipe table
    const mathCellTable = "Formula | Description\n--- | ---\n$$x^2$$ | Square\n$$y^2$$ | Square of y";
    expect(findMarkdownTableAtOffset(mathCellTable, 0)?.table.rows.length).toBe(2);
    const fencedTableInList = "- item\n    ```md\n  | A | B |\n  | --- | --- |\n  | 1 | 2 |\n    ```";
    expect(formatAllMarkdownTables(fencedTableInList).formattedCount).toBe(0);

    // Pass-2 confirmation fixes: ordered list marker width, mid-line <!-- precedence, canonical suffix WikiLink sort
    expect(
      formatPanguSpacing('1. item\n\n  Para\n\n    const x = "中文123";').text,
    ).toBe('1. item\n\n  Para\n\n    const x = "中文123";');
    expect(
      toggleTaskListCheckbox("1. item\n\n  Para\n\n    - [ ] CodeTask\n\n- [ ] RealTask", 0),
    ).toBe("1. item\n\n  Para\n\n    - [ ] CodeTask\n\n- [x] RealTask");
    expect(
      extractMarkdownHeadingsCore("100. item\n     ```js\n     code\n   ## Real Heading").map(
        (h) => h.text,
      ),
    ).toEqual(["Real Heading"]);
    expect(toggleTaskListCheckbox("Note: <!--\n\n- [ ] Task 1", 0)).toBe(
      "Note: <!--\n\n- [x] Task 1",
    );
    expect(toggleTaskListCheckbox("Hello <!-- comment\n- [ ] Task 2\n-->", 0)).toBe(
      "Hello <!-- comment\n- [x] Task 2\n-->",
    );
    const suffixTree: FileNode[] = [
      { name: "setup.md", path: "D:\\ws\\z\\guide\\setup.md", is_dir: false, extension: "md" },
      { name: "setup.md", path: "D:\\ws\\a\\guide\\setup.md", is_dir: false, extension: "md" },
    ];
    expect(resolveWikiLinkTarget("guide/setup", suffixTree, "D:\\ws\\index.md")?.path).toBe(
      "D:\\ws\\a\\guide\\setup.md",
    );
  });

  it("hardens Round-8 fixes: tree kind filtering, strict RFC 4180 Rainbow CSV, and Godot BBCode [hr]/[tab]", () => {
    // 1. filterFileTreeByKinds filters files by selected kinds while preserving directories and reference equality when all kinds active
    const fullTree: FileNode[] = [
      {
        name: "docs",
        path: "D:\\ws\\docs",
        is_dir: true,
        children: [
          { name: "guide.md", path: "D:\\ws\\docs\\guide.md", is_dir: false, extension: "md" },
          { name: "data.csv", path: "D:\\ws\\docs\\data.csv", is_dir: false, extension: "csv" },
        ],
      },
      { name: "config.json", path: "D:\\ws\\config.json", is_dir: false, extension: "json" },
      { name: "app.log", path: "D:\\ws\\app.log", is_dir: false, extension: "text" },
    ];
    expect(filterFileTreeByKinds(fullTree, new Set(["md", "json", "csv", "text"]))).toBe(fullTree);
    const mdOnly = filterFileTreeByKinds(fullTree, new Set(["md"]));
    expect(mdOnly.map((n) => n.name)).toEqual(["docs"]);
    expect(mdOnly[0].children?.map((n) => n.name)).toEqual(["guide.md"]);
    // Full tree keeps MarkdownHealth audit accurate even when sidebar displays only a subset
    const healthOnFull = auditMarkdownDocumentHealth({
      doc: "[Data](./data.csv) [Config](../config.json)",
      docPath: "D:\\ws\\docs\\guide.md",
      workspaceRoot: "D:\\ws",
      workspaceTree: fullTree,
      assetsFiles: [],
    });
    expect(healthOnFull.brokenLinks).toEqual([]);

    // 2. Rainbow CSV follows strict RFC 4180 (matching PapaParse / csv.ts): space before quote does NOT enter quoted mode
    const spacedQuote = scanCsvLineWithState('a, "hello, world", c', ",", {
      inQuotes: false,
      colIndex: 0,
    });
    expect(spacedQuote.endState.inQuotes).toBe(false);
    expect(spacedQuote.spans.map((s) => s.colIndex)).toEqual([0, 1, 2, 3]);

    const unclosedAfterSpace = scanCsvLineWithState('a, "unclosed note', ",", {
      inQuotes: false,
      colIndex: 0,
    });
    expect(unclosedAfterSpace.endState.inQuotes).toBe(false);
    const cursorCol = getCsvCursorColumnInfoFromLines(
      "k1,k2,k3,k4",
      'a, "hello, world", c',
      19,
      ",",
    );
    expect(cursorCol).toEqual({ colIndex: 3, header: "k4" });

    // 3. Godot BBCode parses self-closing [hr] and [tab] into dedicated nodes instead of leaking raw tags
    const bb = parseGodotBbcode("Left[tab]Right[hr width=50%]Bottom");
    expect(bb.hasBbcode).toBe(true);
    expect(bb.errors).toEqual([]);
    expect(bb.nodes).toEqual([
      { type: "text", text: "Left" },
      { type: "tab" },
      { type: "text", text: "Right" },
      { type: "hr" },
      { type: "text", text: "Bottom" },
    ]);
    expect(validateGodotBbcodeTags("Left[tab]Right[hr]Bottom")).toBeNull();
    expect(validateGodotBbcodeTags("Broken[/hr]")).toBe("[/hr]");
  });

  it("hardens Round-9 fixes: multi-CSV Godot primary key guard, JSON table addRow, smartUnescapeJson, numeric Schema hover, and demoWorkspace", () => {
    // 1. Multi-CSV Godot localization index & writeback never leak or wipe differing primary key headers
    const multiIndex = buildLocalizationIndex([
      { path: "D:\\ws\\ui.csv", name: "ui.csv", content: "keys,en,zh_CN\nUI_OK,OK,确定" },
      { path: "D:\\ws\\dlg.csv", name: "dlg.csv", content: "code,en,zh_CN\nDLG_01,Hello,你好" },
      { path: "D:\\ws\\upper.csv", name: "upper.csv", content: "KEYS,en,ja\nBTN_01,Go,進む" },
    ]);
    expect(multiIndex.keyColumn).toBe("keys");
    expect(multiIndex.langColumns).toEqual(["en", "zh_CN", "ja"]);
    expect(multiIndex.langColumns).not.toContain("code");
    expect(multiIndex.langColumns).not.toContain("KEYS");
    // Even if a caller passes the file's primary key header in `updates`, writeback must never overwrite row[keyIdx]
    const writeRes = updateCsvLocalizationCell("code,en,zh_CN\nDLG_01,Hello,你好", {
      keyColumn: "keys",
      code: "DLG_01",
      updates: { code: "", en: "Hello", zh_CN: "你好！" },
    });
    expect(writeRes.content).toContain("DLG_01,Hello,你好！");

    // 2. addJsonTableRow ignores trailing non-object metadata in dict & trailing non-objects in arrays
    const dictWithMeta = {
      node_1: { speaker: "A", hp: 10 },
      node_2: { speaker: "B", hp: 20 },
      node_3: { speaker: "C", hp: 30 },
      version: 1,
    };
    const dictSource = discoverJsonTables(dictWithMeta).find((s) => s.kind === "dict");
    expect(dictSource).toBeTruthy();
    const afterDictAdd = addJsonTableRow(dictWithMeta, dictSource!) as Record<string, unknown>;
    expect(afterDictAdd).toHaveProperty("node_4");
    expect(afterDictAdd).not.toHaveProperty("version_copy");
    expect(discoverJsonTables(afterDictAdd).some((s) => s.kind === "dict")).toBe(true);

    const arrWithNull = [{ id: 1, name: "a" }, { id: 2, name: "b" }, null];
    const arrSource = discoverJsonTables(arrWithNull).find((s) => s.kind === "array");
    expect(arrSource).toBeTruthy();
    const afterArrAdd = addJsonTableRow(arrWithNull, arrSource!) as unknown[];
    expect(afterArrAdd.length).toBe(4);
    expect(afterArrAdd[3]).toEqual({ id: 3, name: "" });
    expect(discoverJsonTables(afterArrAdd).some((s) => s.kind === "array")).toBe(true);

    // 3. smartUnescapeJson throws on truncated/invalid escaped text instead of re-wrapping as a string literal
    expect(() => smartUnescapeJson('{\\"a\\": 1')).toThrow();
    expect(() => smartUnescapeJson('{\\"a\\": 1,}')).toThrow();
    const diagTruncated = diagnoseJsonSyntax('{\\"a\\": 1');
    expect(diagTruncated).not.toBeNull();
    expect(diagTruncated?.repairHint).not.toBe("unescape");
    // Valid raw unquoted escaped JSON still unescapes cleanly
    const validRaw = smartUnescapeJson('{\\"a\\": 1}');
    expect(validRaw.layers).toBe(1);
    expect(JSON.parse(validRaw.result)).toEqual({ a: 1 });

    // 4. getJsonSchemaHover preserves leading-zero, required numeric, and 64-bit numeric object keys
    const numericKeySchema: JsonSchemaObject = {
      type: "object",
      required: ["200"],
      properties: {
        "01": { type: "string", description: "Chapter One" },
        "200": { type: "object", description: "OK Response" },
        "7351982345678901234": { type: "boolean", description: "Snowflake Flag" },
      },
    };
    const numericKeyJson = '{"01": "Intro", "200": {}, "7351982345678901234": true}';
    const hover01 = getJsonSchemaHover(numericKeyJson, numericKeyJson.indexOf('"01"') + 2, numericKeySchema);
    expect(hover01?.description).toBe("Chapter One");
    const hover200 = getJsonSchemaHover(numericKeyJson, numericKeyJson.indexOf('"200"') + 2, numericKeySchema);
    expect(hover200?.description).toBe("OK Response");
    expect(hover200?.required).toBe(true);
    const hoverSnow = getJsonSchemaHover(
      numericKeyJson,
      numericKeyJson.indexOf("7351982345678901234") + 4,
      numericKeySchema,
    );
    expect(hoverSnow?.description).toBe("Snowflake Flag");

    // 5. demoWorkspace supports extended formats (.log/.tsv/.jsonl), rejects duplicate collisions, and matches paths case/slash-insensitively
    const logPath = `${DEMO_WORKSPACE_ROOT}\\round9_app.log`;
    demoCreateEntry(logPath, false);
    demoWriteFile(logPath.replaceAll("\\", "/").toUpperCase(), "ERROR disk full\n");
    expect(demoReadFile(logPath)).toBe("ERROR disk full\n");
    expect(
      demoScanWorkspace(["md", "json", "csv", "text"]).some((n) => n.name === "round9_app.log"),
    ).toBe(true);
    expect(
      demoSearchWorkspace(["md", "json", "csv", "text"], "disk full").some(
        (m) => m.path === logPath,
      ),
    ).toBe(true);
    expect(() => demoCreateEntry(`${DEMO_WORKSPACE_ROOT}\\ROUND9_APP.LOG`, false)).toThrow();
    expect(() => demoRenameEntry(logPath, "readme.md")).toThrow();
    demoDeleteEntry(logPath);
  });

  it("hardens Round-10 fixes: .env allowlist, strict CSV thousands numbers, list inline fences, nested tasks, and list heading slugs", () => {
    // 1. .env.* allowlist rejects executables/binaries and respects known document extensions first
    expect(supportedFileKind("D:\\ws\\.env")).toBe("text");
    expect(supportedFileKind("D:\\ws\\.env.local")).toBe("text");
    expect(supportedFileKind("D:\\ws\\.env.development.local")).toBe("text");
    expect(supportedFileKind("D:\\ws\\.env.json")).toBe("json");
    expect(supportedFileKind("D:\\ws\\.env.md")).toBe("md");
    expect(supportedFileKind("D:\\ws\\.env.csv")).toBe("csv");
    expect(supportedFileKind("D:\\ws\\.env.xlsx")).toBe("csv");
    expect(supportedFileKind("D:\\ws\\.env.bat")).toBeUndefined();
    expect(supportedFileKind("D:\\ws\\.env.exe")).toBeUndefined();
    expect(supportedFileKind("D:\\ws\\.env.ps1")).toBeUndefined();
    expect(isEnvFileName(".env.bat")).toBe(false);
    expect(joinEntryPath("D:\\ws", ".env.bat", "text")).toBe("D:\\ws\\.env.bat.txt");

    // 2. CSV column stats & numeric column detection enforce strict thousands-grouped commas
    const commaTbl = parseCsvTable(
      'id,tags,revenue\n1,"1,2","1,200.50"\n2,"3,4","2,500"\n3,"10,20,30","3,000"',
      true,
      "zh-CN",
    );
    const tagStats = computeCsvColumnStats(commaTbl.rows, "column_1", "tags");
    expect(tagStats.numericCount).toBe(0);
    expect(isMostlyNumericColumn(commaTbl.rows, "column_1")).toBe(false);
    const revStats = computeCsvColumnStats(commaTbl.rows, "column_2", "revenue");
    expect(revStats.numericCount).toBe(3);
    expect(revStats.sum).toBe(6700.5);
    expect(isMostlyNumericColumn(commaTbl.rows, "column_2")).toBe(true);

    // 3. List-item inline opening fence (`- ```js`) protects WikiLinks & headings without inverting fence state
    const listInlineFenceDoc = [
      "- ```js",
      "  # Fake Heading",
      "  const x = [[NotALink]];",
      "  ```",
      "  See [[RealLink]]",
    ].join("\n");
    expect(extractMarkdownHeadingsCore(listInlineFenceDoc)).toEqual([]);
    const rewritten = preprocessWikiLinks(listInlineFenceDoc);
    expect(rewritten).toContain("const x = [[NotALink]];");
    expect(rewritten).toContain("[RealLink](folio-wikilink://RealLink)");
    expect(extractMarkdownLinksAndImages(listInlineFenceDoc).map((r) => r.target)).toEqual([
      "RealLink",
    ]);

    // 4. Nested same-line GFM task items toggle reliably while non-task `- > [ ]` stays ignored
    const nestedTasks = [
      "- - [ ] nested bullet",
      "1. - [ ] ordered nested",
      "- > - [ ] quote inside list",
      "- > [ ] not a task",
    ].join("\n");
    expect(toggleTaskListCheckboxAtLine(nestedTasks, 1)).toContain("- - [x] nested bullet");
    expect(toggleTaskListCheckboxAtLine(nestedTasks, 2)).toContain("1. - [x] ordered nested");
    expect(toggleTaskListCheckboxAtLine(nestedTasks, 3)).toContain("- > - [x] quote inside list");
    expect(toggleTaskListCheckboxAtLine(nestedTasks, 4)).toBe(nestedTasks);
    expect(toggleTaskListCheckbox(nestedTasks, 2)).toContain("- > - [x] quote inside list");
    expect(toggleTaskListCheckbox(nestedTasks, 3)).toBe(nestedTasks);

    // 5. 2-space indented heading nested inside a list item does not steal the top-level heading slug
    const dupListHeadingDoc = "- item\n  # Setup\n\n# Setup";
    const extracted = extractMarkdownHeadingsCore(dupListHeadingDoc);
    expect(extracted).toEqual([{ level: 1, text: "Setup", slug: "setup", line: 4 }]);
  });

  it("hardens Round-11 fixes: Java reserved types, JSONL Schema lines, dirty JSON, CSV clone, paths, and Markdown/Pangu edge cases", () => {
    // Item 1: Java POJO generator disambiguates reserved type/annotation names (`Data`, `List`, `String`)
    const javaCode = generateJavaFromJson(
      JSON.stringify({
        data: { lists: [{ id: 1 }], string: { code: "A" } },
      }),
      {
        rootClassName: "Data",
        style: "lombok",
        annotation: "jackson",
        camelCase: true,
        useBigDecimalForDecimals: true,
      },
    );
    expect(javaCode).toContain("public class DataDto");
    expect(javaCode).not.toContain("public static class Data ");
    expect(javaCode).not.toContain("public static class List ");
    expect(javaCode).not.toContain("public static class String ");
    expect(javaCode).toContain("public static class DataDto2");
    expect(javaCode).toContain("public static class ListDto");
    expect(javaCode).toContain("private List<ListDto> lists;");
    expect(javaCode).toContain("public static class StringDto");
    expect(javaCode).toContain("@Data");

    // Item 5: JSONL Schema validation locates violations on their exact record line (not line 1)
    const jsonlRaw = '{"id": 1}\n{"id": "bad"}\n{"id": 3}';
    const jsonlSchema: JsonSchemaObject = {
      type: "array",
      items: {
        type: "object",
        properties: { id: { type: "integer" } },
        required: ["id"],
      },
    };
    const jsonlDiags = validateJsonAgainstSchema(
      jsonlRaw,
      [{ id: 1 }, { id: "bad" }, { id: 3 }],
      jsonlSchema,
      { isJsonl: true },
    );
    expect(jsonlDiags.length).toBe(1);
    expect(jsonlDiags[0].line).toBe(2);
    expect(jsonlDiags[0].pointer).toBe("/1/id");
    expect(jsonlRaw.slice(jsonlDiags[0].from, jsonlDiags[0].to)).toBe('"bad"');

    // Item 14: repairDirtyJson rejects unterminated single-quoted strings and block comments
    expect(() => repairDirtyJson("{'a': 'unterminated")).toThrow();
    expect(() => repairDirtyJson('{"a": 1 /* unterminated comment')).toThrow();
    expect(diagnoseJsonSyntax("{'a': 'unterminated")?.repairHint).toBeUndefined();
    expect(diagnoseJsonSyntax('{"a": 1 /* unterminated')?.repairHint).toBeUndefined();

    // Item 15: isValidJson agrees with JsonEditor on content-detected JSONL without .jsonl extension
    expect(isValidJson('{"a": 1}\n{"a": 2}\n')).toBe(true);
    expect(isValidJson('{"a": 1}\n{bad}\n')).toBe(false);
    expect(isValidJson('{\n"a": 1\n')).toBe(false);

    // Item 12: joinEntryPath appends extension for bare extension-only filenames (`.md`, `.json`, `.csv`, `.txt`)
    expect(joinEntryPath("D:\\ws", ".md", "md")).toBe("D:\\ws\\.md.md");
    expect(joinEntryPath("D:\\ws", ".json", "json")).toBe("D:\\ws\\.json.json");
    expect(joinEntryPath("D:\\ws", ".csv", "csv")).toBe("D:\\ws\\.csv.csv");
    expect(joinEntryPath("D:\\ws", ".txt", "text")).toBe("D:\\ws\\.txt.txt");
    expect(joinEntryPath("D:\\ws", ".env", "text")).toBe("D:\\ws\\.env");
    expect(joinEntryPath("D:\\ws", "notes.md", "md")).toBe("D:\\ws\\notes.md");

    // Item 17: cloneCsvRowAt avoids ID collisions on >100-row sequential & step-10 tables
    const bigCsv = ["id,name", ...Array.from({ length: 150 }, (_, i) => `${i + 1},Row ${i + 1}`)].join("\n");
    const clonedBig = cloneCsvRowAt(parseCsvTable(bigCsv, true, "zh-CN"), 0);
    expect(clonedBig.rows[1].column_0).toBe("151");
    const step10Csv = [
      "code,text",
      ...Array.from({ length: 120 }, (_, i) => `DLG_${String((i + 1) * 10).padStart(3, "0")},Line ${i}`),
    ].join("\n");
    const clonedStep10 = cloneCsvRowAt(parseCsvTable(step10Csv, true, "zh-CN"), 0);
    expect(clonedStep10.rows[1].column_0).toBe("DLG_1210");

    // Item 6: Dedented ``` after unclosed list-nested fence starts a new top-level fence
    const dedentFenceDoc = [
      "- item",
      "  ```js",
      "  code()",
      "```js",
      "# Inside New Root Fence",
      "```",
      "# Real Heading",
    ].join("\n");
    expect(extractMarkdownHeadingsCore(dedentFenceDoc).map((h) => h.text)).toEqual(["Real Heading"]);

    // Item 7 & Item 18: List-prefixed fence propagates list state; deep nested list & `- > ```js` & blockquote inside list
    const listFenceFollowup = [
      "- ```js",
      "  a()",
      "  ```",
      "    ```js",
      "    # Still Inside List Fence",
      "    ```",
      "# Top Heading",
    ].join("\n");
    expect(extractMarkdownHeadingsCore(listFenceFollowup).map((h) => h.text)).toEqual([
      "Top Heading",
    ]);

    const deepNestedListFence = [
      "- l1",
      "  - l2",
      "    - l3",
      "      - ```js",
      "        # Deep Hidden",
      "        ```",
      "# After Deep",
    ].join("\n");
    expect(extractMarkdownHeadingsCore(deepNestedListFence).map((h) => h.text)).toEqual([
      "After Deep",
    ]);

    const listQuoteFence = [
      "- item",
      "  > quote inside list",
      "  ```js",
      "  # Hidden After List Quote",
      "  ```",
      "- > ```js",
      "  > # Hidden In List Quote Fence",
      "  > ```",
      "# Visible Heading",
    ].join("\n");
    expect(extractMarkdownHeadingsCore(listQuoteFence).map((h) => h.text)).toEqual([
      "Visible Heading",
    ]);

    // Item 8: Pangu preserves defined shortcut reference links/images while still spacing prose brackets
    const shortcutRefDoc = [
      "请参考 [文档v2] 与 ![图标v2] 以及 [看![图标v2]](https://example.com) 和 [第1章]。",
      "",
      "[文档v2]: https://example.com/v2",
      "[图标v2]: https://example.com/icon.png",
    ].join("\n");
    const panguShortcut = formatPanguSpacing(shortcutRefDoc);
    expect(panguShortcut.text).toContain("[文档v2]");
    expect(panguShortcut.text).toContain("![图标v2]");
    expect(panguShortcut.text).toContain("[看![图标v2]](https://example.com)");
    expect(panguShortcut.text).toContain("[第 1 章]");

    // Item 9: Unified CommonMark fence detection across isLineIndexInsideFence, continueMarkdownListOnEnter, and TOC
    const fmFenceDoc = ["---", "note: |", "  ```js", "---", "- item"].join("\n");
    expect(isLineIndexInsideFence(fmFenceDoc.split("\n"), 4)).toBe(false);
    expect(continueMarkdownListOnEnter(fmFenceDoc, fmFenceDoc.length, fmFenceDoc.length)?.value).toBe(
      `${fmFenceDoc}\n- `,
    );
    const listNestedEnter = "- parent\n  ```js\n  - code item";
    expect(isLineIndexInsideFence(listNestedEnter.split("\n"), 2)).toBe(true);
    expect(
      continueMarkdownListOnEnter(listNestedEnter, listNestedEnter.length, listNestedEnter.length),
    ).toBeNull();
    const dedentAfterListFence = "- parent\n  ```js\n  code\n- sibling";
    expect(isLineIndexInsideFence(dedentAfterListFence.split("\n"), 3)).toBe(false);

    const tocGuardDoc = [
      "# Title",
      "",
      "    [[TOC]]",
      "",
      "- item",
      "  ```md",
      "  [[TOC]]",
      "  ```",
      "",
      "<!--",
      "[[TOC]]",
      "-->",
      "",
      "[[TOC]]",
      "",
      "## Section A",
    ].join("\n");
    const tocOut = insertOrUpdateMarkdownToc(tocGuardDoc);
    expect(tocOut.text).toContain("    [[TOC]]");
    expect(tocOut.text).toContain("  [[TOC]]");
    expect(tocOut.text).toContain("<!--\n[[TOC]]\n-->");
    expect(tocOut.text).toContain("<!-- FOLIO-TOC-START -->\n- [Section A](#section-a)");

    // Item 10: HTML comment blocks skipped across headings, WikiLinks, links/images, tables, and Pangu
    const htmlCommentDoc = [
      "<!--",
      "# Fake Comment Heading",
      "See [[FakeWiki]] and [fake](a.md) and ![img](b.png)",
      "| A | B |",
      "| --- | --- |",
      "| 1 | 2 |",
      "中文123保持原样",
      "-->",
      "# Real Comment Heading",
      "See [[RealWiki]] and 中文456",
    ].join("\n");
    expect(extractMarkdownHeadingsCore(htmlCommentDoc).map((h) => h.text)).toEqual([
      "Real Comment Heading",
    ]);
    expect(preprocessWikiLinks(htmlCommentDoc)).toContain("[[FakeWiki]]");
    expect(preprocessWikiLinks(htmlCommentDoc)).toContain("[RealWiki](folio-wikilink://RealWiki)");
    expect(extractMarkdownLinksAndImages(htmlCommentDoc).map((r) => r.target)).toEqual(["RealWiki"]);
    expect(formatAllMarkdownTables(htmlCommentDoc).formattedCount).toBe(0);
    const panguHtml = formatPanguSpacing(htmlCommentDoc);
    expect(panguHtml.text).toContain("中文123保持原样");
    expect(panguHtml.text).toContain("中文 456");

    // Item 19: createSlugAllocator avoids duplicate slugs when explicit numbered headings collide
    const allocA = createSlugAllocator();
    expect([allocA("Setup"), allocA("Setup"), allocA("Setup 1")]).toEqual([
      "setup",
      "setup-1",
      "setup-1-1",
    ]);
    const allocB = createSlugAllocator();
    expect([allocB("Setup 1"), allocB("Setup"), allocB("Setup")]).toEqual([
      "setup-1",
      "setup",
      "setup-2",
    ]);

    // Item 20: matchGfmTaskLine enforces blockquote indent, 5-space list code indent, and 1-9 digit ordered markers
    const taskEdgeDoc = [
      ">     - [ ] code in quote",
      "- >     - [ ] code in list quote",
      "-     [ ] code in list",
      "-\t\t[ ] tab code in list",
      "1234567890. [ ] ten digits not a list",
      "",
      "123456789. [ ] nine digits valid",
      ">    - [ ] quote 3 spaces valid",
      "-    [ ] list 4 spaces valid",
    ].join("\n");
    expect(toggleTaskListCheckbox(taskEdgeDoc, 0)).toContain("123456789. [x] nine digits valid");
    expect(toggleTaskListCheckbox(taskEdgeDoc, 0)).toContain(">     - [ ] code in quote");
    expect(toggleTaskListCheckbox(taskEdgeDoc, 1)).toContain(">    - [x] quote 3 spaces valid");
    expect(toggleTaskListCheckbox(taskEdgeDoc, 2)).toContain("-    [x] list 4 spaces valid");

    // Item 21: Shift+Down selection ending at col 0 of next line (`...\n`) only mutates selected lines
    const multiLine = "line1\nline2\nline3";
    const indOnce = indentMarkdownLines(multiLine, 0, 6, false, 2);
    expect(indOnce.value).toBe("  line1\nline2\nline3");
    expect(indOnce.selectionEnd).toBe(8);
    const indTwice = indentMarkdownLines(indOnce.value, indOnce.selectionStart, indOnce.selectionEnd, false, 2);
    expect(indTwice.value).toBe("    line1\nline2\nline3");
    const outdented = indentMarkdownLines(indOnce.value, indOnce.selectionStart, indOnce.selectionEnd, true, 2);
    expect(outdented.value).toBe("line1\nline2\nline3");
    expect(outdented.selectionEnd).toBe(6);

    const prefixed = toggleMarkdownLinePrefix(multiLine, 0, 6, "> ");
    expect(prefixed.value).toBe("> line1\nline2\nline3");
    expect(prefixed.selectionEnd).toBe(8);
    const unprefixed = toggleMarkdownLinePrefix(prefixed.value, prefixed.selectionStart, prefixed.selectionEnd, "> ");
    expect(unprefixed.value).toBe("line1\nline2\nline3");
    expect(unprefixed.selectionEnd).toBe(6);
  });

  it("verifies Round-12 fixes #2, #5, #9-#19: selection search, POSIX/file:// paths, JSONL Schema, Godot graph, Java/GDScript/SQL codegen, JSONPath, CRLF & JSONC", () => {
    // #2: Selection-bounded regex search & replace starts at rangeFrom so line-boundary/subword spans aren't swallowed
    const selLines = "prefix line1\nline2\n";
    const selMatches = findAllMatchesInText(selLines, ".+", { regex: true }, 2000, {
      from: 7,
      to: selLines.length,
    });
    expect(selMatches.matches.map((m) => selLines.slice(m.start, m.end))).toEqual(["line1", "line2"]);
    const selReplaced = replaceAllInRange(selLines, 7, selLines.length, ".+", "[$&]", { regex: true });
    expect(selReplaced.count).toBe(2);
    expect(selReplaced.content).toBe("prefix [line1]\n[line2]\n");
    const singleSel = replaceSingleOccurrence(
      "foobar",
      "(\\w+)",
      { index: 0, start: 3, end: 6, line: 1, column: 4, text: "bar" },
      "[$1]",
      { regex: true },
    );
    expect(singleSel).toBe("foo[bar]");

    // #5: POSIX root "/" asset resolution and file:// traversal normalization
    expect(resolveWorkspaceAssetPath("/", "/doc.md", "./img.png")).toBe("/img.png");
    expect(resolveWorkspaceAssetPath("/", "/docs/doc.md", "/img.png")).toBe("/img.png");
    expect(
      resolveWorkspaceAssetPath("D:\\ws", "D:\\ws\\docs\\a.md", "file:///D:/ws/docs/../../outside.png"),
    ).toBeNull();
    expect(
      resolveWorkspaceAssetPath("D:\\ws", "D:\\ws\\docs\\a.md", "file:///D:/ws/docs/../img.png"),
    ).toBe("D:\\ws\\img.png");

    // #9: JSON Schema Hover & Completions work on multi-line JSONL documents against root array schema
    const jsonlDoc = '{"level":"info","code":200}\n{"level":"warn","';
    const jsonlSchema: JsonSchemaObject = {
      type: "array",
      items: {
        type: "object",
        properties: {
          level: { type: "string", description: "Log severity", enum: ["info", "warn", "error"] },
          code: { type: "integer", description: "HTTP status code" },
        },
      },
    };
    const hoverLine2 = getJsonSchemaHover(
      '{"level":"info","code":200}\n{"level":"warn","code":500}',
      jsonlDoc.indexOf('"warn"'),
      jsonlSchema,
      { isJsonl: true },
    );
    expect(hoverLine2?.description).toBe("Log severity");
    const jsonlKeyComp = getJsonSchemaCompletions(jsonlDoc, jsonlDoc.length, jsonlSchema, {
      isJsonl: true,
    });
    expect(jsonlKeyComp?.items.some((item) => item.label === "code")).toBe(true);

    // #15: JSON Schema completions suppressed inside // and /* */ JSONC comments
    const objSchema: JsonSchemaObject = {
      type: "object",
      properties: { host: { type: "string" } },
    };
    const lineCommentJsonc = '{\n  // "ho';
    expect(getJsonSchemaCompletions(lineCommentJsonc, lineCommentJsonc.length, objSchema)).toBeNull();
    const blockCommentJsonc = '{\n  /* "ho';
    expect(getJsonSchemaCompletions(blockCommentJsonc, blockCommentJsonc.length, objSchema)).toBeNull();

    // #16: Draft-07 tuple additionalItems: false and schema-valued additionalItems
    const tupleSchemaClosed: JsonSchemaObject = {
      type: "array",
      items: [{ type: "string" }, { type: "number" }],
      additionalItems: false,
    };
    const closedIssues = validateJsonAgainstSchema(
      '["a", 1, "extra"]',
      ["a", 1, "extra"],
      tupleSchemaClosed,
    );
    expect(closedIssues).toHaveLength(1);
    expect(closedIssues[0].jsonPath).toBe("$[2]");
    expect(resolveSchemaAtPath(tupleSchemaClosed, [2])).toEqual([]);

    const tupleSchemaTyped: JsonSchemaObject = {
      type: "array",
      items: [{ type: "string" }],
      additionalItems: { type: "boolean" },
    };
    expect(validateJsonAgainstSchema('["a", true, false]', ["a", true, false], tupleSchemaTyped)).toEqual([]);
    expect(validateJsonAgainstSchema('["a", 123]', ["a", 123], tupleSchemaTyped)).toHaveLength(1);
    expect(resolveSchemaAtPath(tupleSchemaTyped, [1])[0]?.type).toBe("boolean");

    // #10: Godot dialogue graph prioritizes sibling nodes and skips choice sub-items as dialogue nodes
    const dialogueData = {
      start_node: "1",
      nodes: [
        {
          id: 1,
          text_code: "DLG_1",
          choices: [
            { id: 1, text_code: "OPT_A", next_id: 2 },
            { id: 2, text_code: "OPT_B", next_id: "END" },
          ],
        },
        { id: 2, text_code: "DLG_2", next_id: "END" },
      ],
    };
    const graph = buildDialogueNodeGraph(dialogueData);
    expect(graph.nodesById.get("1")?.path).toBe("$.nodes[0]");
    expect(graph.nodesById.get("2")?.path).toBe("$.nodes[1]");
    expect(Array.from(graph.orphanNodeIds)).toEqual([]);

    // #11: Java record avoids Object method component collisions; pojo avoids getClass() collision
    const javaRecord = generateJavaFromJson(
      JSON.stringify({ wait: 1, notify: "x", to_string: "s", hash_code: 2, clone: true }),
      {
        rootClassName: "Event",
        style: "record",
        annotation: "none",
        camelCase: true,
        useBigDecimalForDecimals: false,
      },
    );
    expect(javaRecord).toContain("Integer waitValue");
    expect(javaRecord).toContain("String notifyValue");
    expect(javaRecord).toContain("String toStringValue");
    expect(javaRecord).toContain("Integer hashCodeValue");
    expect(javaRecord).toContain("Boolean cloneValue");

    const javaPojoClass = generateJavaFromJson(JSON.stringify({ Class: "warrior" }), {
      rootClassName: "Hero",
      style: "pojo",
      annotation: "none",
      camelCase: false,
      useBigDecimalForDecimals: false,
    });
    expect(javaPojoClass).not.toMatch(/\bgetClass\s*\(/);
    expect(javaPojoClass).toContain("ClassValue");

    // #12: GDScript disambiguates built-in class names and keeps nullable primitive arrays untyped
    const gdCode = generateGdscriptFromJson(
      { dictionary: { k: "v" }, array: { sz: 1 }, scores: [1, null, 2] },
      { className: "Dictionary" },
    );
    expect(gdCode).toContain("class_name DictionaryData");
    expect(gdCode).toContain("class ArrayData:");
    expect(gdCode).toContain("var scores: Array = []");
    expect(gdCode).not.toContain("Array[int]");

    // #13: JSONPath parenthesized boolean filter predicates
    const jpData = {
      items: [
        { price: 50, stock: 3 },
        { price: 5, stock: 3 },
      ],
    };
    const jpRes = evaluateJsonPath(jpData, "$.items[?(@.price > 10) && (@.stock > 0)]");
    expect(jpRes.found).toBe(true);
    expect(jpRes.value).toEqual([{ price: 50, stock: 3 }]);

    // #14: JSON & JSONL serialization preserve original CRLF and trailing newline
    const crlfJson = '{\r\n  "a": 1\r\n}\r\n';
    expect(formatJsonWithDetectedIndent(crlfJson, { a: 2 })).toBe('{\r\n  "a": 2\r\n}\r\n');
    const crlfJsonl = '{"a":1}\r\n{"a":2}\r\n';
    expect(serializeJsonFlexible(crlfJsonl, [{ a: 1 }, { a: 3 }], "jsonl")).toBe(
      '{"a":1}\r\n{"a":3}\r\n',
    );

    // #17: Lone/empty commas rejected in JSONC validation and repairDirtyJson
    expect(isValidJson("{,}", "tsconfig.json")).toBe(false);
    expect(isValidJson("[,]", "settings.jsonc")).toBe(false);
    expect(isValidJson("[1,,]", "settings.jsonc")).toBe(false);
    expect(() => repairDirtyJson("{,}")).toThrow();
    expect(() => repairDirtyJson("[,]")).toThrow();

    // #18: SQL DDL excludes JSON/TEXT primary keys and keeps leading-zero / >64-bit strings as VARCHAR
    const sqlDdl = generateSqlDdlFromJson(
      [
        {
          id: { nested: 1 },
          zip_code: "00123",
          huge_id: "999999999999999999999999",
          real_pk: 1001,
        },
      ],
      { tableName: "records", dialect: "mysql" },
    );
    expect(sqlDdl).not.toContain("PRIMARY KEY (`id`)");
    expect(sqlDdl).toMatch(/`zip_code`\s+VARCHAR/i);
    expect(sqlDdl).toMatch(/`huge_id`\s+VARCHAR/i);

    // #19: appendJsonArrayItem smart-increments non-numeric string IDs so duplicates are never emitted
    const appended = appendJsonArrayItem([{ id: "intro", text: "Hi" }], []);
    const arr = appended.nextRoot as Array<{ id: string; text: string }>;
    expect(arr).toHaveLength(2);
    expect(arr[1].id).not.toBe("intro");
    expect(arr[1].id).toMatch(/^intro/);
  });

  it("verifies Round-12 fixes #22, #23, #25, #26, #28: Excel/CSV edge cases, time formats, XML quotes, dict keys & SQL batchSize", () => {
    // #22 & #25: Excel CJK single-s time format, '>' inside quoted XML attributes, and sheet name with '>'
    const xlsxFiles: Record<string, Uint8Array> = {
      "xl/workbook.xml": strToU8(
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sales &gt; 100" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
      ),
      "xl/styles.xml": strToU8(
        `<styleSheet><numFmts>` +
          `<numFmt numFmtId="164" formatCode='m"分"s"秒"'/>` +
          `<numFmt numFmtId="165" formatCode="[>0]yyyy-mm-dd;0"/>` +
          `</numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>`,
      ),
      "xl/worksheets/sheet1.xml": strToU8(
        `<worksheet><sheetData><row r="1">` +
          `<c r="A1" s="1"><v>${(5 * 60 + 30) / 86400}</v></c>` +
          `<c r="B1" s="2"><v>45292</v></c>` +
          `<c r="XFD1" s="1"/>` +
          `</row></sheetData></worksheet>`,
      ),
    };
    const wb = parseXlsxBase64(bytesToB64(zipSync(xlsxFiles)));
    expect(wb.sheets[0].name).toBe("Sales > 100");
    const cells = wb.sheets[0].csv.trim().split(",");
    expect(cells).toHaveLength(2);
    expect(cells[0]).toBe("00:05:30");
    expect(cells[1]).toBe("2024-01-01");

    // #23: exportCsvToJson dict mode disambiguates duplicate keys and empty-key collisions
    const dupTable = parseCsvTable(
      "key,val\nfruit,apple\nfruit,banana\nrow_2,existing\n,blank",
      true,
      "zh-CN",
    );
    const dictJson = JSON.parse(
      exportCsvToJson(dupTable, dupTable.rows, { mode: "dict", keyCol: dupTable.keys[0] }),
    ) as Record<string, { val: string }>;
    expect(Object.keys(dictJson)).toEqual(["fruit", "fruit_2", "row_2", "row_4"]);
    expect(dictJson.fruit.val).toBe("apple");
    expect(dictJson.fruit_2.val).toBe("banana");

    // #26: cloneCsvRowAt avoids colliding with whitespace-padded keys like " 1002 "
    const paddedTable = parseCsvTable("id,label\n1001,A\n 1002 ,B", true, "zh-CN");
    const cloned = cloneCsvRowAt(paddedTable, 0);
    expect(cloned.rows[1].column_0.trim()).toBe("1003");

    // #28: exportCsvToSqlInsert guards NaN / fractional / non-positive batchSize
    const simpleTable = parseCsvTable("id,name\n1,A\n2,B\n3,C", true, "zh-CN");
    const nanSql = exportCsvToSqlInsert(simpleTable, simpleTable.rows, {
      tableName: "users",
      batchSize: Number.NaN,
    });
    expect(nanSql).toContain("INSERT INTO `users`");
    expect(nanSql).toContain("(3, 'C')");
    const fracSql = exportCsvToSqlInsert(simpleTable, simpleTable.rows, {
      tableName: "users",
      batchSize: 1.5,
    });
    expect(fracSql.match(/INSERT INTO `users`/g)?.length).toBe(3);
  });

  it("verifies Round-12 fixes #29-#39: CommonMark comments/fences/lists, ref links, tables, heading/export slugs, multiline tasks & frontmatter", () => {
    // #29/#30/#31: HTML comments reset IndentedCodeState & inList, work inside blockquotes/nested lists/inline
    const commentResetA = [
      "Paragraph",
      "<!-- block comment -->",
      "    # Indented Code After Comment",
      "    [[FakeWikiA]]",
    ].join("\n");
    expect(extractMarkdownHeadingsCore(commentResetA)).toEqual([]);
    expect(preprocessWikiLinks(commentResetA)).toContain("    [[FakeWikiA]]");

    const commentResetB = [
      "- list item",
      "<!-- ends list -->",
      "    # Indented Code After List Comment",
    ].join("\n");
    expect(extractMarkdownHeadingsCore(commentResetB)).toEqual([]);

    const quoteCommentDoc = [
      "> <!--",
      "> # Hidden Quote Comment Heading",
      "> 中文123",
      "> -->",
      "Normal <!-- 中文456 --> 文本789",
    ].join("\n");
    expect(extractMarkdownHeadingsCore(quoteCommentDoc)).toEqual([]);
    const panguInlineComment = formatPanguSpacing(quoteCommentDoc);
    expect(panguInlineComment.text).toContain("> 中文123");
    expect(panguInlineComment.text).toContain("<!-- 中文456 -->");
    expect(panguInlineComment.text).toContain("文本 789");

    // #31: 6-space indented code inside a 2-space list item (including literal ```js)
    const listIndentedCode = [
      "- item",
      "",
      "      ```js",
      "      # Not A Fence Or Heading",
      "      中文123",
      "",
      "# Real Heading After List Code",
    ].join("\n");
    expect(extractMarkdownHeadingsCore(listIndentedCode).map((h) => h.text)).toEqual([
      "Real Heading After List Code",
    ]);
    expect(formatPanguSpacing(listIndentedCode).text).toContain("      中文123");

    // #32: Nested blockquote/list fence wrappers, dedent, tab stops, and $$ math containing ```
    const mixedWrapperFence = [
      "- > - ```js",
      "  >   # Hidden Inside List Quote List Fence",
      "  >   ```",
      "> - ```js",
      ">   # Hidden Inside Quote List Fence",
      "> 中文456 [after](after.md)",
      "- l1",
      "  - l2",
      "    > ```js",
      "    > # Hidden Inside Nested List Quote Fence",
      "    > ```",
      "$$",
      "```",
      "$$",
      "# Visible After Math",
    ].join("\n");
    expect(extractMarkdownHeadingsCore(mixedWrapperFence).map((h) => h.text)).toEqual([
      "Visible After Math",
    ]);
    // Verify `> - ```js` dedent exits the list fence on the `> ` line immediately below it
    const quoteListDedentLines = ["> - ```js", ">   中文123 [in](in.md)", "> 中文456 [out](out.md)"];
    expect(isLineIndexInsideFence(quoteListDedentLines, 1)).toBe(true);
    expect(isLineIndexInsideFence(quoteListDedentLines, 2)).toBe(false);
    expect(extractMarkdownLinksAndImages(quoteListDedentLines.join("\n")).map((r) => r.target)).toEqual([
      "out.md",
    ]);
    expect(formatPanguSpacing(quoteListDedentLines.join("\n")).text).toBe(
      "> - ```js\n>   中文123 [in](in.md)\n> 中文 456 [out](out.md)",
    );
    const mathLines = ["$$", "```", "$$", "# After"];
    expect(isLineIndexInsideFence(mathLines, 3)).toBe(false);

    // #33: Shortcut refs followed by ':', multiline ref defs, blockquote/list ref defs, escaped brackets, code spans, linked shortcut images
    const refEdgeDoc = [
      "参考 [指南v2]: 第一章 与 ![图\\[v1\\]] 与 [`API`] 与 [![徽标v2]](https://example.com)",
      "",
      "[指南v2]:",
      "  ./docs/指南v2.md",
      "> [图\\[v1\\]]: ./assets/架构图v1.png",
      "- [徽标v2]: ./assets/徽标v2.png",
      "[`API`]: https://example.com/api",
    ].join("\n");
    const panguRef = formatPanguSpacing(refEdgeDoc);
    expect(panguRef.text).toContain("[指南v2]:");
    expect(panguRef.text).toContain("![图\\[v1\\]]");
    expect(panguRef.text).toContain("[`API`]");
    expect(panguRef.text).toContain("[![徽标v2]](https://example.com)");
    expect(panguRef.text).toContain("  ./docs/指南v2.md");
    const extractedRefs = extractMarkdownLinksAndImages(refEdgeDoc);
    expect(extractedRefs.map((r) => `${r.kind}:${r.target}`)).toEqual(
      expect.arrayContaining([
        "link:./docs/指南v2.md",
        "image:./assets/架构图v1.png",
        "link:https://example.com/api",
        "image:./assets/徽标v2.png",
        "link:https://example.com",
      ]),
    );

    // #34 & #36: formatAllMarkdownTables preserves list indent; parseMarkdownTableLines rejects column-count mismatch
    const indentedTable = ["- list item", "", "   | A | B |", "   |---|---|", "   | 1 | 2 |"].join(
      "\n",
    );
    const fmtIndented = formatAllMarkdownTables(indentedTable);
    expect(fmtIndented.formattedCount).toBe(1);
    expect(fmtIndented.text).toContain("   | A");
    expect(parseMarkdownTableLines(["| A | B |", "| --- |", "| 1 | 2 |"])).toBeNull();

    // #35: Heading extraction (Setext + image alt + ref link), slug reservation, and standalone HTML export TOC hygiene
    const headingDoc = [
      "Setext Title",
      "============",
      "",
      "## ![Logo](logo.png) Guide",
      "",
      "## See [API Docs][api]",
      "",
      "[api]: https://example.com/api",
    ].join("\n");
    expect(extractMarkdownHeadingsCore(headingDoc).map((h) => [h.level, h.slug])).toEqual([
      [1, "setext-title"],
      [2, "logo-guide"],
      [2, "see-api-docs"],
    ]);
    expect(stripMarkdownHeadingInline("![Logo](logo.png) Guide")).toBe("Logo Guide");
    expect(stripMarkdownHeadingInline("See [API Docs][api]")).toBe("See API Docs");
    const allocRes = createSlugAllocator();
    allocRes.reserve("footnote-label");
    expect(allocRes("footnote-label")).toBe("footnote-label-1");

    const exportedHtml = buildStandaloneHtmlDocument(
      "Test",
      '<h1><img src="x.png" alt="Logo"/> Guide</h1>' +
        '<h2>Formula <span class="katex"><span class="katex-mathml"><math><mi>x</mi></math></span><span class="katex-html">x</span></span></h2>' +
        '<h2 id="footnote-label" class="sr-only">Footnotes</h2>' +
        "<h2>footnote-label</h2>",
    );
    expect(exportedHtml).toContain('href="#logo-guide">Logo Guide</a>');
    expect(exportedHtml).toContain('href="#formula-x">Formula x</a>');
    expect(exportedHtml).not.toContain(">Formula xx<");
    expect(exportedHtml).not.toContain(">Footnotes</a>");
    expect(exportedHtml).toContain('id="footnote-label-1"');

    // #37: Multiline GFM task list item counts and toggles accurately
    const multilineTask = "- [ ]\n  next line\n- [ ] second";
    expect(toggleTaskListCheckbox(multilineTask, 0)).toBe("- [x]\n  next line\n- [ ] second");
    expect(toggleTaskListCheckbox(multilineTask, 1)).toBe("- [ ]\n  next line\n- [x] second");

    // #38: continueMarkdownListOnEnter rejects thematic breaks, continues ordered tasks, preserves CRLF
    expect(continueMarkdownListOnEnter("- - -", 5, 5)).toBeNull();
    expect(continueMarkdownListOnEnter("* * *", 5, 5)).toBeNull();
    expect(continueMarkdownListOnEnter("1. [ ] buy milk", 15, 15)?.value).toBe(
      "1. [ ] buy milk\n2. [ ] ",
    );
    expect(continueMarkdownListOnEnter("- first\r\n- second", 17, 17)?.value).toBe(
      "- first\r\n- second\r\n- ",
    );

    // #39: extractFrontmatter respects quoted commas inside YAML flow arrays
    const fm = extractFrontmatter('---\ntags: ["a, b", \'c, d\', plain]\n---\nBody');
    expect(fm?.entries[0]).toEqual({ key: "tags", value: ["a, b", "c, d", "plain"] });
  });

  it("verifies Round-13 Batch 1: selection search right boundary, path traversal/UNC/verbatim, release script & core utils", async () => {
    // P1 #1: Selection regex clamps right edge (`rangeTo`) cleanly without overshooting & stays in parity on empty selection
    expect(
      findAllMatchesInText("foobar", "\\w+", { regex: true }, 2000, { from: 0, to: 3 }).matches.map(
        (m) => m.text,
      ),
    ).toEqual(["foo"]);
    expect(replaceAllInRange("foobar", 0, 3, "\\w+", "[$&]", { regex: true })).toEqual({
      content: "[foo]bar",
      count: 1,
    });
    // Right whole-word boundary check still rejects partial word "foo" inside "foobar" when wholeWord=true
    expect(
      findAllMatchesInText("foobar", "foo", { wholeWord: true }, 2000, { from: 0, to: 3 }).matches,
    ).toEqual([]);
    // Empty selection `{from:0, to:0}` returns 0 matches AND 0 replacements for `^`
    expect(
      findAllMatchesInText("abc", "^", { regex: true }, 2000, { from: 0, to: 0 }).matches,
    ).toEqual([]);
    expect(replaceAllInRange("abc", 0, 0, "^", "> ", { regex: true }).count).toBe(0);
    // P2 #8: `regex: true` + `wholeWord: true` falls back cleanly on non-`/u` escapes like `foo\-bar`
    const hyphenRes = findAllMatchesInText("say foo-bar now", "foo\\-bar", {
      regex: true,
      wholeWord: true,
    });
    expect(hyphenRes.error).toBeUndefined();
    expect(hyphenRes.matches.map((m) => m.text)).toEqual(["foo-bar"]);

    // P1 #2, #3 & P2 #4: `resolveWorkspaceLink`, `resolveWorkspaceAssetPath`, `isPathInsideWorkspace`, `parentDir`, `rewriteMovedPath`
    const resolvedEscapedFileUri = resolveWorkspaceLink(
      "D:/ws/docs/a.md",
      "file:///D:/ws/docs/../../outside.md",
      "D:/ws",
    );
    expect(resolvedEscapedFileUri).toBe("D:\\outside.md");
    expect(isPathInsideWorkspace("D:/ws", resolvedEscapedFileUri!)).toBe(false);
    const resolvedUncLink = resolveWorkspaceLink("D:/ws/docs/a.md", "//evil/share/secret.md", "D:/ws");
    expect(resolvedUncLink).toBe("\\\\evil\\share\\secret.md");
    expect(isPathInsideWorkspace("D:/ws", resolvedUncLink!)).toBe(false);
    expect(resolveWorkspaceLink("/ws/a.md", "/other/b.md")).toBe("/other/b.md");
    expect(
      resolveWorkspaceAssetPath("D:/ws", "D:/ws/doc.md", "//evil/share/img.png"),
    ).toBeNull();
    expect(
      resolveWorkspaceAssetPath("D:/ws", "D:/ws/doc.md", "file://localhost/D:/ws/assets/a.png"),
    ).toBe("D:/ws/assets/a.png");
    expect(
      resolveWorkspaceAssetPath("D:/ws", "D:/ws/doc.md", "file://Folio-Playground/../../etc/passwd"),
    ).toBeNull();
    expect(isPathInsideWorkspace("//", "/etc/passwd")).toBe(false);
    expect(isPathInsideWorkspace("/", "//evil/share/a.md")).toBe(false);
    expect(parentDir("//server/share")).toBe("//server/share");
    expect(relativePosixPath("\\\\?\\unc\\server\\share\\index.md", "\\\\?\\UNC\\server\\share\\docs\\a.md")).toBe(
      "./docs/a.md",
    );
    // Turkish dotted İ length-expanding lowercase must not slice off a character in rewriteMovedPath
    expect(rewriteMovedPath("D:/ws/İdir/sub/file.md", "D:/ws/İdir", "D:/ws/renamed", true)).toBe(
      "D:/ws/renamed/sub/file.md",
    );

    // P1 #7: `extract-release-notes.mjs` CommonMark fence handling, BOM stripping, Keep-a-Changelog headings
    const bomChangelog = [
      "\uFEFF# Changelog",
      "",
      "## [0.14.0](https://github.com/silen2/folio/compare/v0.13.6...v0.14.0) (2026-12-15)",
      "",
      "### 新增功能",
      "- 行首内联代码 ```js``` 不应误开围栏",
      "```md",
      "## v0.13.6 (2026-12-10)",
      "```trailing-not-a-close",
      "```",
      "",
      "## v0.13.6 (2026-12-10)",
      "- 旧版本记录不应泄露",
    ].join("\n");
    const extractedNotes = extractFromChangelogText(bomChangelog, "0.14.0");
    expect(extractedNotes).toContain("行首内联代码");
    expect(extractedNotes).not.toContain("旧版本记录不应泄露");

    // P2 #2: `sampleSandbox` & `demoWorkspace` implicit dir rename, case dedup, path validation, whitespace search
    initSandboxWorkspace("zh-CN");
    sandboxWriteFile(`${SANDBOX_WORKSPACE_ROOT}/sub/nested.md`, "# hi");
    expect(() => sandboxRenameEntry(`${SANDBOX_WORKSPACE_ROOT}/sub`, "sub2")).not.toThrow();
    expect(sandboxReadFile(`${SANDBOX_WORKSPACE_ROOT}/sub2/nested.md`)).toBe("# hi");
    expect(() => sandboxCreateEntry(`${SANDBOX_WORKSPACE_ROOT}/../escape.md`, false)).toThrow();
    expect(sandboxSearchWorkspace(["md"], "   ")).toEqual([]);
    const treeNames = sandboxScanWorkspace(["md"]).map((n) => n.name.toLowerCase());
    expect(new Set(treeNames).size).toBe(treeNames.length);
    expect(demoSearchWorkspace(["md"], "   ")).toEqual([]);
    expect(() => demoCreateEntry(`${DEMO_WORKSPACE_ROOT}/bad/`, false)).toThrow();

    // P2 #3: `localHistory` deterministic same-ms ordering via monotonic sequence
    const histPath = "D:/ws/round13-same-ms.md";
    await clearLocalSnapshots(histPath);
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(1700000000000);
    try {
      await recordLocalSnapshot(histPath, "v1", "save");
      await recordLocalSnapshot(histPath, "v2", "save");
      await recordLocalSnapshot(histPath, "v3", "save");
      const snaps = await listLocalSnapshots(histPath);
      expect(snaps.slice(0, 3).map((s) => s.content)).toEqual(["v3", "v2", "v1"]);
    } finally {
      nowSpy.mockRestore();
      await clearLocalSnapshots(histPath);
    }

    // P2 #5: `preferences` null/corrupted localStorage & textTypes clamping
    window.localStorage.setItem(preferenceKeys.appearance, JSON.stringify({ fontSize: null, lineHeight: "" }));
    const appPrefs = loadStoredAppearance();
    expect(appPrefs.fontSize).toBeGreaterThanOrEqual(13);
    expect(appPrefs.lineHeight).toBeGreaterThanOrEqual(1.4);
    window.localStorage.setItem(
      preferenceKeys.textTypes,
      JSON.stringify({ autoSaveDelayMs: 10, editorTabSize: 99, markdownView: "bogus" }),
    );
    const ttPrefs = loadStoredRecord(preferenceKeys.textTypes, defaultTextTypeSettings);
    expect(ttPrefs.autoSaveDelayMs).toBeGreaterThanOrEqual(300);
    expect(ttPrefs.editorTabSize).toBeLessThanOrEqual(8);
    expect(["preview", "split", "text"]).toContain(ttPrefs.markdownView);
    window.localStorage.removeItem(preferenceKeys.appearance);
    window.localStorage.removeItem(preferenceKeys.textTypes);

    // P2 #6: `shortcuts` accepts `Shift+F3` and rejects empty key
    expect(canRecordShortcut({ key: "F3", shiftKey: true, ctrlKey: false, altKey: false, metaKey: false })).toBe(
      true,
    );
    expect(canRecordShortcut({ key: "", shiftKey: false, ctrlKey: true, altKey: false, metaKey: false })).toBe(
      false,
    );

    // P2 #7: `quickOpen` preserves original indices under Turkish `İ` and emoji surrogate pairs
    const qoNodes: FileNode[] = [
      { name: "İstanbul_note.md", path: "D:/ws/İstanbul_note.md", is_dir: false, extension: "md" },
      { name: "🚀launch.md", path: "D:/ws/🚀launch.md", is_dir: false, extension: "md" },
    ];
    const qoOpts = { openPaths: new Set<string>(), recentOrder: new Map<string, number>() };
    const qoHits = rankQuickOpenFiles(flattenWorkspaceFiles(qoNodes, "D:/ws"), "note", qoOpts);
    expect(qoHits[0].file.name).toBe("İstanbul_note.md");
    expect(qoHits[0].nameMatches.map((i) => qoHits[0].file.name[i]).join("").toLowerCase()).toBe(
      "note",
    );
    const emojiHits = rankQuickOpenFiles(flattenWorkspaceFiles(qoNodes, "D:/ws"), "🚀", qoOpts);
    expect(emojiHits[0].file.name).toBe("🚀launch.md");

    // P2 #9: `largeFile` unpaired high surrogate does not skip following ASCII byte
    expect(estimateUtf8Bytes("\uD800A")).toBe(4);
  });

  it("verifies Round-13 Batch 3 & 4: Godot graph, JSON Schema/Table/Codegen/YAML/JSONL, Excel, CSV & PlainText", () => {
    // P1 #13 & #14: Godot chapter wrapper with `branches`/`items` & choice `id` not treated as jump ref
    const chapterJson = {
      chapters: [
        {
          id: "ch1",
          branches: [
            {
              id: "node_start",
              text: "dlg_001",
              choices: [{ id: "node_end", label: "go", next: "node_mid" }],
            },
            { id: "node_mid", text: "dlg_002" },
            { id: "node_end", text: "dlg_003" },
          ],
        },
      ],
    };
    const graph = buildDialogueNodeGraph(chapterJson);
    expect([...graph.nodesById.keys()]).toEqual(["node_start", "node_mid", "node_end"]);
    // `node_end` was ONLY used as a choice's own `id`, NOT a jump target -> must be orphan!
    expect(graph.orphanNodeIds.has("node_end")).toBe(true);
    // P2 #20: Empty CSV respects `createIfMissing: false`
    expect(() =>
      updateCsvLocalizationCell("", {
        keyColumn: "keys",
        code: "dlg_001",
        updates: { zh: "你好" },
        createIfMissing: false,
      }),
    ).toThrow(/not found/i);

    // P1 #15, #16 & P2 #22: JSONL bounded spans (skipping invalid lines so valid record indices match parseJsonlDocument), CRLF/escaped-quote cursor context, properties+patternProperties merge
    const brokenJsonl = '{"a":\n{"b": 1}';
    const spans = indexJsonSourceLocations(brokenJsonl, true);
    expect(spans.get("/0/b")?.line).toBe(2);
    expect(spans.get("/1/b")).toBeUndefined();
    const crlfUnclosed = '{"k": "val\r\n}';
    const comp = getJsonSchemaCompletions(crlfUnclosed, 10, {
      type: "object",
      properties: { k: { type: "string", enum: ["value"] } },
    });
    expect(comp?.to).toBe(10); // Does NOT eat `\r`!
    // Cursor right inside escaped quote `\"` must not truncate replacement span mid-escape
    const escQuote = '{"k": "a\\"b"}';
    const escComp = getJsonSchemaCompletions(escQuote, 9, {
      type: "object",
      properties: { k: { type: "string", enum: ["a\"b", "other"] } },
    });
    expect(escComp?.to).toBe(11);
    const mergedSchemas = resolveSchemaAtPath(
      {
        type: "object",
        properties: { s_key: { type: "string" } },
        patternProperties: { "^s_": { minLength: 3 } },
      },
      ["s_key"],
    );
    expect(mergedSchemas.some((s) => s.type === "string")).toBe(true);
    expect(mergedSchemas.some((s) => s.minLength === 3)).toBe(true);

    // P1 #17: User fields named `__key` / `__rowId` never collide with JsonTable internal metadata or rename dict keys
    const dictWithMeta = {
      itemA: { __key: "orig_inner", __rowId: 7, name: "A" },
      itemB: { __key: "other", __rowId: 8, name: "B" },
    };
    const [dictMetaSrc] = discoverJsonTables(dictWithMeta);
    const dictMetaModel = buildJsonTableModel(dictWithMeta, dictMetaSrc);
    const userKeyColField = dictMetaModel.columns.find((c) => !c.isKeyCol && c.label === "__key")?.field;
    expect(userKeyColField).toBeTruthy();
    expect(userKeyColField).not.toBe("__key");
    expect(dictMetaModel.rows[0].__rowKey).toBe("itemA");
    expect(dictMetaModel.rows[0][userKeyColField!]).toBe("orig_inner");
    const editedDictRes = applyJsonTableCellEdit(
      dictWithMeta,
      dictMetaSrc,
      "itemA",
      userKeyColField!,
      "edited_inner",
    );
    expect(editedDictRes.error).toBeUndefined();
    const editedDict = editedDictRes.nextRoot as Record<string, Record<string, unknown>>;
    expect(editedDict.itemA.__key).toBe("edited_inner");
    expect(Object.keys(editedDict)).toEqual(["itemA", "itemB"]);

    // P1 #18, #19, #20, #21: GDScript reserved names, huge TS array no stack overflow, >64-bit int BigInteger/NUMERIC, Lombok case collision
    const gd = generateGdscriptFromJson(
      { from_dict: 1, to_dict: 2, new: 3, pi: { v: 1 } },
      { className: "PI" },
    );
    expect(gd).not.toMatch(/^class_name PI$/m);
    expect(gd).not.toMatch(/^var (?:from_dict|to_dict|new):/m);
    expect(gd).toContain("var from_dict_2");
    expect(gd).toContain("var to_dict_2");
    expect(gd).toContain("var new_2");
    const hugeArr = Array.from({ length: 140_000 }, (_, i) => i);
    expect(() => generateTypeScriptFromJson({ items: hugeArr })).not.toThrow();
    const u64Raw = '{"big": 18446744073709551615, "min32": -2147483648}';
    const u64Json = parseJsonLossless(u64Raw);
    const javaOut = generateJavaFromJson(u64Raw, {
      style: "lombok",
      rootClassName: "Payload",
      annotation: "fastjson2",
      camelCase: true,
      useBigDecimalForDecimals: true,
    });
    expect(javaOut).toContain("BigInteger");
    const sqlOut = generateSqlDdlFromJson(u64Json, { dialect: "postgres", tableName: "t" });
    expect(sqlOut).toContain("NUMERIC");
    const lombokCollision = generateJavaFromJson(JSON.stringify({ foo: 1, Foo: 2 }), {
      style: "lombok",
      rootClassName: "Collision",
      annotation: "jackson",
      camelCase: true,
      useBigDecimalForDecimals: true,
    });
    expect(lombokCollision).toContain('@JsonProperty("Foo")');
    expect(lombokCollision).toContain("private Integer foo2;");

    // P1 #22, #23 & P2 #18, #19, #21: detectJsonIndent trailing newline, jsonToCsv invalid JSONL throw, JSONL minifyEscape/CRLF, YAML 1.2 scalars, space-padded key no-op
    expect(detectJsonIndent('{"a":1}\n')).toBeUndefined();
    expect(() => jsonToCsv('{"a":1}\n{bad}\n')).toThrow();
    const jsonlCrlf = '{"b":1,"a":2}\r\n{"b":3,"a":4}\r\n';
    expect(transformJson(jsonlCrlf, "sortKeys", "data.jsonl")).toBe('{"a":2,"b":1}\r\n{"a":4,"b":3}\r\n');
    expect(transformJson('{"a":1}\n{"a":2}', "minifyEscape", "data.jsonl")).toContain('\\"a\\"');
    expect(transformJson('{\\"a\\":1}\n', "unescape")).toBe('{"a":1}');
    expect(yamlToJson("a: True\nb: FALSE\nc: NULL\nd: 0x10\ne: 0o10\nf: +42\ng: .5")).toEqual({
      a: true,
      b: false,
      c: null,
      d: 16,
      e: 8,
      f: 42,
      g: 0.5,
    });
    const padRename = renameJsonKeyAtPath({ " padded ": 1 }, [], " padded ", " padded ");
    expect(padRename.error).toBeUndefined();
    expect(Object.keys(padRename.nextRoot as Record<string, unknown>)).toEqual([" padded "]);

    // P1 #26 & P2 #25-#28, #30: PlainText CRLF split, Excel XML attr-order/multi-section time, CSV worksheet title, KV `!` & apostrophe, multiline Rainbow CSV header
    expect(splitTextBySeparator("a\r\nb\r\nc", "---")).toBe("a\r\nb\r\nc");
    expect(splitTextBySeparator("a\r\nb\r\n", "\\n")).toBe("a\r\nb\r\n");
    expect(sanitizeWorksheetTitle("'   '")).toBe("");
    const kv = parseKeyValueConfig("! java comment\nname = Bob's Cafe # prod comment");
    expect(kv[0].entries).toHaveLength(1);
    expect(kv[0].entries[0]).toMatchObject({ key: "name", rawValue: "Bob's Cafe" });
    expect(extractCsvHeaderRecord('"First\nLine",Col2\n1,2', ",")).toBe('"First\nLine",Col2');
    // Excel quote-aware attributes (`formatCode` containing fake `numFmtId='0'`) + multi-section/fractional time
    const trickyXlsx = zipSync({
      "xl/workbook.xml": strToU8(
        '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="S1" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      ),
      "xl/styles.xml": strToU8(
        '<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
          '<numFmts count="2">' +
          `<numFmt formatCode="m&quot;分&quot;s.0&quot;秒&quot;;0" numFmtId="164"/>` +
          `<numFmt formatCode="0 numFmtId='0'" numFmtId="165"/>` +
          "</numFmts>" +
          '<cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>',
      ),
      "xl/worksheets/sheet1.xml": strToU8(
        '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
          '<row r="1"><c r="A1" s="1"><v>0.5</v></c></row>' +
          "</sheetData></worksheet>",
      ),
    });
    expect(parseXlsxBase64(bytesToB64(trickyXlsx)).sheets[0].csv).toBe("12:00:00");
  });

  it("verifies Round-13 Batch 5: Markdown CommonMark state transitions, tables, TOC, headings, Pangu & Mermaid export", () => {
    // P1 #27: 2-level nested list fence preserves outer+inner list indents & dedents cleanly
    const deepListFence = [
      "- outer",
      "  - inner",
      "    ```js",
      "    const x = 1;",
      "    ```",
      "    after [link](./ok.md) and [[Wiki]]",
    ].join("\n");
    expect(extractMarkdownLinksAndImages(deepListFence).map((r) => r.target)).toEqual([
      "./ok.md",
      "Wiki",
    ]);
    expect(preprocessWikiLinks(deepListFence)).toContain("[Wiki](folio-wikilink://Wiki)");
    // Unclosed inner list fence exits when dedenting to outer list item
    const unclosedInner = "- a\n  - b\n    ```js\n    x\n  outer中文123";
    expect(formatPanguSpacing(unclosedInner).text).toContain("  outer 中文 123");

    // P1 #28: Unclosed `> <!--` exiting directly into a fence (` ```js `) does not invert fence parity
    const quoteCommentThenFence = [
      "> <!--",
      "> inside comment",
      "```js",
      "# Not a heading",
      "```",
      "# Real Heading",
    ].join("\n");
    expect(extractMarkdownHeadingsCore(quoteCommentThenFence).map((h) => h.text)).toEqual([
      "Real Heading",
    ]);

    // P1 #29: Table cursor at col 0 of any body row resolves to THAT row col 0 (not prev row last col)
    const tblDoc = "| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |";
    const row2Col0 = tblDoc.indexOf("| 3");
    const hit = findMarkdownTableAtOffset(tblDoc, row2Col0);
    expect(hit?.activeRowIndex).toBe(1);
    expect(hit?.activeColIndex).toBe(0);

    // P1 #30: `insertOrUpdateMarkdownToc` ignores inline code containing TOC marker
    const docWithCodeToc = [
      "# Doc",
      "",
      "Use `<!-- FOLIO-TOC-START -->` in docs.",
      "",
      "## Keep Me",
      "",
      "<!-- FOLIO-TOC-START -->",
      "- old",
      "<!-- FOLIO-TOC-END -->",
    ].join("\n");
    const updatedToc = insertOrUpdateMarkdownToc(docWithCodeToc);
    expect(updatedToc.text).toContain("## Keep Me");
    expect(updatedToc.text).toContain("Use `<!-- FOLIO-TOC-START -->` in docs.");

    // P1 #31, #32 & P2 #36: `matrix[i][j]` preserved, multiline ref def doesn't create Setext H2, empty ATX `## ###`, 4-space Setext, HTML & escaped brackets in headings
    const headingEdges = [
      "## matrix[i][j]",
      "## Step \\[1\\]",
      "## Hello <span>World</span>",
      "## ###",
      "",
      "Heading 1",
      "    Heading 2",
      "---",
      "",
      "[ref]:",
      "  https://example.com",
      "---",
    ].join("\n");
    const extracted = extractMarkdownHeadingsCore(headingEdges);
    expect(extracted.map((h) => [h.level, h.slug])).toEqual([
      [2, "matrixij"],
      [2, "step-1"],
      [2, "hello-world"],
      [2, "heading-1-heading-2"],
    ]);
    // TOC doesn't double-escape `\[1\]`
    expect(insertOrUpdateMarkdownToc("## Step \\[1\\]").text).toContain("- [Step \\[1\\]](#step-1)");

    // P1 #33 & P2 #35: Lazy continuation 6-space `- [ ]` inside list ignored; 3-level blockquote nested task works; empty `- [ ]` followed by `>`/`$$`/sublist not multiline task; `-\n  [ ] task` works
    expect(toggleTaskListCheckbox("- a\n      - [ ] lazy\n- [ ] real", 0)).toBe(
      "- a\n      - [ ] lazy\n- [x] real",
    );
    expect(toggleTaskListCheckbox("> - l1\n>   - l2\n>     - [ ] task3", 0)).toBe(
      "> - l1\n>   - l2\n>     - [x] task3",
    );
    expect(toggleTaskListCheckbox("- [ ]\n  > quote\n- [ ] real", 0)).toBe(
      "- [ ]\n  > quote\n- [x] real",
    );
    expect(toggleTaskListCheckbox("-\n  [ ] split task", 0)).toBe("-\n  [x] split task");
    expect(toggleTaskListCheckboxAtLine("-\n  [ ] split task", 1)).toBe("-\n  [x] split task");

    // P1 #34 & P2 #40: Table stops before 4-space indented code, mismatched delimiter doesn't swallow valid table, `| Col |\n---` is Setext not table, 2-level list table formatted
    const tblThenCode = "| A | B |\n| --- | --- |\n| 1 | 2 |\n    x | y";
    expect(formatAllMarkdownTables(tblThenCode).text).toContain("\n    x | y");
    const mismatchThenValid = "| A | B |\n| --- |\n| C | D |\n| --- | --- |\n| 1 | 2 |";
    expect(formatAllMarkdownTables(mismatchThenValid).formattedCount).toBe(1);
    expect(formatAllMarkdownTables("| Col |\n---\n| val |").formattedCount).toBe(0);
    const twoLevelListTbl = "- l1\n  - l2\n\n    | A | B |\n    |---|---|\n    | 1 | 2 |";
    expect(formatAllMarkdownTables(twoLevelListTbl).formattedCount).toBe(1);

    // P1 #35: `applyRichTextPresetHtml` skips `<p>` inside Mermaid `<svg><foreignObject>`
    const rich = applyRichTextPresetHtml(
      '<p>Body</p><div class="md-mermaid-canvas"><svg><foreignObject><p class="nodeLabel">MermaidText</p></foreignObject></svg></div>',
      "wechat",
    );
    expect(rich).toContain('<p class="nodeLabel">MermaidText</p>');
    expect(rich).toMatch(/<p style="[^"]*">Body<\/p>/);

    // P1 #36: List HTML comments (`- <!--`, dedent termination, 4-space list `> <!--`)
    expect(extractMarkdownHeadingsCore("- <!--\n  # hidden\n  -->\n# Visible").map((h) => h.text)).toEqual([
      "Visible",
    ]);
    expect(extractMarkdownHeadingsCore("- a\n  <!--\n  # hidden\n# Dedented").map((h) => h.text)).toEqual([
      "Dedented",
    ]);

    // P1 #37: Wide list + 4-space top-level code, list code -> top para -> heading, `-     code`, `-\n      code`, `Title\n===\n    code`
    expect(formatPanguSpacing("100. item\n\n    中文123").text).toBe("100. item\n\n    中文123");
    expect(formatPanguSpacing("-     中文123").text).toBe("-     中文123");
    expect(formatPanguSpacing("-\n      中文123").text).toBe("-\n      中文123");
    expect(formatPanguSpacing("Title\n===\n    中文123").text).toBe("Title\n===\n    中文123");
    expect(
      extractMarkdownHeadingsCore("- item\n\n      code\nTop para\n  ## Top Heading").map((h) => h.text),
    ).toEqual(["Top Heading"]);

    // P1 #38: Ref def cannot interrupt paragraph; `<./my (v1).png>` + next-line title; 4-space list `> [ref]:` multiline
    expect(extractMarkdownLinksAndImages("Foo\n[bar]: ./missing.md\n\n[bar]")).toEqual([]);
    expect(
      formatPanguSpacing('[img]: <./my (v1).png>\n"中文123标题"').text,
    ).toBe('[img]: <./my (v1).png>\n"中文123标题"');
    expect(
      extractMarkdownLinksAndImages("10. item\n    > [ref]:\n    > ./pic.png\n\n    > ![a][ref]").map(
        (r) => r.target,
      ),
    ).toEqual(["./pic.png"]);

    // P2 #33, #34, #37, #38, #39, #41, #43: Pangu bare URL/angle-dest/undef-ref, escaped links, bold+italic wrap, empty flow array FM, `1)` & empty `- [ ]` Enter, mid-line multiline comment, `100. > - ```js`
    expect(formatPanguSpacing("参考https://example.com，然后安装Node20即可").text).toBe(
      "参考https://example.com，然后安装 Node20 即可",
    );
    expect(formatPanguSpacing("![截图](<./assets/中文123(v1.png>)").text).toBe(
      "![截图](<./assets/中文123(v1.png>)",
    );
    expect(formatPanguSpacing("[中文1][未定义v2]").text).toBe("[中文 1][未定义 v2]");
    expect(extractMarkdownLinksAndImages("See \\[fake](a.md) and \\[[NotWiki]]")).toEqual([]);
    expect(preprocessWikiLinks("[ref]: <./[[note]].md>\n\\[[Escaped]]")).toBe(
      "[ref]: <./[[note]].md>\n\\[[Escaped]]",
    );
    expect(extractMarkdownLinksAndImages('[doc](a.md (paren title)) and [b](b.md "a \\"b\\"")').length).toBe(2);
    expect(wrapMarkdownSelection("**bold**", 2, 6, "*").value).toBe("***bold***");
    expect(findFrontmatterEndLine(['---', 'tags: ["", \'\']', '---', '# Hi'])).toBe(0);
    expect(extractFrontmatter('---\ntags: ["", \'\']\n---\n# Hi')).toBeNull();
    expect(continueMarkdownListOnEnter("1) first", 8, 8)?.value).toBe("1) first\n2) ");
    expect(continueMarkdownListOnEnter("1234567890. too long", 20, 20)).toBeNull();
    expect(continueMarkdownListOnEnter("- [ ]", 5, 5)?.value).toBe("");
    // Mid-line multiline inline comment (P2 #41)
    const midLineHtml = "前文1 <!--\n[[Wiki]]\n[a](b.md)\n中文123\n--> 后文2";
    expect(extractMarkdownLinksAndImages(midLineHtml)).toEqual([]);
    expect(formatPanguSpacing(midLineHtml).text).toBe("前文 1 <!--\n[[Wiki]]\n[a](b.md)\n中文123\n--> 后文 2");
    // P2 #43: `100. > - ```js` dedenting to `     > ```py`
    const deepQuoteListFence = "100. > - ```js\n     >   x\n     > ```py\n     > 中文123\n     > ```";
    expect(isLineIndexInsideFence(deepQuoteListFence.split("\n"), 3)).toBe(true);
    expect(formatPanguSpacing(deepQuoteListFence).text).toContain("     > 中文123");
  });

  it("verifies Round-14 Worker 5: all 16 Markdown, CommonMark, Pangu, Table & Helper fixes (incl. ReDoS)", () => {
    // 1. [P0-3] Linear-time link-title regexes across markdownCore, markdownKnowledge, and pangu (zero Fibonacci ReDoS)
    const evilSlashes = "\\".repeat(64);
    const t0 = performance.now();
    expect(parseReferenceLinkDefAt([`[a]: https://x.com "${evilSlashes}`], 0)).toBeNull();
    expect(parseReferenceLinkDefAt([`[a]: https://x.com '${evilSlashes}`], 0)).toBeNull();
    expect(parseReferenceLinkDefAt([`[a]: https://x.com (${evilSlashes}`], 0)).toBeNull();
    expect(parseReferenceLinkDefAt(["[a]: https://x.com", `  "${evilSlashes}`], 0)?.endIdx).toBe(0);
    expect(parseReferenceLinkDefAt(["[a]: https://x.com", `  '${evilSlashes}`], 0)?.endIdx).toBe(0);
    expect(parseReferenceLinkDefAt(["[a]: https://x.com", `  (${evilSlashes}`], 0)?.endIdx).toBe(0);
    expect(extractMarkdownLinksAndImages(`[a](https://x.com "${evilSlashes}) [[Ok]]`).map((r) => r.target)).toEqual(["Ok"]);
    expect(preprocessWikiLinks(`[a](https://x.com '${evilSlashes}) [[Ok]]`)).toContain("folio-wikilink://Ok");
    expect(preprocessWikiLinks(`[a](https://x.com (${evilSlashes}) [[Ok]]`)).toContain("folio-wikilink://Ok");
    expect(formatPanguSpacing(`[中文1](<https://x.com> "${evilSlashes})`).text).toContain("中文 1");
    expect(formatPanguSpacing(`[中文1](<https://x.com> '${evilSlashes})`).text).toContain("中文 1");
    expect(formatPanguSpacing(`[中文1](<https://x.com> (${evilSlashes})`).text).toContain("中文 1");
    expect(performance.now() - t0).toBeLessThan(100);

    // 2. [P1-14] stripMarkdownHeadingInline: preserve autolinks, strip HTML comments, strip empty-label links
    expect(stripMarkdownHeadingInline("Visit <https://example.com> & <alice@example.com>")).toBe(
      "Visit https://example.com & alice@example.com",
    );
    expect(stripMarkdownHeadingInline("Title <!-- secret -->")).toBe("Title");
    expect(stripMarkdownHeadingInline("<!-- secret --> Visible <!--> End")).toBe("Visible  End");
    expect(stripMarkdownHeadingInline("[](https://example.com) Clean Heading")).toBe("Clean Heading");
    expect(stripMarkdownHeadingInline("Empty [](https://example.com)")).toBe("Empty");
    expect(stripMarkdownHeadingInline("![Logo](logo.png) and ![](empty.png) ok")).toBe("Logo and  ok");
    expect(stripMarkdownHeadingInline("[unmatched [link](https://example.com)")).toBe("[unmatched link");

    // 3. [P1-15] GFM tables and HTML blocks followed by `---` or `===` must NOT become Setext headings
    const tableThenRule = [
      "| A | B |",
      "| --- | --- |",
      "| 1 | 2 |",
      "---",
      "",
      "| C | D |",
      "| --- | --- |",
      "===",
      "",
      "<div>hello</div>",
      "---",
      "",
      "<div>hello</div>",
      "===",
      "",
      "Real Setext",
      "---",
    ].join("\n");
    expect(extractMarkdownHeadingsCore(tableThenRule).map((h) => [h.level, h.text])).toEqual([
      [2, "Real Setext"],
    ]);

    // 4. [P1-16] updateFenceState: blockquote-nested list fence, `> 100. > ```js`, 4-space nested list minIndent=6
    const bqNestedListFence = [
      "> - item 1",
      ">   - item 2",
      ">     ```js",
      ">     - [ ] inside fence",
      ">     ```",
      "> - [ ] real task",
    ].join("\n");
    expect(isLineIndexInsideFence(bqNestedListFence.split("\n"), 3)).toBe(true);
    expect(toggleTaskListCheckbox(bqNestedListFence, 0)).toBe(
      bqNestedListFence.replace("> - [ ] real task", "> - [x] real task"),
    );

    const quoteWideListQuoteFence = [
      "> 100. > ```js",
      ">      > const x = 1;",
      ">      > - [ ] still inside",
      ">      > ```",
      "> - [ ] after fence",
    ].join("\n");
    expect(isLineIndexInsideFence(quoteWideListQuoteFence.split("\n"), 1)).toBe(true);
    expect(isLineIndexInsideFence(quoteWideListQuoteFence.split("\n"), 2)).toBe(true);
    expect(isLineIndexInsideFence(quoteWideListQuoteFence.split("\n"), 4)).toBe(false);
    expect(toggleTaskListCheckbox(quoteWideListQuoteFence, 0)).toBe(
      quoteWideListQuoteFence.replace("> - [ ] after fence", "> - [x] after fence"),
    );

    const fence4Space = createFenceState();
    const indent4Space = createIndentedCodeState();
    advanceIndentedCodeState("- item", indent4Space);
    expect(
      updateFenceState("    - ```js", fence4Space, {
        allowListIndent: indent4Space.inList,
        listContentIndent: indent4Space.listContentIndent,
        maxListContentIndent: indent4Space.maxListContentIndent,
        listIndents: indent4Space.listIndents,
      }),
    ).toBe(true);
    expect(fence4Space.minIndent).toBe(6);
    expect(isLineIndexInsideFence(["- item", "    - ```js", "      inside", "    outside"], 2)).toBe(true);
    expect(isLineIndexInsideFence(["- item", "    - ```js", "      inside", "    outside"], 3)).toBe(false);

    // 5. [P1-17] CommonMark §2.2 virtual tab expansion on blockquote prefix (`>\t  ` = 4 spaces = indented code)
    expect(stripBlockquotePrefixes(">\t  code").rest).toBe("    code");
    const tabQuoteFence = createFenceState();
    expect(updateFenceState(">\t  ```js", tabQuoteFence)).toBe(false);
    expect(tabQuoteFence.inFence).toBe(false);
    const tabQuoteComment = createHtmlCommentBlockState();
    expect(advanceHtmlCommentBlockState(">\t  <!--", tabQuoteComment)).toBe(false);
    expect(tabQuoteComment.inComment).toBe(false);
    expect(toggleTaskListCheckbox(">\t  - [ ] code\n> - [ ] real", 0)).toBe(
      ">\t  - [ ] code\n> - [x] real",
    );

    // 6. [P1-18] Blockquote paragraph cannot be interrupted by a reference link definition
    expect(extractMarkdownLinksAndImages("> Foo\n> [bar]: ./x.md\n\n> [bar]")).toEqual([]);
    expect(
      collectDefinedMarkdownRefLabels(["> Foo", "> [bar]: ./x.md"], 0).labels.has("bar"),
    ).toBe(false);
    // Consecutive ref defs inside a blockquote (without preceding paragraph) still both resolve
    expect(
      extractMarkdownLinksAndImages("> [a]: ./a.md\n> [b]: ./b.md\n\n> [a] [b]").map((r) => r.target),
    ).toEqual(["./a.md", "./b.md"]);

    // 7. [P1-19] All 6 inline HTML comment bugs
    // (a) Ref def title containing `"<!--"` does not poison subsequent ref defs
    const refCommentTitle = '[a]: ./a.md "<!--"\n[b]: ./b.md\n\n[a] [b]';
    expect(extractMarkdownLinksAndImages(refCommentTitle).map((r) => r.target)).toEqual([
      "./a.md",
      "./b.md",
    ]);
    expect(collectDefinedMarkdownRefLabels(refCommentTitle.split("\n"), 0).labels).toEqual(
      new Set(["a", "b"]),
    );
    // (b) Blockquote-prefixed multiline inline HTML comment
    const bqInlineComment = "> Hello <!--\n> [[NotALink]]\n> 中文123\n> --> [[RealLink]]";
    expect(extractMarkdownLinksAndImages(bqInlineComment).map((r) => r.target)).toEqual(["RealLink"]);
    expect(preprocessWikiLinks(bqInlineComment)).toBe(
      "> Hello <!--\n> [[NotALink]]\n> 中文123\n> --> [RealLink](folio-wikilink://RealLink)",
    );
    expect(formatPanguSpacing(bqInlineComment).text).toBe(
      "> Hello <!--\n> [[NotALink]]\n> 中文123\n> --> [[RealLink]]",
    );
    // (c) Escaped `\<!--` and inline math `$a <!-- b$` do NOT open multiline inline comments
    const escAndMathComment = "\\<!--\n[[AfterEsc]]\n-->\n\n$a <!-- b$\n[[AfterMath]]\n-->";
    expect(extractMarkdownLinksAndImages(escAndMathComment).map((r) => r.target)).toEqual([
      "AfterEsc",
      "AfterMath",
    ]);
    // (d) Unclosed `<!--` before paragraph/container end stays literal text
    const unclosedComment = "Hello <!-- unclosed\n[[VisibleLink]]\n中文123\n\n-->";
    expect(extractMarkdownLinksAndImages(unclosedComment).map((r) => r.target)).toEqual([
      "VisibleLink",
    ]);
    expect(formatPanguSpacing(unclosedComment).text).toContain("中文 123");
    // (e) Short comments `<!-->` and `<!--->` close immediately without swallowing prose up to next `-->`
    expect(formatPanguSpacing("前文 <!--> 中文123 <!-- hidden -->").text).toBe(
      "前文 <!--> 中文 123 <!-- hidden -->",
    );
    expect(formatPanguSpacing("前文 <!---> 中文123 <!-- hidden -->").text).toBe(
      "前文 <!---> 中文 123 <!-- hidden -->",
    );
    expect(
      extractMarkdownLinksAndImages("See <!--> [[Real1]] <!---> [[Real2]] <!-- [[Skip]] -->").map(
        (r) => r.target,
      ),
    ).toEqual(["Real1", "Real2"]);
    expect(preprocessWikiLinks("See <!--> [[Real1]] <!---> [[Real2]] <!-- [[Skip]] -->")).toBe(
      "See <!--> [Real1](folio-wikilink://Real1) <!---> [Real2](folio-wikilink://Real2) <!-- [[Skip]] -->",
    );
    // Column-0 `<!-->` remains a CommonMark §4.6 Type-2 HTML block line
    expect(formatPanguSpacing("<!--> 中文123 <!-- hidden -->").text).toBe(
      "<!--> 中文123 <!-- hidden -->",
    );
    // (f) insertOrUpdateMarkdownToc does NOT replace `[[TOC]]` inside inline HTML comments
    const tocInInlineComment = "# Doc\n\nHello <!--\n[[TOC]]\n-->\n\n## Section 1";
    const tocUpdated = insertOrUpdateMarkdownToc(tocInInlineComment);
    expect(tocUpdated.text).toContain("Hello <!--\n[[TOC]]\n-->");
    expect(tocUpdated.text).toContain("<!-- FOLIO-TOC-START -->");

    // 8. [P1-20] All 5 advanceIndentedCodeState + wide-list gap bugs
    // (a) Empty list marker `-` after list item does not act as Setext or pop listIndents
    expect(extractMarkdownLinksAndImages("- item 1\n-\n    [[MyNote]]").map((r) => r.target)).toEqual([
      "MyNote",
    ]);
    // (b) `- # Heading\n      code` sets canStartIndentedCode = true
    expect(formatPanguSpacing("- # Heading\n      中文123").text).toBe("- # Heading\n      中文123");
    // (c) `- - item\n\n      prose` pushes both nested list indents [2, 4]
    const nestedSameLine = createIndentedCodeState();
    advanceIndentedCodeState("- - item", nestedSameLine);
    expect(nestedSameLine.listIndents).toEqual([2, 4]);
    expect(formatPanguSpacing("- - item\n\n      中文123").text).toBe("- - item\n\n      中文 123");
    // (d) `> # Heading\n    code` and `> quote\n>\n    code` allow indented code
    expect(formatPanguSpacing("> # Heading\n    中文123").text).toBe("> # Heading\n    中文123");
    expect(formatPanguSpacing("> quote\n>\n    中文123").text).toBe("> quote\n>\n    中文123");
    // (e) Wide nested list gap (`- outer\n\n  100. inner\n\n      ```js`) treats 6-space line as code in outer
    const wideListGap = "- outer\n\n  100. inner\n\n      ```js\n# Real Top Heading";
    expect(extractMarkdownHeadingsCore(wideListGap).map((h) => h.text)).toEqual(["Real Top Heading"]);
    const wideGapComment = "- outer\n\n  100. inner\n\n      <!--\n# Real Top Heading";
    expect(extractMarkdownHeadingsCore(wideGapComment).map((h) => h.text)).toEqual(["Real Top Heading"]);

    // 9. [P1-21] Newline-split task helpers & outer list stripped before `>`
    expect(toggleTaskListCheckbox("-\n [ ] too shallow", 0)).toBe("-\n [ ] too shallow");
    expect(toggleTaskListCheckbox("100.\n  [ ] too shallow", 0)).toBe("100.\n  [ ] too shallow");
    expect(toggleTaskListCheckbox("-\n>   [ ] mismatch quote", 0)).toBe("-\n>   [ ] mismatch quote");
    expect(toggleTaskListCheckbox("> -\n> >   [ ] mismatch quote", 0)).toBe("> -\n> >   [ ] mismatch quote");
    expect(toggleTaskListCheckbox("-\n      [ ] indented code", 0)).toBe("-\n      [ ] indented code");
    expect(toggleTaskListCheckboxAtLine("-\n [ ] too shallow", 1)).toBe("-\n [ ] too shallow");
    expect(toggleTaskListCheckboxAtLine("100.\n  [ ] too shallow", 1)).toBe("100.\n  [ ] too shallow");
    expect(toggleTaskListCheckboxAtLine("-\n>   [ ] mismatch quote", 1)).toBe("-\n>   [ ] mismatch quote");
    expect(toggleTaskListCheckboxAtLine("> -\n> >   [ ] mismatch quote", 1)).toBe("> -\n> >   [ ] mismatch quote");
    expect(toggleTaskListCheckboxAtLine("-\n      [ ] indented code", 1)).toBe("-\n      [ ] indented code");
    const outerListQuoteTask = [
      "100. item",
      "     > - l1",
      "     >   - l2",
      "     >     - [ ] real task",
    ].join("\n");
    expect(toggleTaskListCheckbox(outerListQuoteTask, 0)).toBe(
      outerListQuoteTask.replace("- [ ] real task", "- [x] real task"),
    );

    // 10. [P2-23] Outline & WikiLink `#` headings pass definedRefLabels & resolve shortcut refs
    const outlineDoc = "## Array [i][j]\n## [API] Guide\n\n[api]: https://example.com";
    expect(extractOutlineHeadings(outlineDoc).map((h) => h.text)).toEqual([
      "Array [i][j]",
      "API Guide",
    ]);
    expect(stripMarkdownHeadingInline("[API] Guide", new Set(["api"]))).toBe("API Guide");
    expect(stripMarkdownHeadingInline("Array [i][j]", new Set())).toBe("Array [i][j]");

    // 11. [P2-24] Inline math preceded by even number of backslashes (`\\$...$`) is protected
    expect(formatPanguSpacing("\\\\$中文1$").text).toBe("\\\\$中文1$");
    expect(formatPanguSpacing("\\$中文1$").text).toBe("\\$中文 1$");
    expect(preprocessWikiLinks("\\\\$[[NotWiki]]$")).toBe("\\\\$[[NotWiki]]$");
    expect(extractMarkdownLinksAndImages("\\\\$[[NotWiki]]$")).toEqual([]);
    expect(extractMarkdownLinksAndImages("\\$[[RealWiki]]$").map((r) => r.target)).toEqual(["RealWiki"]);

    // 12. [P2-25] Pangu preserves CJK ideographs inside bare URLs while stopping at CJK/fullwidth punctuation
    expect(formatPanguSpacing("参考https://zh.wikipedia.org/wiki/中文123，然后安装Node20").text).toBe(
      "参考https://zh.wikipedia.org/wiki/中文123，然后安装 Node20",
    );

    // 13. [P2-26] preprocessWikiLinks preserves `[[...]]` inside raw HTML tags/attributes & CommonMark autolinks
    expect(
      preprocessWikiLinks('<a title="[[NotWiki]]">[[RealWiki]]</a> and <https://a.com/[[NotWiki]]>'),
    ).toBe(
      '<a title="[[NotWiki]]">[RealWiki](folio-wikilink://RealWiki)</a> and <https://a.com/[[NotWiki]]>',
    );
    expect(
      extractMarkdownLinksAndImages('<a title="[[NotWiki]]">[[RealWiki]]</a> <https://a.com/[[NotWiki]]>').map(
        (r) => r.target,
      ),
    ).toEqual(["RealWiki"]);

    // 14. [P2-27] findAllTableBlocks ignores lazy continuation at outer indent & resets with deepestListIndentAtOrBelow
    const lazyListTable = "- outer\n  - inner\n  | A | B |\n  |---|---|\n  | 1 | 2 |";
    expect(formatAllMarkdownTables(lazyListTable).formattedCount).toBe(0);
    const outerTableThenCode = [
      "- outer",
      "  - inner",
      "",
      "  | A | B |",
      "  |---|---|",
      "  | 1 | 2 |",
      "",
      "      | C | D |",
      "      |---|---|",
    ].join("\n");
    const fmtOuter = formatAllMarkdownTables(outerTableThenCode);
    expect(fmtOuter.formattedCount).toBe(1);
    expect(fmtOuter.text).toContain("      | C | D |\n      |---|---|");

    // 15. [P2-28] rehypeGithubAlerts does not mis-convert `> [!NOTE]**bold**` or `> [!NOTE][link](url)`
    const runAlerts = (pChildren: Array<{ type: string; value?: string; tagName?: string; children?: never[] }>) => {
      const tree = {
        type: "root",
        children: [
          {
            type: "element",
            tagName: "blockquote",
            properties: {} as Record<string, unknown>,
            children: [{ type: "element", tagName: "p", children: pChildren }],
          },
        ],
      };
      rehypeGithubAlerts()(tree);
      return tree.children[0].properties["data-alert"];
    };
    expect(
      runAlerts([
        { type: "text", value: "[!NOTE]" },
        { type: "element", tagName: "strong", children: [] },
      ]),
    ).toBeUndefined();
    expect(
      runAlerts([
        { type: "text", value: "[!NOTE]" },
        { type: "element", tagName: "a", children: [] },
      ]),
    ).toBeUndefined();
    expect(
      runAlerts([
        { type: "text", value: "[!NOTE]\n" },
        { type: "element", tagName: "strong", children: [] },
      ]),
    ).toBe("note");
    expect(
      runAlerts([
        { type: "text", value: "[!NOTE]" },
        { type: "element", tagName: "br", children: [] },
        { type: "element", tagName: "strong", children: [] },
      ]),
    ).toBe("note");
    expect(runAlerts([{ type: "text", value: "[!TIP]" }])).toBe("tip");

    // 16. [P2-29] continueMarkdownListOnEnter inside `[ ]` does not corrupt into `"- [ ]\n-  task"`
    expect(continueMarkdownListOnEnter("- [ ] task", 5, 5)).toBeNull();
    expect(continueMarkdownListOnEnter("- [ ] task", 4, 4)).toBeNull();
    expect(continueMarkdownListOnEnter("- [ ] task", 3, 3)).toBeNull();
    expect(continueMarkdownListOnEnter("1. [ ] task", 6, 6)).toBeNull();
    expect(continueMarkdownListOnEnter("- [ ] task", 6, 6)?.value).toBe("- [ ] \n- [ ] task");
    expect(continueMarkdownListOnEnter("- [ ]", 5, 5)?.value).toBe("");
  });

  it("verifies Round-15 Worker 5: all 19 Markdown, CommonMark, Pangu, Table, Export & Alert fixes", () => {
    // 1. [P0-1] Linear O(n) quote-aware HTML <img> extraction, `alt="a > b"`, escaped `\<img`, zero cubic ReDoS
    const tImg0 = performance.now();
    expect(extractMarkdownLinksAndImages('<img src="a" '.repeat(3000))).toEqual([]);
    expect(
      buildStandaloneHtmlDocument("ReDoS", `<h1>${'<img alt="a" '.repeat(3000)}</h1><h2>Ok</h2>`),
    ).toContain("Ok");
    expect(performance.now() - tImg0).toBeLessThan(100);

    const imgCases = [
      '<img alt="a > b" src="./real.png">',
      "",
      '\\<img src="./nope.png">',
      'See \\<img src="./nope2.png"> and <img title="1 > 0" src="./inline.png" /> and [<img alt="a > b" src="./in-link.png">](https://example.com)',
    ].join("\n");
    expect(
      extractMarkdownLinksAndImages(imgCases)
        .filter((r) => r.kind === "image")
        .map((r) => r.target),
    ).toEqual(["./real.png", "./inline.png", "./in-link.png"]);
    expect(extractMarkdownLinksAndImages('\\<img src="./nope.png">')).toEqual([]);

    // 2. [P0-2] splitMdTableRow follows GFM §4.10 (splits on unescaped `|` BEFORE inline code spans)
    const crossCellTicks = parseMarkdownTableLines([
      "| A | B |",
      "| --- | --- |",
      "| left ` | right ` |",
    ]);
    expect(crossCellTicks?.rows[0]).toEqual(["left `", "right `"]);
    const splitHeaderTable = parseMarkdownTableLines([
      "| `a | b` |",
      "| --- | --- |",
      "| 1 | 2 |",
    ]);
    expect(splitHeaderTable?.headers).toEqual(["`a", "b`"]);
    expect(splitHeaderTable?.rows).toEqual([["1", "2"]]);

    // 3. [P1-11] stripBlockquotePrefixes does not double-count virtualSpaces in endCol (`>\t-\t  ```js`)
    const bqTabRes = stripBlockquotePrefixes(">\t-\t  ```js");
    expect(bqTabRes.endCol).toBe(2);
    const bqTabDoc = ">\t-\t  ```js\n[[LiveAfterTabQuote]]\n中文123";
    expect(isLineIndexInsideFence(bqTabDoc.split("\n"), 1)).toBe(false);
    expect(extractMarkdownLinksAndImages(bqTabDoc).map((r) => r.target)).toEqual([
      "LiveAfterTabQuote",
    ]);
    expect(formatPanguSpacing(bqTabDoc).text).toContain("中文 123");

    // 4. [P1-12] Strict CommonMark §6.6 Type-7 HTML block check preserves headings after `<a + b>`, `<foo 123>`, `<x = 1>`
    expect(extractMarkdownHeadingsCore("<a + b>\n# Heading").map((h) => [h.level, h.text])).toEqual([
      [1, "Heading"],
    ]);
    expect(extractMarkdownHeadingsCore("<a + b>\n---").map((h) => [h.level, h.text])).toEqual([
      [2, "<a + b>"],
    ]);
    expect(extractMarkdownHeadingsCore("<foo 123>\n# Heading").map((h) => h.text)).toEqual([
      "Heading",
    ]);
    expect(extractMarkdownHeadingsCore("<x = 1>\n# Heading").map((h) => h.text)).toEqual([
      "Heading",
    ]);

    // 5. [P1-13] PANGU_BARE_URL_STOP excludes quotes, emphasis, inline code sentinels, while keeping CJK IRIs
    expect(formatPanguSpacing('"https://example.com"中文123').text).toBe(
      '"https://example.com"中文 123',
    );
    expect(formatPanguSpacing("看https://example.com**中文123**结束").text).toBe(
      "看https://example.com**中文 123**结束",
    );
    expect(formatPanguSpacing("见https://example.com`code`中文123").text).toBe(
      "见https://example.com`code`中文 123",
    );
    expect(formatPanguSpacing("https://zh.wikipedia.org/wiki/中文123").text).toBe(
      "https://zh.wikipedia.org/wiki/中文123",
    );

    // 6. [P1-14] Non-interrupting list lines (`2. ...`, empty `*`, `+`, `1.`) do NOT abort multiline inline HTML comments
    const nonInterruptComment = [
      "Hello <!--",
      "2. [[Skip2]] 中文123",
      "*",
      "+",
      "1.",
      "--> [[AfterComment]]",
    ].join("\n");
    expect(extractMarkdownLinksAndImages(nonInterruptComment).map((r) => r.target)).toEqual([
      "AfterComment",
    ]);
    expect(formatPanguSpacing(nonInterruptComment).text).toContain("2. [[Skip2]] 中文123");
    // Meanwhile `1. non-empty` and `- non-empty` DO interrupt paragraphs per CommonMark §5.2
    const interruptingListComment = "Hello <!--\n1. [[Live1]]\n-->";
    expect(extractMarkdownLinksAndImages(interruptingListComment).map((r) => r.target)).toEqual([
      "Live1",
    ]);

    // 7. [P1-15] maskInlineCodeAndMath single-`$` scanner never closes on the 2nd `$` of `$$`
    const dollarDoubleMath = "$5 $$a <!-- b$$\n[[Visible]]\n-->";
    expect(extractMarkdownLinksAndImages(dollarDoubleMath).map((r) => r.target)).toEqual([
      "Visible",
    ]);
    expect(preprocessWikiLinks(dollarDoubleMath)).toContain("[Visible](folio-wikilink://Visible)");

    // 8. [P1-16] Same-line nested list fences (`- - ```js`, `100. - ```js`) preserve outer list indents on dedent
    const nestedSameLine1 = ["- - ```js", "    code", "  ```py", "  code2", "  ```", "outer"].join(
      "\n",
    );
    expect(isLineIndexInsideFence(nestedSameLine1.split("\n"), 1)).toBe(true);
    expect(isLineIndexInsideFence(nestedSameLine1.split("\n"), 3)).toBe(true);
    expect(isLineIndexInsideFence(nestedSameLine1.split("\n"), 5)).toBe(false);
    // Dedenting all the way out of `  ```py` closes the py fence too
    const nestedSameLine1Dedent = ["- - ```js", "    code", "  ```py", "  code2", "[[LiveOuter]]"].join(
      "\n",
    );
    expect(isLineIndexInsideFence(nestedSameLine1Dedent.split("\n"), 4)).toBe(false);
    expect(extractMarkdownLinksAndImages(nestedSameLine1Dedent).map((r) => r.target)).toEqual([
      "LiveOuter",
    ]);

    const nestedSameLine2 = ["100. - ```js", "       code", "     ```py", "     [[InsidePy]]"].join(
      "\n",
    );
    expect(isLineIndexInsideFence(nestedSameLine2.split("\n"), 3)).toBe(true);
    expect(extractMarkdownLinksAndImages(nestedSameLine2)).toEqual([]);

    // 9. [P1-17] Same-line list+blockquote+list (`- > - l1`) seeds `state.bqStates`
    const listBqListFence = [
      "- > - l1",
      "  >     - l2",
      "  >       ```js",
      "  >       [[InsideFence]] 中文123",
      "  >       ```",
      "  > - [[OutsideFence]]",
    ].join("\n");
    expect(isLineIndexInsideFence(listBqListFence.split("\n"), 3)).toBe(true);
    expect(isLineIndexInsideFence(listBqListFence.split("\n"), 5)).toBe(false);
    expect(extractMarkdownLinksAndImages(listBqListFence).map((r) => r.target)).toEqual([
      "OutsideFence",
    ]);
    expect(formatPanguSpacing(listBqListFence).text).toContain("  >       [[InsideFence]] 中文123");

    // 10. [P1-18] Display math (`$$...$$`) inside blockquotes and deeply nested lists (`indent >= 4`) is skipped everywhere
    const quoteMath = "> $$\n> [[NotWiki]]\n> 中文123\n> - [ ] NotTask\n> $$\n[[LiveAfterQuoteMath]]";
    expect(extractMarkdownLinksAndImages(quoteMath).map((r) => r.target)).toEqual([
      "LiveAfterQuoteMath",
    ]);
    expect(preprocessWikiLinks(quoteMath)).toContain("> [[NotWiki]]");
    expect(preprocessWikiLinks(quoteMath)).toContain(
      "[LiveAfterQuoteMath](folio-wikilink://LiveAfterQuoteMath)",
    );
    expect(formatPanguSpacing(quoteMath).text).toContain("> 中文123");
    expect(toggleTaskListCheckbox(quoteMath, 0)).toBe(quoteMath);

    const deepListMath = [
      "- a",
      "  - b",
      "    $$",
      "    [[NotWiki]]",
      "    中文123",
      "    - [ ] NotTask",
      "    $$",
      "    [[LiveInList]]",
    ].join("\n");
    expect(extractMarkdownLinksAndImages(deepListMath).map((r) => r.target)).toEqual([
      "LiveInList",
    ]);
    expect(preprocessWikiLinks(deepListMath)).toContain("    [[NotWiki]]");
    expect(preprocessWikiLinks(deepListMath)).toContain("[LiveInList](folio-wikilink://LiveInList)");
    expect(formatPanguSpacing(deepListMath).text).toContain("    中文123");
    expect(toggleTaskListCheckbox(deepListMath, 0)).toBe(deepListMath);

    // 11. [P1-19] Newline-split task items inside list-nested blockquotes toggle reliably (both index & line APIs)
    const splitListBqTask1 = "- > -\n  >   [ ] task";
    expect(toggleTaskListCheckbox(splitListBqTask1, 0)).toBe("- > -\n  >   [x] task");
    expect(toggleTaskListCheckboxAtLine(splitListBqTask1, 1)).toBe("- > -\n  >   [x] task");
    expect(toggleTaskListCheckboxAtLine(splitListBqTask1, 2)).toBe("- > -\n  >   [x] task");

    const splitListBqTask2 = "100. outer\n\n     > -\n     >   [ ] task";
    expect(toggleTaskListCheckbox(splitListBqTask2, 0)).toBe(
      "100. outer\n\n     > -\n     >   [x] task",
    );
    expect(toggleTaskListCheckboxAtLine(splitListBqTask2, 3)).toBe(
      "100. outer\n\n     > -\n     >   [x] task",
    );
    expect(toggleTaskListCheckboxAtLine(splitListBqTask2, 4)).toBe(
      "100. outer\n\n     > -\n     >   [x] task",
    );

    // 12. [P1-20] CommonMark §4.6 HTML blocks (`<pre>`, `<script>`, `<style>`, `<div>`) skipped across all scanners
    const htmlBlocksDoc = [
      "# Top",
      "",
      "<pre>",
      "[[NoWiki1]] [a](a.md) <img src=\"./no.png\"> 中文123",
      "- [ ] NoTask1",
      "[[TOC]]",
      "| A | B |",
      "|---|---|",
      "</pre>",
      "",
      "<script>",
      "const x = '[[NoWiki2]] 中文123';",
      "</script>",
      "",
      "<style>",
      "/* [[NoWiki3]] 中文123 */",
      "</style>",
      "",
      "<div>",
      "[[NoWiki4]] [b](b.md) 中文123",
      "- [ ] NoTask2",
      "| C | D |",
      "|---|---|",
      "</div>",
      "",
      "## Real Section",
      "[[RealWiki]] 中文456",
      "- [ ] RealTask",
    ].join("\n");
    expect(extractMarkdownLinksAndImages(htmlBlocksDoc).map((r) => r.target)).toEqual(["RealWiki"]);
    const htmlPreWiki = preprocessWikiLinks(htmlBlocksDoc);
    expect(htmlPreWiki).toContain("[[NoWiki1]]");
    expect(htmlPreWiki).toContain("[[NoWiki2]]");
    expect(htmlPreWiki).toContain("[[NoWiki3]]");
    expect(htmlPreWiki).toContain("[[NoWiki4]]");
    expect(htmlPreWiki).toContain("[RealWiki](folio-wikilink://RealWiki)");
    const htmlPangu = formatPanguSpacing(htmlBlocksDoc).text;
    expect(htmlPangu).toContain("[[NoWiki1]] [a](a.md) <img src=\"./no.png\"> 中文123");
    expect(htmlPangu).toContain("const x = '[[NoWiki2]] 中文123';");
    expect(htmlPangu).toContain("/* [[NoWiki3]] 中文123 */");
    expect(htmlPangu).toContain("[[NoWiki4]] [b](b.md) 中文123");
    expect(htmlPangu).toContain("[[RealWiki]] 中文 456");
    expect(formatAllMarkdownTables(htmlBlocksDoc).formattedCount).toBe(0);
    expect(toggleTaskListCheckbox(htmlBlocksDoc, 0)).toContain("- [x] RealTask");
    expect(toggleTaskListCheckbox(htmlBlocksDoc, 0)).toContain("- [ ] NoTask1");
    expect(toggleTaskListCheckbox(htmlBlocksDoc, 0)).toContain("- [ ] NoTask2");
    expect(toggleTaskListCheckboxAtLine(htmlBlocksDoc, 5)).toBe(htmlBlocksDoc);
    const htmlToc = insertOrUpdateMarkdownToc(htmlBlocksDoc).text;
    expect(htmlToc).toContain("<pre>\n[[NoWiki1]] [a](a.md) <img src=\"./no.png\"> 中文123\n- [ ] NoTask1\n[[TOC]]");
    // Type-7 cannot interrupt a paragraph: `Para\n<span>\n[[Live]]` keeps `[[Live]]` active!
    expect(
      extractMarkdownLinksAndImages("Paragraph\n<span>\n[[LiveAfterType7Para]]").map((r) => r.target),
    ).toEqual(["LiveAfterType7Para"]);

    // 13. [P1-21] stripMarkdownHeadingInline preserves generics, inequalities, quoted `>` attrs, inline math `<...>`, and code-span ref labels
    expect(stripMarkdownHeadingInline("Map<K, V>")).toBe("Map<K, V>");
    expect(stripMarkdownHeadingInline("a <b + 1> c")).toBe("a <b + 1> c");
    expect(stripMarkdownHeadingInline('</div class="x">')).toBe('</div class="x">');
    expect(stripMarkdownHeadingInline('<span title="a > b">Clean</span>')).toBe("Clean");
    expect(stripMarkdownHeadingInline("Bounds $a <foo> b$ and $$x <bar> y$$")).toBe(
      "Bounds $a <foo> b$ and $$x <bar> y$$",
    );
    const codeRefDoc = "[`foo`]: https://example.com\n[`ref`]: https://example.com\n\n## [`foo`]\n## [Label][`ref`]\n## [`undef`]";
    expect(extractOutlineHeadings(codeRefDoc).map((h) => h.text)).toEqual([
      "foo",
      "Label",
      "[undef]",
    ]);

    // 14. [P2-17] Escaped `\$$...$$` does not mis-match inner `$...$` as inline math
    expect(formatPanguSpacing("\\$$中文123$$").text).toBe("\\$$中文 123$$");
    expect(preprocessWikiLinks("\\$$[[RealWiki]]$$")).toBe(
      "\\$$[RealWiki](folio-wikilink://RealWiki)$$",
    );
    expect(extractMarkdownLinksAndImages("\\$$[[RealWiki]]$$").map((r) => r.target)).toEqual([
      "RealWiki",
    ]);
    expect(extractMarkdownLinksAndImages("\\\\$$[[MathWiki]]$$")).toEqual([]);

    // 15. [P2-18] Backslash-escaped parens `\)` and angle-bracket `)` / quoted `)` titles in link destinations
    expect(extractMarkdownLinksAndImages("[doc](a\\)b.md) and [doc2](<c)d.md>)").map((r) => r.target)).toEqual([
      "a)b.md",
      "c)d.md",
    ]);
    expect(preprocessWikiLinks("[ [[NoWiki]] ](a\\)b.md)")).toBe("[ [[NoWiki]] ](a\\)b.md)");
    expect(formatPanguSpacing('[中文1](https://a.com/x\\)y "中文2 ) end")').text).toBe(
      '[中文 1](https://a.com/x\\)y "中文2 ) end")',
    );
    expect(stripMarkdownHeadingInline('[Docs](a\\)b.md) and [Link](<x)y.md> "a ) b")')).toBe(
      "Docs and Link",
    );

    // 16. [P2-19] preprocessWikiLinks protects `[[...]]` inside defined reference link labels
    const defRefWiki = "[ [[W]] ][id] and [ [[W2]] ][missing]\n\n[id]: https://example.com";
    const defRefOut = preprocessWikiLinks(defRefWiki);
    expect(defRefOut).toContain("[ [[W]] ][id]");
    expect(defRefOut).toContain("[ [W2](folio-wikilink://W2) ][missing]");

    // 17. [P2-20] Linear O(n) handling of repeated unclosed `<!--` and `~~`, plus escaped `\~~` in headings
    const tComment0 = performance.now();
    const evilComments = `x ${"<!--".repeat(8000)} [[X]] 中文123`;
    expect(extractMarkdownLinksAndImages(evilComments).map((r) => r.target)).toEqual(["X"]);
    expect(preprocessWikiLinks(evilComments)).toContain("[X](folio-wikilink://X)");
    expect(formatPanguSpacing(evilComments).text).toContain("中文 123");
    expect(performance.now() - tComment0).toBeLessThan(100);

    const tTilde0 = performance.now();
    expect(stripMarkdownHeadingInline("\\~~not~~ and ~~yes~~")).toBe("~~not~~ and yes");
    expect(stripMarkdownHeadingInline("~~a ".repeat(4000)).length).toBeGreaterThan(10000);
    expect(performance.now() - tTilde0).toBeLessThan(50);

    // 18. [P2-21] exportDoc quote-aware <img> alt in TOC & skips Mermaid <foreignObject> headings
    const expHtml = buildStandaloneHtmlDocument(
      "ExportTest",
      '<h1><img src="x.png" alt="Logo" title="a > b"> Title</h1>' +
        '<div class="md-mermaid-canvas"><svg><foreignObject><h2>Mermaid Leak</h2></foreignObject></svg></div>' +
        "<svg><foreignObject><h3>Raw SVG Leak</h3></foreignObject></svg>" +
        "<h2>Real Part</h2>",
    );
    const expToc = expHtml.match(/<aside class="folio-toc"[\s\S]*?<\/aside>/)?.[0] ?? "";
    expect(expToc).toContain(">Logo Title</a>");
    expect(expToc).toContain(">Real Part</a>");
    expect(expToc).not.toContain("Mermaid Leak");
    expect(expToc).not.toContain("Raw SVG Leak");
    expect(expToc).not.toContain("b&quot;&gt;");
    expect(expToc).not.toContain('b">');
    expect(expHtml).toContain("<h2>Mermaid Leak</h2>");

    // 19. [P2-22] rehypeGithubAlerts does NOT convert backslash-escaped `> \[!NOTE]` or `> [!NOTE\]` into an alert box
    const renderAlertMd = (md: string) =>
      render(
        createElement(
          ReactMarkdown,
          { remarkPlugins: [remarkGfm], rehypePlugins: [rehypeGithubAlerts as never] },
          md,
        ),
      );
    const escLeft = renderAlertMd("> \\[!NOTE]\n> escaped left bracket");
    expect(escLeft.container.querySelector("blockquote[data-alert]")).toBeNull();
    expect(escLeft.container.querySelector("blockquote")?.textContent).toContain("[!NOTE]");
    escLeft.unmount();

    const escRight = renderAlertMd("> [!NOTE\\]\n> escaped right bracket");
    expect(escRight.container.querySelector("blockquote[data-alert]")).toBeNull();
    escRight.unmount();

    const escBang = renderAlertMd("> [\\!NOTE]\n> escaped bang");
    expect(escBang.container.querySelector("blockquote[data-alert]")).toBeNull();
    escBang.unmount();

    const realAlert = renderAlertMd("> [!NOTE]\n> body with \\*escaped\\* text");
    expect(realAlert.container.querySelector("blockquote")?.getAttribute("data-alert")).toBe(
      "note",
    );
    realAlert.unmount();

    const hardbreakAlert = renderAlertMd("> [!WARNING]  \n> hardbreak body");
    expect(hardbreakAlert.container.querySelector("blockquote")?.getAttribute("data-alert")).toBe(
      "warning",
    );
    hardbreakAlert.unmount();
  });

  it("hardens Round-16 Markdown/CommonMark/Pangu/Table/Export audit (16 linear-time & remark-parity fixes)", () => {
    // 1. [P1-7] exportDoc injectHtmlHeadingIdsAndToc strictly O(n) on unclosed heading tags
    const tH1 = performance.now();
    const unclosedH1 = `${"<h1>".repeat(10000)}<h2>Real One</h2><h3>Real Two</h3>`;
    const exportedH1 = buildStandaloneHtmlDocument("UnclosedH1", unclosedH1);
    expect(performance.now() - tH1).toBeLessThan(400);
    expect(exportedH1).toContain('href="#real-one"');
    expect(exportedH1).toContain('href="#real-two"');

    // 2. [P1-8] Escaped `\$$` advances by +1 (not +2), matching remark-math v6
    expect(preprocessWikiLinks("\\$$[[RealWiki]]$$")).toBe(
      "\\$$[RealWiki](folio-wikilink://RealWiki)$$",
    );
    expect(extractMarkdownLinksAndImages("\\$$[[RealWiki]]$$").map((r) => r.target)).toEqual([
      "RealWiki",
    ]);
    expect(preprocessWikiLinks("Text \\$$[[Note]]$ and $$y$$")).toBe(
      "Text \\$$[[Note]]$ and $$y$$",
    );
    expect(extractMarkdownLinksAndImages("Text \\$$[[Note]]$ and $$y$$")).toEqual([]);
    expect(formatPanguSpacing("Text \\$$中文123$ and $$y$$").text).toBe(
      "Text \\$$中文123$ and $$y$$",
    );
    expect(formatPanguSpacing("Text \\$$中文123$ 和中文456 and $$y$$").text).toBe(
      "Text \\$$中文123$ 和中文 456 and $$y$$",
    );

    // 3. [P1-9] advanceDisplayMathState supports remark-math v6 `$$ meta`, `$$$` fences, and `$$x$$\n===` Setext H1
    const metaMathDoc = "$$ eq1\n# Not heading\n...\n$$\n# Real heading";
    expect(extractMarkdownHeadingsCore(metaMathDoc).map((h) => [h.level, h.text])).toEqual([
      [1, "Real heading"],
    ]);
    const tripleMathDoc = "$$$\n# Inside\n$$\n# Still inside\n$$$\n# Real";
    expect(extractMarkdownHeadingsCore(tripleMathDoc).map((h) => [h.level, h.text])).toEqual([
      [1, "Real"],
    ]);
    const inlineMathSetextDoc = "$$x$$\n===";
    expect(extractMarkdownHeadingsCore(inlineMathSetextDoc).map((h) => [h.level, h.text])).toEqual([
      [1, "$$x$$"],
    ]);

    // 4. [P1-10] List-nested HTML blocks/comments/display-math inside blockquotes track innerMinIndent
    const bqListHtml1 = "> - <div>\n>   inside\n> [real](./a.md)";
    expect(extractMarkdownLinksAndImages(bqListHtml1).map((r) => r.target)).toEqual(["./a.md"]);
    const bqListComment = "> - <!--\n>   inside\n> [real](./a.md)";
    expect(extractMarkdownLinksAndImages(bqListComment).map((r) => r.target)).toEqual(["./a.md"]);
    const bqListHtml2 = "> - l1\n>   <div>\n>   [fake](./f.md)\n> [real](./r.md)";
    expect(extractMarkdownLinksAndImages(bqListHtml2).map((r) => r.target)).toEqual(["./r.md"]);
    const bqListMath = "> - l1\n>   $$\n>   [fake](./f.md)\n> [real](./r.md)";
    expect(extractMarkdownLinksAndImages(bqListMath).map((r) => r.target)).toEqual(["./r.md"]);
    const bqDeepListHtml = "> - l1\n>   - l2\n>     <div>\n>     [fake](./f.md)\n>   [real](./r.md)";
    expect(extractMarkdownLinksAndImages(bqDeepListHtml).map((r) => r.target)).toEqual(["./r.md"]);

    // 5. [P1-11] Strictly O(n) list-marker peeling on adversarial repeated markers
    const evilMarkers = `${"- ".repeat(8000)}x`;
    const tPeel = performance.now();
    expect(formatPanguSpacing(evilMarkers).text).toBe(evilMarkers);
    expect(extractMarkdownLinksAndImages(evilMarkers)).toEqual([]);
    expect(preprocessWikiLinks(evilMarkers)).toBe(evilMarkers);
    expect(extractMarkdownHeadingsCore(evilMarkers)).toEqual([]);
    expect(toggleTaskListCheckbox(evilMarkers, 0)).toBe(evilMarkers);
    expect(performance.now() - tPeel).toBeLessThan(500);

    // 6. [P1-12] Strictly O(n) parenthesized link titles (CommonMark §6.3 forbids unescaped `(`)
    const evilParenTitles = "[a](b (c ".repeat(8000);
    const tTitle = performance.now();
    expect(extractMarkdownLinksAndImages(evilParenTitles)).toEqual([]);
    expect(preprocessWikiLinks(evilParenTitles)).toBe(evilParenTitles);
    expect(formatPanguSpacing(evilParenTitles).text).toBe(evilParenTitles);
    expect(stripMarkdownHeadingInline(evilParenTitles)).toBe(evilParenTitles.trim());
    expect(performance.now() - tTitle).toBeLessThan(500);

    // 7. [P1-13] Indented code blocks inside blockquotes are skipped across all scanners
    const bqCodeDoc = [
      ">     中文123 [fake](./f.md) [[FakeWiki]]",
      ">     - [ ] fake task",
      "",
      "> para",
      ">",
      ">     中文456 [fake2](./f2.md) [[FakeWiki2]]",
      "",
      "- >     中文789 [fake3](./f3.md) [[FakeWiki3]]",
      "",
      "> - item",
      ">",
      ">       中文000 [fake4](./f4.md) [[FakeWiki4]]",
      "",
      "> [real](./real.md) [[RealWiki]] 中文999",
      "> - [ ] real task",
    ].join("\n");
    expect(extractMarkdownLinksAndImages(bqCodeDoc).map((r) => r.target)).toEqual([
      "./real.md",
      "RealWiki",
    ]);
    const bqCodeWiki = preprocessWikiLinks(bqCodeDoc);
    expect(bqCodeWiki).toContain("[[FakeWiki]]");
    expect(bqCodeWiki).toContain("[[FakeWiki2]]");
    expect(bqCodeWiki).toContain("[[FakeWiki3]]");
    expect(bqCodeWiki).toContain("[[FakeWiki4]]");
    expect(bqCodeWiki).toContain("[RealWiki](folio-wikilink://RealWiki)");
    const bqCodePangu = formatPanguSpacing(bqCodeDoc).text;
    expect(bqCodePangu).toContain(">     中文123");
    expect(bqCodePangu).toContain(">     中文456");
    expect(bqCodePangu).toContain("- >     中文789");
    expect(bqCodePangu).toContain(">       中文000");
    expect(bqCodePangu).toContain("中文 999");
    const bqCodeTask = toggleTaskListCheckbox(bqCodeDoc, 0);
    expect(bqCodeTask).toContain(">     - [ ] fake task");
    expect(bqCodeTask).toContain("> - [x] real task");

    // 8. [P1-14] CommonMark §5.2: `2.` and empty list markers cannot interrupt paragraphs
    const nonIntOrdered = "Para\n2. not a list\n\n    中文123 [fake](./a.md) [[Fake]]\n    - [ ] fake task";
    expect(extractMarkdownLinksAndImages(nonIntOrdered)).toEqual([]);
    expect(preprocessWikiLinks(nonIntOrdered)).toContain("[[Fake]]");
    expect(formatPanguSpacing(nonIntOrdered).text).toContain("    中文123");
    expect(toggleTaskListCheckbox(nonIntOrdered, 0)).toBe(nonIntOrdered);

    const nonIntEmptyStar = "Para\n*\n\n    中文123";
    expect(formatPanguSpacing(nonIntEmptyStar).text).toBe("Para\n*\n\n    中文123");

    expect(toggleTaskListCheckbox("Para\n2. [ ] not a task", 0)).toBe("Para\n2. [ ] not a task");
    expect(toggleTaskListCheckbox("Para\n-\n  [ ] not a task\n- [ ] real task", 0)).toBe(
      "Para\n-\n  [ ] not a task\n- [x] real task",
    );
    expect(toggleTaskListCheckbox("1. item\n2. [ ] sibling real task", 0)).toBe(
      "1. item\n2. [x] sibling real task",
    );

    // 9. [P1-15] formatPanguSpacing protects non-HTTP autolinks, GFM `www.`, nested brackets & parens
    expect(
      formatPanguSpacing(
        "参考<ftp://example.com/文档v2>和<mailto:user@example.com>与<tel:+86-123>及<user@example.com>中文123",
      ).text,
    ).toBe(
      "参考<ftp://example.com/文档v2>和<mailto:user@example.com>与<tel:+86-123>及<user@example.com>中文 123",
    );
    expect(formatPanguSpacing("访问www.example.com/文档v2测试").text).toBe(
      "访问www.example.com/文档v2测试",
    );
    expect(formatPanguSpacing("访问 www.example.com/文档v2测试 和中文123").text).toBe(
      "访问 www.example.com/文档v2测试 和中文 123",
    );
    expect(formatPanguSpacing("[see [[文档v2]]](./目标v2.md)").text).toBe(
      "[see [[文档 v2]]](./目标v2.md)",
    );
    expect(formatPanguSpacing("[中文123](./文档(a(b))v2.md)").text).toBe(
      "[中文 123](./文档(a(b))v2.md)",
    );

    // 10. [P1-16] `a | b\n- | -` is paragraph + bullet list, NOT a GFM table
    expect(findMarkdownTableAtOffset("a | b\n- | -", 0)).toBeNull();
    expect(formatAllMarkdownTables("a | b\n- | -")).toEqual({
      text: "a | b\n- | -",
      formattedCount: 0,
    });
    expect(findMarkdownTableAtOffset("a | b\n- |-", 0)).toBeNull();
    expect(findMarkdownTableAtOffset("a | b\n-|-", 0)).not.toBeNull();
    expect(findMarkdownTableAtOffset("a | b\n-- | --", 0)).not.toBeNull();
    expect(findMarkdownTableAtOffset("a | b\n:- | -", 0)).not.toBeNull();
    expect(findMarkdownTableAtOffset("| a | b |\n| - | - |", 0)).not.toBeNull();

    // 11. [P1-17] Newline-split tasks nested >=2 list levels inside a blockquote
    const deepBqSplit = [
      "> - l1",
      ">",
      ">   - l2",
      ">",
      ">     -",
      ">       [ ] deep real split task",
    ].join("\n");
    expect(toggleTaskListCheckbox(deepBqSplit, 0)).toContain(">       [x] deep real split task");
    expect(toggleTaskListCheckboxAtLine(deepBqSplit, 5)).toContain(">       [x] deep real split task");
    expect(toggleTaskListCheckboxAtLine(deepBqSplit, 6)).toContain(">       [x] deep real split task");

    const veryDeepSplit = [
      "- > - l1",
      "  >",
      "  >   - l2",
      "  >",
      "  >     -",
      "  >       [ ] very deep split",
    ].join("\n");
    expect(toggleTaskListCheckbox(veryDeepSplit, 0)).toContain("  >       [x] very deep split");
    expect(toggleTaskListCheckboxAtLine(veryDeepSplit, 5)).toContain("  >       [x] very deep split");
    expect(toggleTaskListCheckboxAtLine(veryDeepSplit, 6)).toContain("  >       [x] very deep split");

    // 12. [P1-18] stripMarkdownHeadingInline & insertOrUpdateMarkdownToc (5 fixes)
    expect(stripMarkdownHeadingInline("$[a](b)$ $f[i][j]$ $![alt](img.png)$")).toBe(
      "$[a](b)$ $f[i][j]$ $![alt](img.png)$",
    );
    expect(stripMarkdownHeadingInline("[see [[Note]]][id]", new Set(["id"]))).toBe("see Note");
    expect(insertOrUpdateMarkdownToc("## Path `C:\\`").text).toContain("- [Path C:\\\\](#path-c)");
    expect(stripMarkdownHeadingInline("[[a [[b]]")).toBe("[[a b");
    const tWikiHeading = performance.now();
    expect(stripMarkdownHeadingInline("[[a ".repeat(8000)).length).toBeGreaterThan(20000);
    expect(performance.now() - tWikiHeading).toBeLessThan(250);
    expect(stripMarkdownHeadingInline("~one~ and ~~two~~ and ~~~three~~~ and \\~esc~")).toBe(
      "one and two and ~~~three~~~ and ~esc~",
    );

    // 13. [P1-19] Single-dollar inline math with boundary spaces (`$ x + y $`) per remark-math v6
    expect(preprocessWikiLinks("See $ a [[Note]] b $ end")).toBe("See $ a [[Note]] b $ end");
    expect(extractMarkdownLinksAndImages("See $ a [[Note]] b $ end")).toEqual([]);
    expect(formatPanguSpacing("中文$ a + 中文b $测试").text).toBe("中文$ a + 中文b $测试");
    expect(stripMarkdownHeadingInline("Math $ [a](b) $ end")).toBe("Math $ [a](b) $ end");
    expect(
      extractMarkdownLinksAndImages("Text $ a <!-- b $\n[[Visible]]\n-->").map((r) => r.target),
    ).toEqual(["Visible"]);

    // 14. [P2-10] Type-6/7 HTML blocks skip multiline comments/<script>/<style> & extract multiline <img> (both inside <figure> & standalone)
    const multilineImgDoc = [
      "<figure>",
      "<!--",
      '<img src="./commented.png">',
      "-->",
      "<script>",
      'const s = \'<img src="./scripted.png">\';',
      "</script>",
      "<style>",
      '/* <img src="./styled.png"> */',
      "</style>",
      "<img",
      '  src="./multiline.png"',
      '  alt="hi">',
      "</figure>",
      "",
      "<img",
      '  src="./standalone.png"',
      '  alt="see [[NotWiki]]">',
      "",
      "[[AfterImg]]",
    ].join("\n");
    const extractedMulti = extractMarkdownLinksAndImages(multilineImgDoc);
    expect(extractedMulti.map((r) => [r.kind, r.target, r.line])).toEqual([
      ["image", "./multiline.png", 11],
      ["image", "./standalone.png", 16],
      ["wikilink", "AfterImg", 20],
    ]);
    const tUnclosedImg = performance.now();
    expect(extractMarkdownLinksAndImages("<img\n".repeat(10000))).toEqual([]);
    expect(performance.now() - tUnclosedImg).toBeLessThan(500);

    // 15. [P2-11] Reference-def unescaping, empty `[a](<>)`, and commented/math inner images
    expect(
      extractMarkdownLinksAndImages("[a]: ./doc\\)1.md\n\n[a]").map((r) => r.target),
    ).toEqual(["./doc)1.md"]);
    expect(extractMarkdownLinksAndImages("[a](<>)")).toEqual([]);
    expect(
      extractMarkdownLinksAndImages(
        "[hi <!-- ![fake](./fake.png) --> $![fake2](./fake2.png)$](./real.md)",
      ).map((r) => r.target),
    ).toEqual(["./real.md"]);

    // 16. [P2-12] stripCommonMarkEmphasis strictly O(n) via CommonMark §6.2 openersBottom
    const tEmph = performance.now();
    const evilEmph = "*a ".repeat(10000) + "b_ ".repeat(10000);
    expect(stripMarkdownHeadingInline(evilEmph).length).toBeGreaterThan(50000);
    expect(performance.now() - tEmph).toBeLessThan(200);
  });

  it("hardens Round-17 Partition-5 Markdown/CommonMark/Pangu/Tables/Popover audit (12 linear-time & remark-parity fixes)", () => {
    // 1. [P1-9] Multiline <img> lookahead: linear O(n) timing, no false-skip on unclosed `<img bad`, trailing blockquote & list-bq <img>
    const tImg0 = performance.now();
    const repeatedMultiImg = '<img\n  src="a.png">\n'.repeat(4000);
    const extracted4000 = extractMarkdownLinksAndImages(repeatedMultiImg);
    expect(performance.now() - tImg0).toBeLessThan(400);
    expect(extracted4000).toHaveLength(4000);
    expect(extracted4000[0].target).toBe("a.png");

    const unclosedThenRealImg = '<img bad\n<img\n  src="./real.png"\n  alt="ok">';
    expect(extractMarkdownLinksAndImages(unclosedThenRealImg).map((r) => r.target)).toEqual([
      "./real.png",
    ]);

    const unclosedQuoteThenRealImg = '<img bad="unclosed\n<img\n  src="./real2.png"\n  alt="ok">';
    expect(extractMarkdownLinksAndImages(unclosedQuoteThenRealImg).map((r) => r.target)).toEqual([
      "./real2.png",
    ]);

    const bqTwoMultiImg = '> <img\n>   src="./first.png"> <img\n>   src="./second.png">';
    expect(extractMarkdownLinksAndImages(bqTwoMultiImg).map((r) => [r.target, r.line])).toEqual([
      ["./first.png", 1],
      ["./second.png", 2],
    ]);

    const listBqMultiImg = '- > <img\n  >   src="./lbq.png"\n  >   alt="ok">';
    expect(extractMarkdownLinksAndImages(listBqMultiImg).map((r) => [r.target, r.line])).toEqual([
      ["./lbq.png", 1],
    ]);

    const listBqTwoMultiImg = '- > <img\n  >   src="./f1.png"> <img\n  >   src="./f2.png">';
    expect(extractMarkdownLinksAndImages(listBqTwoMultiImg).map((r) => r.target)).toEqual([
      "./f1.png",
      "./f2.png",
    ]);

    // 2. [P1-10] List-prefixed blockquote (`- > text` / `1. > text`) followed by `===`/`---` never emits fake Setext headings
    expect(extractMarkdownHeadingsCore("- > text\n===")).toEqual([]);
    expect(extractMarkdownHeadingsCore("1. > text\n---")).toEqual([]);
    expect(extractMarkdownHeadingsCore("- > - nested\n===")).toEqual([]);
    // Meanwhile non-interrupting `2. > text` after a paragraph stays a paragraph line -> valid Setext H1
    expect(extractMarkdownHeadingsCore("Para\n2. > text\n===").map((h) => [h.level, h.text])).toEqual([
      [1, "Para 2. > text"],
    ]);

    // 3. [P1-11] Fenced code block inside a blockquote-nested list preserves `indentState.bqStates` across all scanners
    const bqListFenceDoc = [
      "> - l1",
      ">   ```js",
      ">   code",
      ">   ```",
      ">     [real](./a.md) [[RealWiki]] 中文123",
      ">     - [ ] real task",
    ].join("\n");
    expect(extractMarkdownLinksAndImages(bqListFenceDoc).map((r) => r.target)).toEqual([
      "./a.md",
      "RealWiki",
    ]);
    expect(preprocessWikiLinks(bqListFenceDoc)).toContain("[RealWiki](folio-wikilink://RealWiki)");
    expect(formatPanguSpacing(bqListFenceDoc).text).toContain("中文 123");
    expect(toggleTaskListCheckbox(bqListFenceDoc, 0)).toContain(">     - [x] real task");
    expect(toggleTaskListCheckboxAtLine(bqListFenceDoc, 6)).toContain(">     - [x] real task");

    // 6-space indent inside `> - l1` after the fence is STILL indented code (`2 + 4 = 6`)
    const bqListFenceCodeAfter = [
      "> - l1",
      ">   ```js",
      ">   code",
      ">   ```",
      ">       [fake](./f.md) [[FakeWiki]] 中文123",
    ].join("\n");
    expect(extractMarkdownLinksAndImages(bqListFenceCodeAfter)).toEqual([]);
    expect(formatPanguSpacing(bqListFenceCodeAfter).text).toContain("中文123");

    // 4. [P1-12] Non-interrupting `2. ```js` (CommonMark §5.2) does NOT open a bogus fenced code block
    const nonIntFenceTop = "Para\n2. ```js\n[real](./a.md) [[RealWiki]] 中文123\n# Real Heading";
    expect(isLineIndexInsideFence(nonIntFenceTop.split("\n"), 2)).toBe(false);
    expect(extractMarkdownLinksAndImages(nonIntFenceTop).map((r) => r.target)).toEqual([
      "./a.md",
      "RealWiki",
    ]);
    expect(formatPanguSpacing(nonIntFenceTop).text).toContain("中文 123");
    expect(extractMarkdownHeadingsCore(nonIntFenceTop).map((h) => h.text)).toEqual(["Real Heading"]);

    const nonIntFenceBq = "> Para\n> 2. ```js\n> [real](./a.md) [[RealWiki]] 中文123";
    expect(isLineIndexInsideFence(nonIntFenceBq.split("\n"), 2)).toBe(false);
    expect(extractMarkdownLinksAndImages(nonIntFenceBq).map((r) => r.target)).toEqual([
      "./a.md",
      "RealWiki",
    ]);
    expect(formatPanguSpacing(nonIntFenceBq).text).toContain("中文 123");

    const nonIntFenceList = "- Para\n  2. ```js\n  [real](./a.md) [[RealWiki]] 中文123";
    expect(isLineIndexInsideFence(nonIntFenceList.split("\n"), 2)).toBe(false);
    expect(extractMarkdownLinksAndImages(nonIntFenceList).map((r) => r.target)).toEqual([
      "./a.md",
      "RealWiki",
    ]);
    expect(formatPanguSpacing(nonIntFenceList).text).toContain("中文 123");

    // Interrupting `1. ```js` and standalone `updateFenceState` (no indentState) STILL open fences
    expect(isLineIndexInsideFence(["Para", "1. ```js", "   code", "   ```"], 2)).toBe(true);
    expect(updateFenceState("2. ```js", createFenceState())).toBe(true);

    // 5. [P1-13] Lazy Type-7 HTML tag after blockquote paragraph (`> para\n<span>`) does NOT swallow following blocks
    const lazyType7Doc = [
      "> para",
      "<span>",
      "# Real Heading",
      "- [ ] real task",
      "[real](./a.md) [[RealWiki]] 中文123",
    ].join("\n");
    expect(extractMarkdownHeadingsCore(lazyType7Doc).map((h) => [h.level, h.text])).toEqual([
      [1, "Real Heading"],
    ]);
    expect(extractMarkdownLinksAndImages(lazyType7Doc).map((r) => r.target)).toEqual([
      "./a.md",
      "RealWiki",
    ]);
    expect(preprocessWikiLinks(lazyType7Doc)).toContain("[RealWiki](folio-wikilink://RealWiki)");
    expect(formatPanguSpacing(lazyType7Doc).text).toContain("中文 123");
    expect(toggleTaskListCheckbox(lazyType7Doc, 0)).toContain("- [x] real task");
    expect(toggleTaskListCheckboxAtLine(lazyType7Doc, 4)).toContain("- [x] real task");

    // 6. [P1-14] Empty list item followed by blank line (`-\n\n    ...`) closes the empty list item (CommonMark §5.2 Rule #3)
    const emptyListBlankDoc = "-\n\n    [fake](./f.md) [[FakeWiki]] 中文123\n    - [ ] fake task";
    expect(extractMarkdownLinksAndImages(emptyListBlankDoc)).toEqual([]);
    expect(preprocessWikiLinks(emptyListBlankDoc)).toBe(emptyListBlankDoc);
    expect(formatPanguSpacing(emptyListBlankDoc).text).toBe(emptyListBlankDoc);
    expect(toggleTaskListCheckbox(emptyListBlankDoc, 0)).toBe(emptyListBlankDoc);
    expect(toggleTaskListCheckboxAtLine(emptyListBlankDoc, 4)).toBe(emptyListBlankDoc);

    const emptyListBlankTable = "-\n\n    | a | b |\n    | - | - |";
    expect(findMarkdownTableAtOffset(emptyListBlankTable, 8)).toBeNull();
    expect(formatAllMarkdownTables(emptyListBlankTable)).toEqual({
      text: emptyListBlankTable,
      formattedCount: 0,
    });

    const emptyOrderedBlank = "1.\n\n    [fake](./f.md) [[FakeWiki]] 中文123";
    expect(extractMarkdownLinksAndImages(emptyOrderedBlank)).toEqual([]);
    expect(formatPanguSpacing(emptyOrderedBlank).text).toBe(emptyOrderedBlank);

    const emptyBqBlank = "> -\n>\n>     [fake](./f.md) [[FakeWiki]] 中文123";
    expect(extractMarkdownLinksAndImages(emptyBqBlank)).toEqual([]);
    expect(formatPanguSpacing(emptyBqBlank).text).toBe(emptyBqBlank);

    // Non-empty list item followed by blank line + 4-space continuation stays inside the list item
    const nonEmptyListBlank = "-\n  item\n\n    [real](./r.md) [[RealWiki]] 中文123";
    expect(extractMarkdownLinksAndImages(nonEmptyListBlank).map((r) => r.target)).toEqual([
      "./r.md",
      "RealWiki",
    ]);
    expect(formatPanguSpacing(nonEmptyListBlank).text).toContain("中文 123");

    // 7. [P1-15] formatPanguSpacing & preprocessWikiLinks preserve attributes inside multiline inline HTML tags
    const multiImgTag = '<img\n  src="./中文v2.png"\n  alt="see [[NotWiki]]">';
    expect(formatPanguSpacing(multiImgTag).text).toBe(multiImgTag);
    expect(preprocessWikiLinks(multiImgTag)).toBe(multiImgTag);
    expect(extractMarkdownLinksAndImages(multiImgTag).map((r) => [r.kind, r.target])).toEqual([
      ["image", "./中文v2.png"],
    ]);

    const multiATag = '<a\n  href="./中文v2.md">中文123</a>';
    expect(formatPanguSpacing(multiATag).text).toBe('<a\n  href="./中文v2.md">中文 123</a>');
    const multiAWiki = '<a\n  href="./中文v2.md"\n  title="[[NotWiki]]">[[RealWiki]]</a>';
    expect(preprocessWikiLinks(multiAWiki)).toBe(
      '<a\n  href="./中文v2.md"\n  title="[[NotWiki]]">[RealWiki](folio-wikilink://RealWiki)</a>',
    );
    expect(extractMarkdownLinksAndImages(multiAWiki).map((r) => r.target)).toEqual(["RealWiki"]);

    const tUnclosedTag0 = performance.now();
    const evilUnclosedTags = `${"<img\n".repeat(6000)}中文123 [[RealWiki]]`;
    expect(formatPanguSpacing(evilUnclosedTags).text).toContain("中文 123");
    expect(preprocessWikiLinks(evilUnclosedTags)).toContain("[RealWiki](folio-wikilink://RealWiki)");
    expect(performance.now() - tUnclosedTag0).toBeLessThan(400);

    // 8. [P2-16] toggleTaskListCheckbox: indented continuations, split empty-line tasks, and tab checkboxes
    expect(toggleTaskListCheckbox("- [ ]\n    cont", 0)).toBe("- [x]\n    cont");
    expect(toggleTaskListCheckbox("10. [ ]\n    cont", 0)).toBe("10. [x]\n    cont");
    expect(toggleTaskListCheckbox("100. [ ]\n     cont", 0)).toBe("100. [x]\n     cont");
    expect(toggleTaskListCheckbox("-\n  [ ]\n  cont", 0)).toBe("-\n  [x]\n  cont");
    expect(toggleTaskListCheckbox("> -\n>   [ ]\n>   cont", 0)).toBe("> -\n>   [x]\n>   cont");
    expect(toggleTaskListCheckbox("-\n  [ ]\n\n  not cont", 0)).toBe("-\n  [ ]\n\n  not cont");
    expect(toggleTaskListCheckbox("- [\t] task", 0)).toBe("- [x] task");
    expect(toggleTaskListCheckboxAtLine("- [\t] task", 1)).toBe("- [x] task");
    expect(toggleTaskListCheckbox("-\n  [\t] task", 0)).toBe("-\n  [x] task");

    // 9. [P2-17] Inline math vs code-span left-to-right precedence & multiline inline math
    const mathBeforeTick = "$a `b$ [real](./r.md) [[RealWiki]] 中文123 c`";
    expect(extractMarkdownLinksAndImages(mathBeforeTick).map((r) => r.target)).toEqual([
      "./r.md",
      "RealWiki",
    ]);
    expect(preprocessWikiLinks(mathBeforeTick)).toBe(
      "$a `b$ [real](./r.md) [RealWiki](folio-wikilink://RealWiki) 中文123 c`",
    );
    expect(formatPanguSpacing(mathBeforeTick).text).toBe(
      "$a `b$ [real](./r.md) [[RealWiki]] 中文 123 c`",
    );

    const tickBeforeMath = "`a $b` [real](./r.md) [[RealWiki]] 中文123 $c$";
    expect(extractMarkdownLinksAndImages(tickBeforeMath).map((r) => r.target)).toEqual([
      "./r.md",
      "RealWiki",
    ]);
    expect(formatPanguSpacing(tickBeforeMath).text).toBe(
      "`a $b` [real](./r.md) [[RealWiki]] 中文 123 $c$",
    );

    const multiInlineMath = "$a +\n[notlink](./a.md) [[NotWiki]] 中文1 +\nb$ [real](./r.md) [[RealWiki]] 中文2";
    expect(extractMarkdownLinksAndImages(multiInlineMath).map((r) => r.target)).toEqual([
      "./r.md",
      "RealWiki",
    ]);
    expect(preprocessWikiLinks(multiInlineMath)).toBe(
      "$a +\n[notlink](./a.md) [[NotWiki]] 中文1 +\nb$ [real](./r.md) [RealWiki](folio-wikilink://RealWiki) 中文2",
    );
    expect(formatPanguSpacing(multiInlineMath).text).toBe(
      "$a +\n[notlink](./a.md) [[NotWiki]] 中文1 +\nb$ [real](./r.md) [[RealWiki]] 中文 2",
    );

    // Unclosed currency `$100` in separate paragraphs stays literal prose
    const currencyParas = "Price $100\nSee [real](./a.md) [[RealWiki]] 中文123\n\nTotal $200";
    expect(extractMarkdownLinksAndImages(currencyParas).map((r) => r.target)).toEqual([
      "./a.md",
      "RealWiki",
    ]);
    expect(formatPanguSpacing(currencyParas).text).toContain("中文 123");

    // Adversarial multiline math timing (distinct `$` run lengths) stays strictly O(n)
    const tMath0 = performance.now();
    const evilDollars = Array.from({ length: 400 }, (_, idx) => "$".repeat((idx % 20) + 1)).join("\n") + "\n\n中文123";
    expect(formatPanguSpacing(evilDollars).text).toContain("中文 123");
    expect(performance.now() - tMath0).toBeLessThan(400);

    // 10. [P2-18] Heading HTML named & numeric character references decode cleanly in Outline & TOC
    expect(stripMarkdownHeadingInline("A &amp; B &lt;C&gt; &#35;1")).toBe("A & B <C> #1");
    expect(slugifyHeading("A &amp; B &lt;C&gt; &#35;1")).toBe("a-b-c-1");
    expect(
      stripMarkdownHeadingInline(
        "&quot;Q&quot; &apos;A&apos; &copy;&reg;&trade; &mdash;&ndash;&hellip; &#123;&#x23;&#x1F600;",
      ),
    ).toBe("\"Q\" 'A' ©®™ —–… {#😀");
    // Out-of-range / zero / surrogate numeric refs -> U+FFFD per CommonMark §2.5; entities inside code/math stay verbatim
    expect(stripMarkdownHeadingInline("&#0; &#xD800; &#x110000; `&amp;` $&amp;$ \\&amp;")).toBe(
      "\uFFFD \uFFFD \uFFFD &amp; $&amp;$ &amp;",
    );
    const entityHeadingDoc = "## A &amp; B &lt;C&gt; &#35;1";
    expect(extractOutlineHeadings(entityHeadingDoc)[0].text).toBe("A & B <C> #1");
    expect(insertOrUpdateMarkdownToc(entityHeadingDoc).text).toContain(
      "- [A & B \\<C> #1](#a-b-c-1)",
    );

    // 11. [P2-19] CommonMark §6.3 nested links & CommonMark §4.7 multiline reference link definition titles
    expect(
      extractMarkdownLinksAndImages("[a [b](./inner.md) c](./outer.md)").map((r) => [r.kind, r.target]),
    ).toEqual([["link", "./inner.md"]]);
    expect(
      extractMarkdownLinksAndImages("[![img](./a.png)](./link.md)").map((r) => [r.kind, r.target]),
    ).toEqual([
      ["image", "./a.png"],
      ["link", "./link.md"],
    ]);
    expect(
      extractMarkdownLinksAndImages("[a `[b](./inner.md)` c](./outer.md)").map((r) => r.target),
    ).toEqual(["./outer.md"]);
    expect(
      extractMarkdownLinksAndImages("[a [b][r] c](./outer.md)\n\n[r]: ./inner.md").map((r) => r.target),
    ).toEqual(["./inner.md"]);

    const multiRefDefTitle = [
      "[a]: ./a.md",
      '  "title',
      '  [fake](./f.md) [[FakeWiki]] 中文123"',
      "",
      "[a]",
    ].join("\n");
    expect(extractMarkdownLinksAndImages(multiRefDefTitle).map((r) => r.target)).toEqual(["./a.md"]);
    expect(preprocessWikiLinks(multiRefDefTitle)).toContain('  [fake](./f.md) [[FakeWiki]] 中文123"');
    expect(formatPanguSpacing(multiRefDefTitle).text).toContain(
      '  [fake](./f.md) [[FakeWiki]] 中文123"',
    );

    // Blank line inside multiline ref-def title rejects title & preserves titleless ref-def
    const blankInRefTitle = '[a]: ./a.md\n  "title\n\n  [real](./r.md)"\n\n[a]';
    expect(extractMarkdownLinksAndImages(blankInRefTitle).map((r) => r.target)).toEqual([
      "./r.md",
      "./a.md",
    ]);

    // 12. [P2-10 part] MarkdownEditor Bubble Menu subscribes to folio:dismiss-popovers & guards IME Escape
    const mdEditorSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/editors/MarkdownEditor.tsx"),
      "utf8",
    );
    expect(mdEditorSrc).toContain('window.addEventListener("folio:dismiss-popovers"');
    expect(mdEditorSrc).toContain("if (event.isComposing || event.keyCode === 229) return;");
  });

  it("verifies Round-18 full-repo audit fixes: CRLF regex search, YAML/JSONPath/Schema/Godot, Excel ST_Xstring, Myers diff, log/KV analysis, Markdown footnotes/multiline/export & sandbox parity", () => {
    // 1. [P1] Regex find/replace never tears Windows CRLF pairs (\r\n)
    const crlfDoc = "hello\r\n\r\nworld";
    const blankReplaced = replaceAllInText(crlfDoc, "^\\s*$", "---", { regex: true });
    expect(blankReplaced.content).toBe("hello\r\n---\r\nworld");
    expect(blankReplaced.count).toBe(1);

    const trailingWsDoc = "hello  \r\nworld";
    const trailingReplaced = replaceAllInText(trailingWsDoc, "\\s+$", "", { regex: true });
    expect(trailingReplaced.content).toBe("hello\r\nworld");
    expect(trailingReplaced.count).toBe(1);

    const crlfMatches = findAllMatchesInText("alpha  \r\nbeta  \r\n", "\\s+$", { regex: true });
    expect(crlfMatches.matches[0].text).toBe("  ");
    const singleRep = replaceSingleOccurrence(
      "alpha  \r\nbeta  \r\n",
      "\\s+$",
      crlfMatches.matches[0],
      "",
      { regex: true },
    );
    expect(singleRep).toBe("alpha\r\nbeta  \r\n");

    const rangeRep = replaceAllInRange("aa  \r\nbb  \r\ncc  \r\n", 0, 10, "\\s+$", "", {
      regex: true,
    });
    expect(rangeRep.content).toBe("aa\r\nbb\r\ncc  \r\n");

    // 2. [P1] yamlToJson: anchors/aliases/merge keys, multiline flow, multiline plain scalar, tab in block scalar, strict trailing error
    const anchorYaml = [
      "defaults: &base",
      "  timeout: 30",
      "  retries: 3",
      "service:",
      "  <<: *base",
      "  name: api",
      "  timeout: 60",
    ].join("\n");
    expect(yamlToJson(anchorYaml)).toEqual({
      defaults: { timeout: 30, retries: 3 },
      service: { name: "api", timeout: 60, retries: 3 },
    });

    const multiFlowYaml = "ports: [\n  8080,\n  8443\n]\nhost: localhost";
    expect(yamlToJson(multiFlowYaml)).toEqual({ ports: [8080, 8443], host: "localhost" });

    const multiPlainYaml = "desc: first line\n  second line\nnext: 1";
    expect(yamlToJson(multiPlainYaml)).toEqual({ desc: "first line second line", next: 1 });

    // Tab inside block scalar content must NOT be counted as YAML block indentation
    const tabBlockYaml = "code: |\n  \tindented_line\n  second_line\nnext: 1";
    expect(yamlToJson(tabBlockYaml)).toEqual({
      code: "\tindented_line\nsecond_line\n",
      next: 1,
    });

    // Bad indentation / unconsumed lines must throw instead of silently truncating
    expect(() => yamlToJson("a: 1\n  b: 2\nc: 3")).toThrow();

    // Full URL with `=` in path before `?`
    expect(
      queryStringToJson("https://example.com/v1/items;type=book?page=2&sort=asc"),
    ).toEqual({ page: 2, sort: "asc" });

    // 3. [P2] JSONPath descendant bracket selectors ($..[...]) & === / !== operators
    const store = {
      items: [
        { a: 1, price: 5 },
        { a: 2, price: 15 },
      ],
      nested: { items: [{ a: 1, price: 8 }] },
    };
    expect(evaluateJsonPath(store, "$..[?(@.price < 10)]").value).toEqual([
      { a: 1, price: 5 },
      { a: 1, price: 8 },
    ]);
    expect(evaluateJsonPath(store, "$..[0]").value).toEqual([
      { a: 1, price: 5 },
      { a: 1, price: 8 },
    ]);
    expect(evaluateJsonPath(store.items, "$[?(@.a !== 1)]").value).toEqual([{ a: 2, price: 15 }]);
    expect(evaluateJsonPath(store.items, "$[?(@.a === 1)]").value).toEqual([{ a: 1, price: 5 }]);

    // 4. [P2] JSON Schema boolean schemas (false/true), JSONL malformed-line span sync, streaming extractDeclaredSchemaRef, JSONC inline comment column alignment
    const boolSchema: JsonSchemaObject = {
      type: "object",
      properties: {
        secret: false,
        allowed: true,
        unionVal: { oneOf: [{ type: "string" }, false] },
      },
      patternProperties: { "^_": false },
      $defs: { never: false },
    };
    const boolIssues = validateJsonAgainstSchema(
      '{"secret":"leaked","allowed":123,"unionVal":"ok","_priv":1}',
      { secret: "leaked", allowed: 123, unionVal: "ok", _priv: 1 },
      boolSchema,
    );
    expect(boolIssues.map((i) => i.pointer).sort()).toEqual(["/_priv", "/secret"]);

    const refFalseSchema: JsonSchemaObject = {
      $defs: { never: false },
      properties: { x: { $ref: "#/$defs/never" } },
    };
    expect(validateJsonAgainstSchema('{"x":1}', { x: 1 }, refFalseSchema)).toHaveLength(1);

    // Streaming comment-aware $schema extraction handles JSONC comments without full JSON.parse
    expect(
      extractDeclaredSchemaRef('/* header */\n{\n  // comment\n  "$schema": "./schema.json",\n  "a": 1\n}'),
    ).toBe("./schema.json");

    // JSONC inline block comment preserves 1:1 column offset in syntax diagnostics (incl. modern V8 without position)
    const jsoncInline = '{\n  /* long inline block comment */ "a": @\n}';
    const jsoncDiag = diagnoseJsonSyntax(jsoncInline, "settings.jsonc");
    expect(jsoncDiag?.line).toBe(2);
    expect(jsoncDiag?.column).toBe(40);
    expect(diagnoseJsonSyntax('{"a":1}\n{"b":2}\n{bad')).toMatchObject({ line: 3 });

    // BigInt column coercion preserves lossless sentinel on new rows while keeping regular number fallback
    const bigDoc = parseJsonLossless('[{"order_id":9007199254740993,"amount":10}]');
    const [bigSrc] = discoverJsonTables(bigDoc);
    const bigModel = buildJsonTableModel(bigDoc, bigSrc);
    const orderCol = bigModel.columns.find((c) => c.label === "order_id")!;
    expect(orderCol.hasBigInt).toBe(true);
    const coercedBig = coerceEditedTableValue("9007199254740994", 0, "number", orderCol.hasBigInt);
    expect(coercedBig.ok && unwrapRawBigIntSentinel(coercedBig.value)).toBe("9007199254740994");

    // 5. [P2] Godot playtester `replies` + inline `{zh, en}` & LF CSV writeback & TS reserved type names
    const godotNodes = [
      {
        id: "n1",
        text: { zh: "你好", en: "Hello" },
        replies: [{ text: { zh: "继续", en: "Continue" }, next: "n2" }],
      },
      { id: "n2", text: { zh: "再见", en: "Bye" } },
    ];
    const graph = buildDialogueNodeGraph(godotNodes);
    const n1Target = graph.nodesById.get("n1")!;
    expect(n1Target).toBeDefined();
    const step = extractPlaythroughStep(n1Target, buildLocalizationIndex([]), "zh");
    expect(step?.lines[0]?.text).toBe("你好");
    expect(step?.choices).toHaveLength(1);
    expect(step?.choices[0].labelResolved).toBe("继续");
    expect(step?.choices[0].nextId).toBe("n2");

    const lfCsvRes = updateCsvLocalizationCell("keys,zh,en\nDLG_1,旧,Old\n", {
      keyColumn: "keys",
      code: "DLG_1",
      updates: { zh: "新" },
    });
    expect(lfCsvRes.content).toBe("keys,zh,en\nDLG_1,新,Old\n");
    expect(lfCsvRes.content).not.toContain("\r\n");

    const tsOut = generateTypeScriptFromJson({ record: { id: 1 }, array: { items: [1] }, date: { y: 2026 } });
    expect(tsOut).not.toMatch(/\bexport interface (?:Record|Array|Date)\b/);
    expect(tsOut).toContain("export interface RecordData");

    // 6. [P1/P2] Excel ST_Xstring (_x000D_ / _x005F_), overridden built-in numFmtId, boolean <v>true</v>, emoji sheet title
    const ooxmlZip = zipSync({
      "[Content_Types].xml": strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>'),
      "xl/workbook.xml": strToU8(
        '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="S1" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      ),
      "xl/sharedStrings.xml": strToU8(
        '<?xml version="1.0"?><sst><si><t>Line 1_x000D_&#10;Line 2</t></si><si><t>_x005F_x000D_</t></si></sst>',
      ),
      "xl/styles.xml": strToU8(
        '<?xml version="1.0"?><styleSheet><numFmts count="1"><numFmt numFmtId="14" formatCode="0.00"/></numFmts><cellXfs count="1"><xf numFmtId="14"/></cellXfs></styleSheet>',
      ),
      "xl/worksheets/sheet1.xml": strToU8(
        '<?xml version="1.0"?><worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="b"><v>true</v></c><c r="D1" s="0"><v>45000</v></c></row></sheetData></worksheet>',
      ),
    });
    const parsedWb = parseXlsxBase64(Buffer.from(ooxmlZip).toString("base64"));
    const wbTable = parseCsvTable(parsedWb.sheets[0].csv, false, "zh-CN");
    expect(wbTable.rows[0].column_0).toBe("Line 1\r\nLine 2");
    expect(wbTable.rows[0].column_1).toBe("_x000D_");
    expect(wbTable.rows[0].column_2).toBe("TRUE");
    expect(wbTable.rows[0].column_3).toBe("45000");

    // Writing literal `_x000D_` escapes it to `_x005F_x000D_` and round-trips cleanly
    const rtXlsx = buildXlsxBase64([{ name: "Round", matrix: [["Col"], ["_x000D_"]] }]);
    const rtParsed = parseXlsxBase64(rtXlsx);
    expect(parseCsvTable(rtParsed.sheets[0].csv, true, "zh-CN").rows[0].column_0).toBe("_x000D_");

    // Emoji sheet name truncation never leaves unpaired UTF-16 high surrogate
    const emojiTitle = sanitizeWorksheetTitle(`${"A".repeat(30)}📊extra`);
    expect(Array.from(emojiTitle)).toHaveLength(31);
    expect(/[\uD800-\uDFFF]/.test(emojiTitle.replace(/\p{Extended_Pictographic}/gu, ""))).toBe(false);

    // CSV LF + trailing newline preservation
    const lfCsvTable = parseCsvTable("id,name\n1,Alice\n2,Bob\n", true, "zh-CN");
    expect(
      serializeCsv(lfCsvTable, lfCsvTable.rows, true, ",", {
        newline: "\n",
        trailingNewline: true,
      }),
    ).toBe("id,name\n1,Alice\n2,Bob\n");

    // 7. [P1/P2] BBCode plain-text length, structured log precedence, .properties parser, Myers diff on 4000-line repeated files
    expect(stripGodotBbcodeToPlainText("Press [Shift] or [E] [b]now[/b][lb]1[rb]")).toBe(
      "Press [Shift] or [E] now[1]",
    );
    expect(
      classifyLogLine('{"level":"info","msg":"Cleared previous ERROR counter"}').severity,
    ).toBe("info");
    expect(
      classifyLogLine("2026-12-15 10:00:00 [INFO] Retry succeeded after TimeoutException: 200 OK")
        .severity,
    ).toBe("info");
    expect(
      classifyLogLine('time=2026-12-15 level=debug msg="Ignoring expected Error: EOF"').severity,
    ).toBe("debug");

    const propsParsed = parseKeyValueConfig(
      [
        "db.url:jdbc:mysql://localhost:3306/app?useSSL=false",
        "auth.token:abc123==",
        "welcome.msg = Hello \\",
        "    World\\u0021",
        'export DATABASE_URL="postgres://localhost/db"',
      ].join("\n"),
    );
    const propMap = Object.fromEntries(
      propsParsed.flatMap((s) => s.entries).map((e) => [e.key, e.decodedValue]),
    );
    expect(propMap["db.url"]).toBe("jdbc:mysql://localhost:3306/app?useSSL=false");
    expect(propMap["auth.token"]).toBe("abc123==");
    expect(propMap["welcome.msg"]).toBe("Hello World!");
    expect(propMap["DATABASE_URL"]).toBe("postgres://localhost/db");

    // Myers diff handles 4,000-line repeated files with D=2 edits accurately in milliseconds
    const repeatedBlock = Array.from({ length: 20 }, (_, i) => `  "field_${i}": ${i},`).join("\n");
    const leftRepeated = Array.from({ length: 200 }, () => repeatedBlock).join("\n");
    const rightRepeated = `// inserted header\n${leftRepeated}\n// appended footer`;
    const tDiff0 = performance.now();
    const diffRes = computeSideBySideDiff(leftRepeated, rightRepeated);
    expect(performance.now() - tDiff0).toBeLessThan(200);
    expect(diffRes.added).toBe(2);
    expect(diffRes.removed).toBe(0);
    expect(diffRes.modified).toBe(0);

    // 8. [P0/P1/P2] Markdown footnotes, linked-image orphan protection, multiline code spans, CommonMark headings, WikiLinks, Export, Tasks, Frontmatter, Tables, Pangu
    const fnDoc = [
      "See[^1].",
      "",
      "[^1]: First paragraph.",
      "",
      "    - [ ] Task inside footnote",
      "    Second para with ![img](./assets/used.png) and [[Guide]] 中文123",
    ].join("\n");
    expect(extractMarkdownLinksAndImages(fnDoc).some((r) => r.target === "./assets/used.png")).toBe(
      true,
    );
    expect(preprocessWikiLinks(fnDoc)).toContain("folio-wikilink://Guide");
    expect(formatPanguSpacing(fnDoc).text).toContain("中文 123");
    expect(toggleTaskListCheckbox(fnDoc, 0)).toContain("    - [x] Task inside footnote");

    // Linked image `[View](./assets/arch.png)` must NOT be flagged as orphan asset
    const healthLinkedImg = auditMarkdownDocumentHealth({
      doc: "[View diagram](./assets/arch.png)\n[FTP](ftp://example.com/file)",
      docPath: "D:\\ws\\README.md",
      workspaceRoot: "D:\\ws",
      workspaceTree: [
        { name: "README.md", path: "D:\\ws\\README.md", is_dir: false, extension: "md" },
      ],
      assetsFiles: ["D:\\ws\\assets\\arch.png"],
    });
    expect(healthLinkedImg.orphanAssets).toEqual([]);
    expect(healthLinkedImg.brokenLinks).toEqual([]);

    // Multiline inline code spans stay verbatim across WikiLinks / Link extraction / Pangu
    const mlCodeDoc = "Run `npm install [[NotWiki]] [fake](./nope.md) 中文123\nand continue` then [[RealWiki]]";
    expect(preprocessWikiLinks(mlCodeDoc)).toContain("[[NotWiki]]");
    expect(preprocessWikiLinks(mlCodeDoc)).toContain("folio-wikilink://RealWiki");
    expect(extractMarkdownLinksAndImages(mlCodeDoc).map((r) => r.target)).toEqual(["RealWiki"]);
    expect(formatPanguSpacing(mlCodeDoc).text).toContain("中文123\nand continue`");

    // Multiline inline math/tag interrupts on HTML block, GFM table, footnote def, nested list fence
    expect(
      extractMarkdownLinksAndImages(
        "Price $5 see [[Guide]]\n<div>\nPrice $10\n</div>",
      ).map((r) => r.target),
    ).toEqual(["Guide"]);
    expect(
      extractMarkdownLinksAndImages(
        "- parent\n  - child $5 see [[Lost]]\n    ```js\n    const x = '$10';\n    ```",
      ).map((r) => r.target),
    ).toEqual(["Lost"]);

    // CommonMark headings: list + lazy <span> keeps `# Real Heading`, lazy continuations never make phantom Setext headings
    expect(extractMarkdownHeadingsCore("- item\n<span>\n# Real Heading").map((h) => h.text)).toEqual([
      "Real Heading",
    ]);
    expect(extractMarkdownHeadingsCore("- list item\nlazy continuation\n---")).toEqual([]);
    expect(extractMarkdownHeadingsCore("> quoted paragraph\nlazy continuation\n===")).toEqual([]);
    expect(
      extractMarkdownLinksAndImages("> quoted paragraph\nlazy continuation\n===\n    [link](./a.md)").map(
        (r) => r.target,
      ),
    ).toEqual(["./a.md"]);

    // WikiLink `![[Note]]` not turned into broken image, `[[Doc|Alias\]]` escapes trailing `\`, `./guide/setup` resolves
    expect(preprocessWikiLinks("![[Note]] and [[Doc|Alias\\]]")).toBe(
      "![[Note]] and [Alias\\\\](folio-wikilink://Doc)",
    );
    expect(extractMarkdownLinksAndImages("![[Note]]")).toEqual([]);
    const subTree: FileNode[] = [
      {
        name: "guide",
        path: "D:\\ws\\guide",
        is_dir: true,
        children: [{ name: "setup.md", path: "D:\\ws\\guide\\setup.md", is_dir: false, extension: "md" }],
      },
    ];
    expect(resolveWikiLinkTarget("./guide/setup", subTree)?.name).toBe("setup.md");
    expect(resolveWikiLinkTarget("/guide/setup", subTree)?.name).toBe("setup.md");

    // TOC escapes paired `$` and markdown formatting chars in labels
    const tocMathDoc = "## `$HOME` and `$PATH`\n## `**bold**`";
    const tocMathOut = insertOrUpdateMarkdownToc(tocMathDoc);
    expect(tocMathOut.text).toContain("\\$HOME and \\$PATH");
    expect(tocMathOut.text).toContain("\\*\\*bold\\*\\*");

    // exportDoc: dark-theme @media print resets headings & code, replaces empty id="" without duplicating, styles .md-alert in rich text
    const exportedDark = buildStandaloneHtmlDocument(
      "Dark",
      '<h2 id="">Intro</h2><h2>Body</h2>',
      "dark",
    );
    expect(exportedDark).toContain('<h2 id="intro">Intro</h2>');
    expect(exportedDark).not.toContain('id="" id=');
    expect(exportedDark).toMatch(/@media print\s*\{[\s\S]*h1, h2, h3, h4, h5, h6 \{ color: #14171f;/);
    const richAlert = applyRichTextPresetHtml(
      '<blockquote class="md-alert is-tip"><div class="md-alert-title">Tip</div><p>Hi</p></blockquote>',
      "wechat",
    );
    expect(richAlert).toMatch(/border-left:\s*3\.5px solid (?:#16a34a|rgb\(22,\s*163,\s*74\))/);

    // toggleTaskListCheckbox continuation fixes
    expect(toggleTaskListCheckbox("- [ ]\n      code\n- [ ] second", 1)).toBe(
      "- [ ]\n      code\n- [x] second",
    );
    expect(toggleTaskListCheckbox("> - [ ]\nlazy text\n\n- [ ] second", 1)).toBe(
      "> - [ ]\nlazy text\n\n- [x] second",
    );
    expect(toggleTaskListCheckbox("- [ ]\n<div>\nhi\n</div>\n\n- [ ] real", 0)).toBe(
      "- [ ]\n<div>\nhi\n</div>\n\n- [x] real",
    );

    // Frontmatter block scalar with indented `- bullet` stays string, not array
    const fmRes = extractFrontmatter("---\ndescription: |\n  Intro\n  - bullet\n---\nBody");
    expect(fmRes?.entries[0]).toEqual({ key: "description", value: "Intro - bullet" });

    // GFM table with backtick code span in header & pipe-less body row
    const tbl1 = "```code``` | Col2\n--- | ---\n1 | 2";
    expect(findMarkdownTableAtOffset(tbl1, 0)?.table.headers).toEqual(["```code```", "Col2"]);
    const tbl2 = "| A | B |\n| --- | --- |\nplain row\n| 1 | 2 |";
    expect(findMarkdownTableAtOffset(tbl2, tbl2.length - 1)?.table.rows).toHaveLength(2);

    // Pangu protects multiline inline link destination
    expect(formatPanguSpacing("查看 [指南](\n./docs/中文v1.md\n) 结束").text).toBe(
      "查看 [指南](\n./docs/中文v1.md\n) 结束",
    );

    // 9. [P2] Sandbox & Demo parity: reject missing target rename/delete, `..`, trailing dot & Windows DOS names
    initSandboxWorkspace("en-US", { forceReset: true });
    expect(() => sandboxRenameEntry(`${SANDBOX_WORKSPACE_ROOT}/missing.md`, "new.md")).toThrow();
    expect(() => sandboxDeleteEntry(`${SANDBOX_WORKSPACE_ROOT}/missing.md`)).toThrow();
    expect(() => sandboxCreateEntry(`${SANDBOX_WORKSPACE_ROOT}/CON.md`, false)).toThrow();
    expect(() => sandboxCreateEntry(`${SANDBOX_WORKSPACE_ROOT}/folder.`, true)).toThrow();
    expect(() => demoCreateEntry(`${DEMO_WORKSPACE_ROOT}\\NUL.txt`, false)).toThrow();
  });
});
