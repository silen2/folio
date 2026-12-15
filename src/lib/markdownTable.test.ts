import { describe, expect, it } from "vitest";
import {
  deleteMdTableColumn,
  deleteMdTableRow,
  findMarkdownTableAtOffset,
  formatAllMarkdownTables,
  formatMarkdownTable,
  insertMdTableColumn,
  insertMdTableRow,
  setMdTableColumnAlign,
  visualCellWidth,
} from "./markdownTable";

describe("Markdown CJK-aware table formatter & structural editor", () => {
  it("computes CJK visual widths and aligns mixed Chinese/English tables cleanly", () => {
    expect(visualCellWidth("ABC")).toBe(3);
    expect(visualCellWidth("中文")).toBe(4);
    expect(visualCellWidth("ID编码")).toBe(6);

    const doc = [
      "# 文档",
      "",
      "| 名称 | Price | 备注 |",
      "| --- | ---: | :---: |",
      "| 苹果 | 12 | 甜 |",
      "| Apple | 1200 | OK |",
      "",
      "```markdown",
      "| 不应被修改 | a |",
      "| --- | --- |",
      "| 1 | 2 |",
      "```",
    ].join("\n");

    const res = formatAllMarkdownTables(doc);
    expect(res.formattedCount).toBe(1);
    const lines = res.text.split("\n");
    // All 4 rows of the aligned table have identical visual display width!
    expect(visualCellWidth(lines[2])).toBe(visualCellWidth(lines[3]));
    expect(visualCellWidth(lines[2])).toBe(visualCellWidth(lines[4]));
    expect(visualCellWidth(lines[2])).toBe(visualCellWidth(lines[5]));
    // Fenced code block table remained untouched!
    expect(lines[8]).toBe("| 不应被修改 | a |");
  });

  it("locates Markdown table at cursor offset and performs row/col/alignment mutations", () => {
    const doc = "| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |";
    const offsetInRow1Col1 = doc.indexOf("2");
    const match = findMarkdownTableAtOffset(doc, offsetInRow1Col1);
    expect(match).not.toBeNull();
    expect(match?.activeRowIndex).toBe(0);
    expect(match?.activeColIndex).toBe(1);

    let tbl = match!.table;
    tbl = insertMdTableRow(tbl, 0, "below");
    expect(tbl.rows).toHaveLength(3);
    tbl = insertMdTableColumn(tbl, 1, "right", "C");
    expect(tbl.headers).toEqual(["A", "B", "C"]);
    tbl = setMdTableColumnAlign(tbl, 2, "right");
    expect(tbl.alignments[2]).toBe("right");

    const formatted = formatMarkdownTable(tbl);
    expect(formatted).toContain("---:");

    tbl = deleteMdTableRow(tbl, 1);
    expect(tbl.rows).toHaveLength(2);
    tbl = deleteMdTableColumn(tbl, 2);
    expect(tbl.headers).toEqual(["A", "B"]);
  });

  it("ignores lazy continuation lines in nested lists and preserves outer list indent after formatting", () => {
    const lazy = "- outer\n  - inner\n  | A | B |\n  |---|---|\n  | 1 | 2 |";
    expect(formatAllMarkdownTables(lazy)).toEqual({ text: lazy, formattedCount: 0 });

    const wideGap = "- outer\n  100. inner\n      | A | B |\n      |---|---|\n      | 1 | 2 |";
    expect(formatAllMarkdownTables(wideGap)).toEqual({ text: wideGap, formattedCount: 0 });

    const dedentedBody = "- outer\n  - inner\n    | A | B |\n    |---|---|\n  | 1 | 2 |";
    const dedentedRes = formatAllMarkdownTables(dedentedBody);
    expect(dedentedRes.formattedCount).toBe(1);
    expect(dedentedRes.text.endsWith("\n  | 1 | 2 |")).toBe(true);
  });

  it("splits table cells on unescaped pipes before inline code spans (GFM §4.10) and skips HTML/display-math blocks", () => {
    // P0-2: backticks spanning across cells must NOT merge columns
    const crossTickDoc = "| A | B |\n| --- | --- |\n| left ` | right ` |";
    const crossMatch = findMarkdownTableAtOffset(crossTickDoc, crossTickDoc.indexOf("right"));
    expect(crossMatch?.table.rows[0]).toEqual(["left `", "right `"]);
    expect(crossMatch?.activeColIndex).toBe(1);

    const headerCodePipeDoc = "| `a | b` |\n| --- | --- |\n| 1 | 2 |";
    const headerMatch = findMarkdownTableAtOffset(headerCodePipeDoc, headerCodePipeDoc.indexOf("2"));
    expect(headerMatch?.table.headers).toEqual(["`a", "b`"]);
    expect(headerMatch?.table.rows).toEqual([["1", "2"]]);
    expect(headerMatch?.activeColIndex).toBe(1);

    // Escaped pipe inside inline code stays in the same cell
    const escapedPipeDoc = "| A | B |\n| --- | --- |\n| `a \\| b` | target |";
    const escMatch = findMarkdownTableAtOffset(escapedPipeDoc, escapedPipeDoc.indexOf("target"));
    expect(escMatch?.table.rows[0]).toEqual(["`a \\| b`", "target"]);
    expect(escMatch?.activeColIndex).toBe(1);

    // P1-18 + P1-20: skip display math inside quotes/nested lists and CommonMark §4.6 HTML blocks
    const skipDoc = [
      "> $$",
      "> | A | B |",
      "> |---|---|",
      "> $$",
      "",
      "- a",
      "  - b",
      "    $$",
      "    | C | D |",
      "    |---|---|",
      "    $$",
      "",
      "<div>",
      "| E | F |",
      "|---|---|",
      "</div>",
      "",
      "<pre>",
      "| G | H |",
      "|---|---|",
      "</pre>",
    ].join("\n");
    expect(formatAllMarkdownTables(skipDoc)).toEqual({ text: skipDoc, formattedCount: 0 });

    // P1-16: reject bullet-list interrupting delimiter rows (`- | -`, `- |-`) while allowing valid delimiters
    expect(findMarkdownTableAtOffset("a | b\n- | -", 0)).toBeNull();
    expect(formatAllMarkdownTables("a | b\n- | -")).toEqual({
      text: "a | b\n- | -",
      formattedCount: 0,
    });
    expect(findMarkdownTableAtOffset("a | b\n-|-", 0)?.table.headers).toEqual(["a", "b"]);
    expect(findMarkdownTableAtOffset("a | b\n-- | --", 0)?.table.headers).toEqual(["a", "b"]);
    expect(findMarkdownTableAtOffset("| a | b |\n| - | - |", 0)?.table.headers).toEqual(["a", "b"]);

    // Round-17 P1-14: empty list item followed by blank line closes the item -> 4-space indented table is code, not a GFM table
    const emptyListCodeTable = "-\n\n    | a | b |\n    | - | - |";
    expect(findMarkdownTableAtOffset(emptyListCodeTable, 8)).toBeNull();
    expect(formatAllMarkdownTables(emptyListCodeTable)).toEqual({
      text: emptyListCodeTable,
      formattedCount: 0,
    });
  });
});
