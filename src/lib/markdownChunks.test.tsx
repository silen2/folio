import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  findChunkIndexAtOffset,
  findChunkIndexForSourceLine,
  hasPotentialMarkdownMath,
  partitionMarkdownForPreview,
  shouldUseChunkedMarkdownPreview,
} from "./markdownChunks";
import { MarkdownEditor, MarkdownPreviewArticle } from "../components/editors/MarkdownEditor";

const t = (key: string, values?: Record<string, string | number>) => {
  if (!values) return key;
  return Object.entries(values).reduce(
    (acc, [k, v]) => acc.replace(new RegExp(`\\{${k}\\}`, "g"), String(v)),
    key,
  );
};

function buildLargeMarkdown(sectionCount: number): string {
  const sections: string[] = [];
  for (let i = 1; i <= sectionCount; i += 1) {
    sections.push(
      `## Section ${i}`,
      "",
      `### Overview`,
      "",
      `Paragraph for section ${i} referencing [Shared Link][shared-ref] and plain $5 cost.`,
      "",
      "```bash",
      `KEY=secret_${i}`,
      `TS=$(date +%s)`,
      `echo "$KEY:$TS"`,
      "```",
      "",
      "| ColA | ColB |",
      "| --- | --- |",
      `| r${i}a | r${i}b |`,
      "",
      `- [ ] Task item ${i}`,
      "",
    );
  }
  sections.push(`[shared-ref]: https://example.com/shared "Shared Reference"`, "");
  return sections.join("\n");
}

describe("Large Markdown chunking & virtualized preview", () => {
  it("detects chunking thresholds and ignores bash $ variables inside fenced code blocks for math probe", () => {
    expect(shouldUseChunkedMarkdownPreview("# Short\n\nHello")).toBe(false);
    expect(shouldUseChunkedMarkdownPreview("a\n".repeat(1205))).toBe(true);
    expect(shouldUseChunkedMarkdownPreview("x".repeat(80_005))).toBe(true);

    // Bash variables inside code blocks must NOT trigger remark-math/rehype-katex
    expect(
      hasPotentialMarkdownMath("Normal prose with $5.\n\n```bash\nKEY=$A\nTS=$B\n```\n"),
    ).toBe(false);
    // Real inline & display math must be detected
    expect(hasPotentialMarkdownMath("Energy is $E = mc^2$.")).toBe(true);
    expect(hasPotentialMarkdownMath("$$\nx^2 + y^2 = z^2\n$$")).toBe(true);
  });

  it("partitions large Markdown cleanly at CommonMark-safe boundaries without breaking fences, tables, or heading slugs", () => {
    const md = buildLargeMarkdown(140); // ~2,520 lines
    const part = partitionMarkdownForPreview(md, 0);

    expect(part.chunks.length).toBeGreaterThan(8);
    expect(part.refDefsBlock).toContain("[shared-ref]: https://example.com/shared");
    // Duplicate `### Overview` headings keep globally unique slugs
    const slugs = Array.from(part.headingSlugsByLine.values());
    expect(slugs).toContain("overview");
    expect(slugs).toContain("overview-1");
    expect(slugs).toContain("overview-139");

    // Rejoining all chunks must reconstruct the exact full document line-for-line
    expect(part.chunks.map((c) => c.text).join("\n")).toBe(md);

    // Every chunk must have balanced ``` fences (never cut mid-fence)
    for (const chunk of part.chunks) {
      const fenceLines = chunk.text
        .split("\n")
        .filter((l) => /^ {0,3}```/.test(l)).length;
      expect(fenceLines % 2).toBe(0);
      expect(chunk.hasPotentialMath).toBe(false);
    }

    // Binary search helpers locate lines & scroll offsets accurately
    const midLine = Math.floor(part.totalLines / 2);
    const midIdx = findChunkIndexForSourceLine(part.chunks, midLine, 0);
    expect(midIdx).toBeGreaterThan(0);
    expect(part.chunks[midIdx].startLine).toBeLessThanOrEqual(midLine);
    expect(part.chunks[midIdx].endLine).toBeGreaterThanOrEqual(midLine);

    const tops: number[] = [];
    let acc = 0;
    for (const c of part.chunks) {
      tops.push(acc);
      acc += c.estimatedHeight;
    }
    expect(findChunkIndexAtOffset(tops, 0)).toBe(0);
    expect(findChunkIndexAtOffset(tops, tops[midIdx] + 5)).toBe(midIdx);
  });

  it("never splits inside a giant fenced code block, and safely splits giant >350-line top-level bullet lists", () => {
    const bigFence = [
      "# Before",
      "",
      "```python",
      ...Array.from({ length: 420 }, (_, i) => `print(${i})`),
      "```",
      "",
      "# After",
      "",
      ...Array.from({ length: 450 }, (_, i) => `- Bullet item ${i + 1}\n`),
    ].join("\n");

    const part = partitionMarkdownForPreview(bigFence, 0);
    // The 420-line code block stays intact in a single chunk
    const codeChunk = part.chunks.find((c) => c.text.includes("```python"));
    expect(codeChunk).toBeDefined();
    expect(codeChunk!.text).toContain("print(419)");
    expect(codeChunk!.text.split("\n").filter((l) => l.startsWith("```")).length).toBe(2);
    // The 450-item bullet list splits cleanly into multiple chunks
    expect(part.chunks.length).toBeGreaterThanOrEqual(3);
  });

  it("renders windowed chunks in MarkdownPreviewArticle with placeholders, cross-chunk ref links, global slugs, and offscreen search jumping", () => {
    const md = buildLargeMarkdown(140);
    const onPreviewMatchCount = vi.fn();
    const { container, rerender } = render(
      <MarkdownPreviewArticle
        value={md}
        filePath="/ws/big-report.md"
        onOpenLink={vi.fn()}
        onPreviewMatchCount={onPreviewMatchCount}
        t={t}
      />,
    );

    const article = container.querySelector(".markdown-article.is-chunked");
    expect(article).toBeTruthy();

    const mountedChunks = container.querySelectorAll(".md-preview-chunk");
    const placeholders = container.querySelectorAll(".md-chunk-placeholder");
    expect(mountedChunks.length).toBeGreaterThan(0);
    expect(mountedChunks.length).toBeLessThan(12);
    expect(placeholders.length).toBeGreaterThan(5);

    // Cross-chunk reference link defined at the very bottom resolves properly in chunk 0
    const firstRefLink = container.querySelector<HTMLAnchorElement>('a[href="https://example.com/shared"]');
    expect(firstRefLink).toBeTruthy();

    // Global heading slug uniqueness works across chunks (`overview`, `overview-1`)
    expect(container.querySelector("#overview")).toBeTruthy();
    expect(container.querySelector("#overview-1")).toBeTruthy();

    // Preview search finds a unique term located ONLY in the final section (offscreen chunk!)
    rerender(
      <MarkdownPreviewArticle
        value={md}
        filePath="/ws/big-report.md"
        onOpenLink={vi.fn()}
        onPreviewMatchCount={onPreviewMatchCount}
        searchHighlight={{
          query: "Section 140",
          caseSensitive: false,
          regex: false,
          activeIndex: 0,
          focusNonce: 1,
        }}
        t={t}
      />,
    );

    // Both heading `Section 140` and body `section 140` match case-insensitively across the offscreen chunk
    expect(onPreviewMatchCount).toHaveBeenCalledWith(2);
    // Window automatically shifted to mount the chunk containing "Section 140" and highlighted it
    expect(container.textContent).toContain("Section 140");
    const activeMark = container.querySelector("mark.md-search-mark.is-active");
    expect(activeMark?.textContent).toBe("Section 140");
  });

  it("skips outline button rendering when closed, virtualizes large outlines when open, and jumps to offscreen chunks on click", () => {
    const md = buildLargeMarkdown(140); // 280 H2/H3 headings
    const { container, rerender } = render(
      <MarkdownEditor
        value={md}
        viewMode="preview"
        filePath="/ws/big-report.md"
        outlineOpen={false}
        onCloseOutline={vi.fn()}
        onChange={vi.fn()}
        onOpenLink={vi.fn()}
        t={t}
      />,
    );

    // Closed outline mounts ZERO heading buttons
    expect(container.querySelectorAll(".outline-item").length).toBe(0);

    // Open outline virtualizes 280 headings into a small window
    rerender(
      <MarkdownEditor
        value={md}
        viewMode="preview"
        filePath="/ws/big-report.md"
        outlineOpen
        onCloseOutline={vi.fn()}
        onChange={vi.fn()}
        onOpenLink={vi.fn()}
        t={t}
      />,
    );

    const outlineBtns = container.querySelectorAll(".outline-item");
    expect(outlineBtns.length).toBeGreaterThan(5);
    expect(outlineBtns.length).toBeLessThan(80);
    expect(container.querySelector(".markdown-outline-virtual-viewport")).toBeTruthy();

    // Scroll virtual outline to the bottom and click Section 140 -> mounts far chunk!
    const outlineList = container.querySelector(".markdown-outline-list") as HTMLDivElement;
    outlineList.scrollTop = 280 * 31;
    fireEvent.scroll(outlineList);

    const section140Btn = screen.getByRole("button", { name: "Section 140" });
    fireEvent.click(section140Btn);

    expect(container.querySelector(".markdown-article")?.textContent).toContain("Section 140");
  });
});
