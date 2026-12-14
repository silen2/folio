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
});
