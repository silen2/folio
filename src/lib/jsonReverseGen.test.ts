import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  generateGdscriptFromJson,
  generateJsonSchemaFromSample,
  generateSqlDdlFromJson,
  generateTypeScriptFromJson,
} from "./jsonReverseGen";
import { clearRemoteSchemaCache, fetchRemoteSchemaWithCache } from "./jsonSchema";

describe("JSON reverse generators (Schema, GDScript, TypeScript, SQL DDL) & remote schema cache", () => {
  beforeEach(() => {
    clearRemoteSchemaCache();
  });

  it("generates Draft-07 JSON Schema, Godot 4 GDScript, TypeScript interfaces, and SQL CREATE TABLE", () => {
    const sample = [
      {
        id: "1829304819203847169",
        speaker: "hero",
        hp: 100,
        rate: 0.75,
        active: true,
        created_at: "2026-12-11T08:00:00Z",
        meta: { tag: "boss" },
      },
      {
        id: "1829304819203847170",
        speaker: "npc",
        hp: 50,
        rate: 1.0,
        active: false,
        created_at: "2026-12-11T09:00:00Z",
        meta: { tag: "ally" },
        note: "optional field",
      },
    ];

    // 1. Draft-07 JSON Schema
    const schema = JSON.parse(generateJsonSchemaFromSample(sample, { title: "DialogueNode" }));
    expect(schema.$schema).toContain("draft-07");
    expect(schema.type).toBe("array");
    expect(schema.items.required).toContain("speaker");
    expect(schema.items.required).not.toContain("note");
    expect(schema.items.properties.created_at.format).toBe("date-time");

    // 2. Godot 4 GDScript
    const gd = generateGdscriptFromJson(sample, { className: "DialogueNode" });
    expect(gd).toContain("class_name DialogueNode");
    expect(gd).toContain("static func from_dict(data: Dictionary) -> DialogueNode:");
    expect(gd).toContain("func to_dict() -> Dictionary:");
    expect(gd).toContain("class Meta:");

    // 3. TypeScript interfaces
    const ts = generateTypeScriptFromJson(sample, { rootName: "DialogueNode" });
    expect(ts).toContain("export interface DialogueNode");
    expect(ts).toContain("note?: string;");
    expect(ts).toContain("export interface Meta");

    // 4. SQL DDL (MySQL & PostgreSQL)
    const mysql = generateSqlDdlFromJson(sample, { tableName: "dialogue_nodes", dialect: "mysql" });
    expect(mysql).toContain("CREATE TABLE `dialogue_nodes`");
    expect(mysql).toContain("`id` BIGINT NOT NULL");
    expect(mysql).toContain("`meta` JSON NOT NULL");
    expect(mysql).toContain("PRIMARY KEY (`id`)");

    const pg = generateSqlDdlFromJson(sample, { tableName: "dialogue_nodes", dialect: "postgres" });
    expect(pg).toContain('CREATE TABLE "dialogue_nodes"');
    expect(pg).toContain('"meta" JSONB NOT NULL');
    expect(pg).toContain('"created_at" TIMESTAMPTZ NOT NULL');
  });

  it("fetches and caches https:// remote $schema safely while rejecting non-https URLs", async () => {
    await expect(fetchRemoteSchemaWithCache("http://insecure.example/schema.json")).rejects.toThrow();

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ type: "object", properties: { name: { type: "string" } } }),
    } as Response);

    try {
      const first = await fetchRemoteSchemaWithCache("https://json.schemastore.org/demo.json");
      expect(first.type).toBe("object");
      // Second call hits local cache without invoking fetch again
      const second = await fetchRemoteSchemaWithCache("https://json.schemastore.org/demo.json");
      expect(second.type).toBe("object");
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
