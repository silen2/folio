import { describe, expect, it } from "vitest";
import {
  extractDeclaredSchemaRef,
  getJsonSchemaCompletions,
  getJsonSchemaHover,
  indexJsonSourceLocations,
  validateJsonAgainstSchema,
  type JsonSchemaObject,
} from "./jsonSchema";

const SAMPLE_SCHEMA: JsonSchemaObject = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  title: "DialogueConfig",
  type: "object",
  required: ["id", "nodes"],
  additionalProperties: false,
  $defs: {
    mood: {
      type: "string",
      description: "Character facial expression mood",
      enum: ["happy", "angry", "sad"],
    },
  },
  properties: {
    id: {
      type: "string",
      minLength: 3,
      pattern: "^DLG_[0-9]+$",
      description: "Unique dialogue graph ID",
    },
    priority: {
      type: "integer",
      minimum: 1,
      maximum: 10,
      default: 5,
    },
    nodes: {
      type: "array",
      minItems: 1,
      items: {
        type: "object",
        required: ["speaker", "mood"],
        properties: {
          speaker: { type: "string", description: "Speaker identifier" },
          mood: { $ref: "#/$defs/mood" },
          enabled: { type: "boolean", default: true },
        },
      },
    },
  },
};

describe("JSON Schema validation, AST indexing, autocomplete & hover", () => {
  it("indexes exact JSON Pointer source spans and extracts declared $schema", () => {
    const raw = JSON.stringify(
      {
        $schema: "./schemas/dialogue.schema.json",
        id: "DLG_010",
        nodes: [{ speaker: "Hero", mood: "happy" }],
      },
      null,
      2,
    );

    expect(extractDeclaredSchemaRef(raw)).toBe("./schemas/dialogue.schema.json");
    const spans = indexJsonSourceLocations(raw);
    const speakerSpan = spans.get("/nodes/0/speaker");
    expect(speakerSpan).toBeDefined();
    expect(raw.slice(speakerSpan!.keyFrom!, speakerSpan!.keyTo!)).toBe('"speaker"');
    expect(raw.slice(speakerSpan!.valueFrom, speakerSpan!.valueTo)).toBe('"Hero"');
  });

  it("validates types, required fields, $ref enums, ranges, patterns, and additionalProperties with exact locations", () => {
    const validRaw = JSON.stringify(
      {
        $schema: "./dialogue.schema.json",
        id: "DLG_001",
        priority: 8,
        nodes: [{ speaker: "Hero", mood: "happy", enabled: true }],
      },
      null,
      2,
    );
    expect(validateJsonAgainstSchema(validRaw, JSON.parse(validRaw), SAMPLE_SCHEMA)).toEqual([]);

    const invalidRaw = JSON.stringify(
      {
        id: "BAD",
        priority: 99,
        extraKey: 123,
        nodes: [{ mood: "confused" }],
      },
      null,
      2,
    );
    const issues = validateJsonAgainstSchema(invalidRaw, JSON.parse(invalidRaw), SAMPLE_SCHEMA);
    const keywords = issues.map((item) => item.keyword);
    expect(keywords).toContain("pattern");
    expect(keywords).toContain("maximum");
    expect(keywords).toContain("additionalProperties");
    expect(keywords).toContain("required");
    expect(keywords).toContain("enum");

    const extraIssue = issues.find((item) => item.keyword === "additionalProperties")!;
    expect(invalidRaw.slice(extraIssue.from, extraIssue.to)).toBe('"extraKey"');
    expect(extraIssue.severity).toBe("warning");

    const enumIssue = issues.find((item) => item.keyword === "enum")!;
    expect(enumIssue.jsonPath).toBe("$.nodes[0].mood");
    expect(invalidRaw.slice(enumIssue.from, enumIssue.to)).toBe('"confused"');
  });

  it("provides schema-driven property key completions, $ref enum value completions, and hover docs", () => {
    // 1. Property key completions inside root object
    const partialRoot = '{\n  "id": "DLG_001",\n  \n}';
    const keyCursor = partialRoot.indexOf('  \n}') + 2;
    const keyComp = getJsonSchemaCompletions(partialRoot, keyCursor, SAMPLE_SCHEMA);
    expect(keyComp).not.toBeNull();
    const labels = keyComp!.items.map((item) => item.label);
    expect(labels).toContain("nodes");
    expect(labels).toContain("priority");
    expect(labels).not.toContain("id"); // Already present!
    expect(keyComp!.items.find((i) => i.label === "nodes")?.required).toBe(true);

    // 2. Enum completions via $ref inside string value
    const partialEnum = '{"id":"DLG_001","nodes":[{"speaker":"Hero","mood":"ha"}]}';
    const enumCursor = partialEnum.indexOf('"ha"') + 3;
    const enumComp = getJsonSchemaCompletions(partialEnum, enumCursor, SAMPLE_SCHEMA);
    expect(enumComp).not.toBeNull();
    expect(enumComp!.items.map((i) => i.label)).toEqual(["happy", "angry", "sad"]);

    // 3. Hover documentation on $ref field
    const hoverOffset = partialEnum.indexOf('"mood"') + 2;
    const hover = getJsonSchemaHover(partialEnum, hoverOffset, SAMPLE_SCHEMA);
    expect(hover).not.toBeNull();
    expect(hover!.description).toBe("Character facial expression mood");
    expect(hover!.enumValues).toEqual(['"happy"', '"angry"', '"sad"']);
    expect(hover!.required).toBe(true);
  });

  it("stops string completion scan at newline even when preceded by a lone trailing backslash", () => {
    // Cursor before and after trailing `\` right before `\n` must not swallow the newline into the next line
    const lfDoc = '{\n  "id": "DLG_001",\n  "nodes": [{\n    "mood": "ha\\\n    "speaker": "Hero"\n  }]\n}';
    const newlineOffset = lfDoc.indexOf("\n", lfDoc.indexOf('"ha\\'));

    const cursorBeforeSlash = lfDoc.indexOf('"ha\\') + 3; // after `ha`, before `\`
    const compBefore = getJsonSchemaCompletions(lfDoc, cursorBeforeSlash, SAMPLE_SCHEMA);
    expect(compBefore).not.toBeNull();
    expect(compBefore!.items.map((i) => i.label)).toEqual(["happy", "angry", "sad"]);
    expect(compBefore!.to).toBe(newlineOffset);

    const cursorAfterSlash = lfDoc.indexOf('"ha\\') + 4; // after `\`, right before `\n`
    const compAfter = getJsonSchemaCompletions(lfDoc, cursorAfterSlash, SAMPLE_SCHEMA);
    expect(compAfter).not.toBeNull();
    expect(compAfter!.items.map((i) => i.label)).toEqual(["happy", "angry", "sad"]);
    expect(compAfter!.to).toBe(newlineOffset);

    // Also verify CRLF (`\r\n`)
    const crlfDoc = lfDoc.replace(/\n/g, "\r\n");
    const crOffset = crlfDoc.indexOf("\r", crlfDoc.indexOf('"ha\\'));
    const crlfCursor = crlfDoc.indexOf('"ha\\') + 4;
    const compCrlf = getJsonSchemaCompletions(crlfDoc, crlfCursor, SAMPLE_SCHEMA);
    expect(compCrlf).not.toBeNull();
    expect(compCrlf!.to).toBe(crOffset);
  });

  it("terminates unclosed strings at newlines in the main cursor loop so subsequent lines still receive completions", () => {
    // docA: unclosed string with a trailing backslash before newline
    const docA = [
      "{",
      '  "id": "DLG_001",',
      '  "nodes": [{',
      '    "speaker": "Hero\\',
      '    "mood": "ha"',
      "  }]",
      "}",
    ].join("\n");
    const cursorA = docA.indexOf('"ha"') + 3;
    const compA = getJsonSchemaCompletions(docA, cursorA, SAMPLE_SCHEMA);
    expect(compA).not.toBeNull();
    expect(compA!.items.map((i) => i.label)).toEqual(["happy", "angry", "sad"]);

    // docA with CRLF
    const docACrlf = docA.replace(/\n/g, "\r\n");
    const compACrlf = getJsonSchemaCompletions(docACrlf, docACrlf.indexOf('"ha"') + 3, SAMPLE_SCHEMA);
    expect(compACrlf).not.toBeNull();
    expect(compACrlf!.items.map((i) => i.label)).toEqual(["happy", "angry", "sad"]);

    // docB: unclosed string without backslash before newline (both bare and with trailing comma)
    const docB = [
      "{",
      '  "id": "DLG_001",',
      '  "nodes": [{',
      '    "speaker": "Hero',
      '    "mood": "ha"',
      "  }]",
      "}",
    ].join("\n");
    const cursorB = docB.indexOf('"ha"') + 3;
    const compB = getJsonSchemaCompletions(docB, cursorB, SAMPLE_SCHEMA);
    expect(compB).not.toBeNull();
    expect(compB!.items.map((i) => i.label)).toEqual(["happy", "angry", "sad"]);

    // Property key completion on the line after an unclosed string (with and without trailing \)
    const docAKey = '{\n  "id": "DLG_001\\\n  "pr"\n}';
    const compAKey = getJsonSchemaCompletions(docAKey, docAKey.indexOf('"pr"') + 3, SAMPLE_SCHEMA);
    expect(compAKey).not.toBeNull();
    expect(compAKey!.items.map((i) => i.label)).toContain("priority");
    expect(compAKey!.items.map((i) => i.label)).not.toContain("id");

    const docBKey = '{\n  "id": "DLG_001,\n  "pr"\n}';
    const compBKey = getJsonSchemaCompletions(docBKey, docBKey.indexOf('"pr"') + 3, SAMPLE_SCHEMA);
    expect(compBKey).not.toBeNull();
    expect(compBKey!.items.map((i) => i.label)).toContain("priority");
    expect(compBKey!.items.map((i) => i.label)).not.toContain("id");
  });

  it("JSON-decodes escaped property keys during forward scan so already-declared keys are not duplicated", () => {
    const escapedKeySchema: JsonSchemaObject = {
      type: "object",
      properties: {
        id: { type: "string" },
        'a"b': { type: "number" },
        "line\nbreak": { type: "boolean" },
        remaining: { type: "string" },
      },
    };

    const doc = [
      "{",
      '  "",',
      '  "\\u0069d": "DLG_001",',
      '  "a\\"b": 42,',
      '  "line\\nbreak": true,',
      '  "bad\\q": 0',
      "}",
    ].join("\n");
    const cursor = doc.indexOf('""') + 1;
    const comp = getJsonSchemaCompletions(doc, cursor, escapedKeySchema);
    expect(comp).not.toBeNull();
    const labels = comp!.items.map((item) => item.label);
    expect(labels).toEqual(["remaining"]);
    expect(labels).not.toContain("id");
    expect(labels).not.toContain('a"b');
    expect(labels).not.toContain("line\nbreak");
  });

  it("indexes, validates, and resolves hover linearly on 2,000 pretty-printed objects (< 400ms)", () => {
    const items = Array.from({ length: 2000 }, (_, i) => ({
      id: `ITEM_${i}`,
      name: `Entry ${i}`,
      count: i,
      active: i % 2 === 0,
    }));
    const raw = JSON.stringify(items, null, 2);
    const schema: JsonSchemaObject = {
      type: "array",
      items: {
        type: "object",
        required: ["id", "name", "count", "active"],
        properties: {
          id: { type: "string", description: "Unique item identifier" },
          name: { type: "string" },
          count: { type: "integer", minimum: 0 },
          active: { type: "boolean" },
        },
      },
    };

    const start = performance.now();
    const spans = indexJsonSourceLocations(raw);
    const issues = validateJsonAgainstSchema(raw, items, schema);
    const hoverOffset = raw.lastIndexOf('"ITEM_1999"') + 2;
    const hover = getJsonSchemaHover(raw, hoverOffset, schema);
    const elapsed = performance.now() - start;

    expect(spans.size).toBe(10001);
    expect(issues).toEqual([]);
    expect(hover?.path).toBe("$[1999].id");
    expect(hover?.description).toBe("Unique item identifier");
    expect(spans.get("/1999/id")?.line).toBeGreaterThan(10000);
    expect(elapsed).toBeLessThan(400);
  });

  it("validates uniqueItems accurately for objects/primitives and scales linearly to 4,000 items (< 300ms)", () => {
    const uniqueSchema: JsonSchemaObject = { type: "array", uniqueItems: true };

    // Key order in objects does not distinguish duplicates
    const dupObjData = [{ a: 1, b: 2 }, { b: 2, a: 1 }];
    const dupObjIssues = validateJsonAgainstSchema(JSON.stringify(dupObjData), dupObjData, uniqueSchema);
    expect(dupObjIssues).toHaveLength(1);
    expect(dupObjIssues[0].keyword).toBe("uniqueItems");
    expect(dupObjIssues[0].pointer).toBe("/1");

    // Distinct JSON types & values must NOT collide: 1 vs "1", null vs "null", true vs 1, nested arrays
    const distinctMixed = [1, "1", null, "null", true, false, [1, 2], [2, 1], { a: 1 }, { a: "1" }];
    expect(
      validateJsonAgainstSchema(JSON.stringify(distinctMixed), distinctMixed, uniqueSchema),
    ).toEqual([]);

    // Numeric equivalence: 1 === 1.0, -0 === 0, and nested array duplicates
    const dupNumeric = [1, 1.0];
    expect(
      validateJsonAgainstSchema(JSON.stringify(dupNumeric), dupNumeric, uniqueSchema),
    ).toHaveLength(1);
    const dupZero = [0, -0];
    expect(
      validateJsonAgainstSchema(JSON.stringify(dupZero), dupZero, uniqueSchema),
    ).toHaveLength(1);
    const dupNested = [[1, { x: true, y: null }], [1, { y: null, x: true }]];
    expect(
      validateJsonAgainstSchema(JSON.stringify(dupNested), dupNested, uniqueSchema),
    ).toHaveLength(1);

    // 4,000 unique items performance check (< 300ms)
    const manyUnique = Array.from({ length: 4000 }, (_, i) => ({ id: i, tag: `k_${i}` }));
    const manyRaw = JSON.stringify(manyUnique);
    const start = performance.now();
    const manyIssues = validateJsonAgainstSchema(manyRaw, manyUnique, uniqueSchema);
    const elapsed = performance.now() - start;
    expect(manyIssues).toEqual([]);
    expect(elapsed).toBeLessThan(300);
  });
});
