import { describe, expect, it } from "vitest";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import {
  buildXlsxBase64,
  buildXlsxBase64FromCsvTable,
  classifyExcelTemporalFormat,
  parseExcelTemporalRule,
  parseXlsxBase64,
} from "./excelWorkbook";
import { parseCsvTable } from "./csv";
import { scanDialogueReverseReferences } from "./godotLocalization";

describe("Excel .xlsx multi-sheet OOXML codec & Godot CSV reverse ref scanner", () => {
  it("roundtrips multi-sheet .xlsx preserving Snowflake IDs, leading zeros, frozen header, and CJK widths", () => {
    const b64 = buildXlsxBase64([
      {
        name: "Orders",
        matrix: [
          ["id", "code", "amount", "客户名称"],
          ["1829304819203847169", "00123", "99.5", "星河科技"],
          ["1829304819203847170", "00456", "200", "林墨"],
        ],
      },
      {
        name: "Summary",
        matrix: [
          ["metric", "value"],
          ["total", "299.5"],
        ],
      },
    ]);

    // Inspect raw OOXML to confirm frozen top row & '@' text style on Snowflake ID
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    const files = unzipSync(bytes);
    const sheet1Xml = strFromU8(files["xl/worksheets/sheet1.xml"]);
    expect(sheet1Xml).toContain('state="frozen"');
    expect(sheet1Xml).toContain('ySplit="1"');
    expect(sheet1Xml).toContain('s="2"'); // explicit '@' text format for Snowflake ID & leading zeros
    expect(sheet1Xml).toContain('customWidth="1"');

    // Parse back into sheets
    const parsed = parseXlsxBase64(b64);
    expect(parsed.sheets).toHaveLength(2);
    expect(parsed.sheets[0].name).toBe("Orders");
    expect(parsed.sheets[1].name).toBe("Summary");

    const ordersTable = parseCsvTable(parsed.sheets[0].csv, true, "zh-CN");
    expect(ordersTable.headers).toEqual(["id", "code", "amount", "客户名称"]);
    expect(ordersTable.rows[0].column_0).toBe("1829304819203847169");
    expect(ordersTable.rows[0].column_1).toBe("00123");
    expect(ordersTable.rows[0].column_2).toBe("99.5");
    expect(ordersTable.rows[0].column_3).toBe("星河科技");
  });

  it("exports CsvTable directly to .xlsx cleanly", () => {
    const table = parseCsvTable("keys,zh,en\nDLG_01,你好,Hello", true, "zh-CN");
    const b64 = buildXlsxBase64FromCsvTable(table, table.rows, { sheetName: "L10n" });
    const parsed = parseXlsxBase64(b64);
    expect(parsed.sheets[0].name).toBe("L10n");
    expect(parsed.sheets[0].csv).toContain("DLG_01");
    expect(parsed.sheets[0].csv).toContain("你好");
  });

  it("scans workspace dialogue JSON files for CSV key reverse references and detects unused dead keys", () => {
    const csvKeys = ["DLG_INTRO_01", "DLG_CHOICE_YES", "DLG_UNUSED_99"];
    const jsonDocs = [
      {
        path: "D:\\ws\\dialogue\\chapter1.json",
        name: "chapter1.json",
        content: JSON.stringify({
          nodes: [
            {
              id: "node_start",
              text_code: "DLG_INTRO_01",
              choices: [{ label_key: "DLG_CHOICE_YES", next: "node_end" }],
            },
          ],
        }),
      },
    ];

    const refs = scanDialogueReverseReferences(csvKeys, jsonDocs);
    expect(refs.get("DLG_INTRO_01")).toHaveLength(1);
    expect(refs.get("DLG_INTRO_01")?.[0].nodeId).toBe("node_start");
    expect(refs.get("DLG_CHOICE_YES")).toHaveLength(1);
    expect(refs.has("DLG_UNUSED_99")).toBe(false);
  });

  it("classifies conditional zero/negative-date suppression formats and backslash-escaped quote formats cleanly (P1-13)", () => {
    const escapeXmlAttr = (s: string) =>
      s
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    const buildStyledXlsx = (formatCode: string, serialValue: number): string => {
      const archive = zipSync({
        "xl/workbook.xml": strToU8(
          `<?xml version="1.0" encoding="UTF-8"?>` +
            `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
            `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
            `<sheets><sheet name="Dates" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        ),
        "xl/_rels/workbook.xml.rels": strToU8(
          `<?xml version="1.0" encoding="UTF-8"?>` +
            `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
            `<Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
        ),
        "xl/styles.xml": strToU8(
          `<?xml version="1.0" encoding="UTF-8"?>` +
            `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
            `<numFmts count="1"><numFmt numFmtId="164" formatCode="${escapeXmlAttr(formatCode)}"/></numFmts>` +
            `<cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs>` +
            `</styleSheet>`,
        ),
        "xl/worksheets/sheet1.xml": strToU8(
          `<?xml version="1.0" encoding="UTF-8"?>` +
            `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
            `<sheetData><row r="1"><c r="A1" s="1"><v>${serialValue}</v></c></row></sheetData>` +
            `</worksheet>`,
        ),
      });
      let bin = "";
      for (let i = 0; i < archive.length; i += 1) bin += String.fromCharCode(archive[i]);
      return btoa(bin);
    };

    const parseSingleCell = (formatCode: string, serialValue: number) =>
      parseXlsxBase64(buildStyledXlsx(formatCode, serialValue)).sheets[0].csv.trim();

    // (a) Conditional zero/negative-date suppression formats fall through section 1 to temporal section
    // Excel serial 45658 = 2025-01-01 (1900 date system)
    expect(parseSingleCell('[=0]"";yyyy-mm-dd', 45658)).toBe("2025-01-01");
    expect(parseSingleCell('[=0]"-";yyyy-mm-dd', 45658)).toBe("2025-01-01");
    expect(parseSingleCell('[<=0]"N/A";yyyy/mm/dd', 45658)).toBe("2025-01-01");
    expect(parseSingleCell('[<0]"";[=0]"-";hh:mm:ss;@', 0.5)).toBe("12:00:00");
    expect(parseSingleCell('[=0]"";[h]:mm:ss', 1.5)).toBe("36:00:00");

    // Non-temporal numeric formats & 4th/text sections MUST remain raw numbers (not mangled into dates)
    expect(parseSingleCell('0.00;"N/A"', 45658)).toBe("45658");
    expect(parseSingleCell('#,##0;"-";"0";"yyyy-mm-dd @"', 45658)).toBe("45658");
    expect(parseSingleCell("[>0]0.00;yyyy-mm-dd", 45658)).toBe("45658");
    expect(parseSingleCell('[=0]"";0.00;yyyy-mm-dd', 45658)).toBe("45658");
    expect(parseSingleCell('[=0]"";;;yyyy-mm-dd', 45658)).toBe("45658");
    expect(parseSingleCell('[=0]"";@"yyyy"', 45658)).toBe("45658");

    // (b) Backslash-escaped literal quotes `\"` around temporal tokens are not eaten as quoted strings
    expect(parseSingleCell('\\"yyyy-mm-dd\\"', 45658)).toBe("2025-01-01");
    expect(parseSingleCell('\\"hh:mm:ss\\"', 0.5)).toBe("12:00:00");
    expect(parseSingleCell('\\"[h]:mm\\"', 1.5)).toBe("36:00:00");
    // Unescaped quoted literal `"yyyy-mm-dd"` is still text, NOT temporal
    expect(parseSingleCell('"yyyy-mm-dd"', 45658)).toBe("45658");
  });

  it("evaluates conditional zero/negative-date suppression guard predicates & literals instead of fabricating 1899-12-30 (P1-9)", () => {
    const escapeXmlAttr = (s: string) =>
      s
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    const buildMultiRowStyledXlsx = (formatCode: string, values: number[]): string => {
      const dataRows = values
        .map(
          (val, idx) =>
            `<row r="${idx + 2}"><c r="A${idx + 2}" t="inlineStr"><is><t>R${idx + 1}</t></is></c><c r="B${idx + 2}" s="1"><v>${val}</v></c></row>`,
        )
        .join("");
      const archive = zipSync({
        "xl/workbook.xml": strToU8(
          `<?xml version="1.0" encoding="UTF-8"?>` +
            `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
            `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
            `<sheets><sheet name="GuardTest" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        ),
        "xl/_rels/workbook.xml.rels": strToU8(
          `<?xml version="1.0" encoding="UTF-8"?>` +
            `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
            `<Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
        ),
        "xl/styles.xml": strToU8(
          `<?xml version="1.0" encoding="UTF-8"?>` +
            `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
            `<numFmts count="1"><numFmt numFmtId="164" formatCode="${escapeXmlAttr(formatCode)}"/></numFmts>` +
            `<cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs>` +
            `</styleSheet>`,
        ),
        "xl/worksheets/sheet1.xml": strToU8(
          `<?xml version="1.0" encoding="UTF-8"?>` +
            `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
            `<sheetData>` +
            `<row r="1"><c r="A1" t="inlineStr"><is><t>label</t></is></c><c r="B1" t="inlineStr"><is><t>val</t></is></c></row>` +
            dataRows +
            `</sheetData></worksheet>`,
        ),
      });
      let bin = "";
      for (let i = 0; i < archive.length; i += 1) bin += String.fromCharCode(archive[i]);
      return btoa(bin);
    };

    const parseColValues = (formatCode: string, values: number[]): string[] => {
      const parsed = parseXlsxBase64(buildMultiRowStyledXlsx(formatCode, values));
      const tbl = parseCsvTable(parsed.sheets[0].csv, true, "zh-CN");
      return tbl.rows.map((r) => r.column_1);
    };

    // `[=0]"";yyyy-mm-dd` with [45658, 0] -> 0 becomes "" (not "1899-12-30")
    expect(parseColValues('[=0]"";yyyy-mm-dd', [45658, 0])).toEqual(["2025-01-01", ""]);

    // `[<=0]"N/A";yyyy/mm/dd` with [45658, 0, -5] -> 0 and -5 become "N/A" (not 1899-12-30 / 1899-12-25)
    expect(parseColValues('[<=0]"N/A";yyyy/mm/dd', [45658, 0, -5])).toEqual([
      "2025-01-01",
      "N/A",
      "N/A",
    ]);

    // `[=0]"-";yyyy-mm-dd` with [45658, 0] -> 0 becomes "-"
    expect(parseColValues('[=0]"-";yyyy-mm-dd', [45658, 0])).toEqual(["2025-01-01", "-"]);

    // `[<0]"";[=0]"-";hh:mm:ss;@` with [0.5, 0, -0.25] -> multiple guards evaluated in order
    expect(parseColValues('[<0]"";[=0]"-";hh:mm:ss;@', [0.5, 0, -0.25])).toEqual([
      "12:00:00",
      "-",
      "",
    ]);

    // Escaped literal, color/locale brackets, and layout padding tokens (*x / _x)
    expect(parseColValues("[=0]\\-;yyyy-mm-dd", [45658, 0])).toEqual(["2025-01-01", "-"]);
    expect(parseColValues('[Red][$-409][=0]* -"N/A"_);yyyy-mm-dd', [45658, 0])).toEqual([
      "2025-01-01",
      "-N/A",
    ]);
    expect(parseColValues('[=0]"";[h]:mm:ss', [1.5, 0])).toEqual(["36:00:00", ""]);

    // Conditional temporal section 1 followed by static literal else section
    expect(parseColValues('[>0]yyyy-mm-dd;""', [45658, 0, -5])).toEqual(["2025-01-01", "", ""]);
    expect(parseColValues('[>0]yyyy-mm-dd;"N/A"', [45658, 0, -5])).toEqual([
      "2025-01-01",
      "N/A",
      "N/A",
    ]);

    // Direct API contract checks
    expect(classifyExcelTemporalFormat('[=0]"";yyyy-mm-dd')).toBe("date");
    expect(parseExcelTemporalRule('[<0]"";[=0]"-";hh:mm:ss;@')).toEqual({
      kind: "time",
      branches: [
        { op: "<", threshold: 0, outcome: { type: "literal", value: "" } },
        { op: "=", threshold: 0, outcome: { type: "literal", value: "-" } },
      ],
      fallback: { type: "temporal", kind: "time" },
    });
  });

  it("evaluates multi-section conditional & unconditional ECMA-376 §18.8.31 temporal formats without fabricating 1899 dates (P1-5)", () => {
    const escapeXmlAttr = (s: string) =>
      s
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    const buildMultiRowStyledXlsx = (formatCode: string, values: number[]): string => {
      const dataRows = values
        .map(
          (val, idx) =>
            `<row r="${idx + 2}"><c r="A${idx + 2}" t="inlineStr"><is><t>R${idx + 1}</t></is></c><c r="B${idx + 2}" s="1"><v>${val}</v></c></row>`,
        )
        .join("");
      const archive = zipSync({
        "xl/workbook.xml": strToU8(
          `<?xml version="1.0" encoding="UTF-8"?>` +
            `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
            `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
            `<sheets><sheet name="MultiSec" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        ),
        "xl/_rels/workbook.xml.rels": strToU8(
          `<?xml version="1.0" encoding="UTF-8"?>` +
            `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
            `<Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
        ),
        "xl/styles.xml": strToU8(
          `<?xml version="1.0" encoding="UTF-8"?>` +
            `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
            `<numFmts count="1"><numFmt numFmtId="164" formatCode="${escapeXmlAttr(formatCode)}"/></numFmts>` +
            `<cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs>` +
            `</styleSheet>`,
        ),
        "xl/worksheets/sheet1.xml": strToU8(
          `<?xml version="1.0" encoding="UTF-8"?>` +
            `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
            `<sheetData>` +
            `<row r="1"><c r="A1" t="inlineStr"><is><t>label</t></is></c><c r="B1" t="inlineStr"><is><t>val</t></is></c></row>` +
            dataRows +
            `</sheetData></worksheet>`,
        ),
      });
      let bin = "";
      for (let i = 0; i < archive.length; i += 1) bin += String.fromCharCode(archive[i]);
      return btoa(bin);
    };

    const parseColValues = (formatCode: string, values: number[]): string[] => {
      const parsed = parseXlsxBase64(buildMultiRowStyledXlsx(formatCode, values));
      const tbl = parseCsvTable(parsed.sheets[0].csv, true, "zh-CN");
      return tbl.rows.map((r) => r.column_1);
    };

    // 1. Two conditional sections (temporal in section 1, conditional guard in section 2, optional 3rd else)
    expect(parseColValues('[>0]yyyy-mm-dd;[<=0]"N/A"', [45658, 0, -5])).toEqual([
      "2025-01-01",
      "N/A",
      "N/A",
    ]);
    expect(parseColValues('[>0]yyyy-mm-dd;[=0]""', [45658, 0, -5])).toEqual([
      "2025-01-01",
      "",
      "-5",
    ]);
    expect(parseColValues('[>0]yyyy-mm-dd;[=0]"-";""', [45658, 0, -5])).toEqual([
      "2025-01-01",
      "-",
      "",
    ]);
    expect(parseColValues('[>=1]yyyy-mm-dd;[<1]"N/A"', [45658, 1, 0, -5])).toEqual([
      "2025-01-01",
      "1900-01-01",
      "N/A",
      "N/A",
    ]);

    // 2. Conditional guard in section 1 + conditional temporal in section 2 + literal else in section 3
    expect(parseColValues('[<0]"ERR";[>0]yyyy-mm-dd;"ZERO"', [45658, 0, -5])).toEqual([
      "2025-01-01",
      "ZERO",
      "ERR",
    ]);
    expect(parseColValues('[=0]"-";[>0]yyyy-mm-dd;"NEG"', [45658, 0, -5])).toEqual([
      "2025-01-01",
      "-",
      "NEG",
    ]);

    // 3. Unconditional multi-section ECMA-376 §18.8.31 formats (pos;neg;zero;text and pos_or_zero;neg)
    expect(parseColValues('yyyy-mm-dd;;""', [45658, 0, -5])).toEqual(["2025-01-01", "", ""]);
    expect(parseColValues('yyyy-mm-dd;yyyy-mm-dd;""', [45658, 0, -5])).toEqual([
      "2025-01-01",
      "",
      "1899-12-25",
    ]);
    expect(parseColValues('yyyy-mm-dd;;"N/A";@', [45658, 0, -5])).toEqual([
      "2025-01-01",
      "N/A",
      "",
    ]);
    expect(parseColValues('yyyy-mm-dd;"NEG"', [45658, 0, -5])).toEqual([
      "2025-01-01",
      "1899-12-30",
      "NEG",
    ]);

    // 4. Conditional temporal + numeric passthrough fallback
    expect(parseColValues("[>0]yyyy-mm-dd;0", [45658, 0, -5])).toEqual([
      "2025-01-01",
      "0",
      "-5",
    ]);
    expect(parseColValues("[>=1]yyyy-mm-dd;General", [45658, 0, -5])).toEqual([
      "2025-01-01",
      "0",
      "-5",
    ]);

    // 5. Negative checks: non-temporal formats and unreachable trailing sections still return null
    expect(classifyExcelTemporalFormat('0.00;"N/A"')).toBeNull();
    expect(classifyExcelTemporalFormat('[=0]"";0.00;yyyy-mm-dd')).toBeNull();
    expect(classifyExcelTemporalFormat('[=0]"";;;yyyy-mm-dd')).toBeNull();
    expect(classifyExcelTemporalFormat('[=0]"";@"yyyy"')).toBeNull();
    expect(classifyExcelTemporalFormat('[>0]yyyy-mm-dd;[<=0]"N/A"')).toBe("date");
    expect(classifyExcelTemporalFormat('[<0]"ERR";[>0]yyyy-mm-dd;"ZERO"')).toBe("date");
    expect(classifyExcelTemporalFormat('yyyy-mm-dd;;"N/A";@')).toBe("date");
  });

  it("extracts raw <f> formulas per cell for read-only inspection (Feature 5)", () => {
    const archive = zipSync({
      "xl/workbook.xml": strToU8(
        `<?xml version="1.0" encoding="UTF-8"?>` +
          `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
          `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
          `<sheets><sheet name="Budget" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        `<?xml version="1.0" encoding="UTF-8"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
      ),
      "xl/worksheets/sheet1.xml": strToU8(
        `<?xml version="1.0" encoding="UTF-8"?>` +
          `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
          `<sheetData>` +
          `<row r="1"><c r="A1" t="inlineStr"><is><t>Q1</t></is></c><c r="B1" t="inlineStr"><is><t>Q2</t></is></c><c r="C1" t="inlineStr"><is><t>Total</t></is></c></row>` +
          `<row r="2"><c r="A2"><v>10</v></c><c r="B2"><v>25</v></c><c r="C2"><f>SUM(A2:B2)</f><v>35</v></c></row>` +
          `</sheetData></worksheet>`,
      ),
    });
    let bin = "";
    for (let i = 0; i < archive.length; i += 1) bin += String.fromCharCode(archive[i]);
    const parsed = parseXlsxBase64(btoa(bin));
    expect(parsed.hasFormulas).toBe(true);
    expect(parsed.sheets[0].formulas).toEqual({ "1:2": "SUM(A2:B2)" });
  });
});
