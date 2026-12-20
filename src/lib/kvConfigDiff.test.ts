import { describe, expect, it } from "vitest";
import {
  computeKvConfigDiff,
  parseKeyValueConfig,
  updateKvConfigEntryValue,
} from "./plainTextAnalysis";

describe("Feature 3: KV Config Inspector inline editing & Config Key Diff", () => {
  it("edits KV value inline while preserving comments, blank lines, quoting, and CRLF", () => {
    const src = [
      "# App settings",
      "",
      "[server]",
      "host = 127.0.0.1 # local bind",
      'title = "Folio"',
      "greeting=\\u4f60\\u597d",
      "multiline = part1 \\",
      "  part2",
    ].join("\r\n");

    const sections = parseKeyValueConfig(src);
    const entries = sections[0].entries;

    // 1. Update unquoted value with inline comment preserved
    const afterHost = updateKvConfigEntryValue(src, entries[0], "0.0.0.0");
    expect(afterHost).toContain("host = 0.0.0.0 # local bind\r\n");
    expect(afterHost).toContain("# App settings\r\n\r\n[server]\r\n");

    // 2. Update double-quoted value preserves quotes
    const afterTitle = updateKvConfigEntryValue(src, entries[1], 'Folio "Pro"');
    expect(afterTitle).toContain('title = "Folio \\"Pro\\""\r\n');

    // 3. Update Java .properties Unicode-escaped entry re-encodes non-ASCII cleanly
    const afterGreeting = updateKvConfigEntryValue(src, entries[2], "世界", {
      encodeUnicode: true,
    });
    expect(afterGreeting).toContain("greeting=\\u4e16\\u754c\r\n");

    // 4. Update backslash continuation entry replaces all spanned lines cleanly
    const afterMulti = updateKvConfigEntryValue(src, entries[3], "single");
    expect(afterMulti.endsWith("multiline = single")).toBe(true);
    expect(afterMulti).not.toContain("part2");
  });

  it("computes structured Config Key Diff by section and key", () => {
    const left = [
      "[db]",
      "host = localhost",
      "port = 5432",
      "legacy = true",
      "",
      "[app]",
      "name = Folio",
    ].join("\n");

    const right = [
      "[db]",
      "host = prod.internal",
      "port = 5432",
      "pool_size = 20",
      "",
      "[app]",
      "name = Folio",
    ].join("\n");

    const diff = computeKvConfigDiff(left, right);
    expect(diff.identical).toBe(false);
    expect(diff.changed).toBe(1);
    expect(diff.removed).toBe(1);
    expect(diff.added).toBe(1);
    expect(diff.same).toBe(2);

    const hostEntry = diff.entries.find((e) => e.section === "db" && e.key === "host");
    expect(hostEntry?.status).toBe("changed");
    expect(hostEntry?.leftRawValue).toBe("localhost");
    expect(hostEntry?.rightRawValue).toBe("prod.internal");

    const poolEntry = diff.entries.find((e) => e.section === "db" && e.key === "pool_size");
    expect(poolEntry?.status).toBe("added");
  });
});
