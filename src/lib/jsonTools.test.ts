import { describe, expect, it } from "vitest";
import {
  addJsonObjectField,
  appendJsonArrayItem,
  applyHexColorPick,
  convertJsonValueType,
  deleteJsonNodeAtPath,
  detectEmbeddedJsonString,
  detectHexColor,
  detectJsonIndent,
  detectJsonStructuralAnomalies,
  detectUnixTimestamp,
  diagnoseJsonSyntax,
  duplicateJsonNodeAtPath,
  formatJsonWithDetectedIndent,
  incrementSmartToken,
  isEscapedJsonStringPayload,
  jsonPathAtOffset,
  minifyAndEscapeJson,
  reEscapeEmbeddedJson,
  renameJsonKeyAtPath,
  repairDirtyJson,
  setJsonValueAtPath,
  smartUnescapeJson,
  sortJsonKeysDeep,
  summarizeJsonContainer,
} from "./jsonTools";
import { transformJson } from "./json";
import { evaluateJsonPath } from "./jsonPath";

describe("JSON Module 1: jsonTools", () => {
  it("sorts object keys recursively while keeping array item order intact", () => {
    const raw = JSON.stringify({
      z: 1,
      a: [{ c: 3, b: 2 }, { y: true, x: false }],
      m: { beta: "b", alpha: "a" },
    });
    const sorted = sortJsonKeysDeep(raw);
    expect(sorted).toBe(
      JSON.stringify(
        {
          a: [{ b: 2, c: 3 }, { x: false, y: true }],
          m: { alpha: "a", beta: "b" },
          z: 1,
        },
        null,
        2,
      ),
    );
  });

  it("peels single, double, and raw unquoted Redis escaped JSON strings and round-trips minify+escape", () => {
    const singleEscaped = JSON.stringify(JSON.stringify({ userId: 1001, roles: ["ADMIN"] }));
    expect(isEscapedJsonStringPayload(singleEscaped)).toBe(true);
    const r1 = smartUnescapeJson(singleEscaped);
    expect(r1.layers).toBe(1);
    expect(JSON.parse(r1.result)).toEqual({ userId: 1001, roles: ["ADMIN"] });

    const doubleEscaped = JSON.stringify(singleEscaped);
    expect(isEscapedJsonStringPayload(doubleEscaped)).toBe(true);
    const r2 = smartUnescapeJson(doubleEscaped);
    expect(r2.layers).toBe(2);
    expect(JSON.parse(r2.result)).toEqual({ userId: 1001, roles: ["ADMIN"] });

    const rawUnquoted = '{\\"orderId\\":9527,\\"status\\":\\"PAID\\"}';
    const r3 = smartUnescapeJson(rawUnquoted);
    expect(r3.layers).toBeGreaterThanOrEqual(1);
    expect(JSON.parse(r3.result)).toEqual({ orderId: 9527, status: "PAID" });

    // Round-trip back for pasting into Redis
    const redisReady = minifyAndEscapeJson(r3.result);
    expect(redisReady).toBe('{\\"orderId\\":9527,\\"status\\":\\"PAID\\"}');
    expect(JSON.parse(transformJson(redisReady, "smartUnescape"))).toEqual({
      orderId: 9527,
      status: "PAID",
    });
  });

  it("repairs dirty JSON5/Java-log strings without corrupting URLs inside strings", () => {
    const dirty = `{
      // Elasticsearch endpoint config
      host: 'https://es.internal:9200/logs//search',
      /* block comment with "quotes" */
      'retries': 3,
      tags: ['java', 'redis',],
    }`;
    const fixed = repairDirtyJson(dirty);
    expect(JSON.parse(fixed)).toEqual({
      host: "https://es.internal:9200/logs//search",
      retries: 3,
      tags: ["java", "redis"],
    });
  });

  it("diagnoses syntax errors with exact line/column and suggests auto-repair or unescape hints", () => {
    expect(diagnoseJsonSyntax('{"ok": true}')).toBeNull();

    const trailingComma = '{\n  "a": 1,\n  "b": 2,\n}';
    const d1 = diagnoseJsonSyntax(trailingComma);
    expect(d1).not.toBeNull();
    expect(d1?.line).toBeGreaterThanOrEqual(3);
    expect(d1?.repairHint).toBe("repair");

    const rawRedis = '{\\"key\\": \\"val\\"}';
    const d2 = diagnoseJsonSyntax(rawRedis);
    expect(d2).not.toBeNull();
    expect(d2?.repairHint).toBe("unescape");
  });

  it("runs diagnoseJsonSyntax and repairDirtyJson in linear time on 4,000 pretty-printed objects (< 400ms)", () => {
    const items = Array.from({ length: 4000 }, (_, i) => ({
      id: i,
      label: `item_${i}`,
      enabled: i % 2 === 0,
    }));
    const validPretty = JSON.stringify(items, null, 2);
    const dirtyWithTrailingComma = validPretty.replace(/\n\]$/, ",\n]");

    const start = performance.now();
    const diag = diagnoseJsonSyntax(dirtyWithTrailingComma);
    const repaired = repairDirtyJson(dirtyWithTrailingComma);
    const elapsed = performance.now() - start;

    expect(diag).not.toBeNull();
    expect(diag?.repairHint).toBe("repair");
    expect(repaired).toBe(validPretty);
    expect(elapsed).toBeLessThan(400);

    // Preserve rejection of invalid lone commas
    expect(() => repairDirtyJson("{,}")).toThrow();
    expect(() => repairDirtyJson("[,]")).toThrow();
    expect(() => repairDirtyJson("[1,,]")).toThrow();
  });

  it("computes sticky JSONPath breadcrumbs across deep nested ES queries and Godot nodes", () => {
    const esQuery = JSON.stringify(
      {
        query: {
          bool: {
            must: [
              { term: { status: "active" } },
              { match: { "user-name": "ada" } },
            ],
          },
        },
      },
      null,
      2,
    );

    const targetIdx = esQuery.indexOf('"ada"');
    const crumbs = jsonPathAtOffset(esQuery, targetIdx + 2);
    expect(crumbs.map((c) => c.label)).toEqual(["$", "query", "bool", "must", "[1]", "match", "user-name"]);
    expect(crumbs.at(-1)?.path).toBe('$.query.bool.must[1].match["user-name"]');

    // Resilient on partially typed invalid JSON
    const partial = '{\n  "nodes": {\n    "start": {\n      "text": "DLG_001"\n';
    const partialCrumbs = jsonPathAtOffset(partial, partial.length);
    expect(partialCrumbs.at(-1)?.path).toBe("$.nodes.start.text");
  });
});

describe("JSON Module 2: smart summaries & semantic value chips", () => {
  it("generates smart summaries for Godot dialogue nodes, ES hits, Java DTOs, and arrays", () => {
    const godotNode = {
      id: "DLG_010",
      speaker: "Hero",
      type: "choice",
      options: [{ text_code: "OPT_A", next_id: "DLG_020" }],
    };
    const godotChips = summarizeJsonContainer(godotNode);
    expect(godotChips).toEqual([
      { key: "id", value: "DLG_010", kind: "id" },
      { key: "speaker", value: "Hero", kind: "text" },
      { key: "type", value: "choice", kind: "meta" },
    ]);

    const esHit = {
      _index: "orders-2026",
      _id: "ORD_991",
      _score: 1.5,
      _source: { userName: "alice", status: "PAID", amount: 99 },
    };
    const esChips = summarizeJsonContainer(esHit);
    expect(esChips[0]).toEqual({ key: "_id", value: "ORD_991", kind: "id" });
    expect(esChips.some((c) => c.value === "alice")).toBe(true);
    expect(esChips.some((c) => c.value === "PAID")).toBe(true);

    const primitiveArr = summarizeJsonContainer(["hero", "mage", "rogue", "cleric"]);
    expect(primitiveArr).toEqual([{ value: '"hero", "mage", "rogue", +1', kind: "meta" }]);

    const objArr = summarizeJsonContainer([
      { code: "DLG_001", text: "Hi" },
      { code: "DLG_002", text: "Bye" },
      { code: "DLG_003", text: "End" },
    ]);
    expect(objArr).toEqual([{ value: "DLG_001, DLG_002, …", kind: "meta" }]);
  });

  it("detects 10/13-digit Unix timestamps safely while ignoring non-timestamp keys", () => {
    const secTs = detectUnixTimestamp(1700000000, "createdAt");
    expect(secTs).not.toBeNull();
    expect(secTs?.unit).toBe("s");
    expect(secTs?.isoText).toBe("2023-11-14T22:13:20.000Z");

    const msStrTs = detectUnixTimestamp("1700000000123", "updated_time");
    expect(msStrTs).not.toBeNull();
    expect(msStrTs?.unit).toBe("ms");
    expect(msStrTs?.localText).toMatch(/\.123$/);

    // Out of range (before 2000 or 18-digit snowflake ID)
    expect(detectUnixTimestamp(12345, "createdAt")).toBeNull();
    expect(detectUnixTimestamp("1856234567890123456", "id")).toBeNull();

    // Non-timestamp semantic keys excluded
    expect(detectUnixTimestamp(1380013800, "phone")).toBeNull();
    expect(detectUnixTimestamp(1700000000, "total_count")).toBeNull();
    // Positive time keyword overrides count
    expect(detectUnixTimestamp(1700000000, "expire_time")).not.toBeNull();
  });

  it("detects 1-layer and 2-layer embedded escaped JSON strings and round-trips re-escaping", () => {
    const layer1 = '{"userId":42,"roles":["ADMIN"]}';
    const meta1 = detectEmbeddedJsonString(layer1);
    expect(meta1).not.toBeNull();
    expect(meta1?.layers).toBe(1);
    expect(meta1?.kind).toBe("object");
    expect(meta1?.count).toBe(2);

    const reEscaped1 = reEscapeEmbeddedJson('{\n  "userId": 99\n}', 1);
    expect(reEscaped1).toBe('{"userId":99}');

    const layer2 = JSON.stringify(layer1);
    const meta2 = detectEmbeddedJsonString(layer2);
    expect(meta2?.layers).toBe(2);
    const reEscaped2 = reEscapeEmbeddedJson('{"ok":true}', 2);
    expect(JSON.parse(JSON.parse(reEscaped2) as string)).toEqual({ ok: true });

    // Non-container strings must not trigger
    expect(detectEmbeddedJsonString("hello world")).toBeNull();
    expect(detectEmbeddedJsonString('"plain string"')).toBeNull();
    expect(detectEmbeddedJsonString("12345")).toBeNull();
  });

  it("detects hex colors (#RGB/#RGBA/#RRGGBB/#RRGGBBAA) and preserves alpha & casing on pick", () => {
    const c8 = detectHexColor("#2563EBCC");
    expect(c8).not.toBeNull();
    expect(c8?.hex6).toBe("#2563eb");
    expect(c8?.alphaHex).toBe("cc");
    expect(c8?.uppercase).toBe(true);
    expect(applyHexColorPick(c8!, "#ff0055")).toBe("#FF0055CC");

    const c4 = detectHexColor("#f0a8");
    expect(c4?.hex6).toBe("#ff00aa");
    expect(c4?.alphaHex).toBe("88");
    expect(c4?.uppercase).toBe(false);
    expect(applyHexColorPick(c4!, "#112233")).toBe("#11223388");

    expect(detectHexColor("#12345")).toBeNull();
    expect(detectHexColor("2563EB")).toBeNull();
  });

  it("updates nested JSON paths immutably while preserving original indentation", () => {
    const source4 = JSON.stringify({ theme: { accent: "#112233" }, list: [{ id: 1 }] }, null, 4);
    expect(detectJsonIndent(source4)).toBe(4);

    const parsed = JSON.parse(source4) as unknown;
    const updated = setJsonValueAtPath(parsed, ["list", 0, "id"], 2);
    expect((parsed as { list: { id: number }[] }).list[0].id).toBe(1);
    const formatted = formatJsonWithDetectedIndent(source4, updated);
    expect(formatted).toContain('    "list": [');
    expect(JSON.parse(formatted).list[0].id).toBe(2);

    expect(detectJsonIndent('{"a":1}')).toBeUndefined();
    expect(detectJsonIndent('{\n\t"a": 1\n}')).toBe("\t");
  });
});

describe("JSON Module 4: in-place tree editing & smart clone", () => {
  it("increments zero-padded dialogue tokens with inferred step size and avoids collisions", () => {
    expect(incrementSmartToken("DLG_010", new Set(["DLG_000", "DLG_010"]))).toBe("DLG_020");
    expect(incrementSmartToken("DLG_010", new Set(["DLG_010"]))).toBe("DLG_011");
    expect(incrementSmartToken("intro", new Set(["intro", "intro_copy"]))).toBe("intro_2");
  });

  it("duplicates object keys & array elements with smart ID increment and adjacent insertion", () => {
    const dictDoc = {
      nodes: {
        DLG_000: { id: "DLG_000", text: "hi" },
        DLG_010: { id: "DLG_010", text: "mid" },
      },
    };
    const dupObj = duplicateJsonNodeAtPath(dictDoc, ["nodes"], "DLG_010");
    expect(dupObj.newKeyOrIndex).toBe("DLG_020");
    const nextNodes = (dupObj.nextRoot as { nodes: Record<string, { id: string }> }).nodes;
    expect(Object.keys(nextNodes)).toEqual(["DLG_000", "DLG_010", "DLG_020"]);
    expect(nextNodes.DLG_020.id).toBe("DLG_020");

    const arrDoc = { items: [{ id: 1001, name: "Sword" }, { id: 1002, name: "Shield" }] };
    const dupArr = duplicateJsonNodeAtPath(arrDoc, ["items"], 0);
    expect(dupArr.newKeyOrIndex).toBe(1);
    const items = (dupArr.nextRoot as { items: { id: number; name: string }[] }).items;
    expect(items).toHaveLength(3);
    expect(items[1]).toEqual({ id: 1003, name: "Sword" });
  });

  it("appends array skeleton items, adds/renames keys preserving order, converts types, and deletes nodes", () => {
    const doc = {
      items: [{ id: 10, label: "Alpha", enabled: true }],
      meta: { first: "a", second: "b" },
    };

    const appended = appendJsonArrayItem(doc, ["items"]);
    expect(appended.newIndex).toBe(1);
    expect((appended.nextRoot as typeof doc).items[1]).toEqual({
      id: 11,
      label: "",
      enabled: false,
    });

    const added = addJsonObjectField(appended.nextRoot, ["meta"], "third", 3);
    expect(added.error).toBeUndefined();
    expect(addJsonObjectField(added.nextRoot, ["meta"], "third", 4).error).toBe("duplicate");

    const renamed = renameJsonKeyAtPath(added.nextRoot, ["meta"], "first", "primary");
    expect(renamed.error).toBeUndefined();
    expect(Object.keys((renamed.nextRoot as { meta: Record<string, unknown> }).meta)).toEqual([
      "primary",
      "second",
      "third",
    ]);

    const deleted = deleteJsonNodeAtPath(renamed.nextRoot, ["meta", "second"]);
    expect(Object.keys((deleted as { meta: Record<string, unknown> }).meta)).toEqual([
      "primary",
      "third",
    ]);

    expect(convertJsonValueType("42", "number")).toBe(42);
    expect(convertJsonValueType("true", "boolean")).toBe(true);
    expect(convertJsonValueType(123, "string")).toBe("123");
    expect(convertJsonValueType("x", "null")).toBeNull();
  });
});

describe("JSON Module 7: zero-config homogeneity anomaly detector", () => {
  it("flags minority type drift and likely typo keys across object arrays and homogeneous dicts", () => {
    const sample = {
      items: [
        { id: 1, hp: 100, speaker: "Hero" },
        { id: 2, hp: 120, speaker: "Mage" },
        { id: 3, hp: 90, speaker: "Rogue" },
        { id: 4, hp: "80", spaker: "Boss" },
      ],
    };

    const anomalies = detectJsonStructuralAnomalies(sample);
    expect(anomalies).toHaveLength(2);
    const typeDrift = anomalies.find((a) => a.kind === "type-drift");
    expect(typeDrift).toMatchObject({
      path: "$.items[3].hp",
      expectedType: "number",
      actualType: "string",
    });
    const typo = anomalies.find((a) => a.kind === "typo-key");
    expect(typo).toMatchObject({
      path: "$.items[3].spaker",
      key: "spaker",
      suggestedKey: "speaker",
    });
  });

  it("rejects unbalanced parentheses in JSONPath filter expressions while preserving valid nested and quoted parens", () => {
    const items = [
      { a: 1, b: 2, s: ")" },
      { a: 1, b: 9, s: "(" },
      { a: 2, b: 2, s: "ok" },
    ];

    // Unbalanced parens must report syntax error
    for (const invalidExpr of [
      "$[?(@.a == 1]",
      "$[?@.a == 1)]",
      "$[?((@.a == 1)]",
      "$[?(@.a == 1))]",
      "$[?)(]",
      "$[?(@.a == 1) && (@.b == 2]",
    ]) {
      const res = evaluateJsonPath(items, invalidExpr);
      expect(res.active).toBe(true);
      expect(res.found).toBe(false);
      expect(res.error).toBe("JSONPath 语法无效");
    }

    // Valid nested balanced parens still pass
    const nested = evaluateJsonPath(items, "$[?((@.a == 1) && (@.b == 2))]");
    expect(nested.error).toBeUndefined();
    expect(nested.found).toBe(true);
    expect(nested.value).toEqual([{ a: 1, b: 2, s: ")" }]);

    // Parens inside quoted string literals and regex literals still pass
    const quotedDouble = evaluateJsonPath(items, '$[?(@.s == ")")]');
    expect(quotedDouble.error).toBeUndefined();
    expect(quotedDouble.found).toBe(true);
    expect(quotedDouble.value).toEqual([{ a: 1, b: 2, s: ")" }]);

    const quotedSingle = evaluateJsonPath(items, "$[?(@.s == '(')]");
    expect(quotedSingle.error).toBeUndefined();
    expect(quotedSingle.found).toBe(true);
    expect(quotedSingle.value).toEqual([{ a: 1, b: 9, s: "(" }]);

    const regexParen = evaluateJsonPath(items, "$[?(@.s =~ /\\(/)]");
    expect(regexParen.error).toBeUndefined();
    expect(regexParen.found).toBe(true);
    expect(regexParen.value).toEqual([{ a: 1, b: 9, s: "(" }]);
  });
});
