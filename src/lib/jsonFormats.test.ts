import { describe, expect, it } from "vitest";
import { evaluateJsonPath } from "./json";
import {
  detectJsonDialect,
  parseJsonFlexible,
  serializeJsonFlexible,
  stripJsoncCommentsAndTrailingCommas,
} from "./jsonFormats";
import { jsonToQueryString, jsonToYaml, queryStringToJson, yamlToJson } from "./jsonConversions";
import { stringifyJsonLossless } from "./jsonShared";
import { moveArrayItemInJson } from "./jsonTools";

describe("JSONL / NDJSON / JSONC formats & full JSONPath query engine", () => {
  it("parses and roundtrips JSONL / NDJSON logs including partial invalid-line reporting", () => {
    const raw = [
      '{"id": 1, "level": "INFO", "cost": 120}',
      '{"id": 2, "level": "ERROR", "cost": 880}',
      "{broken line",
      '{"id": 3, "level": "WARN", "cost": 310}',
    ].join("\n");

    expect(detectJsonDialect("events.jsonl", raw)).toBe("jsonl");
    const parsed = parseJsonFlexible(raw, "events.jsonl");
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.dialect).toBe("jsonl");
    expect(parsed.lineCount).toBe(4);
    expect(parsed.invalidLines).toHaveLength(1);
    expect(parsed.invalidLines?.[0].line).toBe(3);
    expect(parsed.data).toHaveLength(3);

    const out = serializeJsonFlexible(raw, parsed.data, "jsonl");
    expect(out.split("\n")).toHaveLength(3);
    expect(JSON.parse(out.split("\n")[1]).level).toBe("ERROR");
  });

  it("strips JSONC comments and trailing commas without corrupting URLs inside strings", () => {
    const jsonc = `{
      // Single line comment
      "endpoint": "https://api.example.com//v1",
      /* Multi-line
         comment */
      "enabled": true,
    }`;
    expect(detectJsonDialect("tsconfig.jsonc", jsonc)).toBe("jsonc");
    const stripped = stripJsoncCommentsAndTrailingCommas(jsonc);
    const parsed = JSON.parse(stripped);
    expect(parsed.endpoint).toBe("https://api.example.com//v1");
    expect(parsed.enabled).toBe(true);
  });

  it("evaluates recursive descent ($..), slices, unions, filter predicates, and regex in JSONPath", () => {
    const sample = {
      hits: {
        hits: [
          { _id: "1", _source: { speaker: "hero", cost: 120, status: "OK" } },
          { _id: "2", _source: { speaker: "boss", cost: 920, status: "FAILED" } },
          { _id: "3", _source: { speaker: "npc", cost: 550, status: "FAILED" } },
          { _id: "4", _source: { speaker: "hero", cost: 40, status: "OK", error: "timeout" } },
        ],
      },
    };

    // Recursive descent
    const speakers = evaluateJsonPath(sample, "$..speaker");
    expect(speakers.found).toBe(true);
    expect(speakers.value).toEqual(["hero", "boss", "npc", "hero"]);

    // Slice
    const firstTwo = evaluateJsonPath(sample, "$.hits.hits[0:2]._id");
    expect(firstTwo.value).toEqual(["1", "2"]);

    const lastOne = evaluateJsonPath(sample, "$.hits.hits[-1]._id");
    expect(lastOne.value).toBe("4");

    // Union
    const pick = evaluateJsonPath(sample, "$.hits.hits[0,3]._id");
    expect(pick.value).toEqual(["1", "4"]);

    // Compound filter predicate
    const slowFailed = evaluateJsonPath(
      sample,
      "$.hits.hits[?(@._source.status == 'FAILED' && @._source.cost >= 600)]._id",
    );
    expect(slowFailed.found).toBe(true);
    expect(slowFailed.value).toEqual(["2"]);

    // Regex filter predicate
    const heroLines = evaluateJsonPath(
      sample,
      "$.hits.hits[?(@._source.speaker =~ /^he/i)]._id",
    );
    expect(heroLines.value).toEqual(["1", "4"]);

    // Truthy existence filter
    const withErr = evaluateJsonPath(sample, "$.hits.hits[?(@._source.error)]._id");
    expect(withErr.value).toEqual(["4"]);
  });

  it("roundtrips JSON <-> YAML, JSON <-> URL QueryString, and reorders array items", () => {
    const config = {
      server: { port: 8080, enabled: true },
      tags: ["java", "godot"],
      nodes: [
        { id: "N1", text: "Hello" },
        { id: "N2", text: "World" },
      ],
    };
    const yaml = jsonToYaml(config);
    expect(yaml).toContain("port: 8080");
    expect(yaml).toContain("- java");
    expect(yamlToJson(yaml)).toEqual(config);

    const qs = jsonToQueryString({ page: 2, active: true, tag: ["a", "b"] });
    expect(qs).toBe("page=2&active=true&tag=a&tag=b");
    expect(queryStringToJson(`https://api.test/items?${qs}#hash`)).toEqual({
      page: 2,
      active: true,
      tag: ["a", "b"],
    });
    expect(queryStringToJson("https://api.test/no-query")).toEqual({});
    expect(queryStringToJson("a=1&redirect=https://x.com?k=v")).toEqual({
      a: 1,
      redirect: "https://x.com?k=v",
    });

    // Multiline block scalar inside array-of-objects + 0-indented mapping sequence
    const multiYaml = jsonToYaml([{ note: "line1\nline2", ok: true }]);
    expect(yamlToJson(multiYaml)).toEqual([{ note: "line1\nline2", ok: true }]);
    expect(yamlToJson("items:\n- alpha\n- beta")).toEqual({ items: ["alpha", "beta"] });

    const moved = moveArrayItemInJson(config, ["nodes"], 1, 0) as typeof config;
    expect(moved.nodes.map((n) => n.id)).toEqual(["N2", "N1"]);
  });

  it("quotes YAML 1.2 octal strings on jsonToYaml roundtrip and preserves >53-bit 0o octals via BigInt sentinel", () => {
    const permObj = { mode: "0o755", upper: "0O644" };
    const yaml = jsonToYaml(permObj);
    expect(yaml).toContain('mode: "0o755"');
    expect(yaml).toContain('upper: "0O644"');
    expect(yamlToJson(yaml)).toEqual(permObj);

    // Unquoted YAML 1.2 octal still parses as integer, and >53-bit octals keep lossless precision
    expect(yamlToJson("mode: 0o755")).toEqual({ mode: 493 });
    const parsedBigOctal = yamlToJson("max_i64: 0o777777777777777777777\nbeyond_safe: 0o400000000000000000");
    expect(stringifyJsonLossless(parsedBigOctal)).toBe(
      '{"max_i64":9223372036854775807,"beyond_safe":9007199254740992}',
    );
  });
});
