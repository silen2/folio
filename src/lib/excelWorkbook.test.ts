import { describe, expect, it } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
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
});
