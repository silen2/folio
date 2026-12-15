import { describe, expect, it } from "vitest";
import { parseCsvTable } from "./csv";
import { parseCsvTableAsync } from "./csvAsync";
import {
  addCsvColumn,
  analyzeLocalizationCsv,
  applyClipboardMatrixToTable,
  applyCsvHistoryEntry,
  batchReplaceCsvCells,
  clearCsvColumnWidths,
  cloneCsvRowAt,
  computeCsvGroupBy,
  computeCsvTableDiff,
  deduplicateCsvByColumn,
  deleteCsvColumn,
  detectGodotLocalizationCsv,
  exportCsvToJson,
  exportCsvToMarkdownTable,
  exportCsvToSqlInsert,
  exportCsvToSqlUpdate,
  fillDownCsvCells,
  formatColumnAsSqlInClause,
  loadCsvColumnWidths,
  mergeCsvColumns,
  moveCsvColumn,
  parseExcelClipboardMatrix,
  removeEmptyCsvRows,
  renameCsvColumn,
  saveCsvColumnWidths,
  serializeRowsToTsv,
  smartIncrementCellValue,
  splitCsvColumn,
  trimCsvWhitespace,
} from "./csvWorkbench";
import { getCsvCursorColumnInfo, parseCsvLineFieldSpans } from "./rainbowCsv";

describe("CSV Workbench core engine (Modules 1–6)", () => {
  it("handles column CRUD, reorder, smart row cloning, and Excel 2D TSV paste/copy", () => {
    const base = parseCsvTable("id,name\nDLG_010,Hero\nDLG_020,NPC", true, "zh-CN");

    const added = addCsvColumn(base, "role", "ally");
    expect(added.headers).toEqual(["id", "name", "role"]);
    expect(added.rows[0].column_2).toBe("ally");

    const renamed = renameCsvColumn(added, "column_2", "faction");
    expect(renamed.headers).toEqual(["id", "name", "faction"]);

    const moved = moveCsvColumn(renamed, 2, 1);
    expect(moved.headers).toEqual(["id", "faction", "name"]);

    const deleted = deleteCsvColumn(moved, "column_2");
    expect(deleted.headers).toEqual(["id", "name"]);

    // Smart clone increments DLG_010 -> DLG_030 (skipping existing DLG_020!)
    expect(smartIncrementCellValue("1001")).toBe("1002");
    expect(smartIncrementCellValue("DLG_010")).toBe("DLG_020");
    const cloned = cloneCsvRowAt(deleted, 0);
    expect(cloned.rows.map((r) => r.column_0)).toEqual(["DLG_010", "DLG_030", "DLG_020"]);

    // Excel 2D paste with quoted multiline cell + automatic row/column expansion
    const matrix = parseExcelClipboardMatrix('A1\t"B1\nLine2"\tC1\nA2\tB2\tC2\n');
    expect(matrix).toEqual([
      ["A1", "B1\nLine2", "C1"],
      ["A2", "B2", "C2"],
    ]);
    const pasted = applyClipboardMatrixToTable(base, matrix, 1, 0, true);
    expect(pasted.addedRows).toBe(1);
    expect(pasted.addedCols).toBe(1);
    expect(pasted.table.rows[1].column_1).toBe("B1\nLine2");
    expect(pasted.table.rows[2].column_2).toBe("C2");

    const tsv = serializeRowsToTsv(base, base.rows);
    expect(tsv).toContain("id\tname");
    expect(tsv).toContain("DLG_010\tHero");
  });

  it("runs Godot Localization QA checks: completion, duplicates, placeholders, BBCode, and length", () => {
    const csv = [
      "keys,zh,en,ja",
      "DLG_001,[color=gold]你好 {player}[/color],[color=gold]Hello {player}[/color],こんにちは {player}",
      "DLG_002,金币 +{num},Gold +0,",
      "DLG_002,[shake]重复且未闭合,[shake]Unclosed,重複キー",
    ].join("\n");
    const table = parseCsvTable(csv, true, "zh-CN");
    const detected = detectGodotLocalizationCsv(table);
    expect(detected.isLocalization).toBe(true);
    expect(detected.langCols.map((c) => c.header)).toEqual(["zh", "en", "ja"]);

    const qa = analyzeLocalizationCsv(table, {
      keyColKey: detected.keyColKey,
      baseLangKey: "column_1",
      langColKeys: ["column_1", "column_2", "column_3"],
      maxLength: 20,
    });

    expect(qa.duplicateKeyCount).toBe(2);
    expect(qa.placeholderErrorCount).toBe(1); // DLG_002 en missing {num}
    expect(qa.bbcodeErrorCount).toBe(2); // DLG_002 row 2 zh & en unclosed [shake]
    expect(qa.missingRowIds.size).toBe(1); // DLG_002 ja missing
    expect(qa.langStats.find((s) => s.header === "ja")?.percent).toBe(67);
  });

  it("supports SQL data wrangling: dedup, trim, remove empty, regex replace, split & merge columns", () => {
    const csv = [
      "id,full_name,status",
      "1001, Alice Smith , active ",
      "1001, Alice Smith , active ",
      " , , ",
      "1002,Bob Jones,",
    ].join("\n");
    const table = parseCsvTable(csv, true, "zh-CN");

    const noEmpty = removeEmptyCsvRows(table);
    expect(noEmpty.removedCount).toBe(1);

    const trimmed = trimCsvWhitespace(noEmpty.table);
    expect(trimmed.changedCells).toBeGreaterThan(0);

    const deduped = deduplicateCsvByColumn(trimmed.table, "column_0");
    expect(deduped.removedCount).toBe(1);
    expect(deduped.table.rows).toHaveLength(2);

    const filled = batchReplaceCsvCells(deduped.table, {
      colKey: "column_2",
      find: "",
      replace: "pending",
      fillEmptyOnly: true,
    });
    expect(filled.replacedCount).toBe(1);
    expect(filled.table.rows[1].column_2).toBe("pending");

    const split = splitCsvColumn(filled.table, "column_1", " ");
    expect(split.headers).toContain("full_name_1");
    expect(split.rows[0].column_3).toBe("Alice");
    expect(split.rows[0].column_4).toBe("Smith");

    const merged = mergeCsvColumns(split, "column_3", "column_4", "-", "slug");
    expect(merged.rows[0].column_5).toBe("Alice-Smith");
  });

  it("exports SQL INSERT/UPDATE, JSON Array/Dict preserving Snowflake IDs, and aligned Markdown tables", () => {
    const csv = [
      "id,name,score,note",
      "1829304819203847169,Alice,95,O'Brien",
      "1829304819203847170,Bob,NULL,",
    ].join("\n");
    const table = parseCsvTable(csv, true, "zh-CN");

    const insertSql = exportCsvToSqlInsert(table, table.rows, { tableName: "users" });
    expect(insertSql).toContain("INSERT INTO `users` (`id`, `name`, `score`, `note`)");
    expect(insertSql).toContain("'O''Brien'");
    expect(insertSql).toContain("1829304819203847169");
    expect(insertSql).toContain("NULL");

    const updateSql = exportCsvToSqlUpdate(table, table.rows, {
      tableName: "users",
      primaryKeyCol: "column_0",
    });
    expect(updateSql).toContain(
      "UPDATE `users` SET `name` = 'Alice', `score` = 95, `note` = 'O''Brien' WHERE `id` = 1829304819203847169;",
    );

    const jsonArr = JSON.parse(
      exportCsvToJson(table, table.rows, { mode: "array", inferTypes: true }),
    );
    // Snowflake 19-digit ID stays string (zero precision loss!), score becomes number/null
    expect(jsonArr[0].id).toBe("1829304819203847169");
    expect(jsonArr[0].score).toBe(95);
    expect(jsonArr[1].score).toBeNull();

    const jsonDict = JSON.parse(
      exportCsvToJson(table, table.rows, { mode: "dict", keyCol: "column_0", inferTypes: true }),
    );
    expect(jsonDict["1829304819203847169"].name).toBe("Alice");

    const md = exportCsvToMarkdownTable(table, table.rows);
    expect(md).toContain("| id | name | score | note |");
    expect(md).toContain("| --- | --- | --- | --- |");
  });

  it("computes primary-key-aligned cell-level CSV table Diff across added/removed/modified rows and columns", () => {
    const left = parseCsvTable("keys,zh,en\nDLG_1,你好,Hello\nDLG_2,再见,Bye", true, "zh-CN");
    const right = parseCsvTable(
      "keys,zh,en,ja\nDLG_1,你好,Hi there,こんにちは\nDLG_3,新台词,New,新しい",
      true,
      "zh-CN",
    );

    const diff = computeCsvTableDiff(left, right);
    expect(diff.activeKeyHeader).toBe("keys");
    expect(diff.addedCols).toEqual(["ja"]);
    expect(diff.addedRows).toBe(1);
    expect(diff.removedRows).toBe(1);
    expect(diff.modifiedRows).toBe(1);
    expect(diff.modifiedCells).toBe(1); // DLG_1 en: Hello -> Hi there

    const dlg1 = diff.rows.find((r) => r.rowKeyLabel === "DLG_1")!;
    expect(dlg1.status).toBe("modified");
    expect(dlg1.cells.find((c) => c.header === "en")).toEqual({
      header: "en",
      status: "modified",
      leftValue: "Hello",
      rightValue: "Hi there",
    });
  });

  it("formats SQL IN clauses (numeric/Snowflake/strings), supports Excel Fill Down, patch undo/redo, col widths & async parse", async () => {
    const table = parseCsvTable(
      "id,code,name\n1829304819203847169,DLG_01,Alice\n1829304819203847170,DLG_01,O'Brien\nNULL,,Bob",
      true,
      "zh-CN",
    );

    const idIn = formatColumnAsSqlInClause(table.rows, "column_0");
    expect(idIn.isNumeric).toBe(true);
    expect(idIn.count).toBe(2);
    expect(idIn.sql).toBe("IN (1829304819203847169, 1829304819203847170)");

    const nameIn = formatColumnAsSqlInClause(table.rows, "column_2", { columnName: "name" });
    expect(nameIn.isNumeric).toBe(false);
    expect(nameIn.sql).toBe("`name` IN ('Alice', 'O''Brien', 'Bob')");

    // Excel Ctrl+D Fill Down (single cell copies row above; multi-row fills from top selected row)
    const filledSingle = fillDownCsvCells(table, [2], "column_1");
    expect(filledSingle.updatedCount).toBe(1);
    expect(filledSingle.table.rows[2].column_1).toBe("DLG_01");

    // Incremental patch undo / redo without full-table snapshot
    const patchEntry = { kind: "cells" as const, patches: filledSingle.patches };
    const undone = applyCsvHistoryEntry(filledSingle.table, patchEntry, "undo");
    expect(undone.rows[2].column_1).toBe("");
    const redone = applyCsvHistoryEntry(undone, patchEntry, "redo");
    expect(redone.rows[2].column_1).toBe("DLG_01");

    // Per-file column width persistence
    saveCsvColumnWidths("D:\\ws\\orders.csv", { column_0: 185, column_1: 240 });
    expect(loadCsvColumnWidths("d:\\ws\\orders.csv")).toEqual({ column_0: 185, column_1: 240 });
    clearCsvColumnWidths("D:\\ws\\orders.csv");
    expect(loadCsvColumnWidths("D:\\ws\\orders.csv")).toEqual({});

    // Async parser fallback
    const asyncParsed = await parseCsvTableAsync("a,b\n1,2", true, "zh-CN");
    expect(asyncParsed.rows).toHaveLength(1);
    expect(asyncParsed.rows[0].column_1).toBe("2");
  });

  it("tokenizes RFC 4180 Rainbow CSV fields, resolves cursor header, and computes Group By aggregations", () => {
    const csvDoc = 'id,region,amount,note\n1,EU,120,"hello, ""world"""\n2,EU,80,ok\n3,US,50,ok\n4,,30,empty\n';
    const line1 = '1,EU,120,"hello, ""world"""';
    const spans = parseCsvLineFieldSpans(line1, ",");
    expect(spans).toHaveLength(4);
    expect(spans.map((s) => s.colIndex)).toEqual([0, 1, 2, 3]);
    expect(line1.slice(spans[3].from, spans[3].to)).toBe('"hello, ""world"""');

    // Cursor inside quoted 4th field should resolve to header "note" (colIndex 3)
    const noteOffset = csvDoc.indexOf('world');
    expect(getCsvCursorColumnInfo(csvDoc, noteOffset, ",")).toEqual({
      colIndex: 3,
      header: "note",
    });

    // Sparse empty header column shouldn't shift subsequent header names
    const sparseDoc = "id,,amount\n1,,99";
    expect(getCsvCursorColumnInfo(sparseDoc, sparseDoc.indexOf("99"), ",")).toEqual({
      colIndex: 2,
      header: "amount",
    });

    // Consecutive empty fields & leading newline resolve accurate column indices
    const emptyFieldsDoc = "a,b,c,d\n1,,,4";
    expect(getCsvCursorColumnInfo(emptyFieldsDoc, emptyFieldsDoc.indexOf(",,,") + 2, ",")).toEqual({
      colIndex: 2,
      header: "c",
    });
    expect(getCsvCursorColumnInfo("\na,b\n1,2", 0, ",")).toEqual({
      colIndex: 0,
      header: "Col 1",
    });

    // Group By aggregation on region with metric column amount
    const parsed = parseCsvTable(csvDoc, true, "zh-CN");
    const buckets = computeCsvGroupBy(parsed.rows, "column_1", "column_2");
    expect(buckets).toHaveLength(3);
    expect(buckets[0]).toMatchObject({
      value: "EU",
      isEmpty: false,
      count: 2,
      sum: 200,
      avg: 100,
    });
    const emptyBucket = buckets.find((b) => b.isEmpty);
    expect(emptyBucket).toMatchObject({
      value: "",
      isEmpty: true,
      count: 1,
      sum: 30,
      avg: 30,
    });
  });

  it("aligns duplicate-key CSV diffs in FIFO order and scales linearly O(N) on 20,000 duplicate keys (P2-15)", () => {
    const left = parseCsvTable(
      ["status,val", "active,a1", "active,a2", "active,a3", "closed,c1"].join("\n"),
      true,
      "zh-CN",
    );
    const right = parseCsvTable(
      ["status,val", "active,a1", "active,a2_mod", "closed,c1", "closed,c2"].join("\n"),
      true,
      "zh-CN",
    );

    const diff = computeCsvTableDiff(left, right, "status");
    expect(diff.activeKeyHeader).toBe("status");
    expect(diff.addedRows).toBe(1);
    expect(diff.removedRows).toBe(1);
    expect(diff.modifiedRows).toBe(1);
    expect(diff.modifiedCells).toBe(1);
    expect(
      diff.rows.map((r) => ({
        key: r.rowKeyLabel,
        left: r.leftRowNumber,
        right: r.rightRowNumber,
        status: r.status,
      })),
    ).toEqual([
      { key: "active", left: 1, right: 1, status: "same" },
      { key: "active", left: 2, right: 2, status: "modified" },
      { key: "active", left: 3, right: undefined, status: "removed" },
      { key: "closed", left: 4, right: 3, status: "same" },
      { key: "closed", left: undefined, right: 4, status: "added" },
    ]);

    // 20,000 rows sharing the exact same alignment key must complete in linear O(N) time (< 400ms)
    const count = 20_000;
    const bigLeftRows = Array.from({ length: count }, (_, i) => ({
      __rowId: `l-${i}`,
      column_0: "DUP",
      column_1: String(i),
    }));
    const bigRightRows = Array.from({ length: count + 1 }, (_, i) => ({
      __rowId: `r-${i}`,
      column_0: "DUP",
      column_1: i === count - 1 ? "changed" : String(i),
    }));
    const bigLeft = {
      headers: ["key", "val"],
      keys: ["column_0", "column_1"],
      rows: bigLeftRows,
      delimiter: ",",
    };
    const bigRight = {
      headers: ["key", "val"],
      keys: ["column_0", "column_1"],
      rows: bigRightRows,
      delimiter: ",",
    };

    const start = performance.now();
    const bigDiff = computeCsvTableDiff(bigLeft, bigRight, "key");
    const elapsedMs = performance.now() - start;

    expect(bigDiff.rows).toHaveLength(count + 1);
    expect(bigDiff.modifiedRows).toBe(1);
    expect(bigDiff.modifiedCells).toBe(1);
    expect(bigDiff.addedRows).toBe(1);
    expect(bigDiff.removedRows).toBe(0);
    expect(elapsedMs).toBeLessThan(400);
  });
});
