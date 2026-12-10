import { describe, expect, it } from "vitest";
import {
  addJsonTableRow,
  applyJsonTableCellEdit,
  buildJsonTableModel,
  coerceEditedTableValue,
  computeJsonColumnStats,
  deleteJsonTableRows,
  discoverJsonTables,
  duplicateJsonTableRow,
} from "./jsonTable";

describe("JSON Module 5: jsonTable (arrays, keyed dictionaries, ES hits unwrap)", () => {
  it("auto-discovers Elasticsearch hits.hits[*]._source and writes edits back into _source", () => {
    const esResponse = {
      took: 12,
      hits: {
        total: { value: 2 },
        hits: [
          { _index: "orders", _id: "ORD_1", _score: 1.5, _source: { user: "alice", amount: 120, paid: true } },
          { _index: "orders", _id: "ORD_2", _score: 1.2, _source: { user: "bob", amount: 80, paid: false } },
        ],
      },
    };

    const sources = discoverJsonTables(esResponse);
    expect(sources[0].kind).toBe("es-hits");
    expect(sources[0].id).toBe("$.hits.hits");

    const model = buildJsonTableModel(esResponse, sources[0]);
    expect(model.rows).toHaveLength(2);
    expect(model.columns.map((c) => c.label)).toContain("_id");
    expect(model.columns.map((c) => c.label)).toContain("amount");
    expect(model.rows[0].user).toBe("alice");

    const edited = applyJsonTableCellEdit(esResponse, sources[0], 0, "amount", 250);
    expect((edited.nextRoot as typeof esResponse).hits.hits[0]._source.amount).toBe(250);
  });

  it("supports homogeneous keyed dictionaries with editable __key first column and row duplication", () => {
    const godotDict = {
      nodes: {
        DLG_010: { speaker: "Hero", hp: 100 },
        DLG_020: { speaker: "NPC", hp: 50 },
      },
    };

    const sources = discoverJsonTables(godotDict);
    const dictSrc = sources.find((s) => s.kind === "dict")!;
    expect(dictSrc.id).toBe("$.nodes");

    const model = buildJsonTableModel(godotDict, dictSrc);
    expect(model.columns[0].isKeyCol).toBe(true);
    expect(model.rows.map((r) => r.__key)).toEqual(["DLG_010", "DLG_020"]);

    // Rename key
    const renamed = applyJsonTableCellEdit(godotDict, dictSrc, "DLG_010", "__key", "DLG_015");
    expect(renamed.error).toBeUndefined();
    expect(Object.keys((renamed.nextRoot as typeof godotDict).nodes)).toEqual(["DLG_015", "DLG_020"]);

    // Duplicate row with smart ID increment
    const duped = duplicateJsonTableRow(godotDict, dictSrc, "DLG_020") as typeof godotDict;
    expect(Object.keys(duped.nodes)).toEqual(["DLG_010", "DLG_020", "DLG_030"]);
  });

  it("preserves types on cell edit, supports add/delete rows, and computes numeric column stats", () => {
    // Strict type coercion
    expect(coerceEditedTableValue("42", 10, "number")).toEqual({ ok: true, value: 42 });
    expect(coerceEditedTableValue("not-a-num", 10, "number")).toEqual({ ok: false, error: "number" });
    expect(coerceEditedTableValue("00123", "00100", "string")).toEqual({ ok: true, value: "00123" });
    expect(coerceEditedTableValue("false", true, "boolean")).toEqual({ ok: true, value: false });

    const arr = [
      { id: 1, price: 10.5 },
      { id: 2, price: 19.5 },
    ];
    const [src] = discoverJsonTables(arr);
    const model = buildJsonTableModel(arr, src);
    const priceCol = model.columns.find((c) => c.field === "price")!;
    const stats = computeJsonColumnStats(model.rows, priceCol);
    expect(stats.sum).toBe(30);
    expect(stats.avg).toBe(15);
    expect(stats.uniqueCount).toBe(2);

    const added = addJsonTableRow(arr, src) as typeof arr;
    expect(added).toHaveLength(3);
    expect(added[2]).toEqual({ id: 3, price: 0 });

    const deleted = deleteJsonTableRows(added, src, [0, 2]) as typeof arr;
    expect(deleted).toEqual([{ id: 2, price: 19.5 }]);
  });
});
