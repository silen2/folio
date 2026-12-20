import { describe, expect, it } from "vitest";
import {
  formatXmlText,
  minifyXmlText,
  validateTomlText,
  validateXmlText,
  validateYamlText,
} from "./configFormats";
import { detectTextSyntaxFlavor, supportedFileKind, supportedFileSubExtension } from "./paths";

describe("Feature 2: native YAML / TOML / XML support", () => {
  it("recognizes .yaml, .yml, .toml, .xml in paths and syntax detection", () => {
    for (const ext of ["yaml", "yml", "toml", "xml"] as const) {
      expect(supportedFileKind(`/repo/config.${ext}`)).toBe("text");
      expect(supportedFileSubExtension(`/repo/config.${ext}`)).toBe(ext);
    }
    expect(detectTextSyntaxFlavor("app.yaml")).toBe("yaml");
    expect(detectTextSyntaxFlavor("ci.yml")).toBe("yaml");
    expect(detectTextSyntaxFlavor("Cargo.toml")).toBe("toml");
    expect(detectTextSyntaxFlavor("pom.xml")).toBe("xml");
    expect(detectTextSyntaxFlavor("untitled.txt", "<?xml version=\"1.0\"?><root><a/></root>")).toBe(
      "xml",
    );
  });

  it("validates YAML and converts to pretty JSON", () => {
    const ok = validateYamlText("app:\n  name: Folio\n  port: 8080\n  enabled: true\n");
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(JSON.parse(ok.json)).toEqual({
        app: { name: "Folio", port: 8080, enabled: true },
      });
    }

    const bad = validateYamlText("a: [1, 2");
    expect(bad.ok).toBe(false);
  });

  it("validates, formats, and minifies XML accurately", () => {
    const raw = `<?xml version="1.0" encoding="UTF-8"?><!-- comment --><project><name>Folio</name><deps><dep id="1"/></deps></project>`;
    const valid = validateXmlText(raw);
    expect(valid).toEqual({ ok: true, rootTag: "project", elementCount: 4 });

    const pretty = formatXmlText(raw, 2);
    expect(pretty).toContain("<project>\n  <name>Folio</name>\n  <deps>\n    <dep id=\"1\"/>\n  </deps>\n</project>");

    const mini = minifyXmlText(pretty);
    expect(mini).toBe(
      `<?xml version="1.0" encoding="UTF-8"?><project><name>Folio</name><deps><dep id="1"/></deps></project>`,
    );

    const mismatched = validateXmlText("<root><a></root>");
    expect(mismatched.ok).toBe(false);
    if (!mismatched.ok) {
      expect(mismatched.error).toContain("Mismatched tag");
    }
  });

  it("validates TOML tables, multiline strings, arrays, and detects errors", () => {
    const good = `
# Package config
[package]
name = "folio"
version = "0.14.0"
tags = [
  "markdown",
  "json"
]
desc = """
Multi-line
description
"""

[[bin]]
name = "folio-cli"
`;
    const res = validateTomlText(good);
    expect(res).toEqual({ ok: true, sectionCount: 2, keyCount: 5 });

    const dup = validateTomlText("[server]\nhost = \"localhost\"\nhost = \"0.0.0.0\"\n");
    expect(dup.ok).toBe(false);
    if (!dup.ok) {
      expect(dup.error).toContain("Duplicate key");
      expect(dup.line).toBe(3);
    }

    const unclosed = validateTomlText("items = [1, 2\n");
    expect(unclosed.ok).toBe(false);
  });
});
