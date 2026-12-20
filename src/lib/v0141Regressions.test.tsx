import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { zipSync, strToU8 } from "fflate";
import {
  formatXmlText,
  minifyXmlText,
  validateTomlText,
  validateXmlText,
  validateYamlText,
} from "./configFormats";
import {
  computeKvConfigDiff,
  parseKeyValueConfig,
  updateKvConfigEntryValue,
} from "./plainTextAnalysis";
import { applyTextDiffHunk, computeSideBySideDiff } from "./textDiff";
import { applyJsonDiffEntry, computeStructuredJsonDiff } from "./javaJsonTools";
import { parseXlsxBase64, translateExcelSharedFormula } from "./excelWorkbook";
import { parseCsvTable, reconcileXlsxSheetFormulas } from "./csv";
import { parseChangelogSections } from "./changelog";
import { demoCreateEntry, DEMO_WORKSPACE_ROOT } from "./demoWorkspace";
import { sandboxCreateEntry, SANDBOX_WORKSPACE_ROOT } from "./sampleSandbox";
import { PlainTextAnalyzeView } from "../components/editors/PlainTextAnalyzeView";
import { SplitCompareView } from "../components/editors/SplitCompareView";
import { CsvGroupByModal, XlsxSheetDiffModal } from "../components/editors/CsvWorkbenchOverlays";
import { EntryModal } from "../components/overlays/EntryModal";
import { Modal } from "../components/overlays/Modal";
import type { OpenTab } from "../types/workspace";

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

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

describe("v0.14.1 Deep Audit Regression Suite", () => {
  it("P0-1: double-clicking KV value starts inline editing without firing onJumpToEditLine, while clicking line/key jumps", () => {
    const onJump = vi.fn();
    const onChange = vi.fn();
    const onNotify = vi.fn();
    const src = "[server]\nhost = 127.0.0.1 # local\n";

    render(
      <PlainTextAnalyzeView
        value={src}
        onChange={onChange}
        detectedFlavor="ini"
        tailFollow={false}
        onToggleTailFollow={() => {}}
        onJumpToEditLine={onJump}
        onNotify={onNotify}
        t={t}
      />,
    );

    const valCell = screen.getByText("127.0.0.1").closest("td")!;
    fireEvent.click(valCell);
    expect(onJump).not.toHaveBeenCalled();

    fireEvent.doubleClick(valCell);
    expect(onJump).not.toHaveBeenCalled();
    const input = screen.getByLabelText("host") as HTMLInputElement;
    expect(input.value).toBe("127.0.0.1");

    fireEvent.change(input, { target: { value: "0.0.0.0" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("[server]\nhost = 0.0.0.0 # local\n");

    const lineCell = screen.getByText("L2");
    fireEvent.click(lineCell);
    expect(onJump).toHaveBeenCalledWith(2);
  });

  it("P1-2 & P2-10: XML formatter/minifier preserves mixed content, inline spaces, leaf spaces, xml:space, and validates strictly", () => {
    const mixed = "<root><p>Hello <b>world</b> and <i>friends</i></p><msg>  keep  </msg></root>";
    const formatted = formatXmlText(mixed, 2);
    expect(formatted).toContain("<p>Hello <b>world</b> and <i>friends</i></p>");
    expect(formatted).toContain("<msg>  keep  </msg>");

    const minified = minifyXmlText(formatted);
    expect(minified).toContain("<p>Hello <b>world</b> and <i>friends</i></p>");
    expect(minified).toContain("<msg>  keep  </msg>");

    const inlineSpans = "<root><p><span>Hello</span> <span>world</span></p></root>";
    expect(minifyXmlText(formatXmlText(inlineSpans, 2))).toContain("<span>Hello</span> <span>world</span>");

    const preserved = '<root><pre xml:space="preserve">\n  <b>a</b>\n  <i>b</i>\n</pre></root>';
    expect(minifyXmlText(preserved)).toContain('<pre xml:space="preserve">\n  <b>a</b>\n  <i>b</i>\n</pre>');

    expect(validateXmlText("<div=1/>").ok).toBe(false);
    expect(validateXmlText("<root attr=unquoted/>").ok).toBe(false);
    expect(validateXmlText("<!-- bad -- comment --><root/>").ok).toBe(false);
    expect(validateXmlText("<![CDATA[outside]]><root/>").ok).toBe(false);
    expect(validateXmlText("<root></ root>").ok).toBe(false);
  });

  it("P1-3, P1-4 & P2-12: KV parser/updater handles TOML arrays/multiline, quoted keys, Windows backslashes, Unicode quoting, and decoded diff", () => {
    const toml = [
      "[package]",
      'name = "folio"',
      'dir = "C:\\\\Users\\\\demo"',
      '"a=b" = "val"',
      'desc = """',
      "line1 = not_a_key",
      '"""',
      "tags = [",
      '  "a",',
      '  "b"',
      "]",
      "[[bin]]",
      'name = "cli"',
    ].join("\n");

    const sections = parseKeyValueConfig(toml);
    expect(sections.map((s) => s.name)).toEqual(["package", "[[bin]]"]);
    const pkgEntries = sections[0].entries;
    expect(pkgEntries.map((e) => e.key)).toEqual(["name", "dir", '"a=b"', "desc", "tags"]);
    expect(pkgEntries[1].rawValue).toBe("C:\\Users\\demo");
    expect(pkgEntries[3].multiline).toBe(true);
    expect(pkgEntries[4].multiline).toBe(true);

    // Updating Windows path must NOT double-escape backslashes
    const afterDir = updateKvConfigEntryValue(toml, pkgEntries[1], "C:\\Users\\prod");
    expect(afterDir).toContain('dir = "C:\\\\Users\\\\prod"');
    expect(afterDir).not.toContain("\\\\\\\\");

    // Quoted key with `=` inside edits cleanly
    const afterQuotedKey = updateKvConfigEntryValue(toml, pkgEntries[2], "next");
    expect(afterQuotedKey).toContain('"a=b" = "next"');

    // Double-quoted encodeUnicode must NOT escape `\u` backslashes into `\\u`
    const uniSrc = 'msg = "\\u4f60\\u597d"\nhost = localhost\n';
    const uniEntries = parseKeyValueConfig(uniSrc)[0].entries;
    const afterUni = updateKvConfigEntryValue(uniSrc, uniEntries[0], "世界", { encodeUnicode: true });
    expect(afterUni).toContain('msg = "\\u4e16\\u754c"');

    // Unquoted value containing `#` auto-quotes even without prior inline comment
    const afterHash = updateKvConfigEntryValue(uniSrc, uniEntries[1], "foo # bar");
    expect(afterHash).toContain('host = "foo # bar"');

    // Config diff honors decodeUnicode option
    const decodedDiff = computeKvConfigDiff("g=\\u4f60\\u597d", "g=你好", { decodeUnicode: true });
    expect(decodedDiff.identical).toBe(true);
    const rawDiff = computeKvConfigDiff("g=\\u4f60\\u597d", "g=你好", { decodeUnicode: false });
    expect(rawDiff.changed).toBe(1);
  });

  it("P1-5: validateYamlText preserves >15-digit BigInt without sentinel leaks, rejects tab indent/unclosed quotes, and validates multi-doc YAML", () => {
    const bigRes = validateYamlText("id: 9007199254740993\n");
    expect(bigRes.ok).toBe(true);
    if (bigRes.ok) {
      expect(bigRes.json).toContain("9007199254740993");
      expect(bigRes.json).not.toContain("\uE000");
    }

    expect(validateYamlText("a:\n\tb: 1\n").ok).toBe(false);
    expect(validateYamlText('a: "unclosed\n').ok).toBe(false);
    expect(validateYamlText("a: [1, 2}\n").ok).toBe(false);
    expect(validateYamlText("---\na: 1\n---\nb: [1, 2\n").ok).toBe(false);

    const multiOk = validateYamlText("---\na: 1\n---\nb: 2\n");
    expect(multiOk.ok).toBe(true);
    if (multiOk.ok) {
      expect(JSON.parse(multiOk.json)).toEqual([{ a: 1 }, { b: 2 }]);
    }
  });

  it("P1-6: validateTomlText handles escaped/4-5 quote multiline strings, duplicate tables, normalized keys, and inline-table duplicates", () => {
    const valid = [
      "[server]",
      'a = """hello \\"\\"\\" world"""',
      'b = """ends with quote""""',
      'c = """ends with two"""""',
      'inline = { x = 1, y = "ok" }',
    ].join("\n");
    expect(validateTomlText(valid).ok).toBe(true);

    expect(validateTomlText('[server]\na = 1\n[other]\nb = 2\n[server]\nc = 3\n').ok).toBe(false);
    expect(validateTomlText('host = "a"\n"host" = "b"\n').ok).toBe(false);
    expect(validateTomlText("bad key = 1\n").ok).toBe(false);
    expect(validateTomlText("obj = { a = 1, a = 2 }\n").ok).toBe(false);
  });

  it("P1-7, P1-8, P1-9 & P2-11: SplitCompareView uses <colgroup>, excludes non-config XML, handles JSONC trailing commas & out-of-order arrays, and preserves CRLF/blank line", () => {
    // Text Diff EOL fallback & trailing blank line
    const crlfDiff = computeSideBySideDiff("a\r\nb", "");
    expect(applyTextDiffHunk("a\r\nb", "", crlfDiff.hunks[0], "left-to-right")).toBe("a\r\nb");

    const blankDiff = computeSideBySideDiff("a\n", "\nb");
    expect(applyTextDiffHunk("a\n", "\nb", blankDiff.hunks[0], "right-to-left")).toBe("\n");

    // JSONC trailing comma merge + out-of-order array index throw
    const leftJsonc = '{\n  "tags": ["a"],\n}';
    const rightJson = '{\n  "tags": ["a", "b", "c"]\n}';
    const jDiff = computeStructuredJsonDiff({ tags: ["a"] }, { tags: ["a", "b", "c"] });
    const entry1 = jDiff.entries.find((e) => e.path === "$.tags[1]")!;
    const entry2 = jDiff.entries.find((e) => e.path === "$.tags[2]")!;
    expect(() => applyJsonDiffEntry(leftJsonc, entry2, "right-to-left")).toThrow(
      "OUT_OF_ORDER_ARRAY_INDEX",
    );
    const merged1 = applyJsonDiffEntry(leftJsonc, entry1, "right-to-left");
    expect(JSON.parse(merged1).tags).toEqual(["a", "b"]);

    // SplitCompareView: XML pair must NOT show Config Diff, and Text Diff table has <colgroup>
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
        leftTab={mkTab("/w/a.xml", "a.xml", '<?xml version="1.0"?><root v="1"/>')}
        rightTab={mkTab("/w/b.xml", "b.xml", '<?xml version="1.0"?><root v="2"/>')}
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

    expect(screen.queryByText("配置 Diff")).toBeNull();
    fireEvent.click(screen.getByText("文本 Diff"));
    expect(document.querySelectorAll(".text-diff-table colgroup col")).toHaveLength(4);
  });

  it("P1-10, P1-12 & P1-13: Excel shared formulas expand accurately, formula cache reconciles on edit, XlsxSheetDiffModal forces comma delimiter, and GroupBy handles negative sums", () => {
    expect(translateExcelSharedFormula("SUM($A$2:B2)+C$1", 2, 0)).toBe("SUM($A$2:B4)+C$1");
    expect(translateExcelSharedFormula("LOG10(A2)+'Sheet B1'!B2", 1, 1)).toBe("LOG10(B3)+'Sheet B1'!C3");

    // Build minimal .xlsx with master + follower shared formula
    const workbookXml = `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`;
    const relsXml = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;
    const sheetXml = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>A</t></is></c><c r="B1" t="inlineStr"><is><t>B</t></is></c><c r="C1" t="inlineStr"><is><t>Sum</t></is></c></row><row r="2"><c r="A2"><v>1</v></c><c r="B2"><v>2</v></c><c r="C2"><f t="shared" ref="C2:C3" si="0">A2+B2</f><v>3</v></c></row><row r="3"><c r="A3"><v>4</v></c><c r="B3"><v>5</v></c><c r="C3"><f t="shared" si="0"/><v>9</v></c></row></sheetData></worksheet>`;
    const archive = zipSync({
      "xl/workbook.xml": strToU8(workbookXml),
      "xl/_rels/workbook.xml.rels": strToU8(relsXml),
      "xl/worksheets/sheet1.xml": strToU8(sheetXml),
    });
    const parsed = parseXlsxBase64(bytesToBase64(archive));
    expect(parsed.sheets[0].formulas).toEqual({
      "1:2": "A2+B2",
      "2:2": "A3+B3",
    });

    // Editing cell 1:2 drops only 1:2 while keeping 2:2; adding a row clears all
    const prevCsv = "A,B,Sum\r\n1,2,3\r\n4,5,9";
    const editedOne = "A,B,Sum\r\n1,2,99\r\n4,5,9";
    expect(reconcileXlsxSheetFormulas(prevCsv, editedOne, parsed.sheets[0].formulas)).toEqual({
      "2:2": "A3+B3",
    });
    const addedRow = "A,B,Sum\r\n1,2,3\r\n4,5,9\r\n7,8,15";
    expect(reconcileXlsxSheetFormulas(prevCsv, addedRow, parsed.sheets[0].formulas)).toBeUndefined();

    // XlsxSheetDiffModal forces comma delimiter even when cells contain semicolons
    render(
      <XlsxSheetDiffModal
        sheets={[
          { name: "S1", csv: 'ID,Note\r\n1,"a;b;c"' },
          { name: "S2", csv: 'ID,Note\r\n1,"a;b;d"' },
        ]}
        activeSheetName="S1"
        hasHeader={true}
        locale="zh-CN"
        onClose={() => {}}
        t={t}
      />,
    );
    expect(screen.getByText("a;b;c")).toBeTruthy();
    expect(screen.getByText("a;b;d")).toBeTruthy();
    cleanup();

    // CsvGroupByModal handles all-negative numeric sums accurately in Bar & Pie
    const negTable = parseCsvTable("cat,delta\nA,-100\nB,-50\n", true, "zh-CN", ",");
    render(
      <CsvGroupByModal
        table={negTable}
        rows={negTable.rows}
        onFilterByValue={() => {}}
        onClose={() => {}}
        t={t}
      />,
    );
    const selects = screen.getAllByRole("combobox");
    fireEvent.change(selects[1], { target: { value: negTable.keys[1] } });
    fireEvent.click(screen.getByRole("tab", { name: "柱状图" }));
    expect(screen.getByTestId("csv-groupby-bar-chart").textContent).toContain("-100");
    fireEvent.click(screen.getByRole("tab", { name: "饼图" }));
    expect(screen.getByTestId("csv-groupby-pie-chart").textContent).toContain("饼图仅支持正数占比");
  });

  it("P1-15 & P1-16: EntryModal preserves newly saved template selection, handles dotted YAML names, local Escape, and Modal restores focus", () => {
    const triggerBtn = document.createElement("button");
    triggerBtn.textContent = "Open";
    document.body.appendChild(triggerBtn);
    triggerBtn.focus();
    expect(document.activeElement).toBe(triggerBtn);

    const { unmount } = render(
      <Modal onClose={() => {}}>
        <div role="dialog" aria-modal="true">
          <input autoFocus aria-label="auto" />
        </div>
      </Modal>,
    );
    expect(document.activeElement).toBe(screen.getByLabelText("auto"));
    unmount();
    expect(document.activeElement).toBe(triggerBtn);
    triggerBtn.remove();

    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <EntryModal
        mode="create"
        initialKind="text"
        currentDocSample={{ kind: "text", name: "deploy.yaml", content: "env: prod\n" }}
        onConfirm={onConfirm}
        onCancel={onCancel}
        t={t}
      />,
    );

    // Save custom template from deploy.yaml -> remains selected and inherits .yaml
    fireEvent.click(screen.getByText("将当前文档存为模板"));
    const tplInput = screen.getByPlaceholderText("输入模板名称");
    // Pressing Escape inside template name input cancels only template naming (not whole modal)
    fireEvent.keyDown(tplInput, { key: "Escape" });
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.queryByPlaceholderText("输入模板名称")).toBeNull();

    fireEvent.click(screen.getByText("将当前文档存为模板"));
    const tplInput2 = screen.getByPlaceholderText("输入模板名称");
    fireEvent.change(tplInput2, { target: { value: "Deploy YAML" } });
    fireEvent.click(screen.getByText("保存模板"));

    const tplSelect = screen.getByLabelText("文档模板") as HTMLSelectElement;
    expect(tplSelect.value).toMatch(/^custom-/);

    // Dotted filename `app.prod` gets `.yaml` appended instead of falling back to `.txt`
    const nameInput = screen.getByPlaceholderText(/输入名称/);
    fireEvent.change(nameInput, { target: { value: "app.prod" } });
    fireEvent.click(screen.getByRole("button", { name: "新建" }));
    expect(onConfirm).toHaveBeenCalledWith("app.prod.yaml", "text", "env: prod\n");
  });

  it("P1-19 & Track D P2-8: changelog detects JA/KO headings and virtual workspaces reject trailing-space DOS device names", () => {
    const jaSections = parseChangelogSections(
      "### 新機能\n- A\n### 体験とビジュアルの改善\n- B\n### バグ修正\n- C\n",
    );
    expect(jaSections.map((s) => s.kind)).toEqual(["features", "improvements", "fixes"]);

    const koSections = parseChangelogSections(
      "### 새 기능\n- A\n### 사용성 및 시각적 개선\n- B\n### 버그 수정\n- C\n",
    );
    expect(koSections.map((s) => s.kind)).toEqual(["features", "improvements", "fixes"]);

    expect(() => demoCreateEntry(`${DEMO_WORKSPACE_ROOT}/CON .txt`, false)).toThrow();
    expect(() => sandboxCreateEntry(`${SANDBOX_WORKSPACE_ROOT}/NUL .md`, false)).toThrow();
  });
});
