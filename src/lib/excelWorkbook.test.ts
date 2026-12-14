import { describe, expect, it } from "vitest";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import {
  buildXlsxBase64,
  buildXlsxBase64FromCsvTable,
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
});
