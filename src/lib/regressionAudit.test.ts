import { describe, expect, it } from "vitest";
import { strToU8, unzipSync, zipSync } from "fflate";
import type { FileNode, OpenTab } from "../types/workspace";
import {
  joinEntryPath,
  parentDir,
  relativePosixPath,
  resolveWorkspaceLink,
} from "./paths";
import { isTabDirty } from "./tabs";
import { validateGodotBbcodeTags } from "./bbcode";
import { incrementSmartToken, diagnoseJsonSyntax } from "./jsonTools";
import { evaluateJsonPath, isMultiMatchJsonPath, transformJson } from "./json";
import {
  indexJsonSourceLocations,
  resolveSchemaAtPath,
  type JsonSchemaObject,
} from "./jsonSchema";
import { generateGdscriptFromJson, generateJsonSchemaFromSample } from "./jsonReverseGen";
import { buildXlsxBase64, parseXlsxBase64 } from "./excelWorkbook";
import {
  auditMarkdownDocumentHealth,
  extractMarkdownHeadings,
  insertOrUpdateMarkdownToc,
} from "./markdownKnowledge";
import {
  findMarkdownTableAtOffset,
  formatMarkdownTable,
  parseMarkdownTableLines,
} from "./markdownTable";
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
});
