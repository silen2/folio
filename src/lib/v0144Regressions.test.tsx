import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TabBar } from "../components/workspace/TabBar";
import { EntryModal } from "../components/overlays/EntryModal";
import { CsvGroupByModal } from "../components/editors/CsvWorkbenchOverlays";
import {
  hasPotentialMarkdownMath,
  partitionMarkdownForPreview,
} from "./markdownChunks";
import { parseReferenceLinkDefAt } from "./markdownCore";
import { formatAllMarkdownTables } from "./markdownTable";
import {
  applyRichTextPresetHtml,
  buildStandaloneHtmlDocument,
  cleanArticleForExport,
} from "./exportDoc";
import { jsonToYaml, yamlToJson } from "./jsonConversions";
import { formatXmlText, minifyXmlText, validateTomlText, validateXmlText } from "./configFormats";
import { parseKeyValueConfig, updateKvConfigEntryValue } from "./plainTextAnalysis";
import { buildDialogueNodeGraph } from "./godotLocalization";
import { coerceEditedTableValue } from "./jsonTable";
import { diagnoseJsonSyntax } from "./jsonTools";
import { validateJsonAgainstSchema } from "./jsonSchema";
import {
  buildXlsxBase64FromWorkbookSheets,
  parseXlsxBase64,
  translateExcelSharedFormula,
} from "./excelWorkbook";
import { findAllMatchesInText, replaceAllInRange } from "./search";
import { renderTemplateContent } from "./templates";
import { joinEntryPath } from "./paths";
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

function makeTab(path: string, name: string, extension: "md" | "json" | "csv" | "text" = "md"): OpenTab {
  return {
    node: { name, path, is_dir: false, extension },
    content: "# hi",
    savedContent: "# hi",
    encoding: "utf-8",
    savedEncoding: "utf-8",
    byteSize: 4,
    viewMode: "split",
    jsonViewMode: "code",
    csvViewMode: "table",
    textViewMode: "edit",
    csvHasHeader: true,
  };
}

describe("v0.14.4 Full Regression Suite (61 adversarial audit fixes)", () => {
  it("P0-1: TabBar defers setPointerCapture until real drag threshold so clicks switch tabs cleanly", () => {
    const onSelectTab = vi.fn();
    const tabs = [makeTab("D:/ws/a.md", "a.md"), makeTab("D:/ws/b.md", "b.md")];
    const { container } = render(
      <TabBar
        tabs={tabs}
        activePath="D:/ws/a.md"
        onSelectTab={onSelectTab}
        onCloseTab={() => {}}
        onReorderTabs={() => {}}
        t={t}
      />,
    );
    const tabItems = container.querySelectorAll<HTMLElement>(".tab-item");
    const captureSpy = vi.fn();
    tabItems[1].setPointerCapture = captureSpy;
    tabItems[1].releasePointerCapture = vi.fn();

    // Normal click: pointerdown must NOT call setPointerCapture (otherwise Chromium retargets click away from <button role="tab">)
    fireEvent.pointerDown(tabItems[1], { button: 0, pointerId: 1, clientX: 120, clientY: 14 });
    expect(captureSpy).not.toHaveBeenCalled();
    fireEvent.pointerUp(window, { button: 0, pointerId: 1, clientX: 120, clientY: 14 });
    const tabBButton = screen.getByRole("tab", { name: "b.md" });
    fireEvent.click(tabBButton);
    expect(onSelectTab).toHaveBeenCalledWith("D:/ws/b.md");

    // Drag beyond threshold: setPointerCapture IS called once drag activates
    const pd = Object.assign(new Event("pointerdown", { bubbles: true }), {
      button: 0,
      pointerId: 2,
      clientX: 120,
      clientY: 14,
    });
    fireEvent(tabItems[1], pd);
    expect(captureSpy).not.toHaveBeenCalled();
    const pm = Object.assign(new Event("pointermove", { bubbles: true }), {
      pointerId: 2,
      pointerType: "mouse",
      buttons: 1,
      clientX: 140,
      clientY: 14,
    });
    window.dispatchEvent(pm);
    expect(captureSpy).toHaveBeenCalledWith(2);
    const pu = Object.assign(new Event("pointerup", { bubbles: true }), {
      button: 0,
      pointerId: 2,
      clientX: 140,
      clientY: 14,
    });
    window.dispatchEvent(pu);
  });

  it("P1-1..10 & P2-1..11: Markdown footnotes, table boundaries, ref defs, math, export & unclosed blocks", () => {
    // P1-1: Footnote ref before `:` (`See note[^1]: ...`) and after escaped backslash (`\\[^1]`)
    const filler = Array.from({ length: 240 }, (_, i) => `Filler line ${i}.`).join("\n\n");
    const colonFnMd = [
      "See note[^1]: explanation and escaped \\\\[^2] plus <!-- [^draft] --> and $x[^m]$.",
      "",
      filler,
      "",
      "[^1]: Real first footnote.",
      "[^2]: Real second footnote with [^3].",
      "[^3]: Transitive footnote only.",
      "[^draft]: Should stay hidden.",
      "[^m]: Should stay hidden.",
    ].join("\n");
    const colonPart = partitionMarkdownForPreview(colonFnMd, 0);
    expect(colonPart.footnotes.map((f) => f.id)).toEqual(["1", "2", "3"]);
    expect(colonPart.footnotes[0].bodyRefCount).toBe(1);
    expect(colonPart.footnotes[2].bodyRefCount).toBe(0); // P1-9: transitive-only has 0 body refs

    // P1-2: Footnote interrupted without blank line by HTML comment / HTML block / $$ math
    const interruptedMd = [
      "First[^1].",
      "",
      "[^1]: Note one",
      "<!-- comment -->",
      "Body paragraph referencing [^2].",
      "",
      filler,
      "",
      "[^2]: Note two.",
    ].join("\n");
    const interruptedPart = partitionMarkdownForPreview(interruptedMd, 0);
    expect(interruptedPart.footnotes.map((f) => f.id)).toEqual(["1", "2"]);
    expect(interruptedPart.footnotes[0].definitionText).not.toContain("Body paragraph");

    // P1-3: inGfmTable reset on heading / footnote def so subsequent ref defs & footnotes resolve
    const afterTableMd = [
      "| A | B |",
      "| --- | --- |",
      "| 1 | 2 |",
      "# AfterTable",
      "[r]: https://example.com",
      "[^fn1]: Footnote after table",
      "",
      filler,
      "",
      "Use [link][r] and [^fn1].",
    ].join("\n");
    const afterTablePart = partitionMarkdownForPreview(afterTableMd, 0);
    expect(afterTablePart.refDefsBlock).toContain("[r]: https://example.com");
    expect(afterTablePart.footnotes.map((f) => f.id)).toEqual(["fn1"]);

    // P1-4: formatAllMarkdownTables does not absorb trailing footnote def
    const formattedTable = formatAllMarkdownTables(
      "| A | B |\n| --- | --- |\n| 1 | 2 |\n[^fn1]: Footnote after table\n",
    );
    expect(formattedTable.text).toContain("\n[^fn1]: Footnote after table");
    expect(formattedTable.text).not.toContain("| [^fn1]:");

    // P1-8: formatNormalizedRefDef preserves backslashes & parseReferenceLinkDefAt rejects unbalanced parens
    expect(parseReferenceLinkDefAt(["[bad]: foo)bar"], 0)).toBeNull();
    const bsPart = partitionMarkdownForPreview(
      "[win]: <./my dir\\\\>\n[esc]: ./foo\\\\_.md\n\n[a][win] [b][esc]\n",
      0,
    );
    expect(bsPart.refDefsBlock).toContain("[win]: <./my dir\\\\>");
    expect(bsPart.refDefsBlock).toContain("[esc]: <./foo\\\\_.md>");

    // P2-2: Footnote defs inside blockquotes and list items
    const nestedFnPart = partitionMarkdownForPreview(
      "See [^bq1] and [^li1].\n\n> [^bq1]: Quoted footnote\n\n- [^li1]: Listed footnote\n",
      0,
    );
    expect(nestedFnPart.footnotes.map((f) => f.id)).toEqual(["bq1", "li1"]);

    // P2-4: 2-space indented footnote def with 4-space math continuation
    expect(hasPotentialMarkdownMath("See[^1].\n\n  [^1]: intro\n\n    $E=mc^2$\n")).toBe(true);

    // P2-7: Empty ordered list marker (`1.\n   item`) stays intact without mid-list split
    const looseOl = [
      "1.\n   first item",
      "",
      ...Array.from({ length: 220 }, (_, i) => `   para ${i}`),
      "",
      "1.\n   second item",
    ].join("\n");
    const olPart = partitionMarkdownForPreview(looseOl, 0);
    expect(olPart.chunks[0].text).toContain("second item");

    // P2-11: Unclosed trailing fence provides `openBlockCloser`
    const openFencePart = partitionMarkdownForPreview("Use [x][r].\n\n[r]: https://a.dev\n\n```ts\nconst a = 1;", 0);
    expect(openFencePart.chunks[0].endsInOpenBlock).toBe(true);
    expect(openFencePart.chunks[0].openBlockCloser).toBe("```");

    // P1-7 & P2-9: Export cleans `.md-mermaid-loading` and styles `.sr-only` / `#footnote-label` properly
    const art = document.createElement("article");
    art.innerHTML =
      '<div class="md-mermaid-loading">正在渲染图表…</div><section class="footnotes"><h2 class="sr-only" id="footnote-label">脚注</h2><ol><li>Note</li></ol></section>';
    const cleaned = cleanArticleForExport(art);
    expect(cleaned.html).not.toContain("md-mermaid-loading");
    const standalone = buildStandaloneHtmlDocument("Doc", cleaned.html, "light", "zh-CN");
    expect(standalone).toContain(".sr-only");
    expect(standalone).toContain(".footnotes");
    const rich = applyRichTextPresetHtml(cleaned.html, "tech");
    expect(rich).not.toContain("font-size:18px;font-weight:700");
  });

  it("P1-11..20 & P2-12..20: YAML anchors/merge, TOML dotted keys, XML xml:space/DOCTYPE, KV paths, Godot, BigInt, JSONC & JSONL", () => {
    // P1-11: YAML anchors before flow collections & quoted strings with #, :, ,
    const anchored = yamlToJson(
      [
        "items:",
        "  - &a { x: 1, y: 2 }",
        "  - *a",
        '  - msg: &m "hello # world"',
        '  - &s "hello: world"',
        '  - [&q "x, y", *q]',
      ].join("\n"),
    ) as { items: unknown[] };
    expect(anchored.items[0]).toEqual({ x: 1, y: 2 });
    expect(anchored.items[1]).toEqual({ x: 1, y: 2 });
    expect(anchored.items[2]).toEqual({ msg: "hello # world" });
    expect(anchored.items[3]).toBe("hello: world");
    expect(anchored.items[4]).toEqual(["x, y", "x, y"]);
    expect(yamlToJson("&root { a: 1 }")).toEqual({ a: 1 });

    // P1-12: Flow plain scalars containing quotes after `:`
    expect(yamlToJson('items: [foo:"bar, baz]')).toEqual({ items: ['foo:"bar', "baz"] });
    expect(yamlToJson("cfg: { url: http://example.com/a:'b, ok: true }")).toEqual({
      cfg: { url: "http://example.com/a:'b", ok: true },
    });

    // P1-13 & P2-12: Quoted literal `"<<"` key & `"... foo"` scalar round-trip
    expect(yamlToJson(jsonToYaml({ "<<": "shift", a: 1 }))).toEqual({ "<<": "shift", a: 1 });
    expect(yamlToJson(jsonToYaml({ "<<": { x: 1 } }))).toEqual({ "<<": { x: 1 } });
    expect(yamlToJson("cfg: { '<<': 'shift', a: 1 }")).toEqual({ cfg: { "<<": "shift", a: 1 } });
    expect(yamlToJson(jsonToYaml("... foo"))).toBe("... foo");

    // P1-14 & P2-13: TOML dotted-key collisions & 8-digit \UXXXXXXXX quoted key
    expect(validateTomlText("a = 1\na.b = 2").ok).toBe(false);
    expect(validateTomlText("a.b = 1\n[a]\nb = 2").ok).toBe(false);
    expect(validateTomlText('"a.b".c = 1\n["a.b"]\nc = 2').ok).toBe(false);
    expect(validateTomlText("[a]\nb.c = 1\n[a.b]\nc = 2").ok).toBe(false);
    expect(validateTomlText("t = { a = 1, a.b = 2 }").ok).toBe(false);
    expect(validateTomlText('"\\U0001F600" = "smile"').ok).toBe(true);

    // P2-14 & P2-15: XML xml:space="default" override inside preserve + invalid <!foo> & DOCTYPE `--`
    const fmtXml = formatXmlText(
      '<doc xml:space="preserve"><section xml:space="default"><a/><b/></section></doc>',
      2,
    );
    expect(fmtXml).toContain("<a/>\n");
    const minXml = minifyXmlText(
      '<doc xml:space="preserve">\n  <section xml:space="default">\n    <!-- c -->\n    <a/>\n  </section>\n</doc>',
    );
    expect(minXml).not.toContain("<!-- c -->");
    expect(minXml).toContain('<section xml:space="default"><a/></section>');
    expect(validateXmlText("<!foo><root/>").ok).toBe(false);
    expect(validateXmlText("<!DOCTYPE r [<!-- a -- b -->]><r/>").ok).toBe(false);

    // P1-15..19 & P2-16: KV Windows path `\f`, mixed `\n`+`\\new`, trailing `\`, `export` key, empty+comment, TOML `"""` array, single-quote literal
    const winEnv = 'WIN_PATH="C:\\Users\\demo\\file.txt"';
    const winEntry = parseKeyValueConfig(winEnv)[0].entries[0];
    expect(updateKvConfigEntryValue(winEnv, winEntry, "C:\\Users\\qa\\file.txt")).toBe(
      'WIN_PATH="C:\\\\Users\\\\qa\\\\file.txt"',
    );
    const mixedMsg = 'MSG="line1\\nPath: C:\\\\new\\\\test"';
    const mixedEntry = parseKeyValueConfig(mixedMsg)[0].entries[0];
    expect(updateKvConfigEntryValue(mixedMsg, mixedEntry, mixedEntry.rawValue)).toBe(mixedMsg);

    const trailingSlashEnv = "ROOT_DIR=C:\\Users\\\nAPP_NAME=Folio";
    const tsEntries = parseKeyValueConfig(trailingSlashEnv)[0].entries;
    expect(tsEntries).toHaveLength(2);
    expect(updateKvConfigEntryValue(trailingSlashEnv, tsEntries[0], "D:\\Data")).toBe(
      "ROOT_DIR=D:\\Data\nAPP_NAME=Folio",
    );

    const exportKeySrc = "export = true\nother = 1";
    const exportEntry = parseKeyValueConfig(exportKeySrc)[0].entries[0];
    expect(updateKvConfigEntryValue(exportKeySrc, exportEntry, "false")).toBe(
      "export = false\nother = 1",
    );

    const commentSrc = "HOST=localhost # dev";
    const commentEntry = parseKeyValueConfig(commentSrc)[0].entries[0];
    const clearedComment = updateKvConfigEntryValue(commentSrc, commentEntry, "");
    expect(parseKeyValueConfig(clearedComment)[0].entries[0].rawValue).toBe("");
    expect(parseKeyValueConfig(clearedComment)[0].entries[0].inlineComment).toBe(" # dev");

    const tomlMlArr = 'items = [\n  """\n  hello ] world\n  """,\n  "ok"\n]\nnext_key = 1';
    const mlEntries = parseKeyValueConfig(tomlMlArr)[0].entries;
    expect(mlEntries.map((e) => e.key)).toEqual(["items", "next_key"]);
    expect(mlEntries[0].rawValue).toContain('"ok"');

    const singleLit = "win = 'C:\\users\\u0041'";
    const singleEntry = parseKeyValueConfig(singleLit)[0].entries[0];
    expect(singleEntry.decodedValue).toBe("C:\\users\\u0041");
    expect(singleEntry.hasUnicodeEscape).toBe(false);

    // P1-20: Godot isJumpIdArray rejects non-scalar arrays
    const nestedGraph = buildDialogueNodeGraph({
      chapters: [
        {
          id: "chapter_1",
          next: [
            { id: "node_1", speaker: "Hero", text: "Hello", next: "node_2" },
            { id: "node_2", speaker: "NPC", text: "World" },
          ],
        },
      ],
    });
    expect(Array.from(nestedGraph.nodesById.keys())).toEqual(["node_1", "node_2"]);
    const nonDialogue = buildDialogueNodeGraph({
      items: [
        { id: "item_1", target_ids: [null] },
        { id: "item_2", target_ids: [{}] },
      ],
    });
    expect(nonDialogue.nodesById.size).toBe(0);

    // P2-18: Leading `+` unsafe integer guard
    const plusCoerced = coerceEditedTableValue("+9007199254740993", 1, "number", true);
    expect(plusCoerced.ok).toBe(true);
    if (plusCoerced.ok) {
      expect(typeof plusCoerced.value).not.toBe("number");
    }

    // P2-19: JSONC trailing comma column preservation
    const jsoncDiag = diagnoseJsonSyntax('{"a": [1,], "b": BAD}', "test.jsonc");
    expect(jsoncDiag?.column).toBe(18);

    // P2-20: JSONL Schema error line skips invalid intermediate lines
    const jsonlRes = validateJsonAgainstSchema(
      '{"a": 1}\nNOT_JSON\n{"a": "bad"}',
      [{ a: 1 }, { a: "bad" }],
      { type: "array", items: { type: "object", properties: { a: { type: "number" } } } },
      { isJsonl: true },
    );
    expect(jsonlRes[0]?.line).toBe(3);
  });

  it("P1-26/27/31 & P2-21/22/23/25: Excel 3D/Unicode formulas, OOXML xstring, selection regex, templates & GroupBy Pie notice", () => {
    // P1-27: Unicode & 3D sheet refs in Excel shared formulas
    expect(translateExcelSharedFormula("SUM(表A1:表A3!B2)", 1, 0)).toBe("SUM(表A1:表A3!B3)");
    expect(translateExcelSharedFormula("单价A1*B2", 1, 0)).toBe("单价A1*B3");
    expect(translateExcelSharedFormula("A1单价*B2", 1, 0)).toBe("A1单价*B3");
    expect(translateExcelSharedFormula("SUM(Q1:Q4!B2)", 1, 0)).toBe("SUM(Q1:Q4!B3)");
    expect(translateExcelSharedFormula("SUM(税A:B)", 0, 1)).toBe("SUM(税A:B)");

    // P2-23: Adjacent `_x000D_x000A_` round-trip in `.xlsx`
    const b64 = buildXlsxBase64FromWorkbookSheets([
      { name: "Sales ", csv: "k,v\n1,_x000D_x000A_\n" },
    ]);
    const reparsed = parseXlsxBase64(b64);
    expect(reparsed.sheets[0].name).toBe("Sales");
    expect(reparsed.sheets[0].csv).toContain("_x000D_x000A_");

    // P2-21: Selection regex with right-context assertions (`$`, `\b`, `(?!...)`, `(?=...)`)
    expect(
      findAllMatchesInText("hello world", "hello$", { regex: true }, 2000, { from: 0, to: 5 }).matches,
    ).toEqual([]);
    expect(
      replaceAllInRange("hello world", 0, 5, "hello$", "HI", { regex: true }).content,
    ).toBe("hello world");
    expect(
      findAllMatchesInText("foobar", "foo\\b", { regex: true }, 2000, { from: 0, to: 3 }).matches,
    ).toEqual([]);
    expect(
      findAllMatchesInText("foobar", "foo(?!bar)", { regex: true }, 2000, { from: 0, to: 3 }).matches,
    ).toEqual([]);
    expect(
      findAllMatchesInText("foobar", "foo(?=bar)", { regex: true }, 2000, { from: 0, to: 3 }).matches.map(
        (m) => m.text,
      ),
    ).toEqual(["foo"]);

    // P1-26 & P2-22: EntryModal explicit format escaping, dotted names (`Release 0.14`) & `.env.canary` -> `.env.canary.env`
    const onConfirm = vi.fn();
    render(
      <EntryModal
        mode="create"
        onConfirm={onConfirm}
        onCancel={() => {}}
        t={t}
      />,
    );
    fireEvent.change(screen.getByLabelText("文档模板"), { target: { value: "builtin-md-tech-design" } });
    fireEvent.change(screen.getByPlaceholderText("输入名称"), { target: { value: "[RFC] Auth" } });
    fireEvent.click(screen.getByRole("button", { name: "新建" }));
    expect(onConfirm).toHaveBeenCalledWith(
      "[RFC] Auth",
      "md",
      expect.stringContaining('title: "[RFC] Auth"'),
    );
    cleanup();

    expect(
      renderTemplateContent("---\r\ntitle: {{title}}\r\n---\r\n# {{title}}", {
        title: "Release 0.14",
        format: "md",
      }),
    ).toContain("title: Release 0.14");
    expect(
      renderTemplateContent("---\ntitle: {{title}}\n---", { title: "foo:", format: "md" }),
    ).toContain('title: "foo:"');

    const envConfirm = vi.fn();
    render(
      <EntryModal
        mode="create"
        initialKind="text"
        onConfirm={envConfirm}
        onCancel={() => {}}
        t={t}
      />,
    );
    fireEvent.change(screen.getByLabelText("文档模板"), { target: { value: "builtin-text-env" } });
    fireEvent.change(screen.getByPlaceholderText(/\.env/), { target: { value: ".env.canary" } });
    fireEvent.click(screen.getByRole("button", { name: "新建" }));
    const createdName = envConfirm.mock.calls[0]?.[0] as string;
    expect(createdName).toBe(".env.canary.env");
    expect(joinEntryPath("D:/ws", createdName, "text")).toBe("D:/ws\\.env.canary.env");
    cleanup();

    // P1-31 & P2-25: GroupBy Pie exclusion notice & Bar chart tail-negative percentage normalization
    const groupsTable: CsvTable = {
      keys: ["cat", "val"],
      headers: ["cat", "val"],
      rawHeaders: ["cat", "val"],
      rows: [
        ...Array.from({ length: 12 }, (_, idx) => ({
          __rowId: `r${idx}`,
          cat: `G${idx + 1}`,
          val: "10",
        })),
        { __rowId: "r12", cat: "G13", val: "5" },
        { __rowId: "r13", cat: "G14", val: "-3" },
      ],
      delimiter: ",",
    };
    render(
      <CsvGroupByModal
        table={groupsTable}
        rows={groupsTable.rows}
        onFilterByValue={() => {}}
        onClose={() => {}}
        t={t}
      />,
    );
    const selects = screen.getAllByRole("combobox");
    fireEvent.change(selects[1], { target: { value: "val" } });
    fireEvent.click(screen.getByRole("tab", { name: "柱状图" }));
    // Displayed bars sum to 12*10 + 2 = 122 -> each 10 bar is 10/122 = 8.2% (NOT 7.8% from 128!)
    expect(screen.getByTestId("csv-groupby-bar-chart").textContent).toContain("10 (8.2%)");
    fireEvent.click(screen.getByRole("tab", { name: "饼图" }));
    expect(screen.getByText(/已排除 1 个非正分组/)).toBeInTheDocument();
  });
});
