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

  it("strips leading UTF-8 BOM in yamlToJson without dropping subsequent mapping or sequence lines", () => {
    expect(yamlToJson("\uFEFFa: 1\nb: 2\nc: 3")).toEqual({ a: 1, b: 2, c: 3 });
    expect(yamlToJson("\uFEFFa: 1\r\nb: 2\r\nc: 3")).toEqual({ a: 1, b: 2, c: 3 });
    expect(yamlToJson("\uFEFF- first\n- second\n- third")).toEqual(["first", "second", "third"]);
    expect(yamlToJson("\uFEFF---\na: 1\nb: 2")).toEqual({ a: 1, b: 2 });
    expect(yamlToJson("\uFEFF  a: 1\n  b: 2")).toEqual({ a: 1, b: 2 });
  });

  it("handles mid-scalar quotes in unquoted YAML scalars while preserving real quoted scalars", () => {
    // Unquoted plain keys, values, inline comments, and flow collections with mid-word ' / "
    const plainYaml = [
      "don't_delete: true",
      '10"screen: true',
      "note: Don't stop # trailing comment",
      "msg: Don't 'panic # trailing comment",
      "items: [don't, stop]",
      "cfg: {note: don't, ok: true}",
      "seq:",
      "  - don't_delete: true # inline comment",
      '    10"screen: false',
    ].join("\n");

    expect(yamlToJson(plainYaml)).toEqual({
      "don't_delete": true,
      '10"screen': true,
      note: "Don't stop",
      msg: "Don't 'panic",
      items: ["don't", "stop"],
      cfg: { note: "don't", ok: true },
      seq: [{ "don't_delete": true, '10"screen': false }],
    });

    // Properly quoted scalars containing #, commas, colons, '' and \" escapes remain intact
    const quotedYaml = [
      'quoted_hash: "a # b" # trailing comment',
      "single_hash: 'it''s # fine' # trailing comment",
      'escaped_double: "10\\" screen # keep" # real comment',
      '"key: with: colons": "val, with, commas"',
      "'don''t: split': 'a''b # c' # comment",
      'flow_quoted: ["a, b", \'c\'\'d, e\', "10\\" screen", don\'t] # comment',
      'flow_map_quoted: {"a:b":"c, d", \'e\'\'f\':\'g, h\', note: don\'t, ok: true} # comment',
    ].join("\n");

    expect(yamlToJson(quotedYaml)).toEqual({
      quoted_hash: "a # b",
      single_hash: "it's # fine",
      escaped_double: '10" screen # keep',
      "key: with: colons": "val, with, commas",
      "don't: split": "a'b # c",
      flow_quoted: ["a, b", "c'd, e", '10" screen', "don't"],
      flow_map_quoted: { "a:b": "c, d", "e'f": "g, h", note: "don't", ok: true },
    });
  });

  it("does not apply flow-collection syntax inside block plain scalars or plain mapping keys", () => {
    // Block plain scalars containing `,`, `}`, quotes, or `:'` still strip trailing `# comment`
    expect(yamlToJson("say: Yes, 'tis true # author note")).toEqual({
      say: "Yes, 'tis true",
    });
    expect(yamlToJson('note: Hello, "world # comment')).toEqual({
      note: 'Hello, "world',
    });
    expect(yamlToJson("note: a} :'b # comment")).toEqual({
      note: "a} :'b",
    });

    // Mid-word `[` or `{` in plain block keys do not enter flow collection depth or drop siblings
    expect(yamlToJson("interval_[a,b): true\nother: 2")).toEqual({
      "interval_[a,b)": true,
      other: 2,
    });
    expect(yamlToJson("tpl_{x: 1\nother: 2")).toEqual({
      "tpl_{x": 1,
      other: 2,
    });

    // Real flow collections still protect `#` inside quoted items while stripping trailing comments
    expect(yamlToJson("a: [x, 'y # keep'] # comment\nb: {\"k\":\"v # keep\"} # comment")).toEqual({
      a: ["x", "y # keep"],
      b: { k: "v # keep" },
    });
  });

  it("handles YAML keep-chomping (|+ / >+) EOF newlines accurately and preserves \\r and trailing newlines on roundtrip", () => {
    // Keep-chomping block scalars at EOF and before sibling keys
    expect(yamlToJson("text: |+\n  hi\n")).toEqual({ text: "hi\n" });
    expect(yamlToJson("text: |+\n  hi\n\n")).toEqual({ text: "hi\n\n" });
    expect(yamlToJson("text: |+\n  hi\n\n\n")).toEqual({ text: "hi\n\n\n" });
    expect(yamlToJson("text: |+\n")).toEqual({ text: "" });
    expect(yamlToJson("text: |+\n\n")).toEqual({ text: "\n" });
    expect(yamlToJson("text: |+\n  hi\nnext: 1\n")).toEqual({ text: "hi\n", next: 1 });
    expect(yamlToJson("text: |+\n  hi\n\nnext: 1\n")).toEqual({ text: "hi\n\n", next: 1 });
    expect(yamlToJson("text: >+\n  hello\n  world\n")).toEqual({ text: "hello world\n" });
    expect(yamlToJson("text: >+\n  hello\n  world\n\n")).toEqual({ text: "hello world\n\n" });
    expect(yamlToJson("text: >+\n")).toEqual({ text: "" });
    expect(yamlToJson("")).toEqual({});

    // Strings containing `\r` / `\r\n` serialize via double-quoted escapes so `\r` is never silently lost
    const crlfObj = { a: "a\r\nb", bareCr: "x\ry", onlyCrlf: "\r\n" };
    const crlfYaml = jsonToYaml(crlfObj);
    expect(crlfYaml).toContain('a: "a\\r\\nb"');
    expect(yamlToJson(crlfYaml)).toEqual(crlfObj);

    // `|+` round-trips 2+ trailing newlines identically both with and without an EOF newline
    const twoNl = { a: "hi\n\n" };
    const twoNlYaml = jsonToYaml(twoNl);
    expect(twoNlYaml).toContain("a: |+");
    expect(yamlToJson(twoNlYaml)).toEqual(twoNl);
    expect(yamlToJson(`${twoNlYaml}\n`)).toEqual(twoNl);

    const threeNl = { a: "hi\n\n\n" };
    const threeNlYaml = jsonToYaml(threeNl);
    expect(yamlToJson(threeNlYaml)).toEqual(threeNl);
    expect(yamlToJson(`${threeNlYaml}\n`)).toEqual(threeNl);

    const twoNlWithSibling = { a: "hi\n\n", next: 1 };
    const twoNlSiblingYaml = jsonToYaml(twoNlWithSibling);
    expect(yamlToJson(twoNlSiblingYaml)).toEqual(twoNlWithSibling);
    expect(yamlToJson(`${twoNlSiblingYaml}\n`)).toEqual(twoNlWithSibling);

    const rootTwoNlYaml = jsonToYaml("hi\n\n");
    expect(yamlToJson(rootTwoNlYaml)).toBe("hi\n\n");
    expect(yamlToJson(`${rootTwoNlYaml}\n`)).toBe("hi\n\n");
  });

  it("handles YAML directives, commented document-start markers, and stops at document-end markers", () => {
    // Document-start marker with inline comment
    expect(yamlToJson("--- # config header\na: 1\nb: 2\n")).toEqual({ a: 1, b: 2 });

    // %YAML / %TAG directives before document-start marker
    expect(yamlToJson("%YAML 1.2\n---\na: 1\n")).toEqual({ a: 1 });
    expect(
      yamlToJson("%YAML 1.2\n%TAG !e! tag:example.com,2000:app/\n--- # app config\na: 1\nb: 2\n"),
    ).toEqual({ a: 1, b: 2 });

    // Document-end marker `...` terminates the first document without merging subsequent documents
    expect(yamlToJson("a: 1\n...\nb: 2\n")).toEqual({ a: 1 });
    expect(yamlToJson("a: 1\n... # end of doc 1\nb: 2\n")).toEqual({ a: 1 });
    expect(yamlToJson("a: 1\n---\nb: 2\n")).toEqual({ a: 1 });
    expect(yamlToJson("- first\n- second\n...\n- third\n")).toEqual(["first", "second"]);

    // Keep-chomping `|+` followed by `...` and a second document preserves trailing newlines without merging
    expect(yamlToJson("text: |+\n  hi\n\n...\nother: 2\n")).toEqual({ text: "hi\n\n" });
  });
});
