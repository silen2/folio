import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { collectDefinedMarkdownRefLabels } from "./markdownCore";
import { preprocessWikiLinks } from "./markdownKnowledge";
import {
  hasPotentialMarkdownMath,
  partitionMarkdownForPreview,
} from "./markdownChunks";
import { cleanArticleForExport } from "./exportDoc";
import { yamlToJson } from "./jsonConversions";
import { formatXmlText, minifyXmlText, validateTomlText, validateXmlText } from "./configFormats";
import { parseKeyValueConfig, updateKvConfigEntryValue } from "./plainTextAnalysis";
import { diagnoseJsonSyntax } from "./jsonTools";
import { evaluateJsonPath } from "./jsonPath";
import { parseGodotBbcode, stripGodotBbcodeToPlainText, validateGodotBbcodeTags } from "./bbcode";
import { buildDialogueNodeGraph, extractPlaythroughStep } from "./godotLocalization";
import { translateExcelSharedFormula } from "./excelWorkbook";
import { computeCsvGroupBy } from "./csvWorkbench";
import { compressBase64ImageToWebp, isAnimatedBase64Image } from "./imageCompress";
import {
  MAX_CUSTOM_TEMPLATE_BYTES,
  getTemplatesForKind,
  renderTemplateContent,
  trySaveCustomTemplate,
} from "./templates";
import { parseChangelogDocument, parseChangelogSections } from "./changelog";
import { generateTypeScriptFromJson } from "./jsonReverseGen";
import { CsvExportModal, CsvGroupByModal } from "../components/editors/CsvWorkbenchOverlays";
import { SettingsModal } from "../components/overlays/SettingsModal";
import { EntryModal } from "../components/overlays/EntryModal";
import { ErrorBoundary } from "../components/common/ErrorBoundary";
import { SplitCompareView } from "../components/editors/SplitCompareView";
import { preferenceKeys } from "./preferences";
import type { CsvTable, OpenTab } from "../types/workspace";

const t = (key: string, values?: Record<string, string | number>) => {
  if (!values) return key;
  return Object.entries(values).reduce(
    (acc, [k, v]) => acc.replaceAll(`{${k}}`, String(v)),
    key,
  );
};

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("v0.14.3 Full Regression Suite (58 audit fixes)", () => {
  it("P0-1/2/3 & P1-4..7: Markdown chunking, spaceless ref defs, cross-chunk footnotes, fences, blank lines & HTML-comment math", () => {
    // P0-2: Spaceless CommonMark ref defs & CRLF
    const refLabels = collectDefinedMarkdownRefLabels(
      ["[id]:https://example.com/a\r", "[other]: <https://b.dev>\r"],
      0,
    ).labels;
    expect(refLabels.has("id")).toBe(true);
    expect(refLabels.has("other")).toBe(true);

    // P0-1: cleanArticleForExport strips chunk placeholders
    const article = document.createElement("article");
    article.innerHTML = `<div class="md-chunk-placeholder" style="height:500px"></div><h1>Title</h1><p>Body</p>`;
    const cleaned = cleanArticleForExport(article);
    expect(cleaned.html).not.toContain("md-chunk-placeholder");
    expect(cleaned.html).toContain("<h1>Title</h1>");

    // P0-3 & P1-6: Cross-chunk GFM footnotes + normalized container ref defs + unclosed trailing fence
    const filler = Array.from({ length: 650 }, (_, i) => `Paragraph line ${i} with content.`).join("\n\n");
    const bigMd = [
      "Intro referencing footnote[^fn1] and link [Docs][ref1].",
      "",
      "> [ref1]: https://folio.example/docs \"Folio Docs\"",
      "",
      filler,
      "",
      "[^fn1]: Footnote body defined far away with nested[^fn2].",
      "[^fn2]: Second transitive footnote.",
      "",
      "```ts",
      "const unclosed = true;",
    ].join("\n");
    const partitioned = partitionMarkdownForPreview(bigMd, 0);
    expect(partitioned.chunks.length).toBeGreaterThan(2);
    expect(partitioned.footnotes.map((f) => f.id)).toEqual(["fn1", "fn2"]);
    expect(partitioned.footnoteNumberById.get("fn1")).toBe(1);
    expect(partitioned.footnoteNumberById.get("fn2")).toBe(2);
    expect(partitioned.chunks[0].referencedFootnotes).toContain("fn1");
    // Synthesized refDefsBlock must NOT leak container prefix `> `
    expect(partitioned.refDefsBlock).toContain("[ref1]: https://folio.example/docs");
    expect(partitioned.refDefsBlock).not.toContain("> [ref1]:");
    // Unclosed fence chunk is marked so refDefsBlock isn't appended into code
    expect(partitioned.chunks[partitioned.chunks.length - 1].endsInOpenBlock).toBe(true);

    // P1-5: Double blank lines inside list must NOT split the list item continuation into indented code
    const listMd = [
      "- item 1",
      "",
      "",
      "    continuation paragraph inside item 1",
      "",
      Array.from({ length: 400 }, (_, i) => `Tail ${i}`).join("\n\n"),
    ].join("\n");
    const listPart = partitionMarkdownForPreview(listMd, 0);
    expect(listPart.chunks[0].text).toContain("continuation paragraph inside item 1");

    // P1-7: Backticks inside HTML comment must NOT poison hasPotentialMarkdownMath
    expect(hasPotentialMarkdownMath("<!--\n```\n-->\nFormula: $E=mc^2$\n")).toBe(true);

    // P2: preprocessWikiLinks with skipFrontmatter: false preserves leading HR section
    const bodyWithHr = "---\n[[Target]]\n---\n";
    expect(preprocessWikiLinks(bodyWithHr, undefined, { skipFrontmatter: false })).toContain(
      "[Target](folio-wikilink://Target)",
    );

    // Consecutive & post-list footnote definitions must all be collected
    const postListFn = partitionMarkdownForPreview(
      "See [^a] and [^b].\n\n- list item\n\n[^a]: First note\n\n[^b]: Second note\n",
      0,
    );
    expect(postListFn.footnotes.map((f) => f.id)).toEqual(["a", "b"]);
  });

  it("P1-23..31 & P2: YAML, TOML, XML, KV, JSON dialect, JSONPath, BBCode & Godot fixes", () => {
    // P1-23 & P1-24: YAML multiline flow with `#` inside quotes, root/seq flow & flow object aliases, reject malformed `{1, 2}`
    const yaml = [
      "base: &b",
      "  k: 1",
      "items:",
      "  - &tag hello",
      "  - [",
      '      "a",',
      '      "b # keep" # comment',
      "    ]",
      "  - { ref: *b, label: *tag }",
    ].join("\n");
    const parsedYaml = yamlToJson(yaml) as { items: unknown[] };
    expect(parsedYaml.items[0]).toBe("hello");
    expect(parsedYaml.items[1]).toEqual(["a", "b # keep"]);
    expect(parsedYaml.items[2]).toEqual({ ref: { k: 1 }, label: "hello" });

    // Root multiline flow collection
    expect(yamlToJson("[\n  1,\n  2\n]\n")).toEqual([1, 2]);
    // Reject malformed flow object without colon and trailing garbage after closed flow collection
    expect(() => yamlToJson("x: {1, 2}\n")).toThrow();
    expect(() => yamlToJson("x: [1, 2] + [3, 4]\n")).toThrow();

    // P1-25 & P1-26: TOML [[array]] repeated sub-table, multiline strings inside arrays/inline tables, `#` in multiline array
    const tomlOk = [
      "[[products]]",
      'name = "Hammer"',
      "[products.meta]",
      "weight = 1",
      "",
      "[[products]]",
      'name = "Nail"',
      "[products.meta]",
      "weight = 2",
      "",
      'inline = { note = """hello } world""", ok = true }',
      "arr = [",
      '  """',
      "  multi",
      '  """,',
      '  { a = 1 } # trailing comment',
      "]",
    ].join("\n");
    expect(validateTomlText(tomlOk).ok).toBe(true);
    // Duplicate inline table key AFTER a `#` comment on a previous line must still be caught!
    const tomlBad = "arr = [\n  1, # comment\n  { a = 1, a = 2 }\n]\n";
    expect(validateTomlText(tomlBad).ok).toBe(false);

    // P1-27 & P2 XML: format `<root> <a/> <b/> </root>`, DOCTYPE comment apostrophe, Unicode tags, reject `<root/ >`
    expect(formatXmlText("<root> <a/> <b/> </root>", 2)).toBe("<root>\n  <a/>\n  <b/>\n</root>");
    expect(minifyXmlText("<root> <a/> <b/> </root>")).toBe("<root><a/><b/></root>");
    expect(formatXmlText("<child> <!-- note -->\n  <a>1</a>\n</child>", 2)).toBe(
      "<child>\n  <!-- note -->\n  <a>1</a>\n</child>",
    );
    expect(
      validateXmlText('<!DOCTYPE note [ <!-- don\'t break --> <!ELEMENT note (#PCDATA)> ]><节点 属性="1"/>').ok,
    ).toBe(true);
    expect(validateXmlText("<root/ >").ok).toBe(false);

    // P1-28: KV double-quote `\n`/`\t` roundtrip, single-line TOML `"""..."""`, `.properties` escaped `http\://`
    const kvSrc = [
      'banner = "Line 1\\nLine 2\\tOK"',
      'desc = """hello "world" # keep""" # note',
      "http\\://example.com = My Site",
    ].join("\n");
    const kvEntries = parseKeyValueConfig(kvSrc)[0].entries;
    expect(kvEntries[0].rawValue).toBe("Line 1\\nLine 2\\tOK");
    expect(updateKvConfigEntryValue(kvSrc, kvEntries[0], kvEntries[0].rawValue)).toContain(
      'banner = "Line 1\\nLine 2\\tOK"',
    );
    expect(kvEntries[1].rawValue).toBe('hello "world" # keep');
    expect(kvEntries[1].inlineComment).toBe(" # note");
    expect(kvEntries[2].key).toBe("http\\://example.com");
    expect(kvEntries[2].rawValue).toBe("My Site");

    // P1-29: diagnoseJsonSyntax agrees with detectJsonDialect on primitive JSONL & explicit .jsonc
    expect(diagnoseJsonSyntax("1\n2\n3\n")).toBeNull();
    expect(diagnoseJsonSyntax('{"a": 1}\n// trailing comment\n', "config.jsonc")).toBeNull();

    // P2 JSONPath: `$..[?(@.msg =~ /\[/)]`
    const jpRes = evaluateJsonPath({ nested: [{ msg: "a[b" }, { msg: "plain" }] }, "$..[?(@.msg =~ /\\[/)]");
    expect(jpRes.error).toBeUndefined();
    expect(jpRes.found).toBe(true);
    expect(jpRes.value).toEqual([{ msg: "a[b" }]);

    // P1-31: Godot BBCode inside square-bracket prompts
    expect(validateGodotBbcodeTags("[Press [b]E[/b] to open]")).toBeNull();
    expect(stripGodotBbcodeToPlainText("[Press [b]E[/b] to open]")).toBe("[Press E to open]");
    expect(parseGodotBbcode("[Press [b]E[/b] to open]").errors).toEqual([]);

    // P2 Godot: object-map choices & numeric next_ids
    const step = extractPlaythroughStep(
      {
        id: "n1",
        path: "$.n1",
        pathSegments: ["n1"],
        value: {
          text: "Hello",
          choices: { optA: { text: "Yes", next: 2 } },
        },
      },
      null,
      "en",
    );
    expect(step.choices).toHaveLength(1);
    expect(step.choices[0].nextId).toBe("2");
    const graph = buildDialogueNodeGraph({
      n1: { id: 1, next_ids: [2, 3] },
      n2: { id: 2, text: "End" },
      n3: { id: 3, text: "Alt" },
    });
    expect(graph.nodesById.size).toBe(3);
  });

  it("P1-15/17/18/19/21 & P2: Excel shared formulas, GroupBy charts, Export empty guard, ImageCompress APNG/WebP, Settings, Templates, ErrorBoundary & Changelog", async () => {
    // P1-15: Excel shared formulas skip structured refs & sheet names, translate whole-col/row ranges, cap at 1,048,576
    expect(translateExcelSharedFormula("[@Q1]+[@Q2]", 3, 2)).toBe("[@Q1]+[@Q2]");
    expect(translateExcelSharedFormula("S1!A1+SUM(A:A)+SUM(1:1)", 2, 1)).toBe("S1!B3+SUM(B:B)+SUM(3:3)");
    expect(translateExcelSharedFormula("A1048576", 1, 0)).toBe("#REF!");

    // P1-17 & P1-18: GroupBy Infinity guard, decimal bars, asymmetric zero-axis clamp, mixed-sign Pie retention
    const rows = [
      { __rowId: "r0", g: "Huge", v: "1e308" },
      { __rowId: "r1", g: "Huge", v: "1e308" },
      { __rowId: "r2", g: "SmallPos", v: "0.002" },
      { __rowId: "r3", g: "TinyPos", v: "0.001" },
    ];
    const buckets = computeCsvGroupBy(rows, "g", "v");
    expect(buckets.find((b) => b.value === "Huge")?.sum).toBeUndefined();

    const mixedRows = [
      ...Array.from({ length: 13 }, (_, i) => ({
        __rowId: `n${i}`,
        g: `Neg${i}`,
        v: String(-(1000 - i)),
      })),
      { __rowId: "p1", g: "PosKeep", v: "5" },
    ];
    const mixedTable: CsvTable = {
      delimiter: ",",
      keys: ["g", "v"],
      headers: ["Group", "Val"],
      rows: mixedRows,
    };
    render(
      <CsvGroupByModal
        table={mixedTable}
        rows={mixedRows}
        initialGroupColKey="g"
        onFilterByValue={() => {}}
        onClose={() => {}}
        t={t}
      />,
    );
    const selects = screen.getAllByRole("combobox");
    fireEvent.change(selects[1], { target: { value: "v" } });
    fireEvent.click(screen.getByRole("tab", { name: "饼图" }));
    expect(screen.getByText("PosKeep")).toBeInTheDocument();
    cleanup();

    // Empty CSV SQL export disables Copy & Export buttons
    const emptyTable: CsvTable = { delimiter: ",", keys: ["a"], headers: ["A"], rows: [] };
    render(
      <CsvExportModal
        table={emptyTable}
        displayedRows={[]}
        visibleColKeys={["a"]}
        hasHeader
        onClose={() => {}}
        t={t}
      />,
    );
    expect(screen.getByRole("button", { name: "一键复制" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "导出文件…" })).toBeDisabled();
    cleanup();

    // P1-19: APNG (acTL before IDAT) and animated WebP (VP8X animation bit 0x02) are skipped
    const apngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x08, 0x61, 0x63, 0x54, 0x4c, // acTL chunk
      0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    const apngB64 = btoa(String.fromCharCode(...apngBytes));
    expect(isAnimatedBase64Image(apngB64, "png")).toBe(true);
    const apngRes = await compressBase64ImageToWebp(apngB64, "png");
    expect(apngRes.compressed).toBe(false);

    const animWebp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x1e, 0x00, 0x00, 0x00,
      0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58, // RIFF....WEBPVP8X
      0x0a, 0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00, // flags = 0x02 (ANIM)
      0, 0, 0, 0, 0, 0,
    ]);
    const webpB64 = btoa(String.fromCharCode(...animWebp));
    expect(isAnimatedBase64Image(webpB64, "webp")).toBe(true);

    // P1-21: SettingsModal blocks Ctrl+C, shows inline conflict alert, and doesn't clear on Ctrl+Backspace
    const onShortcut = vi.fn();
    render(
      <SettingsModal
        initialTab="shortcuts"
        appearance={{
          fontFamily: "JetBrains Mono",
          fontSize: 14,
          lineHeight: 1.7,
          theme: "light",
          pageWidth: "default",
        }}
        general={{ autoCheckUpdates: false, restoreSession: true }}
        locale="zh-CN"
        onChangeLocale={() => {}}
        textTypes={{
          markdownView: "split",
          markdownSyncScroll: true,
          autoSave: false,
          autoSaveDelayMs: 1200,
          allowRemoteSchema: false,
          editorWordWrap: true,
          editorShowWhitespace: false,
          editorTabSize: 2,
          markdownImageDir: "assets",
          markdownCompressImages: false,
        }}
        shortcuts={{ find: "Ctrl+F", projectFind: "Ctrl+Shift+F" }}
        recentCount={0}
        updateProxy=""
        updateStatus="idle"
        appVersion="0.14.3"
        onChangeTheme={() => {}}
        onChangePageWidth={() => {}}
        onChangeFontFamily={() => {}}
        onChangeFontSize={() => {}}
        onChangeLineHeight={() => {}}
        onChangeMarkdownView={() => {}}
        onToggleMarkdownSyncScroll={() => {}}
        onToggleAutoSave={() => {}}
        onChangeAutoSaveDelay={() => {}}
        onToggleAllowRemoteSchema={() => {}}
        onToggleEditorWordWrap={() => {}}
        onToggleEditorShowWhitespace={() => {}}
        onChangeEditorTabSize={() => {}}
        onChangeShortcut={onShortcut}
        onClearRecent={() => {}}
        onChangeUpdateProxy={() => {}}
        onCheckUpdates={() => {}}
        onCancelUpdateCheck={() => {}}
        onInstallUpdate={() => {}}
        onToggleAutoCheckUpdates={() => {}}
        onToggleRestoreSession={() => {}}
        onClose={() => {}}
        t={t}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Ctrl+F" }));
    fireEvent.keyDown(window, { key: "c", ctrlKey: true });
    expect(onShortcut).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Ctrl+C");
    // Ctrl+Backspace must NOT clear shortcut to "" (it records Ctrl+Backspace instead of wiping)
    fireEvent.keyDown(window, { key: "Backspace", ctrlKey: true });
    expect(onShortcut).toHaveBeenCalledWith("find", "Ctrl+Backspace");
    cleanup();

    // P2 Templates: XML/JSON/YAML escaping, 128 KB cap, localized templates, EntryModal "纯文本" & .env.custom
    const xmlOut = renderTemplateContent('<?xml version="1.0"?><config name="{{title}}"/>', {
      title: 'R&D "A".xml',
    });
    expect(validateXmlText(xmlOut).ok).toBe(true);
    expect(xmlOut).toContain("R&amp;D &quot;A&quot;");

    const mdFmOut = renderTemplateContent("---\ntitle: {{title}}\n---\n# {{title}}\n", {
      title: "Note #1: Draft.md",
    });
    expect(mdFmOut).toContain('title: "Note #1: Draft"');
    expect(mdFmOut).toContain("# Note #1: Draft");

    expect(
      trySaveCustomTemplate({
        name: "Huge",
        kind: "text",
        content: "x".repeat(MAX_CUSTOM_TEMPLATE_BYTES + 10),
      }),
    ).toEqual({ ok: false, error: "too-large" });

    const enMdTpls = getTemplatesForKind("md", undefined, "en-US");
    expect(enMdTpls.find((x) => x.id === "builtin-md-tech-design")?.content).toContain("Background & Goals");
    expect(getTemplatesForKind("csv", undefined, "zh-CN").find((x) => x.id === "builtin-csv-l10n")?.content).toContain(
      "keys,zh,en,ja,ko",
    );

    const onEntryConfirm = vi.fn();
    render(
      <EntryModal
        mode="create"
        locale="zh-CN"
        initialKind="text"
        onConfirm={onEntryConfirm}
        onCancel={() => {}}
        t={t}
      />,
    );
    expect(screen.getByRole("radio", { name: "纯文本" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("文档模板"), { target: { value: "builtin-text-env" } });
    fireEvent.change(screen.getByPlaceholderText(/\.env/), { target: { value: ".env.custom" } });
    fireEvent.click(screen.getByRole("button", { name: "新建" }));
    expect(onEntryConfirm).toHaveBeenCalledWith(".env.custom.env", "text", expect.stringContaining("# .env.custom.env"));
    cleanup();

    // P1-37 & P2 i18n: ErrorBoundary renders English when locale is en-US, and parser errors localize
    window.localStorage.setItem(preferenceKeys.locale, "en-US");
    expect(() => generateTypeScriptFromJson(123)).toThrow("JSON root must be an object");
    const Boom = () => {
      throw new Error("Kaboom");
    };
    const spyErr = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );
    expect(screen.getByText("Rendering Error")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reload Window" })).toBeInTheDocument();
    spyErr.mockRestore();
    cleanup();

    // P2 Changelog: Bug Fixes & Improvements classifies as fixes, and fenced `## v0.0.1` is ignored
    const sec = parseChangelogSections("### Bug Fixes & Improvements\n- fixed crash\n");
    expect(sec[0].kind).toBe("fixes");
    const docs = parseChangelogDocument(
      "\uFEFF# Changelog\n\n## v1.0.0 (2026-12-22)\n### 新增功能\n- item\n```md\n## v0.0.1\n```\n",
    );
    expect(docs).toHaveLength(1);
    expect(docs[0].version).toBe("1.0.0");

    // P2 Diff header action strip wraps mode actions while keeping Swap & Close pinned
    const mkTab = (path: string, name: string, content: string): OpenTab => ({
      node: { name, path, is_dir: false, extension: "text" },
      content,
      savedContent: content,
      viewMode: "preview",
      jsonViewMode: "code",
      csvViewMode: "table",
      csvHasHeader: true,
    });
    render(
      <SplitCompareView
        leftTab={mkTab("/w/a.ini", "a.ini", "a=1\n")}
        rightTab={mkTab("/w/b.ini", "b.ini", "a=2\n")}
        workspaceRoot="/w"
        locale="zh-CN"
        onFocusPane={() => {}}
        onOpenLink={() => {}}
        onUpdateTabContent={() => {}}
        onSwapPanes={() => {}}
        onExitCompare={() => {}}
        onNotify={() => {}}
        t={t}
      />,
    );
    fireEvent.click(screen.getByText("配置 Diff"));
    expect(document.querySelector(".compare-pane-action-strip")).toBeTruthy();
    expect(document.querySelectorAll(".compare-pinned-icon").length).toBeGreaterThanOrEqual(2);
  });
});
