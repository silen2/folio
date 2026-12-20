import { describe, expect, it } from "vitest";
import {
  deleteCustomTemplate,
  getTemplatesForKind,
  loadCustomTemplates,
  renderTemplateContent,
  saveCustomTemplate,
} from "./templates";
import { compressBase64ImageToWebp } from "./imageCompress";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe("Feature 6: New Document Templates & Image Compression fallback", () => {
  it("provides built-in templates per kind and renders {{title}} / {{date}}", () => {
    const mdTpls = getTemplatesForKind("md", createMemoryStorage());
    expect(mdTpls.length).toBeGreaterThanOrEqual(4);
    const tech = mdTpls.find((t) => t.id === "builtin-md-tech-design")!;
    const rendered = renderTemplateContent(tech.content, {
      title: "payment-v2.md",
      date: "2026-12-20",
    });
    expect(rendered).toContain("# payment-v2");
    expect(rendered).toContain("date: 2026-12-20");

    const textTpls = getTemplatesForKind("text", createMemoryStorage());
    expect(textTpls.some((t) => t.suggestedExt === ".yaml")).toBe(true);
    expect(textTpls.some((t) => t.suggestedExt === ".toml")).toBe(true);
    expect(textTpls.some((t) => t.suggestedExt === ".xml")).toBe(true);
  });

  it("saves, lists, and deletes custom user templates cleanly", () => {
    const store = createMemoryStorage();
    const saved = saveCustomTemplate(
      { name: "我的 RFC", kind: "md", content: "# RFC: {{title}}\n" },
      store,
    );
    expect(saved.builtin).toBe(false);
    expect(loadCustomTemplates(store)).toHaveLength(1);
    expect(getTemplatesForKind("md", store).some((t) => t.id === saved.id)).toBe(true);

    deleteCustomTemplate(saved.id, store);
    expect(loadCustomTemplates(store)).toHaveLength(0);
  });

  it("skips animated GIF / SVG cleanly in compressBase64ImageToWebp", async () => {
    const gifRes = await compressBase64ImageToWebp("R0lGODlhAQABAAAAACw=", "gif");
    expect(gifRes.compressed).toBe(false);
    expect(gifRes.ext).toBe("gif");

    const svgRes = await compressBase64ImageToWebp("PHN2Zy8+", "svg");
    expect(svgRes.compressed).toBe(false);
    expect(svgRes.ext).toBe("svg");
  });
});
